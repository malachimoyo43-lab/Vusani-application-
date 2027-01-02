import crypto from 'node:crypto';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adminAuditLogs,
  dailyReconciliationSignoffs,
  escrowHolds,
  marketplaceOrders,
  marketplaceRefunds,
  mukandoContributions,
  mukandoLateBatches,
  mukandoPayouts,
  payoutAccounts,
  sellerPayouts,
  tutorialSales,
  users,
  videoSales,
  walletTransactions,
  withdrawals,
} from '../db/schema.ts';
import { recordAuditEvent } from './auditLogService.ts';
import { recordDoubleEntry } from './ledger.ts';
import { validateMukandoCurrency } from './mukandoPaymentService.ts';
import { maskPhoneNumber } from './paymentService.ts';
import { normalizeZimPhone, roundMoneyUsd } from './paynow.ts';

export const WALLET_CURRENCY = 'USD' as const;
export const VIDEO_V1_PLATFORM_FEE_RATE = 0.05; // 5% platform cut, creator keeps 95% net

export interface WalletFormulaInput {
  sellerNetSalesUsd: number;
  deliveryEarningsUsd: number;
  newVideoNetEarningsUsd: number;
  legacyOpeningNetUsd: number;
  refundsUsd: number;
  completedWithdrawalsUsd: number;
  pendingWithdrawalsUsd: number;
}

/**
 * Authoritative V1 Hardened Wallet Formula (USD only):
 *   Balance = seller net sales (price - 5%, once)
 *           + delivery earnings
 *           + new video net earnings (price - 5%, once)
 *           + preserved old earnings (legacy opening, once only, already net)
 *           - refunds (once only)
 *           - completed withdrawals / linked payouts (one payout path)
 *           - pending withdrawals / linked payouts
 *   Available = Balance if Balance > 0 else 0
 *   Debt      = -Balance if Balance < 0 else 0  (NOT deducted again!)
 *
 * Mukando IN is NEVER added to Balance/Available.
 * Mukando OUT is tracked as Paid out direct (never deducted from Available).
 */
export function computeWalletFormula(input: WalletFormulaInput) {
  const balanceUsd = roundMoneyUsd(
    Number(input.sellerNetSalesUsd || 0) +
      Number(input.deliveryEarningsUsd || 0) +
      Number(input.newVideoNetEarningsUsd || 0) +
      Number(input.legacyOpeningNetUsd || 0) -
      Number(input.refundsUsd || 0) -
      Number(input.completedWithdrawalsUsd || 0) -
      Number(input.pendingWithdrawalsUsd || 0)
  );
  const availableUsd = balanceUsd > 0 ? balanceUsd : 0;
  const debtUsd = balanceUsd < 0 ? roundMoneyUsd(-balanceUsd) : 0;
  return {
    currency: WALLET_CURRENCY,
    balanceUsd,
    availableUsd,
    debtUsd,
  };
}

/**
 * Computes Video v1 net earnings (paid unlock only, views/free reels = $0, 5% fee once).
 */
export function computeVideoUnlockSplit(priceUsd: number) {
  const gross = roundMoneyUsd(Math.max(0, Number(priceUsd || 0)));
  const platformFeeUsd = roundMoneyUsd(gross * VIDEO_V1_PLATFORM_FEE_RATE);
  const creatorNetUsd = roundMoneyUsd(gross - platformFeeUsd);
  return { grossAmountUsd: gross, platformFeeUsd, creatorNetUsd };
}

export interface WalletHistoryLine {
  id: string;
  date: string;
  type: string;
  currency: 'USD';
  amountUsd: number;
  grossAmountUsd: number;
  feeAmountUsd: number;
  netAmountUsd: number;
  direction: 'CREDIT' | 'DEBIT' | 'INFO';
  status: string;
  reference: string;
  source: string;
  deductions: string;
  isLegacy: boolean;
  reason?: string;
  originalEntryId?: number | null;
}

/**
 * Server-authoritative My Wallet snapshot for ONE user (own records only).
 * Strict once-only deduplication across legacy entries, escrow releases, video unlocks,
 * Mukando in/out, purchases, refunds, withdrawals, and offsetting corrections.
 */
