import crypto from 'crypto';
import type { InferSelectModel } from 'drizzle-orm';
import type { users } from '../db/schema.ts';

export type DbUser = InferSelectModel<typeof users>;
export type SafeUser = Omit<DbUser, 'passwordHash'> & {
  marketingOptIn?: boolean;
  termsAcceptedAt?: string | null;
  privacyAcceptedAt?: string | null;
  ageConfirmed?: boolean;
};

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET || FALLBACK_SECRET;
}

export interface SessionPayload {
  userId: number;
  uid: string;
  isGuest: boolean;
  exp: number;
}

export function sanitizeUser(user: DbUser): SafeUser {
  const { passwordHash: _passwordHash, ...safe } = user;
  const steps =
    safe.registrationSteps && typeof safe.registrationSteps === 'object'
      ? (safe.registrationSteps as Record<string, any>)
      : {};
  return {
    ...safe,
    marketingOptIn: Boolean(steps._marketingOptIn),
    termsAcceptedAt: typeof steps._termsAcceptedAt === 'string' ? steps._termsAcceptedAt : null,
    privacyAcceptedAt: typeof steps._privacyAcceptedAt === 'string' ? steps._privacyAcceptedAt : null,
    ageConfirmed: Boolean(steps._ageConfirmed),
  };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function signSessionToken(input: {
  userId: number;
  uid: string;
  isGuest: boolean;
}): string {
  const payload: SessionPayload = {
    userId: input.userId,
    uid: input.uid,
    isGuest: input.isGuest,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encodedPayload, providedSignature] = parts;
  if (!encodedPayload || !providedSignature) return null;

  const expectedSignature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSignature);
  const expectedBuf = Buffer.from(expectedSignature);
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const decoded = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (
      typeof decoded.userId !== 'number' ||
      typeof decoded.uid !== 'string' ||
      typeof decoded.exp !== 'number'
    ) {
      return null;
    }
    if (decoded.exp <= Date.now()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}
