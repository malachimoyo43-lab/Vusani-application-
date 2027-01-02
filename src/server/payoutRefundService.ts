import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { createFinancialReference, recordDoubleEntry } from './ledger.ts';
import { roundMoneyUsd } from './paynow.ts';
import { maskPhoneNumber } from './paymentService.ts';
import { recordAuditEvent } from './auditLogService.ts';

export const PAYOUT_METHODS = ['ecocash', 'onemoney', 'innbucks', 'bank'] as const;
export const REFUND_METHODS = ['ecocash', 'onemoney', 'innbucks', 'bank', 'paynow_manual'] as const;
export const REFUND_SOURCES = ['escrow', 'late_payment', 'dispute', 'cancellation'] as const;

export type PayoutMethod = (typeof PAYOUT_METHODS)[number];
export type RefundMethod = (typeof REFUND_METHODS)[number];
export type RefundSource = (typeof REFUND_SOURCES)[number];

export function validatePayoutMethod(raw: unknown): PayoutMethod | null {
  const m = String(raw || '').trim().toLowerCase();
  return (PAYOUT_METHODS as readonly string[]).includes(m) ? (m as PayoutMethod) : null;
}

export function validateRefundMethod(raw: unknown): RefundMethod | null {
  const m = String(raw || '').trim().toLowerCase();
  return (REFUND_METHODS as readonly string[]).includes(m) ? (m as RefundMethod) : null;
}

export function validateRefundSource(raw: unknown): RefundSource {
  const s = String(raw || '').trim().toLowerCase();
  return (REFUND_SOURCES as readonly string[]).includes(s) ? (s as RefundSource) : 'escrow';
}

export function computeSellerPayableUsd(hold: {
  amount_usd?: unknown;
  seller_delivery_bonus_usd?: unknown;
}): number {
  return roundMoneyUsd(
    Math.max(0, Number(hold.amount_usd || 0)) +
      Math.max(0, Number(hold.seller_delivery_bonus_usd || 0))
  );
}

export function isDifferentStaff(preparedByUserId: unknown, approverUserId: number): boolean {
  return Number(preparedByUserId) !== Number(approverUserId);
}

/**
 * Maker-checker step 1 (Payout): prepares a USD seller payout from a RELEASED escrow hold.
 * Amount is strictly server-computed (product amount + seller delivery bonus).
 */
