import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  mukandoContributions,
  mukandoGroupMembers,
  mukandoGroups,
  mukandoLateBatches,
  mukandoPayouts,
  mukandoRounds,
  platformSettings,
  walletLedger,
} from '../db/schema.ts';
import {
  requireAuth,
  requireVerifiedAccount,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  MUKANDO_CURRENCY,
  MUKANDO_VUSANI_FEE_USD,
  computeNextPayoutWindow,
  validateMukandoCurrency,
} from './mukandoPaymentService.ts';

const ALLOWED_CYCLES = new Set(['weekly', 'monthly']);
const MAX_MEMBERS = 50;
const MAX_CONTRIBUTION_USD = 100_000;

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

const router = Router();

// All Mukando group routes require an authenticated, verified account.
const requireVerifiedMember = [requireAuth, requireVerifiedAccount];

// Get authenticated user's Mukando groups (never trusts frontend user ID).
router.get('/groups', ...requireVerifiedMember, async (req: AuthRequest, res: Response) => {
  try {
    const dbUserId = req.dbUser!.id;
    const userId = req.authUser?.id || req.dbUser!.uid;

    const memberships = await db
      .select({ groupId: mukandoGroupMembers.groupId })
      .from(mukandoGroupMembers)
      .where(eq(mukandoGroupMembers.memberUserId, dbUserId));

    const memberGroupIds = memberships.map((m) => m.groupId);

    const groups =
      memberGroupIds.length > 0
        ? await db
            .select()
            .from(mukandoGroups)
            .where(
              or(
                eq(mukandoGroups.ownerUserId, dbUserId),
                inArray(mukandoGroups.id, memberGroupIds)
              )
            )
            .orderBy(desc(mukandoGroups.createdAt))
        : await db
            .select()
            .from(mukandoGroups)
            .where(eq(mukandoGroups.ownerUserId, dbUserId))
            .orderBy(desc(mukandoGroups.createdAt));

    const groupIds = groups.map((g) => g.id);
    const groupIdStrs = groupIds.map(String);

    const memberRows =
      groupIds.length > 0
        ? await db
            .select({
              id: mukandoGroupMembers.id,
              groupId: mukandoGroupMembers.groupId,
              memberUserId: mukandoGroupMembers.memberUserId,
              memberRef: mukandoGroupMembers.memberRef,
              role: mukandoGroupMembers.role,
              membershipStatus: mukandoGroupMembers.membershipStatus,
              missedCount: mukandoGroupMembers.missedCount,
              isCurrentUser: eq(mukandoGroupMembers.memberUserId, dbUserId),
            })
            .from(mukandoGroupMembers)
            .where(inArray(mukandoGroupMembers.groupId, groupIds))
            .orderBy(mukandoGroupMembers.id)
        : [];

    const contribRows =
      groupIdStrs.length > 0
        ? await db
            .select({
              groupId: mukandoContributions.groupId,
              cycleNumber: mukandoContributions.cycleNumber,
              memberUserId: mukandoContributions.memberUserId,
              amountUsd: mukandoContributions.amountUsd,
              status: mukandoContributions.status,
              reference: mukandoContributions.reference,
            })
            .from(mukandoContributions)
            .where(inArray(mukandoContributions.groupId, groupIdStrs))
        : [];

    const ledgerRows =
      groupIdStrs.length > 0
        ? await db
            .select({
              groupId: walletLedger.groupId,
              cycleNumber: walletLedger.cycleNumber,
              type: walletLedger.type,
              direction: walletLedger.direction,
              amountUsd: walletLedger.amountUsd,
            })
            .from(walletLedger)
            .where(inArray(walletLedger.groupId, groupIdStrs))
        : [];

    const payoutRows =
      groupIdStrs.length > 0
        ? await db
            .select({
              id: mukandoPayouts.id,
              groupId: mukandoPayouts.groupId,
              cycleNumber: mukandoPayouts.cycleNumber,
              recipientUserId: mukandoPayouts.recipientUserId,
              grossAmountUsd: mukandoPayouts.grossAmountUsd,
              feeUsd: mukandoPayouts.feeUsd,
              amountUsd: mukandoPayouts.amountUsd,
              status: mukandoPayouts.status,
              providerReference: mukandoPayouts.providerReference,
              createdAt: mukandoPayouts.createdAt,
            })
            .from(mukandoPayouts)
            .where(inArray(mukandoPayouts.groupId, groupIdStrs))
            .orderBy(desc(mukandoPayouts.cycleNumber))
        : [];

    const roundRows =
      groupIdStrs.length > 0
        ? await db
            .select()
            .from(mukandoRounds)
            .where(inArray(mukandoRounds.groupId, groupIdStrs))
        : [];

    const lateBatchRows =
      groupIdStrs.length > 0
        ? await db
            .select({
              id: mukandoLateBatches.id,
              groupId: mukandoLateBatches.groupId,
              originalCycleNumber: mukandoLateBatches.originalCycleNumber,
              recipientUserId: mukandoLateBatches.recipientUserId,
              grossAmountUsd: mukandoLateBatches.grossAmountUsd,
              feeUsd: mukandoLateBatches.feeUsd,
              netAmountUsd: mukandoLateBatches.netAmountUsd,
              dueWindowAt: mukandoLateBatches.dueWindowAt,
              status: mukandoLateBatches.status,
            })
            .from(mukandoLateBatches)
            .where(inArray(mukandoLateBatches.groupId, groupIdStrs))
        : [];

    const nextPayoutWindowDate = computeNextPayoutWindow().toISOString();

    const membersByGroup = new Map<
      number,
      Array<{
        ref: string;
        role: string;
        membershipStatus: string;
        missedCount: number;
        isCurrentUser: boolean;
        memberUserId: number | null;
      }>
    >();
    for (const row of memberRows) {
      const list = membersByGroup.get(row.groupId) || [];
      list.push({
        ref: row.memberRef,
        role: row.role,
        membershipStatus: row.membershipStatus || 'active',
        missedCount: Number(row.missedCount || 0),
        isCurrentUser: Boolean(row.isCurrentUser),
        memberUserId: row.memberUserId,
      });
      membersByGroup.set(row.groupId, list);
    }

    return res.json({
      success: true,
      userId,
      groups: groups.map((g) => {
        const gKey = String(g.id);
        const members = membersByGroup.get(g.id) || [];
        const gPayouts = payoutRows.filter((p) => p.groupId === gKey);
        const sentCycles = new Set(gPayouts.filter((p) => p.status === 'SENT').map((p) => p.cycleNumber));
        let currentRound = 1;
        while (sentCycles.has(currentRound)) currentRound += 1;

        const roundSnapshot = roundRows.find(
          (r) => r.groupId === gKey && r.cycleNumber === currentRound
        );
        const roundContribs = contribRows.filter(
          (c) => c.groupId === gKey && c.cycleNumber === currentRound
        );
        const paidCount = roundContribs.filter((c) => c.status === 'PAID').length;
        const myContrib = roundContribs.find((c) => c.memberUserId === dbUserId) || null;

        const roundLedger = ledgerRows.filter(
          (l) => l.groupId === gKey && l.cycleNumber === currentRound
        );
        const poolHeldUsd = roundMoney(
          Math.max(
            0,
            roundLedger.reduce(
              (sum, l) => sum + (l.direction === 'CREDIT' ? Number(l.amountUsd) : -Number(l.amountUsd)),
              0
            )
          )
        );
        const nextMember = members.length > 0 ? members[(currentRound - 1) % members.length] : null;
        const myLateBatches = lateBatchRows.filter(
          (b) =>
            b.groupId === gKey &&
            b.recipientUserId === dbUserId &&
            ['ACCUMULATING', 'READY_NEXT_WINDOW', 'QUEUED_PAYOUT'].includes(b.status)
        );
        const lateBatchPendingUsd = roundMoney(
          myLateBatches.reduce((sum, b) => sum + Number(b.netAmountUsd || 0), 0)
        );

        // Strict privacy: members see own contribution/ref & aggregate group progress only.
        return {
          id: g.id,
          name: g.name,
          currency: MUKANDO_CURRENCY,
          feeUsd: MUKANDO_VUSANI_FEE_USD,
          contribution: g.contributionUsd,
          cycle: g.cycle,
          status: g.status,
          isOwner: g.ownerUserId === dbUserId,
          currentRound,
          roundStatus: roundSnapshot?.status || 'open',
          deadlineAt: roundSnapshot?.deadlineAt || null,
          shortfallUsd: roundSnapshot ? roundMoney(Number(roundSnapshot.shortfallUsd || 0)) : 0,
          isFrozen: Boolean(roundSnapshot?.isFrozen),
          poolHeldUsd,
          paidCount,
          expectedMembers: roundSnapshot?.expectedCount || members.length,
          myStatus: myContrib?.status || 'NONE',
          myReference: myContrib?.reference || null,
          nextRecipient: roundSnapshot?.recipientRef || nextMember?.ref || 'Owner',
          lateBatchPendingUsd,
          nextPayoutWindowDate: myLateBatches[0]?.dueWindowAt || nextPayoutWindowDate,
          members: members.map(({ memberUserId: _hidden, ...pub }) => pub),
          payouts: gPayouts.map((p) => ({
            id: p.id,
            groupId: p.groupId,
            cycleNumber: p.cycleNumber,
            grossAmountUsd: p.grossAmountUsd,
            feeUsd: p.feeUsd,
            amountUsd: p.amountUsd,
            status: p.status,
            createdAt: p.createdAt,
            ...(p.recipientUserId === dbUserId || req.dbUser!.role === 'admin'
              ? { providerReference: p.providerReference }
              : {}),
          })),
          createdAt: g.createdAt,
        };
      }),
    });
  } catch (err) {
    console.error('Load Mukando groups error:', err);
    return res.status(500).json({
      error: 'Unable to load Mukando groups',
    });
  }
});

