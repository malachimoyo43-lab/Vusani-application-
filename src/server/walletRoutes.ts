import { Router, type Response } from 'express';
import { desc } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { withdrawals } from '../db/schema.ts';
import { requireAdmin, requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { validateMukandoCurrency } from './mukandoPaymentService.ts';
import {
  WALLET_CURRENCY,
  appendWalletCorrection,
  approveWithdrawalByStaff,
  confirmWithdrawalPaidByStaff,
  getUserWalletSnapshot,
  importLegacyOpeningEntries,
  listRecentSignoffs,
  prepareWithdrawalByStaff,
  signOffDailyReconciliation,
} from './walletService.ts';

const router = Router();

/**
 * GET /api/wallet/me
 * Server-authoritative My Wallet snapshot for the authenticated user ONLY.
 */
router.get('/wallet/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const snap = await getUserWalletSnapshot(req.dbUser!.id);
    return res.json(snap);
  } catch (err) {
    console.error('Load wallet/me error:', err);
    return res.status(500).json({ error: 'Could not load your wallet.' });
  }
});

/**
 * GET /api/admin/withdrawals
 * Staff list of pending/recent withdrawal requests for maker-checker processing.
 */
router.get('/admin/withdrawals', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(withdrawals)
      .orderBy(desc(withdrawals.createdAt))
      .limit(150);
    return res.json({ currency: WALLET_CURRENCY, withdrawals: rows });
  } catch (err) {
    console.error('List admin withdrawals error:', err);
    return res.status(500).json({ error: 'Could not load withdrawals.' });
  }
});

/**
 * POST /api/admin/wallet/legacy-import (Admin only)
 * Idempotent one-time importer for legacy video/tutorial sales and opening balances.
 */
router.post('/admin/wallet/legacy-import', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const result = await importLegacyOpeningEntries(req.dbUser!.id);
    return res.json(result);
  } catch (err) {
    console.error('Legacy wallet import error:', err);
    return res.status(500).json({ error: 'Could not run legacy wallet import.' });
  }
});

/**
 * POST /api/admin/wallet/corrections (Admin only)
 * Append-only offsetting wallet correction linked to originalEntryId + reason.
 */
router.post('/admin/wallet/corrections', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const currCheck = validateMukandoCurrency(req.body?.currency);
  if (!currCheck.ok) return res.status(400).json({ error: currCheck.error });

  const userId = Number(req.body?.userId);
  const originalEntryId = Number(req.body?.originalEntryId);
  const direction = String(req.body?.direction || '').trim().toUpperCase();
  const amountUsd = Number(req.body?.amountUsd);
  const reason = String(req.body?.reason || '');

  if (!Number.isInteger(userId) || userId <= 0 || !Number.isInteger(originalEntryId) || originalEntryId <= 0) {
    return res.status(400).json({ error: 'Valid userId and originalEntryId are required.' });
  }
  if (direction !== 'CREDIT' && direction !== 'DEBIT') {
    return res.status(400).json({ error: 'Direction must be CREDIT or DEBIT.' });
  }

  try {
    const result = await appendWalletCorrection({
      userId,
      originalEntryId,
      direction,
      amountUsd,
      reason,
      adminUserId: req.dbUser!.id,
    });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.status(201).json({ ok: true, entry: result.entry });
  } catch (err) {
    console.error('Wallet correction error:', err);
    return res.status(500).json({ error: 'Could not append wallet correction.' });
  }
});

// --- Maker-Checker Withdrawals (Recipient bears transfer fee) ---

router.post('/admin/withdrawals/:id/prepare', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const withdrawalId = Number(req.params.id);
  if (!Number.isInteger(withdrawalId) || withdrawalId <= 0) {
    return res.status(400).json({ error: 'Valid withdrawal ID is required.' });
  }
  const currCheck = validateMukandoCurrency(req.body?.currency);
  if (!currCheck.ok) return res.status(400).json({ error: currCheck.error });

  try {
    const result = await prepareWithdrawalByStaff({
      withdrawalId,
      preparerUserId: req.dbUser!.id,
      transferFeeUsd: Number(req.body?.transferFeeUsd || 0),
      note: req.body?.note,
    });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ ok: true, withdrawal: result.withdrawal });
  } catch (err) {
    console.error('Prepare withdrawal error:', err);
    return res.status(500).json({ error: 'Could not prepare withdrawal.' });
  }
});

router.post('/admin/withdrawals/:id/approve', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const withdrawalId = Number(req.params.id);
  const decision = String(req.body?.decision || '').trim().toLowerCase();
  if (!Number.isInteger(withdrawalId) || withdrawalId <= 0) {
    return res.status(400).json({ error: 'Valid withdrawal ID is required.' });
  }
  if (decision !== 'approve' && decision !== 'reject') {
    return res.status(400).json({ error: 'Decision must be approve or reject.' });
  }
  try {
    const result = await approveWithdrawalByStaff({
      withdrawalId,
      approverUserId: req.dbUser!.id,
      decision,
      reason: req.body?.reason,
    });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ ok: true, withdrawal: result.withdrawal });
  } catch (err) {
    console.error('Approve withdrawal error:', err);
    return res.status(500).json({ error: 'Could not review withdrawal.' });
  }
});

router.post('/admin/withdrawals/:id/confirm-paid', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const withdrawalId = Number(req.params.id);
  if (!Number.isInteger(withdrawalId) || withdrawalId <= 0) {
    return res.status(400).json({ error: 'Valid withdrawal ID is required.' });
  }
  try {
    const result = await confirmWithdrawalPaidByStaff({
      withdrawalId,
      confirmerUserId: req.dbUser!.id,
      providerReference: String(req.body?.providerReference || ''),
      evidenceNote: String(req.body?.evidenceNote || ''),
    });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ ok: true, withdrawal: result.withdrawal });
  } catch (err) {
    console.error('Confirm withdrawal paid error:', err);
    return res.status(500).json({ error: 'Could not confirm withdrawal paid.' });
  }
});

// --- Daily Reconciliation Sign-off ---

router.get('/admin/wallet/daily-signoffs', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const signoffs = await listRecentSignoffs();
    return res.json({ currency: WALLET_CURRENCY, signoffs });
  } catch (err) {
    console.error('List daily signoffs error:', err);
    return res.status(500).json({ error: 'Could not load daily reconciliation sign-offs.' });
  }
});

router.post('/admin/wallet/daily-signoffs', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const result = await signOffDailyReconciliation({
      adminUserId: req.dbUser!.id,
      date: req.body?.date,
      note: req.body?.note,
    });
    return res.status(201).json(result);
  } catch (err) {
    console.error('Daily signoff error:', err);
    return res.status(500).json({ error: 'Could not save daily reconciliation sign-off.' });
  }
});

export { router as walletRouter };
export default router;