export async function prepareSellerPayout(input: {
  escrowHoldId: number;
  staffUserId: number;
  method: PayoutMethod;
  destinationPhone?: string;
  destinationAccountNote?: string;
  evidenceNote?: string;
}) {
  const phoneMasked = input.destinationPhone ? maskPhoneNumber(input.destinationPhone) : '';
  const accountNote = String(input.destinationAccountNote || '').trim().slice(0, 120);
  const evidenceNote = String(input.evidenceNote || '').trim().slice(0, 400);

  return db.transaction(async (tx) => {
    const hr = await tx.execute(sql`SELECT * FROM escrow_holds WHERE id = ${input.escrowHoldId} FOR UPDATE`);
    const hold = hr.rows?.[0] as any;
    if (!hold) return { ok: false as const, status: 404, error: 'Escrow hold not found.' };
    if (String(hold.currency || 'USD').toUpperCase() !== 'USD') {
      return { ok: false as const, status: 400, error: 'Payouts launch in USD only.' };
    }
    if (hold.status !== 'released') {
      return { ok: false as const, status: 409, error: `Escrow must be released before payout (current: ${hold.status}).` };
    }
    if (Number(hold.seller_user_id) === input.staffUserId) {
      return { ok: false as const, status: 403, error: 'You cannot prepare a payout for your own sale.' };
    }

    const or = await tx.execute(sql`SELECT * FROM marketplace_orders WHERE id = ${hold.order_id} FOR UPDATE`);
    const order = or.rows?.[0] as any;
    if (!order) return { ok: false as const, status: 404, error: 'Order not found.' };
    if (order.payout_frozen || order.needs_staff_review) {
      return { ok: false as const, status: 409, error: 'Order payout is frozen pending staff review.' };
    }

    const openDisputes = await tx.execute(
      sql`SELECT id FROM marketplace_disputes WHERE order_id = ${hold.order_id} AND status = 'open' LIMIT 1`
    );
    if (openDisputes.rows?.length) {
      return { ok: false as const, status: 409, error: 'Cannot prepare payout while a dispute is open.' };
    }

    const existing = await tx.execute(sql`
      SELECT id, status FROM seller_payouts
      WHERE escrow_hold_id = ${hold.id} AND status IN ('pending_approval', 'approved', 'paid')
      LIMIT 1
    `);
    if (existing.rows?.length) {
      return { ok: false as const, status: 409, error: `A payout for this escrow already exists (${(existing.rows[0] as any).status}).` };
    }

    const amountUsd = computeSellerPayableUsd(hold);
    if (amountUsd <= 0) {
      return { ok: false as const, status: 400, error: 'Seller payable amount must be greater than $0.00 USD.' };
    }

    const reference = createFinancialReference('PAYOUT');
    const ins = await tx.execute(sql`
      INSERT INTO seller_payouts (
        reference, escrow_hold_id, order_id, seller_user_id,
        amount_usd, currency, method, destination_phone_masked,
        destination_account_note, evidence_note, status, prepared_by_user_id
      ) VALUES (
        ${reference}, ${hold.id}, ${hold.order_id}, ${hold.seller_user_id},
        ${amountUsd}, 'USD', ${input.method}, ${phoneMasked},
        ${accountNote}, ${evidenceNote}, 'pending_approval', ${input.staffUserId}
      )
      RETURNING *
    `);

    const payout = ins.rows?.[0] as any;
    await recordAuditEvent(tx, {
      actorUserId: input.staffUserId,
      actorRole: 'admin',
      action: 'payout.prepared',
      entityType: 'seller_payout',
      entityId: payout.id,
      reference,
      details: { orderId: hold.order_id, escrowHoldId: hold.id, sellerUserId: hold.seller_user_id, amountUsd, method: input.method },
    });

    return { ok: true as const, payout };
  });
}

/**
 * Maker-checker step 2 (Payout): DIFFERENT staff member approves or rejects.
 */
export async function decideSellerPayout(input: {
  payoutId: number;
  approverUserId: number;
  decision: 'approve' | 'reject';
  rejectionReason?: string;
}) {
  return db.transaction(async (tx) => {
    const pr = await tx.execute(sql`SELECT * FROM seller_payouts WHERE id = ${input.payoutId} FOR UPDATE`);
    const payout = pr.rows?.[0] as any;
    if (!payout) return { ok: false as const, status: 404, error: 'Payout not found.' };
    if (payout.status !== 'pending_approval') {
      return { ok: false as const, status: 409, error: `Payout is already ${payout.status}.` };
    }
    if (!isDifferentStaff(payout.prepared_by_user_id, input.approverUserId)) {
      return { ok: false as const, status: 403, error: 'Self-approval is forbidden. A second staff member must decide this payout.' };
    }
    if (Number(payout.seller_user_id) === input.approverUserId) {
      return { ok: false as const, status: 403, error: 'You cannot approve a payout to your own seller account.' };
    }

    if (input.decision === 'reject') {
      const reason = String(input.rejectionReason || 'Rejected by reviewer').trim().slice(0, 300);
      const upd = await tx.execute(sql`
        UPDATE seller_payouts
        SET status = 'rejected',
            approved_by_user_id = ${input.approverUserId},
            rejection_reason = ${reason},
            approved_at = now()
        WHERE id = ${payout.id}
        RETURNING *
      `);
      await recordAuditEvent(tx, {
        actorUserId: input.approverUserId,
        actorRole: 'admin',
        action: 'payout.rejected',
        entityType: 'seller_payout',
        entityId: payout.id,
        reference: String(payout.reference),
        details: { orderId: payout.order_id, reason },
      });
      return { ok: true as const, payout: upd.rows?.[0] };
    }

    // Re-check freeze & open disputes before approving
    const or = await tx.execute(sql`SELECT * FROM marketplace_orders WHERE id = ${payout.order_id} FOR UPDATE`);
    const order = or.rows?.[0] as any;
    if (!order || order.payout_frozen || order.needs_staff_review) {
      return { ok: false as const, status: 409, error: 'Order payout is currently frozen pending staff review.' };
    }
    const openDisputes = await tx.execute(
      sql`SELECT id FROM marketplace_disputes WHERE order_id = ${payout.order_id} AND status = 'open' LIMIT 1`
    );
    if (openDisputes.rows?.length) {
      return { ok: false as const, status: 409, error: 'Cannot approve payout while a dispute is open.' };
    }

    const upd = await tx.execute(sql`
      UPDATE seller_payouts
      SET status = 'approved',
          approved_by_user_id = ${input.approverUserId},
          approved_at = now()
      WHERE id = ${payout.id} AND status = 'pending_approval'
      RETURNING *
    `);
    await recordAuditEvent(tx, {
      actorUserId: input.approverUserId,
      actorRole: 'admin',
      action: 'payout.approved',
      entityType: 'seller_payout',
      entityId: payout.id,
      reference: String(payout.reference),
      details: { orderId: payout.order_id, amountUsd: payout.amount_usd, preparedByUserId: payout.prepared_by_user_id },
    });
    return { ok: true as const, payout: upd.rows?.[0] };
  });
}

