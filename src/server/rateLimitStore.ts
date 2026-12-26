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

function pruneAndCapMap(map: Map<string, LoginRateState>, maxKeys: number, now: number): void {
  if (map.size < maxKeys) return;
  for (const [k, v] of map) {
    if (v.resetAt <= now) map.delete(k);
  }
  while (map.size >= maxKeys) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function recordEmergencyFailure(keys: string[], now: number, lockoutMs: number): void {
  for (const key of keys) {
    const prev = emergencyFallback.get(key);
    const active = prev && prev.resetAt > now;
    if (!active) pruneAndCapMap(emergencyFallback, EMERGENCY_MAX_KEYS, now);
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
  const nextResetAt = now + lockoutMs;
  const keys = [hashKey(normalizedEmail), hashKey(`${normalizedEmail}::${clientIp}`)];
  recordEmergencyFailure(keys, now, lockoutMs);
  try {
    for (const key of keys) {
      await db.execute(sql`
        INSERT INTO platform_settings (key, value, updated_at)
        VALUES (${key}, jsonb_build_object('count', 1, 'resetAt', ${nextResetAt}::bigint), NOW())
        ON CONFLICT (key) DO UPDATE SET
          value = CASE
            WHEN COALESCE((platform_settings.value->>'resetAt')::bigint, 0) > ${now}::bigint
            THEN jsonb_build_object(
              'count', COALESCE((platform_settings.value->>'count')::int, 0) + 1,
              'resetAt', (platform_settings.value->>'resetAt')::bigint
            )
            ELSE jsonb_build_object('count', 1, 'resetAt', ${nextResetAt}::bigint)
          END,
          updated_at = NOW()
      `);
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
 * Persists hashed bucket keys in PostgreSQL using atomic upserts so sensitive limits
 * (auth, OTP, reset, payments) remain race-safe across multiple server instances and restarts.
 * Falls back to a strictly bounded in-process map if the DB is transiently unreachable.
 */
export async function checkSharedRateLimit(input: {
  bucket: string;
  key: string;
  windowMs: number;
  max: number;
}): Promise<{ allowed: boolean; retryAfterSec: number; count: number }> {
  const now = Date.now();
  const nextResetAt = now + input.windowMs;
  const hashedKey = `${SHARED_RL_PREFIX}${crypto
    .createHash('sha256')
    .update(`${input.bucket}::${input.key}`, 'utf8')
    .digest('hex')
    .slice(0, 32)}`;

  const runEmergency = () => {
    const prev = sharedEmergencyFallback.get(hashedKey);
    const active = prev && prev.resetAt > now;
    if (!active) pruneAndCapMap(sharedEmergencyFallback, SHARED_EMERGENCY_MAX_KEYS, now);
    const next: LoginRateState = active
      ? { count: prev.count + 1, resetAt: prev.resetAt }
      : { count: 1, resetAt: nextResetAt };
    sharedEmergencyFallback.set(hashedKey, next);
    const retryAfterSec = Math.max(1, Math.ceil((next.resetAt - now) / 1000));
    return { allowed: next.count <= input.max, retryAfterSec, count: next.count };
  };

  try {
    const result = await db.execute(sql`
      INSERT INTO platform_settings (key, value, updated_at)
      VALUES (${hashedKey}, jsonb_build_object('count', 1, 'resetAt', ${nextResetAt}::bigint), NOW())
      ON CONFLICT (key) DO UPDATE SET
        value = CASE
          WHEN COALESCE((platform_settings.value->>'resetAt')::bigint, 0) > ${now}::bigint
          THEN jsonb_build_object(
            'count', COALESCE((platform_settings.value->>'count')::int, 0) + 1,
            'resetAt', (platform_settings.value->>'resetAt')::bigint
          )
          ELSE jsonb_build_object('count', 1, 'resetAt', ${nextResetAt}::bigint)
        END,
        updated_at = NOW()
      RETURNING value
    `);
    const rows = (result as any)?.rows || (Array.isArray(result) ? result : []);
    const val = (rows[0]?.value || {}) as Partial<LoginRateState>;
    const count = Number(val.count || 1);
    const resetAt = typeof val.resetAt === 'number' ? val.resetAt : nextResetAt;
    const retryAfterSec = Math.max(1, Math.ceil((resetAt - now) / 1000));
    return { allowed: count <= input.max, retryAfterSec, count };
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

