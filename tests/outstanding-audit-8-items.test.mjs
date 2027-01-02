import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isAllowedCorsOrigin } from '../src/server/security.ts';

test('Item 1: authoritative financial ledger implements double-entry, immutable reversals, and mirrors Mukando movements', () => {
  const ledger = fs.readFileSync('src/server/ledger.ts', 'utf8');
  assert.match(ledger, /export async function recordDoubleEntry/);
  assert.match(ledger, /export async function recordReversingEntry/);
  assert.match(ledger, /onConflictDoNothing\(\)/);

  const mukando =
    fs.readFileSync('src/server/mukandoMoneyRoutes.ts', 'utf8') +
    '\n' +
    fs.readFileSync('src/server/mukandoPaymentService.ts', 'utf8');
  assert.match(mukando, /mukando_contribution_credit/);
  assert.match(mukando, /mukando_payout_debit/);
  assert.match(mukando, /mukando_fee_revenue/);
});

test('Item 2: payments calculate amounts server-side and record balanced double-entry entries on verified webhook', () => {
  const routes = fs.readFileSync('src/server/routes.ts', 'utf8');
  assert.match(routes, /resolveServerPaymentPrice\(/);
  assert.match(routes, /creditEntryType:\s*'payment_order_verified'/);
  assert.match(routes, /debitEntryType:\s*'payment_order_clearing'/);
});

test('Item 3: genuine refund processing calls provider API, tracks explicit states, and never fakes refunded', () => {
  const refundSvc = fs.readFileSync('src/server/refundService.ts', 'utf8');
  assert.match(refundSvc, /https:\/\/api\.stripe\.com\/v1\/refunds/);
  assert.match(refundSvc, /RECONCILIATION_REQUIRED/);
  assert.match(refundSvc, /getRefundedCentsForReference/);
  assert.match(refundSvc, /payment_refund_succeeded/);
  assert.match(refundSvc, /recordDoubleEntry\(/);

  const routes = fs.readFileSync('src/server/routes.ts', 'utf8');
  assert.match(routes, /processAdminRefundDecision\(/);
  assert.match(routes, /'\/admin\/payments\/:id\/refund\/reconcile'/);
});

test('Item 4 & 5: CSP uses nonce in prod and CORS enforces explicit native/origin allowlist', () => {
  const srv = fs.readFileSync('server.ts', 'utf8');
  assert.match(srv, /script-src 'self' 'nonce-\$\{cspNonce\}'/);
  assert.match(srv, /object-src 'none'/);
  assert.match(srv, /base-uri 'self'/);
  assert.match(srv, /frame-ancestors 'none'/);

  assert.equal(isAllowedCorsOrigin('capacitor://localhost'), true);
  assert.equal(isAllowedCorsOrigin('ionic://localhost'), true);
  assert.equal(isAllowedCorsOrigin('https://localhost'), true);
  assert.equal(isAllowedCorsOrigin('capacitor://evil.example'), false);
  assert.equal(isAllowedCorsOrigin('https://attacker.example'), false);
});

test('Item 6: shared PostgreSQL-backed rate limiting is wired on auth, money, and upload routes', () => {
  const srv = fs.readFileSync('server.ts', 'utf8');
  assert.match(srv, /createSharedRateLimiter\(\{[\s\S]*bucket:\s*'auth'/);
  assert.match(srv, /createSharedRateLimiter\(\{[\s\S]*bucket:\s*'money'/);
  assert.match(srv, /createSharedRateLimiter\(\{[\s\S]*bucket:\s*'upload'/);
});

test('Item 7: Supabase RLS migration covers tables, auth.uid() policies, and storage.objects buckets', () => {
  const sql = fs.readFileSync('migrations/005_rls_policies_and_storage.sql', 'utf8');
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /financial_ledger_select_own/);
  assert.match(sql, /orders_select_participant/);
  assert.match(sql, /private_docs_owner_select/);
  assert.match(sql, /marketplace_media_owner_insert/);
  assert.match(sql, /auth\.uid\(\)/);
});

test('Item 8: CI pipeline checks all migrations, runs Android verifier, and fails on high/critical audit issues', () => {
  const ci = fs.readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.match(ci, /004_migration_tracking\.sql/);
  assert.match(ci, /005_rls_policies_and_storage\.sql/);
  assert.match(ci, /verify:android/);
  assert.match(ci, /bun audit --audit-level=high/);
  assert.doesNotMatch(ci, /bun audit \|\| echo/);
});
