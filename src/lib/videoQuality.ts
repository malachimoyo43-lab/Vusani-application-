import { readJson, writeJson } from './offlineStore.ts';

export const UPLOAD_QUALITY_KEY = 'vusani_upload_quality';
export const WATCH_DATA_KEY = 'vusani_watch_data_saver';

export type VideoQualityTier = '360p' | '480p' | '720p' | 'auto' | 'audio';

export interface DataUsageStats {
  watchQuality: VideoQualityTier;
  dataSavedMbThisWeek: number;
  lowDataMode: 'low' | 'normal' | 'high';
  offlineSavedIds: string[];
}

export const QUALITY_PROFILES: Record<
  '360p' | '480p' | '720p',
  {
    id: '360p' | '480p' | '720p';
    label: string;
    badge: string;
    mbPerMin: number;
    est1MinMb: string;
    maxWidth: number;
    note: string;
  }
> = {
  '360p': {
    id: '360p',
    label: 'LOW (360p - Saves Data)',
    badge: '🟢 Data Saver',
    mbPerMin: 3,
    est1MinMb: '~3 MB / 1 min',
    maxWidth: 640,
    note: 'Fast upload, lightest Econet/NetOne mobile data cost (~3 MB).',
  },
  '480p': {
    id: '480p',
    label: 'MEDIUM (480p - Recommended)',
    badge: '🟡 Balanced',
    mbPerMin: 7,
    est1MinMb: '~7 MB / 1 min',
    maxWidth: 854,
    note: 'Clear video & good speed on 3G/4G (~7 MB per minute).',
  },
  '720p': {
    id: '720p',
    label: 'HIGH (720p HD - WiFi Only)',
    badge: '🔴 HD (WiFi)',
    mbPerMin: 20,
    est1MinMb: '~20 MB / 1 min',
    maxWidth: 1280,
    note: 'Crisp HD detail — best uploaded or watched on WiFi (~20 MB/min).',
  },
};

export function getPreferredUploadQuality(): '360p' | '480p' | '720p' {
  const saved = readJson<string>(UPLOAD_QUALITY_KEY, '480p');
  return saved === '360p' || saved === '720p' ? saved : '480p';
}

export function setPreferredUploadQuality(q: '360p' | '480p' | '720p') {
  writeJson(UPLOAD_QUALITY_KEY, q);
}

export function getDataUsageStats(): DataUsageStats {
  const raw = readJson<Partial<DataUsageStats>>(WATCH_DATA_KEY, {});
  return {
    watchQuality: (raw.watchQuality as VideoQualityTier) || 'auto',
    dataSavedMbThisWeek: Number(raw.dataSavedMbThisWeek ?? 42),
    lowDataMode: raw.lowDataMode || 'low',
    offlineSavedIds: Array.isArray(raw.offlineSavedIds) ? raw.offlineSavedIds : [],
  };
}

export function saveDataUsageStats(patch: Partial<DataUsageStats>): DataUsageStats {
  const next = { ...getDataUsageStats(), ...patch };
  writeJson(WATCH_DATA_KEY, next);
  return next;
}

export function recordDataSavedMb(mbSaved: number): DataUsageStats {
  const curr = getDataUsageStats();
  return saveDataUsageStats({
    dataSavedMbThisWeek: Math.round((curr.dataSavedMbThisWeek + Math.max(0, mbSaved)) * 10) / 10,
  });
}

export function isProbablyMobileData(): boolean {
  try {
    const conn = (navigator as any).connection;
    if (!conn) return true;
    return conn.type === 'cellular' || conn.saveData === true;
  } catch {
    return true;
  }
}

export function estimateVideoSizesMb(rawSizeBytes: number, durationSec = 60) {
  const origMb = Math.max(1, rawSizeBytes / (1024 * 1024));
  const mins = Math.max(0.25, durationSec / 60);
  return {
    originalMb: Number(origMb.toFixed(1)),
    low360Mb: Number(Math.min(origMb, 3 * mins).toFixed(1)),
    med480Mb: Number(Math.min(origMb, 7 * mins).toFixed(1)),
    high720Mb: Number(Math.min(origMb, 20 * mins).toFixed(1)),
  };
}