// Never accept a user ID from the frontend as proof of ownership.
router.post('/groups', ...requireVerifiedMember, async (req: AuthRequest, res: Response) => {
  const dbUserId = req.dbUser!.id;
  const userId = req.authUser?.id || req.dbUser!.uid;
  const { name, contribution, cycle, members, currency } = req.body ?? {};

  const currencyCheck = validateMukandoCurrency(currency);
  if (!currencyCheck.ok) {
    return res.status(400).json({ error: currencyCheck.error });
  }

  const trimmedName = typeof name === 'string' ? name.trim().slice(0, 120) : '';
  const contributionNum =
    typeof contribution === 'number' && Number.isFinite(contribution)
      ? roundMoney(contribution)
      : NaN;
  const normalizedCycle = typeof cycle === 'string' ? cycle.trim().toLowerCase() : '';

  if (
    !trimmedName ||
    !Number.isFinite(contributionNum) ||
    contributionNum <= 0 ||
    contributionNum > MAX_CONTRIBUTION_USD ||
    !ALLOWED_CYCLES.has(normalizedCycle) ||
    !Array.isArray(members) ||
    members.length < 2 ||
    members.length > MAX_MEMBERS
  ) {
    return res.status(400).json({
      error: 'Invalid Mukando group information',
    });
  }

  const normalizedMembers: string[] = [];
  const seen = new Set<string>();
  for (const entry of members) {
    if (typeof entry !== 'string') {
      return res.status(400).json({
        error: 'Each member must be a valid name, email, or phone.',
      });
    }
    const clean = entry.trim().slice(0, 120);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      normalizedMembers.push(clean);
    }
  }

  if (normalizedMembers.length < 2) {
    return res.status(400).json({
      error: 'Please include at least 2 unique members.',
    });
  }

  const ownerRef = (req.authUser?.email || req.dbUser!.email || req.dbUser!.displayName || `user:${dbUserId}`)
    .trim()
    .slice(0, 120);
  const ownerKey = ownerRef.toLowerCase();

  try {
    const result = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(mukandoGroups)
        .values({
          ownerUserId: dbUserId,
          name: trimmedName,
          contributionUsd: contributionNum,
          cycle: normalizedCycle,
          status: 'active',
        })
        .returning();

      const memberValues: Array<{
        groupId: number;
        memberUserId: number | null;
        memberRef: string;
        role: 'owner' | 'member';
      }> = [
        {
          groupId: created.id,
          memberUserId: dbUserId,
          memberRef: ownerRef,
          role: 'owner',
        },
      ];

      for (const ref of normalizedMembers) {
        if (ref.toLowerCase() === ownerKey) continue;
        memberValues.push({
          groupId: created.id,
          memberUserId: null,
          memberRef: ref,
          role: 'member',
        });
      }

      await tx.insert(mukandoGroupMembers).values(memberValues).onConflictDoNothing();

      return {
        id: created.id,
        name: created.name,
        contribution: created.contributionUsd,
        cycle: created.cycle,
        status: created.status,
        isOwner: true,
        members: memberValues.map((m) => ({
          ref: m.memberRef,
          role: m.role,
          isCurrentUser: m.memberUserId === dbUserId,
        })),
        createdAt: created.createdAt,
      };
    });

    return res.status(201).json({
      success: true,
      userId,
      group: result,
    });
  } catch (err) {
    console.error('Create Mukando group error:', err);
    return res.status(500).json({
      error: 'Unable to create Mukando group',
    });
  }
});

