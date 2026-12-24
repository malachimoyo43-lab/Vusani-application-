import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { API_BASE, getAuthToken as getStoredAuthToken, setAuthToken } from './api.ts';

function readClientEnv(key: string): string {
  try {
    const metaEnv = (import.meta as any)?.env;
    const val = metaEnv?.[key] || '';
    return String(val).trim();
  } catch {
    return '';
  }
}

const rawSupabaseUrl =
  readClientEnv('VITE_SUPABASE_URL') || readClientEnv('SUPABASE_URL');
const rawSupabaseAnonKey =
  readClientEnv('VITE_SUPABASE_ANON_KEY') || readClientEnv('SUPABASE_ANON_KEY');

const isPlaceholderUrl =
  !rawSupabaseUrl ||
  rawSupabaseUrl.includes('your-project.supabase.co') ||
  !/^https?:\/\//i.test(rawSupabaseUrl);
const isSecretKeyLeak = rawSupabaseAnonKey.startsWith('sb_secret_');
if (isSecretKeyLeak) {
  console.error('[SECURITY] Refusing to initialize browser Supabase client with a secret key. Use the publishable/anon key for VITE_SUPABASE_ANON_KEY.');
}

const isPlaceholderKey =
  !rawSupabaseAnonKey ||
  isSecretKeyLeak ||
  rawSupabaseAnonKey.includes('your anon key') ||
  rawSupabaseAnonKey.length < 20;

export const hasSupabaseConfig = !isPlaceholderUrl && !isPlaceholderKey;

export const supabase: SupabaseClient | null = hasSupabaseConfig
  ? createClient(rawSupabaseUrl, rawSupabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;

let pendingEnsurePromise: Promise<string | null> | null = null;
let pendingRefreshPromise: Promise<string | null> | null = null;

async function issueBackendGuestSession(): Promise<string | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }
  try {
    const res = await fetch(`${API_BASE}/api/auth/guest`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const token = typeof data?.token === 'string' ? data.token : null;
    if (token) {
      setAuthToken(token);
      return token;
    }
  } catch {
    // Offline or unreachable; local mode handles it
  }
  return null;
}

/**
 * Gets the active access token (Supabase session token if configured, else Vusani session token).
 */
export async function getAuthToken(): Promise<string | null> {
  if (supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      const supaToken = data.session?.access_token;
      if (supaToken) {
        setAuthToken(supaToken);
        return supaToken;
      }
    } catch {
      // fall back to stored token
    }
  }
  return getStoredAuthToken();
}

/**
 * Ensures an authenticated or anonymous guest session exists before making protected API calls.
 */
export async function ensureSession(): Promise<string | null> {
  const existing = await getAuthToken();
  if (existing) return existing;

  if (pendingEnsurePromise) return pendingEnsurePromise;

  pendingEnsurePromise = (async () => {
    try {
      if (supabase) {
        try {
          const { data } = await supabase.auth.getSession();
          if (data.session?.access_token) {
            setAuthToken(data.session.access_token);
            return data.session.access_token;
          }
          const { data: guest, error } = await supabase.auth.signInAnonymously();
          if (!error && guest.session?.access_token) {
            setAuthToken(guest.session.access_token);
            return guest.session.access_token;
          }
        } catch {
          // Fall through to Vusani built-in guest session
        }
      }
      return await issueBackendGuestSession();
    } finally {
      pendingEnsurePromise = null;
    }
  })();

  return pendingEnsurePromise;
}

/**
 * Refreshes an expired or rejected session once and returns the fresh token if available.
 */
export async function refreshAuthSession(): Promise<string | null> {
  if (pendingRefreshPromise) return pendingRefreshPromise;

  pendingRefreshPromise = (async () => {
    try {
      if (supabase) {
        try {
          const { data: fresh, error } = await supabase.auth.refreshSession();
          if (!error && fresh.session?.access_token) {
            setAuthToken(fresh.session.access_token);
            return fresh.session.access_token;
          }
          const { data: guest, error: anonErr } = await supabase.auth.signInAnonymously();
          if (!anonErr && guest.session?.access_token) {
            setAuthToken(guest.session.access_token);
            return guest.session.access_token;
          }
        } catch {
          // Fall back to Vusani guest session
        }
      }
      setAuthToken(null);
      return await issueBackendGuestSession();
    } finally {
      pendingRefreshPromise = null;
    }
  })();

  return pendingRefreshPromise;
}