export async function getUserWalletSnapshot(userId: number) {
  const [
    [userRow],
    [payoutAccount],
    storedTxRows,
    escrowRows,
    linkedSellerPayouts,
    refundRows,
    userWithdrawals,
    buyerOrders,
    vidSaleRows,
    tutSaleRows,
    mukInRows,
    mukOutRows,
    mukLateRows,
  ] = await Promise.all([
    db.select({ id: users.id, realBalanceUsd: users.realBalanceUsd, role: users.role }).from(users).where(eq(users.id, userId)).limit(1),
    db.select().from(payoutAccounts).where(eq(payoutAccounts.userId, userId)).limit(1),
    db.select().from(walletTransactions).where(eq(walletTransactions.userId, userId)).orderBy(desc(walletTransactions.createdAt)).limit(300),
    db.select().from(escrowHolds).where(eq(escrowHolds.sellerUserId, userId)).orderBy(desc(escrowHolds.createdAt)),
    db.select().from(sellerPayouts).where(eq(sellerPayouts.sellerUserId, userId)).orderBy(desc(sellerPayouts.preparedAt)),
    db.select().from(marketplaceRefunds).where(or(eq(marketplaceRefunds.buyerUserId, userId), sql`EXISTS (SELECT 1 FROM marketplace_orders mo WHERE mo.id = ${marketplaceRefunds.orderId} AND mo.seller_user_id = ${userId})`)).orderBy(desc(marketplaceRefunds.preparedAt)),
    db.select().from(withdrawals).where(eq(withdrawals.userId, userId)).orderBy(desc(withdrawals.createdAt)),
    db.select().from(marketplaceOrders).where(eq(marketplaceOrders.buyerUserId, userId)).orderBy(desc(marketplaceOrders.createdAt)).limit(100),
    db.select().from(videoSales).where(eq(videoSales.sellerUserId, userId)).orderBy(desc(videoSales.createdAt)),
    db.select().from(tutorialSales).where(eq(tutorialSales.sellerUserId, userId)).orderBy(desc(tutorialSales.createdAt)),
    db.select().from(mukandoContributions).where(eq(mukandoContributions.memberUserId, userId)).orderBy(desc(mukandoContributions.createdAt)),
    db.select().from(mukandoPayouts).where(eq(mukandoPayouts.recipientUserId, userId)).orderBy(desc(mukandoPayouts.createdAt)),
    db.select().from(mukandoLateBatches).where(and(eq(mukandoLateBatches.recipientUserId, userId), inArray(mukandoLateBatches.status, ['ACCUMULATING', 'READY_NEXT_WINDOW', 'QUEUED_PAYOUT']))),
  ]);

  const legacyVideoRefs = new Set(
    storedTxRows.filter((t) => t.isLegacy && t.entryType === 'legacy_video_sale').map((t) => t.reference)
  );
  const legacyTutorialRefs = new Set(
    storedTxRows.filter((t) => t.isLegacy && t.entryType === 'legacy_tutorial_sale').map((t) => t.reference)
  );
  const withdrawalRefs = new Set(userWithdrawals.map((w) => w.reference));

  // --- Formula Components (USD, strictly once-only) ---
  let sellerNetSalesUsd = 0;
  let deliveryEarningsUsd = 0;
  let pendingEscrowUsd = 0;
  let fivePctFeesUsd = 0;
  let newVideoNetEarningsUsd = 0;
  let legacyOpeningNetUsd = 0;
  let refundsUsd = 0;
  let completedWithdrawalsUsd = 0;
  let pendingWithdrawalsUsd = 0;
  let mukandoInUsd = 0;
  let mukandoOutUsd = 0;
  let purchasesUsd = 0;
  let employerJobFeesUsd = 0;
  let correctionsNetUsd = 0;

  const lines: WalletHistoryLine[] = [];

  // 1. Legacy opening entries + explicit wallet_transactions (corrections, employer job fees, video refunds)
  for (const tx of storedTxRows) {
    const amt = roundMoneyUsd(Number(tx.amountUsd || 0));
    if (tx.isLegacy && ['legacy_opening_balance', 'legacy_video_sale', 'legacy_tutorial_sale'].includes(tx.entryType)) {
      legacyOpeningNetUsd = roundMoneyUsd(legacyOpeningNetUsd + amt);
    } else if (tx.entryType === 'video_refund_debit') {
      refundsUsd = roundMoneyUsd(refundsUsd + amt);
    } else if (tx.entryType === 'employer_job_fee') {
      employerJobFeesUsd = roundMoneyUsd(employerJobFeesUsd + amt);
    } else if (tx.entryType === 'correction_offset') {
      correctionsNetUsd = roundMoneyUsd(correctionsNetUsd + (tx.direction === 'CREDIT' ? amt : -amt));
    }

    lines.push({
      id: `wtx-${tx.id}`,
      date: new Date(tx.createdAt).toISOString(),
      type: tx.entryType,
      currency: 'USD',
      amountUsd: amt,
      grossAmountUsd: roundMoneyUsd(Number(tx.grossAmountUsd || amt)),
      feeAmountUsd: roundMoneyUsd(Number(tx.feeAmountUsd || 0)),
      netAmountUsd: roundMoneyUsd(Number(tx.netAmountUsd || amt)),
      direction: tx.direction as 'CREDIT' | 'DEBIT' | 'INFO',
      status: tx.status,
      reference: tx.reference,
      source: tx.source,
      deductions: Number(tx.feeAmountUsd || 0) > 0 ? `$${Number(tx.feeAmountUsd).toFixed(2)}` : '—',
      isLegacy: Boolean(tx.isLegacy),
      reason: tx.reason || undefined,
      originalEntryId: tx.originalEntryId,
    });
  }

  // 2. Marketplace Escrow (seller net sales = price - 5% once, delivery earnings, pending awaiting delivery/dispute)
  for (const hold of escrowRows) {
    const grossProduct = roundMoneyUsd(Number(hold.amountUsd || 0));
    const cut5pct = roundMoneyUsd(grossProduct * 0.05);
    const netProduct = roundMoneyUsd(grossProduct - cut5pct);
    const sellerDelivery = roundMoneyUsd(Number(hold.sellerDeliveryBonusUsd || 0));

    if (hold.status === 'released') {
      sellerNetSalesUsd = roundMoneyUsd(sellerNetSalesUsd + netProduct);
      deliveryEarningsUsd = roundMoneyUsd(deliveryEarningsUsd + sellerDelivery);
      fivePctFeesUsd = roundMoneyUsd(fivePctFeesUsd + cut5pct);
    } else if (hold.status === 'held' || hold.status === 'frozen' || hold.status === 'refund_pending') {
      pendingEscrowUsd = roundMoneyUsd(pendingEscrowUsd + netProduct + sellerDelivery);
    }

    lines.push({
      id: `esc-${hold.id}`,
      date: new Date(hold.releasedAt || hold.createdAt).toISOString(),
      type: hold.status === 'released' ? 'sale_net' : 'sale_pending',
      currency: 'USD',
      amountUsd: roundMoneyUsd(netProduct + sellerDelivery),
      grossAmountUsd: roundMoneyUsd(grossProduct + sellerDelivery),
      feeAmountUsd: cut5pct,
      netAmountUsd: roundMoneyUsd(netProduct + sellerDelivery),
      direction: 'CREDIT',
      status: hold.status,
      reference: hold.reference,
      source: 'marketplace_order',
      deductions: `5% platform cut ($${cut5pct.toFixed(2)})`,
      isLegacy: false,
    });
  }

  // 3. Linked staff seller_payouts (one payout path: never double-count with withdrawals!)
  for (const sp of linkedSellerPayouts) {
    const amt = roundMoneyUsd(Number(sp.amountUsd || 0));
    if (withdrawalRefs.has(sp.reference)) continue; // Deduplicated against withdrawals
    if (sp.status === 'paid') {
      completedWithdrawalsUsd = roundMoneyUsd(completedWithdrawalsUsd + amt);
    } else if (sp.status === 'pending_approval' || sp.status === 'approved') {
      pendingWithdrawalsUsd = roundMoneyUsd(pendingWithdrawalsUsd + amt);
    }
    lines.push({
      id: `sp-${sp.id}`,
      date: new Date(sp.paidAt || sp.preparedAt).toISOString(),
      type: 'linked_payout',
      currency: 'USD',
      amountUsd: amt,
      grossAmountUsd: amt,
      feeAmountUsd: 0,
      netAmountUsd: amt,
      direction: 'DEBIT',
      status: sp.status,
      reference: sp.reference,
      source: 'seller_payout',
      deductions: '—',
      isLegacy: false,
    });
  }

  // 4. Video v1 earnings (paid unlock only; views/free reels = $0; never duplicate legacy video sales!)
  for (const vs of vidSaleRows) {
    if (vs.status !== 'paid') continue;
    if (legacyVideoRefs.has(vs.reference)) continue; // Already imported as legacy opening
    const net = roundMoneyUsd(Number(vs.sellerEarningsUsd || 0));
    const gross = roundMoneyUsd(Number(vs.amountUsd || 0));
    const fee = roundMoneyUsd(Math.max(0, gross - net));
    newVideoNetEarningsUsd = roundMoneyUsd(newVideoNetEarningsUsd + net);
    fivePctFeesUsd = roundMoneyUsd(fivePctFeesUsd + fee);

    lines.push({
      id: `vid-${vs.id}`,
      date: new Date(vs.createdAt).toISOString(),
      type: 'video_unlock_net',
      currency: 'USD',
      amountUsd: net,
      grossAmountUsd: gross,
      feeAmountUsd: fee,
      netAmountUsd: net,
      direction: 'CREDIT',
      status: 'available',
      reference: vs.reference,
      source: 'video_unlock',
      deductions: `Fee $${fee.toFixed(2)}`,
      isLegacy: false,
    });
  }

  // Legacy tutorial sales (read-only preserved; NO new tutorial sales allowed in v1)
  for (const ts of tutSaleRows) {
    if (ts.status !== 'paid') continue;
    if (legacyTutorialRefs.has(ts.reference)) continue; // Already imported as legacy opening
    const net = roundMoneyUsd(Number(ts.sellerEarningsUsd || 0));
    legacyOpeningNetUsd = roundMoneyUsd(legacyOpeningNetUsd + net);
    lines.push({
      id: `tut-${ts.id}`,
      date: new Date(ts.createdAt).toISOString(),
      type: 'legacy_tutorial_sale',
      currency: 'USD',
      amountUsd: net,
      grossAmountUsd: roundMoneyUsd(Number(ts.amountUsd || 0)),
      feeAmountUsd: roundMoneyUsd(Math.max(0, Number(ts.amountUsd || 0) - net)),
      netAmountUsd: net,
      direction: 'CREDIT',
      status: 'available',
      reference: ts.reference,
      source: 'legacy_tutorial',
      deductions: 'Already net (legacy)',
      isLegacy: true,
    });
  }

  // 5. Refunds (once only; seller-side debit reduces seller balance & can create Debt)
  for (const rf of refundRows) {
    const amt = roundMoneyUsd(Number(rf.amountUsd || 0));
    const isBuyer = rf.buyerUserId === userId;
    if (!isBuyer && rf.status === 'paid') {
      refundsUsd = roundMoneyUsd(refundsUsd + amt);
    }
    lines.push({
      id: `ref-${rf.id}`,
      date: new Date(rf.paidAt || rf.preparedAt).toISOString(),
      type: isBuyer ? 'refund_received' : 'refund_debit',
      currency: 'USD',
      amountUsd: amt,
      grossAmountUsd: amt,
      feeAmountUsd: 0,
      netAmountUsd: amt,
      direction: isBuyer ? 'CREDIT' : 'DEBIT',
      status: rf.status,
      reference: rf.reference,
      source: rf.refundSource,
      deductions: '—',
      isLegacy: false,
      reason: rf.reason,
    });
  }

  // 6. Withdrawals (pending reserves, paid deducts permanently, rejected releases)
  for (const w of userWithdrawals) {
    const gross = roundMoneyUsd(Number(w.grossAmountUsd || w.amountUsd || 0));
    const fee = roundMoneyUsd(Number(w.feeUsd || 0));
    const net = roundMoneyUsd(Number(w.netAmountUsd || Math.max(0, gross - fee)));
    if (w.status === 'sent' || w.status === 'paid') {
      completedWithdrawalsUsd = roundMoneyUsd(completedWithdrawalsUsd + gross);
    } else if (w.status === 'pending' || w.status === 'approved') {
      pendingWithdrawalsUsd = roundMoneyUsd(pendingWithdrawalsUsd + gross);
    }
    lines.push({
      id: `wdr-${w.id}`,
      date: new Date(w.paidAt || w.createdAt).toISOString(),
      type: 'withdrawal',
      currency: 'USD',
      amountUsd: gross,
      grossAmountUsd: gross,
      feeAmountUsd: fee,
      netAmountUsd: net,
      direction: 'DEBIT',
      status: w.status,
      reference: w.reference,
      source: w.method,
      deductions: fee > 0 ? `Transfer fee $${fee.toFixed(2)} (recipient)` : '—',
      isLegacy: false,
      reason: w.rejectionReason || undefined,
    });
  }

  // 7. Mukando IN (NEVER counts toward Available!)
  for (const mc of mukInRows) {
    const amt = roundMoneyUsd(Number(mc.amountUsd || 0));
    if (mc.status === 'PAID') {
      mukandoInUsd = roundMoneyUsd(mukandoInUsd + amt);
    }
    lines.push({
      id: `min-${mc.id}`,
      date: new Date(mc.paidAt || mc.createdAt).toISOString(),
      type: 'mukando_in',
      currency: 'USD',
      amountUsd: amt,
      grossAmountUsd: amt,
      feeAmountUsd: 0,
      netAmountUsd: amt,
      direction: 'INFO',
      status: mc.status,
      reference: mc.reference || `MUKIN-${mc.id}`,
      source: `Mukando group #${mc.groupId} round ${mc.cycleNumber}`,
      deductions: '$0.00 Vusani fee',
      isLegacy: false,
    });
  }

  // 8. Mukando OUT (Paid out direct — NEVER counts toward Available!)
  for (const mp of mukOutRows) {
    const gross = roundMoneyUsd(Number(mp.grossAmountUsd || mp.amountUsd || 0));
    const tFee = roundMoneyUsd(Number(mp.transferFeeUsd || 0));
    const net = roundMoneyUsd(Number(mp.netAmountUsd || mp.amountUsd || 0));
    if (mp.status === 'PAID' || mp.status === 'SENT') {
      mukandoOutUsd = roundMoneyUsd(mukandoOutUsd + net);
    }
    lines.push({
      id: `mout-${mp.id}`,
      date: new Date(mp.paidAt || mp.createdAt).toISOString(),
      type: 'mukando_out',
      currency: 'USD',
      amountUsd: net,
      grossAmountUsd: gross,
      feeAmountUsd: tFee,
      netAmountUsd: net,
      direction: 'INFO',
      status: mp.status,
      reference: mp.reference || `MUKOUT-${mp.id}`,
      source: `Mukando ${mp.payoutType} #${mp.groupId} round ${mp.cycleNumber}`,
      deductions: tFee > 0 ? `Transfer fee $${tFee.toFixed(2)} (recipient)` : '$0.00 Vusani fee',
      isLegacy: false,
    });
  }

  // 9. Purchases (informational history line for buyer receipts)
  for (const ord of buyerOrders) {
    const total = roundMoneyUsd(Number(ord.totalUsd || 0));
    if (ord.status !== 'cancelled' && ord.status !== 'expired') {
      purchasesUsd = roundMoneyUsd(purchasesUsd + total);
    }
    lines.push({
      id: `ord-${ord.id}`,
      date: new Date(ord.paidAt || ord.createdAt).toISOString(),
      type: 'purchase',
      currency: 'USD',
      amountUsd: total,
      grossAmountUsd: total,
      feeAmountUsd: 0,
      netAmountUsd: total,
      direction: 'INFO',
      status: ord.status,
      reference: ord.paymentRef || `ORD-${ord.id}`,
      source: 'marketplace_purchase',
      deductions: '—',
      isLegacy: false,
    });
  }

  const formula = computeWalletFormula({
    sellerNetSalesUsd: roundMoneyUsd(sellerNetSalesUsd + correctionsNetUsd),
    deliveryEarningsUsd,
    newVideoNetEarningsUsd,
    legacyOpeningNetUsd,
    refundsUsd,
    completedWithdrawalsUsd,
    pendingWithdrawalsUsd,
  });

  const paidOutTotalUsd = roundMoneyUsd(completedWithdrawalsUsd + mukandoOutUsd);
  const pendingTotalUsd = roundMoneyUsd(pendingEscrowUsd + pendingWithdrawalsUsd);

  const legacyBalanceUsd = roundMoneyUsd(Number(userRow?.realBalanceUsd || 0));
  const legacyVarianceUsd = roundMoneyUsd(formula.balanceUsd - legacyBalanceUsd);

  lines.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return {
    currency: 'USD' as const,
    availableUsd: formula.availableUsd,
    pendingUsd: pendingTotalUsd,
    paidOutUsd: paidOutTotalUsd,
    debtUsd: formula.debtUsd,
    balanceUsd: formula.balanceUsd,
    // Backwards compatibility for existing components reading realBalanceUsd
    realBalanceUsd: formula.availableUsd,
    breakdown: {
      sellerNetSalesUsd,
      deliveryEarningsUsd,
      newVideoNetEarningsUsd,
      legacyOpeningNetUsd,
      correctionsNetUsd,
      refundsUsd,
      completedWithdrawalsUsd,
      pendingWithdrawalsUsd,
      pendingEscrowUsd,
      mukandoInUsd,
      mukandoOutUsd,
      purchasesUsd,
      employerJobFeesUsd,
      fivePctFeesUsd,
      legacyBalanceUsd,
      legacyVarianceUsd,
    },
    payoutAccount: payoutAccount
      ? {
          id: payoutAccount.id,
          method: payoutAccount.method,
          phoneMasked: payoutAccount.phoneMasked,
          status: payoutAccount.status,
          pendingMethod: payoutAccount.pendingMethod,
          pendingPhoneMasked: payoutAccount.pendingPhoneMasked,
          reviewNote: payoutAccount.reviewNote,
        }
      : null,
    pendingLateMukandoBatches: mukLateRows.map((b) => ({
      id: b.id,
      groupId: b.groupId,
      originalCycleNumber: b.originalCycleNumber,
      grossAmountUsd: roundMoneyUsd(Number(b.grossAmountUsd || 0)),
      feeUsd: roundMoneyUsd(Number(b.feeUsd || 0)),
      netAmountUsd: roundMoneyUsd(Number(b.netAmountUsd || 0)),
      dueWindowAt: b.dueWindowAt,
      status: b.status,
    })),
    withdrawals: userWithdrawals,
    history: lines.slice(0, 200),
  };
}

