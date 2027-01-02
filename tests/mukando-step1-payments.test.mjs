import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { and, eq } from 'drizzle-orm';
import { createPool, db } from '../src/db/index.ts';
import {
  auditEvents,
  financialLedger,
  mukandoContributions,
  mukandoGroupMembers,
  mukandoGroups,
  mukandoLateBatches,
  mukandoPayouts,
  mukandoRounds,
  users,
  walletLedger,
} from '../src/db/schema.ts';
import {
  MUKANDO_CURRENCY,
  MUKANDO_LATE_BATCH_MAX_AGE_DAYS,
  MUKANDO_LATE_BATCH_THRESHOLD_USD,
  MUKANDO_VUSANI_FEE_USD,
  buildMemberSnapshot,
  closeMukandoRound,
  computeNextPayoutWindow,
  computeRoundDeadline,
  computeShortfallSummary,
  decideRemoveMukandoMember,
  evaluateLateBatchReadiness,
  filterContributionsForViewer,
  getOrCreateRoundSnapshotTx,
  settleMukandoContributionStrict,
  validateMukandoCurrency,
} from '../src/server/mukandoPaymentService.ts';
import { hasForbiddenPinField } from '../src/server/paymentService.ts';
import { verifyAuditEventChain, verifyDoubleEntryIntegrity } from '../src/server/auditLogService.ts';
import { MUKANDO_PAYOUT_FEE_USD } from '../src/server/mukandoMoneyRoutes.ts';
import { MUKANDO_SAFETY_FEE_RATE } from '../src/lib/ecosystem.ts';

