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

/**
 * Shared PostgreSQL-backed login rate-limit store.
 * Works across multiple server instances immediately using platform_settings
 * with SHA-256 hashed keys so no raw email or IP address is persisted.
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
    return { locked: false, retryAfterSec: 0 };
  } catch (err) {
    console.warn('[RATE_LIMIT] DB read failed, failing open for availability:', (err as Error)?.message);
    return { locked: false, retryAfterSec: 0 };
  }
}

export async function recordLoginFailure(
  normalizedEmail: string,
  clientIp: string,
  lockoutMs: number
): Promise<void> {
  const now = Date.now();
  const keys = [hashKey(normalizedEmail), hashKey(`${normalizedEmail}::${clientIp}`)];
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
    console.warn('[RATE_LIMIT] DB failure write skipped:', (err as Error)?.message);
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
