import crypto from 'crypto';
import { eq, like, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { platformSettings } from '../db/schema.ts';

const PREFIX = 'login_rl:';

export interface LoginRateState {
  count: number;
  resetAt: number;
}

function hashKey(rawKey: string): string {
  return `${PREFIX}${crypto.createHash('sha256').update(rawKey, 'utf8').digest('hex').slice(0, 32)}`;
}

const emergencyFallback = new Map<string, LoginRateState>();
const EMERGENCY_MAX_KEYS = 2000;

function checkEmergencyLock(keys: string[], now: number): { locked: boolean; retryAfterSec: number } {
  for (const key of keys) {
    const entry = emergencyFallback.get(key);
    if (entry && entry.resetAt > now && entry.count >= 5) {
      return { locked: true, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
    }
  }
  return { locked: false, retryAfterSec: 0 };
}

function recordEmergencyFailure(keys: string[], now: number, lockoutMs: number): void {
  if (emergencyFallback.size >= EMERGENCY_MAX_KEYS) {
    for (const [k, v] of emergencyFallback) {
      if (v.resetAt <= now) emergencyFallback.delete(k);
    }
  }
  for (const key of keys) {
    const prev = emergencyFallback.get(key);
    const active = prev && prev.resetAt > now;
    emergencyFallback.set(
      key,
      active ? { count: prev.count + 1, resetAt: prev.resetAt } : { count: 1, resetAt: now + lockoutMs }
    );
  }
}

/**
 * Shared PostgreSQL-backed login rate-limit store.
 * Works across multiple server instances immediately using platform_settings
 * with SHA-256 hashed keys so no raw email or IP address is persisted.
 * If the database is temporarily unreachable, enforces a bounded in-process
 * emergency throttle rather than failing open.
 */
export async function getLoginFailureState(
  normalizedEmail: string,
  clientIp: string
): Promise<{ locked: boolean; retryAfterSec: number }> {
  const now = Date.now();
  const keys = [hashKey(normalizedEmail), hashKey(`${normalizedEmail}::${clientIp}`)];
  try {
    const [emailRow] = await db
      .select({ value: platformSettings.value })
      .from(platformSettings)
      .where(eq(platformSettings.key, keys[0]))
      .limit(1);
    const [pairRow] = await db
      .select({ value: platformSettings.value })
      .from(platformSettings)
      .where(eq(platformSettings.key, keys[1]))
      .limit(1);

    for (const row of [pairRow, emailRow]) {
      const val = (row?.value || {}) as Partial<LoginRateState>;
      if (typeof val.resetAt === 'number' && val.resetAt > now && Number(val.count || 0) >= 5) {
        return {
          locked: true,
          retryAfterSec: Math.max(1, Math.ceil((val.resetAt - now) / 1000)),
        };
      }
    }
    return checkEmergencyLock(keys, now);
  } catch (err) {
    console.warn(
      '[SECURITY_ALERT] Login rate-limit DB read failed; enforcing emergency in-process throttle:',
      (err as Error)?.message
    );
    return checkEmergencyLock(keys, now);
  }
}

export async function recordLoginFailure(
  normalizedEmail: string,
  clientIp: string,
  lockoutMs: number
): Promise<void> {
  const now = Date.now();
  const keys = [hashKey(normalizedEmail), hashKey(`${normalizedEmail}::${clientIp}`)];
  recordEmergencyFailure(keys, now, lockoutMs);
  try {
    for (const key of keys) {
      await db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ value: platformSettings.value })
          .from(platformSettings)
          .where(eq(platformSettings.key, key))
          .limit(1);
        const prev = (existing?.value || {}) as Partial<LoginRateState>;
        const active = typeof prev.resetAt === 'number' && prev.resetAt > now;
        const next: LoginRateState = active
          ? { count: Number(prev.count || 0) + 1, resetAt: prev.resetAt! }
          : { count: 1, resetAt: now + lockoutMs };
        await tx
          .insert(platformSettings)
          .values({ key, value: next, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: platformSettings.key,
            set: { value: next, updatedAt: new Date() },
          });
      });
    }
  } catch (err) {
    console.warn(
      '[SECURITY_ALERT] Login rate-limit DB write failed; failure retained in emergency throttle:',
      (err as Error)?.message
    );
  }
}

export async function clearLoginFailures(normalizedEmail: string, clientIp: string): Promise<void> {
  const keys = [hashKey(normalizedEmail), hashKey(`${normalizedEmail}::${clientIp}`)];
  try {
    for (const key of keys) {
      await db.delete(platformSettings).where(eq(platformSettings.key, key));
    }
  } catch {
    // Non-fatal cleanup error
  }
}

