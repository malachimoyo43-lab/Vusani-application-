import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { env } from './env.ts';
import {
  isPaynowPaidStatus,
  isValidPaymentReference,
  normalizeZimPhone,
  parsePaynowFormResponse,
  parseSafePaynowPollUrl,
  roundMoneyUsd,
  signPaynowFields,
  verifyExactUsdAmount,
  verifyPaynowSignature,
} from './paynow.ts';
import { createFinancialReference, recordDoubleEntry } from './ledger.ts';
import { createOrGetEscrowHoldTx } from './escrowService.ts';
import { recordAuditEvent } from './auditLogService.ts';

export const ORDER_RESERVATION_MINUTES = 30;
export const PAYMENT_ATTEMPT_STATUSES = [
  'pending',
  'paid',
  'failed',
  'delayed',
  'unmatched',
  'amount_mismatch',
  'reversed',
] as const;

export type PaymentAttemptStatus = (typeof PAYMENT_ATTEMPT_STATUSES)[number];
export type MarketplacePayMethod = 'ecocash' | 'onemoney' | 'innbucks';

export function hasForbiddenPinField(body: Record<string, any> | undefined | null): boolean {
  if (!body || typeof body !== 'object') return false;
  const keys = Object.keys(body).map((k) => k.toLowerCase());
  return keys.some((k) =>
    ['pin', 'mobilepin', 'ecocashpin', 'onemoneypin', 'innbuckspin', 'walletpin', 'mpin'].includes(k)
  );
}

export function maskPhoneNumber(raw: string): string {
  const clean = normalizeZimPhone(raw);
  if (clean.length <= 4) return '****';
  return `${clean.slice(0, 3)}****${clean.slice(-3)}`;
}

export function validateMarketplacePaymentMethod(
  rawMethod: unknown
): { ok: true; method: MarketplacePayMethod } | { ok: false; error: string } {
  const method = String(rawMethod || '').trim().toLowerCase();
  if (['wallet', 'balance', 'in_app_wallet', 'internal', 'credits'].includes(method)) {
    return {
      ok: false,
      error: 'In-app wallet cannot be used for marketplace orders. Pay with EcoCash, OneMoney, or supported InnBucks.',
    };
  }
  if (method === 'innbucks') {
    if (!env.PAYNOW_INNBUCKS_ENABLED) {
      return {
        ok: false,
        error: 'InnBucks Express Checkout is not enabled on this merchant account.',
      };
    }
    return { ok: true, method: 'innbucks' };
  }
  if (method === 'ecocash' || method === 'onemoney') {
    return { ok: true, method };
  }
  return {
    ok: false,
    error: 'Select a valid mobile money method: EcoCash or OneMoney.',
  };
}

export async function recordPaymentAttempt(
  tx: any,
  input: {
    orderId: number | null;
    buyerUserId: number | null;
    reference: string;
    providerReference?: string | null;
    method: string;
    phoneMasked?: string;
    expectedAmountUsd: number;
    receivedAmountUsd?: number | null;
    currency?: string;
    status: PaymentAttemptStatus;
    pollUrl?: string;
    instructions?: string;
    reason?: string;
    rawStatus?: string;
  }
) {
  const res = await tx.execute(sql`
    INSERT INTO marketplace_payment_attempts (
      order_id, buyer_user_id, reference, provider_reference, method, phone_masked,
      expected_amount_usd, received_amount_usd, currency, status, poll_url,
      instructions, reason, raw_status, updated_at
    ) VALUES (
      ${input.orderId},
      ${input.buyerUserId},
      ${input.reference},
      ${input.providerReference || null},
      ${String(input.method || 'paynow').slice(0, 32)},
      ${String(input.phoneMasked || '').slice(0, 24)},
      ${roundMoneyUsd(Math.max(0, Number(input.expectedAmountUsd || 0)))},
      ${input.receivedAmountUsd === undefined || input.receivedAmountUsd === null ? null : roundMoneyUsd(Number(input.receivedAmountUsd))},
      ${String(input.currency || 'USD').toUpperCase().slice(0, 8)},
      ${input.status},
      ${String(input.pollUrl || '').slice(0, 500)},
      ${String(input.instructions || '').slice(0, 300)},
      ${String(input.reason || '').slice(0, 300)},
      ${String(input.rawStatus || '').slice(0, 60)},
      now()
    )
    ON CONFLICT (reference) DO UPDATE SET
      provider_reference = COALESCE(EXCLUDED.provider_reference, marketplace_payment_attempts.provider_reference),
      received_amount_usd = COALESCE(EXCLUDED.received_amount_usd, marketplace_payment_attempts.received_amount_usd),
      currency = EXCLUDED.currency,
      status = EXCLUDED.status,
      poll_url = CASE WHEN EXCLUDED.poll_url <> '' THEN EXCLUDED.poll_url ELSE marketplace_payment_attempts.poll_url END,
      reason = CASE WHEN EXCLUDED.reason <> '' THEN EXCLUDED.reason ELSE marketplace_payment_attempts.reason END,
      raw_status = CASE WHEN EXCLUDED.raw_status <> '' THEN EXCLUDED.raw_status ELSE marketplace_payment_attempts.raw_status END,
      updated_at = now()
    RETURNING *
  `);
  return res.rows?.[0] || null;
}