/**
 * One-time idempotent legacy opening entries importer (Admin only).
 * Re-running NEVER duplicates entries (unique `(reference, entry_type)`).
 * Flags every record `isLegacy: true`, keeps source, marks already net (NO second 5% cut!),
 * and reconciles legacy total against `users.real_balance_usd`.
 */
export async function importLegacyOpeningEntries(adminUserId: number) {
  return db.transaction(async (tx) => {
    const [allUsers, paidVids, paidTuts] = await Promise.all([
      tx.select({ id: users.id, realBalanceUsd: users.realBalanceUsd }).from(users),
      tx.select().from(videoSales).where(eq(videoSales.status, 'paid')),
      tx.select().from(tutorialSales).where(eq(tutorialSales.status, 'paid')),
    ]);

    let importedVideo = 0;
    let importedTutorial = 0;
    let importedAdjustments = 0;
    const flaggedUsers: Array<{ userId: number; oldBalanceUsd: number; legacyTotalUsd: number; varianceUsd: number }> = [];

    for (const v of paidVids) {
      const net = roundMoneyUsd(Number(v.sellerEarningsUsd || 0));
      const gross = roundMoneyUsd(Number(v.amountUsd || 0));
      const fee = roundMoneyUsd(Math.max(0, gross - net));
      const [ins] = await tx
        .insert(walletTransactions)
        .values({
          userId: v.sellerUserId,
          currency: 'USD',
          entryType: 'legacy_video_sale',
          direction: 'CREDIT',
          amountUsd: net,
          grossAmountUsd: gross,
          feeAmountUsd: fee,
          netAmountUsd: net,
          status: 'available',
          source: 'legacy_video_sale',
          reference: v.reference,
          reason: 'Legacy video sale preserved once (already net, no second 5%).',
          actorUserId: adminUserId,
          isLegacy: true,
          metadataJson: { videoId: v.videoId, alreadyNet: true },
        })
        .onConflictDoNothing()
        .returning({ id: walletTransactions.id });
      if (ins) importedVideo += 1;
    }

    for (const t of paidTuts) {
      const net = roundMoneyUsd(Number(t.sellerEarningsUsd || 0));
      const gross = roundMoneyUsd(Number(t.amountUsd || 0));
      const fee = roundMoneyUsd(Math.max(0, gross - net));
      const [ins] = await tx
        .insert(walletTransactions)
        .values({
          userId: t.sellerUserId,
          currency: 'USD',
          entryType: 'legacy_tutorial_sale',
          direction: 'CREDIT',
          amountUsd: net,
          grossAmountUsd: gross,
          feeAmountUsd: fee,
          netAmountUsd: net,
          status: 'available',
          source: 'legacy_tutorial_sale',
          reference: t.reference,
          reason: 'Legacy tutorial sale preserved once (already net, no second 5%).',
          actorUserId: adminUserId,
          isLegacy: true,
          metadataJson: { tutorialId: t.tutorialId, alreadyNet: true },
        })
        .onConflictDoNothing()
        .returning({ id: walletTransactions.id });
      if (ins) importedTutorial += 1;
    }

    // Reconcile per user: flag any difference between old balance and imported legacy entries
    for (const u of allUsers) {
      const oldBal = roundMoneyUsd(Number(u.realBalanceUsd || 0));
      const userLegacyRows = await tx
        .select({ amountUsd: walletTransactions.amountUsd })
        .from(walletTransactions)
        .where(
          and(
            eq(walletTransactions.userId, u.id),
            eq(walletTransactions.isLegacy, true),
            inArray(walletTransactions.entryType, ['legacy_video_sale', 'legacy_tutorial_sale'])
          )
        );
      const userWithdrawals = await tx
        .select({ amountUsd: withdrawals.amountUsd, status: withdrawals.status })
        .from(withdrawals)
        .where(eq(withdrawals.userId, u.id));
      const withdrawn = roundMoneyUsd(
        userWithdrawals
          .filter((w) => ['pending', 'approved', 'sent', 'paid'].includes(w.status))
          .reduce((s, w) => s + Number(w.amountUsd || 0), 0)
      );
      const legacySalesTotal = roundMoneyUsd(
        userLegacyRows.reduce((s, r) => s + Number(r.amountUsd || 0), 0)
      );
      const expectedOldBal = roundMoneyUsd(legacySalesTotal - withdrawn);
      const variance = roundMoneyUsd(oldBal - expectedOldBal);

      if (Math.abs(variance) >= 0.01) {
        flaggedUsers.push({
          userId: u.id,
          oldBalanceUsd: oldBal,
          legacyTotalUsd: expectedOldBal,
          varianceUsd: variance,
        });
      }
      if (oldBal > 0 && userLegacyRows.length === 0) {
        const [ins] = await tx
          .insert(walletTransactions)
          .values({
            userId: u.id,
            currency: 'USD',
            entryType: 'legacy_opening_balance',
            direction: 'CREDIT',
            amountUsd: oldBal,
            grossAmountUsd: oldBal,
            feeAmountUsd: 0,
            netAmountUsd: oldBal,
            status: 'available',
            source: 'legacy_opening_balance',
            reference: `LEGACY-OPEN-${u.id}`,
            reason: 'Preserved opening balance (already net; flagged for variance review).',
            actorUserId: adminUserId,
            isLegacy: true,
            metadataJson: { oldBalanceUsd: oldBal, varianceUsd: variance, alreadyNet: true },
          })
          .onConflictDoNothing()
          .returning({ id: walletTransactions.id });
        if (ins) importedAdjustments += 1;
      }
    }

    await recordAuditEvent(tx, {
      actorUserId: adminUserId,
      actorRole: 'admin',
      action: 'wallet.legacy_import_executed',
      entityType: 'wallet_transactions',
      entityId: 'legacy_import',
      reference: `LEGIMP-${Date.now()}`,
      currency: 'USD',
      details: {
        importedVideo,
        importedTutorial,
        importedAdjustments,
        flaggedCount: flaggedUsers.length,
      },
    });

    return {
      ok: true as const,
      importedVideo,
      importedTutorial,
      importedAdjustments,
      flaggedUsers,
    };
  });
}

