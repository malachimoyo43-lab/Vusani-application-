import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  isPaynowPaidStatus,
  verifyExactUsdAmount,
} from '../src/server/paynow.ts';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Exact positive USD payment is accepted', () => {
  assert.equal(verifyExactUsdAmount(10, 10), true);
  assert.equal(verifyExactUsdAmount('19.99', 19.99), true);
});

test('Underpayment and overpayment are rejected', () => {
  assert.equal(verifyExactUsdAmount(9.99, 10), false);
  assert.equal(verifyExactUsdAmount(10.50, 10), false);
});

test('Missing, zero, NaN, and negative amounts are rejected', () => {
  assert.equal(verifyExactUsdAmount(undefined, 10), false);
  assert.equal(verifyExactUsdAmount(0, 0), false);
  assert.equal(verifyExactUsdAmount(NaN, 10), false);
  assert.equal(verifyExactUsdAmount(-10, 10), false);
});

test('Only final paid status is eligible for settlement', () => {
  assert.equal(isPaynowPaidStatus('paid'), true);
  assert.equal(isPaynowPaidStatus('awaiting delivery'), false);
  assert.equal(isPaynowPaidStatus('cancelled'), false);
  assert.equal(isPaynowPaidStatus('failed'), false);
});

test('Phase 2.7-2.10 routes enforce pending-on-timeout, pollurl validation, exact outcomes, and admin reconciliation', () => {
  const routes = read('src/server/routes.ts');
  assert.match(routes, /status:\s*'pending_reconciliation'/);
  assert.match(routes, /Paynow did not return a valid polling URL\./);
  assert.match(routes, /outcome:\s*'not_found'/);
  assert.match(routes, /outcome:\s*'already_paid'/);
  assert.match(routes, /outcome:\s*'not_pending'/);
  assert.match(routes, /apiRouter\.get\(\s*'\/admin\/payments\/reconciliation'/);

  // Admin reconciliation must never expose pollUrl
  const reconStart = routes.indexOf("'/admin/payments/reconciliation'");
  const reconBlock = routes.slice(reconStart, reconStart + 1800);
  assert.doesNotMatch(reconBlock, /pollUrl/);

  // Ensure no legacy 1-argument settle calls remain
  assert.doesNotMatch(routes, /settlePaidVideoSale\(\s*[^,)]+\s*\)/);
  assert.doesNotMatch(routes, /settlePaidTutorialSale\(\s*[^,)]+\s*\)/);

  const mukando = read('src/server/mukandoMoneyRoutes.ts');
  assert.match(mukando, /kept PENDING/);
  assert.match(mukando, /Paynow did not return a valid polling URL\./);
  assert.match(mukando, /verifyExactUsdAmount/);
});

test('Phase 2.12/2.14 writes strict atomic wallet_ledger entries for sales, withdrawals, and refunds while preserving reference', () => {
  const schema = read('src/db/schema.ts');
  assert.match(schema, /providerReference:\s*text\('provider_reference'\)/);

  const migration = read('migrations/phase2_financial_ledger.sql');
  assert.match(migration, /ADD COLUMN IF NOT EXISTS provider_reference TEXT/i);

  const routes = read('src/server/routes.ts');
  assert.match(routes, /type:\s*'VIDEO_SALE'[\s\S]{0,160}direction:\s*'CREDIT'/);
  assert.match(routes, /type:\s*'TUTORIAL_SALE'[\s\S]{0,160}direction:\s*'CREDIT'/);
  assert.match(routes, /type:\s*'WITHDRAWAL'[\s\S]{0,160}direction:\s*'DEBIT'/);
  assert.match(routes, /type:\s*'WITHDRAWAL_REFUND'[\s\S]{0,160}direction:\s*'CREDIT'/);
  assert.match(routes, /reference:\s*`\$\{row\.reference\}-REFUND`/);
  assert.match(routes, /Video seller account not found\./);
  assert.match(routes, /Tutorial seller account not found\./);
  assert.match(routes, /providerReference:\s*status === 'sent' \? confirmRef : null/);
  assert.doesNotMatch(routes, /reference:\s*confirmRef\s*\|\|\s*undefined/);

  // Each of the 4 inserts must NOT ignore conflicts so failures roll back the entire transaction
  for (const type of ['VIDEO_SALE', 'TUTORIAL_SALE', 'WITHDRAWAL', 'WITHDRAWAL_REFUND']) {
    const idx = routes.indexOf(`type: '${type}'`);
    assert.ok(idx > 0, `Expected walletLedger insert for ${type}`);
    const snippet = routes.slice(idx, idx + 420);
    assert.doesNotMatch(snippet, /\.onConflictDoNothing\(\)/, `${type} walletLedger insert must NOT ignore conflicts`);
  }
});

test('Phase 2.13 exposes read-only admin wallet-reconciliation report behind requireAuth and requireAdmin', () => {
  const routes = read('src/server/routes.ts');
  assert.match(routes, /'\/admin\/wallet-reconciliation',\s*requireAuth,\s*requireAdmin,/);
  const start = routes.indexOf("'/admin/wallet-reconciliation'");
  const block = routes.slice(start, start + 2600);
  assert.match(block, /reconciliationStatus:\s*'REVIEW_REQUIRED'/);
  assert.match(block, /pendingVideoSales/);
  assert.match(block, /pendingTutorialSales/);
  assert.match(block, /pendingWithdrawals/);
  assert.match(block, /entriesByTypeAndDirection/);
  // Must remain strictly read-only
  assert.doesNotMatch(block, /\.insert\(|\.update\(|\.delete\(/);
});

test('Phase 2.15 enforces database-backed Idempotency-Key on withdrawals across server, CORS, and UI', () => {
  const routes = read('src/server/routes.ts');
  assert.match(routes, /req\.get\('Idempotency-Key'\)/);
  assert.match(routes, /\.insert\(idempotencyKeys\)/);
  assert.match(routes, /saved\?\.fingerprint !== fingerprint/);
  assert.match(routes, /!result\.replayed/);

  const withdrawStart = routes.indexOf("apiRouter.post('/withdrawals'");
  const withdrawBlock = routes.slice(withdrawStart, withdrawStart + 5200);
  assert.match(withdrawBlock, /type:\s*'WITHDRAWAL'/);
  assert.match(withdrawBlock, /entryType:\s*'withdrawal_hold'/);

  const server = read('server.ts');
  assert.match(server, /Access-Control-Allow-Headers[\s\S]*\bIdempotency-Key\b/);

  const ui = read('src/components/Withdraw.tsx');
  assert.match(ui, /withdrawalKeyRef/);
  assert.match(ui, /'Idempotency-Key':\s*withdrawalKeyRef\.current/);
});