export function classifyPaynowStatus(rawStatus: unknown): 'paid' | 'failed' | 'delayed' | 'reversed' | 'pending' {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (isPaynowPaidStatus(s)) return 'paid';
  if (['reversed', 'refunded', 'chargeback', 'disputed'].includes(s)) return 'reversed';
  if (['cancelled', 'failed'].includes(s)) return 'failed';
  if (['awaiting delivery', 'delayed', 'sent'].includes(s)) return 'delayed';
  return 'pending';
}

/**
 * Restores reserved listing stock, variant stock (size/colour), and bundle component stock atomically.
 */
export async function restoreOrderStockTx(tx: any, order: any): Promise<void> {
  const qty = Number(order.quantity || 0);
  const listingId = Number(order.listing_id ?? order.listingId);
  const selectedSize = String(order.selected_size ?? order.selectedSize ?? '');
  const selectedColour = String(order.selected_colour ?? order.selectedColour ?? '');
  if (!Number.isInteger(listingId) || listingId <= 0 || qty <= 0) return;

  const lr = await tx.execute(sql`SELECT * FROM marketplace_listings WHERE id = ${listingId} FOR UPDATE`);
  const listing = lr.rows?.[0] as any;
  if (!listing) return;

  // Restore size/colour variant stock if applicable
  const variants = Array.isArray(listing.variants_json) ? [...listing.variants_json] : [];
  if (variants.length > 0 && (selectedSize || selectedColour)) {
    const vIdx = variants.findIndex(
      (v: any) =>
        (!selectedSize || String(v.size || '') === selectedSize) &&
        (!selectedColour || String(v.colour || '') === selectedColour)
    );
    if (vIdx !== -1) {
      variants[vIdx] = { ...variants[vIdx], stock: Number(variants[vIdx].stock || 0) + qty };
      await tx.execute(
        sql`UPDATE marketplace_listings SET variants_json = ${JSON.stringify(variants)}::jsonb WHERE id = ${listingId}`
      );
    }
  }

  // Restore main listing stock
  await tx.execute(
    sql`UPDATE marketplace_listings SET stock = stock + ${qty} WHERE id = ${listingId}`
  );

  // Restore bundle component stock
  if (listing.is_bundle && Array.isArray(listing.bundle_items_json)) {
    for (const item of listing.bundle_items_json) {
      const compId = Number(item?.listingId);
      const restoreQty = Number(item?.qty || 1) * qty;
      if (Number.isInteger(compId) && compId > 0 && restoreQty > 0) {
        await tx.execute(
          sql`UPDATE marketplace_listings SET stock = stock + ${restoreQty} WHERE id = ${compId}`
        );
      }
    }
  }
}

/**
 * Initiates a Paynow Express Checkout payment for a reserved marketplace order.
 * Never asks for or stores mobile money PINs. Never marks order paid.
 */
export async function initiateMarketplacePaynowExpress(input: {
  orderId: number;
  buyerUserId: number;
  buyerEmail: string;
  method: MarketplacePayMethod;
  phone: string;
}): Promise<
  | { ok: true; attemptReference: string; instructions: string | null; browserUrl: string | null; status: 'pending' }
  | { ok: false; status: number; error: string }
