import { and, asc, eq, inArray, sql } from 'drizzle-orm';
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
  type MukandoRoundMemberSnapshot,
} from '../db/schema.ts';
import { recordAuditEvent } from './auditLogService.ts';
import { recordDoubleEntry } from './ledger.ts';
import { isPaynowPaidStatus, roundMoneyUsd, verifyExactUsdAmount } from './paynow.ts';

/** Launch rule: Vusani takes NO cut on Mukando ($0.00 fee). */
export const MUKANDO_VUSANI_FEE_USD = 0;
export const MUKANDO_CURRENCY = 'USD' as const;
export const MUKANDO_LATE_BATCH_THRESHOLD_USD = 10;
export const MUKANDO_LATE_BATCH_MAX_AGE_DAYS = 7;

const REVERSAL_STATUSES = new Set(['reversed', 'refunded', 'chargeback', 'disputed']);
const FAILED_STATUSES = new Set(['cancelled', 'failed']);

/**
 * Validates currency is strictly USD in v1. Rejects ZiG, ZWL, EUR, etc.
 */
export function validateMukandoCurrency(
  raw: unknown
): { ok: true; currency: 'USD' } | { ok: false; error: string } {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { ok: true, currency: 'USD' };
  }
  const clean = String(raw).trim().toUpperCase();
  if (clean !== 'USD') {
    return {
      ok: false,
      error: `Unsupported currency "${clean}". Mukando accepts USD only in v1.`,
    };
  }
  return { ok: true, currency: 'USD' };
}

/**
 * Twice-weekly manual payout window (Tuesday & Friday at 12:00 UTC).
 */
export function computeNextPayoutWindow(fromDate: Date = new Date()): Date {
  const base = new Date(Date.UTC(
    fromDate.getUTCFullYear(),
    fromDate.getUTCMonth(),
    fromDate.getUTCDate(),
    12, 0, 0, 0
  ));
  // JS getUTCDay(): 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat
  for (let offset = 0; offset <= 7; offset += 1) {
    const candidate = new Date(base.getTime() + offset * 86_400_000);
    const day = candidate.getUTCDay();
    if ((day === 2 || day === 5) && candidate.getTime() > fromDate.getTime()) {
      return candidate;
    }
  }
  return new Date(base.getTime() + 3 * 86_400_000);
}

/**
 * Computes round deadline from group cycle ('weekly' = 7 days, 'monthly' = 30 days).
 */
export function computeRoundDeadline(cycle: string, startDate: Date = new Date()): Date {
  const days = String(cycle).trim().toLowerCase() === 'monthly' ? 30 : 7;
  return new Date(startDate.getTime() + days * 86_400_000);
}

/**
 * Late Mukando batches release for the next twice-weekly payout window once EITHER:
 * - accumulated gross >= $10.00 USD, OR
 * - oldest late contribution age >= 7 days.
 */
export function evaluateLateBatchReadiness(input: {
  grossAmountUsd: number;
  oldestPaidAt: Date;
  now?: Date;
}): 'ACCUMULATING' | 'READY_NEXT_WINDOW' {
  const now = input.now ?? new Date();
  const ageMs = now.getTime() - input.oldestPaidAt.getTime();
  const ageDays = ageMs / 86_400_000;
  if (roundMoneyUsd(input.grossAmountUsd) >= MUKANDO_LATE_BATCH_THRESHOLD_USD) {
    return 'READY_NEXT_WINDOW';
  }
  if (ageDays >= MUKANDO_LATE_BATCH_MAX_AGE_DAYS) {
    return 'READY_NEXT_WINDOW';
  }
  return 'ACCUMULATING';
}

export function buildMemberSnapshot(
  members: Array<{
    id: number;
    memberUserId: number | null;
    memberRef: string;
    role: string;
    membershipStatus?: string | null;
  }>
): MukandoRoundMemberSnapshot[] {
  return members
    .filter((m) => (m.membershipStatus || 'active') !== 'removed')
    .map((m, idx) => ({
      memberId: m.id,
      memberUserId: m.memberUserId,
      memberRef: m.memberRef,
      role: m.role,
      position: idx,
    }));
}

