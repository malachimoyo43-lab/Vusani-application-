import crypto from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { adminAuditLogs, financialLedger, paymentOrders } from '../db/schema.ts';
import { createFinancialReference, recordDoubleEntry } from './ledger.ts';
import { moneyToCents } from './paynow.ts';
import { recordOperationalEvent } from './observability.ts';

/**
 * Genuine provider-confirmed refund processing service.
 *
 * Explicit refund states:
 *   REQUESTED -> APPROVED -> PROCESSING -> SUCCEEDED | FAILED | RECONCILIATION_REQUIRED
 *   RECONCILIATION_REQUIRED -> SUCCEEDED | FAILED
 *
 * Rules:
 * - Never marks a refund SUCCEEDED without provider confirmation or verified manual reconciliation.
 * - Checks refundable balance (original amount minus prior confirmed/processing refunds).
 * - Sends Stripe refunds through Stripe's Refunds API with Idempotency-Key and timeout.
 * - Marks Paynow refunds RECONCILIATION_REQUIRED until verified merchant settlement is confirmed
 *   (Paynow Express API does not expose an automated instant refund call).
 * - Writes balanced immutable double-entry reversal rows into financial_ledger on SUCCEEDED.
 */

export type RefundState =
  | 'REQUESTED'
  | 'APPROVED'
  | 'PROCESSING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'RECONCILIATION_REQUIRED';

export interface RefundExecutionResult {
  ok: boolean;
  refundState: RefundState;
  refundReference?: string;
  providerRefundRef?: string;
  order?: any;
  error?: string;
  httpStatus?: number;
}

function roundUsd(amount: number): number {
  return Math.round(amount * 100) / 100;
}

export async function getRefundedCentsForReference(paymentReference: string, tx: any = db): Promise<number> {
  const [row] = await tx
    .select({
      totalCents: sql<number>`COALESCE(SUM(${financialLedger.amountCents}), 0)::bigint`,
    })
    .from(financialLedger)
    .where(
      and(
        eq(financialLedger.entryType, 'payment_refund_succeeded'),
        sql`${financialLedger.metadata}->>'originalPaymentReference' = ${paymentReference}`
      )
    );
  return Number(row?.totalCents || 0);
}

async function executeStripeRefund(input: {
  paymentReference: string;
  providerPaymentId: string;
  amountCents: number;
  refundReference: string;
  reason: string;
}): Promise<
  | { status: 'SUCCEEDED'; providerRefundRef: string }
  | { status: 'FAILED'; error: string }
  | { status: 'RECONCILIATION_REQUIRED'; error: string }
> {
  const secretKey = String(process.env.STRIPE_SECRET_KEY || '').trim();
  if (!secretKey) {
    return {
      status: 'RECONCILIATION_REQUIRED',
      error: 'STRIPE_SECRET_KEY is not configured; manual provider refund verification required.',
    };
  }
  const params = new URLSearchParams();
  if (input.providerPaymentId.startsWith('pi_')) {
    params.set('payment_intent', input.providerPaymentId);
  } else if (input.providerPaymentId.startsWith('ch_')) {
    params.set('charge', input.providerPaymentId);
  } else {
    return {
      status: 'RECONCILIATION_REQUIRED',
      error: 'Missing Stripe payment_intent/charge ID; cannot execute automated refund safely.',
    };
  }
  params.set('amount', String(input.amountCents));
  params.set('reason', 'requested_by_customer');
  params.set('metadata[original_reference]', input.paymentReference);
  params.set('metadata[refund_reference]', input.refundReference);
  params.set('metadata[admin_reason]', input.reason.slice(0, 120));

  try {
    const res = await fetch('https://api.stripe.com/v1/refunds', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': input.refundReference,
      },
      body: params.toString(),
      signal: AbortSignal.timeout(15000),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      if (res.status >= 500) {
        return {
          status: 'RECONCILIATION_REQUIRED',
          error: `Stripe returned HTTP ${res.status}; verify refund status in Stripe before retrying.`,
        };
      }
      return {
        status: 'FAILED',
        error: String(data?.error?.message || `Stripe refund rejected (HTTP ${res.status}).`),
      };
    }
    const providerRefundRef = String(data?.id || '').trim();
    const stripeStatus = String(data?.status || '').toLowerCase();
    if (providerRefundRef && (stripeStatus === 'succeeded' || stripeStatus === 'pending')) {
      return stripeStatus === 'succeeded'
        ? { status: 'SUCCEEDED', providerRefundRef }
        : {
            status: 'RECONCILIATION_REQUIRED',
            error: `Stripe refund ${providerRefundRef} is pending confirmation.`,
          };
    }
    return {
      status: 'RECONCILIATION_REQUIRED',
      error: 'Stripe returned an unexpected refund state; verify manually before completing.',
    };
  } catch (err: any) {
    return {
      status: 'RECONCILIATION_REQUIRED',
      error: `Stripe refund timed out or failed (${err?.message || 'network error'}); verify in provider dashboard before retrying.`,
    };
  }
}

