import { Router, type Response } from 'express';
import { desc, eq, inArray, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  mukandoContributions,
  mukandoGroupMembers,
  mukandoGroups,
  mukandoPayouts,
  walletLedger,
} from '../db/schema.ts';
import {
  requireAuth,
  requireVerifiedAccount,
  type AuthRequest,
} from '../middleware/auth.ts';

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

    const membersByGroup = new Map<
      number,
      Array<{ ref: string; role: string; isCurrentUser: boolean; memberUserId: number | null }>
    >();
    for (const row of memberRows) {
      const list = membersByGroup.get(row.groupId) || [];
      list.push({
        ref: row.memberRef,
        role: row.role,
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

        return {
          id: g.id,
          name: g.name,
          contribution: g.contributionUsd,
          cycle: g.cycle,
          status: g.status,
          isOwner: g.ownerUserId === dbUserId,
          currentRound,
          poolHeldUsd,
          paidCount,
          expectedMembers: members.length,
          myStatus: myContrib?.status || 'NONE',
          myReference: myContrib?.reference || null,
          nextRecipient: nextMember?.ref || 'Owner',
          members: members.map(({ memberUserId: _hidden, ...pub }) => pub),
          payouts: gPayouts,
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
  const { name, contribution, cycle, members } = req.body ?? {};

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

export { router as mukandoRouter };
export default router;
