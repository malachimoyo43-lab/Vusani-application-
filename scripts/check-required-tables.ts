import 'dotenv/config';
import { Client, type ClientConfig } from 'pg';
import { formatMaskedDbTarget, resolveDbConfig } from '../src/db/config.ts';

const REQUIRED_TABLES = [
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

async function main() {
  const dbConfig = resolveDbConfig();
  console.log(formatMaskedDbTarget(dbConfig.target));

  const clientConfig: ClientConfig =
    dbConfig.source === 'DATABASE_URL'
      ? { connectionString: dbConfig.url }
      : {
          host: dbConfig.host,
          ...(dbConfig.port ? { port: dbConfig.port } : {}),
          user: dbConfig.user,
          password: dbConfig.password,
          database: dbConfig.database,
          ssl: dbConfig.caCert
            ? { ca: dbConfig.caCert, rejectUnauthorized: true }
            : dbConfig.isLocalOrSocket
              ? undefined
              : { rejectUnauthorized: true },
        };

  const client = new Client({
    ...clientConfig,
    connectionTimeoutMillis: 15000,
  });

  try {
    await client.connect();
    const res = await client.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = ANY($1)`,
      [Array.from(REQUIRED_TABLES)]
    );

    const found = new Set(res.rows.map((r) => r.table_name));
    const missing = REQUIRED_TABLES.filter((name) => !found.has(name));

    console.log(`Found ${found.size}/${REQUIRED_TABLES.length}`);
    if (missing.length > 0) {
      console.log(`Missing: ${missing.join(', ')}`);
      process.exitCode = 1;
    } else {
      console.log('Missing: none');
    }
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('Table check failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
