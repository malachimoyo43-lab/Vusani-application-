import crypto from 'crypto';
import express, { Router, type Request, type Response } from 'express';
import { and, desc, eq, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adminAuditLogs,
  mukandoContributions,
  mukandoGroupMembers,
  mukandoGroups,
  mukandoLateBatches,
  mukandoPayouts,
  mukandoRounds,
  walletLedger,
} from '../db/schema.ts';
import {
  requireAdmin,
  requireAuth,
  requireVerifiedAccount,
  type AuthRequest,
} from '../middleware/auth.ts';
import { env } from './env.ts';
import { recordDoubleEntry } from './ledger.ts';
import {
  MUKANDO_CURRENCY,
  MUKANDO_VUSANI_FEE_USD,
  closeMukandoRound,
  computeNextPayoutWindow,
  decideRemoveMukandoMember,
  filterContributionsForViewer,
  getOrCreateRoundSnapshotTx,
  settleMukandoContributionStrict,
  validateMukandoCurrency,
  type SettleMukandoOutcome,
} from './mukandoPaymentService.ts';
import {
  approveMukandoPayout,
  confirmMukandoPayoutPaid,
  listMukandoPayoutsForAdmin,
  prepareMukandoLateBatchPayout,
  prepareMukandoRoundPayout,
  recordMukandoPayoutFailure,
  reviewPayoutAccount,
  submitPayoutAccountRequest,
} from './mukandoPayoutService.ts';
import { payoutAccounts } from '../db/schema.ts';
import { hasForbiddenPinField } from './paymentService.ts';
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

export const MUKANDO_PAYOUT_FEE_USD = MUKANDO_VUSANI_FEE_USD;

const ALLOWED_PAY_METHODS = new Set(['ecocash', 'onemoney', 'innbucks', 'paynow']);

function toCents(amount: number): number {
  return Math.round(amount * 100);
}

/**
 * Verifies the user belongs to the numeric Mukando group (as owner or member).
 */
async function loadGroupForMember(groupIdNum: number, userId: number) {
  const [group] = await db
    .select()
    .from(mukandoGroups)
    .where(eq(mukandoGroups.id, groupIdNum))
    .limit(1);

  if (!group) return null;

  const members = await db
    .select()
    .from(mukandoGroupMembers)
    .where(eq(mukandoGroupMembers.groupId, group.id))
    .orderBy(mukandoGroupMembers.id);

  const isMember =
    group.ownerUserId === userId ||
    members.some((m) => m.memberUserId === userId);

  if (!isMember) return { group, members, isMember: false as const };
  return { group, members, isMember: true as const };
}

/**
 * Computes round completeness strictly from PAID contributions & locked round snapshot (when present).
 */
async function computeRoundStatus(groupIdStr: string, cycleNumber: number, tx: typeof db = db) {
  const groupIdNum = Number(groupIdStr);
  const [group] = Number.isInteger(groupIdNum) && groupIdNum > 0
    ? await tx.select().from(mukandoGroups).where(eq(mukandoGroups.id, groupIdNum)).limit(1)
    : [];

  const members = group
    ? await tx
        .select()
        .from(mukandoGroupMembers)
        .where(eq(mukandoGroupMembers.groupId, group.id))
        .orderBy(mukandoGroupMembers.id)
    : [];

  const [snapshot] = await tx
    .select()
    .from(mukandoRounds)
    .where(and(eq(mukandoRounds.groupId, groupIdStr), eq(mukandoRounds.cycleNumber, cycleNumber)))
    .limit(1);

  const paidRows = await tx
    .select({
      memberUserId: mukandoContributions.memberUserId,
      amountUsd: mukandoContributions.amountUsd,
    })
    .from(mukandoContributions)
    .where(
      and(
        eq(mukandoContributions.groupId, groupIdStr),
        eq(mukandoContributions.cycleNumber, cycleNumber),
        eq(mukandoContributions.status, 'PAID')
      )
    );

  const activeMembers = members.filter((m) => (m.membershipStatus || 'active') !== 'removed');
  const expectedMembers = snapshot ? snapshot.expectedCount : activeMembers.length;
  const paidCount = paidRows.length;
  const poolTotalUsd = roundMoneyUsd(
    paidRows.reduce((sum, r) => sum + Number(r.amountUsd || 0), 0)
  );
  const isFrozen = Boolean(snapshot?.isFrozen);
  const roundComplete = Boolean(
    group && !isFrozen && expectedMembers >= 2 && paidCount >= expectedMembers && poolTotalUsd > 0
  );

  let nextRecipientUserId: number | null = snapshot?.recipientUserId ?? null;
  if (!nextRecipientUserId && group && activeMembers.length > 0) {
    const pick = activeMembers[(cycleNumber - 1) % activeMembers.length];
    nextRecipientUserId = pick?.memberUserId || group.ownerUserId;
  }

  return {
    group,
    members,
    snapshot: snapshot || null,
    expectedMembers,
    paidCount,
    poolTotalUsd,
    roundComplete,
    isFrozen,
    nextRecipientUserId,
  };
}

/**
 * Atomically settles a Paynow Mukando contribution using hardened rules:
 * USD-only, exact integer-cent match, mismatch hold/freeze, reversal freeze + offsetting ledger row,
 * round snapshot check, late-batch routing to original recipient, $0 Vusani fee, NO auto-payout.
 */
export async function settleMukandoContribution(params: {
  reference: string;
  paidAmountUsd?: number;
  currency?: string;
  providerStatus: string;
  providerReference?: string;
  rawPayload?: Record<string, unknown>;
  now?: Date;
}): Promise<{
  outcome: SettleMukandoOutcome;
  isLate?: boolean;
  frozen?: boolean;
  payoutQueued?: boolean;
  lateBatchId?: number | null;
}> {
  const normalizedStatus = params.providerStatus.trim().toLowerCase();
  if (!isPaynowPaidStatus(normalizedStatus)) {
    // Delegate all non-paid statuses (failed, cancelled, reversed, awaiting, etc.) to strict handler.
    return settleMukandoContributionStrict(params);
  }
  return settleMukandoContributionStrict(params);
}

const router = Router();

/**
 * POST /api/contributions/pay
 * Creates a PENDING Mukando contribution owned strictly by the authenticated member
 * and triggers a Paynow EcoCash/OneMoney/card prompt when merchant keys are configured.
 * Frontend can NEVER mark a contribution PAID.
 */