// Owner generates a single-use invite token to link an invited member slot to a real account (Claude H2).
router.post('/groups/:groupId/invites', ...requireVerifiedMember, async (req: AuthRequest, res: Response) => {
  const dbUserId = req.dbUser!.id;
  const groupIdNum = Number(req.params.groupId);
  const memberRef = String(req.body?.memberRef || '').trim();
  if (!Number.isInteger(groupIdNum) || groupIdNum <= 0 || !memberRef) {
    return res.status(400).json({ error: 'Valid groupId and memberRef are required.' });
  }

  try {
    const [group] = await db
      .select()
      .from(mukandoGroups)
      .where(and(eq(mukandoGroups.id, groupIdNum), eq(mukandoGroups.ownerUserId, dbUserId)))
      .limit(1);
    if (!group) {
      return res.status(404).json({ error: 'Mukando group not found or you are not the owner.' });
    }

    const [slot] = await db
      .select()
      .from(mukandoGroupMembers)
      .where(
        and(
          eq(mukandoGroupMembers.groupId, group.id),
          eq(mukandoGroupMembers.memberRef, memberRef),
          isNull(mukandoGroupMembers.memberUserId)
        )
      )
      .limit(1);
    if (!slot) {
      return res.status(404).json({ error: 'Pending unlinked member slot not found.' });
    }

    const slotLockKey = `mukando_invite_slot:${group.id}:${slot.id}`;
    const [existingSlotInvite] = await db
      .select({ value: platformSettings.value })
      .from(platformSettings)
      .where(eq(platformSettings.key, slotLockKey))
      .limit(1);
    const prevLock = (existingSlotInvite?.value || {}) as { expiresAt?: number; revokedAt?: string | null; consumedAt?: string | null };
    if (prevLock.expiresAt && prevLock.expiresAt > Date.now() && !prevLock.revokedAt && !prevLock.consumedAt) {
      return res.status(409).json({
        error: 'An active invite already exists for this member slot. Revoke it first before creating another.',
      });
    }

    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
    const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;

    await db.transaction(async (tx) => {
      await tx.insert(platformSettings).values({
        key: `mukando_invite:${tokenHash}`,
        value: {
          groupId: group.id,
          memberSlotId: slot.id,
          memberRef: slot.memberRef,
          createdBy: dbUserId,
          expiresAt,
          consumedAt: null,
          revokedAt: null,
        },
      });
      await tx
        .insert(platformSettings)
        .values({
          key: slotLockKey,
          value: { tokenHash, expiresAt, consumedAt: null, revokedAt: null },
        })
        .onConflictDoUpdate({
          target: platformSettings.key,
          set: { value: { tokenHash, expiresAt, consumedAt: null, revokedAt: null }, updatedAt: new Date() },
        });
    });

    return res.status(201).json({
      ok: true,
      inviteToken: rawToken,
      expiresAt: new Date(expiresAt).toISOString(),
      memberRef: slot.memberRef,
      membershipStatus: 'invited',
    });
  } catch (err) {
    console.error('Create Mukando invite error:', err);
    return res.status(500).json({ error: 'Unable to create group invite.' });
  }
});