> {
  const cleanPhone = normalizeZimPhone(input.phone);
  if (cleanPhone.length < 9) {
    return { ok: false, status: 400, error: 'Enter a valid mobile money number.' };
  }

  const orderRes = await db.execute(
    sql`SELECT * FROM marketplace_orders WHERE id = ${input.orderId} LIMIT 1`
  );
  const order = orderRes.rows?.[0] as any;
  if (!order) return { ok: false, status: 404, error: 'Order not found.' };
  if (Number(order.buyer_user_id) !== input.buyerUserId) {
    return { ok: false, status: 403, error: 'Not authorized to pay for this order.' };
  }
  if (order.status === 'paid') {
    return { ok: false, status: 409, error: 'This order is already paid.' };
  }
  if (order.status === 'expired' || order.status === 'cancelled' || order.status === 'refund_flagged') {
    return { ok: false, status: 409, error: 'Order reservation has expired, was cancelled, or is under refund review. Please place a new order.' };
  }
  if (order.expires_at && new Date(order.expires_at).getTime() <= Date.now()) {
    return { ok: false, status: 409, error: 'Order reservation expired after 30 minutes. Please reorder.' };
  }
  if (Number(order.seller_user_id) === input.buyerUserId) {
    return { ok: false, status: 400, error: 'Sellers cannot buy their own products.' };
  }
  if (!env.PAYNOW_INTEGRATION_ID || !env.PAYNOW_INTEGRATION_KEY) {
    return { ok: false, status: 503, error: 'Paynow merchant account is not configured yet.' };
  }
  const base = (env.APP_URL || '').replace(/\/+$/, '');
  if (!base) {
    return { ok: false, status: 503, error: 'APP_URL is not configured on the server.' };
  }

  const amountUsd = roundMoneyUsd(Number(order.total_usd || 0));
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    return { ok: false, status: 400, error: 'Order amount must be greater than $0.00 USD.' };
  }

  const reference = String(order.payment_ref || '').trim() || createFinancialReference('VUS');
  const attemptRef = createFinancialReference('PAYATT');
  const maskedPhone = maskPhoneNumber(cleanPhone);

  const fields: Record<string, string> = {
    id: env.PAYNOW_INTEGRATION_ID,
    reference,
    amount: amountUsd.toFixed(2),
    additionalinfo: `Vusani order #${order.id}`.slice(0, 80),
    returnurl: env.PAYNOW_RETURN_URL || base,
    resulturl: `${base}/api/payments/webhook`,
    authemail: input.buyerEmail,
    status: 'Message',
    phone: cleanPhone,
    method: input.method,
  };
  const hash = signPaynowFields(fields, env.PAYNOW_INTEGRATION_KEY);

  let data: Record<string, string> = {};
  try {
    const response = await fetch('https://www.paynow.co.zw/interface/remotetransaction', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...fields, hash }).toString(),
      signal: AbortSignal.timeout(20000),
    });
    data = parsePaynowFormResponse(await response.text());
  } catch (err) {
    await recordPaymentAttempt(db, {
      orderId: Number(order.id),
      buyerUserId: input.buyerUserId,
      reference: attemptRef,
      method: input.method,
      phoneMasked: maskedPhone,
      expectedAmountUsd: amountUsd,
      currency: 'USD',
      status: 'delayed',
      reason: 'Paynow did not respond in time; recheck status before paying again.',
    });
    return { ok: false, status: 502, error: 'Payment gateway did not respond. Please check status before retrying.' };
  }

  const pnStatus = String(data.status || '').toLowerCase();
  if (pnStatus === 'error') {
    await recordPaymentAttempt(db, {
      orderId: Number(order.id),
      buyerUserId: input.buyerUserId,
      reference: attemptRef,
      method: input.method,
      phoneMasked: maskedPhone,
      expectedAmountUsd: amountUsd,
      currency: 'USD',
      status: 'failed',
      reason: data.error || 'Paynow rejected the payment prompt.',
      rawStatus: pnStatus,
    });
    return { ok: false, status: 502, error: data.error || 'Paynow rejected the payment prompt.' };
  }
  if (pnStatus !== 'ok' || !verifyPaynowSignature(data, env.PAYNOW_INTEGRATION_KEY)) {
    await recordPaymentAttempt(db, {
      orderId: Number(order.id),
      buyerUserId: input.buyerUserId,
      reference: attemptRef,
      method: input.method,
      phoneMasked: maskedPhone,
      expectedAmountUsd: amountUsd,
      currency: 'USD',
      status: 'delayed',
      reason: 'Unverified gateway reply; status must be rechecked.',
      rawStatus: pnStatus,
    });
    return { ok: false, status: 502, error: 'Could not verify Paynow reply. Check status before retrying.' };
  }

  const safePoll = parseSafePaynowPollUrl(data.pollurl || '');
  const pollUrlStr = safePoll ? safePoll.toString() : '';
  const instructions = data.instructions || (input.method === 'innbucks'
    ? 'Complete payment using your InnBucks authorization code.'
    : 'Approve the payment PIN prompt on your phone.');

  await db.transaction(async (tx) => {
    await tx.execute(sql`
      UPDATE marketplace_orders
      SET payment_method = ${input.method},
          payment_ref = ${reference},
          poll_url = ${pollUrlStr},
          expires_at = COALESCE(expires_at, now() + make_interval(mins => ${ORDER_RESERVATION_MINUTES}))
      WHERE id = ${order.id}
    `);
    await recordPaymentAttempt(tx, {
      orderId: Number(order.id),
      buyerUserId: input.buyerUserId,
      reference: attemptRef,
      method: input.method,
      phoneMasked: maskedPhone,
      expectedAmountUsd: amountUsd,
      currency: 'USD',
      status: 'pending',
      pollUrl: pollUrlStr,
      instructions,
      rawStatus: pnStatus,
    });
  });

  const browserUrl = data.browserurl && data.browserurl.startsWith('https://') ? data.browserurl : null;
  return { ok: true, attemptReference: attemptRef, instructions, browserUrl, status: 'pending' };
}

/**
 * Single server-authoritative verifier for Paynow marketplace confirmations
 * (used by webhook, manual poll, and 30-minute expiry recheck).
 */
