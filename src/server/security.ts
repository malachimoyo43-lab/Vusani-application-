import type { NextFunction, Request, Response } from 'express';
import { checkSharedRateLimit } from './rateLimitStore.ts';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const RESERVED_NAMES = new Set([
  'admin',
  'administrator',
  'vusani',
  'support',
  'moderator',
  'staff',
  'system',
  'root',
  'official',
  'helpdesk',
  'rider',
]);

/** Recursively strip prototype-pollution keys from untrusted JSON objects. */
export function sanitizeObjectKeys(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => sanitizeObjectKeys(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    out[k] = sanitizeObjectKeys(v, depth + 1);
  }
  return out;
}

export function blockPrototypePollution(req: Request, res: Response, next: NextFunction) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    const raw = req.body as Record<string, unknown>;
    const hasBadKey = (obj: unknown, depth = 0): boolean => {
      if (depth > 8 || obj === null || typeof obj !== 'object') return false;
      if (Array.isArray(obj)) return obj.some((i) => hasBadKey(i, depth + 1));
      for (const k of Object.keys(obj as Record<string, unknown>)) {
        if (FORBIDDEN_KEYS.has(k)) return true;
        if (hasBadKey((obj as Record<string, unknown>)[k], depth + 1)) return true;
      }
      return false;
    };
    if (hasBadKey(raw)) {
      return res.status(400).json({ error: 'Invalid request payload keys.' });
    }
    req.body = sanitizeObjectKeys(raw);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = sanitizeObjectKeys(req.query) as Request['query'];
  }
  next();
}

/** Normalize Unicode (NFC), remove zero-width/bidi/control characters, and enforce max length. */
export function normalizeUserText(input: unknown, maxLen: number): string {
  const s = String(input ?? '')
    .normalize('NFC')
    // Remove C0/C1 controls (except newline/tab when long text) and invisible/bidi characters
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .trim();
  return s.slice(0, maxLen);
}

export const MAX_AI_PROMPT_CHARS = 12_000;

/** Reject unexpected keys on strict write endpoints (returns the first disallowed key, or null). */
export function findUnknownKey(body: unknown, allowedKeys: ReadonlySet<string>): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  for (const key of Object.keys(body as Record<string, unknown>)) {
    if (!allowedKeys.has(key)) return key;
  }
  return null;
}

/** Check display/user name against reserved impersonation words and invisible lookalikes. */
export function isReservedName(name: string): boolean {
  const folded = normalizeUserText(name, 80)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (!folded) return false;
  if (RESERVED_NAMES.has(folded)) return true;
  if (folded === 'vusaniofficial' || folded === 'vusaniadmin' || folded === 'vusaniSupport'.toLowerCase()) {
    return true;
  }
  return false;
}

/** Verify real video container magic bytes (reject disguised PHP/EXE/SVG/HTML/XML). */
export function detectRealVideoExt(buf: Buffer): '.mp4' | '.webm' | '.mov' | null {
  if (!buf || buf.length < 16) return null;
  // Block XML/HTML/SVG/PHP/script prefixes explicitly
  const headText = buf.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
  if (
    headText.startsWith('<?') ||
    headText.startsWith('<svg') ||
    headText.startsWith('<html') ||
    headText.startsWith('<!doctype') ||
    headText.startsWith('<script') ||
    headText.startsWith('#!')
  ) {
    return null;
  }
  // WebM / Matroska EBML header: 1A 45 DF A3
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return '.webm';
  }
  // ISO BMFF (MP4 / M4V / MOV): bytes 4..7 == 'ftyp'
  const ftyp = buf.subarray(4, 8).toString('ascii');
  if (ftyp === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii').toLowerCase();
    if (brand === 'qt  ') return '.mov';
    return '.mp4';
  }
  return null;
}

