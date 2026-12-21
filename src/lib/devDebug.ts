import { apiFetch } from './api.ts';

export async function runDevAppTest(): Promise<void> {
  if (!import.meta.env.DEV) return;

  console.group('[VUSANI] testApp() diagnostics');
  try {
    // 1. Auth check
    try {
      const me = await apiFetch<any>('/api/me');
      console.log('[VUSANI] auth: OK', {
        id: me?.user?.id ?? me?.id ?? null,
        email: me?.user?.email ?? me?.email ?? null,
      });
    } catch (err: any) {
      console.warn('[VUSANI] auth: WARN', err?.message || err);
    }

    // 2. Reels table & missing video/thumbnail check
    try {
      const videosRes = await apiFetch<{ videos?: any[] }>('/api/videos');
      const rows = Array.isArray(videosRes?.videos) ? videosRes.videos : [];
      const missingVideo = rows.filter((r) => !r?.videoUrl);
      const missingThumb = rows.filter((r) => !r?.thumbnailUrl);
      console.log('[VUSANI] reels table: OK', {
        total: rows.length,
        missingVideoCount: missingVideo.length,
        missingThumbnailCount: missingThumb.length,
      });
      if (missingVideo.length > 0) {
        console.warn('[VUSANI] reels missing videoUrl:', missingVideo.map((r) => r.id));
      }
      if (missingThumb.length > 0) {
        console.warn('[VUSANI] reels missing thumbnailUrl:', missingThumb.map((r) => r.id));
      }
    } catch (err: any) {
      console.error('[VUSANI] reels table: FAIL', err?.message || err);
    }

    // 3. Tutorials table check
    try {
      const tutRes = await apiFetch<{ tutorials?: any[] }>('/api/tutorials');
      const rows = Array.isArray(tutRes?.tutorials) ? tutRes.tutorials : [];
      console.log('[VUSANI] tutorials table: OK', { total: rows.length });
    } catch (err: any) {
      console.error('[VUSANI] tutorials table: FAIL', err?.message || err);
    }

    // 4. Marketplace listings check
    try {
      const mktRes = await apiFetch<{ listings?: any[] }>('/api/marketplace');
      const rows = Array.isArray(mktRes?.listings) ? mktRes.listings : [];
      console.log('[VUSANI] marketplace table: OK', { total: rows.length });
    } catch (err: any) {
      console.warn('[VUSANI] marketplace table: WARN', err?.message || err);
    }

    // 5. Storage/media reachability check
    try {
      const health = await fetch('/api/health');
      console.log('[VUSANI] server health:', health.status, health.ok ? 'OK' : 'ERROR');
    } catch (err: any) {
      console.error('[VUSANI] server health: FAIL', err?.message || err);
    }
  } finally {
    console.groupEnd();
  }
}