export async function applyMarketplacePaymentVerification(input: {
  reference: string;
  providerReference?: string;
  rawStatus: string;
  receivedAmountUsd: number | null;
  currency?: string;
  source: 'webhook' | 'poll' | 'expiry_recheck';
}): Promise<{
  matched: boolean;
  attemptStatus: PaymentAttemptStatus;
  orderStatus?: string;
  frozen?: boolean;
  flaggedForRefund?: boolean;
  duplicate?: boolean;
}> {
  if (!isValidPaymentReference(input.reference)) {
    return { matched: false, attemptStatus: 'unmatched' };
  }
  const cleanCurrency = String(input.currency || 'USD').trim().toUpperCase() || 'USD';
  const cleanProviderRef = String(input.providerReference || '').trim().slice(0, 120);
  const classified = classifyPaynowStatus(input.rawStatus);

  return db.transaction(async (tx) => {
    const orderRes = await tx.execute(
      sql`SELECT * FROM marketplace_orders WHERE payment_ref = ${input.reference} FOR UPDATE`
    );
    const order = orderRes.rows?.[0] as any;
    if (!order) {
      await recordPaymentAttempt(tx, {
        orderId: null,
        buyerUserId: null,
        reference: `UNMATCH-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        providerReference: cleanProviderRef || null,
        method: 'paynow',
        expectedAmountUsd: 0,
        receivedAmountUsd: input.receivedAmountUsd,
        currency: cleanCurrency,
        status: 'unmatched',
        reason: `No marketplace order matched reference ${input.reference}.`,
        rawStatus: input.rawStatus,
      });
      return { matched: false, attemptStatus: 'unmatched' };
    }

    const expectedUsd = roundMoneyUsd(Number(order.total_usd || 0));

    // One payment fulfils one order only: guard against duplicate provider_reference on another order
    if (cleanProviderRef) {
      const dupRes = await tx.execute(sql`
        SELECT id FROM marketplace_orders
        WHERE provider_reference = ${cleanProviderRef} AND id <> ${order.id}
        LIMIT 1
      `);
      if (dupRes.rows?.length) {
        await recordPaymentAttempt(tx, {
          orderId: Number(order.id),
          buyerUserId: Number(order.buyer_user_id),
          reference: `DUP-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
          method: String(order.payment_method || 'paynow'),
          expectedAmountUsd: expectedUsd,
          receivedAmountUsd: input.receivedAmountUsd,
          currency: cleanCurrency,
          status: 'unmatched',
          reason: `Provider reference ${cleanProviderRef} was already used on another order.`,
          rawStatus: input.rawStatus,
        });
        await tx.execute(sql`
          UPDATE marketplace_orders
          SET payout_frozen = true,
              needs_staff_review = true,
              freeze_reason = 'Duplicate provider payment reference detected.'
          WHERE id = ${order.id}
        `);
        return { matched: true, attemptStatus: 'unmatched', orderStatus: order.status, frozen: true };
      }
    }

    // Reversal / chargeback: always freeze order/payout & flag staff review
    if (classified === 'reversed') {
      await recordPaymentAttempt(tx, {
        orderId: Number(order.id),
        buyerUserId: Number(order.buyer_user_id),
        reference: `REV-${order.id}-${cleanProviderRef || Date.now()}`,
        providerReference: cleanProviderRef || null,
        method: String(order.payment_method || 'paynow'),
        expectedAmountUsd: expectedUsd,
        receivedAmountUsd: input.receivedAmountUsd,
        currency: cleanCurrency,
        status: 'reversed',
        reason: `Payment reversed (${input.source}); order and payout frozen for staff review.`,
        rawStatus: input.rawStatus,
      });
      await tx.execute(sql`
        UPDATE marketplace_orders
        SET payout_frozen = true,
            needs_staff_review = true,
            freeze_reason = 'Payment reversal reported by provider — staff review required.'
        WHERE id = ${order.id}
      `);
      await tx.execute(sql`
        UPDATE escrow_holds
        SET status = CASE WHEN status = 'held' THEN 'frozen' ELSE status END,
            frozen_reason = 'Payment reversal reported by provider — staff review required.',
            updated_at = now()
        WHERE order_id = ${order.id}
      `);
      await recordAuditEvent(tx, {
        actorRole: 'system',
        action: 'payment.reversed_freeze',
        entityType: 'marketplace_order',
        entityId: order.id,
        reference: input.reference,
        details: { providerReference: cleanProviderRef || null, source: input.source, receivedAmountUsd: input.receivedAmountUsd, currency: cleanCurrency },
      });
      return { matched: true, attemptStatus: 'reversed', orderStatus: order.status, frozen: true };
    }

    // Currency or exact USD cent mismatch: freeze & flag staff review
    if (classified === 'paid') {
      if (cleanCurrency !== 'USD' || input.receivedAmountUsd === null || !verifyExactUsdAmount(input.receivedAmountUsd, expectedUsd)) {
        const mismatchReason =
          cleanCurrency !== 'USD'
            ? `Unsupported currency ${cleanCurrency}; launch accepts USD only.`
            : `Amount mismatch: expected $${expectedUsd.toFixed(2)} USD, received $${Number(input.receivedAmountUsd ?? 0).toFixed(2)} USD.`;
        await recordPaymentAttempt(tx, {
          orderId: Number(order.id),
          buyerUserId: Number(order.buyer_user_id),
          reference: `MIS-${order.id}-${cleanProviderRef || Date.now()}`,
          providerReference: cleanProviderRef || null,
          method: String(order.payment_method || 'paynow'),
          expectedAmountUsd: expectedUsd,
          receivedAmountUsd: input.receivedAmountUsd,
          currency: cleanCurrency,
          status: 'amount_mismatch',
          reason: mismatchReason,
          rawStatus: input.rawStatus,
        });
        await tx.execute(sql`
          UPDATE marketplace_orders
          SET payout_frozen = true,
              needs_staff_review = true,
              freeze_reason = ${mismatchReason}
          WHERE id = ${order.id}
        `);
        await recordAuditEvent(tx, {
          actorRole: 'system',
          action: 'payment.amount_mismatch_freeze',
          entityType: 'marketplace_order',
          entityId: order.id,
          reference: input.reference,
          details: { expectedUsd, receivedAmountUsd: input.receivedAmountUsd, currency: cleanCurrency, source: input.source },
        });
        return { matched: true, attemptStatus: 'amount_mismatch', orderStatus: order.status, frozen: true };
      }

      // Already paid: detect if a DIFFERENT provider reference paid the same order twice
      if (order.status === 'paid' || ['preparing', 'ready_for_pickup', 'picked_up', 'on_the_way', 'delivered'].includes(order.status)) {
        if (cleanProviderRef && order.provider_reference && String(order.provider_reference) !== cleanProviderRef) {
          const reason = `Second payment (${cleanProviderRef}) received for already-paid order #${order.id}. Hold for staff refund review.`;
          await recordPaymentAttempt(tx, {
            orderId: Number(order.id),
            buyerUserId: Number(order.buyer_user_id),
            reference: `OVER-${order.id}-${cleanProviderRef}`,
            providerReference: cleanProviderRef,
            method: String(order.payment_method || 'paynow'),
            expectedAmountUsd: expectedUsd,
            receivedAmountUsd: input.receivedAmountUsd,
            currency: 'USD',
            status: 'amount_mismatch',
            reason,
            rawStatus: input.rawStatus,
          });
          await tx.execute(sql`
            UPDATE marketplace_orders
            SET needs_staff_review = true,
                payout_frozen = true,
                freeze_reason = ${reason}
            WHERE id = ${order.id}
          `);
          await tx.execute(sql`
            UPDATE escrow_holds
            SET status = CASE WHEN status = 'held' THEN 'frozen' ELSE status END,
                frozen_reason = ${reason},
                updated_at = now()
            WHERE order_id = ${order.id}
          `);
          return { matched: true, attemptStatus: 'amount_mismatch', orderStatus: order.status, frozen: true, flaggedForRefund: true };
        }
        return { matched: true, attemptStatus: 'paid', orderStatus: order.status, duplicate: true };
      }

      // Late payment after expiry or cancellation: NEVER fulfil — flag for refund!
      if (order.status === 'expired' || order.status === 'cancelled' || order.status === 'refund_flagged') {
        const reason = 'Late payment received after order expired or was cancelled. Never fulfil; staff refund review required.';
        await recordPaymentAttempt(tx, {
          orderId: Number(order.id),
          buyerUserId: Number(order.buyer_user_id),
          reference: `LATE-${order.id}-${cleanProviderRef || Date.now()}`,
          providerReference: cleanProviderRef || null,
          method: String(order.payment_method || 'paynow'),
          expectedAmountUsd: expectedUsd,
          receivedAmountUsd: input.receivedAmountUsd,
          currency: 'USD',
          status: 'paid',
          reason,
          rawStatus: input.rawStatus,
        });
        await tx.execute(sql`
          UPDATE marketplace_orders
          SET status = 'refund_flagged',
              provider_reference = COALESCE(provider_reference, ${cleanProviderRef || null}),
              payout_frozen = true,
              needs_staff_review = true,
              freeze_reason = ${reason},
              refund_flagged_at = COALESCE(refund_flagged_at, now())
          WHERE id = ${order.id}
        `);
        await recordDoubleEntry(tx, {
          userId: Number(order.buyer_user_id),
          reference: input.reference,
          creditEntryType: 'marketplace_late_payment_hold',
          debitEntryType: 'marketplace_payment_clearing',
          amountUsd: expectedUsd,
          description: `Late payment held for refund on order #${order.id}`,
          metadata: { orderId: order.id, providerReference: cleanProviderRef || null, source: input.source },
        });
        return { matched: true, attemptStatus: 'paid', orderStatus: 'refund_flagged', frozen: true, flaggedForRefund: true };
      }

      // Happy path: awaiting_payment -> paid
      await recordPaymentAttempt(tx, {
        orderId: Number(order.id),
        buyerUserId: Number(order.buyer_user_id),
        reference: `PAID-${order.id}-${cleanProviderRef || input.reference}`,
        providerReference: cleanProviderRef || null,
        method: String(order.payment_method || 'paynow'),
        expectedAmountUsd: expectedUsd,
        receivedAmountUsd: input.receivedAmountUsd,
        currency: 'USD',
        status: 'paid',
        reason: `Server-verified payment (${input.source}).`,
        rawStatus: input.rawStatus,
      });
      await tx.execute(sql`
        UPDATE marketplace_orders
        SET status = 'paid',
            paid_at = now(),
            provider_reference = COALESCE(provider_reference, ${cleanProviderRef || null})
        WHERE id = ${order.id}
      `);
      await recordDoubleEntry(tx, {
        userId: Number(order.buyer_user_id),
        reference: input.reference,
        creditEntryType: 'marketplace_escrow_hold',
        debitEntryType: 'marketplace_payment_clearing',
        amountUsd: expectedUsd,
        description: `Verified Paynow payment held for order #${order.id}`,
        metadata: {
          orderId: order.id,
          providerReference: cleanProviderRef || null,
          source: input.source,
          currency: 'USD',
        },
      });
      await createOrGetEscrowHoldTx(tx, order);
      await recordAuditEvent(tx, {
        actorUserId: Number(order.buyer_user_id),
        actorRole: 'system',
        action: 'payment.verified_paid',
        entityType: 'marketplace_order',
        entityId: order.id,
        reference: input.reference,
        details: { providerReference: cleanProviderRef || null, source: input.source, amountUsd: expectedUsd },
      });
      return { matched: true, attemptStatus: 'paid', orderStatus: 'paid' };
    }

    // Non-final statuses: failed | delayed | pending
    const attStatus: PaymentAttemptStatus =
      classified === 'failed' ? 'failed' : classified === 'delayed' ? 'delayed' : 'pending';
    await recordPaymentAttempt(tx, {
      orderId: Number(order.id),
      buyerUserId: Number(order.buyer_user_id),
      reference: `${attStatus.toUpperCase()}-${order.id}-${Date.now()}`,
      providerReference: cleanProviderRef || null,
      method: String(order.payment_method || 'paynow'),
      expectedAmountUsd: expectedUsd,
      receivedAmountUsd: input.receivedAmountUsd,
      currency: cleanCurrency,
      status: attStatus,
      reason: `Provider reported ${input.rawStatus || attStatus} (${input.source}).`,
      rawStatus: input.rawStatus,
    });
    return { matched: true, attemptStatus: attStatus, orderStatus: order.status };
  });
}

