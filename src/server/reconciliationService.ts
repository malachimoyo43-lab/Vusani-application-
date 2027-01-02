import { and, desc, eq, lt, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adminAuditLogs,
  financialLedger,
  mukandoContributions,
  mukandoPayouts,
  paymentOrders,
  tutorialSales,
  users,
  videoSales,
  walletLedger,
  withdrawals,
} from '../db/schema.ts';
import { createFinancialReference, recordFinancialEntry } from './ledger.ts';
import { logStructured, recordOperationalEvent } from './observability.ts';

export interface ReconciliationDiscrepancy {
  code:
    | 'VERIFIED_PAYMENT_MISSING_LEDGER'
    | 'STUCK_PENDING_PAYMENT'
    | 'PAYOUT_RECONCILIATION_REQUIRED'
    | 'DUPLICATE_LEDGER_REFERENCE'
    | 'STALE_PENDING_MUKANDO_CONTRIBUTION'
    | 'MUKANDO_AMOUNT_MISMATCH'
    | 'MUKANDO_CONTRIBUTION_REVERSED'
    | 'STALE_PENDING_WITHDRAWAL';
  severity: 'high' | 'medium' | 'low';
  reference: string;
  detail: string;
  amountUsd?: number;
}

export interface FinancialReconciliationReport {
  generatedAt: string;
  status: 'HEALTHY' | 'REVIEW_REQUIRED' | 'DISCREPANCIES_FOUND';
  staleThresholdMinutes: number;
  totals: {
    usersWithNonZeroBalance: number;
    totalWalletBalanceUsd: number;
    financialLedgerEntries: number;
    financialLedgerCreditsUsd: number;
    financialLedgerDebitsUsd: number;
    walletLedgerEntries: number;
  };
  outstanding: {
    pendingPaymentOrders: number;
    pendingVideoSales: number;
    pendingTutorialSales: number;
    pendingWithdrawals: number;
    pendingMukandoContributions: number;
    mukandoReconciliationRequired: number;
  };
  discrepancies: ReconciliationDiscrepancy[];
}

