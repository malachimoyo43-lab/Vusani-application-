import crypto from 'node:crypto';
import type { InferSelectModel } from 'drizzle-orm';
import type { users } from '../db/schema.ts';

export type DbUser = InferSelectModel<typeof users>;
export type SafeUser = Omit<DbUser, 'passwordHash'> & {
  marketingOptIn?: boolean;
  termsAcceptedAt?: string | null;
  privacyAcceptedAt?: string | null;
  ageConfirmed?: boolean;
};

export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
export const SCRYPT_OPTIONS = {
  N: 32768,
  r: 8,
  p: 1,
  maxmem: 64 * 1024 * 1024,
} as const;
const LEGACY_SCRYPT_OPTIONS = {
  N: 16384,
  r: 8,
  p: 1,
  maxmem: 32 * 1024 * 1024,
} as const;

const DEV_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');
let warnedMissingSecret = false;

export function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  if (secret && Buffer.byteLength(secret, 'utf8') >= 32) {
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET must contain at least 32 bytes.');
  }
  if (!warnedMissingSecret) {
    warnedMissingSecret = true;
    console.warn(
      '[SECURITY] SESSION_SECRET is missing or shorter than 32 bytes; using ephemeral dev secret. Set SESSION_SECRET (>= 32 bytes) before production.'
    );
  }
  return DEV_FALLBACK_SECRET;
}

export function validatePassword(password: string): string | null {
  if (typeof password !== 'string') {
    return 'Invalid password.';
  }
  if (password.length < 12 || password.length > 128) {
    return 'Password must contain 12–128 characters.';
  }
  if (!/[a-z]/.test(password)) {
    return 'Include at least one lowercase letter.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Include at least one uppercase letter.';
  }
  if (!/[0-9]/.test(password)) {
    return 'Include at least one number.';
  }
  return null;
}

export interface SessionPayload {
  userId: number;
  uid: string;
  isGuest: boolean;
  sv: number;
  exp: number;
  iat?: number;
  jti?: string;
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
  const hash = crypto.scryptSync(password, salt, 64, SCRYPT_OPTIONS).toString('hex');
  return `scrypt$32768$8$1$${salt}$${hash}`;
}

export function needsPasswordRehash(storedHash: string | null | undefined): boolean {
  if (!storedHash || typeof storedHash !== 'string') return true;
  return !storedHash.startsWith('scrypt$32768$8$1$');
}

export function verifyPassword(
  password: string,
  storedHash: string | null | undefined
): boolean {
  if (!storedHash || typeof password !== 'string') {
    return false;
  }
  try {
    const parts = storedHash.split('$');
    let salt: string;
    let expectedHex: string;
    let options: crypto.ScryptOptions = SCRYPT_OPTIONS;

    if (parts.length === 6 && parts[0] === 'scrypt') {
      const [, nRaw, rRaw, pRaw, storedSalt, storedExpected] = parts;
      const N = Number(nRaw);
      const r = Number(rRaw);
      const p = Number(pRaw);
      if (
        !Number.isInteger(N) ||
        !Number.isInteger(r) ||
        !Number.isInteger(p) ||
        N < 16384 ||
        N > 131072 ||
        (N & (N - 1)) !== 0 ||
        r < 1 ||
        r > 16 ||
        p < 1 ||
        p > 4 ||
        !storedSalt ||
        !storedExpected
      ) {
        return false;
      }
      salt = storedSalt;
      expectedHex = storedExpected;
      options = {
        N,
        r,
        p,
        maxmem: Math.max(64 * 1024 * 1024, 256 * N * r),
      };
    } else if (storedHash.includes(':')) {
      // Legacy scrypt format: salt:derivedHex (Node default N=16384, r=8, p=1)
      const [legacySalt, legacyExpected] = storedHash.split(':');
      if (!legacySalt || !legacyExpected) return false;
      salt = legacySalt;
      expectedHex = legacyExpected;
      options = LEGACY_SCRYPT_OPTIONS;
    } else {
      return false;
    }

    const derived = crypto.scryptSync(password, salt, 64, options);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function createOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function hashActionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function signSessionToken(input: {
  userId: number;
  uid: string;
  isGuest: boolean;
  sessionVersion?: number;
  ttlMs?: number;
  jti?: string;
}): string {
  const now = Date.now();
  const payload: SessionPayload = {
    userId: input.userId,
    uid: input.uid,
    isGuest: input.isGuest,
    sv: typeof input.sessionVersion === 'number' && Number.isInteger(input.sessionVersion)
      ? input.sessionVersion
      : 0,
    iat: now,
    jti: input.jti || crypto.randomUUID(),
    exp: now + (typeof input.ttlMs === 'number' ? input.ttlMs : SESSION_TTL_MS),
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
      typeof decoded.isGuest !== 'boolean' ||
      typeof decoded.sv !== 'number' ||
      !Number.isInteger(decoded.sv) ||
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
