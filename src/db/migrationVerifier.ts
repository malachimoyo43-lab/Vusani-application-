import { createPool } from './index.ts';

/**
 * Startup & admin database integrity + migration version verifier (V6 Problems 9 & 10).
 * Checks beyond table existence: critical columns, unique indexes, check constraints,
 * foreign keys, and schema_migrations version records.
 */

export const EXPECTED_MIGRATION_VERSION = '004_migration_tracking';

const REQUIRED_COLUMNS: ReadonlyArray<{ table: string; column: string }> = [
  { table: 'users', column: 'session_version' },
  { table: 'users', column: 'password_hash' },
  { table: 'users', column: 'is_suspended' },
  { table: 'marketplace_listings', column: 'stock' },
  { table: 'marketplace_listings', column: 'price_usd' },
  { table: 'marketplace_orders', column: 'idempotency_key' },
  { table: 'marketplace_orders', column: 'status' },
  { table: 'videos', column: 'video_url' },
  { table: 'financial_ledger', column: 'amount_cents' },
  { table: 'financial_ledger', column: 'reference' },
  { table: 'mukando_contributions', column: 'reference' },
  { table: 'mukando_payouts', column: 'status' },
];

const REQUIRED_CHECK_CONSTRAINTS = [
  'chk_listings_price_nonneg',
  'chk_listings_stock_nonneg',
  'chk_orders_qty_pos',
  'chk_orders_amounts_nonneg',
  'chk_videos_price_nonneg',
  'chk_users_credits_nonneg',
] as const;

const REQUIRED_UNIQUE_INDEX_TARGETS = [
  { table: 'marketplace_orders', column: 'idempotency_key' },
  { table: 'mukando_contributions', column: 'reference' },
  { table: 'mukando_payouts', column: 'reference' },
  { table: 'wallet_ledger', column: 'reference' },
  { table: 'financial_ledger', column: 'reference' },
] as const;

export interface DatabaseIntegrityReport {
  checkedAt: string;
  ok: boolean;
  migrationTableExists: boolean;
  recordedMigrations: string[];
  expectedMigrationVersion: string;
  migrationUpToDate: boolean;
  missingColumns: string[];
  missingCheckConstraints: string[];
  missingUniqueProtections: string[];
  foreignKeyCount: number;
}

export async function verifyDatabaseIntegrity(): Promise<DatabaseIntegrityReport> {
  const pool = createPool();

  const [colsRes, constraintsRes, uniqueIdxRes, fkRes, migTableRes] = await Promise.all([
    pool.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name
       FROM information_schema.columns
       WHERE table_schema = 'public'`
    ),
    pool.query<{ conname: string }>(
      `SELECT conname FROM pg_constraint WHERE contype = 'c'`
    ),
    pool.query<{ tablename: string; indexdef: string }>(
      `SELECT tablename, indexdef
       FROM pg_indexes
       WHERE schemaname = 'public' AND indexdef ILIKE '%UNIQUE%'`
    ),
    pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM pg_constraint WHERE contype = 'f'`
    ),
    pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name = 'schema_migrations'
       ) AS exists`
    ),
  ]);

  const colSet = new Set(colsRes.rows.map((r) => `${r.table_name}.${r.column_name}`));
  const missingColumns = REQUIRED_COLUMNS
    .map((c) => `${c.table}.${c.column}`)
    .filter((key) => !colSet.has(key));

  const checkSet = new Set(constraintsRes.rows.map((r) => r.conname));
  const missingCheckConstraints = REQUIRED_CHECK_CONSTRAINTS.filter((c) => !checkSet.has(c));

  const missingUniqueProtections = REQUIRED_UNIQUE_INDEX_TARGETS
    .filter(
      (target) =>
        !uniqueIdxRes.rows.some(
          (idx) =>
            idx.tablename === target.table &&
            idx.indexdef.toLowerCase().includes(target.column.toLowerCase())
        )
    )
    .map((t) => `${t.table}.${t.column}`);

  const migrationTableExists = Boolean(migTableRes.rows[0]?.exists);
  let recordedMigrations: string[] = [];
  if (migrationTableExists) {
    const migRows = await pool.query<{ version: string }>(
      `SELECT version FROM schema_migrations ORDER BY id ASC`
    );
    recordedMigrations = migRows.rows.map((r) => r.version);
  }
  const migrationUpToDate = recordedMigrations.includes(EXPECTED_MIGRATION_VERSION);
  const foreignKeyCount = Number(fkRes.rows[0]?.count || 0);

  const ok =
    missingColumns.length === 0 &&
    missingCheckConstraints.length === 0 &&
    missingUniqueProtections.length === 0;

  return {
    checkedAt: new Date().toISOString(),
    ok,
    migrationTableExists,
    recordedMigrations,
    expectedMigrationVersion: EXPECTED_MIGRATION_VERSION,
    migrationUpToDate,
    missingColumns,
    missingCheckConstraints,
    missingUniqueProtections,
    foreignKeyCount,
  };
}