export async function countActiveLoginLockouts(maxFailures = 5): Promise<number> {
  const now = Date.now();
  try {
    const rows = await db
      .select({ value: platformSettings.value })
      .from(platformSettings)
      .where(like(platformSettings.key, `${PREFIX}%`));
    let active = 0;
    for (const row of rows) {
      const val = (row.value || {}) as Partial<LoginRateState>;
      if (typeof val.resetAt === 'number' && val.resetAt > now && Number(val.count || 0) >= maxFailures) {
        active += 1;
      }
    }
    return active;
  } catch {
    return 0;
  }
}

export async function pruneExpiredLoginFailures(): Promise<void> {
  const now = Date.now();
  try {
    await db
      .delete(platformSettings)
      .where(
        sql`${platformSettings.key} LIKE ${`${PREFIX}%`} AND COALESCE((${platformSettings.value}->>'resetAt')::bigint, 0) < ${now}`
      );
  } catch {
    // Non-fatal periodic cleanup
  }
}

const SHARED_RL_PREFIX = 'shared_rl:';
const sharedEmergencyFallback = new Map<string, LoginRateState>();
const SHARED_EMERGENCY_MAX_KEYS = 4000;

/**
 * Shared DB-backed fixed-window rate limiter (V6 Problem 11).
 * Persists hashed bucket keys in PostgreSQL so sensitive limits (auth, OTP, reset, payments)
 * survive restarts and stay consistent across multiple server instances.
 * Falls back to a bounded in-process map if the DB is transiently unreachable.
 */
export async function checkSharedRateLimit(input: {
  bucket: string;
  key: string;
  windowMs: number;
  max: number;
}): Promise<{ allowed: boolean; retryAfterSec: number; count: number }> {
  const now = Date.now();
  const hashedKey = `${SHARED_RL_PREFIX}${crypto
    .createHash('sha256')
    .update(`${input.bucket}::${input.key}`, 'utf8')
    .digest('hex')
    .slice(0, 32)}`;

  const runEmergency = () => {
    if (sharedEmergencyFallback.size >= SHARED_EMERGENCY_MAX_KEYS) {
      for (const [k, v] of sharedEmergencyFallback) {
        if (v.resetAt <= now) sharedEmergencyFallback.delete(k);
      }
    }
    const prev = sharedEmergencyFallback.get(hashedKey);
    const active = prev && prev.resetAt > now;
    const next: LoginRateState = active
      ? { count: prev.count + 1, resetAt: prev.resetAt }
      : { count: 1, resetAt: now + input.windowMs };
    sharedEmergencyFallback.set(hashedKey, next);
    const retryAfterSec = Math.max(1, Math.ceil((next.resetAt - now) / 1000));
    return { allowed: next.count <= input.max, retryAfterSec, count: next.count };
  };

  try {
    const result = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ value: platformSettings.value })
        .from(platformSettings)
        .where(eq(platformSettings.key, hashedKey))
        .limit(1);
      const prev = (existing?.value || {}) as Partial<LoginRateState>;
      const active = typeof prev.resetAt === 'number' && prev.resetAt > now;
      const next: LoginRateState = active
        ? { count: Number(prev.count || 0) + 1, resetAt: prev.resetAt! }
        : { count: 1, resetAt: now + input.windowMs };
      await tx
        .insert(platformSettings)
        .values({ key: hashedKey, value: next, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: platformSettings.key,
          set: { value: next, updatedAt: new Date() },
        });
      const retryAfterSec = Math.max(1, Math.ceil((next.resetAt - now) / 1000));
      return { allowed: next.count <= input.max, retryAfterSec, count: next.count };
    });
    return result;
  } catch (err) {
    console.warn(
      '[SECURITY_ALERT] Shared rate-limit DB unavailable; using bounded emergency throttle:',
      (err as Error)?.message
    );
    return runEmergency();
  }
}

export async function pruneExpiredSharedRateLimits(): Promise<void> {
  const now = Date.now();
  try {
    await db
      .delete(platformSettings)
      .where(
        sql`${platformSettings.key} LIKE ${`${SHARED_RL_PREFIX}%`} AND COALESCE((${platformSettings.value}->>'resetAt')::bigint, 0) < ${now}`
      );
  } catch {
    // Non-fatal cleanup
  }
}