async function fetchAndVerifyPollUrl(pollUrlRaw: string): Promise<
  | { ok: true; data: Record<string, string> }
  | { ok: false; error: string }
> {
  const safeUrl = parseSafePaynowPollUrl(pollUrlRaw);
  if (!safeUrl) return { ok: false, error: 'Missing or unsafe Paynow poll URL.' };
  if (!env.PAYNOW_INTEGRATION_KEY) return { ok: false, error: 'Paynow integration key not configured.' };
  try {
    const resp = await fetch(safeUrl.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(15000),
    });
    const data = parsePaynowFormResponse(await resp.text());
    if (!verifyPaynowSignature(data, env.PAYNOW_INTEGRATION_KEY)) {
      return { ok: false, error: 'Paynow poll signature check failed.' };
    }
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not reach Paynow to verify payment.' };
  }
}

export async function pollMarketplaceOrderPayment(orderId: number, actorUserId: number, isAdmin: boolean) {
  const res = await db.execute(sql`SELECT * FROM marketplace_orders WHERE id = ${orderId} LIMIT 1`);
  const order = res.rows?.[0] as any;
  if (!order) return { ok: false as const, status: 404, error: 'Order not found.' };
  if (!isAdmin && Number(order.buyer_user_id) !== actorUserId && Number(order.seller_user_id) !== actorUserId) {
    return { ok: false as const, status: 403, error: 'Not authorized to verify this order.' };
  }
  if (!order.poll_url) {
    return {
      ok: true as const,
      verified: order.status === 'paid',
      orderStatus: order.status,
      attemptStatus: order.status === 'paid' ? 'paid' : 'pending',
      message: 'No active Paynow prompt URL yet.',
    };
  }
  const polled = await fetchAndVerifyPollUrl(String(order.poll_url));
  if (!polled.ok) {
    return { ok: false as const, status: 502, error: polled.error };
  }
  const outcome = await applyMarketplacePaymentVerification({
    reference: String(order.payment_ref || ''),
    providerReference: polled.data.paynowreference,
    rawStatus: polled.data.status || 'pending',
    receivedAmountUsd: polled.data.amount !== undefined ? Number(polled.data.amount) : null,
    currency: polled.data.currency || 'USD',
    source: 'poll',
  });
  return {
    ok: true as const,
    verified: outcome.attemptStatus === 'paid' && outcome.orderStatus === 'paid',
    ...outcome,
  };
}