export async function processAdminRefundDecision(input: {
  orderId: number;
  adminUserId: number;
  decision: 'approve' | 'decline';
  requestedAmountUsd?: number;
  reason?: string;
}): Promise<RefundExecutionResult> {
  const cleanReason = String(input.reason || 'Administrator refund review').trim().slice(0, 240);

  if (input.decision === 'decline') {
    const [declined] = await db
      .update(paymentOrders)
      .set({
        status: 'verified',
        gatewayNotice: `Refund request declined by administrator: ${cleanReason}`,
      })
      .where(and(eq(paymentOrders.id, input.orderId), eq(paymentOrders.status, 'refund_requested')))
      .returning();
    if (!declined) {
      return {
        ok: false,
        refundState: 'FAILED',
        httpStatus: 409,
        error: 'Payment order not found or not awaiting refund review.',
      };
    }
    await db.insert(adminAuditLogs).values({
      adminUserId: input.adminUserId,
      action: 'admin_decline_refund',
      targetType: 'payment_order',
      targetId: String(input.orderId),
      detailsJson: { reference: declined.reference, amountUsd: declined.amountUsd, reason: cleanReason },
    });
    return { ok: true, refundState: 'FAILED', order: declined };
  }

  // Step 1: Lock order atomically and move refund_requested -> refund_processing
  const lockOutcome = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(paymentOrders)
      .where(eq(paymentOrders.id, input.orderId))
      .limit(1);
    if (!existing) {
      return { ok: false as const, httpStatus: 404, error: 'Payment order not found.' };
    }
    if (existing.status !== 'refund_requested') {
      return {
        ok: false as const,
        httpStatus: 409,
        error: `Refund cannot be processed from status "${existing.status}".`,
      };
    }
    const orderCents = moneyToCents(Number(existing.amountUsd)) ?? 0;
    const alreadyRefundedCents = await getRefundedCentsForReference(existing.reference, tx);
    const remainingCents = Math.max(0, orderCents - alreadyRefundedCents);
    const reqCents =
      input.requestedAmountUsd !== undefined
        ? moneyToCents(Number(input.requestedAmountUsd))
        : remainingCents;
    if (reqCents === null || reqCents <= 0 || reqCents > remainingCents) {
      return {
        ok: false as const,
        httpStatus: 400,
        error: `Refund amount must be between $0.01 and $${(remainingCents / 100).toFixed(2)}.`,
      };
    }
    const refundReference = createFinancialReference('REFUND');
    const [claimed] = await tx
      .update(paymentOrders)
      .set({
        status: 'refund_processing',
        gatewayNotice: `Refund ${refundReference} approved and submitted to payment provider.`,
      })
      .where(and(eq(paymentOrders.id, existing.id), eq(paymentOrders.status, 'refund_requested')))
      .returning();
    if (!claimed) {
      return { ok: false as const, httpStatus: 409, error: 'Refund is already being processed.' };
    }
    return {
      ok: true as const,
      order: claimed,
      refundReference,
      refundCents: reqCents,
      refundAmountUsd: roundUsd(reqCents / 100),
    };
  });

  if (!lockOutcome.ok) {
    return {
      ok: false,
      refundState: 'FAILED',
      httpStatus: lockOutcome.httpStatus,
      error: lockOutcome.error,
    };
  }

  const { order, refundReference, refundCents, refundAmountUsd } = lockOutcome;
  const provider = String(order.method || '').toLowerCase();
  const [verifiedEntry] = await db
    .select({ metadata: financialLedger.metadata })
    .from(financialLedger)
    .where(
      and(
        eq(financialLedger.reference, order.reference),
        eq(financialLedger.entryType, 'payment_order_verified')
      )
    )
    .limit(1);
  const meta = (verifiedEntry?.metadata || {}) as Record<string, any>;
  const providerRef = String(meta.providerPaymentId || meta.paymentIntentId || meta.chargeId || '').trim();

  // Step 2: Execute real provider refund call (never fake SUCCEEDED)
  let providerOutcome:
    | { status: 'SUCCEEDED'; providerRefundRef: string }
    | { status: 'FAILED'; error: string }
    | { status: 'RECONCILIATION_REQUIRED'; error: string };

  if (provider === 'stripe') {
    providerOutcome = await executeStripeRefund({
      paymentReference: order.reference,
      providerPaymentId: providerRef,
      amountCents: refundCents,
      refundReference,
      reason: cleanReason,
    });
  } else {
    providerOutcome = {
      status: 'RECONCILIATION_REQUIRED',
      error: `Provider "${provider || 'unknown'}" requires manual refund confirmation in merchant portal before finalizing.`,
    };
  }

  // Step 3: Persist honest final state + balanced double-entry ledger reversal on SUCCEEDED only
  const finalized = await db.transaction(async (tx) => {
    if (providerOutcome.status === 'SUCCEEDED') {
      const [updated] = await tx
        .update(paymentOrders)
        .set({
          status: 'refunded',
          gatewayNotice: `Refund ${refundReference} confirmed by provider (${providerOutcome.providerRefundRef}).`,
        })
        .where(and(eq(paymentOrders.id, order.id), eq(paymentOrders.status, 'refund_processing')))
        .returning();
      if (!updated) return null;

      await recordDoubleEntry(tx, {
        userId: updated.userId,
        reference: refundReference,
        creditEntryType: 'payment_refund_clearing',
        debitEntryType: 'payment_refund_succeeded',
        amountUsd: refundAmountUsd,
        description: `Provider-confirmed refund for ${updated.reference}`,
        metadata: {
          originalPaymentReference: updated.reference,
          provider,
          providerRefundRef: providerOutcome.providerRefundRef,
          adminUserId: input.adminUserId,
          reason: cleanReason,
        },
      });
      await tx.insert(adminAuditLogs).values({
        adminUserId: input.adminUserId,
        action: 'admin_refund_succeeded',
        targetType: 'payment_order',
        targetId: String(updated.id),
        detailsJson: {
          refundReference,
          providerRefundRef: providerOutcome.providerRefundRef,
          amountUsd: refundAmountUsd,
          state: 'SUCCEEDED',
        },
      });
      return updated;
    }

    const nextDbStatus =
      providerOutcome.status === 'FAILED' ? 'verified' : 'refund_reconciliation_required';
    const [updated] = await tx
      .update(paymentOrders)
      .set({
        status: nextDbStatus,
        gatewayNotice: providerOutcome.error.slice(0, 240),
      })
      .where(and(eq(paymentOrders.id, order.id), eq(paymentOrders.status, 'refund_processing')))
      .returning();

    if (providerOutcome.status === 'RECONCILIATION_REQUIRED') {
      recordOperationalEvent('payment_error', `Refund ${refundReference} requires reconciliation`, {
        orderId: order.id,
        provider,
      });
    }
    await tx.insert(adminAuditLogs).values({
      adminUserId: input.adminUserId,
      action:
        providerOutcome.status === 'FAILED'
          ? 'admin_refund_failed'
          : 'admin_refund_reconciliation_required',
      targetType: 'payment_order',
      targetId: String(order.id),
      detailsJson: {
        refundReference,
        amountUsd: refundAmountUsd,
        state: providerOutcome.status,
        detail: providerOutcome.error,
      },
    });
    return updated ?? order;
  });

  if (providerOutcome.status === 'SUCCEEDED') {
    return {
      ok: true,
      refundState: 'SUCCEEDED',
      refundReference,
      providerRefundRef: providerOutcome.providerRefundRef,
      order: finalized,
    };
  }
  return {
    ok: providerOutcome.status === 'RECONCILIATION_REQUIRED',
    refundState: providerOutcome.status,
    refundReference,
    order: finalized,
    error: providerOutcome.error,
    httpStatus: providerOutcome.status === 'RECONCILIATION_REQUIRED' ? 202 : 502,
  };
}