export async function runFinancialReconciliationReport(opts?: {
  staleMinutes?: number;
}): Promise<FinancialReconciliationReport> {
  const staleMinutes = Math.max(5, Math.min(1440, Math.floor(opts?.staleMinutes ?? 30)));
  const staleBefore = new Date(Date.now() - staleMinutes * 60_000);

  const [
    walletStats,
    finLedgerStats,
    walletLedgerStats,
    pendingPaymentsCount,
    pendingVideoSalesCount,
    pendingTutorialSalesCount,
    pendingWithdrawalsCount,
    pendingMukandoCount,
    mukandoReconRows,
    verifiedOrdersWithoutLedger,
    stalePendingOrders,
    stalePendingContributions,
    flaggedMukandoContributions,
    stalePendingWithdrawals,
  ] = await Promise.all([
    db
      .select({
        usersWithBalance: sql<number>`COUNT(*) FILTER (WHERE ${users.realBalanceUsd} <> 0)::int`,
        totalWalletBalanceUsd: sql<number>`COALESCE(SUM(${users.realBalanceUsd}), 0)::float`,
      })
      .from(users),
    db
      .select({
        entries: sql<number>`COUNT(*)::int`,
        creditsCents: sql<number>`COALESCE(SUM(${financialLedger.amountCents}) FILTER (WHERE ${financialLedger.direction} = 'credit'), 0)::bigint`,
        debitsCents: sql<number>`COALESCE(SUM(${financialLedger.amountCents}) FILTER (WHERE ${financialLedger.direction} = 'debit'), 0)::bigint`,
      })
      .from(financialLedger),
    db
      .select({ entries: sql<number>`COUNT(*)::int` })
      .from(walletLedger),
    db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(paymentOrders)
      .where(eq(paymentOrders.status, 'pending')),
    db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(videoSales)
      .where(eq(videoSales.status, 'pending')),
    db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(tutorialSales)
      .where(eq(tutorialSales.status, 'pending')),
    db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(withdrawals)
      .where(eq(withdrawals.status, 'pending')),
    db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(mukandoContributions)
      .where(eq(mukandoContributions.status, 'PENDING')),
    db
      .select({
        id: mukandoPayouts.id,
        reference: mukandoPayouts.reference,
        amountUsd: mukandoPayouts.amountUsd,
      })
      .from(mukandoPayouts)
      .where(eq(mukandoPayouts.status, 'RECONCILIATION_REQUIRED'))
      .limit(50),
    db
      .select({
        reference: paymentOrders.reference,
        amountUsd: paymentOrders.amountUsd,
      })
      .from(paymentOrders)
      .where(
        and(
          eq(paymentOrders.status, 'verified'),
          sql`NOT EXISTS (
            SELECT 1 FROM financial_ledger fl
            WHERE fl.reference = ${paymentOrders.reference}
              AND fl.entry_type = 'payment_order_verified'
          )`
        )
      )
      .orderBy(desc(paymentOrders.id))
      .limit(50),
    db
      .select({
        reference: paymentOrders.reference,
        amountUsd: paymentOrders.amountUsd,
      })
      .from(paymentOrders)
      .where(and(eq(paymentOrders.status, 'pending'), lt(paymentOrders.createdAt, staleBefore)))
      .limit(50),
    db
      .select({
        reference: mukandoContributions.reference,
        amountUsd: mukandoContributions.amountUsd,
      })
      .from(mukandoContributions)
      .where(
        and(
          eq(mukandoContributions.status, 'PENDING'),
          lt(mukandoContributions.createdAt, staleBefore)
        )
      )
      .limit(50),
    db
      .select({
        reference: mukandoContributions.reference,
        amountUsd: mukandoContributions.amountUsd,
        status: mukandoContributions.status,
        mismatchReason: mukandoContributions.mismatchReason,
      })
      .from(mukandoContributions)
      .where(eq(mukandoContributions.reviewRequired, true))
      .limit(50),
    db
      .select({
        id: withdrawals.id,
        amountUsd: withdrawals.amountUsd,
      })
      .from(withdrawals)
      .where(and(eq(withdrawals.status, 'pending'), lt(withdrawals.createdAt, staleBefore)))
      .limit(50),
  ]);

  const discrepancies: ReconciliationDiscrepancy[] = [];

  for (const row of verifiedOrdersWithoutLedger) {
    discrepancies.push({
      code: 'VERIFIED_PAYMENT_MISSING_LEDGER',
      severity: 'high',
      reference: row.reference,
      amountUsd: Number(row.amountUsd || 0),
      detail: 'Payment order is marked verified without a matching financial_ledger credit entry.',
    });
  }
  for (const row of mukandoReconRows) {
    discrepancies.push({
      code: 'PAYOUT_RECONCILIATION_REQUIRED',
      severity: 'high',
      reference: row.reference || `mukando-payout-${row.id}`,
      amountUsd: Number(row.amountUsd || 0),
      detail: 'Mukando payout requires manual provider verification before marking paid or failed.',
    });
  }
  for (const row of stalePendingOrders) {
    discrepancies.push({
      code: 'STUCK_PENDING_PAYMENT',
      severity: 'medium',
      reference: row.reference,
      amountUsd: Number(row.amountUsd || 0),
      detail: `Payment order has remained pending for more than ${staleMinutes} minutes.`,
    });
  }
  for (const row of stalePendingContributions) {
    discrepancies.push({
      code: 'STALE_PENDING_MUKANDO_CONTRIBUTION',
      severity: 'medium',
      reference: row.reference || 'unknown-contribution',
      amountUsd: Number(row.amountUsd || 0),
      detail: `Mukando contribution has remained PENDING for more than ${staleMinutes} minutes.`,
    });
  }
  for (const row of flaggedMukandoContributions) {
    discrepancies.push({
      code: row.status === 'REVERSED' ? 'MUKANDO_CONTRIBUTION_REVERSED' : 'MUKANDO_AMOUNT_MISMATCH',
      severity: 'high',
      reference: row.reference || 'unknown-contribution',
      amountUsd: Number(row.amountUsd || 0),
      detail: row.mismatchReason || `Mukando contribution flagged as ${row.status} and requires staff review.`,
    });
  }
  for (const row of stalePendingWithdrawals) {
    discrepancies.push({
      code: 'STALE_PENDING_WITHDRAWAL',
      severity: 'medium',
      reference: `withdrawal-${row.id}`,
      amountUsd: Number(row.amountUsd || 0),
      detail: `Withdrawal has remained pending for more than ${staleMinutes} minutes.`,
    });
  }

  const hasHigh = discrepancies.some((d) => d.severity === 'high');
  const status: FinancialReconciliationReport['status'] = hasHigh
    ? 'DISCREPANCIES_FOUND'
    : discrepancies.length > 0
      ? 'REVIEW_REQUIRED'
      : 'HEALTHY';

  return {
    generatedAt: new Date().toISOString(),
    status,
    staleThresholdMinutes: staleMinutes,
    totals: {
      usersWithNonZeroBalance: Number(walletStats[0]?.usersWithBalance || 0),
      totalWalletBalanceUsd: Number(Number(walletStats[0]?.totalWalletBalanceUsd || 0).toFixed(2)),
      financialLedgerEntries: Number(finLedgerStats[0]?.entries || 0),
      financialLedgerCreditsUsd: Number((Number(finLedgerStats[0]?.creditsCents || 0) / 100).toFixed(2)),
      financialLedgerDebitsUsd: Number((Number(finLedgerStats[0]?.debitsCents || 0) / 100).toFixed(2)),
      walletLedgerEntries: Number(walletLedgerStats[0]?.entries || 0),
    },
    outstanding: {
      pendingPaymentOrders: Number(pendingPaymentsCount[0]?.count || 0),
      pendingVideoSales: Number(pendingVideoSalesCount[0]?.count || 0),
      pendingTutorialSales: Number(pendingTutorialSalesCount[0]?.count || 0),
      pendingWithdrawals: Number(pendingWithdrawalsCount[0]?.count || 0),
      pendingMukandoContributions: Number(pendingMukandoCount[0]?.count || 0),
      mukandoReconciliationRequired: mukandoReconRows.length,
    },
    discrepancies,
  };
}

