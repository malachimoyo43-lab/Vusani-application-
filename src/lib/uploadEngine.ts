import * as tus from 'tus-js-client';
import { supabase } from './supabase.ts';

const BUCKET = 'marketplace-media';
const MAX_IMAGE_SIZE = 15 * 1024 * 1024;
const MAX_VIDEO_SIZE = 500 * 1024 * 1024;
const RETRIES = 5;
const SIGNED_URL_TTL_SECONDS = 3600;

export type UploadResult = {
  path: string;
  url: string;
  size: number;
  type: string;
};

export type UploadProgress = {
  percentage: number;
  uploaded: number;
  total: number;
  status: string;
};

const IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
];

const VIDEO_TYPES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
];

function validateFile(file: File): boolean {
  const isImage = IMAGE_TYPES.includes(file.type);
  const isVideo = VIDEO_TYPES.includes(file.type);
  if (!isImage && !isVideo) {
    throw new Error('Unsupported file format.');
  }
  if (file.size === 0) {
    throw new Error('Empty files cannot be uploaded.');
  }
  if (isImage && file.size > MAX_IMAGE_SIZE) {
    throw new Error('Image exceeds the 15MB limit.');
  }
  if (isVideo && file.size > MAX_VIDEO_SIZE) {
    throw new Error('Video exceeds the 500MB limit.');
  }
  return isVideo;
}

function createFilePath(userId: string, file: File): string {
  const safeUserId = String(userId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80);
  if (!safeUserId) {
    throw new Error('Invalid user account for upload.');
  }
  const safeName = file.name
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '_')
    .slice(-100);
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${safeUserId}/${id}-${safeName || 'upload'}`;
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getSupabaseClient() {
  if (!supabase) {
    throw new Error(
      'Cloud storage is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable uploads.'
    );
  }
  return supabase;
}

function getSupabaseEnv(): { url: string; anonKey: string } {
  const metaEnv = (import.meta as any)?.env;
  const rawUrl = String(metaEnv?.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
  const anonKey = String(metaEnv?.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!rawUrl || !anonKey) {
    throw new Error('Cloud storage configuration is missing.');
  }
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Invalid cloud storage URL.');
  }
  return { url: parsed.origin, anonKey };
}

async function getAuthToken(): Promise<string> {
  const client = getSupabaseClient();
  const { data, error } = await client.auth.getSession();
  if (error || !data.session) {
    throw new Error('Please sign in before uploading.');
  }
  return data.session.access_token;
}

export async function uploadFile(
  file: File,
  _userId: string,
  onProgress?: (progress: UploadProgress) => void
): Promise<UploadResult> {
  const client = getSupabaseClient();
  const { data: sessionData, error: sessionErr } = await client.auth.getSession();
  const authedOwnerId = sessionData?.session?.user?.id;
  if (sessionErr || !authedOwnerId) {
    throw new Error('Please sign in before uploading.');
  }
  // Always derive the storage folder prefix from the authenticated session, never client input.
  const isVideo = validateFile(file);
  const path = createFilePath(authedOwnerId, file);

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('No internet connection. Reconnect and try again.');
  }

  if (isVideo) {
    await uploadVideo(file, path, onProgress);
  } else {
    await uploadImage(file, path, onProgress);
  }

  // Bucket is private (public = false), so issue a time-limited signed URL for authorized viewing.
  const { data, error } = await client.storage
    .from(BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);

  if (error || !data?.signedUrl) {
    throw new Error('Upload succeeded, but a viewing link could not be created.');
  }

  return {
    path,
    url: data.signedUrl,
    size: file.size,
    type: file.type,
  };
}

async function uploadImage(
  file: File,
  path: string,
  onProgress?: (p: UploadProgress) => void
) {
  const client = getSupabaseClient();
  let lastError: unknown;
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new Error('Waiting for internet connection.');
      }
      const { data, error } = await client.storage
        .from(BUCKET)
        .upload(path, file, {
          cacheControl: '3600',
          contentType: file.type,
          upsert: false,
        });
      if (error) throw error;
      onProgress?.({
        percentage: 100,
        uploaded: file.size,
        total: file.size,
        status: 'completed',
      });
      return data;
    } catch (error) {
      lastError = error;
      if (attempt === RETRIES) break;
      await wait(Math.min(1000 * 2 ** (attempt - 1), 15000));
    }
  }
  throw lastError;
}

async function uploadVideo(
  file: File,
  path: string,
  onProgress?: (p: UploadProgress) => void
): Promise<void> {
  const { url: supabaseOrigin, anonKey } = getSupabaseEnv();
  let attempt = 0;
  while (attempt < RETRIES) {
    try {
      const token = await getAuthToken();
      await new Promise<void>((resolve, reject) => {
        const upload = new tus.Upload(file, {
          endpoint: `${supabaseOrigin}/storage/v1/upload/resumable`,
          retryDelays: [0, 3000, 5000, 10000, 20000],
          headers: {
            authorization: `Bearer ${token}`,
            apikey: anonKey,
          },
          metadata: {
            bucketName: BUCKET,
            objectName: path,
            contentType: file.type,
            cacheControl: '3600',
          },
          chunkSize: 6 * 1024 * 1024,
          removeFingerprintOnSuccess: true,
          onError(error) {
            reject(error);
          },
          onProgress(uploaded, total) {
            onProgress?.({
              percentage: total > 0 ? Math.round((uploaded / total) * 100) : 0,
              uploaded,
              total,
              status: 'uploading',
            });
          },
          onSuccess() {
            resolve();
          },
        });

        upload
          .findPreviousUploads()
          .then((previous) => {
            if (previous.length) {
              upload.resumeFromPreviousUpload(previous[0]);
            }
            upload.start();
          })
          .catch(reject);
      });
      return;
    } catch (error) {
      attempt++;
      if (attempt >= RETRIES) {
        throw error;
      }
      await wait(Math.min(2000 * 2 ** attempt, 20000));
    }
  }
}