// Owner revokes an active pending invite for an unlinked slot (Phase 4).
router.post('/groups/:groupId/invites/revoke', ...requireVerifiedMember, async (req: AuthRequest, res: Response) => {
  const dbUserId = req.dbUser!.id;
  const groupIdNum = Number(req.params.groupId);
  const memberRef = String(req.body?.memberRef || '').trim();
  if (!Number.isInteger(groupIdNum) || groupIdNum <= 0 || !memberRef) {
    return res.status(400).json({ error: 'Valid groupId and memberRef are required.' });
  }

  try {
    const [group] = await db
      .select()
      .from(mukandoGroups)
      .where(and(eq(mukandoGroups.id, groupIdNum), eq(mukandoGroups.ownerUserId, dbUserId)))
      .limit(1);
    if (!group) return res.status(404).json({ error: 'Mukando group not found or you are not the owner.' });

    const [slot] = await db
      .select()
      .from(mukandoGroupMembers)
      .where(and(eq(mukandoGroupMembers.groupId, group.id), eq(mukandoGroupMembers.memberRef, memberRef)))
      .limit(1);
    if (!slot) return res.status(404).json({ error: 'Member slot not found.' });

    const slotLockKey = `mukando_invite_slot:${group.id}:${slot.id}`;
    const revokedAt = new Date().toISOString();
    await db.transaction(async (tx) => {
      const [lockRow] = await tx
        .select({ value: platformSettings.value })
        .from(platformSettings)
        .where(eq(platformSettings.key, slotLockKey))
        .limit(1);
      const lockVal = (lockRow?.value || {}) as { tokenHash?: string };
      if (lockVal.tokenHash) {
        const inviteKey = `mukando_invite:${lockVal.tokenHash}`;
        const [invRow] = await tx
          .select({ value: platformSettings.value })
          .from(platformSettings)
          .where(eq(platformSettings.key, inviteKey))
          .limit(1);
        if (invRow) {
          await tx
            .update(platformSettings)
            .set({ value: { ...(invRow.value as Record<string, unknown>), revokedAt }, updatedAt: new Date() })
            .where(eq(platformSettings.key, inviteKey));
        }
      }
      await tx
        .update(platformSettings)
        .set({ value: { ...lockVal, revokedAt }, updatedAt: new Date() })
        .where(eq(platformSettings.key, slotLockKey));
    });

    return res.json({ ok: true, revoked: true, memberRef });
  } catch (err) {
    console.error('Revoke Mukando invite error:', err);
    return res.status(500).json({ error: 'Unable to revoke group invite.' });
  }
});