/**
 * Admin reconciliation endpoint for refunds stuck in RECONCILIATION_REQUIRED.
 * Marks SUCCEEDED (with double-entry ledger reversal) only when a verified provider refund ref is supplied.
 */
export async function reconcilePendingRefund(input: {
  orderId: number;
  adminUserId: number;
  resolution: 'SUCCEEDED' | 'FAILED';
  providerRefundRef?: string;
  amountUsd?: number;
  note: string;
}): Promise<RefundExecutionResult> {
  const cleanNote = String(input.note || '').trim().slice(0, 240);
  if (cleanNote.length < 6) {
    return { ok: false, refundState: 'FAILED', httpStatus: 400, error: 'Verification note is required (min 6 chars).' };
  }
  const cleanProviderRef = String(input.providerRefundRef || '').trim().slice(0, 120);
  if (input.resolution === 'SUCCEEDED' && cleanProviderRef.length < 4) {
    return {
      ok: false,
      refundState: 'FAILED',
      httpStatus: 400,
      error: 'A verified provider refund reference is required to mark a refund SUCCEEDED.',
    };
  }

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(paymentOrders)
      .where(
        and(
          eq(paymentOrders.id, input.orderId),
          inArray(paymentOrders.status, ['refund_reconciliation_required', 'refund_processing'])
        )
      )
      .limit(1);
    if (!existing) {
      return {
        ok: false,
        refundState: 'FAILED',
        httpStatus: 409,
        error: 'Payment order is not awaiting refund reconciliation.',
      };
    }

    const orderCents = moneyToCents(Number(existing.amountUsd)) ?? 0;
    const alreadyRefundedCents = await getRefundedCentsForReference(existing.reference, tx);
    const remainingCents = Math.max(0, orderCents - alreadyRefundedCents);
    const refundCents =
      input.amountUsd !== undefined ? moneyToCents(Number(input.amountUsd)) : remainingCents;

    if (input.resolution === 'SUCCEEDED') {
      if (refundCents === null || refundCents <= 0 || refundCents > remainingCents) {
        return {
          ok: false,
          refundState: 'FAILED',
          httpStatus: 400,
          error: 'Refund amount exceeds remaining refundable balance.',
        };
      }
      const refundRef = createFinancialReference('REFUNDREC');
      const amountUsd = roundUsd(refundCents / 100);
      const [updated] = await tx
        .update(paymentOrders)
        .set({
          status: 'refunded',
          gatewayNotice: `Refund reconciled SUCCEEDED (${cleanProviderRef}): ${cleanNote}`,
        })
        .where(
          and(
            eq(paymentOrders.id, existing.id),
            inArray(paymentOrders.status, ['refund_reconciliation_required', 'refund_processing'])
          )
        )
        .returning();
      if (!updated) {
        return {
          ok: false,
          refundState: 'FAILED',
          httpStatus: 409,
          error: 'Refund was already reconciled by another request.',
        };
      }

      await recordDoubleEntry(tx, {
        userId: existing.userId,
        reference: refundRef,
        creditEntryType: 'payment_refund_clearing',
        debitEntryType: 'payment_refund_succeeded',
        amountUsd,
        description: `Reconciled refund for ${existing.reference}`,
        metadata: {
          originalPaymentReference: existing.reference,
          providerRefundRef: cleanProviderRef,
          reconciledBy: input.adminUserId,
          note: cleanNote,
        },
      });
      await tx.insert(adminAuditLogs).values({
        adminUserId: input.adminUserId,
        action: 'admin_refund_reconciled_succeeded',
        targetType: 'payment_order',
        targetId: String(existing.id),
        detailsJson: {
          refundReference: refundRef,
          providerRefundRef: cleanProviderRef,
          amountUsd,
          note: cleanNote,
        },
      });
      return {
        ok: true,
        refundState: 'SUCCEEDED',
        refundReference: refundRef,
        providerRefundRef: cleanProviderRef,
        order: updated,
      };
    }

    const [reverted] = await tx
      .update(paymentOrders)
      .set({
        status: 'verified',
        gatewayNotice: `Refund reconciled FAILED: ${cleanNote}`,
      })
      .where(
        and(
          eq(paymentOrders.id, existing.id),
          inArray(paymentOrders.status, ['refund_reconciliation_required', 'refund_processing'])
        )
      )
      .returning();
    if (!reverted) {
      return {
        ok: false,
        refundState: 'FAILED',
        httpStatus: 409,
        error: 'Refund was already reconciled by another request.',
      };
    }

    await tx.insert(adminAuditLogs).values({
      adminUserId: input.adminUserId,
      action: 'admin_refund_reconciled_failed',
      targetType: 'payment_order',
      targetId: String(existing.id),
      detailsJson: { reference: existing.reference, note: cleanNote },
    });
    return { ok: true, refundState: 'FAILED', order: reverted };
  });
}

export function generateRefundIdempotencyKey(): string {
  return `ref-${crypto.randomBytes(12).toString('hex')}`;
}
