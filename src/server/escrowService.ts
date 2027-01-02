import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { getSessionSecret } from '../lib/session.ts';
import { createFinancialReference, recordDoubleEntry } from './ledger.ts';
import { roundMoneyUsd } from './paynow.ts';
import { recordAuditEvent } from './auditLogService.ts';

export const ESCROW_INSPECTION_HOURS = 48;
export const PICKUP_CODE_TTL_HOURS = 72;
export const DELIVERY_CODE_TTL_HOURS = 168;
export const MAX_CODE_ATTEMPTS = 5;

export type HandoverCodeType = 'pickup' | 'delivery';
export type EscrowStatus = 'held' | 'released' | 'frozen' | 'refund_pending' | 'refunded';
export type DisputeResolution = 'release_to_seller' | 'refund_buyer' | 'keep_frozen';

function deriveKey(purpose: string): Buffer {
  const base = (process.env.ESCROW_CODE_SECRET || '').trim() || getSessionSecret();
  return crypto.createHash('sha256').update(`${purpose}:${base}`, 'utf8').digest();
}

export function generateSixDigitCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function normalizeSixDigitCode(raw: unknown): string {
  return String(raw ?? '').replace(/\s+/g, '').trim();
}

export function hashHandoverCode(orderId: number, codeType: HandoverCodeType, salt: string, code: string): string {
  const key = deriveKey('vusani-escrow-hmac-v1');
  return crypto
    .createHmac('sha256', key)
    .update(`${orderId}:${codeType}:${salt}:${code}`, 'utf8')
    .digest('hex');
}

