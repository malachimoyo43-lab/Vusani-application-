import { useEffect, useState } from 'react';

const CACHE_PREFIX = 'vusani_swr_v1:';
const DATA_SAVER_KEY = 'vusani_data_saver_v1';
const WIFI_ONLY_KEY = 'vusani_wifi_only_uploads_v1';
const DEFAULT_TTL_MS = 5 * 60 * 1000; // 5 minutes stale-while-revalidate

interface CacheEnvelope<T> {
  ts: number;
  data: T;
}

const memoryCache = new Map<string, CacheEnvelope<unknown>>();

export function readSwrCache<T>(key: string): { data: T; fresh: boolean; ts: number } | null {
  const mem = memoryCache.get(key) as CacheEnvelope<T> | undefined;
  if (mem) {
    return {
      data: mem.data,
      fresh: Date.now() - mem.ts < DEFAULT_TTL_MS,
      ts: mem.ts,
    };
  }
  try {
    const raw = window.localStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (!parsed || typeof parsed.ts !== 'number') return null;
    memoryCache.set(key, parsed as CacheEnvelope<unknown>);
    return {
      data: parsed.data,
      fresh: Date.now() - parsed.ts < DEFAULT_TTL_MS,
      ts: parsed.ts,
    };
  } catch {
    return null;
  }
}

export function writeSwrCache<T>(key: string, data: T): void {
  const envelope: CacheEnvelope<T> = { ts: Date.now(), data };
  memoryCache.set(key, envelope as CacheEnvelope<unknown>);
  try {
    window.localStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(envelope));
  } catch {
    // Low-storage Tecno/Infinix devices: keep memory cache even if localStorage is full
  }
}

export function getDataSaver(): boolean {
  try {
    return window.localStorage.getItem(DATA_SAVER_KEY) === '1';
  } catch {
    return false;
  }
}

export function setDataSaver(enabled: boolean): void {
  try {
    window.localStorage.setItem(DATA_SAVER_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage quota
  }
}

export function getWifiOnlyUploads(): boolean {
  try {
    return window.localStorage.getItem(WIFI_ONLY_KEY) === '1';
  } catch {
    return false;
  }
}

export function setWifiOnlyUploads(enabled: boolean): void {
  try {
    window.localStorage.setItem(WIFI_ONLY_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage quota
  }
}

export function isCellularConnection(): boolean {
  try {
    const conn = (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection;
    if (!conn) return false;
    return conn.type === 'cellular';
  } catch {
    return false;
  }
}

/**
 * Debounce rapid inputs (search boxes, filters) so work stays off the main thread.
 */
export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState<T>(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}