/**
 * Step 3 (Payout): confirms external provider transfer with unique provider_reference
 * and posts balanced double-entry ledger clearing.
 */
export async function confirmSellerPayoutSent(input: {
  payoutId: number;
  staffUserId: number;
  providerReference: string;
  evidenceNote?: string;
}) {
  const cleanProvRef = String(input.providerReference || '').trim().slice(0, 120);
  if (cleanProvRef.length < 4) {
    return { ok: false as const, status: 400, error: 'External provider payout reference is required.' };
  }
  const cleanNote = String(input.evidenceNote || '').trim().slice(0, 400);

  try {
    return await db.transaction(async (tx) => {
      const pr = await tx.execute(sql`SELECT * FROM seller_payouts WHERE id = ${input.payoutId} FOR UPDATE`);
      const payout = pr.rows?.[0] as any;
      if (!payout) return { ok: false as const, status: 404, error: 'Payout not found.' };
      if (payout.status !== 'approved') {
        return { ok: false as const, status: 409, error: `Payout must be approved before confirming transfer (current: ${payout.status}).` };
      }
      if (Number(payout.seller_user_id) === input.staffUserId) {
        return { ok: false as const, status: 403, error: 'You cannot confirm your own payout.' };
      }

      // Re-check freeze/dispute right before final settlement
      const or = await tx.execute(sql`SELECT * FROM marketplace_orders WHERE id = ${payout.order_id} FOR UPDATE`);
      const order = or.rows?.[0] as any;
      if (!order || order.payout_frozen || order.needs_staff_review) {
        return { ok: false as const, status: 409, error: 'Order payout is frozen pending review; transfer halted.' };
      }
      const openDisputes = await tx.execute(
        sql`SELECT id FROM marketplace_disputes WHERE order_id = ${payout.order_id} AND status = 'open' LIMIT 1`
      );
      if (openDisputes.rows?.length) {
        return { ok: false as const, status: 409, error: 'Open dispute blocks confirming payout.' };
      }

      const upd = await tx.execute(sql`
        UPDATE seller_payouts
        SET status = 'paid',
            provider_reference = ${cleanProvRef},
            evidence_note = CASE WHEN ${cleanNote} <> '' THEN ${cleanNote} ELSE evidence_note END,
            confirmed_by_user_id = ${input.staffUserId},
            paid_at = now()
        WHERE id = ${payout.id} AND status = 'approved'
        RETURNING *
      `);
      const paidPayout = upd.rows?.[0] as any;

      await recordDoubleEntry(tx, {
        userId: Number(payout.seller_user_id),
        reference: String(payout.reference),
        creditEntryType: 'seller_payout_cleared',
        debitEntryType: 'seller_payout_payable',
        amountUsd: roundMoneyUsd(Number(payout.amount_usd)),
        description: `Seller payout sent for order #${payout.order_id} (${cleanProvRef})`,
        metadata: {
          orderId: payout.order_id,
          escrowHoldId: payout.escrow_hold_id,
          providerReference: cleanProvRef,
          preparedByUserId: payout.prepared_by_user_id,
          approvedByUserId: payout.approved_by_user_id,
          confirmedByUserId: input.staffUserId,
          currency: 'USD',
        },
      });

      await recordAuditEvent(tx, {
        actorUserId: input.staffUserId,
        actorRole: 'admin',
        action: 'payout.confirmed_paid',
        entityType: 'seller_payout',
        entityId: payout.id,
        reference: String(payout.reference),
        details: { orderId: payout.order_id, amountUsd: payout.amount_usd, providerReference: cleanProvRef },
      });

      return { ok: true as const, payout: paidPayout };
    });
  } catch (err: any) {
    const code = err?.code || err?.cause?.code;
    if (code === '23505') {
      return { ok: false as const, status: 409, error: 'That provider payout reference has already been used.' };
    }
    throw err;
  }
}

