import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';
import { formatMaskedDbTarget, resolveDbConfig } from './config.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const TRANSIENT_CODES = new Set([
  'ENOENT',
  'ECONNREFUSED',
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  '57P01',
  '57P02',
  '57P03',
  '08006',
  '08003',
]);

export function isTransientDbConnectionError(err: any): boolean {
  const code = err?.code || err?.cause?.code;
  const msg = String(err?.message || err?.cause?.message || '');
  return (
    (typeof code === 'string' && TRANSIENT_CODES.has(code)) ||
    msg.includes('.s.PGSQL.5432') ||
    msg.includes('write EPIPE') ||
    msg.includes('ECONNRESET') ||
    msg.includes('Connection terminated')
  );
}

export async function withDbRetry<T>(fn: () => Promise<T>, retries = 2, delayMs = 350): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < retries && isTransientDbConnectionError(err)) {
        await new Promise((r) => setTimeout(r, delayMs * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export function sqlSsl() {
  const ca = process.env.SQL_CA_CERT?.replace(/\\n/g, '\n');
  if (ca) return { ca, rejectUnauthorized: true };
  const host = String(process.env.SQL_HOST || '').trim();
  const isUnixSocket = host.startsWith('/') || host.startsWith('/cloudsql/');
  if (
    process.env.REQUIRE_DB_TLS === 'true' ||
    (process.env.NODE_ENV === 'production' && host && !isUnixSocket && process.env.ALLOW_INSECURE_DB_TLS !== 'true')
  ) {
    throw new Error('SQL_CA_CERT is required for encrypted production database connections.');
  }
  if (process.env.NODE_ENV === 'production') {
    console.warn('[SECURITY] SQL_CA_CERT is not set: database traffic is not encrypted.');
  }
  return undefined;
}

const REQUIRED_SCHEMA_TABLES = [
  'users',
  'marketplace_listings',
  'marketplace_orders',
  'payment_orders',
  'wallet_ledger',
  'mukando_groups',
  'mukando_group_members',
  'mukando_contributions',
  'mukando_payouts',
  'auth_action_tokens',
] as const;

export async function assertRequiredSchema(): Promise<void> {
  const pool = createPool();
  const res = await withDbRetry(
    () =>
      pool.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
      ),
    5,
    400
  );
  const existing = new Set(res.rows.map((r) => r.table_name));
  const missing = REQUIRED_SCHEMA_TABLES.filter((t) => !existing.has(t));
  if (missing.length > 0) {
    throw new Error(`Required database tables missing: ${missing.join(', ')}. Run migrations before starting.`);
  }
}

export const createPool = () => {
  if (!global._postgresPool) {
    const dbConfig = resolveDbConfig();
    console.log(formatMaskedDbTarget(dbConfig.target));

    const basePoolOpts = {
      max: 10,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    };

    global._postgresPool =
      dbConfig.source === 'DATABASE_URL'
        ? new Pool({
            connectionString: dbConfig.url,
            ...basePoolOpts,
          })
        : new Pool({
            host: dbConfig.host,
            ...(dbConfig.port ? { port: dbConfig.port } : {}),
            user: dbConfig.user,
            password: dbConfig.password,
            database: dbConfig.database,
            ssl: sqlSsl(),
            ...basePoolOpts,
          });

    global._postgresPool.on('error', (err) => {
      if (isTransientDbConnectionError(err)) {
        console.warn('[DB] Idle SQL pool client closed by database server; pool will reconnect automatically.');
        return;
      }
      console.error('Unexpected error on idle SQL pool client:', err?.message || err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