/**
 * Expires awaiting_payment orders older than 30 minutes.
 * Rechecks Paynow status BEFORE restoring stock!
 */
export async function expireUnpaidMarketplaceOrders(): Promise<{
  checked: number;
  expired: number;
  recoveredPaid: number;
  flaggedRefund: number;
  deferredGatewayCheck: number;
}> {
  const staleRes = await db.execute(sql`
    SELECT * FROM marketplace_orders
    WHERE status = 'awaiting_payment'
      AND (
        (expires_at IS NOT NULL AND expires_at <= now())
        OR (expires_at IS NULL AND created_at <= now() - make_interval(mins => ${ORDER_RESERVATION_MINUTES}))
      )
    ORDER BY created_at ASC
    LIMIT 50
  `);
  const rows = (staleRes.rows || []) as any[];
  let expired = 0;
  let recoveredPaid = 0;
  let flaggedRefund = 0;
  let deferredGatewayCheck = 0;

  for (const order of rows) {
    if (order.poll_url) {
      const polled = await fetchAndVerifyPollUrl(String(order.poll_url));
      if (!polled.ok) {
        // Never restore stock if we couldn't recheck Paynow status!
        deferredGatewayCheck += 1;
        continue;
      }
      const classified = classifyPaynowStatus(polled.data.status);
      if (classified === 'paid' || classified === 'reversed') {
        const outcome = await applyMarketplacePaymentVerification({
          reference: String(order.payment_ref || ''),
          providerReference: polled.data.paynowreference,
          rawStatus: polled.data.status || 'paid',
          receivedAmountUsd: polled.data.amount !== undefined ? Number(polled.data.amount) : null,
          currency: polled.data.currency || 'USD',
          source: 'expiry_recheck',
        });
        if (outcome.flaggedForRefund) flaggedRefund += 1;
        else if (outcome.orderStatus === 'paid') recoveredPaid += 1;
        continue;
      }
      if (classified === 'delayed' || classified === 'pending') {
        // Still waiting on gateway; check again next sweep before releasing stock
        deferredGatewayCheck += 1;
        continue;
      }
    }

    // Confirmed unpaid/failed/no prompt initiated -> expire and atomically restore stock
    const didExpire = await db.transaction(async (tx) => {
      const upd = await tx.execute(sql`
        UPDATE marketplace_orders
        SET status = 'expired'
        WHERE id = ${order.id} AND status = 'awaiting_payment'
        RETURNING *
      `);
      const expOrder = upd.rows?.[0] as any;
      if (!expOrder) return false;
      await restoreOrderStockTx(tx, expOrder);
      return true;
    });
    if (didExpire) expired += 1;
  }

  return { checked: rows.length, expired, recoveredPaid, flaggedRefund, deferredGatewayCheck };
}

