import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { and, eq, inArray, like } from 'drizzle-orm';
import { createPool, db } from '../src/db/index.ts';
import {
  adminAuditLogs,
  auditEvents,
  dailyReconciliationSignoffs,
  escrowHolds,
  financialLedger,
  marketplaceOrders,
  marketplaceRefunds,
  mukandoContributions,
  mukandoGroupMembers,
  mukandoGroups,
  mukandoLateBatches,
  mukandoPayouts,
  mukandoRounds,
  payoutAccounts,
  sellerPayouts,
  tutorialSales,
  tutorials,
  users,
  videoSales,
  videos,
  walletLedger,
  walletTransactions,
  withdrawals,
} from '../src/db/schema.ts';
import {
  computeRecipientPayoutBreakdown,
  confirmMukandoPayoutPaid,
  approveMukandoPayout,
  prepareMukandoLateBatchPayout,
  prepareMukandoRoundPayout,
  recordMukandoPayoutFailure,
  reviewPayoutAccount,
  submitPayoutAccountRequest,
} from '../src/server/mukandoPayoutService.ts';
import {
  VIDEO_V1_PLATFORM_FEE_RATE,
  appendWalletCorrection,
  approveWithdrawalByStaff,
  computeVideoUnlockSplit,
  computeWalletFormula,
  confirmWithdrawalPaidByStaff,
  getUserWalletSnapshot,
  importLegacyOpeningEntries,
  prepareWithdrawalByStaff,
  signOffDailyReconciliation,
} from '../src/server/walletService.ts';
import { hasForbiddenPinField } from '../src/server/paymentService.ts';
import { verifyAuditEventChain, verifyDoubleEntryIntegrity } from '../src/server/auditLogService.ts';

