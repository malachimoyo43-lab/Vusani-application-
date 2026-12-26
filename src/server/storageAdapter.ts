/**
 * Storage & hosting adapter abstraction (Phase 5 / Claude H3).
 * Ensures server-side privileged keys are never read from VITE_* variables
 * and makes ephemeral serverless deployments explicit rather than silently losing uploads.
 */

export type StorageBackendMode = 'supabase_storage' | 'local_disk';

export function isServerlessRuntime(): boolean {
  return Boolean(
    process.env.VERCEL ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.NETLIFY
  );
}

export function getSupabaseStorageServerConfig(): {
  url: string | null;
  serviceRoleKey: string | null;
  bucket: string;
} {
  const url = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  // Privileged service-role key MUST come only from non-VITE server environment variables.
  const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const bucket = String(process.env.SUPABASE_STORAGE_BUCKET || 'marketplace-media').trim();
  return {
    url: url || null,
    serviceRoleKey: serviceRoleKey || null,
    bucket: bucket || 'marketplace-media',
  };
}

export function getStorageMode(): StorageBackendMode {
  const cfg = getSupabaseStorageServerConfig();
  if (cfg.url && cfg.serviceRoleKey) {
    return 'supabase_storage';
  }
  return 'local_disk';
}

export function getStorageHealthReport() {
  const mode = getStorageMode();
  const serverless = isServerlessRuntime();
  const durable = mode === 'supabase_storage' || !serverless;
  return {
    mode,
    serverless,
    durable,
    warning: !durable
      ? 'Ephemeral serverless runtime detected without SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY configured. Local disk uploads will not persist across cold starts.'
      : null,
  };
}

function sanitizeStorageObjectPath(objectPath: string): string | null {
  const cleanPath = String(objectPath || '').trim().replace(/^\/+/, '');
  if (!cleanPath || cleanPath.includes('\0') || cleanPath.includes('\\')) return null;
  let decoded = cleanPath;
  try {
    decoded = decodeURIComponent(cleanPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const segments = decoded.split('/');
  if (segments.some((s) => !s || s === '.' || s === '..')) return null;
  return cleanPath;
}

export async function createServerSignedReadUrl(
  objectPath: string,
  expiresInSeconds = 3600
): Promise<{ ok: true; signedUrl: string } | { ok: false; error: string }> {
  const cfg = getSupabaseStorageServerConfig();
  if (!cfg.url || !cfg.serviceRoleKey) {
    return { ok: false, error: 'Durable object storage is not configured on the server.' };
  }
  const cleanPath = sanitizeStorageObjectPath(objectPath);
  if (!cleanPath) {
    return { ok: false, error: 'Invalid storage object path.' };
  }
  const safeTtl = Math.min(86400, Math.max(60, Math.floor(expiresInSeconds)));
  const res = await fetch(
    `${cfg.url}/storage/v1/object/sign/${encodeURIComponent(cfg.bucket)}/${cleanPath
      .split('/')
      .map(encodeURIComponent)
      .join('/')}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.serviceRoleKey}`,
        apikey: cfg.serviceRoleKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ expiresIn: safeTtl }),
      signal: AbortSignal.timeout(10000),
    }
  );
  if (!res.ok) {
    return { ok: false, error: `Storage signing failed (HTTP ${res.status}).` };
  }
  const data = (await res.json().catch(() => ({}))) as { signedURL?: string; signedUrl?: string };
  const rel = data.signedURL || data.signedUrl;
  if (!rel) return { ok: false, error: 'Storage provider did not return a signed URL.' };
  const full = rel.startsWith('http') ? rel : `${cfg.url}/storage/v1${rel.startsWith('/') ? rel : `/${rel}`}`;
  return { ok: true, signedUrl: full };
}

export async function deleteServerStorageObject(
  objectPath: string
): Promise<{ ok: boolean; error?: string }> {
  const cfg = getSupabaseStorageServerConfig();
  if (!cfg.url || !cfg.serviceRoleKey) {
    return { ok: false, error: 'Durable object storage is not configured on the server.' };
  }
  const cleanPath = sanitizeStorageObjectPath(objectPath);
  if (!cleanPath) {
    return { ok: false, error: 'Invalid storage object path.' };
  }
  const res = await fetch(
    `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${cleanPath
      .split('/')
      .map(encodeURIComponent)
      .join('/')}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${cfg.serviceRoleKey}`,
        apikey: cfg.serviceRoleKey,
      },
      signal: AbortSignal.timeout(10000),
    }
  );
  return res.ok ? { ok: true } : { ok: false, error: `Storage delete failed (HTTP ${res.status}).` };
}
