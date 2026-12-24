import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  isPaynowPaidStatus,
  isValidPaymentReference,
  moneyToCents,
  signPaynowFields,
  verifyPaymentAmount,
  verifyPaynowSignature,
  verifyStripeWebhookSignature,
} from '../src/server/paynow.ts';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Exact integer-cent payment amounts are accepted and mismatches rejected', () => {
  assert.equal(moneyToCents(10), 1000);
  assert.equal(moneyToCents(9.99), 999);
  assert.equal(verifyPaymentAmount(10, 10), true);
  assert.equal(verifyPaymentAmount(9.99, 10), false);
  assert.equal(verifyPaymentAmount(10.01, 10), false);
  assert.equal(verifyPaymentAmount(NaN, 10), false);
  assert.equal(verifyPaymentAmount(-1, 10), false);
  assert.equal(verifyPaymentAmount('0.30', 0.1 + 0.2), true);
});

test('Payment references are validated strictly before lookup', () => {
  assert.equal(isValidPaymentReference('VUSVID-100-ABC123'), true);
  assert.equal(isValidPaymentReference('VUSTUT-200-XYZ789'), true);
  assert.equal(isValidPaymentReference('VUSANI-12345-99-AB'), true);
  assert.equal(isValidPaymentReference('short'), false);
  assert.equal(isValidPaymentReference('BAD REF WITH SPACE'), false);
  assert.equal(isValidPaymentReference('BAD;DROP TABLE users;'), false);
});

test('Awaiting delivery is NOT treated as final paid settlement', () => {
  assert.equal(isPaynowPaidStatus('paid'), true);
  assert.equal(isPaynowPaidStatus('Paid'), true);
  assert.equal(isPaynowPaidStatus('awaiting delivery'), false);
  assert.equal(isPaynowPaidStatus('pending'), false);
  assert.equal(isPaynowPaidStatus('cancelled'), false);
});

test('Paynow SHA-512 signature verification rejects tampering and accepts valid hashes', () => {
  const key = 'paynow-test-integration-key';
  const fields = {
    reference: 'VUSVID-12-1700000-ABCD',
    amount: '15.00',
    status: 'Paid',
  };
  const hash = signPaynowFields(fields, key);
  assert.equal(verifyPaynowSignature({ ...fields, hash }, key), true);
  assert.equal(verifyPaynowSignature({ ...fields, amount: '1.00', hash }, key), false);
  assert.equal(verifyPaynowSignature({ ...fields, hash: '0'.repeat(128) }, key), false);
});

test('Stripe webhook signature verification uses documented raw-body HMAC-SHA256 + timestamp tolerance', () => {
  const secret = 'whsec_test_secret_123456';
  const rawBody = Buffer.from(JSON.stringify({ id: 'evt_1', type: 'payment_intent.succeeded' }), 'utf8');
  const nowSec = Math.floor(Date.now() / 1000);
  const validSig = crypto
    .createHmac('sha256', secret)
    .update(`${nowSec}.${rawBody.toString('utf8')}`, 'utf8')
    .digest('hex');

  assert.equal(
    verifyStripeWebhookSignature(rawBody, `t=${nowSec},v1=${validSig}`, secret),
    true
  );

  // Tampered body fails
  const tamperedBody = Buffer.from(JSON.stringify({ id: 'evt_1', type: 'payment_intent.failed' }), 'utf8');
  assert.equal(
    verifyStripeWebhookSignature(tamperedBody, `t=${nowSec},v1=${validSig}`, secret),
    false
  );

  // Expired timestamp fails (replay protection)
  const oldSec = nowSec - 600;
  const oldSig = crypto
    .createHmac('sha256', secret)
    .update(`${oldSec}.${rawBody.toString('utf8')}`, 'utf8')
    .digest('hex');
  assert.equal(
    verifyStripeWebhookSignature(rawBody, `t=${oldSec},v1=${oldSig}`, secret),
    false
  );
});

test('Video, tutorial, and Mukando initiations persist pending orders BEFORE calling Paynow', () => {
  const routes = read('src/server/routes.ts');
  const videoInitStart = routes.indexOf("const reference = `VUSVID-");
  const videoInsertIdx = routes.indexOf('.insert(videoSales)', videoInitStart);
  const videoFetchIdx = routes.indexOf('const pnRes = await fetch(endpoint,', videoInitStart);
  assert.ok(videoInsertIdx > 0 && videoFetchIdx > 0 && videoInsertIdx < videoFetchIdx, 'videoSales pending insert must precede Paynow fetch');

  const tutInitStart = routes.indexOf("const reference = `VUSTUT-");
  const tutInsertIdx = routes.indexOf('.insert(tutorialSales)', tutInitStart);
  const tutFetchIdx = routes.indexOf('const pnRes = await fetch(endpoint,', tutInitStart);
  assert.ok(tutInsertIdx > 0 && tutFetchIdx > 0 && tutInsertIdx < tutFetchIdx, 'tutorialSales pending insert must precede Paynow fetch');

  const mukando = read('src/server/mukandoMoneyRoutes.ts');
  const mkInsertIdx = mukando.indexOf('.insert(mukandoContributions)');
  const mkFetchIdx = mukando.indexOf('const pnRes = await fetch(endpoint,');
  assert.ok(mkInsertIdx > 0 && mkFetchIdx > 0 && mkInsertIdx < mkFetchIdx, 'mukandoContributions PENDING insert must precede Paynow fetch');
});

test('Custom local x-gateway-signature HMAC is removed and financial_ledger hooks are wired', () => {
  const routes = read('src/server/routes.ts');
  assert.doesNotMatch(routes, /x-gateway-signature/);
  assert.match(routes, /verifyStripeWebhookSignature/);
  assert.match(routes, /entryType:\s*'video_sale_earning'/);
  assert.match(routes, /entryType:\s*'tutorial_sale_earning'/);
  assert.match(routes, /entryType:\s*'withdrawal_hold'/);
  assert.match(routes, /entryType:\s*'withdrawal_refund'/);
  assert.match(routes, /providerReference:\s*status === 'sent' \? confirmRef : null/);
  assert.match(routes, /apiRouter\.get\('\/wallet\/financial-ledger'/);

  const mukando = read('src/server/mukandoMoneyRoutes.ts');
  assert.match(mukando, /eq\(mukandoPayouts\.status,\s*'SENDING'\)/);
  assert.match(mukando, /isPaynowPaidStatus\(normalizedStatus\)/);
});
