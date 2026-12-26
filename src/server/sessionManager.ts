import crypto from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { signSessionToken, SESSION_TTL_MS } from '../lib/session.ts';

/**
 * Centralized server-side session lifecycle manager (V6 Problem 2).
 *
 * Policy:
 * - Every login / register / OAuth / OTP sign-in mints a signed token carrying `sv` (sessionVersion),
 *   a unique session ID (`jti`), and issuance time (`iat`).
 * - Logout, password reset, privilege changes, and account suspension increment `users.sessionVersion`
 *   in PostgreSQL so previously issued cookies/tokens are rejected even if manually replayed.
 * - Password changes increment `sessionVersion` (invalidating all other devices) and rotate a fresh
 *   token for the active device.
 */
export const SESSION_POLICY = {
  ttlMs: SESSION_TTL_MS,
  cookieName: 'vusani_session',
  invalidateOnLogout: true,
  invalidateOnPasswordReset: true,
  rotateOnPasswordChange: true,
  invalidateOnPrivilegeChange: true,
  invalidateOnSuspension: true,
} as const;

export function issueSessionForUser(user: {
  id: number;
  uid: string;
  isGuest: boolean;
  sessionVersion?: number | null;
}, ttlMs: number = SESSION_TTL_MS): string {
  return signSessionToken({
    userId: user.id,
    uid: user.uid,
    isGuest: Boolean(user.isGuest),
    sessionVersion: Number.isInteger(user.sessionVersion) ? Number(user.sessionVersion) : 0,
    ttlMs,
  });
}

export async function revokeAllUserSessions(
  userId: number,
  tx: any = db
): Promise<number> {
  const [updated] = await tx
    .update(users)
    .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, userId))
    .returning({ sessionVersion: users.sessionVersion });
  return Number(updated?.sessionVersion ?? 0);
}

export async function rotateUserSession(
  user: { id: number; uid: string; isGuest: boolean },
  tx: any = db
): Promise<{ token: string; sessionVersion: number }> {
  const nextVersion = await revokeAllUserSessions(user.id, tx);
  const token = issueSessionForUser({
    id: user.id,
    uid: user.uid,
    isGuest: user.isGuest,
    sessionVersion: nextVersion,
  });
  return { token, sessionVersion: nextVersion };
}

export function generateSessionJti(): string {
  return crypto.randomUUID();
}
