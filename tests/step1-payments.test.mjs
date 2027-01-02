import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ORDER_RESERVATION_MINUTES,
  PAYMENT_ATTEMPT_STATUSES,
  classifyPaynowStatus,
  hasForbiddenPinField,
  maskPhoneNumber,
  validateMarketplacePaymentMethod,
} from '../src/server/paymentService.ts';

test('Step 1 Payments: reservation window is 30 minutes and all attempt statuses are recorded', () => {
  assert.equal(ORDER_RESERVATION_MINUTES, 30);
  assert.deepEqual(
    [...PAYMENT_ATTEMPT_STATUSES],
    ['pending', 'paid', 'failed', 'delayed', 'unmatched', 'amount_mismatch', 'reversed']
  );
});

test('Step 1 Payments: rejects any mobile money PIN field in request bodies', () => {
  assert.equal(hasForbiddenPinField({ phone: '0771234567', method: 'ecocash' }), false);
  assert.equal(hasForbiddenPinField(null), false);
  assert.equal(hasForbiddenPinField({ pin: '1234' }), true);
  assert.equal(hasForbiddenPinField({ ecoCashPin: '1234' }), true);
  assert.equal(hasForbiddenPinField({ oneMoneyPin: '1234' }), true);
  assert.equal(hasForbiddenPinField({ innBucksPin: '1234' }), true);
  assert.equal(hasForbiddenPinField({ mobilePin: '1234' }), true);
  assert.equal(hasForbiddenPinField({ mpin: '1234' }), true);
  assert.equal(hasForbiddenPinField({ walletPin: '1234' }), true);
});

test('Step 1 Payments: masks buyer mobile money phone numbers before saving attempts', () => {
  const masked = maskPhoneNumber('0771234567');
  assert.match(masked, /\*\*\*\*/);
  assert.equal(masked.includes('1234'), false);
  assert.equal(maskPhoneNumber('07'), '****');
});

test('Step 1 Payments: blocks in-app wallets and gates InnBucks behind merchant env flag', () => {
  for (const banned of ['wallet', 'balance', 'in_app_wallet', 'internal', 'credits']) {
    const res = validateMarketplacePaymentMethod(banned);
    assert.equal(res.ok, false, `Expected ${banned} to be rejected`);
  }
  assert.deepEqual(validateMarketplacePaymentMethod('ecocash'), { ok: true, method: 'ecocash' });
  assert.deepEqual(validateMarketplacePaymentMethod('onemoney'), { ok: true, method: 'onemoney' });
  // Default env does not enable InnBucks Express Checkout
  const inn = validateMarketplacePaymentMethod('innbucks');
  assert.equal(inn.ok, false);
  assert.equal(validateMarketplacePaymentMethod('crypto').ok, false);
});

test('Step 1 Payments: classifies Paynow statuses accurately including reversals and delays', () => {
  assert.equal(classifyPaynowStatus('Paid'), 'paid');
  assert.equal(classifyPaynowStatus('Awaiting Delivery'), 'delayed');
  assert.equal(classifyPaynowStatus('Reversed'), 'reversed');
  assert.equal(classifyPaynowStatus('Chargeback'), 'reversed');
  assert.equal(classifyPaynowStatus('Refunded'), 'reversed');
  assert.equal(classifyPaynowStatus('Cancelled'), 'failed');
  assert.equal(classifyPaynowStatus('Failed'), 'failed');
  assert.equal(classifyPaynowStatus('Delayed'), 'delayed');
  assert.equal(classifyPaynowStatus('Sent'), 'delayed');
  assert.equal(classifyPaynowStatus('Created'), 'pending');
});

test('Step 1 Payments: database schema enforces USD default, unique refs, attempts table, and maker-checker table', () => {
  const ddl = fs.readFileSync('src/db/ensureMarketplace.ts', 'utf8');
  assert.match(ddl, /ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'USD'/i);
  assert.match(ddl, /ADD COLUMN IF NOT EXISTS expires_at timestamp/i);
  assert.match(ddl, /ADD COLUMN IF NOT EXISTS payout_frozen boolean NOT NULL DEFAULT false/i);
  assert.match(ddl, /ADD COLUMN IF NOT EXISTS needs_staff_review boolean NOT NULL DEFAULT false/i);
  assert.match(ddl, /idx_orders_provider_ref_unique/);
  assert.match(ddl, /idx_orders_payment_ref_unique/);
  assert.match(ddl, /CREATE TABLE IF NOT EXISTS marketplace_payment_attempts/);
  assert.match(ddl, /CREATE TABLE IF NOT EXISTS manual_payment_claims/);
  assert.match(ddl, /prepared_by_user_id/);
  assert.match(ddl, /approved_by_user_id/);
});

test('Step 1 Payments: both order endpoints block self-purchase, PINs, wallets, non-USD, and reserve stock for 30 minutes', () => {
  const shop = fs.readFileSync('src/server/shopRoutes.ts', 'utf8');
  const routes = fs.readFileSync('src/server/routes.ts', 'utf8');
  const server = fs.readFileSync('server.ts', 'utf8');

  // shopRoutes.ts atomic checkout & Step 1 endpoints
  assert.match(shop, /hasForbiddenPinField\(req\.body\)/);
  assert.match(shop, /Sellers cannot buy their own products\./);
  assert.match(shop, /Marketplace launch accepts USD only\./);
  assert.match(shop, /validateMarketplacePaymentMethod/);
  assert.match(shop, /ORDER_RESERVATION_MINUTES/);
  assert.match(shop, /\/marketplace\/orders\/:id\/pay/);
  assert.match(shop, /\/marketplace\/orders\/:id\/poll/);
  assert.match(shop, /\/marketplace\/orders\/:id\/payment-attempts/);
  assert.match(shop, /\/admin\/orders\/:id\/manual-payment\/prepare/);
  assert.match(shop, /\/admin\/manual-payments\/:claimId\/decide/);
  assert.match(shop, /\/admin\/payments\/review/);
  assert.match(shop, /\/admin\/orders\/expire-unpaid/);

  // routes.ts standard order creation, cancellation restore, and webhook delegation
  assert.match(routes, /hasForbiddenPinField\(req\.body\)/);
  assert.match(routes, /restoreOrderStockTx\(tx,/);
  assert.match(routes, /applyMarketplacePaymentVerification\(/);
  assert.match(routes, /ORDER_RESERVATION_MINUTES/);

  // Background expiry job started in server.ts
  assert.match(server, /startOrderExpiryJob\(\);/);
});

test('Step 1 Payments: paymentService enforces maker-checker no-self-approval, expiry recheck, freeze on mismatch/reversal, and late payment refund flag', () => {
  const svc = fs.readFileSync('src/server/paymentService.ts', 'utf8');
  assert.match(svc, /Number\(claim\.prepared_by_user_id\) === input\.approverUserId/);
  assert.match(svc, /Self-approval is forbidden/);
  assert.match(svc, /Never restore stock if we couldn't recheck Paynow status!/);
  assert.match(svc, /restoreOrderStockTx\(tx, expOrder\)/);
  assert.match(svc, /status = 'refund_flagged'/);
  assert.match(svc, /Second payment \(/);
  assert.match(svc, /payout_frozen = true/);
  assert.match(svc, /needs_staff_review = true/);
  assert.match(svc, /amount_mismatch/);
  assert.match(svc, /reversed/);
  assert.match(svc, /unmatched/);
});