router.post(
  '/contributions/pay',
  requireAuth,
  requireVerifiedAccount,
  async (req: AuthRequest, res: Response) => {
    const user = req.dbUser!;
    const groupIdNum = Number(req.body?.groupId);
    const cycleNumber = Math.floor(Number(req.body?.cycleNumber || 1));
    const payMethod = ALLOWED_PAY_METHODS.has(String(req.body?.method || 'ecocash').toLowerCase())
      ? String(req.body?.method || 'ecocash').toLowerCase()
      : 'ecocash';
    const cleanPhone = normalizeZimPhone(req.body?.phone);

    if (hasForbiddenPinField(req.body)) {
      return res.status(400).json({
        error: 'Never enter or send your mobile money PIN. Approve the prompt directly on your phone.',
      });
    }

    const currencyCheck = validateMukandoCurrency(req.body?.currency);
    if (!currencyCheck.ok) {
      return res.status(400).json({ error: currencyCheck.error });
    }

    if (!Number.isInteger(groupIdNum) || groupIdNum <= 0 || !Number.isInteger(cycleNumber) || cycleNumber <= 0) {
      return res.status(400).json({ error: 'Valid groupId and cycleNumber are required.' });
    }
    if (payMethod !== 'paynow' && cleanPhone.length < 9) {
      return res.status(400).json({
        error: 'Enter a valid Zimbabwe mobile number (e.g. 0771234567) for EcoCash/OneMoney prompt.',
      });
    }

    try {
      const access = await loadGroupForMember(groupIdNum, user.id);
      if (!access) {
        return res.status(404).json({ error: 'Mukando group not found.' });
      }
      if (!access.isMember) {
        return res.status(403).json({
          error: 'Only group members can contribute to this Mukando group.',
        });
      }

      const groupIdStr = String(access.group.id);
      // Ensure round snapshot exists so membership changes only affect NEXT cycle.
      const snap = await db.transaction((tx) =>
        getOrCreateRoundSnapshotTx(tx, access.group.id, cycleNumber)
      );
      const memberRecord = access.members.find((m) => m.memberUserId === user.id);
      const inSnapshot = Boolean(
        snap?.round?.membersSnapshotJson?.some((m) => m.memberUserId === user.id)
      );
      if (
        memberRecord &&
        (memberRecord.membershipStatus || 'active') === 'removed' &&
        !inSnapshot
      ) {
        return res.status(403).json({
          error: 'You have been removed from future rounds of this Mukando group.',
        });
      }

      // Authoritative contribution amount comes from the locked snapshot (or DB group), never client input.
      const amountUsd = roundMoneyUsd(snap?.round?.amountUsd ?? access.group.contributionUsd);

      const [existing] = await db
        .select()
        .from(mukandoContributions)
        .where(
          and(
            eq(mukandoContributions.groupId, groupIdStr),
            eq(mukandoContributions.cycleNumber, cycleNumber),
            eq(mukandoContributions.memberUserId, user.id)
          )
        )
        .limit(1);

      if (existing && existing.status === 'PAID') {
        return res.status(409).json({
          error: 'You have already paid for this Mukando round.',
          reference: existing.reference,
          status: 'PAID',
        });
      }

      if (existing && (existing.status === 'AMOUNT_MISMATCH' || existing.status === 'REVERSED')) {
        return res.status(409).json({
          error: 'This round contribution is under review. Do not retry until support clears it.',
          reference: existing.reference,
          status: existing.status,
        });
      }

      // Timeout recheck original: retry NEVER replaces ANY active PENDING contribution (even empty pollUrl).
      if (existing && existing.status === 'PENDING') {
        return res.status(409).json({
          error: 'A payment prompt is already pending for this Mukando round. Recheck its status instead of starting a new one.',
          reference: existing.reference,
          pollUrl: existing.pollUrl || null,
          status: 'PENDING',
        });
      }

      const reference = `VUSANI-${Date.now()}-${user.id}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

      let pollUrl = '';
      let browserUrl: string | null = null;
      let instructions = 'Waiting for Paynow merchant keys on the server. Contribution saved as PENDING; no money moved.';
      let gatewayConfigured = false;

      if (env.PAYNOW_INTEGRATION_ID && env.PAYNOW_INTEGRATION_KEY && !(env.APP_URL || '').trim()) {
        return res.status(503).json({
          error: 'APP_URL is not configured on the server. Refusing to build payment callback URLs from request headers.',
        });
      }

      // Persist PENDING contribution BEFORE contacting Paynow so a fast webhook never misses the row.
      let contribId: number;
      if (existing) {
        const [resetRow] = await db
          .update(mukandoContributions)
          .set({
            reference,
            amountUsd,
            currency: MUKANDO_CURRENCY,
            status: 'PENDING',
            method: payMethod,
            phone: cleanPhone,
            pollUrl: '',
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(mukandoContributions.id, existing.id),
              or(eq(mukandoContributions.status, 'FAILED'), eq(mukandoContributions.status, 'MISSED'))
            )
          )
          .returning({ id: mukandoContributions.id });
        if (!resetRow) {
          return res.status(409).json({
            error: 'Contribution status changed. Please refresh and check before retrying.',
            reference: existing.reference,
            status: existing.status,
          });
        }
        contribId = resetRow.id;
      } else {
        const [inserted] = await db
          .insert(mukandoContributions)
          .values({
            groupId: groupIdStr,
            cycleNumber,
            memberUserId: user.id,
            amountUsd,
            currency: MUKANDO_CURRENCY,
            reference,
            status: 'PENDING',
            method: payMethod,
            phone: cleanPhone,
            pollUrl: '',
          })
          .returning({ id: mukandoContributions.id });
        contribId = inserted.id;
      }

      if (env.PAYNOW_INTEGRATION_ID && env.PAYNOW_INTEGRATION_KEY) {
        gatewayConfigured = true;
        // Never derive payment callback URLs from untrusted Host header.
        const baseAppUrl = env.APP_URL.replace(/\/+$/, '');
        const returnUrl = env.PAYNOW_RETURN_URL || `${baseAppUrl}/#/ecosystem`;
        const resultUrl = `${baseAppUrl}/api/paynow/webhook`;

        const isMobileExpress = payMethod !== 'paynow';
        const endpoint = isMobileExpress
          ? 'https://www.paynow.co.zw/interface/remotetransaction'
          : 'https://www.paynow.co.zw/interface/initiatetransaction';

        const payloadFields: Record<string, string> = {
          id: env.PAYNOW_INTEGRATION_ID,
          reference,
          amount: amountUsd.toFixed(2),
          additionalinfo: `Vusani Mukando: ${access.group.name.slice(0, 60)} Round ${cycleNumber}`,
          returnurl: returnUrl,
          resulturl: resultUrl,
          authemail: user.email.includes('@') ? user.email : 'member@vusani.local',
          status: 'Message',
          ...(isMobileExpress ? { phone: cleanPhone, method: payMethod } : {}),
        };

        const hash = signPaynowFields(payloadFields, env.PAYNOW_INTEGRATION_KEY);
        const bodyParams = new URLSearchParams({ ...payloadFields, hash });

        let parsed: Record<string, string>;
        try {
          const pnRes = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: bodyParams.toString(),
            signal: AbortSignal.timeout(15000),
          });
          const rawText = await pnRes.text();
          parsed = parsePaynowFormResponse(rawText);
        } catch (fetchErr) {
          // Ambiguous network error or timeout: keep contribution PENDING for reconciliation.
          console.error('Paynow Mukando request ambiguous failure (kept PENDING):', fetchErr);
          return res.status(504).json({
            reference,
            status: 'PENDING',
            error: 'Paynow response timed out or was ambiguous. Your order remains pending for reconciliation.',
          });
        }

        if ((parsed.status || '').toLowerCase() !== 'ok') {
          await db
            .update(mukandoContributions)
            .set({ status: 'FAILED' })
            .where(and(eq(mukandoContributions.id, contribId), eq(mukandoContributions.status, 'PENDING')));
          return res.status(400).json({
            error: parsed.error || 'Paynow rejected the EcoCash prompt. No money moved.',
          });
        }

        if (!parsed.pollurl || !parseSafePaynowPollUrl(parsed.pollurl)) {
          await db
            .update(mukandoContributions)
            .set({ status: 'FAILED' })
            .where(and(eq(mukandoContributions.id, contribId), eq(mukandoContributions.status, 'PENDING')));
          return res.status(502).json({
            error: 'Paynow did not return a valid polling URL.',
          });
        }

        pollUrl = parsed.pollurl;
        browserUrl = parsed.browserurl ? parseSafePaynowPollUrl(parsed.browserurl)?.toString() || null : null;
        instructions =
          parsed.instructions ||
          `Approve the $${amountUsd.toFixed(2)} EcoCash prompt on ${cleanPhone}. Payment updates automatically once Paynow confirms.`;

        await db
          .update(mukandoContributions)
          .set({ pollUrl })
          .where(and(eq(mukandoContributions.id, contribId), eq(mukandoContributions.status, 'PENDING')));
      }

      return res.status(gatewayConfigured ? 201 : 202).json({
        reference,
        currency: MUKANDO_CURRENCY,
        status: 'PENDING',
        amount: amountUsd,
        cycleNumber,
        gatewayConfigured,
        pollUrl: pollUrl || null,
        browserUrl,
        instructions,
      });
    } catch (err) {
      console.error('Mukando contribution pay error:', err);
      return res.status(500).json({ error: 'Could not start contribution payment.' });
    }
  }
);

