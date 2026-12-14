let inMemoryToken: string | null = null;
let backendOfflineFlag = false;
const offlineListeners = new Set<(offline: boolean) => void>();

const API_BASE = ((import.meta as any).env?.VITE_API_BASE_URL || '').replace(/\/$/, '');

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
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false && path.startsWith('/api/')) {
    setOfflineMode(true);
    throw new BackendUnavailableError('Offline mode - saved locally');
  }

  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const targetUrl = path.startsWith('http') ? path : `${API_BASE}${path}`;
  let res: Response;
  try {
    res = await fetch(targetUrl, {
      ...options,
      headers,
      credentials: 'include',
    });
  } catch {
    if (path.startsWith('/api/')) {
      setOfflineMode(true);
      throw new BackendUnavailableError('Offline mode - saved locally');
    }
    throw new BackendUnavailableError('Network unavailable');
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
        : `Request failed with status ${res.status}`;
    throw new Error(message);
  }

  if (path.startsWith('/api/')) {
    setOfflineMode(false);
  }

  return data as T;
}
