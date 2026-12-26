import crypto from 'node:crypto';
import path from 'node:path';
import { detectRealVideoExt } from './security.ts';

/**
 * Centralized upload validation and storage-key generation (V6 Problem 5).
 * Validates real file signatures (magic bytes), MIME allowlists, extension allowlists,
 * and size caps, while preventing path traversal and executable/script uploads.
 */

export type UploadCategory = 'video' | 'image' | 'document';

export const UPLOAD_LIMITS_BYTES: Record<UploadCategory, number> = {
  image: 5 * 1024 * 1024, // 5 MB
  video: 500 * 1024 * 1024, // 500 MB chunked / 30 MB direct enforced by route
  document: 10 * 1024 * 1024, // 10 MB
};

const ALLOWED_MIMES: Record<UploadCategory, ReadonlySet<string>> = {
  image: new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']),
  video: new Set(['video/mp4', 'video/webm', 'video/quicktime', 'application/octet-stream']),
  document: new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
};

const DANGEROUS_EXTENSIONS = new Set([
  '.php', '.phtml', '.exe', '.sh', '.bat', '.cmd', '.js', '.mjs', '.cjs',
  '.html', '.htm', '.svg', '.xml', '.xhtml', '.jsp', '.asp', '.aspx', '.py',
]);

function hasExecutableOrMarkupPrefix(buf: Buffer): boolean {
  const head = buf.subarray(0, 96).toString('utf8').trimStart().toLowerCase();
  return (
    head.startsWith('<?') ||
    head.startsWith('<svg') ||
    head.startsWith('<html') ||
    head.startsWith('<!doctype') ||
    head.startsWith('<script') ||
    head.startsWith('#!') ||
    (buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a) || // MZ PE executable
    (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) // ELF
  );
}

export function detectRealImageExt(buf: Buffer): '.jpg' | '.png' | '.webp' | null {
  if (!buf || buf.length < 12 || hasExecutableOrMarkupPrefix(buf)) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return '.png';
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return '.webp';
  }
  return null;
}

export function detectRealDocumentExt(buf: Buffer): '.pdf' | '.jpg' | '.png' | '.webp' | null {
  if (!buf || buf.length < 8 || hasExecutableOrMarkupPrefix(buf)) return null;
  if (buf.subarray(0, 5).toString('ascii') === '%PDF-') return '.pdf';
  return detectRealImageExt(buf);
}

export function validateUploadedFile(input: {
  category: UploadCategory;
  declaredMime: string;
  originalName?: string;
  buffer: Buffer;
  maxBytes?: number;
}):
  | { ok: true; ext: string; normalizedMime: string; sizeBytes: number }
  | { ok: false; code: string; error: string } {
  const maxBytes = input.maxBytes ?? UPLOAD_LIMITS_BYTES[input.category];
  if (!Buffer.isBuffer(input.buffer) || input.buffer.length === 0) {
    return { ok: false, code: 'EMPTY_FILE', error: 'Uploaded file is empty.' };
  }
  if (input.buffer.length > maxBytes) {
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      error: `File exceeds the ${Math.round(maxBytes / (1024 * 1024))}MB upload limit.`,
    };
  }
  const origExt = input.originalName ? path.extname(String(input.originalName)).toLowerCase() : '';
  if (origExt && DANGEROUS_EXTENSIONS.has(origExt)) {
    return { ok: false, code: 'BLOCKED_EXTENSION', error: 'This file type is not permitted.' };
  }
  const normalizedMime = String(input.declaredMime || '').split(';')[0].trim().toLowerCase();
  if (!ALLOWED_MIMES[input.category].has(normalizedMime)) {
    return { ok: false, code: 'INVALID_MIME', error: 'Unsupported file MIME type.' };
  }
  if (hasExecutableOrMarkupPrefix(input.buffer)) {
    return { ok: false, code: 'DISALLOWED_CONTENT', error: 'Executable or script-bearing files are blocked.' };
  }

  let detectedExt: string | null = null;
  if (input.category === 'video') detectedExt = detectRealVideoExt(input.buffer);
  else if (input.category === 'image') detectedExt = detectRealImageExt(input.buffer);
  else detectedExt = detectRealDocumentExt(input.buffer);

  if (!detectedExt) {
    return { ok: false, code: 'INVALID_SIGNATURE', error: 'File contents do not match an allowed format.' };
  }

  return { ok: true, ext: detectedExt, normalizedMime, sizeBytes: input.buffer.length };
}

/** Generate a server-controlled, collision-free, owner-scoped storage key (never trusts client filenames). */
export function buildOwnedStorageKey(ownerUserId: number, visibility: 'public' | 'private', ext: string): string {
  if (!Number.isSafeInteger(ownerUserId) || ownerUserId <= 0) {
    throw new Error('Valid authenticated owner ID is required to generate a storage key.');
  }
  const safeExt = String(ext || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
  if (!safeExt.startsWith('.') || safeExt.length > 6) {
    throw new Error('Invalid file extension.');
  }
  return `${visibility}/${ownerUserId}/${crypto.randomUUID()}${safeExt}`;
}

export function isSafeStorageObjectPath(objectPath: string): boolean {
  const cleaned = String(objectPath || '').trim();
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\\') || cleaned.startsWith('/')) {
    return false;
  }
  return /^(public|private)\/\d+\/[a-f0-9-]{36}\.[a-z0-9]{2,5}$/i.test(cleaned);
}