/**
 * POST /api/contributions/poll
 * Server checks Paynow's verified pollUrl (SSRF-guarded) for the signed-in member's own contribution.
 * Frontend can never mark a contribution PAID.
 */
router.post(
  '/contributions/poll',
  requireAuth,
  requireVerifiedAccount,
  async (req: AuthRequest, res: Response) => {
    const user = req.dbUser!;
    const reference = String(req.body?.reference || '').trim();
    if (!reference) {
      return res.status(400).json({ paid: false, error: 'Payment reference is required.' });
    }

    try {
      const [contrib] = await db
        .select()
        .from(mukandoContributions)
        .where(
          and(
            eq(mukandoContributions.reference, reference),
            eq(mukandoContributions.memberUserId, user.id)
          )
        )
        .limit(1);

      if (!contrib) {
        return res.status(404).json({ paid: false, error: 'Contribution record not found.' });
      }
      if (contrib.status === 'PAID') {
        return res.json({ paid: true, status: 'PAID', reference: contrib.reference });
      }
      if (!contrib.pollUrl) {
        return res.json({
          paid: false,
          status: contrib.status,
          reference: contrib.reference,
          message: 'Waiting for Paynow merchant keys on the server. No EcoCash confirmation received yet.',
        });
      }

      const parsedPoll = parseSafePaynowPollUrl(contrib.pollUrl);
      if (!parsedPoll) {
        return res.status(400).json({ paid: false, error: 'Invalid Paynow poll host.' });
      }

      const pollRes = await fetch(parsedPoll.toString(), {
        method: 'GET',
        signal: AbortSignal.timeout(15000),
      });
      const rawPoll = await pollRes.text();
      const fields = parsePaynowFormResponse(rawPoll);
      const pnStatus = (fields.status || '').toLowerCase();

      if (pnStatus === 'awaiting delivery') {
        return res.json({
          paid: false,
          status: 'awaiting_delivery',
          reference,
          message: 'Payment is awaiting final confirmation.',
        });
      }

      if (isPaynowPaidStatus(pnStatus) && !verifyPaynowSignature(fields, env.PAYNOW_INTEGRATION_KEY || '')) {
        return res.status(502).json({
          paid: false,
          error: 'Payment provider response could not be verified.',
        });
      }

      const paidAmountUsd = fields.amount !== undefined ? Number(fields.amount) : undefined;

      const settled = await settleMukandoContribution({
        reference,
        paidAmountUsd,
        currency: fields.currency || 'USD',
        providerStatus: pnStatus,
        providerReference: fields.paynowreference,
        rawPayload: fields,
      });

      if (settled.outcome === 'paid' || settled.outcome === 'duplicate') {
        return res.json({
          paid: true,
          status: 'PAID',
          currency: MUKANDO_CURRENCY,
          isLate: Boolean(settled.isLate),
          lateBatchId: settled.lateBatchId ?? null,
          payoutQueued: false,
          reference,
        });
      }
      if (settled.outcome === 'currency_mismatch') {
        return res.status(400).json({ paid: false, status: 'AMOUNT_MISMATCH', error: 'Unsupported payment currency. USD only in v1.' });
      }
      if (settled.outcome === 'amount_mismatch') {
        return res.status(400).json({ paid: false, status: 'AMOUNT_MISMATCH', error: 'Reported payment amount did not match. Held for staff review.' });
      }
      if (settled.outcome === 'reversed') {
        return res.json({ paid: false, status: 'REVERSED', frozen: true, error: 'Payment was reversed. Round and payout are frozen for review.' });
      }
      if (settled.outcome === 'failed') {
        return res.json({ paid: false, status: 'FAILED', error: 'Payment was cancelled or failed. No money moved.' });
      }

      return res.json({ paid: false, status: 'PENDING', reference });
    } catch (err) {
      console.error('Mukando poll error:', err);
      return res.status(500).json({ paid: false, error: 'Could not check payment status right now.' });
    }
  }
);

/**
 * POST /api/paynow/webhook
 * Called ONLY by Paynow. Verifies constant-time SHA-512 hash, exact amount, and idempotency.
 */
router.post(
  '/paynow/webhook',
  express.urlencoded({ extended: false }),
  async (req: Request, res: Response) => {
    try {
      const key = env.PAYNOW_INTEGRATION_KEY;
      if (!key) {
        return res.status(400).send('Paynow not configured');
      }

      const body = (req.body || {}) as Record<string, unknown>;
      if (!verifyPaynowSignature(body, key)) {
        return res.status(401).end();
      }

      const reference = String(body.reference || '').trim();
      const providerStatus = String(body.status || '').trim();
      const amountRaw = body.amount;
      const paidAmountUsd = amountRaw !== undefined ? Number(amountRaw) : undefined;
      const currencyRaw = body.currency !== undefined ? String(body.currency).trim().toUpperCase() : 'USD';

      if (!isValidPaymentReference(reference)) {
        return res.status(400).send('Invalid reference');
      }

      const result = await settleMukandoContribution({
        reference,
        paidAmountUsd,
        currency: currencyRaw,
        providerStatus,
        providerReference: body.paynowreference !== undefined ? String(body.paynowreference) : undefined,
        rawPayload: body,
      });

      if (result.outcome === 'not_found') {
        return res.status(404).end();
      }
      if (result.outcome === 'currency_mismatch') {
        return res.status(400).send('Unsupported currency');
      }
      if (result.outcome === 'amount_mismatch') {
        return res.status(400).end();
      }
      return res.status(200).send('OK');
    } catch (err) {
      console.error('Paynow webhook error:', err);
      return res.status(500).end();
    }
  }
);

/**
 * GET /api/mukando/groups/:groupId/pool
 * Returns live pool total computed strictly from wallet_ledger (never mutable balance columns).
 */