/**
 * Maker-checker step 1: staff prepares confirmation from merchant record (never marks paid yet).
 */
export async function prepareManualPaymentClaim(input: {
  orderId: number;
  staffUserId: number;
  providerReference: string;
  amountUsd: number;
  evidenceNote: string;
}): Promise<{ ok: true; claim: any } | { ok: false; status: number; error: string }> {
  const cleanProvRef = String(input.providerReference || '').trim().slice(0, 120);
  const cleanNote = String(input.evidenceNote || '').trim().slice(0, 500);
  const amountUsd = roundMoneyUsd(Number(input.amountUsd));
  if (cleanProvRef.length < 4) {
    return { ok: false, status: 400, error: 'Merchant payment reference is required.' };
  }
  if (cleanNote.length < 8) {
    return { ok: false, status: 400, error: 'Evidence note is required (min 8 characters).' };
  }
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    return { ok: false, status: 400, error: 'Amount must be greater than $0.00 USD.' };
  }

  const orderRes = await db.execute(sql`SELECT * FROM marketplace_orders WHERE id = ${input.orderId} LIMIT 1`);
  const order = orderRes.rows?.[0] as any;
  if (!order) return { ok: false, status: 404, error: 'Order not found.' };

  try {
    const claimRef = createFinancialReference('MANPAY');
    const ins = await db.execute(sql`
      INSERT INTO manual_payment_claims (
        reference, order_id, provider_reference, amount_usd, currency,
        evidence_note, prepared_by_user_id, status
      ) VALUES (
        ${claimRef}, ${input.orderId}, ${cleanProvRef}, ${amountUsd}, 'USD',
        ${cleanNote}, ${input.staffUserId}, 'pending_approval'
      )
      RETURNING *
    `);
    return { ok: true, claim: ins.rows?.[0] };
  } catch (err: any) {
    const code = err?.code || err?.cause?.code;
    if (code === '23505') {
      return { ok: false, status: 409, error: 'That merchant payment reference has already been submitted.' };
    }
    throw err;
  }
}

/**
 * Maker-checker step 2: DIFFERENT staff approves or rejects manual merchant payment claim.
 */
