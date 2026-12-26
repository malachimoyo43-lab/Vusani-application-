import { Request, Response, NextFunction } from 'express';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { and, eq } from 'drizzle-orm';
import { db, isTransientDbConnectionError, withDbRetry } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { SafeUser, sanitizeUser, SessionPayload, verifySessionToken } from '../lib/session.ts';
import { env } from '../server/env.ts';

export const SESSION_COOKIE_NAME = 'vusani_session';

export interface AuthRequest extends Request {
  session?: SessionPayload;
  dbUser?: SafeUser;
  authUser?: User;
  accessToken?: string;
}

let cachedSupabaseClient: { url: string; anonKey: string; client: SupabaseClient } | null = null;

function getServerSupabaseClient(): SupabaseClient | null {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return null;
  if (env.SUPABASE_ANON_KEY.startsWith('sb_secret_')) {
    console.error('[SECURITY] SUPABASE_ANON_KEY must be the publishable/anon key, never an sb_secret_ key.');
    return null;
  }
  let parsedBase: URL;
  try {
    parsedBase = new URL(env.SUPABASE_URL);
    if (parsedBase.protocol !== 'https:' && parsedBase.protocol !== 'http:') {
      return null;
    }
  } catch {
    return null;
  }

  const normalizedUrl = parsedBase.origin;
  if (
    cachedSupabaseClient &&
    cachedSupabaseClient.url === normalizedUrl &&
    cachedSupabaseClient.anonKey === env.SUPABASE_ANON_KEY
  ) {
    return cachedSupabaseClient.client;
  }

  const client = createClient(normalizedUrl, env.SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedSupabaseClient = { url: normalizedUrl, anonKey: env.SUPABASE_ANON_KEY, client };
  return client;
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
    partitioned: isHttps,
    path: '/',
    maxAge: 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(req: Request, res: Response) {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.NODE_ENV === 'production';

  const sameSite = isHttps ? 'None' : 'Lax';
  const secureAttr = isHttps ? '; Secure' : '';
  const base = `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=${sameSite}${secureAttr}`;
  res.append('Set-Cookie', base);
  if (isHttps) {
    res.append('Set-Cookie', `${base}; Partitioned`);
  }
}

async function resolveSupabaseUser(bearerToken: string): Promise<{
  session: SessionPayload;
  user: SafeUser;
  authUser: User;
} | null> {
  const supabase = getServerSupabaseClient();
  if (!supabase) return null;

  try {
    const {
      data: { user: supaUser },
      error,
    } = await supabase.auth.getUser(bearerToken);
    if (error || !supaUser?.id) return null;

    const uid = `supabase_${supaUser.id}`;
    const isGuest = Boolean(supaUser.is_anonymous || (!supaUser.email && !supaUser.phone));
    const isVerified = Boolean(supaUser.email_confirmed_at || supaUser.phone_confirmed_at);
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
          emailVerified: isVerified,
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
        sv: found.sessionVersion ?? 0,
        exp: Date.now() + 3600 * 1000,
      },
      user: sanitizeUser(found),
      authUser: supaUser,
    };
  } catch (error) {
    console.error('Supabase authentication error:', error);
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
  if (bearerToken && cookieToken && bearerToken !== cookieToken) {
    const bPayload = verifySessionToken(bearerToken);
    const cPayload = verifySessionToken(cookieToken);
    if (!bPayload || !cPayload || bPayload.userId !== cPayload.userId || bPayload.uid !== cPayload.uid) {
      return null;
    }
  }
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
      if (
        found &&
        !found.isSuspended &&
        payload.sv === (found.sessionVersion ?? 0)
      ) {
        return sanitizeUser(found);
      }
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
  if (bearerToken && cookieToken && bearerToken !== cookieToken) {
    const bearerPayload = verifySessionToken(bearerToken);
    const cookiePayload = verifySessionToken(cookieToken);
    if (
      !bearerPayload ||
      !cookiePayload ||
      bearerPayload.userId !== cookiePayload.userId ||
      bearerPayload.uid !== cookiePayload.uid
    ) {
      return res.status(401).json({
        error: 'Conflicting session credentials. Please sign in again.',
        code: 'CONFLICTING_CREDENTIALS',
      });
    }
  }
  const token = bearerToken || cookieToken;

  if (!token) {
    return res.status(401).json({
      error: 'Authentication required',
      code: 'MISSING_TOKEN',
    });
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    if (bearerToken) {
      const supaResolved = await resolveSupabaseUser(bearerToken);
      if (supaResolved) {
        if (supaResolved.user.isSuspended) {
          return res.status(403).json({
            error: 'Account is suspended by an administrator.',
            code: 'ACCOUNT_SUSPENDED',
          });
        }
        const supaPath = (req.path || '').toLowerCase().replace(/\/+$/, '');
        const supaExempt =
          supaPath === '/me' ||
          supaPath === '/auth/logout' ||
          supaPath === '/auth/verify-email' ||
          supaPath === '/auth/resend-verification';
        if (
          process.env.REQUIRE_VERIFIED_EMAIL === 'true' &&
          !supaResolved.user.isGuest &&
          !supaResolved.user.emailVerified &&
          !supaExempt
        ) {
          return res.status(403).json({
            error: 'Please verify your email address to continue.',
            code: 'EMAIL_NOT_VERIFIED',
          });
        }
        req.session = supaResolved.session;
        req.dbUser = supaResolved.user;
        req.authUser = supaResolved.authUser;
        req.accessToken = bearerToken;
        return next();
      }
    }
    return res.status(401).json({
      error: 'Session invalid or expired',
      code: 'INVALID_SESSION',
    });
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
      return res.status(401).json({
        error: 'Session invalid or expired',
        code: 'INVALID_SESSION',
      });
    }
    if (payload.sv !== (found.sessionVersion ?? 0)) {
      clearSessionCookie(req, res);
      return res.status(401).json({
        error: 'Session revoked. Please sign in again.',
        code: 'SESSION_REVOKED',
      });
    }
    if (found.isSuspended) {
      return res.status(403).json({
        error: 'Account is suspended by an administrator.',
        code: 'ACCOUNT_SUSPENDED',
      });
    }

    const reqPath = (req.path || '').toLowerCase().replace(/\/+$/, '');
    const emailVerificationExempt =
      reqPath === '/me' ||
      reqPath === '/auth/logout' ||
      reqPath === '/auth/verify-email' ||
      reqPath === '/auth/resend-verification';
    if (
      process.env.REQUIRE_VERIFIED_EMAIL === 'true' &&
      !found.isGuest &&
      !found.emailVerified &&
      !emailVerificationExempt
    ) {
      return res.status(403).json({
        error: 'Please verify your email address to continue.',
        code: 'EMAIL_NOT_VERIFIED',
      });
    }

    req.session = payload;
    req.dbUser = sanitizeUser(found);
    if (bearerToken) {
      req.accessToken = bearerToken;
    }
    next();
  } catch (error) {
    if (isTransientDbConnectionError(error)) {
      return res.status(503).json({ error: 'Database is starting up. Please retry in a moment.' });
    }
    console.error('Error verifying Vusani session token:', error);
    return res.status(500).json({ error: 'Authentication service unavailable' });
  }
};