router.get(
  '/mukando/groups/:groupId/pool',
  requireAuth,
  requireVerifiedAccount,
  async (req: AuthRequest, res: Response) => {
    const groupIdNum = Number(req.params.groupId);
    const cycleNumber = Math.max(1, Math.floor(Number(req.query.cycle || 1)));
    if (!Number.isInteger(groupIdNum) || groupIdNum <= 0) {
      return res.status(400).json({ error: 'Invalid groupId.' });
    }

    try {
      const access = await loadGroupForMember(groupIdNum, req.dbUser!.id);
      if (!access) return res.status(404).json({ error: 'Mukando group not found.' });
      if (!access.isMember) return res.status(403).json({ error: 'Not a member of this group.' });

      const groupIdStr = String(access.group.id);
      const ledgerAgg = await db.execute(sql`
        SELECT
          COALESCE(SUM(CASE WHEN type = 'CONTRIBUTION' AND direction = 'CREDIT' THEN amount_usd ELSE 0 END), 0) AS total_in,
          COALESCE(SUM(CASE WHEN type IN ('PAYOUT', 'FEE') AND direction = 'DEBIT' THEN amount_usd ELSE 0 END), 0) AS total_out
        FROM wallet_ledger
        WHERE group_id = ${groupIdStr} AND cycle_number = ${cycleNumber}
      `);
      const totals = (ledgerAgg.rows?.[0] || {}) as Record<string, unknown>;
      const totalInUsd = roundMoneyUsd(Number(totals.total_in || 0));
      const totalOutUsd = roundMoneyUsd(Number(totals.total_out || 0));
      const availablePoolUsd = roundMoneyUsd(Math.max(0, totalInUsd - totalOutUsd));

      const round = await computeRoundStatus(groupIdStr, cycleNumber);
      const allContributions = await db
        .select({
          id: mukandoContributions.id,
          memberUserId: mukandoContributions.memberUserId,
          amountUsd: mukandoContributions.amountUsd,
          currency: mukandoContributions.currency,
          reference: mukandoContributions.reference,
          status: mukandoContributions.status,
          isLate: mukandoContributions.isLate,
          reviewRequired: mukandoContributions.reviewRequired,
          paidAt: mukandoContributions.paidAt,
        })
        .from(mukandoContributions)
        .where(
          and(
            eq(mukandoContributions.groupId, groupIdStr),
            eq(mukandoContributions.cycleNumber, cycleNumber)
          )
        );

      const viewerId = req.dbUser!.id;
      const isAdmin = req.dbUser!.role === 'admin';
      // Privacy rule: non-admins see ONLY their own contribution details + aggregate group progress.
      const contributions = filterContributionsForViewer(allContributions, viewerId, isAdmin);

      const lateBatches = await db
        .select({
          id: mukandoLateBatches.id,
          recipientUserId: mukandoLateBatches.recipientUserId,
          grossAmountUsd: mukandoLateBatches.grossAmountUsd,
          feeUsd: mukandoLateBatches.feeUsd,
          netAmountUsd: mukandoLateBatches.netAmountUsd,
          dueWindowAt: mukandoLateBatches.dueWindowAt,
          status: mukandoLateBatches.status,
        })
        .from(mukandoLateBatches)
        .where(
          and(
            eq(mukandoLateBatches.groupId, groupIdStr),
            eq(mukandoLateBatches.originalCycleNumber, cycleNumber)
          )
        );
      const visibleLateBatches = isAdmin
        ? lateBatches
        : lateBatches.filter((b) => b.recipientUserId === viewerId);
      const lateBatchPendingUsd = roundMoneyUsd(
        visibleLateBatches
          .filter((b) => ['ACCUMULATING', 'READY_NEXT_WINDOW', 'QUEUED_PAYOUT'].includes(b.status))
          .reduce((sum, b) => sum + Number(b.netAmountUsd || 0), 0)
      );

      const payouts = await db
        .select({
          id: mukandoPayouts.id,
          recipientUserId: mukandoPayouts.recipientUserId,
          grossAmountUsd: mukandoPayouts.grossAmountUsd,
          feeUsd: mukandoPayouts.feeUsd,
          amountUsd: mukandoPayouts.amountUsd,
          currency: mukandoPayouts.currency,
          shortfallApplied: mukandoPayouts.shortfallApplied,
          isFrozen: mukandoPayouts.isFrozen,
          status: mukandoPayouts.status,
          reference: mukandoPayouts.reference,
          providerReference: mukandoPayouts.providerReference,
          dueWindowAt: mukandoPayouts.dueWindowAt,
          createdAt: mukandoPayouts.createdAt,
        })
        .from(mukandoPayouts)
        .where(
          and(
            eq(mukandoPayouts.groupId, groupIdStr),
            eq(mukandoPayouts.cycleNumber, cycleNumber)
          )
        );

      const safePayouts = payouts.map((p) =>
        isAdmin || p.recipientUserId === viewerId
          ? p
          : {
              id: p.id,
              grossAmountUsd: p.grossAmountUsd,
              feeUsd: p.feeUsd,
              amountUsd: p.amountUsd,
              currency: p.currency,
              shortfallApplied: p.shortfallApplied,
              isFrozen: p.isFrozen,
              status: p.status,
              dueWindowAt: p.dueWindowAt,
              createdAt: p.createdAt,
            }
      );

      return res.json({
        groupId: groupIdStr,
        cycleNumber,
        currency: MUKANDO_CURRENCY,
        roundStatus: round.snapshot?.status || 'open',
        deadlineAt: round.snapshot?.deadlineAt || null,
        shortfallUsd: round.snapshot ? roundMoneyUsd(Number(round.snapshot.shortfallUsd || 0)) : 0,
        isFrozen: round.isFrozen,
        expectedMembers: round.expectedMembers,
        paidMembers: round.paidCount,
        roundComplete: round.roundComplete,
        totalInUsd,
        totalOutUsd,
        availablePoolUsd,
        feeUsd: MUKANDO_PAYOUT_FEE_USD,
        nextRecipientUserId: isAdmin || round.nextRecipientUserId === viewerId ? round.nextRecipientUserId : null,
        lateBatchPendingUsd,
        nextPayoutWindowDate: visibleLateBatches[0]?.dueWindowAt || computeNextPayoutWindow().toISOString(),
        contributions,
        payouts: safePayouts,
      });
    } catch (err) {
      console.error('Load Mukando pool error:', err);
      return res.status(500).json({ error: 'Unable to load Mukando pool.' });
    }
  }
);

/**
 * POST /api/mukando/payouts/queue (Admin only)
 * Explicitly queues a payout ONLY if the backend verifies the round is 100% paid.
 */