/**
 * Maker-checker step 1 (Refund): prepares a USD buyer refund for a flagged/cancelled/disputed order.
 * Amount cannot exceed verified order total (server-capped).
 */
export async function prepareMarketplaceRefund(input: {
  orderId: number;
  staffUserId: number;
  reason: string;
  refundSource: RefundSource;
  method: RefundMethod;
  amountUsd?: number;
  destinationPhone?: string;
  evidenceNote?: string;
}) {
  const cleanReason = String(input.reason || '').trim().slice(0, 300);
  if (cleanReason.length < 5) {
    return { ok: false as const, status: 400, error: 'Refund reason is required (min 5 characters).' };
  }
  const phoneMasked = input.destinationPhone ? maskPhoneNumber(input.destinationPhone) : '';
  const evidenceNote = String(input.evidenceNote || '').trim().slice(0, 400);

  return db.transaction(async (tx) => {
    const or = await tx.execute(sql`SELECT * FROM marketplace_orders WHERE id = ${input.orderId} FOR UPDATE`);
    const order = or.rows?.[0] as any;
    if (!order) return { ok: false as const, status: 404, error: 'Order not found.' };
    if (String(order.currency || 'USD').toUpperCase() !== 'USD') {
      return { ok: false as const, status: 400, error: 'Refunds launch in USD only.' };
    }
    if (Number(order.buyer_user_id) === input.staffUserId) {
      return { ok: false as const, status: 403, error: 'You cannot prepare a refund for your own purchase.' };
    }

    const hr = await tx.execute(sql`SELECT * FROM escrow_holds WHERE order_id = ${input.orderId} FOR UPDATE`);
    const hold = hr.rows?.[0] as any;
    if (hold && hold.status === 'released') {
      return { ok: false as const, status: 409, error: 'Escrow is already released to seller; cannot issue automatic escrow refund.' };
    }
    if (hold && hold.status === 'refunded') {
      return { ok: false as const, status: 409, error: 'Escrow for this order has already been refunded.' };
    }

    const paidStatuses = ['paid', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way', 'delivered', 'cancelled', 'refund_flagged'];
    if (!paidStatuses.includes(String(order.status))) {
      return { ok: false as const, status: 409, error: `Order status ${order.status} is not eligible for refund.` };
    }

    const existing = await tx.execute(sql`
      SELECT id, status FROM marketplace_refunds
      WHERE order_id = ${input.orderId} AND status IN ('pending_approval', 'approved', 'paid')
      LIMIT 1
    `);
    if (existing.rows?.length) {
      return { ok: false as const, status: 409, error: `A refund for this order already exists (${(existing.rows[0] as any).status}).` };
    }

    const maxRefundableUsd = roundMoneyUsd(Number(order.total_usd || 0));
    const requestedUsd =
      input.amountUsd !== undefined && Number.isFinite(Number(input.amountUsd)) && Number(input.amountUsd) > 0
        ? roundMoneyUsd(Number(input.amountUsd))
        : maxRefundableUsd;
    if (requestedUsd <= 0 || requestedUsd > maxRefundableUsd) {
      return {
        ok: false as const,
        status: 400,
        error: `Refund amount must be between $0.01 and $${maxRefundableUsd.toFixed(2)} USD.`,
      };
    }

    const reference = createFinancialReference('REFUND');
    const ins = await tx.execute(sql`
      INSERT INTO marketplace_refunds (
        reference, order_id, escrow_hold_id, buyer_user_id,
        amount_usd, currency, reason, refund_source, method,
        destination_phone_masked, evidence_note, status, prepared_by_user_id
      ) VALUES (
        ${reference}, ${input.orderId}, ${hold?.id || null}, ${order.buyer_user_id},
        ${requestedUsd}, 'USD', ${cleanReason}, ${input.refundSource}, ${input.method},
        ${phoneMasked}, ${evidenceNote}, 'pending_approval', ${input.staffUserId}
      )
      RETURNING *
    `);

    const refund = ins.rows?.[0] as any;
    await recordAuditEvent(tx, {
      actorUserId: input.staffUserId,
      actorRole: 'admin',
      action: 'refund.prepared',
      entityType: 'marketplace_refund',
      entityId: refund.id,
      reference,
      details: { orderId: input.orderId, amountUsd: requestedUsd, source: input.refundSource, method: input.method, reason: cleanReason },
    });

    return { ok: true as const, refund };
  });
}

/**
 * Maker-checker step 2 (Refund): DIFFERENT staff member approves or rejects.
 */
export async function decideMarketplaceRefund(input: {
  refundId: number;
  approverUserId: number;
  decision: 'approve' | 'reject';
  rejectionReason?: string;
}) {
  return db.transaction(async (tx) => {
    const rr = await tx.execute(sql`SELECT * FROM marketplace_refunds WHERE id = ${input.refundId} FOR UPDATE`);
    const refund = rr.rows?.[0] as any;
    if (!refund) return { ok: false as const, status: 404, error: 'Refund not found.' };
    if (refund.status !== 'pending_approval') {
      return { ok: false as const, status: 409, error: `Refund is already ${refund.status}.` };
    }
    if (!isDifferentStaff(refund.prepared_by_user_id, input.approverUserId)) {
      return { ok: false as const, status: 403, error: 'Self-approval is forbidden. A second staff member must decide this refund.' };
    }
    if (Number(refund.buyer_user_id) === input.approverUserId) {
      return { ok: false as const, status: 403, error: 'You cannot approve a refund to your own account.' };
    }

    if (input.decision === 'reject') {
      const reason = String(input.rejectionReason || 'Rejected by reviewer').trim().slice(0, 300);
      const upd = await tx.execute(sql`
        UPDATE marketplace_refunds
        SET status = 'rejected',
            approved_by_user_id = ${input.approverUserId},
            rejection_reason = ${reason},
            approved_at = now()
        WHERE id = ${refund.id}
        RETURNING *
      `);
      await recordAuditEvent(tx, {
        actorUserId: input.approverUserId,
        actorRole: 'admin',
        action: 'refund.rejected',
        entityType: 'marketplace_refund',
        entityId: refund.id,
        reference: String(refund.reference),
        details: { orderId: refund.order_id, reason },
      });
      return { ok: true as const, refund: upd.rows?.[0] };
    }

    const upd = await tx.execute(sql`
      UPDATE marketplace_refunds
      SET status = 'approved',
          approved_by_user_id = ${input.approverUserId},
          approved_at = now()
      WHERE id = ${refund.id} AND status = 'pending_approval'
      RETURNING *
    `);
    await recordAuditEvent(tx, {
      actorUserId: input.approverUserId,
      actorRole: 'admin',
      action: 'refund.approved',
      entityType: 'marketplace_refund',
      entityId: refund.id,
      reference: String(refund.reference),
      details: { orderId: refund.order_id, amountUsd: refund.amount_usd, preparedByUserId: refund.prepared_by_user_id },
    });
    return { ok: true as const, refund: upd.rows?.[0] };
  });
}

/**
 * Step 3 (Refund): confirms external refund transfer with unique provider_reference,
 * marks escrow & order refunded, and writes balanced double-entry reversal rows.
 */
export async function confirmMarketplaceRefundSent(input: {
  refundId: number;
  staffUserId: number;
  providerReference: string;
  evidenceNote?: string;
}) {
  const cleanProvRef = String(input.providerReference || '').trim().slice(0, 120);
  if (cleanProvRef.length < 4) {
    return { ok: false as const, status: 400, error: 'External provider refund reference is required.' };
  }
  const cleanNote = String(input.evidenceNote || '').trim().slice(0, 400);

  try {
    return await db.transaction(async (tx) => {
      const rr = await tx.execute(sql`SELECT * FROM marketplace_refunds WHERE id = ${input.refundId} FOR UPDATE`);
      const refund = rr.rows?.[0] as any;
      if (!refund) return { ok: false as const, status: 404, error: 'Refund not found.' };
      if (refund.status !== 'approved') {
        return { ok: false as const, status: 409, error: `Refund must be approved before confirming transfer (current: ${refund.status}).` };
      }
      if (Number(refund.buyer_user_id) === input.staffUserId) {
        return { ok: false as const, status: 403, error: 'You cannot confirm your own refund.' };
      }

      const upd = await tx.execute(sql`
        UPDATE marketplace_refunds
        SET status = 'paid',
            provider_reference = ${cleanProvRef},
            evidence_note = CASE WHEN ${cleanNote} <> '' THEN ${cleanNote} ELSE evidence_note END,
            confirmed_by_user_id = ${input.staffUserId},
            paid_at = now()
        WHERE id = ${refund.id} AND status = 'approved'
        RETURNING *
      `);
      const paidRefund = upd.rows?.[0] as any;

      if (refund.escrow_hold_id) {
        await tx.execute(sql`
          UPDATE escrow_holds
          SET status = 'refunded',
              updated_at = now()
          WHERE id = ${refund.escrow_hold_id}
        `);
      }
      await tx.execute(sql`
        UPDATE marketplace_orders
        SET status = 'refunded',
            payout_frozen = true,
            needs_staff_review = false
        WHERE id = ${refund.order_id}
      `);
      await tx.execute(sql`
        UPDATE order_handover_codes
        SET invalidated_at = COALESCE(invalidated_at, now()),
            code_ciphertext = ''
        WHERE order_id = ${refund.order_id} AND consumed_at IS NULL
      `);

      const debitType =
        refund.refund_source === 'late_payment' ? 'marketplace_late_payment_hold' : 'marketplace_escrow_hold';
      await recordDoubleEntry(tx, {
        userId: Number(refund.buyer_user_id),
        reference: String(refund.reference),
        creditEntryType: 'buyer_refund_paid',
        debitEntryType: debitType,
        amountUsd: roundMoneyUsd(Number(refund.amount_usd)),
        description: `Buyer refund paid for order #${refund.order_id} (${cleanProvRef})`,
        metadata: {
          orderId: refund.order_id,
          escrowHoldId: refund.escrow_hold_id,
          refundSource: refund.refund_source,
          providerReference: cleanProvRef,
          preparedByUserId: refund.prepared_by_user_id,
          approvedByUserId: refund.approved_by_user_id,
          confirmedByUserId: input.staffUserId,
          currency: 'USD',
        },
      });

      await recordAuditEvent(tx, {
        actorUserId: input.staffUserId,
        actorRole: 'admin',
        action: 'refund.confirmed_paid',
        entityType: 'marketplace_refund',
        entityId: refund.id,
        reference: String(refund.reference),
        details: { orderId: refund.order_id, amountUsd: refund.amount_usd, providerReference: cleanProvRef },
      });

      return { ok: true as const, refund: paidRefund };
    });
  } catch (err: any) {
    const code = err?.code || err?.cause?.code;
    if (code === '23505') {
      return { ok: false as const, status: 409, error: 'That provider refund reference has already been used.' };
    }
    throw err;
  }
}