export function computeShortfallSummary(input: {
  expectedCount: number;
  amountUsd: number;
  collectedUsd: number;
}): {
  expectedTotalUsd: number;
  collectedUsd: number;
  shortfallUsd: number;
  payoutEligibleUsd: number;
  isShortfall: boolean;
} {
  const expectedTotalUsd = roundMoneyUsd(Math.max(0, input.expectedCount) * Math.max(0, input.amountUsd));
  const collectedUsd = roundMoneyUsd(Math.max(0, input.collectedUsd));
  const shortfallUsd = roundMoneyUsd(Math.max(0, expectedTotalUsd - collectedUsd));
  return {
    expectedTotalUsd,
    collectedUsd,
    shortfallUsd,
    payoutEligibleUsd: collectedUsd, // Never top up a shortfall
    isShortfall: shortfallUsd > 0,
  };
}

/**
 * Privacy filter: non-admin members see ONLY their own contribution details
 * plus aggregate group progress — never other members' references, phones, or amounts.
 */
export function filterContributionsForViewer<
  T extends { memberUserId: number; reference?: string | null; phone?: string | null; [k: string]: unknown }
>(contributions: T[], viewerUserId: number, isAdmin: boolean): Array<Record<string, unknown>> {
  if (isAdmin) return contributions;
  return contributions
    .filter((c) => c.memberUserId === viewerUserId)
    .map(({ phone: _hiddenPhone, pollUrl: _hiddenPoll, ...own }) => own);
}

/**
 * Gets or atomically creates the locked snapshot row for (groupId, cycleNumber).
 * Once created, member joins/leaves apply to the NEXT cycle only.
 */
export async function getOrCreateRoundSnapshotTx(
  tx: any,
  groupIdNum: number,
  cycleNumber: number
): Promise<{
  round: typeof mukandoRounds.$inferSelect;
  group: typeof mukandoGroups.$inferSelect;
} | null> {
  const [group] = await tx
    .select()
    .from(mukandoGroups)
    .where(eq(mukandoGroups.id, groupIdNum))
    .limit(1);
  if (!group) return null;

  const groupIdStr = String(group.id);
  const [existing] = await tx
    .select()
    .from(mukandoRounds)
    .where(and(eq(mukandoRounds.groupId, groupIdStr), eq(mukandoRounds.cycleNumber, cycleNumber)))
    .for('update')
    .limit(1);
  if (existing) {
    return { round: existing, group };
  }

  const allMembers = await tx
    .select()
    .from(mukandoGroupMembers)
    .where(eq(mukandoGroupMembers.groupId, group.id))
    .orderBy(asc(mukandoGroupMembers.id));

  // Members marked pending_leave exit BEFORE the next cycle snapshot is created;
  // active members stay locked in this snapshot.
  const activeMembers = allMembers.filter(
    (m: any) => (m.membershipStatus || 'active') === 'active'
  );
  const snapshot = buildMemberSnapshot(activeMembers);
  const recipient =
    snapshot.length > 0 ? snapshot[(cycleNumber - 1) % snapshot.length] : null;
  const amountUsd = roundMoneyUsd(Number(group.contributionUsd || 0));
  const deadlineAt = computeRoundDeadline(group.cycle, new Date());

  const [created] = await tx
    .insert(mukandoRounds)
    .values({
      groupId: groupIdStr,
      cycleNumber,
      currency: MUKANDO_CURRENCY,
      amountUsd,
      membersSnapshotJson: snapshot,
      recipientUserId: recipient?.memberUserId ?? group.ownerUserId,
      recipientRef: recipient?.memberRef || 'Owner',
      deadlineAt,
      status: 'open',
      expectedCount: snapshot.length,
      paidCount: 0,
      collectedUsd: 0,
      shortfallUsd: roundMoneyUsd(snapshot.length * amountUsd),
      missedMemberIdsJson: [],
      isFrozen: false,
      freezeReason: '',
    })
    .onConflictDoNothing()
    .returning();

  if (created) {
    await recordAuditEvent(tx, {
      actorRole: 'system',
      action: 'mukando.round_snapshot_created',
      entityType: 'mukando_round',
      entityId: `${groupIdStr}:${cycleNumber}`,
      reference: `MUKRND-${groupIdStr}-${cycleNumber}`,
      currency: 'USD',
      details: {
        expectedCount: snapshot.length,
        amountUsd,
        recipientUserId: created.recipientUserId,
        deadlineAt: deadlineAt.toISOString(),
      },
    });
    return { round: created, group };
  }

  const [refetched] = await tx
    .select()
    .from(mukandoRounds)
    .where(and(eq(mukandoRounds.groupId, groupIdStr), eq(mukandoRounds.cycleNumber, cycleNumber)))
    .for('update')
    .limit(1);
  return { round: refetched, group };
}