/** Verify real raster photo data URL by decoding header magic bytes (reject SVG/XML/scripts). */
export function isValidImageDataUrlOrUrl(raw: unknown): { ok: boolean; value: string } {
  const value = String(raw ?? '').trim();
  if (!value) return { ok: true, value: '' };
  if (value.startsWith('https://')) {
    try {
      const parsed = new URL(value);
      if (parsed.protocol !== 'https:') return { ok: false, value: '' };
      return { ok: true, value: value.slice(0, 2000) };
    } catch {
      return { ok: false, value: '' };
    }
  }
  const match = value.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return { ok: false, value: '' };
  if (value.length > 2_600_000) return { ok: false, value: '' };
  const declared = match[1];
  const sample = Buffer.from(match[2].slice(0, 48), 'base64');
  const isJpeg = sample.length >= 3 && sample[0] === 0xff && sample[1] === 0xd8 && sample[2] === 0xff;
  const isPng =
    sample.length >= 8 &&
    sample[0] === 0x89 &&
    sample[1] === 0x50 &&
    sample[2] === 0x4e &&
    sample[3] === 0x47;
  const isWebp =
    sample.length >= 12 &&
    sample.subarray(0, 4).toString('ascii') === 'RIFF' &&
    sample.subarray(8, 12).toString('ascii') === 'WEBP';
  if ((declared === 'jpeg' || declared === 'jpg') && !isJpeg) return { ok: false, value: '' };
  if (declared === 'png' && !isPng) return { ok: false, value: '' };
  if (declared === 'webp' && !isWebp) return { ok: false, value: '' };
  return { ok: true, value };
}

/** Simple in-memory fixed-window rate limiter keyed by platform IP (trust proxy=1). */
export function createRateLimiter(opts: { windowMs: number; max: number; message?: string }) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  // Periodically prune expired buckets
  const prune = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of buckets) {
      if (v.resetAt <= now) buckets.delete(k);
    }
  }, Math.max(opts.windowMs, 60_000));
  if (typeof prune.unref === 'function') prune.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    // Express req.ip honors `app.set('trust proxy', 1)` safely (single platform proxy hop).
    const key = `${req.ip || req.socket.remoteAddress || 'unknown'}:${req.baseUrl}`;
    const now = Date.now();
    const cur = buckets.get(key);
    if (!cur || cur.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + opts.windowMs });
      return next();
    }
    cur.count += 1;
    if (cur.count > opts.max) {
      const retryAfterSec = Math.max(1, Math.ceil((cur.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: opts.message || 'Too many requests. Please wait a moment and try again.',
      });
    }
    next();
  };
}

/**
 * Shared DB-backed rate limiter middleware for sensitive multi-instance routes (V6 Problem 11).
 */
export function createSharedRateLimiter(opts: {
  bucket: string;
  windowMs: number;
  max: number;
  message?: string;
}) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${ip}:${req.baseUrl}`;
    const result = await checkSharedRateLimit({
      bucket: opts.bucket,
      key,
      windowMs: opts.windowMs,
      max: opts.max,
    });
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      return res.status(429).json({
        error: opts.message || 'Too many requests. Please wait a moment and try again.',
      });
    }
    return next();
  };
}

/**
 * Resolve Express `trust proxy` explicitly from environment (V6 Problem 8).
 * Accepts numeric hop counts (e.g. "1"), booleans ("false"), keywords ("loopback"),
 * or comma-separated CIDR/IP lists. Defaults to 1 for single-hop managed hosting.
 */
export function resolveTrustProxySetting(raw: string | undefined = process.env.TRUST_PROXY): boolean | number | string | string[] {
  const val = String(raw ?? '').trim();
  if (!val) return 1;
  if (val.toLowerCase() === 'false' || val === '0') return false;
  if (/^\d+$/.test(val)) return Math.min(10, Math.max(0, Number(val)));
  if (val.includes(',')) {
    return val.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return val;
}

const EXPLICIT_NATIVE_ORIGINS = new Set([
  'capacitor://localhost',
  'ionic://localhost',
  'https://localhost',
]);

/** Check if an Origin header is allowed for credentialed requests. */
export function isAllowedCorsOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  try {
    const trimmed = origin.trim().toLowerCase();
    const u = new URL(trimmed);
    if (EXPLICIT_NATIVE_ORIGINS.has(trimmed)) {
      return true;
    }
    if (u.origin === 'null') return false;
    const extraRaw = String(process.env.ALLOWED_CORS_ORIGINS || '').trim();
    if (extraRaw) {
      for (const entry of extraRaw.split(',')) {
        const candidate = entry.trim();
        if (!candidate) continue;
        try {
          if (new URL(candidate).origin === u.origin) return true;
        } catch {
          // ignore malformed entry
        }
      }
    }
    const host = u.hostname.toLowerCase();
    if (process.env.NODE_ENV !== 'production' && (host === 'localhost' || host === '127.0.0.1')) {
      return true;
    }
    const appUrl = process.env.APP_URL;
    if (appUrl && appUrl !== 'MY_APP_URL') {
      try {
        if (new URL(appUrl).origin === u.origin) return true;
      } catch {
        // ignore invalid APP_URL
      }
    }
    return false;
  } catch {
    return false;
  }
}