// Verified invited user redeems a single-use invite token to link their account (Claude H2 / Phase 4).
router.post('/invites/accept', ...requireVerifiedMember, async (req: AuthRequest, res: Response) => {
  const dbUserId = req.dbUser!.id;
  const rawToken = String(req.body?.inviteToken || '').trim();
  if (rawToken.length < 20 || rawToken.length > 128) {
    return res.status(400).json({ error: 'Invalid invite token.' });
  }

  const tokenHash = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
  const inviteKey = `mukando_invite:${tokenHash}`;

  try {
    const linked = await db.transaction(async (tx): Promise<
      | { ok: false; error: string; status: 404 | 409 }
      | { ok: true; groupId: number; slot: typeof mukandoGroupMembers.$inferSelect }
    > => {
      const [row] = await tx
        .select()
        .from(platformSettings)
        .where(eq(platformSettings.key, inviteKey))
        .for('update')
        .limit(1);
      if (!row) return { ok: false, error: 'Invite not found or expired.', status: 404 };

      const val = (row.value || {}) as {
        groupId?: number;
        memberSlotId?: number;
        expiresAt?: number;
        consumedAt?: string | null;
        revokedAt?: string | null;
      };
      if (val.revokedAt) {
        return { ok: false, error: 'Invite has been revoked by the group owner.', status: 409 };
      }
      if (val.consumedAt || !val.expiresAt || val.expiresAt <= Date.now() || !val.groupId || !val.memberSlotId) {
        return { ok: false, error: 'Invite has already been used or expired.', status: 409 };
      }

      // Prevent the same user from claiming multiple slots in the same Mukando group.
      const [alreadyMember] = await tx
        .select({ id: mukandoGroupMembers.id })
        .from(mukandoGroupMembers)
        .where(and(eq(mukandoGroupMembers.groupId, val.groupId), eq(mukandoGroupMembers.memberUserId, dbUserId)))
        .limit(1);
      if (alreadyMember) {
        return { ok: false, error: 'Your account is already an active member of this group.', status: 409 };
      }

      const [updatedSlot] = await tx
        .update(mukandoGroupMembers)
        .set({ memberUserId: dbUserId })
        .where(
          and(
            eq(mukandoGroupMembers.id, val.memberSlotId),
            eq(mukandoGroupMembers.groupId, val.groupId),
            isNull(mukandoGroupMembers.memberUserId)
          )
        )
        .returning();
      if (!updatedSlot) {
        return { ok: false, error: 'Member slot is already linked to an account.', status: 409 };
      }

      const consumedAt = new Date().toISOString();
      await tx
        .update(platformSettings)
        .set({ value: { ...val, consumedAt, consumedBy: dbUserId }, updatedAt: new Date() })
        .where(eq(platformSettings.key, inviteKey));

      await tx
        .update(platformSettings)
        .set({ value: { tokenHash, expiresAt: val.expiresAt, consumedAt, revokedAt: null }, updatedAt: new Date() })
        .where(eq(platformSettings.key, `mukando_invite_slot:${val.groupId}:${val.memberSlotId}`));

      return { ok: true, groupId: val.groupId, slot: updatedSlot };
    });

    if (!linked.ok) {
      return res.status(linked.status).json({ error: linked.error });
    }
    return res.json({
      ok: true,
      groupId: linked.groupId,
      memberRef: linked.slot.memberRef,
      membershipStatus: 'active',
    });
  } catch (err) {
    console.error('Accept Mukando invite error:', err);
    return res.status(500).json({ error: 'Unable to accept invite.' });
  }
});