/**
 * Adds a confirmed late contribution into a late-payout batch for the ORIGINAL snapshot recipient.
 * Never routes late payments to anyone else or into Available balance.
 */
async function attachLateContributionToBatchTx(
  tx: any,
  input: {
    round: typeof mukandoRounds.$inferSelect;
    contributionId: number;
    amountUsd: number;
    paidAt: Date;
  }
) {
  const recipientUserId = Number(input.round.recipientUserId);
  if (!recipientUserId) return null;

  const [existing] = await tx
    .select()
    .from(mukandoLateBatches)
    .where(
      and(
        eq(mukandoLateBatches.groupId, input.round.groupId),
        eq(mukandoLateBatches.originalCycleNumber, input.round.cycleNumber),
        eq(mukandoLateBatches.recipientUserId, recipientUserId),
        inArray(mukandoLateBatches.status, ['ACCUMULATING', 'READY_NEXT_WINDOW'])
      )
    )
    .for('update')
    .limit(1);

  if (existing) {
    const ids = Array.isArray(existing.contributionIdsJson) ? [...existing.contributionIdsJson] : [];
    if (ids.includes(input.contributionId)) return existing;
    ids.push(input.contributionId);
    const gross = roundMoneyUsd(Number(existing.grossAmountUsd || 0) + input.amountUsd);
    const oldestPaidAt =
      new Date(existing.oldestPaidAt).getTime() < input.paidAt.getTime()
        ? new Date(existing.oldestPaidAt)
        : input.paidAt;
    const feeUsd = roundMoneyUsd(Number(existing.feeUsd || 0));
    const netAmountUsd = roundMoneyUsd(Math.max(0, gross - feeUsd));
    const nextStatus = evaluateLateBatchReadiness({ grossAmountUsd: gross, oldestPaidAt, now: input.paidAt });
    const dueWindowAt =
      nextStatus === 'READY_NEXT_WINDOW'
        ? computeNextPayoutWindow(input.paidAt)
        : computeNextPayoutWindow(new Date(oldestPaidAt.getTime() + MUKANDO_LATE_BATCH_MAX_AGE_DAYS * 86_400_000));

    const [updated] = await tx
      .update(mukandoLateBatches)
      .set({
        contributionIdsJson: ids,
        grossAmountUsd: gross,
        netAmountUsd,
        oldestPaidAt,
        dueWindowAt,
        status: nextStatus,
        updatedAt: new Date(),
      })
      .where(eq(mukandoLateBatches.id, existing.id))
      .returning();

    await recordAuditEvent(tx, {
      actorRole: 'system',
      action: 'mukando.late_batch_updated',
      entityType: 'mukando_late_batch',
      entityId: updated.id,
      reference: `MUKLATE-${updated.groupId}-${updated.originalCycleNumber}-${updated.id}`,
      currency: 'USD',
      details: {
        contributionId: input.contributionId,
        recipientUserId,
        grossAmountUsd: gross,
        feeUsd,
        netAmountUsd,
        status: nextStatus,
        dueWindowAt: dueWindowAt.toISOString(),
      },
    });
    return updated;
  }

  const gross = roundMoneyUsd(input.amountUsd);
  const nextStatus = evaluateLateBatchReadiness({
    grossAmountUsd: gross,
    oldestPaidAt: input.paidAt,
    now: input.paidAt,
  });
  const dueWindowAt =
    nextStatus === 'READY_NEXT_WINDOW'
      ? computeNextPayoutWindow(input.paidAt)
      : computeNextPayoutWindow(new Date(input.paidAt.getTime() + MUKANDO_LATE_BATCH_MAX_AGE_DAYS * 86_400_000));

  const [created] = await tx
    .insert(mukandoLateBatches)
    .values({
      groupId: input.round.groupId,
      originalCycleNumber: input.round.cycleNumber,
      recipientUserId,
      recipientRef: input.round.recipientRef || '',
      currency: 'USD',
      contributionIdsJson: [input.contributionId],
      grossAmountUsd: gross,
      feeUsd: 0,
      netAmountUsd: gross,
      oldestPaidAt: input.paidAt,
      dueWindowAt,
      status: nextStatus,
    })
    .returning();

  await recordAuditEvent(tx, {
    actorRole: 'system',
    action: 'mukando.late_batch_created',
    entityType: 'mukando_late_batch',
    entityId: created.id,
    reference: `MUKLATE-${created.groupId}-${created.originalCycleNumber}-${created.id}`,
    currency: 'USD',
    details: {
      contributionId: input.contributionId,
      recipientUserId,
      grossAmountUsd: gross,
      status: nextStatus,
      dueWindowAt: dueWindowAt.toISOString(),
    },
  });
  return created;
}