export async function decideManualPaymentClaim(input: {
  claimId: number;
  approverUserId: number;
  decision: 'approve' | 'reject';
  rejectionReason?: string;
}): Promise<{ ok: true; claim: any; orderStatus?: string } | { ok: false; status: number; error: string }> {
  return db.transaction(async (tx) => {
    const cr = await tx.execute(
      sql`SELECT * FROM manual_payment_claims WHERE id = ${input.claimId} FOR UPDATE`
    );
    const claim = cr.rows?.[0] as any;
    if (!claim) return { ok: false, status: 404, error: 'Manual payment claim not found.' };
    if (claim.status !== 'pending_approval') {
      return { ok: false, status: 409, error: `Claim already ${claim.status}.` };
    }
    if (Number(claim.prepared_by_user_id) === input.approverUserId) {
      return {
        ok: false,
        status: 403,
        error: 'Self-approval is forbidden. A second staff member must approve this merchant payment record.',
      };
    }

    if (input.decision === 'reject') {
      const upd = await tx.execute(sql`
        UPDATE manual_payment_claims
        SET status = 'rejected',
            approved_by_user_id = ${input.approverUserId},
            rejection_reason = ${String(input.rejectionReason || 'Rejected by reviewer').slice(0, 300)},
            decided_at = now()
        WHERE id = ${claim.id}
        RETURNING *
      `);
      return { ok: true, claim: upd.rows?.[0] };
    }

    const or = await tx.execute(sql`SELECT * FROM marketplace_orders WHERE id = ${claim.order_id} FOR UPDATE`);
    const order = or.rows?.[0] as any;
    if (!order) return { ok: false, status: 404, error: 'Order not found.' };
    if (['paid', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way', 'delivered'].includes(String(order.status))) {
      return {
        ok: false,
        status: 409,
        error: 'Order is already marked paid. Flag for refund instead of approving a duplicate payment.',
      };
    }

    const expectedUsd = roundMoneyUsd(Number(order.total_usd || 0));
    const claimUsd = roundMoneyUsd(Number(claim.amount_usd || 0));
    if (!verifyExactUsdAmount(claimUsd, expectedUsd)) {
      return {
        ok: false,
        status: 409,
        error: `Amount mismatch: claim is $${claimUsd.toFixed(2)} USD, order requires $${expectedUsd.toFixed(2)} USD.`,
      };
    }

    const isLate = order.status === 'expired' || order.status === 'cancelled';
    const nextOrderStatus = isLate ? 'refund_flagged' : 'paid';
    const freezeReason = isLate
      ? 'Manual merchant payment confirmed after expiry/cancellation — staff refund review required.'
      : '';

    await tx.execute(sql`
      UPDATE manual_payment_claims
      SET status = 'approved',
          approved_by_user_id = ${input.approverUserId},
          decided_at = now()
      WHERE id = ${claim.id}
    `);

    await tx.execute(sql`
      UPDATE marketplace_orders
      SET status = ${nextOrderStatus},
          paid_at = COALESCE(paid_at, now()),
          provider_reference = COALESCE(provider_reference, ${claim.provider_reference}),
          payout_frozen = CASE WHEN ${isLate} THEN true ELSE payout_frozen END,
          needs_staff_review = CASE WHEN ${isLate} THEN true ELSE needs_staff_review END,
          freeze_reason = CASE WHEN ${isLate} THEN ${freezeReason} ELSE freeze_reason END,
          refund_flagged_at = CASE WHEN ${isLate} THEN COALESCE(refund_flagged_at, now()) ELSE refund_flagged_at END
      WHERE id = ${order.id}
    `);

    await recordPaymentAttempt(tx, {
      orderId: Number(order.id),
      buyerUserId: Number(order.buyer_user_id),
      reference: String(claim.reference),
      providerReference: String(claim.provider_reference),
      method: 'merchant_record',
      expectedAmountUsd: expectedUsd,
      receivedAmountUsd: claimUsd,
      currency: 'USD',
      status: 'paid',
      reason: `Manual merchant record confirmed by staff #${claim.prepared_by_user_id} and approved by staff #${input.approverUserId}.`,
      rawStatus: 'manual_approved',
    });

    await recordDoubleEntry(tx, {
      userId: Number(order.buyer_user_id),
      reference: String(order.payment_ref || claim.reference),
      creditEntryType: isLate ? 'marketplace_late_payment_hold' : 'marketplace_escrow_hold',
      debitEntryType: 'marketplace_payment_clearing',
      amountUsd: claimUsd,
      description: isLate
        ? `Late manual merchant payment held for refund on order #${order.id}`
        : `Manual merchant payment verified for order #${order.id}`,
      metadata: {
        orderId: order.id,
        claimReference: claim.reference,
        providerReference: claim.provider_reference,
        preparedByUserId: claim.prepared_by_user_id,
        approvedByUserId: input.approverUserId,
        currency: 'USD',
      },
    });

    if (!isLate) {
      await createOrGetEscrowHoldTx(tx, order);
    }

    await recordAuditEvent(tx, {
      actorUserId: input.approverUserId,
      actorRole: 'admin',
      action: isLate ? 'payment.manual_approved_late_refund_flag' : 'payment.manual_approved',
      entityType: 'marketplace_order',
      entityId: order.id,
      reference: String(claim.reference),
      details: {
        providerReference: claim.provider_reference,
        preparedByUserId: claim.prepared_by_user_id,
        approvedByUserId: input.approverUserId,
        amountUsd: claimUsd,
      },
    });

    const updatedClaim = await tx.execute(sql`SELECT * FROM manual_payment_claims WHERE id = ${claim.id}`);
    return { ok: true, claim: updatedClaim.rows?.[0], orderStatus: nextOrderStatus };
  });
}

let expiryTimer: NodeJS.Timeout | null = null;
export function startOrderExpiryJob(intervalMs = 2 * 60 * 1000): void {
  if (expiryTimer) return;
  const run = async () => {
    try {
      const summary = await expireUnpaidMarketplaceOrders();
      if (summary.expired > 0 || summary.recoveredPaid > 0 || summary.flaggedRefund > 0) {
        console.log('[Orders] Expiry sweep:', summary);
      }
    } catch (err) {
      console.warn('[Orders] Expiry sweep skipped:', (err as Error)?.message || err);
    }
  };
  expiryTimer = setInterval(() => void run(), Math.max(60_000, intervalMs));
  if (typeof expiryTimer.unref === 'function') expiryTimer.unref();
}
