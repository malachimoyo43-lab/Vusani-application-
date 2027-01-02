import crypto from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adminAuditLogs,
  mukandoContributions,
  mukandoLateBatches,
  mukandoPayouts,
  mukandoRounds,
  payoutAccounts,
  walletLedger,
} from '../db/schema.ts';
import { recordAuditEvent } from './auditLogService.ts';
import { recordDoubleEntry } from './ledger.ts';
import {
  MUKANDO_CURRENCY,
  MUKANDO_VUSANI_FEE_USD,
  computeNextPayoutWindow,
  validateMukandoCurrency,
} from './mukandoPaymentService.ts';
import { maskPhoneNumber } from './paymentService.ts';
import { normalizeZimPhone, roundMoneyUsd } from './paynow.ts';

const ALLOWED_PAYOUT_METHODS = new Set(['ecocash', 'onemoney', 'innbucks']);

export function normalizePayoutMethod(raw: unknown): 'ecocash' | 'onemoney' | 'innbucks' | null {
  const clean = String(raw || '').trim().toLowerCase();
  if (ALLOWED_PAYOUT_METHODS.has(clean)) {
    return clean as 'ecocash' | 'onemoney' | 'innbucks';
  }
  return null;
}

export function computeRecipientPayoutBreakdown(grossUsd: number, transferFeeUsd: number) {
  const gross = roundMoneyUsd(Math.max(0, Number(grossUsd || 0)));
  const transferFee = roundMoneyUsd(Math.max(0, Number(transferFeeUsd || 0)));
  if (!Number.isFinite(gross) || gross <= 0) {
    return { ok: false as const, error: 'Gross payout amount must be greater than $0.00 USD.' };
  }
  if (!Number.isFinite(transferFee) || transferFee < 0 || transferFee >= gross) {
    return { ok: false as const, error: 'Transfer/IMT fee must be >= $0.00 and less than gross payout.' };
  }
  const net = roundMoneyUsd(gross - transferFee);
  return {
    ok: true as const,
    currency: MUKANDO_CURRENCY,
    grossAmountUsd: gross,
    vusaniFeeUsd: MUKANDO_VUSANI_FEE_USD, // Always $0.00 on Mukando
    transferFeeUsd: transferFee, // Borne by recipient
    netAmountUsd: net,
    feeBearer: 'recipient' as const,
  };
}

/**
 * User sets up initial payout number or requests a change to a verified payout number.
 * Existing verified numbers stay active until staff approves the change.
 */
export async function submitPayoutAccountRequest(input: {
  userId: number;
  method: unknown;
  phone: unknown;
  currency?: unknown;
  note?: unknown;
}) {
  const currCheck = validateMukandoCurrency(input.currency);
  if (!currCheck.ok) return { ok: false as const, status: 400, error: currCheck.error };

  const method = normalizePayoutMethod(input.method);
  if (!method) {
    return { ok: false as const, status: 400, error: 'Method must be ecocash, onemoney, or innbucks.' };
  }
  const cleanPhone = normalizeZimPhone(input.phone);
  if (cleanPhone.length < 9) {
    return { ok: false as const, status: 400, error: 'Enter a valid Zimbabwe mobile number (e.g. 0771234567).' };
  }
  const masked = maskPhoneNumber(cleanPhone);
  const note = String(input.note || '').trim().slice(0, 240);

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(payoutAccounts)
      .where(eq(payoutAccounts.userId, input.userId))
      .for('update')
      .limit(1);

    if (!existing) {
      const [created] = await tx
        .insert(payoutAccounts)
        .values({
          userId: input.userId,
          currency: 'USD',
          method,
          phone: cleanPhone,
          phoneMasked: masked,
          status: 'pending_verification',
          pendingNote: note,
          requestedAt: new Date(),
        })
        .returning();

      await recordAuditEvent(tx, {
        actorUserId: input.userId,
        actorRole: 'user',
        action: 'payout_account.submitted',
        entityType: 'payout_account',
        entityId: created.id,
        reference: `PAYACC-${created.id}`,
        currency: 'USD',
        details: { method, phoneMasked: masked, status: created.status },
      });
      return { ok: true as const, account: created, isChangeRequest: false };
    }

    // Verified account: changes MUST wait for staff approval; keep active verified number intact.
    if (existing.status === 'verified' || existing.status === 'pending_change') {
      const [updated] = await tx
        .update(payoutAccounts)
        .set({
          status: 'pending_change',
          pendingMethod: method,
          pendingPhone: cleanPhone,
          pendingPhoneMasked: masked,
          pendingNote: note,
          requestedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(payoutAccounts.id, existing.id))
        .returning();

      await recordAuditEvent(tx, {
        actorUserId: input.userId,
        actorRole: 'user',
        action: 'payout_account.change_requested',
        entityType: 'payout_account',
        entityId: updated.id,
        reference: `PAYACC-${updated.id}`,
        currency: 'USD',
        details: { method, phoneMasked: masked, previousMasked: existing.phoneMasked },
      });
      return { ok: true as const, account: updated, isChangeRequest: true };
    }

    // Rejected or never-verified initial setup can update in place before verification
    const [updated] = await tx
      .update(payoutAccounts)
      .set({
        method,
        phone: cleanPhone,
        phoneMasked: masked,
        status: 'pending_verification',
        pendingNote: note,
        requestedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(payoutAccounts.id, existing.id))
      .returning();

    return { ok: true as const, account: updated, isChangeRequest: false };
  });
}