export type SettleMukandoOutcome =
  | 'not_found'
  | 'duplicate'
  | 'currency_mismatch'
  | 'amount_mismatch'
  | 'reversed'
  | 'failed'
  | 'paid'
  | 'ignored';

/**
 * Hardened server-authoritative Mukando settlement used by Paynow webhook & poll.
 * Enforces USD-only, exact integer-cent match, idempotency, mismatch hold, reversal freeze,
 * round snapshots, late-batch routing to original recipient, and $0 Vusani fee.
 */
export async function settleMukandoContributionStrict(params: {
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
  const reference = params.reference.trim();
  const normalizedStatus = params.providerStatus.trim().toLowerCase();
  const providerCurrency = String(params.currency || 'USD').trim().toUpperCase() || 'USD';
  const providerRef = String(params.providerReference || '').trim().slice(0, 120);
  const now = params.now ?? new Date();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(mukandoContributions)
      .where(eq(mukandoContributions.reference, reference))
      .for('update')
      .limit(1);

    if (!existing) {
      return { outcome: 'not_found' as const };
    }

    // Reversal / chargeback / dispute MUST freeze the round & any payout for that round!
    if (REVERSAL_STATUSES.has(normalizedStatus)) {
      if (existing.status === 'REVERSED') {
        return { outcome: 'duplicate' as const, frozen: true };
      }
      const freezeReason = `Contribution ${reference} reported ${normalizedStatus} by Paynow.`;
      await tx
        .update(mukandoContributions)
        .set({
          status: 'REVERSED',
          reviewRequired: true,
          reversedAt: now,
          providerReference: providerRef || existing.providerReference,
          providerCurrency,
          mismatchReason: freezeReason,
          updatedAt: now,
        })
        .where(eq(mukandoContributions.id, existing.id));

      // Freeze any round snapshot and any payout tied to this round
      await tx
        .update(mukandoRounds)
        .set({ isFrozen: true, freezeReason, status: 'frozen', updatedAt: now })
        .where(
          and(
            eq(mukandoRounds.groupId, existing.groupId),
            eq(mukandoRounds.cycleNumber, existing.cycleNumber)
          )
        );
      await tx
        .update(mukandoPayouts)
        .set({ isFrozen: true, freezeReason, status: 'FROZEN', updatedAt: now })
        .where(
          and(
            eq(mukandoPayouts.groupId, existing.groupId),
            eq(mukandoPayouts.cycleNumber, existing.cycleNumber),
            inArray(mukandoPayouts.status, ['QUEUED', 'FAILED', 'RECONCILIATION_REQUIRED'])
          )
        );
      await tx
        .update(mukandoLateBatches)
        .set({ status: 'FROZEN', updatedAt: now })
        .where(
          and(
            eq(mukandoLateBatches.groupId, existing.groupId),
            eq(mukandoLateBatches.originalCycleNumber, existing.cycleNumber),
            inArray(mukandoLateBatches.status, ['ACCUMULATING', 'READY_NEXT_WINDOW', 'QUEUED_PAYOUT'])
          )
        );

      // Append offsetting REVERSAL row if the contribution had previously been PAID
      if (existing.status === 'PAID') {
        const revRef = `${reference}-REV`;
        await tx
          .insert(walletLedger)
          .values({
            userId: existing.memberUserId,
            groupId: existing.groupId,
            cycleNumber: existing.cycleNumber,
            type: 'REVERSAL',
            direction: 'DEBIT',
            amountUsd: roundMoneyUsd(existing.amountUsd),
            currency: 'USD',
            reference: revRef,
            metadataJson: {
              originalReference: reference,
              providerStatus: normalizedStatus,
              providerReference: providerRef,
            },
          })
          .onConflictDoNothing();

        await recordDoubleEntry(tx, {
          userId: existing.memberUserId,
          reference: revRef,
          creditEntryType: 'mukando_contribution_clearing',
          debitEntryType: 'mukando_contribution_reversal',
          amountUsd: roundMoneyUsd(existing.amountUsd),
          description: `Reversal of Mukando contribution ${reference} (${normalizedStatus})`,
          metadata: { groupId: existing.groupId, cycleNumber: existing.cycleNumber, providerRef },
        });
      }

      await recordAuditEvent(tx, {
        actorRole: 'provider',
        action: 'mukando.contribution_reversed',
        entityType: 'mukando_contribution',
        entityId: existing.id,
        reference,
        currency: 'USD',
        details: { groupId: existing.groupId, cycleNumber: existing.cycleNumber, providerStatus: normalizedStatus, providerRef },
      });
      return { outcome: 'reversed' as const, frozen: true };
    }

    if (existing.status === 'PAID') {
      return { outcome: 'duplicate' as const };
    }

    if (FAILED_STATUSES.has(normalizedStatus)) {
      await tx
        .update(mukandoContributions)
        .set({ status: 'FAILED', updatedAt: now })
        .where(and(eq(mukandoContributions.id, existing.id), eq(mukandoContributions.status, 'PENDING')));
      await recordAuditEvent(tx, {
        actorRole: 'provider',
        action: 'mukando.contribution_failed',
        entityType: 'mukando_contribution',
        entityId: existing.id,
        reference,
        currency: 'USD',
        details: { providerStatus: normalizedStatus },
      });
      return { outcome: 'failed' as const };
    }

    if (!isPaynowPaidStatus(normalizedStatus)) {
      return { outcome: 'ignored' as const };
    }

    // Reject non-USD currency from provider and hold/flag for review
    if (providerCurrency !== 'USD') {
      const reason = `Expected USD, provider reported ${providerCurrency}.`;
      await tx
        .update(mukandoContributions)
        .set({
          status: 'AMOUNT_MISMATCH',
          providerCurrency,
          reviewRequired: true,
          mismatchReason: reason,
          providerReference: providerRef || existing.providerReference,
          updatedAt: now,
        })
        .where(eq(mukandoContributions.id, existing.id));
      await recordAuditEvent(tx, {
        actorRole: 'provider',
        action: 'mukando.currency_mismatch',
        entityType: 'mukando_contribution',
        entityId: existing.id,
        reference,
        currency: 'USD',
        details: { providerCurrency, reason },
      });
      return { outcome: 'currency_mismatch' as const };
    }

    // Reject amount mismatch and hold/flag for staff review + freeze payout
    if (
      typeof params.paidAmountUsd !== 'number' ||
      !Number.isFinite(params.paidAmountUsd) ||
      !verifyExactUsdAmount(params.paidAmountUsd, existing.amountUsd)
    ) {
      const reason = `Expected $${roundMoneyUsd(existing.amountUsd).toFixed(2)} USD, received ${params.paidAmountUsd ?? 'missing'}.`;
      await tx
        .update(mukandoContributions)
        .set({
          status: 'AMOUNT_MISMATCH',
          receivedAmountUsd: Number.isFinite(params.paidAmountUsd) ? Number(params.paidAmountUsd) : null,
          providerCurrency,
          reviewRequired: true,
          mismatchReason: reason,
          providerReference: providerRef || existing.providerReference,
          updatedAt: now,
        })
        .where(eq(mukandoContributions.id, existing.id));
      await tx
        .update(mukandoPayouts)
        .set({ isFrozen: true, freezeReason: reason, status: 'FROZEN', updatedAt: now })
        .where(
          and(
            eq(mukandoPayouts.groupId, existing.groupId),
            eq(mukandoPayouts.cycleNumber, existing.cycleNumber),
            inArray(mukandoPayouts.status, ['QUEUED', 'FAILED'])
          )
        );
      await recordAuditEvent(tx, {
        actorRole: 'provider',
        action: 'mukando.amount_mismatch',
        entityType: 'mukando_contribution',
        entityId: existing.id,
        reference,
        currency: 'USD',
        details: { expectedUsd: existing.amountUsd, receivedUsd: params.paidAmountUsd ?? null, reason },
      });
      return { outcome: 'amount_mismatch' as const, frozen: true };
    }

    // Load/create round snapshot so we know whether this payment is on-time or late
    const groupIdNum = Number(existing.groupId);
    const snap = Number.isInteger(groupIdNum) && groupIdNum > 0
      ? await getOrCreateRoundSnapshotTx(tx, groupIdNum, existing.cycleNumber)
      : null;

    const round = snap?.round || null;
    const isLate = Boolean(
      round &&
        (['closed', 'shortfall', 'complete'].includes(round.status) ||
          new Date(round.deadlineAt).getTime() < now.getTime())
    );

    const [updated] = await tx
      .update(mukandoContributions)
      .set({
        status: 'PAID',
        paidAt: now,
        receivedAmountUsd: roundMoneyUsd(params.paidAmountUsd),
        providerCurrency: 'USD',
        providerReference: providerRef || existing.providerReference,
        isLate,
        reviewRequired: false,
        mismatchReason: '',
        updatedAt: now,
      })
      .where(
        and(
          eq(mukandoContributions.id, existing.id),
          inArray(mukandoContributions.status, ['PENDING', 'MISSED', 'FAILED'])
        )
      )
      .returning();

    if (!updated) {
      return { outcome: 'duplicate' as const };
    }

    // Record in wallet_ledger (currency USD; never counted as Available Wallet balance)
    await tx
      .insert(walletLedger)
      .values({
        userId: updated.memberUserId,
        groupId: updated.groupId,
        cycleNumber: updated.cycleNumber,
        type: 'CONTRIBUTION',
        direction: 'CREDIT',
        amountUsd: roundMoneyUsd(updated.amountUsd),
        currency: 'USD',
        reference: updated.reference || reference,
        metadataJson: {
          source: 'paynow_server_confirmed',
          method: updated.method,
          providerStatus: normalizedStatus,
          providerReference: providerRef,
          isLate,
        },
      })
      .onConflictDoNothing();

    await recordDoubleEntry(tx, {
      userId: updated.memberUserId,
      reference: updated.reference || reference,
      creditEntryType: 'mukando_contribution_credit',
      debitEntryType: 'mukando_contribution_clearing',
      amountUsd: roundMoneyUsd(updated.amountUsd),
      description: `Mukando group ${updated.groupId} round ${updated.cycleNumber} contribution${isLate ? ' (late)' : ''}`,
      metadata: {
        groupId: updated.groupId,
        cycleNumber: updated.cycleNumber,
        source: 'paynow_server_confirmed',
        method: updated.method,
        isLate,
      },
    });

    let lateBatchId: number | null = null;
    if (round) {
      const paidAgg = await tx.execute(sql`
        SELECT COUNT(*)::int AS paid_count, COALESCE(SUM(amount_usd), 0)::float AS collected_usd
        FROM mukando_contributions
        WHERE group_id = ${updated.groupId}
          AND cycle_number = ${updated.cycleNumber}
          AND status = 'PAID'
      `);
      const paidCount = Number((paidAgg.rows?.[0] as any)?.paid_count || 0);
      const collectedUsd = roundMoneyUsd(Number((paidAgg.rows?.[0] as any)?.collected_usd || 0));
      const summary = computeShortfallSummary({
        expectedCount: round.expectedCount,
        amountUsd: round.amountUsd,
        collectedUsd,
      });

      const nextRoundStatus = round.isFrozen
        ? 'frozen'
        : paidCount >= round.expectedCount && round.expectedCount >= 2
          ? 'complete'
          : round.status;

      await tx
        .update(mukandoRounds)
        .set({
          paidCount,
          collectedUsd,
          shortfallUsd: summary.shortfallUsd,
          status: nextRoundStatus,
          updatedAt: now,
        })
        .where(eq(mukandoRounds.id, round.id));

      // Route late payments to original snapshot recipient inside a batched late payout
      if (isLate && round.recipientUserId) {
        const batch = await attachLateContributionToBatchTx(tx, {
          round,
          contributionId: updated.id,
          amountUsd: roundMoneyUsd(updated.amountUsd),
          paidAt: now,
        });
        lateBatchId = batch?.id ?? null;
      }
    }

    await recordAuditEvent(tx, {
      actorRole: 'provider',
      action: isLate ? 'mukando.late_contribution_paid' : 'mukando.contribution_paid',
      entityType: 'mukando_contribution',
      entityId: updated.id,
      reference,
      currency: 'USD',
      details: {
        groupId: updated.groupId,
        cycleNumber: updated.cycleNumber,
        amountUsd: roundMoneyUsd(updated.amountUsd),
        isLate,
        lateBatchId,
      },
    });

    // Semi-automated rule: NO automatic payout dispatch; NO $0.02 fee cut.
    return { outcome: 'paid' as const, isLate, payoutQueued: false, lateBatchId };
  });
}

