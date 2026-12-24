import crypto from 'node:crypto';

/**
 * Generates an uppercase SHA-512 Paynow hash over all field values followed by the integration key.
 */
export function signPaynowFields(fields: Record<string, string>, integrationKey: string): string {
  const concatenated = Object.values(fields).join('') + integrationKey;
  return crypto.createHash('sha512').update(concatenated).digest('hex').toUpperCase();
}

/**
 * Parses URL-encoded form responses returned by Paynow into a lowercase-keyed object.
 */
export function parsePaynowFormResponse(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const params = new URLSearchParams(raw);
  params.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

/**
 * Verifies a Paynow webhook/result/poll payload signature in constant time.
 */
export function verifyPaynowSignature(
  fields: Record<string, unknown>,
  integrationKey: string
): boolean {
  if (!integrationKey) return false;
  const providedRaw = typeof fields.hash === 'string' ? fields.hash : '';
  const provided = providedRaw.toUpperCase();
  if (!/^[0-9A-F]{128}$/.test(provided)) return false;

  let concatenated = '';
  for (const [k, v] of Object.entries(fields)) {
    if (k.toLowerCase() !== 'hash' && v !== undefined && v !== null) {
      concatenated += String(v);
    }
  }
  const expected = crypto
    .createHash('sha512')
    .update(concatenated + integrationKey)
    .digest('hex')
    .toUpperCase();

  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

/**
 * Verifies a Stripe webhook signature header (t=...,v1=...) against the raw request body
 * using Stripe's documented HMAC-SHA256 signing scheme and replay-window tolerance.
 */
export function verifyStripeWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  webhookSecret: string,
  toleranceSeconds = 300
): boolean {
  if (!webhookSecret || !signatureHeader || typeof signatureHeader !== 'string') {
    return false;
  }
  const parts = signatureHeader.split(',').map((p) => p.trim());
  let timestamp: string | null = null;
  const v1Signatures: string[] = [];

  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key === 't') timestamp = val;
    if (key === 'v1' && /^[0-9a-f]{64}$/i.test(val)) {
      v1Signatures.push(val.toLowerCase());
    }
  }

  if (!timestamp || !/^\d+$/.test(timestamp) || v1Signatures.length === 0) {
    return false;
  }

  const tsSec = Number(timestamp);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(tsSec) || Math.abs(nowSec - tsSec) > toleranceSeconds) {
    return false;
  }

  const payload = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  const signedPayload = `${timestamp}.${payload}`;
  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(signedPayload, 'utf8')
    .digest('hex')
    .toLowerCase();
  const expectedBuf = Buffer.from(expected, 'hex');

  return v1Signatures.some((sigHex) => {
    const sigBuf = Buffer.from(sigHex, 'hex');
    return sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
  });
}

/**
 * Strict SSRF guard for Paynow poll URLs: HTTPS only on paynow.co.zw or its subdomains.
 */
export function parseSafePaynowPollUrl(pollUrl: string): URL | null {
  try {
    const parsed = new URL(pollUrl);
    const host = parsed.hostname.toLowerCase();
    const isPaynowHost = host === 'paynow.co.zw' || host.endsWith('.paynow.co.zw');
    if (parsed.protocol !== 'https:' || !isPaynowHost) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Convert a monetary value into integer cents to avoid floating-point comparison errors.
 */
export function moneyToCents(value: unknown): number | null {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    return null;
  }
  return Math.round((amount + Number.EPSILON) * 100);
}

/**
 * Compare a provider-confirmed amount with the expected order amount using exact integer cents.
 */
export function verifyPaymentAmount(received: unknown, expected: unknown): boolean {
  const receivedCents = moneyToCents(received);
  const expectedCents = moneyToCents(expected);
  return receivedCents !== null && expectedCents !== null && receivedCents === expectedCents;
}

/**
 * Only final 'paid' status may settle funds. 'awaiting delivery' is NOT settled.
 */
export function isPaynowPaidStatus(status: unknown): boolean {
  return String(status || '').trim().toLowerCase() === 'paid';
}

/**
 * Validate a provider reference before database lookup.
 */
export function isValidPaymentReference(reference: unknown): reference is string {
  return (
    typeof reference === 'string' &&
    reference.length >= 8 &&
    reference.length <= 120 &&
    /^[A-Za-z0-9_-]+$/.test(reference)
  );
}

export function normalizeZimPhone(raw: unknown): string {
  return String(raw || '')
    .replace(/[^\d+]/g, '')
    .slice(0, 20);
}

export function roundMoneyUsd(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Strictly validates that both provider-received and expected USD amounts are
 * finite, positive (> 0), and equal in exact integer cents.
 */
export function verifyExactUsdAmount(
  received: unknown,
  expected: unknown
): boolean {
  const receivedAmount = Number(received);
  const expectedAmount = Number(expected);
  if (
    !Number.isFinite(receivedAmount) ||
    !Number.isFinite(expectedAmount) ||
    receivedAmount <= 0 ||
    expectedAmount <= 0
  ) {
    return false;
  }
  return Math.round(receivedAmount * 100) === Math.round(expectedAmount * 100);
}

