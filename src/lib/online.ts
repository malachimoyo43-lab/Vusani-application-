import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Network } from '@capacitor/network';
import { apiFetch, setOfflineMode } from './api.ts';
import { flushSyncQueue } from './offlineStore.ts';
import { getSettings } from './settings.ts';

export type ConnectionBadgeMode = 'online' | 'local_only' | 'offline';

export interface OnlineDiagnostics {
  hasInternet: boolean;
  backendReachable: boolean;
  mode: ConnectionBadgeMode;
  label: string;
  alwaysOffline: boolean;
  lastChecked: string;
}

export async function checkConnectionStatus(): Promise<OnlineDiagnostics> {
  const settings = getSettings();
  const alwaysOffline = Boolean(settings.alwaysOfflineMode);

  let hasInternet = typeof navigator !== 'undefined' ? navigator.onLine : true;
  if (Capacitor.isNativePlatform()) {
    try {
      const status = await Network.getStatus();
      hasInternet = status.connected;
    } catch {
      // fall back to navigator.onLine
    }
  }

  if (alwaysOffline || !hasInternet) {
    setOfflineMode(true);
    return {
      hasInternet,
      backendReachable: false,
      mode: 'offline',
      label: alwaysOffline ? 'Offline ⚪ - Offline Mode ON' : 'Offline ⚪ - Saved locally',
      alwaysOffline,
      lastChecked: new Date().toLocaleTimeString(),
    };
  }

  try {
    await apiFetch('/api/health');
    setOfflineMode(false);
    await flushSyncQueue().catch(() => 0);
    return {
      hasInternet: true,
      backendReachable: true,
      mode: 'online',
      label: 'Online 🟢 - Synced',
      alwaysOffline: false,
      lastChecked: new Date().toLocaleTimeString(),
    };
  } catch {
    setOfflineMode(true);
    // Internet works, just running in standalone local APK / static mode without backend server
    return {
      hasInternet: true,
      backendReachable: false,
      mode: 'local_only',
      label: 'Local Only 🟡 - Internet ON',
      alwaysOffline: false,
      lastChecked: new Date().toLocaleTimeString(),
    };
  }
}

export function useOnlineDiagnostics() {
  const [diag, setDiag] = useState<OnlineDiagnostics>({
    hasInternet: typeof navigator !== 'undefined' ? navigator.onLine : true,
    backendReachable: true,
    mode: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online',
    label: typeof navigator !== 'undefined' && !navigator.onLine ? 'Offline ⚪ - Saved locally' : 'Online 🟢 - Synced',
    alwaysOffline: getSettings().alwaysOfflineMode,
    lastChecked: new Date().toLocaleTimeString(),
  });
  const [checking, setChecking] = useState(false);

  const recheck = useCallback(async () => {
    setChecking(true);
    const next = await checkConnectionStatus();
    setDiag(next);
    setChecking(false);
    return next;
  }, []);

  useEffect(() => {
    recheck();

    const onNetChange = () => {
      recheck();
    };
    window.addEventListener('online', onNetChange);
    window.addEventListener('offline', onNetChange);

    let removeCapListener: (() => void) | undefined;
    if (Capacitor.isNativePlatform()) {
      Network.addListener('networkStatusChange', () => {
        recheck();
      })
        .then((handle) => {
          removeCapListener = () => handle.remove();
        })
        .catch(() => {});
    }

    const timer = window.setInterval(recheck, 45000);
    return () => {
      window.removeEventListener('online', onNetChange);
      window.removeEventListener('offline', onNetChange);
      removeCapListener?.();
      window.clearInterval(timer);
    };
  }, [recheck]);

  return { diag, checking, recheck };
}