/**
 * Closes a Mukando round at/after deadline.
 * Records every unpaid snapshot member as MISSED (never deletes their obligation),
 * computes shortfall (payout = collected only, never topped up), and flags missed members for admin review.
 */
export async function closeMukandoRound(input: {
  groupIdNum: number;
  cycleNumber: number;
  adminUserId: number;
}) {
  const now = new Date();
  return db.transaction(async (tx) => {
    const snap = await getOrCreateRoundSnapshotTx(tx, input.groupIdNum, input.cycleNumber);
    if (!snap) return { ok: false as const, status: 404, error: 'Mukando group not found.' };
    const { round } = snap;
    if (round.status === 'closed' || round.status === 'shortfall') {
      return { ok: false as const, status: 409, error: 'Round is already closed.' };
    }

    const contribs = await tx
      .select()
      .from(mukandoContributions)
      .where(
        and(
          eq(mukandoContributions.groupId, round.groupId),
          eq(mukandoContributions.cycleNumber, round.cycleNumber)
        )
      );

    const paidUserIds = new Set(
      contribs.filter((c) => c.status === 'PAID').map((c) => c.memberUserId)
    );
    const collectedUsd = roundMoneyUsd(
      contribs
        .filter((c) => c.status === 'PAID')
        .reduce((sum, c) => sum + Number(c.amountUsd || 0), 0)
    );

    const missedMemberIds: number[] = [];
    for (const member of round.membersSnapshotJson || []) {
      const paid = member.memberUserId !== null && paidUserIds.has(member.memberUserId);
      if (paid) continue;

      missedMemberIds.push(member.memberId);

      // Flag member for admin removal decision (never auto-remove, never erase obligation!)
      await tx
        .update(mukandoGroupMembers)
        .set({
          missedCount: sql`${mukandoGroupMembers.missedCount} + 1`,
          pendingRemovalReview: true,
        })
        .where(eq(mukandoGroupMembers.id, member.memberId));

      // Record MISSED row if linked user has no contribution row yet
      if (member.memberUserId !== null) {
        await tx
          .insert(mukandoContributions)
          .values({
            groupId: round.groupId,
            cycleNumber: round.cycleNumber,
            memberUserId: member.memberUserId,
            amountUsd: round.amountUsd,
            currency: 'USD',
            reference: `MISS-${round.groupId}-${round.cycleNumber}-${member.memberUserId}`,
            status: 'MISSED',
            method: 'ecocash',
          })
          .onConflictDoNothing();
      }
    }

    const summary = computeShortfallSummary({
      expectedCount: round.expectedCount,
      amountUsd: round.amountUsd,
      collectedUsd,
    });

    const finalStatus = round.isFrozen
      ? 'frozen'
      : missedMemberIds.length === 0 && round.expectedCount >= 2
        ? 'complete'
        : collectedUsd > 0
          ? 'shortfall'
          : 'closed';

    const [updated] = await tx
      .update(mukandoRounds)
      .set({
        paidCount: paidUserIds.size,
        collectedUsd,
        shortfallUsd: summary.shortfallUsd,
        missedMemberIdsJson: missedMemberIds,
        status: finalStatus,
        closedAt: now,
        updatedAt: now,
      })
      .where(eq(mukandoRounds.id, round.id))
      .returning();

    await tx.insert(adminAuditLogs).values({
      adminUserId: input.adminUserId,
      action: 'mukando_round_closed',
      targetType: 'mukando_round',
      targetId: `${round.groupId}:${round.cycleNumber}`,
      detailsJson: {
        status: finalStatus,
        collectedUsd,
        shortfallUsd: summary.shortfallUsd,
        missedCount: missedMemberIds.length,
        missedMemberIds,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: input.adminUserId,
      actorRole: 'admin',
      action: 'mukando.round_closed',
      entityType: 'mukando_round',
      entityId: `${round.groupId}:${round.cycleNumber}`,
      reference: `MUKRND-${round.groupId}-${round.cycleNumber}`,
      currency: 'USD',
      details: { status: finalStatus, collectedUsd, shortfallUsd: summary.shortfallUsd, missedCount: missedMemberIds.length },
    });

    return { ok: true as const, round: updated, summary };
  });
}

/**
 * Admin explicitly decides to remove a member (effective NEXT cycle only; never erases past missed obligations).
 */
export async function decideRemoveMukandoMember(input: {
  groupIdNum: number;
  memberId: number;
  adminUserId: number;
  note: string;
}) {
  const cleanNote = String(input.note || '').trim().slice(0, 300);
  if (cleanNote.length < 4) {
    return { ok: false as const, status: 400, error: 'Reason note is required (minimum 4 characters).' };
  }

  return db.transaction(async (tx) => {
    const [member] = await tx
      .select()
      .from(mukandoGroupMembers)
      .where(
        and(
          eq(mukandoGroupMembers.id, input.memberId),
          eq(mukandoGroupMembers.groupId, input.groupIdNum)
        )
      )
      .limit(1);
    if (!member) {
      return { ok: false as const, status: 404, error: 'Group member not found.' };
    }
    if (member.role === 'owner') {
      return { ok: false as const, status: 400, error: 'Cannot remove the group owner.' };
    }

    const [updated] = await tx
      .update(mukandoGroupMembers)
      .set({
        membershipStatus: 'removed',
        pendingRemovalReview: false,
      })
      .where(eq(mukandoGroupMembers.id, member.id))
      .returning();

    await tx.insert(adminAuditLogs).values({
      adminUserId: input.adminUserId,
      action: 'mukando_member_removed',
      targetType: 'mukando_group_member',
      targetId: String(member.id),
      detailsJson: { groupId: input.groupIdNum, missedCount: member.missedCount, note: cleanNote },
    });

    await recordAuditEvent(tx, {
      actorUserId: input.adminUserId,
      actorRole: 'admin',
      action: 'mukando.member_removed',
      entityType: 'mukando_group_member',
      entityId: member.id,
      reference: `MUKMEM-${input.groupIdNum}-${member.id}`,
      currency: 'USD',
      details: { missedCount: member.missedCount, note: cleanNote },
    });

    return { ok: true as const, member: updated };
  });
}