const TEST_TAG = `STEP1TEST-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

// --- Unit Tests (Pure Logic & Contracts) ---

test('Step 1: USD-only currency validation accepts USD/blank and rejects ZiG/ZWL/EUR/ZAR', () => {
  assert.deepEqual(validateMukandoCurrency(undefined), { ok: true, currency: 'USD' });
  assert.deepEqual(validateMukandoCurrency(''), { ok: true, currency: 'USD' });
  assert.deepEqual(validateMukandoCurrency('usd'), { ok: true, currency: 'USD' });
  assert.deepEqual(validateMukandoCurrency(' USD '), { ok: true, currency: 'USD' });

  for (const bad of ['ZiG', 'ZWG', 'ZWL', 'ZAR', 'EUR', 'GBP']) {
    const res = validateMukandoCurrency(bad);
    assert.equal(res.ok, false, `Expected ${bad} to be rejected`);
    assert.match(res.error, /USD only/i);
  }
});

test('Step 1: Never ask for or accept mobile money PIN fields', () => {
  assert.equal(hasForbiddenPinField({ phone: '0771234567', amount: 10 }), false);
  for (const key of ['pin', 'PIN', 'mobilePin', 'ecocashPin', 'onemoneyPin', 'innbucksPin', 'walletPin', 'mpin']) {
    assert.equal(hasForbiddenPinField({ [key]: '1234' }), true, `Expected ${key} to be rejected`);
  }
});

test('Step 1: $0.02 / 0.02% Mukando fee completely removed across backend & UI', () => {
  assert.equal(MUKANDO_VUSANI_FEE_USD, 0);
  assert.equal(MUKANDO_PAYOUT_FEE_USD, 0);
  assert.equal(MUKANDO_SAFETY_FEE_RATE, 0);
  assert.equal(MUKANDO_CURRENCY, 'USD');

  const moneyRoutes = fs.readFileSync('src/server/mukandoMoneyRoutes.ts', 'utf8');
  const ecosystemUi = fs.readFileSync('src/screens/Ecosystem.tsx', 'utf8');
  const ecosystemLib = fs.readFileSync('src/lib/ecosystem.ts', 'utf8');
  const offlineBrain = fs.readFileSync('src/lib/offlineBrain.ts', 'utf8');

  assert.doesNotMatch(moneyRoutes, /MUKANDO_PAYOUT_FEE_USD\s*=\s*0\.02/);
  assert.doesNotMatch(ecosystemUi, /0\.02%\s*Vusani fee|\$0\.02 fee|\$99\.98/);
  assert.doesNotMatch(ecosystemLib, /MUKANDO_SAFETY_FEE_RATE\s*=\s*0\.0002/);
  assert.doesNotMatch(offlineBrain, /0\.02%\s*safety fee/);
});

test('Step 1: Retry never replaces active PENDING contribution even with empty pollUrl', () => {
  const moneyRoutes = fs.readFileSync('src/server/mukandoMoneyRoutes.ts', 'utf8');
  assert.match(moneyRoutes, /if\s*\(existing\s*&&\s*existing\.status\s*===\s*'PENDING'\)/);
  assert.doesNotMatch(moneyRoutes, /existing\.status\s*===\s*'PENDING'\s*&&\s*existing\.pollUrl/);
  assert.match(moneyRoutes, /or\(eq\(mukandoContributions\.status,\s*'FAILED'\),\s*eq\(mukandoContributions\.status,\s*'MISSED'\)\)/);
});

test('Step 1: Twice-weekly payout window always falls on Tuesday or Friday 12:00 UTC in the future', () => {
  const base = new Date('2026-06-01T10:00:00.000Z'); // Monday
  const win1 = computeNextPayoutWindow(base);
  assert.equal(win1.getUTCDay(), 2); // Tuesday
  assert.equal(win1.getUTCHours(), 12);
  assert.ok(win1.getTime() > base.getTime());

  const tueAfter = new Date('2026-06-02T14:00:00.000Z'); // Tuesday afternoon
  const win2 = computeNextPayoutWindow(tueAfter);
  assert.equal(win2.getUTCDay(), 5); // Friday
  assert.equal(win2.getUTCHours(), 12);
});

test('Step 1: Round deadline uses 7 days for weekly and 30 days for monthly', () => {
  const start = new Date('2026-06-01T00:00:00.000Z');
  assert.equal(computeRoundDeadline('weekly', start).getTime() - start.getTime(), 7 * 86_400_000);
  assert.equal(computeRoundDeadline('monthly', start).getTime() - start.getTime(), 30 * 86_400_000);
});

test('Step 1: Late batch triggers READY_NEXT_WINDOW at >= $10 USD OR >= 7 days old', () => {
  assert.equal(MUKANDO_LATE_BATCH_THRESHOLD_USD, 10);
  assert.equal(MUKANDO_LATE_BATCH_MAX_AGE_DAYS, 7);

  const now = new Date('2026-06-15T12:00:00.000Z');
  assert.equal(
    evaluateLateBatchReadiness({ grossAmountUsd: 5, oldestPaidAt: new Date('2026-06-14T12:00:00.000Z'), now }),
    'ACCUMULATING'
  );
  assert.equal(
    evaluateLateBatchReadiness({ grossAmountUsd: 10, oldestPaidAt: new Date('2026-06-14T12:00:00.000Z'), now }),
    'READY_NEXT_WINDOW'
  );
  assert.equal(
    evaluateLateBatchReadiness({ grossAmountUsd: 4, oldestPaidAt: new Date('2026-06-08T12:00:00.000Z'), now }),
    'READY_NEXT_WINDOW'
  );
});

test('Step 1: Shortfall summary pays collected only (never tops up) & member snapshot excludes removed members', () => {
  const summary = computeShortfallSummary({ expectedCount: 3, amountUsd: 20, collectedUsd: 40 });
  assert.deepEqual(summary, {
    expectedTotalUsd: 60,
    collectedUsd: 40,
    shortfallUsd: 20,
    payoutEligibleUsd: 40,
    isShortfall: true,
  });

  const snap = buildMemberSnapshot([
    { id: 1, memberUserId: 10, memberRef: 'a@test.local', role: 'owner', membershipStatus: 'active' },
    { id: 2, memberUserId: 11, memberRef: 'b@test.local', role: 'member', membershipStatus: 'removed' },
    { id: 3, memberUserId: 12, memberRef: 'c@test.local', role: 'member', membershipStatus: 'active' },
  ]);
  assert.equal(snap.length, 2);
  assert.deepEqual(snap.map((m) => m.memberUserId), [10, 12]);
});

test('Step 1: Privacy filter hides other members references, phones, pollUrls, and amounts from non-admins', () => {
  const rows = [
    { memberUserId: 10, reference: 'REF-10', phone: '0771111111', pollUrl: 'https://poll/1', amountUsd: 20 },
    { memberUserId: 20, reference: 'REF-20', phone: '0772222222', pollUrl: 'https://poll/2', amountUsd: 20 },
  ];
  const memberView = filterContributionsForViewer(rows, 10, false);
  assert.equal(memberView.length, 1);
  assert.equal(memberView[0].reference, 'REF-10');
  assert.equal('phone' in memberView[0], false);
  assert.equal('pollUrl' in memberView[0], false);

  const adminView = filterContributionsForViewer(rows, 99, true);
  assert.equal(adminView.length, 2);
});

// --- Real PostgreSQL Database Integration Tests ---

const createdUserIds = [];
const createdGroupIds = [];
const createdRefs = [];

async function seedFixtureUsers() {
  const inserted = [];
  for (const label of ['admin', 'm1', 'm2', 'm3']) {
    const uid = `${TEST_TAG}-${label}`;
    const [u] = await db
      .insert(users)
      .values({
        uid,
        email: `${uid.toLowerCase()}@test.vusani.local`,
        displayName: `Test ${label}`,
        role: label === 'admin' ? 'admin' : 'user',
        emailVerified: true,
        phoneVerified: true,
      })
      .returning();
    createdUserIds.push(u.id);
    inserted.push(u);
  }
  return {
    admin: inserted[0],
    m1: inserted[1],
    m2: inserted[2],
    m3: inserted[3],
  };
}

async function seedMukandoGroup(owner, members, contributionUsd = 15, cycle = 'weekly') {
  const [group] = await db
    .insert(mukandoGroups)
    .values({
      ownerUserId: owner.id,
      name: `${TEST_TAG} Group`,
      contributionUsd,
      cycle,
      status: 'active',
    })
    .returning();
  createdGroupIds.push(group.id);

  const memberRows = [];
  for (const [idx, u] of members.entries()) {
    const [m] = await db
      .insert(mukandoGroupMembers)
      .values({
        groupId: group.id,
        memberUserId: u.id,
        memberRef: u.email,
        role: idx === 0 ? 'owner' : 'member',
        membershipStatus: 'active',
      })
      .returning();
    memberRows.push(m);
  }
  return { group, memberRows };
}

test('Step 1 DB: full lifecycle (snapshot, on-time pay, duplicate, mismatch, reversal freeze, round close, shortfall, late batch, member removal)', async () => {
  const { admin, m1, m2, m3 } = await seedFixtureUsers();
  const { group, memberRows } = await seedMukandoGroup(m1, [m1, m2, m3], 15, 'weekly');
  const groupIdStr = String(group.id);

  // 1. Round 1 snapshot locks 3 members and sets original recipient = m1
  const snap = await db.transaction((tx) => getOrCreateRoundSnapshotTx(tx, group.id, 1));
  assert.ok(snap?.round);
  assert.equal(snap.round.currency, 'USD');
  assert.equal(snap.round.expectedCount, 3);
  assert.equal(snap.round.recipientUserId, m1.id);
  assert.equal(snap.round.status, 'open');

  // 2. Insert PENDING contributions for m1 (on-time), m2 (mismatch/reversal), m3 (will miss Round 1)
  const refM1 = `${TEST_TAG}-R1-M1`;
  const refM2 = `${TEST_TAG}-R1-M2`;
  const refM3 = `${TEST_TAG}-R1-M3`;
  createdRefs.push(refM1, refM2, refM3);

  await db.insert(mukandoContributions).values([
    { groupId: groupIdStr, cycleNumber: 1, memberUserId: m1.id, amountUsd: 15, currency: 'USD', reference: refM1, status: 'PENDING', method: 'ecocash' },
    { groupId: groupIdStr, cycleNumber: 1, memberUserId: m2.id, amountUsd: 15, currency: 'USD', reference: refM2, status: 'PENDING', method: 'ecocash' },
  ]);

  // 3. On-time settlement for m1: PAID, $0 fee, NO auto-payout, wallet_ledger USD + double-entry + audit event
  const s1 = await settleMukandoContributionStrict({
    reference: refM1,
    paidAmountUsd: 15,
    currency: 'USD',
    providerStatus: 'Paid',
    providerReference: `${TEST_TAG}-PN-1`,
  });
  assert.equal(s1.outcome, 'paid');
  assert.equal(s1.isLate, false);
  assert.equal(s1.payoutQueued, false);

  const [ledger1] = await db.select().from(walletLedger).where(eq(walletLedger.reference, refM1));
  assert.ok(ledger1);
  assert.equal(ledger1.currency, 'USD');
  assert.equal(ledger1.type, 'CONTRIBUTION');
  assert.equal(Number(ledger1.amountUsd), 15);

  const double1 = await db.select().from(financialLedger).where(eq(financialLedger.reference, refM1));
  assert.equal(double1.length, 2); // credit + debit pair

  const [autoPayoutCheck] = await db.select().from(mukandoPayouts).where(and(eq(mukandoPayouts.groupId, groupIdStr), eq(mukandoPayouts.cycleNumber, 1)));
  assert.equal(autoPayoutCheck, undefined, 'Must NOT auto-create payout');

  // 4. Duplicate notification NEVER duplicates ledger rows
  const s1Dup = await settleMukandoContributionStrict({
    reference: refM1,
    paidAmountUsd: 15,
    currency: 'USD',
    providerStatus: 'Paid',
  });
  assert.equal(s1Dup.outcome, 'duplicate');
  const ledger1All = await db.select().from(walletLedger).where(eq(walletLedger.reference, refM1));
  assert.equal(ledger1All.length, 1);

  // 5. Non-USD currency rejected & flagged
  const s2Curr = await settleMukandoContributionStrict({
    reference: refM2,
    paidAmountUsd: 15,
    currency: 'ZiG',
    providerStatus: 'Paid',
  });
  assert.equal(s2Curr.outcome, 'currency_mismatch');
  const [c2AfterCurr] = await db.select().from(mukandoContributions).where(eq(mukandoContributions.reference, refM2));
  assert.equal(c2AfterCurr.status, 'AMOUNT_MISMATCH');
  assert.equal(c2AfterCurr.reviewRequired, true);

  // 6. Reset m2 row to PENDING and test amount mismatch hold + freeze
  await db.update(mukandoContributions).set({ status: 'PENDING', reviewRequired: false }).where(eq(mukandoContributions.reference, refM2));
  const s2Amt = await settleMukandoContributionStrict({
    reference: refM2,
    paidAmountUsd: 14, // expected 15
    currency: 'USD',
    providerStatus: 'Paid',
  });
  assert.equal(s2Amt.outcome, 'amount_mismatch');
  assert.equal(s2Amt.frozen, true);

  // 7. Close Round 1: m2 and m3 missed -> shortfall = $30, collected = $15, pendingRemovalReview = true
  const closed = await closeMukandoRound({ groupIdNum: group.id, cycleNumber: 1, adminUserId: admin.id });
  assert.equal(closed.ok, true);
  assert.equal(closed.summary.collectedUsd, 15);
  assert.equal(closed.summary.shortfallUsd, 30);
  assert.equal(closed.summary.payoutEligibleUsd, 15);
  assert.equal(closed.round.status, 'shortfall');

  const [m3AfterClose] = await db.select().from(mukandoGroupMembers).where(eq(mukandoGroupMembers.id, memberRows[2].id));
  assert.equal(m3AfterClose.missedCount, 1);
  assert.equal(m3AfterClose.pendingRemovalReview, true);

  // 8. Admin removes m3 -> effective NEXT cycle only; past Round 1 snapshot still has 3 members
  const removed = await decideRemoveMukandoMember({
    groupIdNum: group.id,
    memberId: memberRows[2].id,
    adminUserId: admin.id,
    note: 'Missed round 1 deadline per test',
  });
  assert.equal(removed.ok, true);
  assert.equal(removed.member.membershipStatus, 'removed');

  const [r1Still] = await db.select().from(mukandoRounds).where(and(eq(mukandoRounds.groupId, groupIdStr), eq(mukandoRounds.cycleNumber, 1)));
  assert.equal(r1Still.expectedCount, 3);

  // Round 2 snapshot excludes removed member m3
  const snap2 = await db.transaction((tx) => getOrCreateRoundSnapshotTx(tx, group.id, 2));
  assert.equal(snap2.round.expectedCount, 2);

  // 9. Late payment for Round 1 by m3 -> routed to ORIGINAL recipient (m1) in mukando_late_batches!
  await db.insert(mukandoContributions).values({
    groupId: groupIdStr,
    cycleNumber: 1,
    memberUserId: m3.id,
    amountUsd: 15,
    currency: 'USD',
    reference: refM3,
    status: 'PENDING',
    method: 'ecocash',
  }).onConflictDoUpdate({
    target: [mukandoContributions.groupId, mukandoContributions.cycleNumber, mukandoContributions.memberUserId],
    set: { reference: refM3, status: 'PENDING', amountUsd: 15 },
  });

  const s3Late = await settleMukandoContributionStrict({
    reference: refM3,
    paidAmountUsd: 15,
    currency: 'USD',
    providerStatus: 'Paid',
    providerReference: `${TEST_TAG}-PN-3`,
  });
  assert.equal(s3Late.outcome, 'paid');
  assert.equal(s3Late.isLate, true);
  assert.ok(s3Late.lateBatchId);

  const [batch] = await db.select().from(mukandoLateBatches).where(eq(mukandoLateBatches.id, s3Late.lateBatchId));
  assert.equal(batch.recipientUserId, m1.id, 'Late payment MUST route to original snapshot recipient');
  assert.equal(Number(batch.grossAmountUsd), 15);
  assert.equal(Number(batch.feeUsd), 0);
  assert.equal(batch.status, 'READY_NEXT_WINDOW'); // >= $10 threshold met
  assert.ok(batch.dueWindowAt instanceof Date);

  // 10. Reversal on m1's PAID contribution -> freezes Round 1 + late batch + appends offsetting REVERSAL ledger row
  const rev = await settleMukandoContributionStrict({
    reference: refM1,
    providerStatus: 'reversed',
    providerReference: `${TEST_TAG}-REV-1`,
  });
  assert.equal(rev.outcome, 'reversed');
  assert.equal(rev.frozen, true);

  const [r1Frozen] = await db.select().from(mukandoRounds).where(and(eq(mukandoRounds.groupId, groupIdStr), eq(mukandoRounds.cycleNumber, 1)));
  assert.equal(r1Frozen.isFrozen, true);
  assert.equal(r1Frozen.status, 'frozen');

  const [batchFrozen] = await db.select().from(mukandoLateBatches).where(eq(mukandoLateBatches.id, batch.id));
  assert.equal(batchFrozen.status, 'FROZEN');

  const [revLedger] = await db.select().from(walletLedger).where(eq(walletLedger.reference, `${refM1}-REV`));
  assert.ok(revLedger);
  assert.equal(revLedger.type, 'REVERSAL');
  assert.equal(revLedger.direction, 'DEBIT');
  assert.equal(Number(revLedger.amountUsd), 15);
  assert.equal(revLedger.currency, 'USD');

  // 11. Audit event hash chain & double-entry ledger balance invariants remain intact on live DB
  const chainCheck = await verifyAuditEventChain(500);
  assert.equal(chainCheck.ok, true, `Audit chain failed: ${chainCheck.reason}`);
  assert.ok(chainCheck.checked >= 5);

  const doubleEntryCheck = await verifyDoubleEntryIntegrity();
  assert.equal(doubleEntryCheck.ok, true, `Double entry imbalance: ${doubleEntryCheck.imbalanceCents}`);
  assert.equal(doubleEntryCheck.nonUsdEntries, 0);

  // Confirm audit rows written with our test tag
  const auditRows = await db.select().from(auditEvents).where(eq(auditEvents.reference, refM1));
  assert.ok(auditRows.length >= 2);
});

after(async () => {
  await createPool().end();
});
