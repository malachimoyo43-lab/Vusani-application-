import { canMakeReel, type UserPlan } from './pricing.ts';

export interface CompressOptions {
  maxWidth?: number; // default 720
  maxHeight?: number; // default 1280
  fps?: number; // default 30
  videoBitrate?: number; // default 2_500_000 (2.5 Mbps)
  onProgress?: (pct: number) => void;
}

const MAX_RAW_REEL_BYTES = 200 * 1024 * 1024;

// Compress BEFORE upload, max 720p vertical
export async function compressReel(file: File, opts: CompressOptions = {}): Promise<File> {
  const {
    maxWidth = 720,
    maxHeight = 1280,
    fps = 30,
    videoBitrate = 2_500_000,
    onProgress,
  } = opts;

  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.src = url;
    video.muted = true;
    video.playsInline = true;

    await new Promise<void>((res, rej) => {
      video.onloadedmetadata = () => res();
      video.onerror = () => rej(new Error('Cannot read video'));
    });

    const scale = Math.min(1, maxWidth / video.videoWidth, maxHeight / video.videoHeight);
    const w = Math.max(2, Math.round((video.videoWidth * scale) / 2) * 2);
    const h = Math.max(2, Math.round((video.videoHeight * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Cannot initialize video canvas');
    }

    const stream = canvas.captureStream(fps);
    // Keep original audio if present
    const vs = (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.();
    vs?.getAudioTracks().forEach((t) => stream.addTrack(t));

    const mime =
      ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm'].find(
        (m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)
      ) ?? '';

    const recOptions: MediaRecorderOptions = mime
      ? { mimeType: mime, videoBitsPerSecond: videoBitrate }
      : { videoBitsPerSecond: videoBitrate };

    const rec = new MediaRecorder(stream, recOptions);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };

    const done = new Promise<Blob>((res, rej) => {
      rec.onstop = () => res(new Blob(chunks, { type: mime || 'video/webm' }));
      rec.onerror = () => rej(new Error('Video compression failed'));
    });

    rec.start(250);
    await video.play();

    const draw = () => {
      if (video.ended || video.paused) return;
      ctx.drawImage(video, 0, 0, w, h);
      if (video.duration > 0 && Number.isFinite(video.duration)) {
        onProgress?.(Math.min(100, Math.round((video.currentTime / video.duration) * 100)));
      }
      requestAnimationFrame(draw);
    };
    draw();

    await new Promise<void>((res, rej) => {
      video.onended = () => res();
      video.onerror = () => rej(new Error('Playback failed during compression'));
    });

    if (rec.state !== 'inactive') {
      rec.stop();
    }
    const blob = await done;
    const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
    return new File([blob], `reel-${Date.now()}.${ext}`, { type: blob.type });
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Usage: check plan -> compress -> upload -> count it
export async function prepareReelUpload(
  file: File,
  user: UserPlan,
  opts: CompressOptions = {}
): Promise<File> {
  if (!canMakeReel(user)) throw new Error('PAYWALL_REEL_FACTORY');
  if (file.size > MAX_RAW_REEL_BYTES) throw new Error('Video too large, max 200MB');
  return compressReel(file, opts); // upload this, store 30 days, then delete
}
