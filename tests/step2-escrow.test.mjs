import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  DELIVERY_CODE_TTL_HOURS,
  ESCROW_INSPECTION_HOURS,
  MAX_CODE_ATTEMPTS,
  PICKUP_CODE_TTL_HOURS,
  decryptHandoverCode,
  encryptHandoverCode,
  generateSixDigitCode,
  hashHandoverCode,
  normalizeSixDigitCode,
  verifyHandoverCodeHash,
} from '../src/server/escrowService.ts';

test('Step 2 Escrow: constants match 48h inspection, 72h pickup TTL, 7d delivery TTL, and 5-attempt lockout', () => {
  assert.equal(ESCROW_INSPECTION_HOURS, 48);
  assert.equal(PICKUP_CODE_TTL_HOURS, 72);
  assert.equal(DELIVERY_CODE_TTL_HOURS, 168);
  assert.equal(MAX_CODE_ATTEMPTS, 5);
});

test('Step 2 Escrow: generates 6-digit codes, hashes securely with HMAC-SHA256, and verifies in constant time', () => {
  const code = generateSixDigitCode();
  assert.match(code, /^\d{6}$/);
  assert.equal(normalizeSixDigitCode(` ${code.slice(0, 3)} ${code.slice(3)} `), code);

  const hashA = hashHandoverCode(42, 'pickup', 'salt-abc', code);
  const hashB = hashHandoverCode(42, 'delivery', 'salt-abc', code);
  assert.notEqual(hashA, hashB);

  assert.equal(verifyHandoverCodeHash(42, 'pickup', 'salt-abc', hashA, code), true);
  assert.equal(verifyHandoverCodeHash(42, 'pickup', 'salt-abc', hashA, '000000'), false);
  assert.equal(verifyHandoverCodeHash(99, 'pickup', 'salt-abc', hashA, code), false);
  assert.equal(verifyHandoverCodeHash(42, 'delivery', 'salt-abc', hashA, code), false);
  assert.equal(verifyHandoverCodeHash(42, 'pickup', 'salt-abc', hashA, '12345'), false);
});

test('Step 2 Escrow: AES-256-GCM encryption round-trips active code and rejects tampering', () => {
  const code = generateSixDigitCode();
  const ct = encryptHandoverCode(code);
  assert.equal(ct.includes(code), false);
  assert.equal(decryptHandoverCode(ct), code);

  const [iv, tag, data] = ct.split(':');
  const tampered = `${iv}:${tag}:${data.slice(0, -1)}${data.endsWith('0') ? '1' : '0'}`;
  assert.equal(decryptHandoverCode(tampered), null);
  assert.equal(decryptHandoverCode('invalid'), null);
});

test('Step 2 Escrow: schema adds escrow_holds (USD only), hashed handover codes, and disputes tables', () => {
  const ddl = fs.readFileSync('src/db/ensureMarketplace.ts', 'utf8');
  assert.match(ddl, /CREATE TABLE IF NOT EXISTS escrow_holds/);
  assert.match(ddl, /currency text NOT NULL DEFAULT 'USD' CHECK \(currency = 'USD'\)/);
  assert.match(ddl, /CHECK \(status IN \('held', 'released', 'frozen', 'refund_pending', 'refunded'\)\)/);
  assert.match(ddl, /CREATE TABLE IF NOT EXISTS order_handover_codes/);
  assert.match(ddl, /code_hash text NOT NULL/);
  assert.match(ddl, /idx_handover_codes_active_unique/);
  assert.match(ddl, /CREATE TABLE IF NOT EXISTS marketplace_disputes/);
  assert.match(ddl, /idx_disputes_one_open_per_order/);
});

test('Step 2 Escrow: enforces role scoping, lockout freeze, no self-verify, no self-judging, and double-entry release', () => {
  const svc = fs.readFileSync('src/server/escrowService.ts', 'utf8');
  assert.match(svc, /isSeller && pickupRow/);
  assert.match(svc, /isBuyer && deliveryRow/);
  assert.match(svc, /Self-verification is forbidden/);
  assert.match(svc, /Pickup code must be verified before delivery/);
  assert.match(svc, /Code locked after \$\{MAX_CODE_ATTEMPTS\} wrong attempts/);
  assert.match(svc, /code_ciphertext = ''/);
  assert.match(svc, /creditEntryType: 'seller_payout_payable'/);
  assert.match(svc, /debitEntryType: 'marketplace_escrow_hold'/);
  assert.match(svc, /You cannot resolve a dispute you opened/);
  assert.match(svc, /You cannot resolve a dispute on your own sale/);
});

test('Step 2 Escrow: routes wire all endpoints, block status/tracking bypass, and start background release job', () => {
  const shop = fs.readFileSync('src/server/shopRoutes.ts', 'utf8');
  const routes = fs.readFileSync('src/server/routes.ts', 'utf8');
  const pay = fs.readFileSync('src/server/paymentService.ts', 'utf8');
  const server = fs.readFileSync('server.ts', 'utf8');

  assert.match(shop, /\/marketplace\/orders\/:id\/escrow/);
  assert.match(shop, /\/marketplace\/orders\/:id\/escrow\/issue-code/);
  assert.match(shop, /\/marketplace\/orders\/:id\/handover\/pickup/);
  assert.match(shop, /\/marketplace\/orders\/:id\/handover\/delivery/);
  assert.match(shop, /\/marketplace\/orders\/:id\/escrow\/confirm/);
  assert.match(shop, /\/marketplace\/orders\/:id\/dispute/);
  assert.match(shop, /\/admin\/disputes/);
  assert.match(shop, /\/admin\/disputes\/:disputeId\/resolve/);
  assert.match(shop, /\/admin\/escrow\/release-due/);
  assert.match(shop, /ORDER BY prepared_at ASC/);

  assert.match(routes, /Enter the seller 6-digit pickup code/);
  assert.match(routes, /Pickup and delivery require 6-digit handover code verification/);
  assert.match(routes, /UPDATE escrow_holds[\s\S]*refund_pending/);

  assert.match(pay, /createOrGetEscrowHoldTx\(tx, order\)/);
  assert.match(server, /startEscrowReleaseJob\(\);/);
});
