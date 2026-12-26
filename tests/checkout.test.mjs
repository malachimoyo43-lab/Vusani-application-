import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { signPaynowFields } from '../src/server/paynow.ts';

import { env } from '../src/server/env.ts';
import { startCheckout } from '../src/server/checkout.ts';

const read = (rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

async function loadCheckoutWithEnv(overrides) {
  const keys = [
    'APP_URL',
    'STRIPE_SECRET_KEY',
    'PAYNOW_INTEGRATION_ID',
    'PAYNOW_INTEGRATION_KEY',
    'PAYNOW_RETURN_URL',
  ];
  const saved = {};
  for (const k of keys) {
    saved[k] = env[k];
    env[k] = '';
  }
  for (const [k, v] of Object.entries(overrides)) {
    if (v !== undefined) env[k] = v;
  }
  return {
    startCheckout,
    restore() {
      for (const k of keys) {
        env[k] = saved[k];
      }
    },
  };
}

test('startCheckout refuses when APP_URL is missing, amount < $1, or fields missing', async () => {
  const { startCheckout, restore } = await loadCheckoutWithEnv({});
  try {
    const noApp = await startCheckout({
      reference: 'VUS-12345678',
      amountUsd: 5,
      description: 'Pro Plan',
      method: 'visa',
      email: 'buyer@example.com',
      phone: '',
    });
    assert.deepEqual(noApp, { ok: false, rejected: true, error: 'APP_URL is not set on the server.' });
  } finally {
    restore();
  }

  const c2 = await loadCheckoutWithEnv({ APP_URL: 'https://app.vusani.test', STRIPE_SECRET_KEY: 'sk_test_123' });
  try {
    const lowAmt = await c2.startCheckout({
      reference: 'VUS-12345678',
      amountUsd: 0.5,
      description: 'Tiny',
      method: 'visa',
      email: 'buyer@example.com',
      phone: '',
    });
    assert.equal(lowAmt.ok, false);
    assert.equal(lowAmt.rejected, true);
    assert.match(lowAmt.error, /\$1\.00/);
  } finally {
    c2.restore();
  }
});

test('startCheckout Stripe success, rejection, and timeout/unknown semantics', async () => {
  const origFetch = globalThis.fetch;
  const ctx = await loadCheckoutWithEnv({
    APP_URL: 'https://app.vusani.test/',
    STRIPE_SECRET_KEY: 'sk_test_fake',
  });
  try {
    let seenHeaders;
    let seenBody;
    globalThis.fetch = async (url, init) => {
      assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions');
      seenHeaders = init.headers;
      seenBody = init.body;
      return new Response(JSON.stringify({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const ok = await ctx.startCheckout({
      reference: 'VUS-ORDER-1',
      amountUsd: 15,
      description: 'Business Plan',
      method: 'visa',
      email: 'owner@example.com',
      phone: '',
    });
    assert.deepEqual(ok, {
      ok: true,
      redirectUrl: 'https://checkout.stripe.com/c/pay/cs_test_1',
      instructions: null,
    });
    assert.equal(seenHeaders['Idempotency-Key'], 'VUS-ORDER-1');
    assert.match(seenBody, /success_url=https%3A%2F%2Fapp\.vusani\.test%2F%3Fpayment%3DVUS-ORDER-1/);

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 400 });
    const rejected = await ctx.startCheckout({
      reference: 'VUS-ORDER-2',
      amountUsd: 15,
      description: 'Business Plan',
      method: 'mastercard',
      email: 'owner@example.com',
      phone: '',
    });
    assert.equal(rejected.ok, false);
    assert.equal(rejected.rejected, true);

    globalThis.fetch = async () => {
      throw new Error('network timeout');
    };
    const unknown = await ctx.startCheckout({
      reference: 'VUS-ORDER-3',
      amountUsd: 15,
      description: 'Business Plan',
      method: 'visa',
      email: 'owner@example.com',
      phone: '',
    });
    assert.equal(unknown.ok, false);
    assert.equal(unknown.rejected, false);
  } finally {
    globalThis.fetch = origFetch;
    ctx.restore();
  }
});

test('startCheckout Paynow validates phone, rejects Error status, flags unsigned Ok as unknown, accepts signed Ok', async () => {
  const origFetch = globalThis.fetch;
  const integrationKey = 'PAYNOW_TEST_SECRET_KEY';
  const ctx = await loadCheckoutWithEnv({
    APP_URL: 'https://app.vusani.test',
    PAYNOW_INTEGRATION_ID: '12345',
    PAYNOW_INTEGRATION_KEY: integrationKey,
  });
  try {
    const shortPhone = await ctx.startCheckout({
      reference: 'VUS-PN-0',
      amountUsd: 3,
      description: 'Pro Plan',
      method: 'ecocash',
      email: 'user@example.com',
      phone: '077',
    });
    assert.equal(shortPhone.ok, false);
    assert.equal(shortPhone.rejected, true);

    globalThis.fetch = async () =>
      new Response('status=Error&error=Invalid+merchant', { status: 200 });
    const errRes = await ctx.startCheckout({
      reference: 'VUS-PN-1',
      amountUsd: 3,
      description: 'Pro Plan',
      method: 'ecocash',
      email: 'user@example.com',
      phone: '0771234567',
    });
    assert.equal(errRes.ok, false);
    assert.equal(errRes.rejected, true);

    globalThis.fetch = async () =>
      new Response('status=Ok&browserurl=https%3A%2F%2Fwww.paynow.co.zw%2Fpay%2F1&hash=BAD', { status: 200 });
    const badSig = await ctx.startCheckout({
      reference: 'VUS-PN-2',
      amountUsd: 3,
      description: 'Pro Plan',
      method: 'paynow_zim',
      email: 'user@example.com',
      phone: '',
    });
    assert.equal(badSig.ok, false);
    assert.equal(badSig.rejected, false);

    const payloadFields = {
      status: 'Ok',
      browserurl: 'https://www.paynow.co.zw/pay/valid',
      instructions: 'Dial *151#',
    };
    const hash = signPaynowFields(payloadFields, integrationKey);
    const body = new URLSearchParams({ ...payloadFields, hash }).toString();
    globalThis.fetch = async () => new Response(body, { status: 200 });

    const valid = await ctx.startCheckout({
      reference: 'VUS-PN-3',
      amountUsd: 3,
      description: 'Pro Plan',
      method: 'ecocash',
      email: 'user@example.com',
      phone: '0771234567',
    });
    assert.deepEqual(valid, {
      ok: true,
      redirectUrl: 'https://www.paynow.co.zw/pay/valid',
      instructions: 'Dial *151#',
    });
  } finally {
    globalThis.fetch = origFetch;
    ctx.restore();
  }
});

test('routes.ts wires startCheckout safely and allows webhook to settle awaiting_verification orders', () => {
  const routes = read('src/server/routes.ts');
  const initStart = routes.indexOf("apiRouter.post('/payments/initiate'");
  const initEnd = routes.indexOf("'/payments/webhook'", initStart);
  const initBlock = routes.slice(initStart, initEnd);

  assert.ok(initBlock.indexOf('.insert(paymentOrders)') < initBlock.indexOf('await startCheckout('));
  assert.match(initBlock, /if \(checkout\.ok === false\)/);
  assert.match(initBlock, /if \(checkout\.rejected\)/);
  assert.match(initBlock, /inArray\(paymentOrders\.status,/);
  assert.match(initBlock, /'awaiting_verification'/);
  assert.match(initBlock, /status\(502\)\.json\(\{ error: checkout\.error, reference \}\)/);

  const hookStart = initEnd;
  const hookEnd = routes.indexOf("apiRouter.post('/payments/:id/refund-request'", hookStart);
  const hookBlock = routes.slice(hookStart, hookEnd > hookStart ? hookEnd : hookStart + 8000);
  assert.match(hookBlock, /inArray\(paymentOrders\.status,/);
  assert.match(hookBlock, /'awaiting_verification'/);
});