/**
 * Staff reviews initial payout number setup or a change request.
 * Self-approval is strictly forbidden.
 */
export async function reviewPayoutAccount(input: {
  accountId: number;
  adminUserId: number;
  decision: 'approve' | 'reject';
  note?: string;
}) {
  const cleanNote = String(input.note || '').trim().slice(0, 240);
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(payoutAccounts)
      .where(eq(payoutAccounts.id, input.accountId))
      .for('update')
      .limit(1);

    if (!existing) {
      return { ok: false as const, status: 404, error: 'Payout account not found.' };
    }
    if (existing.userId === input.adminUserId) {
      return {
        ok: false as const,
        status: 403,
        error: 'Self-approval is forbidden. A different staff member must verify your payout number.',
      };
    }
    if (existing.status !== 'pending_verification' && existing.status !== 'pending_change') {
      return { ok: false as const, status: 409, error: `Payout account is already ${existing.status}.` };
    }

    const now = new Date();
    let updated: typeof payoutAccounts.$inferSelect;
    if (input.decision === 'approve') {
      const nextMethod = existing.status === 'pending_change' && existing.pendingMethod
        ? existing.pendingMethod
        : existing.method;
      const nextPhone = existing.status === 'pending_change' && existing.pendingPhone
        ? existing.pendingPhone
        : existing.phone;
      const nextMasked = existing.status === 'pending_change' && existing.pendingPhoneMasked
        ? existing.pendingPhoneMasked
        : existing.phoneMasked;

      const [row] = await tx
        .update(payoutAccounts)
        .set({
          method: nextMethod,
          phone: nextPhone,
          phoneMasked: nextMasked,
          status: 'verified',
          pendingMethod: null,
          pendingPhone: null,
          pendingPhoneMasked: null,
          pendingNote: '',
          reviewedByUserId: input.adminUserId,
          reviewedAt: now,
          reviewNote: cleanNote,
          updatedAt: now,
        })
        .where(eq(payoutAccounts.id, existing.id))
        .returning();
      updated = row;
    } else {
      const nextStatus = existing.status === 'pending_change' ? 'verified' : 'rejected';
      const [row] = await tx
        .update(payoutAccounts)
        .set({
          status: nextStatus,
          pendingMethod: null,
          pendingPhone: null,
          pendingPhoneMasked: null,
          pendingNote: '',
          reviewedByUserId: input.adminUserId,
          reviewedAt: now,
          reviewNote: cleanNote || 'Rejected by staff review.',
          updatedAt: now,
        })
        .where(eq(payoutAccounts.id, existing.id))
        .returning();
      updated = row;
    }

    await tx.insert(adminAuditLogs).values({
      adminUserId: input.adminUserId,
      action: input.decision === 'approve' ? 'payout_account_approved' : 'payout_account_rejected',
      targetType: 'payout_account',
      targetId: String(existing.id),
      detailsJson: { userId: existing.userId, decision: input.decision, note: cleanNote },
    });
    await recordAuditEvent(tx, {
      actorUserId: input.adminUserId,
      actorRole: 'admin',
      action: input.decision === 'approve' ? 'payout_account.approved' : 'payout_account.rejected',
      entityType: 'payout_account',
      entityId: existing.id,
      reference: `PAYACC-${existing.id}`,
      currency: 'USD',
      details: { userId: existing.userId, phoneMasked: updated.phoneMasked, note: cleanNote },
    });

    return { ok: true as const, account: updated };
  });
}

