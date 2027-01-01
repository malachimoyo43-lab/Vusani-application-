import { defineConfig } from 'drizzle-kit';
import 'dotenv/config';

const sqlHost = process.env.SQL_HOST?.trim();
const sqlDbName = process.env.SQL_DB_NAME?.trim();
const sqlUser = process.env.SQL_USER?.trim();
const sqlPassword = process.env.SQL_PASSWORD;

if (!sqlHost) {
  throw new Error('SQL_HOST must be set in environment variables.');
}
if (!sqlDbName) {
  throw new Error('SQL_DB_NAME must be set in environment variables.');
}
if (!sqlUser) {
  throw new Error('SQL_USER must be set in environment variables.');
}
if (!sqlPassword) {
  throw new Error('SQL_PASSWORD must be set in environment variables.');
}

const sqlPortRaw = process.env.SQL_PORT?.trim();
const sqlPort =
  sqlPortRaw && /^\d+$/.test(sqlPortRaw) && Number(sqlPortRaw) > 0 && Number(sqlPortRaw) <= 65535
    ? Number(sqlPortRaw)
    : undefined;

const isUnixSocket = sqlHost.startsWith('/');
const isLocalHost =
  sqlHost === 'localhost' || sqlHost === '127.0.0.1' || sqlHost === '::1';
const formattedHost = sqlHost.includes(':') && !sqlHost.startsWith('[') ? `[${sqlHost}]` : sqlHost;

const buildUrl = () => {
  const auth = `${encodeURIComponent(sqlUser)}:${encodeURIComponent(sqlPassword)}`;
  const dbPath = encodeURIComponent(sqlDbName);
  if (isUnixSocket) {
    const params = new URLSearchParams({ host: sqlHost });
    if (sqlPort) params.set('port', String(sqlPort));
    return `postgresql://${auth}@/${dbPath}?${params.toString()}`;
  }
  const portPart = sqlPort ? `:${sqlPort}` : '';
  const query = isLocalHost ? '' : '?sslmode=verify-full';
  return `postgresql://${auth}@${formattedHost}${portPart}/${dbPath}${query}`;
};

const sqlCaCert = process.env.SQL_CA_CERT?.replace(/\\n/g, '\n');

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: sqlCaCert
    ? {
        host: sqlHost,
        ...(sqlPort ? { port: sqlPort } : {}),
        user: sqlUser,
        password: sqlPassword,
        database: sqlDbName,
        ssl: { ca: sqlCaCert, rejectUnauthorized: true },
      }
    : {
        url: buildUrl(),
      },
  verbose: true,
});