export function verifyHandoverCodeHash(
  orderId: number,
  codeType: HandoverCodeType,
  salt: string,
  expectedHashHex: string,
  candidateCode: string
): boolean {
  if (!/^\d{6}$/.test(candidateCode) || !/^[0-9a-f]{64}$/i.test(expectedHashHex)) {
    return false;
  }
  const actualHex = hashHandoverCode(orderId, codeType, salt, candidateCode);
  const actualBuf = Buffer.from(actualHex, 'hex');
  const expectedBuf = Buffer.from(expectedHashHex, 'hex');
  return actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Encrypts an active handover code with AES-256-GCM solely so the intended holder
 * (seller for pickup, buyer for delivery) can view their active code without storing plaintext in Postgres.
 * Ciphertext is wiped immediately when the code is verified, invalidated, or locked out.
 */
export function encryptHandoverCode(code: string): string {
  const key = deriveKey('vusani-escrow-enc-v1');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(code, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

export function decryptHandoverCode(ciphertext: string): string | null {
  try {
    const parts = String(ciphertext || '').split(':');
    if (parts.length !== 3) return null;
    const [ivHex, tagHex, dataHex] = parts;
    const key = deriveKey('vusani-escrow-enc-v1');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const dec = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
    const code = dec.toString('utf8');
    return /^\d{6}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

async function createCodeRowTx(
  tx: any,
  input: {
    orderId: number;
    escrowHoldId: number;
    codeType: HandoverCodeType;
    holderUserId: number;
  }
) {
  // Invalidate any prior active code of the same type for this order
  await tx.execute(sql`
    UPDATE order_handover_codes
    SET invalidated_at = now(),
        code_ciphertext = ''
    WHERE order_id = ${input.orderId}
      AND code_type = ${input.codeType}
      AND consumed_at IS NULL
      AND invalidated_at IS NULL
  `);

  const plainCode = generateSixDigitCode();
  const salt = crypto.randomBytes(16).toString('hex');
  const codeHash = hashHandoverCode(input.orderId, input.codeType, salt, plainCode);
  const ciphertext = encryptHandoverCode(plainCode);
  const ttlHours = input.codeType === 'pickup' ? PICKUP_CODE_TTL_HOURS : DELIVERY_CODE_TTL_HOURS;

  const ins = await tx.execute(sql`
    INSERT INTO order_handover_codes (
      order_id, escrow_hold_id, code_type, holder_user_id,
      code_salt, code_hash, code_ciphertext, attempts, max_attempts, expires_at
    ) VALUES (
      ${input.orderId}, ${input.escrowHoldId}, ${input.codeType}, ${input.holderUserId},
      ${salt}, ${codeHash}, ${ciphertext}, 0, ${MAX_CODE_ATTEMPTS},
      now() + make_interval(hours => ${ttlHours})
    )
    RETURNING id, order_id, escrow_hold_id, code_type, holder_user_id, attempts, max_attempts, expires_at, created_at
  `);

  return { row: ins.rows?.[0] as any, plainCode };
}

/**
 * Creates an escrow hold (USD only) and initial seller pickup + buyer delivery codes idempotently
 * inside the same transaction that confirms payment.
 */
export async function createOrGetEscrowHoldTx(tx: any, order: any) {
  const orderId = Number(order.id);
  const existing = await tx.execute(sql`SELECT * FROM escrow_holds WHERE order_id = ${orderId} LIMIT 1`);
  if (existing.rows?.length) {
    return existing.rows[0] as any;
  }

  const currency = String(order.currency || 'USD').toUpperCase();
  if (currency !== 'USD') {
    throw new Error('Escrow launch supports USD only.');
  }

  const buyerUserId = Number(order.buyer_user_id ?? order.buyerUserId);
  const sellerUserId = Number(order.seller_user_id ?? order.sellerUserId);
  const amountUsd = roundMoneyUsd(Math.max(0, Number(order.amount_usd ?? order.amountUsd ?? 0)));
  const deliveryFeeUsd = roundMoneyUsd(Math.max(0, Number(order.delivery_fee_usd ?? order.deliveryFeeUsd ?? 0)));
  const sellerDeliveryBonusUsd = roundMoneyUsd(
    Math.max(0, Number(order.seller_delivery_bonus_usd ?? order.sellerDeliveryBonusUsd ?? 0))
  );
  const vusaniDeliveryKeepUsd = roundMoneyUsd(
    Math.max(0, Number(order.vusani_delivery_keep_usd ?? order.vusaniDeliveryKeepUsd ?? 0))
  );
  const totalUsd = roundMoneyUsd(Math.max(0, Number(order.total_usd ?? order.totalUsd ?? 0)));
  const reference = createFinancialReference('ESC');

  const ins = await tx.execute(sql`
    INSERT INTO escrow_holds (
      order_id, buyer_user_id, seller_user_id, reference, currency,
      amount_usd, delivery_fee_usd, seller_delivery_bonus_usd, vusani_delivery_keep_usd, total_usd, status
    ) VALUES (
      ${orderId}, ${buyerUserId}, ${sellerUserId}, ${reference}, 'USD',
      ${amountUsd}, ${deliveryFeeUsd}, ${sellerDeliveryBonusUsd}, ${vusaniDeliveryKeepUsd}, ${totalUsd}, 'held'
    )
    ON CONFLICT (order_id) DO NOTHING
    RETURNING *
  `);
  const hold = (ins.rows?.[0] ||
    (await tx.execute(sql`SELECT * FROM escrow_holds WHERE order_id = ${orderId} LIMIT 1`)).rows?.[0]) as any;

  if (hold) {
    // Issue initial pickup code (holder: seller) and delivery code (holder: buyer) if missing
    const activeCodes = await tx.execute(sql`
      SELECT code_type FROM order_handover_codes
      WHERE order_id = ${orderId} AND consumed_at IS NULL AND invalidated_at IS NULL
    `);
    const types = new Set((activeCodes.rows || []).map((r: any) => String(r.code_type)));
    if (!types.has('pickup') && !hold.pickup_verified_at) {
      await createCodeRowTx(tx, { orderId, escrowHoldId: Number(hold.id), codeType: 'pickup', holderUserId: sellerUserId });
    }
    if (!types.has('delivery') && !hold.delivery_verified_at) {
      await createCodeRowTx(tx, { orderId, escrowHoldId: Number(hold.id), codeType: 'delivery', holderUserId: buyerUserId });
    }
  }

  return hold;
}

/**
 * Releases held escrow atomically into seller_payout_payable (idempotent balanced double-entry).
 * Never releases if frozen, open dispute exists, delivery wasn't confirmed, or already released.
 */
export async function releaseEscrowTx(
  tx: any,
  escrowHoldId: number,
  reason: string
): Promise<{ ok: true; hold: any; alreadyReleased?: boolean } | { ok: false; status: number; error: string }> {
  const hr = await tx.execute(sql`SELECT * FROM escrow_holds WHERE id = ${escrowHoldId} FOR UPDATE`);
  const hold = hr.rows?.[0] as any;
  if (!hold) return { ok: false, status: 404, error: 'Escrow hold not found.' };
  if (hold.status === 'released') return { ok: true, hold, alreadyReleased: true };
  if (hold.status === 'frozen') {
    return { ok: false, status: 409, error: 'Escrow is frozen pending review or dispute resolution.' };
  }
  if (hold.status === 'refund_pending' || hold.status === 'refunded') {
    return { ok: false, status: 409, error: 'Escrow is marked for refund and cannot be released to seller.' };
  }

  const ordRes = await tx.execute(sql`SELECT * FROM marketplace_orders WHERE id = ${hold.order_id} FOR UPDATE`);
  const order = ordRes.rows?.[0] as any;
  if (!order) return { ok: false, status: 404, error: 'Order not found.' };
  if (order.payout_frozen || order.needs_staff_review) {
    return { ok: false, status: 409, error: 'Order payout is frozen pending staff review.' };
  }
  if (!hold.delivery_verified_at && !hold.buyer_confirmed_at) {
    return { ok: false, status: 409, error: 'Delivery must be verified before releasing escrow.' };
  }

  const openDisputes = await tx.execute(
    sql`SELECT id FROM marketplace_disputes WHERE order_id = ${hold.order_id} AND status = 'open' LIMIT 1`
  );
  if (openDisputes.rows?.length) {
    return { ok: false, status: 409, error: 'Escrow cannot be released while a dispute is open.' };
  }

  const releaseRef = createFinancialReference('ESCREL');
  const sellerPayableUsd = roundMoneyUsd(Number(hold.amount_usd || 0) + Number(hold.seller_delivery_bonus_usd || 0));

  const upd = await tx.execute(sql`
    UPDATE escrow_holds
    SET status = 'released',
        released_at = now(),
        release_reference = ${releaseRef},
        updated_at = now()
    WHERE id = ${hold.id} AND status = 'held'
    RETURNING *
  `);
  const releasedHold = upd.rows?.[0] as any;
  if (!releasedHold) return { ok: false, status: 409, error: 'Escrow status changed concurrently.' };

  if (sellerPayableUsd > 0) {
    await recordDoubleEntry(tx, {
      userId: Number(hold.seller_user_id),
      counterpartyUserId: Number(hold.buyer_user_id),
      reference: releaseRef,
      creditEntryType: 'seller_payout_payable',
      debitEntryType: 'marketplace_escrow_hold',
      amountUsd: sellerPayableUsd,
      description: `Escrow released for order #${hold.order_id} (${reason})`,
      metadata: {
        orderId: hold.order_id,
        escrowReference: hold.reference,
        productAmountUsd: roundMoneyUsd(Number(hold.amount_usd || 0)),
        sellerDeliveryBonusUsd: roundMoneyUsd(Number(hold.seller_delivery_bonus_usd || 0)),
        vusaniDeliveryKeepUsd: roundMoneyUsd(Number(hold.vusani_delivery_keep_usd || 0)),
        reason,
        currency: 'USD',
      },
    });
  }

  await recordAuditEvent(tx, {
    actorRole: 'system',
    action: 'escrow.released',
    entityType: 'escrow_hold',
    entityId: hold.id,
    reference: releaseRef,
    details: { orderId: hold.order_id, sellerPayableUsd, reason },
  });

  return { ok: true, hold: releasedHold };
}

/**
 * Returns escrow & handover code status strictly scoped by caller role:
 * - Seller sees ONLY their active pickup code (never delivery code).
 * - Buyer sees ONLY their active delivery code (never pickup code).
 * - Admin sees metadata/status ONLY (never plaintext handover codes).
 */
export async function getOrderEscrowSummary(orderId: number, actorUserId: number, isAdmin: boolean) {
  const ordRes = await db.execute(sql`SELECT * FROM marketplace_orders WHERE id = ${orderId} LIMIT 1`);
  const order = ordRes.rows?.[0] as any;
  if (!order) return { ok: false as const, status: 404, error: 'Order not found.' };

  const isBuyer = Number(order.buyer_user_id) === actorUserId;
  const isSeller = Number(order.seller_user_id) === actorUserId;
  if (!isAdmin && !isBuyer && !isSeller) {
    return { ok: false as const, status: 403, error: 'Not authorized to view escrow details.' };
  }

  let holdRes = await db.execute(sql`SELECT * FROM escrow_holds WHERE order_id = ${orderId} LIMIT 1`);
  let hold = holdRes.rows?.[0] as any;

  // Lazily create escrow hold for already-paid orders placed prior to Step 2
  const paidStatuses = ['paid', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way', 'delivered'];
  if (!hold && paidStatuses.includes(String(order.status))) {
    hold = await db.transaction((tx) => createOrGetEscrowHoldTx(tx, order));
  }

  if (!hold) {
    return {
      ok: true as const,
      escrow: null,
      orderStatus: order.status,
      pickupCode: null,
      deliveryCode: null,
      dispute: null,
    };
  }

  const codesRes = await db.execute(sql`
    SELECT id, code_type, holder_user_id, code_ciphertext, attempts, max_attempts,
           expires_at, locked_at, consumed_at, invalidated_at, created_at
    FROM order_handover_codes
    WHERE order_id = ${orderId} AND invalidated_at IS NULL
    ORDER BY created_at DESC
  `);
  const codes = (codesRes.rows || []) as any[];
  const pickupRow = codes.find((c) => c.code_type === 'pickup');
  const deliveryRow = codes.find((c) => c.code_type === 'delivery');

  const pickupPlain =
    isSeller && pickupRow && !pickupRow.consumed_at && !pickupRow.locked_at && pickupRow.code_ciphertext
      ? decryptHandoverCode(String(pickupRow.code_ciphertext))
      : null;
  const deliveryPlain =
    isBuyer && deliveryRow && !deliveryRow.consumed_at && !deliveryRow.locked_at && deliveryRow.code_ciphertext
      ? decryptHandoverCode(String(deliveryRow.code_ciphertext))
      : null;

  const disputeRes = await db.execute(sql`
    SELECT id, reference, opened_by_user_id, reason, evidence_note, status, resolution_note, created_at, resolved_at
    FROM marketplace_disputes
    WHERE order_id = ${orderId}
    ORDER BY created_at DESC
    LIMIT 1
  `);

  return {
    ok: true as const,
    orderStatus: order.status,
    escrow: {
      id: hold.id,
      reference: hold.reference,
      currency: hold.currency,
      amountUsd: roundMoneyUsd(Number(hold.amount_usd || 0)),
      deliveryFeeUsd: roundMoneyUsd(Number(hold.delivery_fee_usd || 0)),
      sellerDeliveryBonusUsd: roundMoneyUsd(Number(hold.seller_delivery_bonus_usd || 0)),
      vusaniDeliveryKeepUsd: roundMoneyUsd(Number(hold.vusani_delivery_keep_usd || 0)),
      totalUsd: roundMoneyUsd(Number(hold.total_usd || 0)),
      status: hold.status,
      pickupVerifiedAt: hold.pickup_verified_at,
      deliveryVerifiedAt: hold.delivery_verified_at,
      buyerConfirmedAt: hold.buyer_confirmed_at,
      inspectionEndsAt: hold.inspection_ends_at,
      releasedAt: hold.released_at,
      frozenReason: hold.frozen_reason || '',
      payoutFrozen: Boolean(order.payout_frozen),
      needsStaffReview: Boolean(order.needs_staff_review),
    },
    pickupCode: pickupRow
      ? {
          code: pickupPlain, // ONLY populated for the seller
          attempts: Number(pickupRow.attempts || 0),
          maxAttempts: Number(pickupRow.max_attempts || MAX_CODE_ATTEMPTS),
          expiresAt: pickupRow.expires_at,
          locked: Boolean(pickupRow.locked_at),
          verified: Boolean(pickupRow.consumed_at),
        }
      : null,
    deliveryCode: deliveryRow
      ? {
          code: deliveryPlain, // ONLY populated for the buyer
          attempts: Number(deliveryRow.attempts || 0),
          maxAttempts: Number(deliveryRow.max_attempts || MAX_CODE_ATTEMPTS),
          expiresAt: deliveryRow.expires_at,
          locked: Boolean(deliveryRow.locked_at),
          verified: Boolean(deliveryRow.consumed_at),
        }
      : null,
    dispute: disputeRes.rows?.[0] || null,
  };
}

/**
 * Issues or rotates a 6-digit handover code.
 * Seller or admin may reissue pickup code; buyer or admin may reissue delivery code.
 * Plaintext code is returned only to the holder (never to admin reissuing on someone else's behalf).
 */
export async function issueHandoverCode(input: {
  orderId: number;
  actorUserId: number;
  isAdmin: boolean;
  codeType: HandoverCodeType;
}) {
  return db.transaction(async (tx) => {
    const ordRes = await tx.execute(sql`SELECT * FROM marketplace_orders WHERE id = ${input.orderId} FOR UPDATE`);
    const order = ordRes.rows?.[0] as any;
    if (!order) return { ok: false as const, status: 404, error: 'Order not found.' };

    const isBuyer = Number(order.buyer_user_id) === input.actorUserId;
    const isSeller = Number(order.seller_user_id) === input.actorUserId;
    const allowedHolder = input.codeType === 'pickup' ? isSeller : isBuyer;
    if (!allowedHolder && !input.isAdmin) {
      return { ok: false as const, status: 403, error: `Only the ${input.codeType === 'pickup' ? 'seller' : 'buyer'} or admin can reissue this code.` };
    }

    if (['awaiting_payment', 'expired', 'cancelled', 'refund_flagged'].includes(String(order.status))) {
      return { ok: false as const, status: 409, error: 'Handover codes are only active for paid orders.' };
    }

    const hold = await createOrGetEscrowHoldTx(tx, order);
    if (input.codeType === 'pickup' && hold.pickup_verified_at) {
      return { ok: false as const, status: 409, error: 'Pickup has already been verified.' };
    }
    if (input.codeType === 'delivery' && hold.delivery_verified_at) {
      return { ok: false as const, status: 409, error: 'Delivery has already been verified.' };
    }

    const holderUserId = Number(input.codeType === 'pickup' ? order.seller_user_id : order.buyer_user_id);
    const created = await createCodeRowTx(tx, {
      orderId: input.orderId,
      escrowHoldId: Number(hold.id),
      codeType: input.codeType,
      holderUserId,
    });

    return {
      ok: true as const,
      codeType: input.codeType,
      code: allowedHolder ? created.plainCode : null,
      expiresAt: created.row.expires_at,
      maxAttempts: MAX_CODE_ATTEMPTS,
    };
  });
}

async function verifyHandoverCodeTx(input: {
  orderId: number;
  verifierUserId: number;
  codeType: HandoverCodeType;
  rawCode: unknown;
}) {
  const code = normalizeSixDigitCode(input.rawCode);
  if (!/^\d{6}$/.test(code)) {
    return { ok: false as const, status: 400, error: 'Enter the 6-digit confirmation code.' };
  }

  return db.transaction(async (tx) => {
    const ordRes = await tx.execute(sql`SELECT * FROM marketplace_orders WHERE id = ${input.orderId} FOR UPDATE`);
    const order = ordRes.rows?.[0] as any;
    if (!order) return { ok: false as const, status: 404, error: 'Order not found.' };

    // Prevent holder self-verification
    const holderId = Number(input.codeType === 'pickup' ? order.seller_user_id : order.buyer_user_id);
    if (input.verifierUserId === holderId) {
      return {
        ok: false as const,
        status: 403,
        error: `Self-verification is forbidden. Vusani rider or staff must enter the ${input.codeType} code.`,
      };
    }

    if (['awaiting_payment', 'expired', 'cancelled', 'refund_flagged'].includes(String(order.status))) {
      return { ok: false as const, status: 409, error: `Cannot verify ${input.codeType} when order is ${order.status}.` };
    }
    if (order.payout_frozen || order.needs_staff_review) {
      return { ok: false as const, status: 409, error: 'Order is frozen pending staff review.' };
    }

    const hold = await createOrGetEscrowHoldTx(tx, order);
    if (hold.status !== 'held') {
      return { ok: false as const, status: 409, error: `Escrow hold is currently ${hold.status}.` };
    }

    if (input.codeType === 'pickup' && hold.pickup_verified_at) {
      return { ok: false as const, status: 409, error: 'Pickup code was already verified.' };
    }
    if (input.codeType === 'delivery') {
      if (!hold.pickup_verified_at) {
        return { ok: false as const, status: 409, error: 'Pickup code must be verified before delivery.' };
      }
      if (hold.delivery_verified_at) {
        return { ok: false as const, status: 409, error: 'Delivery code was already verified.' };
      }
    }

    const cr = await tx.execute(sql`
      SELECT * FROM order_handover_codes
      WHERE order_id = ${input.orderId}
        AND code_type = ${input.codeType}
        AND invalidated_at IS NULL
      ORDER BY created_at DESC
      LIMIT 1
      FOR UPDATE
    `);
    const codeRow = cr.rows?.[0] as any;
    if (!codeRow) {
      return { ok: false as const, status: 404, error: `No active ${input.codeType} code found for this order.` };
    }
    if (codeRow.consumed_at) {
      return { ok: false as const, status: 409, error: `This ${input.codeType} code has already been used.` };
    }
    if (codeRow.locked_at) {
      return { ok: false as const, status: 423, error: `This ${input.codeType} code is locked after too many wrong attempts. Staff review required.` };
    }
    if (new Date(codeRow.expires_at).getTime() <= Date.now()) {
      return { ok: false as const, status: 410, error: `This ${input.codeType} code has expired. Issue a new code.` };
    }

    const valid = verifyHandoverCodeHash(
      input.orderId,
      input.codeType,
      String(codeRow.code_salt),
      String(codeRow.code_hash),
      code
    );

    if (!valid) {
      const nextAttempts = Number(codeRow.attempts || 0) + 1;
      const lockedNow = nextAttempts >= Number(codeRow.max_attempts || MAX_CODE_ATTEMPTS);
      await tx.execute(sql`
        UPDATE order_handover_codes
        SET attempts = ${nextAttempts},
            locked_at = CASE WHEN ${lockedNow} THEN now() ELSE locked_at END,
            code_ciphertext = CASE WHEN ${lockedNow} THEN '' ELSE code_ciphertext END
        WHERE id = ${codeRow.id}
      `);
      if (lockedNow) {
        const freezeReason = `Handover ${input.codeType} code locked after ${MAX_CODE_ATTEMPTS} failed attempts — staff review required.`;
        await tx.execute(sql`
          UPDATE marketplace_orders
          SET payout_frozen = true,
              needs_staff_review = true,
              freeze_reason = ${freezeReason}
          WHERE id = ${input.orderId}
        `);
        await tx.execute(sql`
          UPDATE escrow_holds
          SET status = 'frozen',
              frozen_reason = ${freezeReason},
              updated_at = now()
          WHERE id = ${hold.id}
        `);
        await recordAuditEvent(tx, {
          actorUserId: input.verifierUserId,
          actorRole: 'admin',
          action: 'handover.code_locked',
          entityType: 'marketplace_order',
          entityId: input.orderId,
          reference: String(hold.reference),
          details: { codeType: input.codeType, attempts: nextAttempts },
        });
        return {
          ok: false as const,
          status: 423,
          error: `Code locked after ${MAX_CODE_ATTEMPTS} wrong attempts. Order frozen for staff review.`,
          locked: true,
        };
      }
      const remaining = Number(codeRow.max_attempts || MAX_CODE_ATTEMPTS) - nextAttempts;
      return {
        ok: false as const,
        status: 400,
        error: `Incorrect ${input.codeType} code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        remainingAttempts: remaining,
      };
    }

    // Match: consume code single-use and wipe ciphertext immediately
    await tx.execute(sql`
      UPDATE order_handover_codes
      SET consumed_at = now(),
          verified_by_user_id = ${input.verifierUserId},
          code_ciphertext = ''
      WHERE id = ${codeRow.id}
    `);

    if (input.codeType === 'pickup') {
      await tx.execute(sql`
        UPDATE escrow_holds
        SET pickup_verified_at = now(),
            pickup_verified_by_user_id = ${input.verifierUserId},
            updated_at = now()
        WHERE id = ${hold.id}
      `);
      await tx.execute(sql`
        UPDATE marketplace_orders SET status = 'picked_up' WHERE id = ${input.orderId}
      `);
      await recordAuditEvent(tx, {
        actorUserId: input.verifierUserId,
        actorRole: 'admin',
        action: 'handover.pickup_verified',
        entityType: 'marketplace_order',
        entityId: input.orderId,
        reference: String(hold.reference),
        details: { escrowHoldId: hold.id },
      });
      return { ok: true as const, orderStatus: 'picked_up', escrowStatus: 'held' };
    }

    await tx.execute(sql`
      UPDATE escrow_holds
      SET delivery_verified_at = now(),
          delivery_verified_by_user_id = ${input.verifierUserId},
          inspection_ends_at = now() + make_interval(hours => ${ESCROW_INSPECTION_HOURS}),
          updated_at = now()
      WHERE id = ${hold.id}
    `);
    await tx.execute(sql`
      UPDATE marketplace_orders SET status = 'delivered' WHERE id = ${input.orderId}
    `);
    const updatedHold = (await tx.execute(sql`SELECT inspection_ends_at FROM escrow_holds WHERE id = ${hold.id}`)).rows?.[0] as any;
    await recordAuditEvent(tx, {
      actorUserId: input.verifierUserId,
      actorRole: 'admin',
      action: 'handover.delivery_verified',
      entityType: 'marketplace_order',
      entityId: input.orderId,
      reference: String(hold.reference),
      details: { escrowHoldId: hold.id, inspectionEndsAt: updatedHold?.inspection_ends_at || null },
    });
    return {
      ok: true as const,
      orderStatus: 'delivered',
      escrowStatus: 'held',
      inspectionEndsAt: updatedHold?.inspection_ends_at || null,
    };
  });
}

export async function verifyPickupCode(orderId: number, verifierUserId: number, rawCode: unknown) {
  return verifyHandoverCodeTx({ orderId, verifierUserId, codeType: 'pickup', rawCode });
}

export async function verifyDeliveryCode(orderId: number, verifierUserId: number, rawCode: unknown) {
  return verifyHandoverCodeTx({ orderId, verifierUserId, codeType: 'delivery', rawCode });
}

/**
 * Buyer explicitly confirms receipt & satisfaction in-app, ending the inspection window
 * and releasing escrow to seller_payout_payable immediately (unless disputed/frozen).
 */
export async function confirmOrderReceiptByBuyer(orderId: number, buyerUserId: number) {
  return db.transaction(async (tx) => {
    const ordRes = await tx.execute(sql`SELECT * FROM marketplace_orders WHERE id = ${orderId} FOR UPDATE`);
    const order = ordRes.rows?.[0] as any;
    if (!order) return { ok: false as const, status: 404, error: 'Order not found.' };
    if (Number(order.buyer_user_id) !== buyerUserId) {
      return { ok: false as const, status: 403, error: 'Only the buyer can confirm receipt.' };
    }
    if (!['picked_up', 'on_the_way', 'delivered'].includes(String(order.status))) {
      return { ok: false as const, status: 409, error: 'You can only confirm receipt once the order has been picked up for delivery.' };
    }

    const hold = await createOrGetEscrowHoldTx(tx, order);
    if (hold.status === 'released') {
      return { ok: true as const, alreadyReleased: true, escrowStatus: 'released', orderStatus: order.status };
    }
    if (hold.status !== 'held') {
      return { ok: false as const, status: 409, error: `Cannot release escrow while status is ${hold.status}.` };
    }

    // Consume active delivery code since buyer confirmed receipt directly
    await tx.execute(sql`
      UPDATE order_handover_codes
      SET consumed_at = COALESCE(consumed_at, now()),
          verified_by_user_id = COALESCE(verified_by_user_id, ${buyerUserId}),
          code_ciphertext = ''
      WHERE order_id = ${orderId}
        AND code_type = 'delivery'
        AND invalidated_at IS NULL
    `);

    await tx.execute(sql`
      UPDATE escrow_holds
      SET buyer_confirmed_at = COALESCE(buyer_confirmed_at, now()),
          delivery_verified_at = COALESCE(delivery_verified_at, now()),
          updated_at = now()
      WHERE id = ${hold.id}
    `);
    await tx.execute(sql`
      UPDATE marketplace_orders SET status = 'delivered' WHERE id = ${orderId}
    `);

    const release = await releaseEscrowTx(tx, Number(hold.id), 'buyer_confirmed_receipt');
    if (!release.ok) return release;
    return {
      ok: true as const,
      orderStatus: 'delivered',
      escrowStatus: 'released',
      releaseReference: release.hold.release_reference,
    };
  });
}

/**
 * Buyer opens a dispute during transit or inspection window, immediately freezing escrow & payouts.
 */
export async function openMarketplaceDispute(input: {
  orderId: number;
  buyerUserId: number;
  reason: string;
  evidenceNote?: string;
}) {
  const cleanReason = String(input.reason || '').trim().slice(0, 200);
  const cleanEvidence = String(input.evidenceNote || '').trim().slice(0, 800);
  if (cleanReason.length < 5) {
    return { ok: false as const, status: 400, error: 'Describe the issue (minimum 5 characters).' };
  }

  return db.transaction(async (tx) => {
    const ordRes = await tx.execute(sql`SELECT * FROM marketplace_orders WHERE id = ${input.orderId} FOR UPDATE`);
    const order = ordRes.rows?.[0] as any;
    if (!order) return { ok: false as const, status: 404, error: 'Order not found.' };
    if (Number(order.buyer_user_id) !== input.buyerUserId) {
      return { ok: false as const, status: 403, error: 'Only the buyer can open a dispute on this order.' };
    }
    if (!['paid', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way', 'delivered'].includes(String(order.status))) {
      return { ok: false as const, status: 409, error: 'Disputes can only be opened on paid or delivered orders.' };
    }

    const hold = await createOrGetEscrowHoldTx(tx, order);
    if (hold.status === 'released' || hold.status === 'refunded') {
      return { ok: false as const, status: 409, error: `Escrow is already ${hold.status}. Contact support for help.` };
    }

    const existing = await tx.execute(
      sql`SELECT id FROM marketplace_disputes WHERE order_id = ${input.orderId} AND status = 'open' LIMIT 1`
    );
    if (existing.rows?.length) {
      return { ok: false as const, status: 409, error: 'A dispute is already open for this order.' };
    }

    const ref = createFinancialReference('DSP');
    const ins = await tx.execute(sql`
      INSERT INTO marketplace_disputes (
        reference, order_id, escrow_hold_id, opened_by_user_id, reason, evidence_note, status
      ) VALUES (
        ${ref}, ${input.orderId}, ${hold.id}, ${input.buyerUserId}, ${cleanReason}, ${cleanEvidence}, 'open'
      )
      RETURNING *
    `);

    const freezeReason = `Open dispute ${ref}: ${cleanReason}`.slice(0, 280);
    await tx.execute(sql`
      UPDATE escrow_holds
      SET status = 'frozen',
          frozen_reason = ${freezeReason},
          updated_at = now()
      WHERE id = ${hold.id}
    `);
    await tx.execute(sql`
      UPDATE marketplace_orders
      SET payout_frozen = true,
          needs_staff_review = true,
          freeze_reason = ${freezeReason}
      WHERE id = ${input.orderId}
    `);

    await recordAuditEvent(tx, {
      actorUserId: input.buyerUserId,
      actorRole: 'buyer',
      action: 'dispute.opened',
      entityType: 'marketplace_dispute',
      entityId: String((ins.rows?.[0] as any)?.id || ref),
      reference: ref,
      details: { orderId: input.orderId, escrowHoldId: hold.id, reason: cleanReason },
    });

    return { ok: true as const, dispute: ins.rows?.[0], escrowStatus: 'frozen' };
  });
}

/**
 * Staff resolves an open dispute. Self-judging is blocked if the staff member opened the dispute.
 */
export async function resolveMarketplaceDispute(input: {
  disputeId: number;
  adminUserId: number;
  decision: DisputeResolution;
  resolutionNote: string;
}) {
  const cleanNote = String(input.resolutionNote || '').trim().slice(0, 500);
  if (cleanNote.length < 5) {
    return { ok: false as const, status: 400, error: 'Resolution note is required (min 5 characters).' };
  }

  return db.transaction(async (tx) => {
    const dr = await tx.execute(sql`SELECT * FROM marketplace_disputes WHERE id = ${input.disputeId} FOR UPDATE`);
    const dispute = dr.rows?.[0] as any;
    if (!dispute) return { ok: false as const, status: 404, error: 'Dispute not found.' };
    if (dispute.status !== 'open') {
      return { ok: false as const, status: 409, error: `Dispute already ${dispute.status}.` };
    }
    if (Number(dispute.opened_by_user_id) === input.adminUserId) {
      return { ok: false as const, status: 403, error: 'You cannot resolve a dispute you opened.' };
    }

    const ordRes = await tx.execute(sql`SELECT * FROM marketplace_orders WHERE id = ${dispute.order_id} FOR UPDATE`);
    const order = ordRes.rows?.[0] as any;
    if (!order) return { ok: false as const, status: 404, error: 'Order not found.' };
    if (Number(order.seller_user_id) === input.adminUserId) {
      return { ok: false as const, status: 403, error: 'You cannot resolve a dispute on your own sale.' };
    }

    if (input.decision === 'keep_frozen') {
      await tx.execute(sql`
        UPDATE marketplace_disputes
        SET resolution_note = ${cleanNote}
        WHERE id = ${dispute.id}
      `);
      return { ok: true as const, status: 'open', escrowStatus: 'frozen' };
    }

    if (input.decision === 'refund_buyer') {
      await tx.execute(sql`
        UPDATE marketplace_disputes
        SET status = 'resolved_refund',
            resolved_by_user_id = ${input.adminUserId},
            resolution_note = ${cleanNote},
            resolved_at = now()
        WHERE id = ${dispute.id}
      `);
      await tx.execute(sql`
        UPDATE escrow_holds
        SET status = 'refund_pending',
            frozen_reason = ${cleanNote},
            updated_at = now()
        WHERE id = ${dispute.escrow_hold_id}
      `);
      await tx.execute(sql`
        UPDATE marketplace_orders
        SET status = 'refund_flagged',
            payout_frozen = true,
            needs_staff_review = true,
            freeze_reason = ${cleanNote},
            refund_flagged_at = COALESCE(refund_flagged_at, now())
        WHERE id = ${dispute.order_id}
      `);
      await recordAuditEvent(tx, {
        actorUserId: input.adminUserId,
        actorRole: 'admin',
        action: 'dispute.resolved_refund',
        entityType: 'marketplace_dispute',
        entityId: dispute.id,
        reference: String(dispute.reference),
        details: { orderId: dispute.order_id, note: cleanNote },
      });
      return { ok: true as const, status: 'resolved_refund', escrowStatus: 'refund_pending' };
    }

    // release_to_seller
    await tx.execute(sql`
      UPDATE marketplace_disputes
      SET status = 'resolved_release',
          resolved_by_user_id = ${input.adminUserId},
          resolution_note = ${cleanNote},
          resolved_at = now()
      WHERE id = ${dispute.id}
    `);
    await tx.execute(sql`
      UPDATE escrow_holds
      SET status = 'held',
          delivery_verified_at = COALESCE(delivery_verified_at, now()),
          frozen_reason = '',
          updated_at = now()
      WHERE id = ${dispute.escrow_hold_id} AND status = 'frozen'
    `);
    await tx.execute(sql`
      UPDATE marketplace_orders
      SET payout_frozen = false,
          needs_staff_review = false,
          freeze_reason = ''
      WHERE id = ${dispute.order_id}
    `);
    const release = await releaseEscrowTx(tx, Number(dispute.escrow_hold_id), `dispute_resolved_${dispute.reference}`);
    if (!release.ok) return release;
    return {
      ok: true as const,
      status: 'resolved_release',
      escrowStatus: 'released',
      releaseReference: release.hold.release_reference,
    };
  });
}

/**
 * Releases held escrow funds whose 48-hour buyer inspection window elapsed with no open disputes or freezes.
 */
export async function releaseDueEscrowHolds(): Promise<{ checked: number; released: number; skipped: number }> {
  const dueRes = await db.execute(sql`
    SELECT eh.id
    FROM escrow_holds eh
    INNER JOIN marketplace_orders mo ON mo.id = eh.order_id
    WHERE eh.status = 'held'
      AND eh.delivery_verified_at IS NOT NULL
      AND eh.inspection_ends_at IS NOT NULL
      AND eh.inspection_ends_at <= now()
      AND mo.status = 'delivered'
      AND mo.payout_frozen = false
      AND mo.needs_staff_review = false
      AND NOT EXISTS (
        SELECT 1 FROM marketplace_disputes d WHERE d.order_id = eh.order_id AND d.status = 'open'
      )
    ORDER BY eh.inspection_ends_at ASC
    LIMIT 50
  `);

  const rows = (dueRes.rows || []) as any[];
  let released = 0;
  let skipped = 0;

  for (const row of rows) {
    const res = await db.transaction((tx) => releaseEscrowTx(tx, Number(row.id), 'inspection_window_elapsed'));
    if (res.ok && !res.alreadyReleased) released += 1;
    else skipped += 1;
  }

  return { checked: rows.length, released, skipped };
}

let escrowTimer: NodeJS.Timeout | null = null;
export function startEscrowReleaseJob(intervalMs = 5 * 60 * 1000): void {
  if (escrowTimer) return;
  const run = async () => {
    try {
      const summary = await releaseDueEscrowHolds();
      if (summary.released > 0) {
        console.log('[Escrow] Auto-release sweep:', summary);
      }
    } catch (err) {
      console.warn('[Escrow] Auto-release sweep skipped:', (err as Error)?.message || err);
    }
  };
  escrowTimer = setInterval(() => void run(), Math.max(60_000, intervalMs));
  if (typeof escrowTimer.unref === 'function') escrowTimer.unref();
}
