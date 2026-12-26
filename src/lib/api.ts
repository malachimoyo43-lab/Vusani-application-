const TOKEN_STORAGE_KEY = 'vusani_session_token';

// Purge legacy session tokens from localStorage; web sessions rely on HttpOnly cookies + in-memory token.
try {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
} catch {
  // ignore storage restriction
}

let inMemoryToken: string | null = null;
let backendOfflineFlag = false;
const offlineListeners = new Set<(offline: boolean) => void>();

export const API_BASE = ((import.meta as any).env?.VITE_API_BASE_URL || '').replace(/\/$/, '');

export type RequestPhase = 'idle' | 'loading' | 'success' | 'error';

export type RequestState<T = unknown> = {
  phase: RequestPhase;
  data: T | null;
  error: string | null;
  offline: boolean;
};

export function createIdleRequestState<T = unknown>(): RequestState<T> {
  return { phase: 'idle', data: null, error: null, offline: false };
}

export class BackendUnavailableError extends Error {
  readonly isBackendUnavailable = true;
  constructor(message = 'Offline mode - saved locally') {
    super(message);
    this.name = 'BackendUnavailableError';
  }
}

export function isBackendUnavailableError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof BackendUnavailableError) return true;
  if (typeof err === 'object' && (err as any).isBackendUnavailable) return true;
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('offline/local mode') ||
    msg.includes('backend api unavailable') ||
    msg.includes('aborted') ||
    msg.includes('err_connection') ||
    msg.includes('gateway')
  );
}

export function getOfflineMode(): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return backendOfflineFlag;
}

export function setOfflineMode(offline: boolean) {
  if (backendOfflineFlag !== offline) {
    backendOfflineFlag = offline;
    offlineListeners.forEach((cb) => {
      try {
        cb(getOfflineMode());
      } catch {
        // ignore listener errors
      }
    });
  }
}

export function subscribeOfflineMode(listener: (offline: boolean) => void): () => void {
  offlineListeners.add(listener);
  if (typeof window !== 'undefined') {
    const syncNav = () => listener(getOfflineMode());
    window.addEventListener('online', syncNav);
    window.addEventListener('offline', syncNav);
    return () => {
      offlineListeners.delete(listener);
      window.removeEventListener('online', syncNav);
      window.removeEventListener('offline', syncNav);
    };
  }
  return () => {
    offlineListeners.delete(listener);
  };
}

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage restriction
  }
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function buildAuthHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra || {});
  const token = getAuthToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}

function shouldAutoEnsureSession(path: string): boolean {
  if (!path.startsWith('/api/')) return false;
  if (path.startsWith('/api/auth/')) return false;
  if (path.startsWith('/api/public/')) return false;
  if (path === '/api/health' || path === '/api/me') return false;
  return true;
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false && path.startsWith('/api/')) {
    setOfflineMode(true);
    throw new BackendUnavailableError('Offline mode - saved locally');
  }

  const autoSession = shouldAutoEnsureSession(path);
  if (autoSession && !getAuthToken()) {
    try {
      const { ensureSession } = await import('./supabase.ts');
      await ensureSession();
    } catch {
      // Continue; request may still use cookie session
    }
  }

  const runRequest = async (): Promise<Response> => {
    const headers = buildAuthHeaders(options.headers);
    if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
    const targetUrl = path.startsWith('http') ? path : `${API_BASE}${path}`;
    return fetch(targetUrl, {
      ...options,
      headers,
      credentials: 'include',
    });
  };

  let res: Response;
  try {
    res = await runRequest();
  } catch {
    if (path.startsWith('/api/')) {
      setOfflineMode(true);
      throw new BackendUnavailableError('Offline mode - saved locally');
    }
    throw new BackendUnavailableError('Network unavailable');
  }

  // If Unauthorized on a protected endpoint, refresh/create guest session and retry ONCE
  if (res.status === 401 && autoSession) {
    try {
      const { refreshAuthSession } = await import('./supabase.ts');
      const freshToken = await refreshAuthSession();
      if (freshToken) {
        res = await runRequest();
      }
    } catch {
      // Fall through to normal error handling
    }
  }

  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');

  if (res.status >= 502 || (path.startsWith('/api/') && !isJson)) {
    setOfflineMode(true);
    throw new BackendUnavailableError('Offline mode - saved locally');
  }

  const data = isJson ? await res.json() : await res.text();

  if (!res.ok) {
    // 500 on guest/static environment without DB or missing backend
    if (res.status >= 500 && path.startsWith('/api/')) {
      setOfflineMode(true);
      throw new BackendUnavailableError('Offline mode - saved locally');
    }
    const message =
      typeof data === 'object' && data && 'error' in data
        ? String((data as any).error)
        : res.status === 401
          ? 'Unauthorized - please login again'
          : `Request failed with status ${res.status}`;
    const err = new Error(message) as Error & { status?: number; code?: string };
    err.status = res.status;
    if (typeof data === 'object' && data && 'code' in data) {
      err.code = String((data as any).code);
    }
    throw err;
  }

  if (path.startsWith('/api/')) {
    setOfflineMode(false);
  }

  return data as T;
}

/**
 * Convenience POST helper matching apiCall('/api/chat', { message: 'Hi' }):
 * ensures a session, attaches Bearer token + credentials, refreshes & retries once on 401.
 */
export async function apiCall<T = any>(url: string, body: unknown): Promise<T> {
  return apiFetch<T>(url, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