router.post(
  '/mukando/payouts/queue',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res: Response) => {
    const groupIdStr = String(req.body?.groupId || '').trim();
    const cycleNumber = Math.floor(Number(req.body?.cycleNumber || 1));
    const receiverPhone = normalizeZimPhone(req.body?.receiverPhone);

    if (!groupIdStr || !Number.isInteger(cycleNumber) || cycleNumber <= 0) {
      return res.status(400).json({ error: 'Valid groupId and cycleNumber required.' });
    }

    try {
      const round = await computeRoundStatus(groupIdStr, cycleNumber);
      if (!round.group) {
        return res.status(404).json({ error: 'Mukando group not found.' });
      }
      if (round.isFrozen) {
        return res.status(409).json({
          error: 'This Mukando round is frozen due to a reversal or dispute. Cannot queue payout.',
        });
      }
      const isClosedShortfall =
        Boolean(round.snapshot && ['shortfall', 'closed'].includes(round.snapshot.status)) &&
        round.poolTotalUsd > 0;
      if ((!round.roundComplete && !isClosedShortfall) || !round.nextRecipientUserId) {
        return res.status(409).json({
          error: `Group round incomplete (${round.paidCount}/${round.expectedMembers} paid). Close the round first for a shortfall payout or wait until all members pay.`,
        });
      }

      const feeUsd = MUKANDO_PAYOUT_FEE_USD; // $0.00 Vusani fee
      const netAmountUsd = roundMoneyUsd(round.poolTotalUsd);
      const payoutRef = `VUSPAY-${groupIdStr}-${cycleNumber}-${Date.now()}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

      const [queued] = await db
        .insert(mukandoPayouts)
        .values({
          groupId: groupIdStr,
          cycleNumber,
          recipientUserId: round.nextRecipientUserId,
          grossAmountUsd: round.poolTotalUsd,
          feeUsd,
          amountUsd: netAmountUsd,
          currency: MUKANDO_CURRENCY,
          payoutType: 'round',
          shortfallApplied: isClosedShortfall && !round.roundComplete,
          dueWindowAt: computeNextPayoutWindow(),
          reference: payoutRef,
          receiverPhone,
          status: 'QUEUED',
        })
        .onConflictDoNothing()
        .returning();

      if (!queued) {
        return res.status(409).json({
          error: 'Payout already queued or sent for this Mukando round.',
        });
      }

      return res.status(201).json({ payout: queued });
    } catch (err) {
      console.error('Queue Mukando payout error:', err);
      return res.status(500).json({ error: 'Could not queue payout.' });
    }
  }
);

/**
 * POST /api/mukando/payouts/:id/dispatch (Admin only)
 * State machine: QUEUED -> SENDING -> SENT / FAILED.
 * NEVER marks SENT unless the payout provider returns a verified providerReference.
 */
router.post(
  '/mukando/payouts/:id/dispatch',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res: Response) => {
    const payoutId = Number(req.params.id);
    if (!Number.isInteger(payoutId) || payoutId <= 0) {
      return res.status(400).json({ error: 'Valid payout ID required.' });
    }

    try {
      // Atomic transition QUEUED/FAILED -> SENDING
      const [sending] = await db
        .update(mukandoPayouts)
        .set({
          status: 'SENDING',
          attempts: sql`${mukandoPayouts.attempts} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(mukandoPayouts.id, payoutId),
            or(eq(mukandoPayouts.status, 'QUEUED'), eq(mukandoPayouts.status, 'FAILED'))
          )
        )
        .returning();

      if (!sending) {
        return res.status(409).json({ error: 'Payout not found or already sending/sent.' });
      }

      if (sending.isFrozen) {
        await db
          .update(mukandoPayouts)
          .set({
            status: 'FROZEN',
            lastError: 'Payout is frozen due to reversal or review.',
            updatedAt: new Date(),
          })
          .where(eq(mukandoPayouts.id, sending.id));
        return res.status(409).json({ error: 'Payout is frozen; dispatch stopped.' });
      }

      // Re-verify group round completeness (or closed shortfall) before sending real money
      const round = await computeRoundStatus(sending.groupId, sending.cycleNumber);
      if (round.isFrozen || (!round.roundComplete && !sending.shortfallApplied)) {
        await db
          .update(mukandoPayouts)
          .set({
            status: round.isFrozen ? 'FROZEN' : 'FAILED',
            lastError: round.isFrozen
              ? 'Round is frozen; dispatch stopped.'
              : 'Group round completeness check failed before dispatch.',
            updatedAt: new Date(),
          })
          .where(eq(mukandoPayouts.id, sending.id));
        return res.status(409).json({ error: 'Group round is not eligible for payout; stopped.' });
      }

      const receiverPhone = normalizeZimPhone(req.body?.receiverPhone || sending.receiverPhone);
      if (!env.PAYOUT_API_URL || !env.PAYOUT_API_KEY) {
        await db
          .update(mukandoPayouts)
          .set({
            status: 'FAILED',
            receiverPhone,
            lastError: 'Payout provider API credentials (PAYOUT_API_URL / PAYOUT_API_KEY) are not configured on the server.',
            updatedAt: new Date(),
          })
          .where(eq(mukandoPayouts.id, sending.id));

        return res.status(503).json({
          status: 'FAILED',
          error: 'Payout provider API is not configured yet. Payout remains unsent; no money moved.',
        });
      }

      let payoutEndpoint: URL;
      try {
        payoutEndpoint = new URL(env.PAYOUT_API_URL);
        const host = payoutEndpoint.hostname.toLowerCase();
        const isPrivateHost =
          host === 'localhost' ||
          host === '127.0.0.1' ||
          host === '::1' ||
          host === '169.254.169.254' ||
          /^10\./.test(host) ||
          /^192\.168\./.test(host) ||
          /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);
        if (payoutEndpoint.protocol !== 'https:' || isPrivateHost) {
          throw new Error('Unsafe payout endpoint');
        }
      } catch {
        await db
          .update(mukandoPayouts)
          .set({
            status: 'FAILED',
            lastError: 'PAYOUT_API_URL must be a valid public HTTPS endpoint.',
            updatedAt: new Date(),
          })
          .where(eq(mukandoPayouts.id, sending.id));
        return res.status(503).json({
          status: 'FAILED',
          error: 'Payout provider endpoint configuration is invalid. No money moved.',
        });
      }

      if (receiverPhone.length < 9) {
        await db
          .update(mukandoPayouts)
          .set({
            status: 'FAILED',
            lastError: 'Receiver EcoCash mobile number is required.',
            updatedAt: new Date(),
          })
          .where(eq(mukandoPayouts.id, sending.id));
        return res.status(400).json({ error: 'Valid receiver EcoCash phone number is required.' });
      }

      let providerRes: globalThis.Response;
      try {
        providerRes = await fetch(payoutEndpoint.toString(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.PAYOUT_API_KEY}`,
            'Idempotency-Key': sending.reference || `payout-${sending.id}`,
          },
          body: JSON.stringify({
            reference: sending.reference,
            amountUsd: roundMoneyUsd(sending.amountUsd),
            receiverPhone,
            channel: 'ecocash',
            memo: `Vusani Mukando Group ${sending.groupId} Round ${sending.cycleNumber}`,
          }),
          signal: AbortSignal.timeout(20000),
        });
      } catch (networkErr) {
        console.error('Mukando payout network/timeout error:', networkErr);
        // Do NOT mark FAILED on ambiguous network timeout; require reconciliation before any retry.
        await db
          .update(mukandoPayouts)
          .set({
            status: 'RECONCILIATION_REQUIRED',
            receiverPhone,
            lastError: 'Payout provider timed out or was unreachable. Reconcile with provider before retrying.',
            updatedAt: new Date(),
          })
          .where(and(eq(mukandoPayouts.id, sending.id), eq(mukandoPayouts.status, 'SENDING')))
          .catch(() => {});
        return res.status(504).json({
          status: 'RECONCILIATION_REQUIRED',
          error: 'Payout response timed out. Status set to RECONCILIATION_REQUIRED — verify with provider before retrying.',
        });
      }

      const providerBody = (await providerRes.json().catch(() => ({}))) as Record<string, unknown>;
      const providerRef = String(providerBody.providerReference || providerBody.reference || providerBody.id || '').trim();
      const providerStatusRaw = String(providerBody.status || '').trim().toLowerCase();
      const confirmedPaidStatuses = new Set(['paid', 'sent', 'succeeded', 'completed']);
      const reportedAmount = providerBody.amountUsd ?? providerBody.amount;
      const reportedPhone = providerBody.receiverPhone ?? providerBody.phone ?? providerBody.recipient;

      if (!providerRes.ok || !providerRef) {
        const errMsg = String(providerBody.error || `Provider HTTP ${providerRes.status}`).slice(0, 240);
        await db
          .update(mukandoPayouts)
          .set({
            status: 'FAILED',
            receiverPhone,
            lastError: errMsg,
            updatedAt: new Date(),
          })
          .where(eq(mukandoPayouts.id, sending.id));

        await db
          .insert(adminAuditLogs)
          .values({
            adminUserId: req.dbUser!.id,
            action: 'mukando_payout_failed',
            targetType: 'mukando_payout',
            targetId: String(sending.id),
            detailsJson: { from: 'SENDING', to: 'FAILED', reason: errMsg },
          })
          .catch(() => {});

        return res.status(502).json({
          status: 'FAILED',
          error: 'Payout provider failed. Retry later; payout was NOT marked sent.',
        });
      }

      // Card 07.2: Verify explicit final status, exact amount, and recipient before marking SENT.
      const amountMismatch =
        reportedAmount !== undefined &&
        !verifyExactUsdAmount(reportedAmount, sending.amountUsd);
      const phoneMismatch =
        reportedPhone !== undefined &&
        normalizeZimPhone(reportedPhone) !== receiverPhone;
      const statusUnconfirmed = !confirmedPaidStatuses.has(providerStatusRaw);

      if (statusUnconfirmed || amountMismatch || phoneMismatch) {
        const reason = amountMismatch
          ? 'Provider returned mismatched payout amount.'
          : phoneMismatch
            ? 'Provider returned mismatched recipient phone.'
            : `Provider status "${providerStatusRaw || 'missing'}" is not final paid.`;
        await db
          .update(mukandoPayouts)
          .set({
            status: 'RECONCILIATION_REQUIRED',
            receiverPhone,
            providerReference: providerRef,
            lastError: reason,
            updatedAt: new Date(),
          })
          .where(and(eq(mukandoPayouts.id, sending.id), eq(mukandoPayouts.status, 'SENDING')));

        await db
          .insert(adminAuditLogs)
          .values({
            adminUserId: req.dbUser!.id,
            action: 'mukando_payout_reconciliation_required',
            targetType: 'mukando_payout',
            targetId: String(sending.id),
            detailsJson: { from: 'SENDING', to: 'RECONCILIATION_REQUIRED', providerRef, reason },
          })
          .catch(() => {});

        return res.status(202).json({
          status: 'RECONCILIATION_REQUIRED',
          providerReference: providerRef,
          error: `${reason} Payout held for manual reconciliation.`,
        });
      }

      // Only mark SENT and append immutable ledger rows once provider confirms with reference.
      await db.transaction(async (tx) => {
        const [completed] = await tx
          .update(mukandoPayouts)
          .set({
            status: 'SENT',
            receiverPhone,
            providerReference: providerRef,
            lastError: '',
            updatedAt: new Date(),
          })
          .where(and(eq(mukandoPayouts.id, sending.id), eq(mukandoPayouts.status, 'SENDING')))
          .returning();

        if (!completed) {
          throw new Error('Payout is no longer eligible for settlement.');
        }

        const payoutRef = sending.reference || `VUSPAY-${sending.id}`;
        const ledgerRows: Array<typeof walletLedger.$inferInsert> = [
          {
            userId: sending.recipientUserId,
            groupId: sending.groupId,
            cycleNumber: sending.cycleNumber,
            type: 'PAYOUT',
            direction: 'DEBIT',
            amountUsd: roundMoneyUsd(sending.amountUsd),
            currency: MUKANDO_CURRENCY,
            reference: payoutRef,
            metadataJson: { providerReference: providerRef, receiverPhone },
          },
        ];
        if (roundMoneyUsd(sending.feeUsd) > 0) {
          ledgerRows.push({
            userId: sending.recipientUserId,
            groupId: sending.groupId,
            cycleNumber: sending.cycleNumber,
            type: 'FEE',
            direction: 'DEBIT',
            amountUsd: roundMoneyUsd(sending.feeUsd),
            currency: MUKANDO_CURRENCY,
            reference: payoutRef,
            metadataJson: { feeType: 'mukando_payout_fee', providerReference: providerRef },
          });
        }
        await tx.insert(walletLedger).values(ledgerRows).onConflictDoNothing();

        await recordDoubleEntry(tx, {
          userId: sending.recipientUserId,
          reference: payoutRef,
          creditEntryType: 'mukando_payout_clearing',
          debitEntryType: 'mukando_payout_debit',
          amountUsd: roundMoneyUsd(sending.amountUsd),
          description: `Mukando group ${sending.groupId} cycle ${sending.cycleNumber} payout`,
          metadata: { groupId: sending.groupId, cycleNumber: sending.cycleNumber, providerReference: providerRef },
        });
        if (roundMoneyUsd(sending.feeUsd) > 0) {
          await recordDoubleEntry(tx, {
            userId: sending.recipientUserId,
            reference: payoutRef,
            creditEntryType: 'mukando_fee_revenue',
            debitEntryType: 'mukando_fee_debit',
            amountUsd: roundMoneyUsd(sending.feeUsd),
            description: `Mukando payout fee for group ${sending.groupId} cycle ${sending.cycleNumber}`,
            metadata: { groupId: sending.groupId, cycleNumber: sending.cycleNumber, providerReference: providerRef },
          });
        }

        await tx.insert(adminAuditLogs).values({
          adminUserId: req.dbUser!.id,
          action: 'mukando_payout_sent',
          targetType: 'mukando_payout',
          targetId: String(sending.id),
          detailsJson: { from: 'SENDING', to: 'SENT', providerRef, amountUsd: roundMoneyUsd(sending.amountUsd) },
        });
      });

      return res.json({
        status: 'SENT',
        providerReference: providerRef,
        amountUsd: sending.amountUsd,
        feeUsd: sending.feeUsd,
      });
    } catch (err) {
      console.error('Dispatch Mukando payout error:', err);
      await db
        .update(mukandoPayouts)
        .set({
          status: 'RECONCILIATION_REQUIRED',
          lastError: 'Unexpected server error during dispatch; verify with provider before retrying.',
          updatedAt: new Date(),
        })
        .where(and(eq(mukandoPayouts.id, payoutId), eq(mukandoPayouts.status, 'SENDING')))
        .catch(() => {});
      return res.status(500).json({ error: 'Payout dispatch encountered an error; reconcile before retrying.' });
    }
  }
);

/**
 * POST /api/mukando/payouts/:id/reconcile (Admin only)
 * State machine: RECONCILIATION_REQUIRED -> SENT | FAILED with mandatory audit record.
 */
router.post(
  '/mukando/payouts/:id/reconcile',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res: Response) => {
    const payoutId = Number(req.params.id);
    const resolution = String(req.body?.resolution || '').trim().toUpperCase();
    const providerRef = String(req.body?.providerReference || '').trim().slice(0, 120);
    const note = String(req.body?.note || '').trim().slice(0, 240);

    if (!Number.isInteger(payoutId) || payoutId <= 0) {
      return res.status(400).json({ error: 'Valid payout ID required.' });
    }
    if (resolution !== 'SENT' && resolution !== 'FAILED') {
      return res.status(400).json({ error: 'Resolution must be SENT or FAILED.' });
    }
    if (resolution === 'SENT' && !providerRef) {
      return res.status(400).json({ error: 'A verified providerReference is required to reconcile as SENT.' });
    }
    if (!note) {
      return res.status(400).json({ error: 'A reconciliation note is required for the audit log.' });
    }

    try {
      const outcome = await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(mukandoPayouts)
          .set({
            status: resolution,
            providerReference: resolution === 'SENT' ? providerRef : undefined,
            lastError: resolution === 'FAILED' ? `Reconciled FAILED: ${note}` : '',
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(mukandoPayouts.id, payoutId),
              eq(mukandoPayouts.status, 'RECONCILIATION_REQUIRED')
            )
          )
          .returning();

        if (!updated) return null;

        if (resolution === 'SENT') {
          const payoutRef = updated.reference || `VUSPAY-${updated.id}`;
          const recRows: Array<typeof walletLedger.$inferInsert> = [
            {
              userId: updated.recipientUserId,
              groupId: updated.groupId,
              cycleNumber: updated.cycleNumber,
              type: 'PAYOUT',
              direction: 'DEBIT',
              amountUsd: roundMoneyUsd(updated.amountUsd),
              currency: MUKANDO_CURRENCY,
              reference: payoutRef,
              metadataJson: { providerReference: providerRef, reconciledBy: req.dbUser!.id, note },
            },
          ];
          if (roundMoneyUsd(updated.feeUsd) > 0) {
            recRows.push({
              userId: updated.recipientUserId,
              groupId: updated.groupId,
              cycleNumber: updated.cycleNumber,
              type: 'FEE',
              direction: 'DEBIT',
              amountUsd: roundMoneyUsd(updated.feeUsd),
              currency: MUKANDO_CURRENCY,
              reference: payoutRef,
              metadataJson: { feeType: 'mukando_payout_fee', providerReference: providerRef, reconciledBy: req.dbUser!.id },
            });
          }
          await tx.insert(walletLedger).values(recRows).onConflictDoNothing();

          await recordDoubleEntry(tx, {
            userId: updated.recipientUserId,
            reference: payoutRef,
            creditEntryType: 'mukando_payout_clearing',
            debitEntryType: 'mukando_payout_debit',
            amountUsd: roundMoneyUsd(updated.amountUsd),
            description: `Reconciled Mukando group ${updated.groupId} cycle ${updated.cycleNumber} payout`,
            metadata: { groupId: updated.groupId, cycleNumber: updated.cycleNumber, providerReference: providerRef, reconciledBy: req.dbUser!.id },
          });
          if (roundMoneyUsd(updated.feeUsd) > 0) {
            await recordDoubleEntry(tx, {
              userId: updated.recipientUserId,
              reference: payoutRef,
              creditEntryType: 'mukando_fee_revenue',
              debitEntryType: 'mukando_fee_debit',
              amountUsd: roundMoneyUsd(updated.feeUsd),
              description: `Reconciled Mukando payout fee for group ${updated.groupId} cycle ${updated.cycleNumber}`,
              metadata: { groupId: updated.groupId, cycleNumber: updated.cycleNumber, providerReference: providerRef, reconciledBy: req.dbUser!.id },
            });
          }
        }

        await tx.insert(adminAuditLogs).values({
          adminUserId: req.dbUser!.id,
          action: resolution === 'SENT' ? 'mukando_payout_reconciled_sent' : 'mukando_payout_reconciled_failed',
          targetType: 'mukando_payout',
          targetId: String(updated.id),
          detailsJson: { from: 'RECONCILIATION_REQUIRED', to: resolution, providerRef: providerRef || null, note },
        });

        return updated;
      });

      if (!outcome) {
        return res.status(409).json({ error: 'Payout is not in RECONCILIATION_REQUIRED state.' });
      }
      return res.json({ status: outcome.status, payout: outcome });
    } catch (err) {
      console.error('Reconcile Mukando payout error:', err);
      return res.status(500).json({ error: 'Could not reconcile payout.' });
    }
  }
);

/**
 * GET /api/wallet/ledger
 * Strictly read-only ledger view. Admins can view all entries (never edit/delete).
 * Members view only their own ledger entries. Balance is computed from ledger truth.
 */
router.get('/wallet/ledger', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const isAdmin = user.role === 'admin';
    const requestedGroupId = typeof req.query.groupId === 'string' ? req.query.groupId.trim() : '';
    const requestedUserId = isAdmin && req.query.userId ? Number(req.query.userId) : user.id;

    const conditions = [];
    if (!isAdmin || (req.query.userId && Number.isInteger(requestedUserId) && requestedUserId > 0)) {
      conditions.push(eq(walletLedger.userId, requestedUserId));
    }
    if (requestedGroupId) {
      conditions.push(eq(walletLedger.groupId, requestedGroupId));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const rows = whereClause
      ? await db
          .select()
          .from(walletLedger)
          .where(whereClause)
          .orderBy(desc(walletLedger.createdAt))
          .limit(200)
      : await db
          .select()
          .from(walletLedger)
          .orderBy(desc(walletLedger.createdAt))
          .limit(200);

    // Card 07.1: Always compute balance from the FULL ledger in SQL, never from the 200-row page.
    const aggQuery = db
      .select({
        netBalance: sql<number>`COALESCE(SUM(CASE WHEN ${walletLedger.direction} = 'CREDIT' THEN ${walletLedger.amountUsd} ELSE -${walletLedger.amountUsd} END), 0)::float`,
      })
      .from(walletLedger);
    const [agg] = whereClause ? await aggQuery.where(whereClause) : await aggQuery;
    const balanceUsd = roundMoneyUsd(Number(agg?.netBalance || 0));

    return res.json({
      readOnly: true,
      balanceUsd,
      entries: rows,
    });
  } catch (err) {
    console.error('Load wallet ledger error:', err);
    return res.status(500).json({ error: 'Unable to load wallet ledger.' });
  }
});

/**
 * POST /api/mukando/rounds/:groupId/:cycle/close (Admin only)
 * Closes a round, marks unpaid snapshot members as MISSED, computes shortfall = collected only,
 * and flags missed members for admin removal review.
 */
router.post(
  '/mukando/rounds/:groupId/:cycle/close',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res: Response) => {
    const groupIdNum = Number(req.params.groupId);
    const cycleNumber = Math.floor(Number(req.params.cycle));
    if (!Number.isInteger(groupIdNum) || groupIdNum <= 0 || !Number.isInteger(cycleNumber) || cycleNumber <= 0) {
      return res.status(400).json({ error: 'Valid groupId and cycle are required.' });
    }
    try {
      const result = await closeMukandoRound({
        groupIdNum,
        cycleNumber,
        adminUserId: req.dbUser!.id,
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json({ ok: true, round: result.round, summary: result.summary });
    } catch (err) {
      console.error('Close Mukando round error:', err);
      return res.status(500).json({ error: 'Could not close Mukando round.' });
    }
  }
);

/**
 * GET /api/mukando/groups/:groupId/late-batches
 * Original recipient sees their own pending late batches (amount & next due window date);
 * admins see all batches for the group.
 */
router.get(
  '/mukando/groups/:groupId/late-batches',
  requireAuth,
  requireVerifiedAccount,
  async (req: AuthRequest, res: Response) => {
    const groupIdNum = Number(req.params.groupId);
    if (!Number.isInteger(groupIdNum) || groupIdNum <= 0) {
      return res.status(400).json({ error: 'Invalid groupId.' });
    }
    try {
      const isAdmin = req.dbUser!.role === 'admin';
      const viewerId = req.dbUser!.id;
      if (!isAdmin) {
        const access = await loadGroupForMember(groupIdNum, viewerId);
        if (!access) return res.status(404).json({ error: 'Mukando group not found.' });
        if (!access.isMember) return res.status(403).json({ error: 'Not a member of this group.' });
      }
      const groupIdStr = String(groupIdNum);
      const rows = await db
        .select()
        .from(mukandoLateBatches)
        .where(
          isAdmin
            ? eq(mukandoLateBatches.groupId, groupIdStr)
            : and(eq(mukandoLateBatches.groupId, groupIdStr), eq(mukandoLateBatches.recipientUserId, viewerId))
        )
        .orderBy(desc(mukandoLateBatches.createdAt));

      return res.json({
        currency: MUKANDO_CURRENCY,
        batches: rows,
        nextPayoutWindowDate: computeNextPayoutWindow().toISOString(),
      });
    } catch (err) {
      console.error('Load Mukando late batches error:', err);
      return res.status(500).json({ error: 'Unable to load late Mukando batches.' });
    }
  }
);

/**
 * POST /api/mukando/groups/:groupId/members/:memberId/remove (Admin only)
 * Removes a member starting NEXT cycle only; never erases past missed obligations.
 */
router.post(
  '/mukando/groups/:groupId/members/:memberId/remove',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res: Response) => {
    const groupIdNum = Number(req.params.groupId);
    const memberId = Number(req.params.memberId);
    const note = String(req.body?.note || '').trim();
    if (!Number.isInteger(groupIdNum) || groupIdNum <= 0 || !Number.isInteger(memberId) || memberId <= 0) {
      return res.status(400).json({ error: 'Valid groupId and memberId are required.' });
    }
    try {
      const result = await decideRemoveMukandoMember({
        groupIdNum,
        memberId,
        adminUserId: req.dbUser!.id,
        note,
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json({ ok: true, member: result.member });
    } catch (err) {
      console.error('Remove Mukando member error:', err);
      return res.status(500).json({ error: 'Could not remove member.' });
    }
  }
);

// --- Step 2: Verified Payout Numbers & Manual Maker-Checker Mukando Payouts ---

router.get('/payout-account', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const [account] = await db
      .select({
        id: payoutAccounts.id,
        currency: payoutAccounts.currency,
        method: payoutAccounts.method,
        phoneMasked: payoutAccounts.phoneMasked,
        status: payoutAccounts.status,
        pendingMethod: payoutAccounts.pendingMethod,
        pendingPhoneMasked: payoutAccounts.pendingPhoneMasked,
        pendingNote: payoutAccounts.pendingNote,
        reviewNote: payoutAccounts.reviewNote,
        requestedAt: payoutAccounts.requestedAt,
        reviewedAt: payoutAccounts.reviewedAt,
      })
      .from(payoutAccounts)
      .where(eq(payoutAccounts.userId, req.dbUser!.id))
      .limit(1);
    return res.json({ currency: MUKANDO_CURRENCY, payoutAccount: account || null });
  } catch (err) {
    console.error('Load payout account error:', err);
    return res.status(500).json({ error: 'Could not load payout account.' });
  }
});

router.post(
  '/payout-account',
  requireAuth,
  requireVerifiedAccount,
  async (req: AuthRequest, res: Response) => {
    if (hasForbiddenPinField(req.body)) {
      return res.status(400).json({
        error: 'Never enter or send your mobile money PIN.',
      });
    }
    try {
      const result = await submitPayoutAccountRequest({
        userId: req.dbUser!.id,
        method: req.body?.method,
        phone: req.body?.phone,
        currency: req.body?.currency,
        note: req.body?.note,
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.status(result.isChangeRequest ? 200 : 201).json({
        ok: true,
        isChangeRequest: result.isChangeRequest,
        payoutAccount: {
          id: result.account.id,
          currency: result.account.currency,
          method: result.account.method,
          phoneMasked: result.account.phoneMasked,
          status: result.account.status,
          pendingMethod: result.account.pendingMethod,
          pendingPhoneMasked: result.account.pendingPhoneMasked,
          reviewNote: result.account.reviewNote,
        },
        message: result.isChangeRequest
          ? 'Payout number change submitted for staff review. Your current verified number remains active.'
          : 'Payout number submitted for staff verification.',
      });
    } catch (err) {
      console.error('Submit payout account error:', err);
      return res.status(500).json({ error: 'Could not save payout number.' });
    }
  }
);

router.get('/admin/payout-accounts', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select({
        id: payoutAccounts.id,
        userId: payoutAccounts.userId,
        currency: payoutAccounts.currency,
        method: payoutAccounts.method,
        phoneMasked: payoutAccounts.phoneMasked,
        status: payoutAccounts.status,
        pendingMethod: payoutAccounts.pendingMethod,
        pendingPhoneMasked: payoutAccounts.pendingPhoneMasked,
        pendingNote: payoutAccounts.pendingNote,
        reviewedByUserId: payoutAccounts.reviewedByUserId,
        reviewedAt: payoutAccounts.reviewedAt,
        reviewNote: payoutAccounts.reviewNote,
        requestedAt: payoutAccounts.requestedAt,
      })
      .from(payoutAccounts)
      .orderBy(desc(payoutAccounts.requestedAt))
      .limit(150);
    return res.json({ currency: MUKANDO_CURRENCY, payoutAccounts: rows });
  } catch (err) {
    console.error('List admin payout accounts error:', err);
    return res.status(500).json({ error: 'Could not load payout accounts.' });
  }
});

router.post(
  '/admin/payout-accounts/:id/review',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res: Response) => {
    const accountId = Number(req.params.id);
    const decision = String(req.body?.decision || '').trim().toLowerCase();
    if (!Number.isInteger(accountId) || accountId <= 0) {
      return res.status(400).json({ error: 'Valid payout account ID is required.' });
    }
    if (decision !== 'approve' && decision !== 'reject') {
      return res.status(400).json({ error: 'Decision must be approve or reject.' });
    }
    try {
      const result = await reviewPayoutAccount({
        accountId,
        adminUserId: req.dbUser!.id,
        decision,
        note: req.body?.note,
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json({ ok: true, payoutAccount: result.account });
    } catch (err) {
      console.error('Review payout account error:', err);
      return res.status(500).json({ error: 'Could not review payout account.' });
    }
  }
);

router.get('/admin/mukando/payouts', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const [payouts, lateBatches] = await Promise.all([
      listMukandoPayoutsForAdmin(),
      db.select().from(mukandoLateBatches).orderBy(desc(mukandoLateBatches.createdAt)).limit(100),
    ]);
    return res.json({
      currency: MUKANDO_CURRENCY,
      nextPayoutWindowDate: computeNextPayoutWindow().toISOString(),
      payouts,
      lateBatches,
    });
  } catch (err) {
    console.error('List admin Mukando payouts error:', err);
    return res.status(500).json({ error: 'Could not load Mukando payouts.' });
  }
});

router.post(
  '/admin/mukando/payouts/prepare',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res: Response) => {
    const currCheck = validateMukandoCurrency(req.body?.currency);
    if (!currCheck.ok) return res.status(400).json({ error: currCheck.error });
    try {
      const result = await prepareMukandoRoundPayout({
        groupId: String(req.body?.groupId || ''),
        cycleNumber: Number(req.body?.cycleNumber || 0),
        preparerUserId: req.dbUser!.id,
        transferFeeUsd: req.body?.transferFeeUsd !== undefined ? Number(req.body.transferFeeUsd) : 0,
        note: req.body?.note,
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.status(201).json({ ok: true, payout: result.payout, breakdown: result.breakdown });
    } catch (err) {
      console.error('Prepare Mukando payout error:', err);
      return res.status(500).json({ error: 'Could not prepare Mukando payout.' });
    }
  }
);

router.post(
  '/admin/mukando/late-batches/:batchId/prepare',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res: Response) => {
    const batchId = Number(req.params.batchId);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      return res.status(400).json({ error: 'Valid batchId is required.' });
    }
    const currCheck = validateMukandoCurrency(req.body?.currency);
    if (!currCheck.ok) return res.status(400).json({ error: currCheck.error });
    try {
      const result = await prepareMukandoLateBatchPayout({
        batchId,
        preparerUserId: req.dbUser!.id,
        transferFeeUsd: req.body?.transferFeeUsd !== undefined ? Number(req.body.transferFeeUsd) : 0,
        note: req.body?.note,
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.status(201).json({ ok: true, payout: result.payout, breakdown: result.breakdown });
    } catch (err) {
      console.error('Prepare late batch payout error:', err);
      return res.status(500).json({ error: 'Could not prepare late batch payout.' });
    }
  }
);

router.post(
  '/admin/mukando/payouts/:id/approve',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res: Response) => {
    const payoutId = Number(req.params.id);
    const decision = String(req.body?.decision || '').trim().toLowerCase();
    if (!Number.isInteger(payoutId) || payoutId <= 0) {
      return res.status(400).json({ error: 'Valid payout ID is required.' });
    }
    if (decision !== 'approve' && decision !== 'reject') {
      return res.status(400).json({ error: 'Decision must be approve or reject.' });
    }
    try {
      const result = await approveMukandoPayout({
        payoutId,
        approverUserId: req.dbUser!.id,
        decision,
        reason: req.body?.reason,
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json({ ok: true, payout: result.payout });
    } catch (err) {
      console.error('Approve Mukando payout error:', err);
      return res.status(500).json({ error: 'Could not review Mukando payout.' });
    }
  }
);

router.post(
  '/admin/mukando/payouts/:id/confirm-paid',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res: Response) => {
    const payoutId = Number(req.params.id);
    if (!Number.isInteger(payoutId) || payoutId <= 0) {
      return res.status(400).json({ error: 'Valid payout ID is required.' });
    }
    try {
      const result = await confirmMukandoPayoutPaid({
        payoutId,
        confirmerUserId: req.dbUser!.id,
        providerReference: String(req.body?.providerReference || ''),
        evidenceNote: String(req.body?.evidenceNote || ''),
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json({ ok: true, payout: result.payout });
    } catch (err) {
      console.error('Confirm Mukando payout paid error:', err);
      return res.status(500).json({ error: 'Could not confirm Mukando payout.' });
    }
  }
);

router.post(
  '/admin/mukando/payouts/:id/fail',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res: Response) => {
    const payoutId = Number(req.params.id);
    if (!Number.isInteger(payoutId) || payoutId <= 0) {
      return res.status(400).json({ error: 'Valid payout ID is required.' });
    }
    try {
      const result = await recordMukandoPayoutFailure({
        payoutId,
        adminUserId: req.dbUser!.id,
        reason: String(req.body?.reason || ''),
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json({ ok: true, payout: result.payout });
    } catch (err) {
      console.error('Record Mukando payout failure error:', err);
      return res.status(500).json({ error: 'Could not record payout failure.' });
    }
  }
);

export { router as mukandoMoneyRouter };
export default router;
