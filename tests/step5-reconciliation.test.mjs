import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  MAX_STATEMENT_ROWS,
  classifyStatementRow,
  parseStatementCsv,
} from '../src/server/marketplaceReconciliationService.ts';

test('Step 5 Reconciliation: parses valid CSV statements, strips formula prefixes, and rejects invalid/oversized input', () => {
  const csv = [
    'merchant_ref,paynow_ref,amount_usd,currency,status',
    'VUS-ABC12345,"PN-998877",$12.50,USD,paid',
    '=VUS-EVIL999,PN-112233,5.00,ZWL,paid',
  ].join('\r\n');

  const parsed = parseStatementCsv(csv);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.rows.length, 2);
    assert.equal(parsed.rows[0].reference, 'VUS-ABC12345');
    assert.equal(parsed.rows[0].providerReference, 'PN-998877');
    assert.equal(parsed.rows[0].amountUsd, 12.5);
    assert.equal(parsed.rows[0].currency, 'USD');
    // Formula injection prefix stripped
    assert.equal(parsed.rows[1].reference, 'VUS-EVIL999');
    assert.equal(parsed.rows[1].currency, 'ZWL');
  }

  assert.equal(parseStatementCsv('').ok, false);
  assert.equal(parseStatementCsv('foo,bar\n1,2').ok, false);
  assert.equal(parseStatementCsv('reference,amount\nVUS-1,-5').ok, false);

  const tooMany = ['reference,amount']
    .concat(Array.from({ length: MAX_STATEMENT_ROWS + 1 }, (_, i) => `VUS-${i},1.00`))
    .join('\n');
  assert.equal(parseStatementCsv(tooMany).ok, false);
});

test('Step 5 Reconciliation: classifies statement rows into matched, amount_mismatch, currency_mismatch, and missing_in_system', () => {
  const order = {
    id: 10,
    paymentRef: 'VUS-ORDER10',
    providerRef: 'PN-10010',
    totalUsd: 15.25,
    currency: 'USD',
    status: 'paid',
  };
  const byRef = new Map([[order.paymentRef, order]]);
  const byProv = new Map([[order.providerRef, order]]);

  assert.deepEqual(
    classifyStatementRow({ reference: 'VUS-ORDER10', providerReference: 'PN-10010', amountUsd: 15.25, currency: 'USD' }, byRef, byProv),
    { outcome: 'matched', orderId: 10, orderRef: 'VUS-ORDER10' }
  );
  assert.equal(
    classifyStatementRow({ reference: 'VUS-ORDER10', amountUsd: 15.24, currency: 'USD' }, byRef, byProv).outcome,
    'amount_mismatch'
  );
  assert.equal(
    classifyStatementRow({ reference: 'VUS-ORDER10', amountUsd: 15.25, currency: 'ZIG' }, byRef, byProv).outcome,
    'currency_mismatch'
  );
  assert.equal(
    classifyStatementRow({ reference: 'VUS-UNKNOWN', providerReference: 'PN-99999', amountUsd: 5, currency: 'USD' }, byRef, byProv).outcome,
    'missing_in_system'
  );
});

test('Step 5 Reconciliation: schema creates reconciliation_runs and deduplicated reconciliation_exceptions tables', () => {
  const ddl = fs.readFileSync('src/db/ensureMarketplace.ts', 'utf8');
  assert.match(ddl, /CREATE TABLE IF NOT EXISTS reconciliation_runs/);
  assert.match(ddl, /CREATE TABLE IF NOT EXISTS reconciliation_exceptions/);
  assert.match(ddl, /idx_recon_exceptions_open_dedup/);
  assert.match(ddl, /currency text NOT NULL DEFAULT 'USD' CHECK \(currency = 'USD'\)/);
});

test('Step 5 Reconciliation: service verifies ledger, audit chain, payments, escrows, payouts, refunds, and never auto-marks orders paid', () => {
  const svc = fs.readFileSync('src/server/marketplaceReconciliationService.ts', 'utf8');
  assert.match(svc, /verifyDoubleEntryIntegrity\(\)/);
  assert.match(svc, /verifyAuditEventChain\(/);
  assert.match(svc, /PAID_ORDER_MISSING_ESCROW/);
  assert.match(svc, /PAID_ORDER_MISSING_LEDGER/);
  assert.match(svc, /RELEASED_ESCROW_MISSING_LEDGER/);
  assert.match(svc, /PAID_PAYOUT_MISSING_LEDGER/);
  assert.match(svc, /PAID_REFUND_MISSING_LEDGER/);
  assert.match(svc, /LEDGER_IMBALANCE/);
  assert.match(svc, /AUDIT_CHAIN_BROKEN/);
  assert.match(svc, /NEVER marks orders paid automatically/);
  assert.doesNotMatch(svc, /UPDATE marketplace_orders[\s\S]*status\s*=\s*'paid'/i);
  assert.match(svc, /recordAuditEvent\(tx,/);
});

test('Step 5 Reconciliation: routes and scheduled background job are wired', () => {
  const shop = fs.readFileSync('src/server/shopRoutes.ts', 'utf8');
  const server = fs.readFileSync('server.ts', 'utf8');
  for (const route of [
    '/admin/reconciliation/marketplace/run',
    '/admin/reconciliation/statement',
    '/admin/reconciliation/runs',
    '/admin/reconciliation/exceptions',
    '/admin/reconciliation/exceptions/:id/resolve',
  ]) {
    assert.equal(shop.includes(route), true, `Missing route ${route}`);
  }
  assert.match(server, /startMarketplaceReconciliationJob\(\);/);
});