export function requireVerifiedAccount(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  if (!req.authUser && !req.dbUser) {
    return res.status(401).json({
      error: 'Authentication required',
      code: 'MISSING_TOKEN',
    });
  }

  if (req.authUser) {
    if (!req.authUser.email_confirmed_at && !req.authUser.phone_confirmed_at) {
      return res.status(403).json({
        error: 'Please verify your account first',
        code: 'ACCOUNT_NOT_VERIFIED',
      });
    }
    return next();
  }

  if (req.dbUser?.isGuest || !req.dbUser?.emailVerified) {
    return res.status(403).json({
      error: 'Please verify your account first',
      code: 'ACCOUNT_NOT_VERIFIED',
    });
  }

  return next();
}

export function requireRole(...roles: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.authUser && !req.dbUser) {
      return res.status(401).json({
        error: 'Authentication required',
        code: 'MISSING_TOKEN',
      });
    }

    const appMetadataRole = req.authUser?.app_metadata?.role;
    const role =
      typeof appMetadataRole === 'string' && appMetadataRole.trim()
        ? appMetadataRole.trim()
        : req.dbUser?.role;

    if (!role || !roles.includes(role)) {
      return res.status(403).json({
        error: 'You do not have permission',
        code: 'INSUFFICIENT_PERMISSIONS',
      });
    }

    return next();
  };
}

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (!req.dbUser || req.dbUser.role !== 'admin') {
    return res.status(403).json({
      error: 'Forbidden: Administrator access required',
      code: 'INSUFFICIENT_PERMISSIONS',
    });
  }
  next();
};
