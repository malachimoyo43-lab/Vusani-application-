import { useEffect, useState } from 'react';

export type AppMode = 'buying' | 'selling';

export const APP_MODE_KEY = 'vusani_app_mode_v1';

const listeners = new Set<(mode: AppMode) => void>();

export function getAppMode(): AppMode {
  if (typeof window === 'undefined') return 'buying';
  try {
    const saved = window.localStorage.getItem(APP_MODE_KEY);
    return saved === 'selling' ? 'selling' : 'buying';
  } catch {
    return 'buying';
  }
}

export function setAppMode(next: AppMode): AppMode {
  const safe: AppMode = next === 'selling' ? 'selling' : 'buying';
  try {
    window.localStorage.setItem(APP_MODE_KEY, safe);
  } catch {
    // ignore storage quota errors
  }
  listeners.forEach((cb) => {
    try {
      cb(safe);
    } catch {
      // ignore listener errors
    }
  });
  return safe;
}

export function toggleAppMode(): AppMode {
  return setAppMode(getAppMode() === 'selling' ? 'buying' : 'selling');
}

export function subscribeAppMode(cb: (mode: AppMode) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function useAppMode(): [AppMode, (next: AppMode) => void] {
  const [mode, setModeState] = useState<AppMode>(() => getAppMode());

  useEffect(() => {
    return subscribeAppMode((next) => setModeState(next));
  }, []);

  return [mode, setAppMode];
}