/**
 * Records an explicit, auditable ledger adjustment without silently editing balances.
 */
export async function recordReconciliationAdjustment(input: {
  adminUserId: number;
  targetUserId: number;
  direction: 'credit' | 'debit';
  amountUsd: number;
  reason: string;
  relatedReference?: string;
}) {
  const cleanReason = String(input.reason || '').trim().slice(0, 240);
  if (cleanReason.length < 6) {
    throw new Error('Adjustment reason must be at least 6 characters.');
  }
  const ref = createFinancialReference('RECONADJ');
  return db.transaction(async (tx) => {
    const entry = await recordFinancialEntry(tx, {
      userId: input.targetUserId,
      reference: ref,
      entryType: 'reconciliation_adjustment',
      direction: input.direction,
      amountUsd: input.amountUsd,
      description: cleanReason,
      metadata: {
        adminUserId: input.adminUserId,
        relatedReference: input.relatedReference || null,
      },
    });
    if (!entry) {
      throw new Error('Duplicate reconciliation adjustment rejected.');
    }
    await tx.insert(adminAuditLogs).values({
      adminUserId: input.adminUserId,
      action: 'reconciliation_ledger_adjustment',
      targetType: 'financial_ledger',
      targetId: String(entry.id),
      detailsJson: {
        reference: ref,
        targetUserId: input.targetUserId,
        direction: input.direction,
        amountUsd: input.amountUsd,
        relatedReference: input.relatedReference || null,
        reason: cleanReason,
      },
    });
    return { reference: ref, entry };
  });
}

let reconTimer: NodeJS.Timeout | null = null;
export function startScheduledReconciliationJob(intervalMs = 60 * 60 * 1000): void {
  if (reconTimer) return;
  const run = async () => {
    try {
      const report = await runFinancialReconciliationReport({ staleMinutes: 30 });
      if (report.discrepancies.length > 0) {
        recordOperationalEvent('reconciliation_discrepancy', `${report.discrepancies.length} discrepancy(ies) detected`, {
          status: report.status,
          highSeverityCount: report.discrepancies.filter((d) => d.severity === 'high').length,
        });
        logStructured('warn', 'Scheduled financial reconciliation found discrepancies', {
          status: report.status,
          count: report.discrepancies.length,
        });
      }
    } catch (err) {
      logStructured('error', 'Scheduled financial reconciliation failed', {
        error: (err as Error)?.message || String(err),
      });
    }
  };
  reconTimer = setInterval(() => void run(), Math.max(5 * 60_000, intervalMs));
  if (typeof reconTimer.unref === 'function') reconTimer.unref();
}
