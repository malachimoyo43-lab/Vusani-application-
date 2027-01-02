import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  computeAuditEventHash,
  sanitizeAuditDetails,
} from '../src/server/auditLogService.ts';

test('Step 3 Ledger & Audit: sanitizes secrets, PINs, codes, poll URLs, and masks phone numbers', () => {
  const clean = sanitizeAuditDetails({
    pin: '1234',
    ecoCashPin: '9999',
    passwordHash: 'secret-hash',
    pickupCode: '482910',
    deliveryCode: '771204',
    code_ciphertext: 'aa:bb:cc',
    pollUrl: 'https://www.paynow.co.zw/interface/checkpayment?guid=abc',
    phone: '0771234567',
    amountUsd: 12.5,
    nested: { token: 'abc', note: 'ok' },
  });

  assert.equal(clean.pin, '[REDACTED]');
  assert.equal(clean.ecoCashPin, '[REDACTED]');
  assert.equal(clean.passwordHash, '[REDACTED]');
  assert.equal(clean.pickupCode, '[REDACTED]');
  assert.equal(clean.deliveryCode, '[REDACTED]');
  assert.equal(clean.code_ciphertext, '[REDACTED]');
  assert.equal(clean.pollUrl, '[REDACTED]');
  assert.match(clean.phone, /\*\*\*\*/);
  assert.equal(clean.phone.includes('1234'), false);
  assert.equal(clean.amountUsd, 12.5);
  assert.equal(clean.nested.token, '[REDACTED]');
  assert.equal(clean.nested.note, 'ok');
});

test('Step 3 Ledger & Audit: SHA-256 hash chain is deterministic and detects content or key-order tampering', () => {
  const payloadA = {
    actorUserId: 10,
    actorRole: 'admin',
    action: 'escrow.released',
    entityType: 'escrow_hold',
    entityId: '5',
    reference: 'ESCREL-1',
    currency: 'USD',
    detailsJson: { b: 2, a: 1 },
  };
  const payloadB = {
    ...payloadA,
    detailsJson: { a: 1, b: 2 },
  };
  const hashA = computeAuditEventHash('GENESIS', payloadA);
  const hashB = computeAuditEventHash('GENESIS', payloadB);
  assert.equal(hashA, hashB);
  assert.match(hashA, /^[0-9a-f]{64}$/);

  const tampered = computeAuditEventHash('GENESIS', {
    ...payloadA,
    detailsJson: { a: 1, b: 999 },
  });
  assert.notEqual(hashA, tampered);

  const brokenPrev = computeAuditEventHash('WRONG_PREV', payloadA);
  assert.notEqual(hashA, brokenPrev);
});

test('Step 3 Ledger & Audit: schema installs append-only DB triggers on financial_ledger, admin_audit_logs, and audit_events', () => {
  const ddl = fs.readFileSync('src/db/ensureMarketplace.ts', 'utf8');
  assert.match(ddl, /chk_financial_ledger_usd_only/);
  assert.match(ddl, /chk_financial_ledger_amount_pos/);
  assert.match(ddl, /trg_financial_ledger_no_update_delete/);
  assert.match(ddl, /trg_admin_audit_no_update_delete/);
  assert.match(ddl, /CREATE TABLE IF NOT EXISTS audit_events/);
  assert.match(ddl, /prev_hash text NOT NULL/);
  assert.match(ddl, /event_hash text NOT NULL UNIQUE/);
  assert.match(ddl, /trg_audit_events_no_update_delete/);
});

test('Step 3 Ledger & Audit: auditLogService serializes chain writes and checks double-entry balance invariants', () => {
  const svc = fs.readFileSync('src/server/auditLogService.ts', 'utf8');
  assert.match(svc, /pg_advisory_xact_lock/);
  assert.match(svc, /verifyAuditEventChain/);
  assert.match(svc, /verifyDoubleEntryIntegrity/);
  assert.match(svc, /imbalanceCents === 0/);
  assert.match(svc, /unbalancedReferences\.length === 0/);
  assert.match(svc, /nonUsdEntries === 0/);
});

test('Step 3 Ledger & Audit: admin read-only audit & ledger routes and service hooks are wired', () => {
  const shop = fs.readFileSync('src/server/shopRoutes.ts', 'utf8');
  const pay = fs.readFileSync('src/server/paymentService.ts', 'utf8');
  const escrow = fs.readFileSync('src/server/escrowService.ts', 'utf8');

  assert.match(shop, /\/admin\/audit-events/);
  assert.match(shop, /\/admin\/audit-events\/verify/);
  assert.match(shop, /\/admin\/ledger\/summary/);
  assert.match(shop, /\/admin\/ledger\/entries/);

  assert.match(pay, /recordAuditEvent\(tx,/);
  assert.match(pay, /payment\.verified_paid/);
  assert.match(pay, /payment\.reversed_freeze/);
  assert.match(pay, /payment\.manual_approved/);

  assert.match(escrow, /recordAuditEvent\(tx,/);
  assert.match(escrow, /escrow\.released/);
  assert.match(escrow, /handover\.pickup_verified/);
  assert.match(escrow, /handover\.delivery_verified/);
  assert.match(escrow, /dispute\.opened/);
  assert.match(escrow, /dispute\.resolved_refund/);
});