/**
 * Append-only offsetting wallet correction (Admin only).
 * Never edits or deletes an existing entry; requires originalEntryId + reason.
 */
export async function appendWalletCorrection(input: {
  userId: number;
  originalEntryId: number;
  direction: 'CREDIT' | 'DEBIT';
  amountUsd: number;
  reason: string;
  adminUserId: number;
}) {
  const cleanReason = String(input.reason || '').trim().slice(0, 300);
  const amt = roundMoneyUsd(Number(input.amountUsd || 0));
  if (cleanReason.length < 6) {
    return { ok: false as const, status: 400, error: 'Correction reason is required (min 6 characters).' };
  }
  if (!Number.isFinite(amt) || amt <= 0) {
    return { ok: false as const, status: 400, error: 'Correction amount must be > $0.00 USD.' };
  }

  return db.transaction(async (tx) => {
    const [orig] = await tx
      .select()
      .from(walletTransactions)
      .where(and(eq(walletTransactions.id, input.originalEntryId), eq(walletTransactions.userId, input.userId)))
      .limit(1);
    if (!orig) {
      return { ok: false as const, status: 404, error: 'Original wallet entry not found for this user.' };
    }

    const reference = `CORR-${orig.id}-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const [created] = await tx
      .insert(walletTransactions)
      .values({
        userId: input.userId,
        currency: 'USD',
        entryType: 'correction_offset',
        direction: input.direction,
        amountUsd: amt,
        grossAmountUsd: amt,
        feeAmountUsd: 0,
        netAmountUsd: amt,
        status: 'available',
        source: 'staff_correction',
        reference,
        originalEntryId: orig.id,
        reason: cleanReason,
        actorUserId: input.adminUserId,
        isLegacy: false,
        metadataJson: { originalReference: orig.reference },
      })
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: input.adminUserId,
      actorRole: 'admin',
      action: 'wallet.correction_offset',
      entityType: 'wallet_transaction',
      entityId: created.id,
      reference,
      currency: 'USD',
      details: { userId: input.userId, originalEntryId: orig.id, direction: input.direction, amountUsd: amt, reason: cleanReason },
    });

    return { ok: true as const, entry: created };
  });
}

// --- Maker-Checker Withdrawals (Recipient bears transfer fee; no self-approval) ---

export async function prepareWithdrawalByStaff(input: {
  withdrawalId: number;
  preparerUserId: number;
  transferFeeUsd: number;
  note?: string;
}) {
  const fee = roundMoneyUsd(Math.max(0, Number(input.transferFeeUsd || 0)));
  return db.transaction(async (tx) => {
    const [w] = await tx.select().from(withdrawals).where(eq(withdrawals.id, input.withdrawalId)).for('update').limit(1);
    if (!w) return { ok: false as const, status: 404, error: 'Withdrawal not found.' };
    if (w.status !== 'pending') return { ok: false as const, status: 409, error: `Withdrawal is already ${w.status}.` };
    if (w.userId === input.preparerUserId) {
      return { ok: false as const, status: 403, error: 'Cannot prepare your own withdrawal.' };
    }
    const gross = roundMoneyUsd(Number(w.grossAmountUsd || w.amountUsd));
    if (fee >= gross) {
      return { ok: false as const, status: 400, error: 'Transfer fee must be less than gross withdrawal amount.' };
    }
    const net = roundMoneyUsd(gross - fee);
    const [updated] = await tx
      .update(withdrawals)
      .set({
        grossAmountUsd: gross,
        feeUsd: fee,
        netAmountUsd: net,
        currency: 'USD',
        preparedByUserId: input.preparerUserId,
        preparedAt: new Date(),
        evidenceNote: String(input.note || '').trim().slice(0, 240),
        updatedAt: new Date(),
      })
      .where(eq(withdrawals.id, w.id))
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: input.preparerUserId,
      actorRole: 'admin',
      action: 'withdrawal.prepared',
      entityType: 'withdrawal',
      entityId: w.id,
      reference: w.reference,
      currency: 'USD',
      details: { grossAmountUsd: gross, feeUsd: fee, netAmountUsd: net, feeBearer: 'recipient' },
    });
    return { ok: true as const, withdrawal: updated };
  });
}

export async function approveWithdrawalByStaff(input: {
  withdrawalId: number;
  approverUserId: number;
  decision: 'approve' | 'reject';
  reason?: string;
}) {
  return db.transaction(async (tx) => {
    const [w] = await tx.select().from(withdrawals).where(eq(withdrawals.id, input.withdrawalId)).for('update').limit(1);
    if (!w) return { ok: false as const, status: 404, error: 'Withdrawal not found.' };
    if (w.status !== 'pending') return { ok: false as const, status: 409, error: `Withdrawal is already ${w.status}.` };
    if (!w.preparedByUserId && input.decision === 'approve') {
      return { ok: false as const, status: 409, error: 'A different staff member must prepare this withdrawal before approval.' };
    }
    if (w.preparedByUserId === input.approverUserId) {
      return { ok: false as const, status: 403, error: 'Self-approval is forbidden. A different staff member must approve.' };
    }
    if (w.userId === input.approverUserId) {
      return { ok: false as const, status: 403, error: 'Cannot approve your own withdrawal.' };
    }

    const now = new Date();
    const nextStatus = input.decision === 'approve' ? 'approved' : 'rejected';
    const rejectionReason = input.decision === 'reject'
      ? String(input.reason || 'Rejected by staff review').trim().slice(0, 240)
      : '';

    const [updated] = await tx
      .update(withdrawals)
      .set({
        status: nextStatus,
        approvedByUserId: input.approverUserId,
        approvedAt: now,
        rejectionReason,
        updatedAt: now,
      })
      .where(eq(withdrawals.id, w.id))
      .returning();

    if (input.decision === 'reject') {
      await tx
        .update(users)
        .set({ realBalanceUsd: sql`ROUND((${users.realBalanceUsd} + ${w.amountUsd})::numeric, 2)::real` })
        .where(eq(users.id, w.userId));
    }

    await recordAuditEvent(tx, {
      actorUserId: input.approverUserId,
      actorRole: 'admin',
      action: input.decision === 'approve' ? 'withdrawal.approved' : 'withdrawal.rejected',
      entityType: 'withdrawal',
      entityId: w.id,
      reference: w.reference,
      currency: 'USD',
      details: { preparedByUserId: w.preparedByUserId, grossAmountUsd: w.grossAmountUsd || w.amountUsd, feeUsd: w.feeUsd, netAmountUsd: w.netAmountUsd, reason: rejectionReason },
    });

    return { ok: true as const, withdrawal: updated };
  });
}

export async function confirmWithdrawalPaidByStaff(input: {
  withdrawalId: number;
  confirmerUserId: number;
  providerReference: string;
  evidenceNote: string;
}) {
  const providerRef = String(input.providerReference || '').trim().slice(0, 120);
  const evidenceNote = String(input.evidenceNote || '').trim().slice(0, 300);
  if (providerRef.length < 3 || evidenceNote.length < 4) {
    return { ok: false as const, status: 400, error: 'External transfer reference and evidence note are required.' };
  }
  return db.transaction(async (tx) => {
    const [w] = await tx.select().from(withdrawals).where(eq(withdrawals.id, input.withdrawalId)).for('update').limit(1);
    if (!w) return { ok: false as const, status: 404, error: 'Withdrawal not found.' };
    if (w.status !== 'approved') return { ok: false as const, status: 409, error: `Withdrawal must be approved before confirming paid (current: ${w.status}).` };
    if (w.userId === input.confirmerUserId) {
      return { ok: false as const, status: 403, error: 'Cannot confirm your own withdrawal.' };
    }

    const now = new Date();
    const [updated] = await tx
      .update(withdrawals)
      .set({
        status: 'paid',
        providerReference: providerRef,
        evidenceNote,
        confirmedByUserId: input.confirmerUserId,
        paidAt: now,
        updatedAt: now,
      })
      .where(and(eq(withdrawals.id, w.id), eq(withdrawals.status, 'approved')))
      .returning();

    const netUsd = roundMoneyUsd(Number(w.netAmountUsd || w.amountUsd));
    await recordDoubleEntry(tx, {
      userId: w.userId,
      reference: `${w.reference}-PAID`,
      creditEntryType: 'withdrawal_payout_clearing',
      debitEntryType: 'withdrawal_payout_debit',
      amountUsd: netUsd,
      description: `Manual withdrawal paid ref ${providerRef}`,
      metadata: {
        providerReference: providerRef,
        grossAmountUsd: roundMoneyUsd(Number(w.grossAmountUsd || w.amountUsd)),
        feeUsd: roundMoneyUsd(Number(w.feeUsd || 0)),
        netAmountUsd: netUsd,
        feeBearer: 'recipient',
        preparedByUserId: w.preparedByUserId,
        approvedByUserId: w.approvedByUserId,
        confirmedByUserId: input.confirmerUserId,
      },
    });

    await tx.insert(adminAuditLogs).values({
      adminUserId: input.confirmerUserId,
      action: 'withdrawal_confirmed_paid',
      targetType: 'withdrawal',
      targetId: String(w.id),
      detailsJson: { providerRef, grossUsd: w.grossAmountUsd || w.amountUsd, feeUsd: w.feeUsd, netUsd },
    });
    await recordAuditEvent(tx, {
      actorUserId: input.confirmerUserId,
      actorRole: 'admin',
      action: 'withdrawal.confirmed_paid',
      entityType: 'withdrawal',
      entityId: w.id,
      reference: w.reference,
      currency: 'USD',
      details: { providerRef, grossUsd: w.grossAmountUsd || w.amountUsd, feeUsd: w.feeUsd, netUsd, feeBearer: 'recipient' },
    });

    return { ok: true as const, withdrawal: updated };
  });
}

/**
 * Daily reconciliation sign-off (Admin only).
 */
export async function signOffDailyReconciliation(input: {
  adminUserId: number;
  date?: string;
  note?: string;
}) {
  const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date || ''))
    ? String(input.date)
    : new Date().toISOString().slice(0, 10);

  const allUsers = await db.select({ id: users.id }).from(users);
  let totalAvailableUsd = 0;
  let totalPendingUsd = 0;
  let totalPaidOutUsd = 0;
  let totalDebtUsd = 0;
  let legacyVarianceUsd = 0;

  for (const u of allUsers) {
    const snap = await getUserWalletSnapshot(u.id);
    totalAvailableUsd = roundMoneyUsd(totalAvailableUsd + snap.availableUsd);
    totalPendingUsd = roundMoneyUsd(totalPendingUsd + snap.pendingUsd);
    totalPaidOutUsd = roundMoneyUsd(totalPaidOutUsd + snap.paidOutUsd);
    totalDebtUsd = roundMoneyUsd(totalDebtUsd + snap.debtUsd);
    legacyVarianceUsd = roundMoneyUsd(legacyVarianceUsd + Math.abs(snap.breakdown.legacyVarianceUsd));
  }

  const status = legacyVarianceUsd < 0.01 ? 'signed_off' : 'flagged';
  const [saved] = await db
    .insert(dailyReconciliationSignoffs)
    .values({
      reconciliationDate: dateStr,
      currency: 'USD',
      totalAvailableUsd,
      totalPendingUsd,
      totalPaidOutUsd,
      totalDebtUsd,
      legacyVarianceUsd,
      status,
      note: String(input.note || '').trim().slice(0, 300),
      signedOffByUserId: input.adminUserId,
      signedOffAt: new Date(),
    })
    .onConflictDoUpdate({
      target: dailyReconciliationSignoffs.reconciliationDate,
      set: {
        totalAvailableUsd,
        totalPendingUsd,
        totalPaidOutUsd,
        totalDebtUsd,
        legacyVarianceUsd,
        status,
        note: String(input.note || '').trim().slice(0, 300),
        signedOffByUserId: input.adminUserId,
        signedOffAt: new Date(),
      },
    })
    .returning();

  await recordAuditEvent(db, {
    actorUserId: input.adminUserId,
    actorRole: 'admin',
    action: 'wallet.daily_reconciliation_signoff',
    entityType: 'daily_reconciliation_signoff',
    entityId: saved.id,
    reference: `RECSIGN-${dateStr}`,
    currency: 'USD',
    details: { dateStr, totalAvailableUsd, totalPendingUsd, totalPaidOutUsd, totalDebtUsd, legacyVarianceUsd, status },
  });

  return { ok: true as const, signoff: saved };
}

export async function listRecentSignoffs() {
  return db
    .select()
    .from(dailyReconciliationSignoffs)
    .orderBy(desc(dailyReconciliationSignoffs.reconciliationDate))
    .limit(30);
}

/**
 * Helper to sanitize payout account numbers for API responses.
 */
export function normalizeAndValidateWithdrawalInput(body: Record<string, any>) {
  const currCheck = validateMukandoCurrency(body?.currency);
  if (!currCheck.ok) return { ok: false as const, error: currCheck.error };
  const amount = roundMoneyUsd(Number(body?.amount || 0));
  if (!Number.isFinite(amount) || amount < 1) {
    return { ok: false as const, error: 'Minimum withdrawal is $1.00 USD.' };
  }
  const phone = normalizeZimPhone(body?.phone);
  return {
    ok: true as const,
    currency: 'USD' as const,
    amountUsd: amount,
    phone,
    phoneMasked: maskPhoneNumber(phone),
  };
}
