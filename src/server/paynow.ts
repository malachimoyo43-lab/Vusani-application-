import crypto from 'crypto';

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
 * Verifies a Paynow webhook/result payload signature in constant time.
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

export function normalizeZimPhone(raw: unknown): string {
  return String(raw || '')
    .replace(/[^\d+]/g, '')
    .slice(0, 20);
}

export function roundMoneyUsd(value: number): number {
  return Math.round(value * 100) / 100;
}
