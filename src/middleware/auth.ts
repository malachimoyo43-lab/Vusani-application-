import { Request, Response, NextFunction } from 'express';
import { and, eq } from 'drizzle-orm';
import { db, isTransientDbConnectionError, withDbRetry } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { SafeUser, sanitizeUser, SessionPayload, verifySessionToken } from '../lib/session.ts';
import { env } from '../server/env.ts';

export const SESSION_COOKIE_NAME = 'vusani_session';

export interface AuthRequest extends Request {
  session?: SessionPayload;
  dbUser?: SafeUser;
}

export function extractCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function setSessionCookie(req: Request, res: Response, token: string) {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.NODE_ENV === 'production';

  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(req: Request, res: Response) {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.NODE_ENV === 'production';

  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    path: '/',
  });
}

async function resolveSupabaseUser(bearerToken: string): Promise<{
  session: SessionPayload;
  user: SafeUser;
} | null> {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return null;
  let parsedBase: URL;
  try {
    parsedBase = new URL(env.SUPABASE_URL);
    if (parsedBase.protocol !== 'https:' && parsedBase.protocol !== 'http:') {
      return null;
    }
  } catch {
    return null;
  }

  try {
    const authRes = await fetch(`${parsedBase.origin}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: env.SUPABASE_ANON_KEY,
        Authorization: `Bearer ${bearerToken}`,
      },
    });
    if (!authRes.ok) return null;

    const supaUser = (await authRes.json()) as {
      id?: string;
      email?: string;
      is_anonymous?: boolean;
      user_metadata?: Record<string, unknown>;
    };
    if (!supaUser?.id) return null;

    const uid = `supabase_${supaUser.id}`;
    const isGuest = Boolean(supaUser.is_anonymous || !supaUser.email);
    const today = new Date().toISOString().slice(0, 10);

    let [found] = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (!found) {
      const displayName =
        String(supaUser.user_metadata?.full_name || supaUser.user_metadata?.name || '').trim() ||
        (supaUser.email ? supaUser.email.split('@')[0] : 'Guest Founder');
      const [created] = await db
        .insert(users)
        .values({
          uid,
          email: supaUser.email || `${uid}@guest.vusani.local`,
          displayName: displayName.slice(0, 120),
          passwordHash: null,
          isGuest,
          emailVerified: Boolean(supaUser.email),
          role: 'entrepreneur',
          lastActiveDate: today,
          xp: 50,
          streakDays: 1,
        })
        .returning();
      found = created;
    }

    if (!found) return null;

    return {
      session: {
        userId: found.id,
        uid: found.uid,
        isGuest: found.isGuest,
        exp: Date.now() + 3600 * 1000,
      },
      user: sanitizeUser(found),
    };
  } catch {
    return null;
  }
}

export async function resolveOptionalAuthUser(req: Request): Promise<SafeUser | null> {
  const authHeader = req.headers.authorization;
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : null;
  const cookieToken = extractCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
  const token = bearerToken || cookieToken;
  if (!token) return null;

  const payload = verifySessionToken(token);
  if (payload) {
    try {
      const [found] = await db
        .select()
        .from(users)
        .where(and(eq(users.id, payload.userId), eq(users.uid, payload.uid)))
        .limit(1);
      if (found && !found.isSuspended) return sanitizeUser(found);
    } catch {
      return null;
    }
    return null;
  }

  if (bearerToken) {
    const supaResolved = await resolveSupabaseUser(bearerToken);
    if (supaResolved && !supaResolved.user.isSuspended) {
      return supaResolved.user;
    }
  }
  return null;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : null;

  const cookieToken = extractCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
  const token = bearerToken || cookieToken;

  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Missing session' });
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    if (bearerToken) {
      const supaResolved = await resolveSupabaseUser(bearerToken);
      if (supaResolved) {
        if (supaResolved.user.isSuspended) {
          return res.status(403).json({ error: 'Account is suspended by an administrator.' });
        }
        req.session = supaResolved.session;
        req.dbUser = supaResolved.user;
        return next();
      }
    }
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired session' });
  }

  try {
    const [found] = await withDbRetry(() =>
      db
        .select()
        .from(users)
        .where(and(eq(users.id, payload.userId), eq(users.uid, payload.uid)))
        .limit(1)
    );

    if (!found) {
      return res.status(401).json({ error: 'Unauthorized: Account not found' });
    }
    if (found.isSuspended) {
      return res.status(403).json({ error: 'Account is suspended by an administrator.' });
    }

    req.session = payload;
    req.dbUser = sanitizeUser(found);
    next();
  } catch (error) {
    if (isTransientDbConnectionError(error)) {
      return res.status(503).json({ error: 'Database is starting up. Please retry in a moment.' });
    }
    console.error('Error verifying Vusani session token:', error);
    return res.status(500).json({ error: 'Authentication verification failed.' });
  }
};

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (!req.dbUser || req.dbUser.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: Administrator access required' });
  }
  next();
};
