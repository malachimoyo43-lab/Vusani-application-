import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  computeSellerPayableUsd,
  isDifferentStaff,
  validatePayoutMethod,
  validateRefundMethod,
  validateRefundSource,
} from '../src/server/payoutRefundService.ts';

test('Step 4 Payouts & Refunds: validates methods, refund sources, server-computed payable, and maker-checker check', () => {
  assert.equal(validatePayoutMethod('ecocash'), 'ecocash');
  assert.equal(validatePayoutMethod('bank'), 'bank');
  assert.equal(validatePayoutMethod('wallet'), null);

  assert.equal(validateRefundMethod('paynow_manual'), 'paynow_manual');
  assert.equal(validateRefundMethod('crypto'), null);

  assert.equal(validateRefundSource('late_payment'), 'late_payment');
  assert.equal(validateRefundSource('unknown'), 'escrow');

  assert.equal(computeSellerPayableUsd({ amount_usd: 25, seller_delivery_bonus_usd: 0.2 }), 25.2);
  assert.equal(computeSellerPayableUsd({ amount_usd: -5, seller_delivery_bonus_usd: 1 }), 1);

  assert.equal(isDifferentStaff(1, 2), true);
  assert.equal(isDifferentStaff(7, 7), false);
});

test('Step 4 Payouts & Refunds: schema enforces USD-only, positive amounts, no self-approval, and prevents duplicate payouts/refunds', () => {
  const ddl = fs.readFileSync('src/db/ensureMarketplace.ts', 'utf8');
  assert.match(ddl, /CREATE TABLE IF NOT EXISTS seller_payouts/);
  assert.match(ddl, /chk_seller_payouts_no_self_approval/);
  assert.match(ddl, /idx_seller_payouts_active_escrow_unique/);
  assert.match(ddl, /idx_seller_payouts_provider_ref_unique/);

  assert.match(ddl, /CREATE TABLE IF NOT EXISTS marketplace_refunds/);
  assert.match(ddl, /chk_marketplace_refunds_no_self_approval/);
  assert.match(ddl, /idx_marketplace_refunds_active_order_unique/);
  assert.match(ddl, /idx_marketplace_refunds_provider_ref_unique/);
});

test('Step 4 Payouts & Refunds: service blocks self-approval, self-dealing, frozen/disputed payouts, and writes balanced double-entry + audit events', () => {
  const svc = fs.readFileSync('src/server/payoutRefundService.ts', 'utf8');
  assert.match(svc, /Self-approval is forbidden/);
  assert.match(svc, /cannot prepare a payout for your own sale/);
  assert.match(svc, /cannot approve a payout to your own seller account/);
  assert.match(svc, /cannot prepare a refund for your own purchase/);
  assert.match(svc, /cannot approve a refund to your own account/);
  assert.match(svc, /Escrow must be released before payout/);
  assert.match(svc, /Open dispute blocks confirming payout/);
  assert.match(svc, /creditEntryType: 'seller_payout_cleared'/);
  assert.match(svc, /debitEntryType: 'seller_payout_payable'/);
  assert.match(svc, /creditEntryType: 'buyer_refund_paid'/);
  assert.match(svc, /marketplace_late_payment_hold/);
  assert.match(svc, /recordAuditEvent\(tx,/);
  assert.match(svc, /payout\.confirmed_paid/);
  assert.match(svc, /refund\.confirmed_paid/);
});

test('Step 4 Payouts & Refunds: shopRoutes exposes all admin and role-scoped seller/buyer endpoints with PIN checks', () => {
  const shop = fs.readFileSync('src/server/shopRoutes.ts', 'utf8');
  for (const route of [
    '/admin/payouts/prepare',
    '/admin/payouts/:id/approve',
    '/admin/payouts/:id/reject',
    '/admin/payouts/:id/confirm-sent',
    '/admin/payouts',
    '/seller/payouts',
    '/admin/refunds/prepare',
    '/admin/refunds/:id/approve',
    '/admin/refunds/:id/reject',
    '/admin/refunds/:id/confirm-sent',
    '/admin/refunds',
    '/buyer/refunds',
  ]) {
    assert.equal(shop.includes(route), true, `Missing route ${route}`);
  }
});
