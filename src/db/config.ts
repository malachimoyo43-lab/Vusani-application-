export type DbConfigSource = 'DATABASE_URL' | 'SQL_*';

export interface MaskedDbTarget {
  source: DbConfigSource;
  maskedHost: string;
  port: string;
  database: string;
}

export interface ResolvedDbConfig {
  source: DbConfigSource;
  url?: string;
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  database: string;
  caCert?: string;
  isLocalOrSocket: boolean;
  target: MaskedDbTarget;
}

const REQUIRED_SQL_VARS = [
  'SQL_HOST',
  'SQL_DB_NAME',
  'SQL_USER',
  'SQL_PASSWORD',
] as const;

function parseOptionalPort(raw: string | undefined): number | undefined {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return undefined;
  if (!/^\d+$/.test(trimmed)) return undefined;
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < 1 || num > 65535) return undefined;
  return num;
}

function isLocalHost(host: string): boolean {
  const clean = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  return !clean || clean === 'localhost' || clean === '127.0.0.1' || clean === '::1';
}

function isUnixSocketHost(host: string): boolean {
  return host.startsWith('/') || host.startsWith('/cloudsql/');
}

/**
 * Mask a DB host for startup logs: first 4 chars of host + *** + domain.
 * Never includes credentials, query params, or full socket paths.
 */
export function maskDbHost(rawHost: string): string {
  const host = String(rawHost || '').trim();
  if (!host) return 'none***';
  if (isUnixSocketHost(host)) {
    return `${host.slice(0, 4)}***`;
  }
  const clean = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  const dotIdx = clean.indexOf('.');
  if (dotIdx === -1) {
    return `${clean.slice(0, 4)}***`;
  }
  const firstLabel = clean.slice(0, dotIdx);
  const domain = clean.slice(dotIdx);
  return `${firstLabel.slice(0, 4)}***${domain}`;
}

/**
 * Resolve PostgreSQL connection configuration with a single shared priority:
 * 1) DATABASE_URL (if set)
 * 2) Complete SQL_* variable set (SQL_HOST, SQL_DB_NAME, SQL_USER, SQL_PASSWORD, optional SQL_PORT, SQL_CA_CERT)
 */
export function resolveDbConfig(
  env: NodeJS.ProcessEnv = process.env
): ResolvedDbConfig {
  const databaseUrlRaw = env.DATABASE_URL?.trim();

  if (databaseUrlRaw) {
    let parsed: URL;
    try {
      parsed = new URL(databaseUrlRaw);
    } catch {
      throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL.');
    }
    if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
      throw new Error('DATABASE_URL must start with postgres:// or postgresql://.');
    }

    const socketHostParam = parsed.searchParams.get('host')?.trim() || '';
    const effectiveHost = parsed.hostname || socketHostParam;
    const isLocalOrSocket =
      isUnixSocketHost(effectiveHost) || isLocalHost(effectiveHost);

    if (!isLocalOrSocket && !parsed.searchParams.has('sslmode')) {
      parsed.searchParams.set('sslmode', 'verify-full');
    }

    const portNum = parseOptionalPort(parsed.port || parsed.searchParams.get('port') || undefined);
    const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, '')) || 'default';

    return {
      source: 'DATABASE_URL',
      url: parsed.toString(),
      port: portNum,
      database: dbName,
      isLocalOrSocket,
      target: {
        source: 'DATABASE_URL',
        maskedHost: maskDbHost(effectiveHost),
        port: portNum ? String(portNum) : '5432',
        database: dbName,
      },
    };
  }

  const missing = REQUIRED_SQL_VARS.filter((name) => !env[name] || !String(env[name]).trim());
  if (missing.length > 0) {
    throw new Error(
      `Database configuration missing. Set DATABASE_URL or all required SQL_* variables (missing: ${missing.join(', ')}).`
    );
  }

  const sqlHost = env.SQL_HOST!.trim();
  const sqlDbName = env.SQL_DB_NAME!.trim();
  const sqlUser = env.SQL_USER!.trim();
  const sqlPassword = env.SQL_PASSWORD!;
  const sqlPort = parseOptionalPort(env.SQL_PORT);
  const caCert = env.SQL_CA_CERT?.replace(/\\n/g, '\n');

  const isSocket = isUnixSocketHost(sqlHost);
  const isLocalOrSocket = isSocket || isLocalHost(sqlHost);

  const auth = `${encodeURIComponent(sqlUser)}:${encodeURIComponent(sqlPassword)}`;
  const dbPath = encodeURIComponent(sqlDbName);
  let url: string;
  if (isSocket) {
    const params = new URLSearchParams({ host: sqlHost });
    if (sqlPort) params.set('port', String(sqlPort));
    url = `postgresql://${auth}@/${dbPath}?${params.toString()}`;
  } else {
    const formattedHost =
      sqlHost.includes(':') && !sqlHost.startsWith('[') ? `[${sqlHost}]` : sqlHost;
    const portPart = sqlPort ? `:${sqlPort}` : '';
    const query = isLocalOrSocket ? '' : '?sslmode=verify-full';
    url = `postgresql://${auth}@${formattedHost}${portPart}/${dbPath}${query}`;
  }

  return {
    source: 'SQL_*',
    url,
    host: sqlHost,
    port: sqlPort,
    user: sqlUser,
    password: sqlPassword,
    database: sqlDbName,
    caCert: caCert || undefined,
    isLocalOrSocket,
    target: {
      source: 'SQL_*',
      maskedHost: maskDbHost(sqlHost),
      port: sqlPort ? String(sqlPort) : '5432',
      database: sqlDbName,
    },
  };
}

export function formatMaskedDbTarget(target: MaskedDbTarget): string {
  return `[DB] Connected target: host=${target.maskedHost} port=${target.port} db=${target.database} source=${target.source}`;
}

export function toDrizzleCredentials(config: ResolvedDbConfig) {
  if (config.source === 'SQL_*' && config.caCert) {
    return {
      host: config.host!,
      ...(config.port ? { port: config.port } : {}),
      user: config.user!,
      password: config.password!,
      database: config.database,
      ssl: { ca: config.caCert, rejectUnauthorized: true },
    };
  }
  return { url: config.url! };
}
