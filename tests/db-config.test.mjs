import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  formatMaskedDbTarget,
  maskDbHost,
  resolveDbConfig,
  toDrizzleCredentials,
} from '../src/db/config.ts';

test('DATABASE_URL takes priority over SQL_* and adds sslmode=verify-full for remote hosts', () => {
  const cfg = resolveDbConfig({
    DATABASE_URL: 'postgresql://secretuser:secretpass@dpg-ct9abc123.oregon-postgres.render.com:5432/vusani_prod',
    SQL_HOST: 'localhost',
    SQL_DB_NAME: 'local_db',
    SQL_USER: 'local_user',
    SQL_PASSWORD: 'local_password',
  });
  assert.equal(cfg.source, 'DATABASE_URL');
  const parsed = new URL(cfg.url);
  assert.equal(parsed.searchParams.get('sslmode'), 'verify-full');
  assert.equal(cfg.target.maskedHost, 'dpg-***.oregon-postgres.render.com');
  assert.equal(cfg.target.port, '5432');
  assert.equal(cfg.target.database, 'vusani_prod');

  const logLine = formatMaskedDbTarget(cfg.target);
  assert.equal(logLine.includes('secretuser'), false);
  assert.equal(logLine.includes('secretpass'), false);
  assert.equal(logLine.includes('postgresql://'), false);
  assert.match(logLine, /source=DATABASE_URL/);
});

test('DATABASE_URL preserves existing sslmode and does not force SSL on localhost', () => {
  const preserved = resolveDbConfig({
    DATABASE_URL: 'postgresql://u:p@dpg-xyz99.oregon-postgres.render.com/app?sslmode=require',
  });
  assert.equal(new URL(preserved.url).searchParams.get('sslmode'), 'require');

  const local = resolveDbConfig({
    DATABASE_URL: 'postgresql://u:p@localhost:5433/app_dev',
  });
  assert.equal(new URL(local.url).searchParams.get('sslmode'), null);
  assert.equal(local.isLocalOrSocket, true);
  assert.equal(local.target.port, '5433');
  assert.equal(local.target.maskedHost, 'loca***');
});

test('SQL_* fallback builds URL and preserves CA cert behavior for drizzle', () => {
  const cfg = resolveDbConfig({
    SQL_HOST: 'db.example.supabase.co',
    SQL_PORT: '6543',
    SQL_DB_NAME: 'postgres',
    SQL_USER: 'app_user',
    SQL_PASSWORD: 'p@ss:word',
    SQL_CA_CERT: '-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----',
  });
  assert.equal(cfg.source, 'SQL_*');
  assert.equal(cfg.port, 6543);
  assert.equal(cfg.target.maskedHost, 'db***.example.supabase.co');
  const creds = toDrizzleCredentials(cfg);
  assert.equal(creds.ssl.rejectUnauthorized, true);
  assert.equal(creds.ssl.ca.includes('\n'), true);
});

test('Fails fast listing missing variable names only when config is incomplete', () => {
  assert.throws(
    () => resolveDbConfig({ SQL_HOST: 'localhost', SQL_DB_NAME: 'mydb' }),
    /missing:\s*SQL_USER,\s*SQL_PASSWORD/
  );
  assert.throws(
    () => resolveDbConfig({}),
    /DATABASE_URL.*missing:\s*SQL_HOST,\s*SQL_DB_NAME,\s*SQL_USER,\s*SQL_PASSWORD/
  );
});

test('maskDbHost masks Unix sockets and short hosts without exposing secrets', () => {
  assert.equal(maskDbHost('/cloudsql/proj:region:instance'), '/clo***');
  assert.equal(maskDbHost('db.internal.example.com'), 'db***.internal.example.com');
  assert.equal(maskDbHost('dpg-123456.frankfurt-postgres.render.com'), 'dpg-***.frankfurt-postgres.render.com');
});

test('Both drizzle.config.ts and src/db/index.ts import shared resolveDbConfig', () => {
  const drizzleCfg = fs.readFileSync('drizzle.config.ts', 'utf8');
  const dbIndex = fs.readFileSync('src/db/index.ts', 'utf8');
  assert.match(drizzleCfg, /resolveDbConfig/);
  assert.match(dbIndex, /resolveDbConfig/);
  assert.match(dbIndex, /formatMaskedDbTarget/);
});