const TAG = `STEP23TEST-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

// --- Unit Tests ---

test('Step 2: Recipient payout breakdown enforces $0 Vusani cut and recipient-borne IMT fee', () => {
  const ok = computeRecipientPayoutBreakdown(100, 1.5);
  assert.equal(ok.ok, true);
  assert.equal(ok.currency, 'USD');
  assert.equal(ok.grossAmountUsd, 100);
  assert.equal(ok.vusaniFeeUsd, 0);
  assert.equal(ok.transferFeeUsd, 1.5);
  assert.equal(ok.netAmountUsd, 98.5);
  assert.equal(ok.feeBearer, 'recipient');

  const badZero = computeRecipientPayoutBreakdown(0, 0);
  assert.equal(badZero.ok, false);
  const badFee = computeRecipientPayoutBreakdown(10, 10);
  assert.equal(badFee.ok, false);
});

test('Step 3: Wallet formula passes brief worked example (Debt NOT double-deducted)', () => {
  // Earn $9.50 -> withdraw $9.50 -> refund $9.50 => Balance = -9.50 => Available $0, Debt $9.50
  const afterRefund = computeWalletFormula({
    sellerNetSalesUsd: 9.5,
    deliveryEarningsUsd: 0,
    newVideoNetEarningsUsd: 0,
    legacyOpeningNetUsd: 0,
    refundsUsd: 9.5,
    completedWithdrawalsUsd: 9.5,
    pendingWithdrawalsUsd: 0,
  });
  assert.equal(afterRefund.balanceUsd, -9.5);
  assert.equal(afterRefund.availableUsd, 0);
  assert.equal(afterRefund.debtUsd, 9.5);

  // Next $20.00 earning => clears $9.50 debt first => Available $10.50, Debt $0
  const afterNextEarning = computeWalletFormula({
    sellerNetSalesUsd: 29.5,
    deliveryEarningsUsd: 0,
    newVideoNetEarningsUsd: 0,
    legacyOpeningNetUsd: 0,
    refundsUsd: 9.5,
    completedWithdrawalsUsd: 9.5,
    pendingWithdrawalsUsd: 0,
  });
  assert.equal(afterNextEarning.balanceUsd, 10.5);
  assert.equal(afterNextEarning.availableUsd, 10.5);
  assert.equal(afterNextEarning.debtUsd, 0);
});

test('Step 3: Video v1 paid unlock takes 5% platform fee once (creator keeps 95% net)', () => {
  assert.equal(VIDEO_V1_PLATFORM_FEE_RATE, 0.05);
  const split = computeVideoUnlockSplit(10);
  assert.equal(split.grossAmountUsd, 10);
  assert.equal(split.platformFeeUsd, 0.5);
  assert.equal(split.creatorNetUsd, 9.5);

  const routesSrc = fs.readFileSync('src/server/routes.ts', 'utf8');
  assert.match(routesSrc, /computeVideoUnlockSplit\(video\.priceUsd\)/);
  assert.match(routesSrc, /New tutorial sales are disabled in v1/);
  assert.doesNotMatch(routesSrc, /apiRouter\.post\('\/tutorials\/paynow'[^}]+PAYNOW_INTEGRATION_ID/);
});

test('Step 2 & 3 UI: Withdraw & AdminStep23Panels have zero PIN inputs, zero outer Card wrappers, USD-only', () => {
  for (const file of ['src/components/Withdraw.tsx', 'src/components/AdminStep23Panels.tsx']) {
    const src = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(src, /type=["']password["']/i);
    assert.doesNotMatch(src, /<Card[\s>]/);
    assert.doesNotMatch(src, /'ZiG'|"ZiG"|currency:\s*['"]ZWG/i);
  }
  assert.equal(hasForbiddenPinField({ pin: '1234' }), true);
});

// --- Real PostgreSQL Integration Tests ---

const createdUserIds = [];
const createdGroupIds = [];
const createdVideoIds = [];
const createdTutorialIds = [];
const createdOrderIds = [];
const todayDate = new Date().toISOString().slice(0, 10);

async function makeUser(suffix, role = 'user', realBalanceUsd = 0) {
  const uid = `${TAG}-${suffix}`;
  const [u] = await db
    .insert(users)
    .values({
      uid,
      email: `${uid.toLowerCase()}@test.local`,
      displayName: `Test ${suffix}`,
      passwordHash: 'not-a-login-hash',
      role,
      realBalanceUsd,
      emailVerified: true,
    })
    .returning();
  createdUserIds.push(u.id);
  return u;
}

after(async () => {
  try {
    if (createdGroupIds.length) {
      const gStrs = createdGroupIds.map(String);
      await db.delete(mukandoLateBatches).where(inArray(mukandoLateBatches.groupId, gStrs));
      await db.delete(mukandoPayouts).where(inArray(mukandoPayouts.groupId, gStrs));
      await db.delete(mukandoContributions).where(inArray(mukandoContributions.groupId, gStrs));
      await db.delete(mukandoRounds).where(inArray(mukandoRounds.groupId, gStrs));
      await db.delete(mukandoGroupMembers).where(inArray(mukandoGroupMembers.groupId, createdGroupIds));
      await db.delete(mukandoGroups).where(inArray(mukandoGroups.id, createdGroupIds));
    }
    if (createdUserIds.length) {
      await db.delete(payoutAccounts).where(inArray(payoutAccounts.userId, createdUserIds));
      await db.delete(walletTransactions).where(inArray(walletTransactions.userId, createdUserIds));
      await db.delete(walletLedger).where(inArray(walletLedger.userId, createdUserIds));
      await db.delete(financialLedger).where(inArray(financialLedger.userId, createdUserIds));
      await db.delete(withdrawals).where(inArray(withdrawals.userId, createdUserIds));
      await db.delete(adminAuditLogs).where(inArray(adminAuditLogs.adminUserId, createdUserIds));
      await db.delete(escrowHolds).where(inArray(escrowHolds.sellerUserId, createdUserIds));
      await db.delete(sellerPayouts).where(inArray(sellerPayouts.sellerUserId, createdUserIds));
      await db.delete(marketplaceRefunds).where(inArray(marketplaceRefunds.buyerUserId, createdUserIds));
      await db.delete(videoSales).where(inArray(videoSales.sellerUserId, createdUserIds));
      await db.delete(tutorialSales).where(inArray(tutorialSales.sellerUserId, createdUserIds));
      if (createdVideoIds.length) {
        await db.delete(videos).where(inArray(videos.id, createdVideoIds));
      }
      if (createdTutorialIds.length) {
        await db.delete(tutorials).where(inArray(tutorials.id, createdTutorialIds));
      }
      if (createdOrderIds.length) {
        await db.delete(marketplaceOrders).where(inArray(marketplaceOrders.id, createdOrderIds));
      }
      await db.delete(auditEvents).where(inArray(auditEvents.actorUserId, createdUserIds));
      await db.delete(dailyReconciliationSignoffs).where(eq(dailyReconciliationSignoffs.reconciliationDate, '2020-01-01'));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
  } finally {
    await createPool().end();
  }
});

test('Step 2 DB: Payout number verification & change keeps old verified number active, blocks self-approval', async () => {
  const member = await makeUser('pacc-member', 'user');
  const maker = await makeUser('pacc-maker', 'admin');

  const sub1 = await submitPayoutAccountRequest({
    userId: member.id,
    method: 'ecocash',
    phone: '0771112222',
    currency: 'USD',
  });
  assert.equal(sub1.ok, true);
  assert.equal(sub1.account.status, 'pending_verification');

  // Reject non-USD
  const badCurr = await submitPayoutAccountRequest({
    userId: member.id,
    method: 'ecocash',
    phone: '0771112222',
    currency: 'ZiG',
  });
  assert.equal(badCurr.ok, false);
  assert.equal(badCurr.status, 400);

  // Admin cannot verify their own payout account
  const makerSub = await submitPayoutAccountRequest({
    userId: maker.id,
    method: 'ecocash',
    phone: '0773334444',
    currency: 'USD',
  });
  assert.equal(makerSub.ok, true);
  const selfReview = await reviewPayoutAccount({
    accountId: makerSub.account.id,
    adminUserId: maker.id,
    decision: 'approve',
  });
  assert.equal(selfReview.ok, false);
  assert.equal(selfReview.status, 403);

  // Admin verifies member payout number
  const verified = await reviewPayoutAccount({
    accountId: sub1.account.id,
    adminUserId: maker.id,
    decision: 'approve',
    note: 'Matched account name',
  });
  assert.equal(verified.ok, true);
  assert.equal(verified.account.status, 'verified');

  // Change request keeps old verified phone active until staff approves
  const chg = await submitPayoutAccountRequest({
    userId: member.id,
    method: 'onemoney',
    phone: '0719998888',
    currency: 'USD',
  });
  assert.equal(chg.ok, true);
  assert.equal(chg.isChangeRequest, true);
  assert.equal(chg.account.status, 'pending_change');
  assert.equal(chg.account.phone, '0771112222'); // Old verified number stays active!

  const approvedChg = await reviewPayoutAccount({
    accountId: chg.account.id,
    adminUserId: maker.id,
    decision: 'approve',
    note: 'Verified new line',
  });
  assert.equal(approvedChg.ok, true);
  assert.equal(approvedChg.account.status, 'verified');
  assert.equal(approvedChg.account.method, 'onemoney');
  assert.equal(approvedChg.account.phone, '0719998888');
});

test('Step 2 DB: Mukando manual maker-checker round payout + late batch partial index + failure recording', async () => {
  const recipient = await makeUser('muk-recip', 'user');
  const payer = await makeUser('muk-payer', 'user');
  const maker = await makeUser('muk-maker', 'admin');
  const checker = await makeUser('muk-checker', 'admin');

  // Verify recipient payout number first
  const acc = await submitPayoutAccountRequest({
    userId: recipient.id,
    method: 'ecocash',
    phone: '0775556666',
    currency: 'USD',
  });
  await reviewPayoutAccount({ accountId: acc.account.id, adminUserId: maker.id, decision: 'approve' });

  const [grp] = await db
    .insert(mukandoGroups)
    .values({
      ownerUserId: recipient.id,
      name: `${TAG} Circle`,
      contributionUsd: 20,
      cycle: 'weekly',
    })
    .returning();
  createdGroupIds.push(grp.id);
  const gId = String(grp.id);

  await db.insert(mukandoGroupMembers).values([
    { groupId: grp.id, memberUserId: recipient.id, memberRef: `M-${recipient.id}`, membershipStatus: 'active' },
    { groupId: grp.id, memberUserId: payer.id, memberRef: `M-${payer.id}`, membershipStatus: 'active' },
  ]);

  // Seed frozen round first -> must block prepare
  await db.insert(mukandoRounds).values({
    groupId: gId,
    cycleNumber: 1,
    amountUsd: 20,
    currency: 'USD',
    expectedCount: 2,
    recipientUserId: recipient.id,
    status: 'frozen',
    isFrozen: true,
    membersSnapshotJson: [
      { memberUserId: recipient.id, name: 'Recip' },
      { memberUserId: payer.id, name: 'Payer' },
    ],
    deadlineAt: new Date(),
  });
  await db.insert(mukandoContributions).values([
    {
      groupId: gId,
      cycleNumber: 1,
      memberUserId: recipient.id,
      amountUsd: 20,
      currency: 'USD',
      reference: `${TAG}-C1`,
      status: 'PAID',
      paidAt: new Date(),
    },
    {
      groupId: gId,
      cycleNumber: 1,
      memberUserId: payer.id,
      amountUsd: 20,
      currency: 'USD',
      reference: `${TAG}-C2`,
      status: 'PAID',
      paidAt: new Date(),
    },
  ]);

  const blockedFrozen = await prepareMukandoRoundPayout({
    groupId: gId,
    cycleNumber: 1,
    preparerUserId: maker.id,
    transferFeeUsd: 1,
  });
  assert.equal(blockedFrozen.ok, false);
  assert.equal(blockedFrozen.status, 409);

  // Unfreeze & mark complete
  await db
    .update(mukandoRounds)
    .set({ isFrozen: false, status: 'complete' })
    .where(and(eq(mukandoRounds.groupId, gId), eq(mukandoRounds.cycleNumber, 1)));

  // Maker prepares round payout: $40 gross, $0 Vusani cut, $1.00 IMT fee, $39 net
  const prep = await prepareMukandoRoundPayout({
    groupId: gId,
    cycleNumber: 1,
    preparerUserId: maker.id,
    transferFeeUsd: 1,
    note: 'Verified round 1 collected',
  });
  assert.equal(prep.ok, true);
  assert.equal(prep.payout.grossAmountUsd, 40);
  assert.equal(prep.payout.feeUsd, 0);
  assert.equal(prep.payout.transferFeeUsd, 1);
  assert.equal(prep.payout.netAmountUsd, 39);
  assert.equal(prep.payout.status, 'PENDING_APPROVAL');

  // Self-approval strictly blocked
  const selfApp = await approveMukandoPayout({
    payoutId: prep.payout.id,
    approverUserId: maker.id,
    decision: 'approve',
  });
  assert.equal(selfApp.ok, false);
  assert.equal(selfApp.status, 403);

  // Different admin approves
  const app = await approveMukandoPayout({
    payoutId: prep.payout.id,
    approverUserId: checker.id,
    decision: 'approve',
  });
  assert.equal(app.ok, true);
  assert.equal(app.payout.status, 'APPROVED');

  // Confirm paid without ref rejected
  const noRef = await confirmMukandoPayoutPaid({
    payoutId: prep.payout.id,
    confirmerUserId: checker.id,
    providerReference: '',
    evidenceNote: 'Sent manually',
  });
  assert.equal(noRef.ok, false);

  // Confirm paid with external transfer ref & evidence
  const paid = await confirmMukandoPayoutPaid({
    payoutId: prep.payout.id,
    confirmerUserId: checker.id,
    providerReference: `${TAG}-ECO-991`,
    evidenceNote: 'EcoCash confirmation SMS matched',
  });
  assert.equal(paid.ok, true);
  assert.equal(paid.payout.status, 'PAID');
  assert.equal(paid.payout.providerReference, `${TAG}-ECO-991`);

  // Verify partial unique index allows a late_batch payout on the SAME (group_id, cycle_number)!
  const [lateBatch] = await db
    .insert(mukandoLateBatches)
    .values({
      groupId: gId,
      originalCycleNumber: 1,
      recipientUserId: recipient.id,
      currency: 'USD',
      grossAmountUsd: 15,
      feeUsd: 0,
      netAmountUsd: 15,
      status: 'READY_NEXT_WINDOW',
      oldestPaidAt: new Date(),
      dueWindowAt: new Date(),
    })
    .returning();

  const latePrep = await prepareMukandoLateBatchPayout({
    batchId: lateBatch.id,
    preparerUserId: maker.id,
    transferFeeUsd: 0.5,
  });
  assert.equal(latePrep.ok, true);
  assert.equal(latePrep.payout.payoutType, 'late_batch');
  assert.equal(latePrep.payout.recipientUserId, recipient.id); // Original recipient!
  assert.equal(latePrep.payout.netAmountUsd, 14.5);

  // Record failed attempt on late batch payout
  const failRes = await recordMukandoPayoutFailure({
    payoutId: latePrep.payout.id,
    adminUserId: checker.id,
    reason: 'Recipient wallet daily limit reached',
  });
  assert.equal(failRes.ok, true);
  assert.equal(failRes.payout.status, 'FAILED');
  assert.equal(failRes.payout.attempts, 1);

  // Verify recipient wallet: Mukando OUT is Paid out direct, NEVER Available!
  const recipWallet = await getUserWalletSnapshot(recipient.id);
  assert.equal(recipWallet.availableUsd, 0);
  assert.equal(recipWallet.breakdown.mukandoOutUsd, 39);
});

test('Step 3 DB: Legacy import idempotency, offsetting correction, withdrawal maker-checker & daily sign-off', async () => {
  const creator = await makeUser('wal-creator', 'user', 25.0);
  const buyer = await makeUser('wal-buyer', 'user', 0);
  const maker = await makeUser('wal-maker', 'admin');
  const checker = await makeUser('wal-checker', 'admin');

  const [vid] = await db
    .insert(videos)
    .values({
      sellerUserId: creator.id,
      creatorName: 'Test Creator',
      title: `${TAG} Video`,
      videoUrl: '/api/videos/media/test.mp4',
      priceUsd: 10,
      status: 'listed',
    })
    .returning();
  createdVideoIds.push(vid.id);

  const [tut] = await db
    .insert(tutorials)
    .values({
      sellerUserId: creator.id,
      title: `${TAG} Tutorial`,
      type: 'paid',
      priceUsd: 10,
      status: 'approved',
    })
    .returning();
  createdTutorialIds.push(tut.id);

  await db.insert(videoSales).values({
    videoId: vid.id,
    buyerUserId: buyer.id,
    sellerUserId: creator.id,
    reference: `${TAG}-VS1`,
    method: 'ecocash',
    amountUsd: 10,
    sellerEarningsUsd: 9.5,
    orphanShareUsd: 0.5,
    status: 'paid',
  });
  await db.insert(tutorialSales).values({
    tutorialId: tut.id,
    buyerUserId: buyer.id,
    sellerUserId: creator.id,
    reference: `${TAG}-TS1`,
    method: 'ecocash',
    amountUsd: 10,
    sellerEarningsUsd: 9.0,
    orphanShareUsd: 1.0,
    status: 'paid',
  });

  // First import preserves legacy video + tutorial ONCE (already net, no second 5%)
  const imp1 = await importLegacyOpeningEntries(maker.id);
  assert.equal(imp1.ok, true);
  assert.ok(imp1.importedVideo >= 1);
  assert.ok(imp1.importedTutorial >= 1);

  // Second import inserts 0 duplicates for our refs
  const imp2 = await importLegacyOpeningEntries(maker.id);
  const legRows = await db
    .select()
    .from(walletTransactions)
    .where(and(eq(walletTransactions.userId, creator.id), like(walletTransactions.reference, `${TAG}%`)));
  assert.equal(legRows.length, 2);
  assert.ok(legRows.every((r) => r.isLegacy === true));
  assert.equal(imp2.ok, true);

  // Check creator wallet: 9.50 + 9.00 = 18.50 (NO double count with videoSales/tutorialSales, NO second 5%!)
  const snap1 = await getUserWalletSnapshot(creator.id);
  assert.equal(snap1.availableUsd, 18.5);
  assert.equal(snap1.debtUsd, 0);

  // Append-only offsetting correction (+$1.50 linked to first legacy entry)
  const corr = await appendWalletCorrection({
    userId: creator.id,
    originalEntryId: legRows[0].id,
    direction: 'CREDIT',
    amountUsd: 1.5,
    reason: 'Manual adjustment linked to legacy record',
    adminUserId: maker.id,
  });
  assert.equal(corr.ok, true);
  const snap2 = await getUserWalletSnapshot(creator.id);
  assert.equal(snap2.availableUsd, 20.0);

  // Maker-checker withdrawal ($10 gross, $0.50 recipient fee, $9.50 net)
  const [wdr] = await db
    .insert(withdrawals)
    .values({
      userId: creator.id,
      amountUsd: 10,
      grossAmountUsd: 10,
      feeUsd: 0,
      netAmountUsd: 10,
      currency: 'USD',
      phone: '0778889999',
      method: 'EcoCash',
      status: 'pending',
      reference: `${TAG}-WDR1`,
    })
    .returning();

  // Pending reserves $10 -> Available drops from $20 to $10, Pending = $10
  const snapPending = await getUserWalletSnapshot(creator.id);
  assert.equal(snapPending.availableUsd, 10.0);
  assert.equal(snapPending.pendingUsd, 10.0);

  const prepW = await prepareWithdrawalByStaff({
    withdrawalId: wdr.id,
    preparerUserId: maker.id,
    transferFeeUsd: 0.5,
    note: 'Checked balance',
  });
  assert.equal(prepW.ok, true);
  assert.equal(prepW.withdrawal.netAmountUsd, 9.5);

  // Self-approval blocked
  const selfW = await approveWithdrawalByStaff({
    withdrawalId: wdr.id,
    approverUserId: maker.id,
    decision: 'approve',
  });
  assert.equal(selfW.ok, false);
  assert.equal(selfW.status, 403);

  // Second admin approves & confirms paid
  const appW = await approveWithdrawalByStaff({
    withdrawalId: wdr.id,
    approverUserId: checker.id,
    decision: 'approve',
  });
  assert.equal(appW.ok, true);

  const paidW = await confirmWithdrawalPaidByStaff({
    withdrawalId: wdr.id,
    confirmerUserId: checker.id,
    providerReference: `${TAG}-WDRECO-1`,
    evidenceNote: 'EcoCash transfer confirmed',
  });
  assert.equal(paidW.ok, true);
  assert.equal(paidW.withdrawal.status, 'paid');

  // Verify rejection releases reserve
  const [wdrRej] = await db
    .insert(withdrawals)
    .values({
      userId: creator.id,
      amountUsd: 4,
      grossAmountUsd: 4,
      feeUsd: 0,
      netAmountUsd: 4,
      currency: 'USD',
      phone: '0778889999',
      method: 'EcoCash',
      status: 'pending',
      reference: `${TAG}-WDR-REJ`,
    })
    .returning();
  assert.equal((await getUserWalletSnapshot(creator.id)).availableUsd, 6.0);
  await prepareWithdrawalByStaff({ withdrawalId: wdrRej.id, preparerUserId: maker.id, transferFeeUsd: 0 });
  const rejRes = await approveWithdrawalByStaff({
    withdrawalId: wdrRej.id,
    approverUserId: checker.id,
    decision: 'reject',
    reason: 'Number mismatch',
  });
  assert.equal(rejRes.ok, true);
  assert.equal((await getUserWalletSnapshot(creator.id)).availableUsd, 10.0);

  // Daily reconciliation sign-off
  const signoff = await signOffDailyReconciliation({
    adminUserId: checker.id,
    date: '2020-01-01',
    note: 'Test signoff',
  });
  assert.equal(signoff.ok, true);
  assert.equal(signoff.signoff.currency, 'USD');

  // Global integrity checks
  const chain = await verifyAuditEventChain();
  assert.equal(chain.ok, true, `Audit chain broken: ${JSON.stringify(chain)}`);
  const dbl = await verifyDoubleEntryIntegrity();
  assert.equal(dbl.ok, true, `Double entry broken: ${JSON.stringify(dbl)}`);
});