/**
 * Step 2 Maker: Prepare a manual Mukando round payout (NO auto-payout).
 * Requires verified payout number, non-frozen round, complete or closed shortfall, and no payout to self.
 */
export async function prepareMukandoRoundPayout(input: {
  groupId: string;
  cycleNumber: number;
  preparerUserId: number;
  transferFeeUsd?: number;
  note?: string;
}) {
  const groupIdStr = String(input.groupId || '').trim();
  const cycleNumber = Math.floor(Number(input.cycleNumber || 0));
  if (!groupIdStr || !Number.isInteger(cycleNumber) || cycleNumber <= 0) {
    return { ok: false as const, status: 400, error: 'Valid groupId and cycleNumber are required.' };
  }

  return db.transaction(async (tx) => {
    const [round] = await tx
      .select()
      .from(mukandoRounds)
      .where(and(eq(mukandoRounds.groupId, groupIdStr), eq(mukandoRounds.cycleNumber, cycleNumber)))
      .for('update')
      .limit(1);

    if (!round) {
      return { ok: false as const, status: 404, error: 'Mukando round snapshot not found.' };
    }
    if (round.isFrozen || round.status === 'frozen') {
      return { ok: false as const, status: 409, error: 'Round is frozen due to reversal/review. Cannot prepare payout.' };
    }
    if (!round.recipientUserId) {
      return { ok: false as const, status: 409, error: 'Round recipient is not linked to an account yet.' };
    }
    if (round.recipientUserId === input.preparerUserId) {
      return { ok: false as const, status: 403, error: 'No payout to self. Another staff member must prepare your payout.' };
    }

    const paidContribs = await tx
      .select({ amountUsd: mukandoContributions.amountUsd })
      .from(mukandoContributions)
      .where(
        and(
          eq(mukandoContributions.groupId, groupIdStr),
          eq(mukandoContributions.cycleNumber, cycleNumber),
          eq(mukandoContributions.status, 'PAID')
        )
      );
    const collectedUsd = roundMoneyUsd(
      paidContribs.reduce((s, r) => s + Number(r.amountUsd || 0), 0)
    );
    const isComplete = round.status === 'complete' || paidContribs.length >= round.expectedCount;
    const isClosedShortfall = ['shortfall', 'closed'].includes(round.status) && collectedUsd > 0;

    if (!isComplete && !isClosedShortfall) {
      return {
        ok: false as const,
        status: 409,
        error: `Round is still open (${paidContribs.length}/${round.expectedCount} paid). Close the round first to pay collected amount only.`,
      };
    }

    // Require verified payout account for the recipient
    const [dest] = await tx
      .select()
      .from(payoutAccounts)
      .where(eq(payoutAccounts.userId, round.recipientUserId))
      .limit(1);
    if (!dest || !['verified', 'pending_change'].includes(dest.status)) {
      return {
        ok: false as const,
        status: 409,
        error: 'Recipient does not have a staff-verified payout number yet.',
      };
    }

    const breakdown = computeRecipientPayoutBreakdown(collectedUsd, Number(input.transferFeeUsd || 0));
    if (!breakdown.ok) {
      return { ok: false as const, status: 400, error: breakdown.error };
    }

    const now = new Date();
    const dueWindowAt = computeNextPayoutWindow(now);
    const reference = `VUSMP-${groupIdStr}-${cycleNumber}-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const [created] = await tx
      .insert(mukandoPayouts)
      .values({
        groupId: groupIdStr,
        cycleNumber,
        recipientUserId: round.recipientUserId,
        amountUsd: breakdown.netAmountUsd,
        grossAmountUsd: breakdown.grossAmountUsd,
        feeUsd: 0, // Vusani cut = $0.00
        transferFeeUsd: breakdown.transferFeeUsd, // IMT/network fee borne by recipient
        netAmountUsd: breakdown.netAmountUsd,
        currency: 'USD',
        payoutType: 'round',
        shortfallApplied: isClosedShortfall && !isComplete,
        destinationMethod: dest.method,
        destinationPhoneMasked: dest.phoneMasked,
        receiverPhone: dest.phone,
        evidenceNote: String(input.note || '').trim().slice(0, 300),
        preparedByUserId: input.preparerUserId,
        preparedAt: now,
        dueWindowAt,
        reference,
        status: 'PENDING_APPROVAL',
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning();

    if (!created) {
      return { ok: false as const, status: 409, error: 'A round payout already exists for this group and cycle.' };
    }

    await tx.insert(adminAuditLogs).values({
      adminUserId: input.preparerUserId,
      action: 'mukando_payout_prepared',
      targetType: 'mukando_payout',
      targetId: String(created.id),
      detailsJson: {
        groupId: groupIdStr,
        cycleNumber,
        recipientUserId: round.recipientUserId,
        grossAmountUsd: breakdown.grossAmountUsd,
        transferFeeUsd: breakdown.transferFeeUsd,
        netAmountUsd: breakdown.netAmountUsd,
        dueWindowAt: dueWindowAt.toISOString(),
      },
    });
    await recordAuditEvent(tx, {
      actorUserId: input.preparerUserId,
      actorRole: 'admin',
      action: 'mukando.payout_prepared',
      entityType: 'mukando_payout',
      entityId: created.id,
      reference,
      currency: 'USD',
      details: {
        groupId: groupIdStr,
        cycleNumber,
        grossAmountUsd: breakdown.grossAmountUsd,
        transferFeeUsd: breakdown.transferFeeUsd,
        netAmountUsd: breakdown.netAmountUsd,
        feeBearer: 'recipient',
        shortfallApplied: created.shortfallApplied,
      },
    });

    return { ok: true as const, payout: created, breakdown };
  });
}

/**
 * Step 2 Maker: Prepare a manual payout for a late Mukando batch (routed to ORIGINAL snapshot recipient).
 */
export async function prepareMukandoLateBatchPayout(input: {
  batchId: number;
  preparerUserId: number;
  transferFeeUsd?: number;
  note?: string;
}) {
  return db.transaction(async (tx) => {
    const [batch] = await tx
      .select()
      .from(mukandoLateBatches)
      .where(eq(mukandoLateBatches.id, input.batchId))
      .for('update')
      .limit(1);

    if (!batch) return { ok: false as const, status: 404, error: 'Late Mukando batch not found.' };
    if (batch.status === 'FROZEN') {
      return { ok: false as const, status: 409, error: 'Late batch is frozen due to reversal/review.' };
    }
    if (batch.status !== 'READY_NEXT_WINDOW') {
      return {
        ok: false as const,
        status: 409,
        error: `Late batch status is ${batch.status}. Batches release at >= $10 USD or >= 7 days old.`,
      };
    }
    if (batch.recipientUserId === input.preparerUserId) {
      return { ok: false as const, status: 403, error: 'No payout to self.' };
    }

    const [dest] = await tx
      .select()
      .from(payoutAccounts)
      .where(eq(payoutAccounts.userId, batch.recipientUserId))
      .limit(1);
    if (!dest || !['verified', 'pending_change'].includes(dest.status)) {
      return { ok: false as const, status: 409, error: 'Original recipient needs a staff-verified payout number first.' };
    }

    const breakdown = computeRecipientPayoutBreakdown(Number(batch.grossAmountUsd), Number(input.transferFeeUsd || 0));
    if (!breakdown.ok) {
      return { ok: false as const, status: 400, error: breakdown.error };
    }

    const now = new Date();
    const dueWindowAt = computeNextPayoutWindow(now);
    const reference = `VUSLBP-${batch.groupId}-${batch.originalCycleNumber}-${batch.id}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const [created] = await tx
      .insert(mukandoPayouts)
      .values({
        groupId: batch.groupId,
        cycleNumber: batch.originalCycleNumber,
        recipientUserId: batch.recipientUserId,
        amountUsd: breakdown.netAmountUsd,
        grossAmountUsd: breakdown.grossAmountUsd,
        feeUsd: 0,
        transferFeeUsd: breakdown.transferFeeUsd,
        netAmountUsd: breakdown.netAmountUsd,
        currency: 'USD',
        payoutType: 'late_batch',
        lateBatchId: batch.id,
        destinationMethod: dest.method,
        destinationPhoneMasked: dest.phoneMasked,
        receiverPhone: dest.phone,
        evidenceNote: String(input.note || '').trim().slice(0, 300),
        preparedByUserId: input.preparerUserId,
        preparedAt: now,
        dueWindowAt,
        reference,
        status: 'PENDING_APPROVAL',
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning();

    if (!created) {
      return { ok: false as const, status: 409, error: 'A payout is already prepared for this late batch.' };
    }

    await tx
      .update(mukandoLateBatches)
      .set({
        feeUsd: breakdown.transferFeeUsd,
        netAmountUsd: breakdown.netAmountUsd,
        linkedPayoutId: created.id,
        dueWindowAt,
        status: 'QUEUED_PAYOUT',
        updatedAt: now,
      })
      .where(eq(mukandoLateBatches.id, batch.id));

    await recordAuditEvent(tx, {
      actorUserId: input.preparerUserId,
      actorRole: 'admin',
      action: 'mukando.late_batch_payout_prepared',
      entityType: 'mukando_payout',
      entityId: created.id,
      reference,
      currency: 'USD',
      details: {
        lateBatchId: batch.id,
        recipientUserId: batch.recipientUserId,
        grossAmountUsd: breakdown.grossAmountUsd,
        transferFeeUsd: breakdown.transferFeeUsd,
        netAmountUsd: breakdown.netAmountUsd,
        feeBearer: 'recipient',
      },
    });

    return { ok: true as const, payout: created, breakdown };
  });
}

/**
 * Step 2 Checker: Different staff approves or rejects a prepared Mukando payout.
 * Strictly blocks self-approval and payout to self.
 */
export async function approveMukandoPayout(input: {
  payoutId: number;
  approverUserId: number;
  decision: 'approve' | 'reject';
  reason?: string;
}) {
  return db.transaction(async (tx) => {
    const [payout] = await tx
      .select()
      .from(mukandoPayouts)
      .where(eq(mukandoPayouts.id, input.payoutId))
      .for('update')
      .limit(1);

    if (!payout) return { ok: false as const, status: 404, error: 'Mukando payout not found.' };
    if (payout.isFrozen || payout.status === 'FROZEN') {
      return { ok: false as const, status: 409, error: 'Payout is frozen due to reversal or dispute.' };
    }
    if (payout.status !== 'PENDING_APPROVAL') {
      return { ok: false as const, status: 409, error: `Payout status is ${payout.status}, not PENDING_APPROVAL.` };
    }
    if (payout.preparedByUserId === input.approverUserId) {
      return {
        ok: false as const,
        status: 403,
        error: 'Self-approval is forbidden. A different staff member must approve this payout.',
      };
    }
    if (payout.recipientUserId === input.approverUserId) {
      return { ok: false as const, status: 403, error: 'No payout to self.' };
    }

    const now = new Date();
    const nextStatus = input.decision === 'approve' ? 'APPROVED' : 'REJECTED';
    const rejectionReason = input.decision === 'reject'
      ? String(input.reason || 'Rejected by checker').trim().slice(0, 240)
      : '';

    const [updated] = await tx
      .update(mukandoPayouts)
      .set({
        status: nextStatus,
        approvedByUserId: input.approverUserId,
        approvedAt: now,
        rejectionReason,
        updatedAt: now,
      })
      .where(eq(mukandoPayouts.id, payout.id))
      .returning();

    if (input.decision === 'reject' && payout.lateBatchId) {
      await tx
        .update(mukandoLateBatches)
        .set({ status: 'READY_NEXT_WINDOW', linkedPayoutId: null, updatedAt: now })
        .where(eq(mukandoLateBatches.id, payout.lateBatchId));
    }

    await tx.insert(adminAuditLogs).values({
      adminUserId: input.approverUserId,
      action: input.decision === 'approve' ? 'mukando_payout_approved' : 'mukando_payout_rejected',
      targetType: 'mukando_payout',
      targetId: String(payout.id),
      detailsJson: {
        preparedByUserId: payout.preparedByUserId,
        approvedByUserId: input.approverUserId,
        decision: input.decision,
        reason: rejectionReason,
      },
    });
    await recordAuditEvent(tx, {
      actorUserId: input.approverUserId,
      actorRole: 'admin',
      action: input.decision === 'approve' ? 'mukando.payout_approved' : 'mukando.payout_rejected',
      entityType: 'mukando_payout',
      entityId: payout.id,
      reference: payout.reference || `MUKPAY-${payout.id}`,
      currency: 'USD',
      details: {
        preparedByUserId: payout.preparedByUserId,
        grossAmountUsd: payout.grossAmountUsd,
        transferFeeUsd: payout.transferFeeUsd,
        netAmountUsd: payout.netAmountUsd,
        reason: rejectionReason,
      },
    });

    return { ok: true as const, payout: updated };
  });
}

/**
 * Step 2 Manual Confirmation: Marks an APPROVED Mukando payout as PAID ONLY after external transfer is confirmed.
 * Saves transfer reference, gross/fee/net, staff IDs, timestamps, wallet_ledger DEBIT, and balanced double-entry.
 */
export async function confirmMukandoPayoutPaid(input: {
  payoutId: number;
  confirmerUserId: number;
  providerReference: string;
  evidenceNote: string;
}) {
  const providerRef = String(input.providerReference || '').trim().slice(0, 120);
  const evidenceNote = String(input.evidenceNote || '').trim().slice(0, 300);
  if (providerRef.length < 3) {
    return { ok: false as const, status: 400, error: 'External transfer reference is required.' };
  }
  if (evidenceNote.length < 4) {
    return { ok: false as const, status: 400, error: 'Confirmation evidence note is required.' };
  }

  return db.transaction(async (tx) => {
    const [payout] = await tx
      .select()
      .from(mukandoPayouts)
      .where(eq(mukandoPayouts.id, input.payoutId))
      .for('update')
      .limit(1);

    if (!payout) return { ok: false as const, status: 404, error: 'Mukando payout not found.' };
    if (payout.isFrozen || payout.status === 'FROZEN') {
      return { ok: false as const, status: 409, error: 'Payout is frozen. Cannot confirm paid.' };
    }
    if (payout.status !== 'APPROVED') {
      return { ok: false as const, status: 409, error: `Payout must be APPROVED before confirming paid (current: ${payout.status}).` };
    }
    if (payout.recipientUserId === input.confirmerUserId) {
      return { ok: false as const, status: 403, error: 'Cannot confirm your own payout.' };
    }

    const now = new Date();
    const payoutRef = payout.reference || `VUSMP-${payout.id}`;
    const netUsd = roundMoneyUsd(Number(payout.netAmountUsd || payout.amountUsd || 0));
    const transferFeeUsd = roundMoneyUsd(Number(payout.transferFeeUsd || 0));

    const [updated] = await tx
      .update(mukandoPayouts)
      .set({
        status: 'PAID',
        providerReference: providerRef,
        evidenceNote,
        confirmedByUserId: input.confirmerUserId,
        paidAt: now,
        attempts: Number(payout.attempts || 0) + 1,
        failureReason: '',
        updatedAt: now,
      })
      .where(and(eq(mukandoPayouts.id, payout.id), eq(mukandoPayouts.status, 'APPROVED')))
      .returning();

    if (!updated) {
      return { ok: false as const, status: 409, error: 'Payout was already processed.' };
    }

    if (payout.lateBatchId) {
      await tx
        .update(mukandoLateBatches)
        .set({ status: 'PAID', updatedAt: now })
        .where(eq(mukandoLateBatches.id, payout.lateBatchId));
    }

    const ledgerRows: Array<typeof walletLedger.$inferInsert> = [
      {
        userId: updated.recipientUserId,
        groupId: updated.groupId,
        cycleNumber: updated.cycleNumber,
        type: 'PAYOUT',
        direction: 'DEBIT',
        amountUsd: netUsd,
        currency: 'USD',
        reference: payoutRef,
        metadataJson: {
          payoutType: updated.payoutType,
          providerReference: providerRef,
          grossAmountUsd: roundMoneyUsd(updated.grossAmountUsd),
          transferFeeUsd,
          netAmountUsd: netUsd,
          feeBearer: 'recipient',
          preparedByUserId: updated.preparedByUserId,
          approvedByUserId: updated.approvedByUserId,
          confirmedByUserId: input.confirmerUserId,
        },
      },
    ];
    if (transferFeeUsd > 0) {
      ledgerRows.push({
        userId: updated.recipientUserId,
        groupId: updated.groupId,
        cycleNumber: updated.cycleNumber,
        type: 'FEE',
        direction: 'DEBIT',
        amountUsd: transferFeeUsd,
        currency: 'USD',
        reference: `${payoutRef}-TFEE`,
        metadataJson: {
          feeType: 'network_imt_fee',
          feeBearer: 'recipient',
          providerReference: providerRef,
        },
      });
    }
    await tx.insert(walletLedger).values(ledgerRows).onConflictDoNothing();

    await recordDoubleEntry(tx, {
      userId: updated.recipientUserId,
      reference: payoutRef,
      creditEntryType: 'mukando_payout_clearing',
      debitEntryType: 'mukando_payout_debit',
      amountUsd: netUsd,
      description: `Manual Mukando ${updated.payoutType} payout group ${updated.groupId} round ${updated.cycleNumber}`,
      metadata: {
        providerReference: providerRef,
        preparedByUserId: updated.preparedByUserId,
        approvedByUserId: updated.approvedByUserId,
        confirmedByUserId: input.confirmerUserId,
        currency: 'USD',
      },
    });
    if (transferFeeUsd > 0) {
      await recordDoubleEntry(tx, {
        userId: updated.recipientUserId,
        reference: `${payoutRef}-TFEE`,
        creditEntryType: 'mukando_transfer_fee_clearing',
        debitEntryType: 'mukando_transfer_fee_debit',
        amountUsd: transferFeeUsd,
        description: `Recipient-borne network/IMT fee for Mukando payout ${payoutRef}`,
        metadata: { providerReference: providerRef, feeBearer: 'recipient', currency: 'USD' },
      });
    }

    await tx.insert(adminAuditLogs).values({
      adminUserId: input.confirmerUserId,
      action: 'mukando_payout_confirmed_paid',
      targetType: 'mukando_payout',
      targetId: String(updated.id),
      detailsJson: {
        providerReference: providerRef,
        grossAmountUsd: updated.grossAmountUsd,
        transferFeeUsd,
        netAmountUsd: netUsd,
        preparedByUserId: updated.preparedByUserId,
        approvedByUserId: updated.approvedByUserId,
        confirmedByUserId: input.confirmerUserId,
        paidAt: now.toISOString(),
      },
    });
    await recordAuditEvent(tx, {
      actorUserId: input.confirmerUserId,
      actorRole: 'admin',
      action: 'mukando.payout_confirmed_paid',
      entityType: 'mukando_payout',
      entityId: updated.id,
      reference: payoutRef,
      currency: 'USD',
      details: {
        providerReference: providerRef,
        grossAmountUsd: updated.grossAmountUsd,
        transferFeeUsd,
        netAmountUsd: netUsd,
        feeBearer: 'recipient',
        preparedByUserId: updated.preparedByUserId,
        approvedByUserId: updated.approvedByUserId,
        paidAt: now.toISOString(),
      },
    });

    return { ok: true as const, payout: updated };
  });
}

/**
 * Records a failed manual transfer attempt with reason & audit trail.
 */
export async function recordMukandoPayoutFailure(input: {
  payoutId: number;
  adminUserId: number;
  reason: string;
}) {
  const cleanReason = String(input.reason || '').trim().slice(0, 300);
  if (cleanReason.length < 4) {
    return { ok: false as const, status: 400, error: 'Failure reason is required.' };
  }
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(mukandoPayouts)
      .set({
        status: 'FAILED',
        failureReason: cleanReason,
        lastError: cleanReason,
        attempts: Number((await tx.select({ a: mukandoPayouts.attempts }).from(mukandoPayouts).where(eq(mukandoPayouts.id, input.payoutId)).limit(1))[0]?.a || 0) + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(mukandoPayouts.id, input.payoutId),
          inArray(mukandoPayouts.status, ['APPROVED', 'PENDING_APPROVAL', 'QUEUED'])
        )
      )
      .returning();
    if (!updated) {
      return { ok: false as const, status: 404, error: 'Payout not found or already finalized.' };
    }
    await recordAuditEvent(tx, {
      actorUserId: input.adminUserId,
      actorRole: 'admin',
      action: 'mukando.payout_failed',
      entityType: 'mukando_payout',
      entityId: updated.id,
      reference: updated.reference || `MUKPAY-${updated.id}`,
      currency: 'USD',
      details: { reason: cleanReason, attempts: updated.attempts },
    });
    return { ok: true as const, payout: updated };
  });
}

export async function listMukandoPayoutsForAdmin() {
  return db
    .select()
    .from(mukandoPayouts)
    .orderBy(desc(mukandoPayouts.createdAt))
    .limit(150);
}
