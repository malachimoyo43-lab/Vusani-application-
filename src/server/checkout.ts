import { env } from './env.ts';
import {
  parsePaynowFormResponse,
  signPaynowFields,
  verifyPaynowSignature,
} from './paynow.ts';

export type CheckoutInput = {
  reference: string;
  amountUsd: number;
  description: string;
  method: string;
  email: string;
  phone: string;
};

export type CheckoutResult =
  | { ok: true; redirectUrl: string | null; instructions: string | null }
  | { ok: false; rejected: boolean; error: string };

// rejected: true means the gateway refused. false means the outcome is unknown.
const refused = (error: string): CheckoutResult => ({ ok: false, rejected: true, error });
const unknown = (error: string): CheckoutResult => ({ ok: false, rejected: false, error });

function toSafeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export async function startCheckout(input: CheckoutInput): Promise<CheckoutResult> {
  // Never build payment URLs from the request's Host header.
  const base = (env.APP_URL || '').replace(/\/+$/, '');
  if (!base) return refused('APP_URL is not set on the server.');

  const amountUsd = Math.round(Number(input.amountUsd) * 100) / 100;
  if (!Number.isFinite(amountUsd) || amountUsd < 1) {
    return refused('Minimum payment is $1.00 USD.');
  }
  if (!input.reference || !input.email) {
    return refused('Missing payment reference or email.');
  }

  const safeInput = { ...input, amountUsd };
  try {
    return safeInput.method === 'visa' || safeInput.method === 'mastercard'
      ? await startStripe(safeInput, base)
      : await startPaynow(safeInput, base);
  } catch (error) {
    console.error('Checkout start error:', error);
    return unknown('The payment gateway did not respond. Check before paying again.');
  }
}

async function startStripe(input: CheckoutInput, base: string): Promise<CheckoutResult> {
  if (!env.STRIPE_SECRET_KEY) return refused('Card payments are not configured.');

  const body = new URLSearchParams({
    mode: 'payment',
    success_url: `${base}/?payment=${encodeURIComponent(input.reference)}`,
    cancel_url: `${base}/?payment=cancelled`,
    client_reference_id: input.reference,
    'metadata[reference]': input.reference,
    'payment_intent_data[metadata][reference]': input.reference,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(Math.round(input.amountUsd * 100)),
    'line_items[0][price_data][product_data][name]': input.description.slice(0, 120),
    customer_email: input.email,
  });

  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Idempotency-Key': input.reference,
    },
    body: body.toString(),
    signal: AbortSignal.timeout(20000),
  });

  const data: any = await response.json().catch(() => null);
  const redirectUrl = toSafeHttpsUrl(data?.url);
  if (!response.ok || !redirectUrl) {
    console.error('Stripe rejected checkout:', data?.error?.message);
    return refused('Card checkout could not be started. No money moved.');
  }

  return { ok: true, redirectUrl, instructions: null };
}

async function startPaynow(input: CheckoutInput, base: string): Promise<CheckoutResult> {
  if (!env.PAYNOW_INTEGRATION_ID || !env.PAYNOW_INTEGRATION_KEY) {
    return refused('Paynow is not configured.');
  }

  const mobile = input.method !== 'paynow_zim';
  const phone = input.phone.replace(/[^\d+]/g, '').slice(0, 20);
  if (mobile && phone.length < 9) return refused('Enter a valid mobile number.');

  const fields: Record<string, string> = {
    id: env.PAYNOW_INTEGRATION_ID,
    reference: input.reference,
    amount: input.amountUsd.toFixed(2),
    additionalinfo: input.description.slice(0, 80),
    returnurl: env.PAYNOW_RETURN_URL || base,
    resulturl: `${base}/api/payments/webhook`,
    authemail: input.email,
    status: 'Message',
    ...(mobile ? { phone, method: input.method } : {}),
  };

  const hash = signPaynowFields(fields, env.PAYNOW_INTEGRATION_KEY);
  const endpoint = mobile
    ? 'https://www.paynow.co.zw/interface/remotetransaction'
    : 'https://www.paynow.co.zw/interface/initiatetransaction';

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...fields, hash }).toString(),
    signal: AbortSignal.timeout(20000),
  });

  const data = parsePaynowFormResponse(await response.text());
  const status = (data.status || '').toLowerCase();

  if (status === 'error') {
    return refused(data.error || 'Paynow rejected the payment. No money moved.');
  }
  if (status !== 'ok' || !verifyPaynowSignature(data, env.PAYNOW_INTEGRATION_KEY)) {
    return unknown('Paynow sent an unverified reply. Check before paying again.');
  }

  return {
    ok: true,
    redirectUrl: toSafeHttpsUrl(data.browserurl),
    instructions: data.instructions || null,
  };
}