// Verified member leaves a Mukando group safely (blocked if active round funds/payouts are locked).
router.post('/groups/:groupId/leave', ...requireVerifiedMember, async (req: AuthRequest, res: Response) => {
  const dbUserId = req.dbUser!.id;
  const groupIdNum = Number(req.params.groupId);
  if (!Number.isInteger(groupIdNum) || groupIdNum <= 0) {
    return res.status(400).json({ error: 'Valid group ID required.' });
  }

  try {
    const groupIdStr = String(groupIdNum);
    const outcome = await db.transaction(async (tx): Promise<
      | { ok: false; status: number; error: string }
      | { ok: true; closedGroup: boolean; effectiveNextCycle?: boolean }
    > => {
      const [group] = await tx
        .select()
        .from(mukandoGroups)
        .where(eq(mukandoGroups.id, groupIdNum))
        .limit(1);
      if (!group) {
        return { ok: false, status: 404, error: 'Mukando group not found.' };
      }

      const [membership] = await tx
        .select()
        .from(mukandoGroupMembers)
        .where(
          and(
            eq(mukandoGroupMembers.groupId, groupIdNum),
            eq(mukandoGroupMembers.memberUserId, dbUserId)
          )
        )
        .limit(1);

      const isOwner = group.ownerUserId === dbUserId;
      if (!isOwner && !membership) {
        return { ok: false, status: 403, error: 'You are not a member of this group.' };
      }

      // Determine active round so members cannot abandon an active paid/pending round
      const payouts = await tx
        .select({ cycleNumber: mukandoPayouts.cycleNumber, status: mukandoPayouts.status })
        .from(mukandoPayouts)
        .where(eq(mukandoPayouts.groupId, groupIdStr));
      const sentCycles = new Set(payouts.filter((p) => p.status === 'SENT').map((p) => p.cycleNumber));
      let currentRound = 1;
      while (sentCycles.has(currentRound)) currentRound += 1;

      const hasLockedPayout = payouts.some(
        (p) => p.cycleNumber === currentRound && (p.status === 'QUEUED' || p.status === 'SENDING')
      );
      if (hasLockedPayout) {
        return {
          ok: false,
          status: 409,
          error: 'Cannot leave while a payout is queued or sending for this round.',
        };
      }

      const activeRoundContribs = await tx
        .select({ memberUserId: mukandoContributions.memberUserId, status: mukandoContributions.status })
        .from(mukandoContributions)
        .where(
          and(
            eq(mukandoContributions.groupId, groupIdStr),
            eq(mukandoContributions.cycleNumber, currentRound)
          )
        );

      const myActiveContrib = activeRoundContribs.find(
        (c) => c.memberUserId === dbUserId && (c.status === 'PAID' || c.status === 'PENDING')
      );
      if (myActiveContrib) {
        return {
          ok: false,
          status: 409,
          error:
            myActiveContrib.status === 'PAID'
              ? 'You already paid into this round. You can leave after the round payout finishes.'
              : 'You have a pending payment in this round. Wait for it to clear before leaving.',
        };
      }

      if (isOwner) {
        const anyActivePool = activeRoundContribs.some(
          (c) => c.status === 'PAID' || c.status === 'PENDING'
        );
        if (anyActivePool) {
          return {
            ok: false,
            status: 409,
            error: 'Active round contributions exist. Finish this round payout before leaving the group.',
          };
        }
        const linkedOthers = await tx
          .select({ id: mukandoGroupMembers.id })
          .from(mukandoGroupMembers)
          .where(eq(mukandoGroupMembers.groupId, groupIdNum));
        const hasOtherLinkedMembers = linkedOthers.some((m) => m.id !== membership?.id);
        if (hasOtherLinkedMembers) {
          await tx
            .update(mukandoGroups)
            .set({ status: 'closed' })
            .where(eq(mukandoGroups.id, groupIdNum));
        }
        if (membership) {
          await tx
            .delete(mukandoGroupMembers)
            .where(eq(mukandoGroupMembers.id, membership.id));
        }
        return { ok: true, closedGroup: true };
      }

      // If an open round snapshot already exists, defer member leave to the NEXT cycle.
      const [activeSnapshot] = await tx
        .select({ id: mukandoRounds.id, status: mukandoRounds.status })
        .from(mukandoRounds)
        .where(and(eq(mukandoRounds.groupId, groupIdStr), eq(mukandoRounds.cycleNumber, currentRound)))
        .limit(1);

      if (activeSnapshot && activeSnapshot.status === 'open' && !isOwner && membership) {
        await tx
          .update(mukandoGroupMembers)
          .set({ membershipStatus: 'pending_leave' })
          .where(eq(mukandoGroupMembers.id, membership.id));
        return { ok: true, closedGroup: false, effectiveNextCycle: true };
      }

      await tx
        .delete(mukandoGroupMembers)
        .where(
          and(
            eq(mukandoGroupMembers.groupId, groupIdNum),
            eq(mukandoGroupMembers.memberUserId, dbUserId)
          )
        );
      return { ok: true, closedGroup: false, effectiveNextCycle: false };
    });

    if (!outcome.ok) {
      return res.status(outcome.status).json({ error: outcome.error });
    }
    return res.json({
      ok: true,
      left: !outcome.effectiveNextCycle,
      effectiveNextCycle: Boolean(outcome.effectiveNextCycle),
      closedGroup: outcome.closedGroup,
    });
  } catch (err) {
    console.error('Leave Mukando group error:', err);
    return res.status(500).json({ error: 'Unable to leave Mukando group.' });
  }
});

export { router as mukandoRouter };
export default router;
