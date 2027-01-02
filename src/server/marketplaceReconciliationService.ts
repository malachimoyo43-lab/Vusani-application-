import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { createFinancialReference } from './ledger.ts';
import { roundMoneyUsd, verifyExactUsdAmount } from './paynow.ts';
import {
  recordAuditEvent,
  verifyAuditEventChain,
  verifyDoubleEntryIntegrity,
} from './auditLogService.ts';

export const MAX_STATEMENT_ROWS = 1000;
export const MAX_STATEMENT_CSV_BYTES = 512_000;

export type ExceptionSeverity = 'high' | 'medium' | 'low';

export interface MarketplaceExceptionInput {
  exceptionCode: string;
  severity: ExceptionSeverity;
  entityType: string;
  entityId: string | number;
  orderReference?: string;
  providerReference?: string;
  expectedUsd?: number | null;
  actualUsd?: number | null;
  currency?: string;
  detail: string;
}

export interface StatementRowInput {
  reference?: string;
  providerReference?: string;
  amountUsd: number;
  currency?: string;
  status?: string;
  timestamp?: string;
}

/**
 * Strips leading spreadsheet formula characters to keep exported/displayed CSV text safe.
 */
function sanitizeCell(raw: string): string {
  const s = String(raw || '').trim();
  return s.replace(/^[=+\-@\t\r]+/, '').slice(0, 160);
}

/**
 * Parses a Paynow / merchant statement CSV strictly into typed rows (no eval, bounded size & row count).
 * Expected header aliases: reference / merchant_ref / order_ref, provider_reference / paynow_ref, amount / amount_usd, currency, status.
 */
export function parseStatementCsv(csvText: string): { ok: true; rows: StatementRowInput[] } | { ok: false; error: string } {
  if (typeof csvText !== 'string' || !csvText.trim()) {
    return { ok: false, error: 'CSV content is empty.' };
  }
  if (Buffer.byteLength(csvText, 'utf8') > MAX_STATEMENT_CSV_BYTES) {
    return { ok: false, error: `CSV exceeds maximum size of ${MAX_STATEMENT_CSV_BYTES} bytes.` };
  }

  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return { ok: false, error: 'CSV must include a header row and at least one transaction row.' };
  }
  if (lines.length - 1 > MAX_STATEMENT_ROWS) {
    return { ok: false, error: `CSV exceeds maximum of ${MAX_STATEMENT_ROWS} rows per import.` };
  }

  const splitLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out.map((c) => c.trim());
  };

  const headers = splitLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const idx = (aliases: string[]) => headers.findIndex((h) => aliases.includes(h));

  const refIdx = idx(['reference', 'merchantref', 'orderref', 'paymentref']);
  const provIdx = idx(['providerreference', 'paynowreference', 'paynowref', 'providerref', 'txid']);
  const amtIdx = idx(['amount', 'amountusd', 'total', 'totalusd']);
  const curIdx = idx(['currency', 'ccy']);
  const statusIdx = idx(['status', 'state']);
  const tsIdx = idx(['timestamp', 'date', 'createdat', 'paidat']);

  if (amtIdx === -1 || (refIdx === -1 && provIdx === -1)) {
    return {
      ok: false,
      error: 'CSV requires an amount column and either a reference or provider_reference column.',
    };
  }

  const rows: StatementRowInput[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitLine(lines[i]);
    const rawAmt = String(cols[amtIdx] || '').replace(/[$,\s]/g, '');
    const amountUsd = Number(rawAmt);
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
      return { ok: false, error: `Invalid amount on CSV row ${i + 1}.` };
    }
    const reference = refIdx !== -1 ? sanitizeCell(cols[refIdx] || '') : '';
    const providerReference = provIdx !== -1 ? sanitizeCell(cols[provIdx] || '') : '';
    if (!reference && !providerReference) {
      return { ok: false, error: `Missing reference on CSV row ${i + 1}.` };
    }
    rows.push({
      reference: reference || undefined,
      providerReference: providerReference || undefined,
      amountUsd: roundMoneyUsd(amountUsd),
      currency: curIdx !== -1 ? sanitizeCell(cols[curIdx] || 'USD').toUpperCase() || 'USD' : 'USD',
      status: statusIdx !== -1 ? sanitizeCell(cols[statusIdx] || 'paid').toLowerCase() : 'paid',
      timestamp: tsIdx !== -1 ? sanitizeCell(cols[tsIdx] || '') : undefined,
    });
  }

  return { ok: true, rows };
}

/**
 * Pure comparison helper classifying a single merchant statement row against known system orders.
 */
export function classifyStatementRow(
  row: StatementRowInput,
  ordersByRef: Map<string, { id: number; paymentRef: string; providerRef: string; totalUsd: number; currency: string; status: string }>,
  ordersByProvRef: Map<string, { id: number; paymentRef: string; providerRef: string; totalUsd: number; currency: string; status: string }>
):
  | { outcome: 'matched'; orderId: number; orderRef: string }
  | { outcome: 'currency_mismatch'; orderId: number | null; orderRef: string; detail: string }
  | { outcome: 'amount_mismatch'; orderId: number; orderRef: string; expectedUsd: number; detail: string }
  | { outcome: 'missing_in_system'; detail: string } {
  const cur = String(row.currency || 'USD').trim().toUpperCase() || 'USD';
  const match =
    (row.providerReference && ordersByProvRef.get(row.providerReference)) ||
    (row.reference && ordersByRef.get(row.reference)) ||
    null;

  if (cur !== 'USD') {
    return {
      outcome: 'currency_mismatch',
      orderId: match ? match.id : null,
      orderRef: match ? match.paymentRef : row.reference || '',
      detail: `Statement row currency is ${cur}; launch accepts USD only.`,
    };
  }

  if (!match) {
    return {
      outcome: 'missing_in_system',
      detail: `Merchant statement shows $${roundMoneyUsd(row.amountUsd).toFixed(2)} USD (${row.providerReference || row.reference}) with no matching marketplace order.`,
    };
  }

  if (!verifyExactUsdAmount(row.amountUsd, match.totalUsd)) {
    return {
      outcome: 'amount_mismatch',
      orderId: match.id,
      orderRef: match.paymentRef,
      expectedUsd: match.totalUsd,
      detail: `Order #${match.id} expects $${match.totalUsd.toFixed(2)} USD, statement shows $${roundMoneyUsd(row.amountUsd).toFixed(2)} USD.`,
    };
  }

  return { outcome: 'matched', orderId: match.id, orderRef: match.paymentRef };
}

async function persistReconciliationRunTx(
  tx: any,
  input: {
    runType: 'scheduled' | 'manual' | 'statement_import';
    triggeredByUserId?: number | null;
    summary: Record<string, unknown>;
    exceptions: MarketplaceExceptionInput[];
  }
) {
  const highCount = input.exceptions.filter((e) => e.severity === 'high').length;
  const status =
    highCount > 0 ? 'DISCREPANCIES_FOUND' : input.exceptions.length > 0 ? 'REVIEW_REQUIRED' : 'HEALTHY';
  const runRef = createFinancialReference('RECON');

  const runIns = await tx.execute(sql`
    INSERT INTO reconciliation_runs (
      reference, run_type, status, currency, discrepancy_count, high_severity_count,
      summary_json, triggered_by_user_id
    ) VALUES (
      ${runRef}, ${input.runType}, ${status}, 'USD',
      ${input.exceptions.length}, ${highCount},
      ${JSON.stringify(input.summary)}::jsonb,
      ${input.triggeredByUserId ?? null}
    )
    RETURNING *
  `);
  const run = runIns.rows?.[0] as any;

  for (const exc of input.exceptions) {
    const excRef = createFinancialReference('EXC');
    await tx.execute(sql`
      INSERT INTO reconciliation_exceptions (
        reference, run_id, exception_code, severity, entity_type, entity_id,
        order_reference, provider_reference, expected_usd, actual_usd, currency, detail, status
      ) VALUES (
        ${excRef}, ${run.id}, ${exc.exceptionCode}, ${exc.severity},
        ${exc.entityType}, ${String(exc.entityId)},
        ${String(exc.orderReference || '')}, ${String(exc.providerReference || '')},
        ${exc.expectedUsd ?? null}, ${exc.actualUsd ?? null},
        ${String(exc.currency || 'USD').toUpperCase().slice(0, 8)},
        ${String(exc.detail || '').slice(0, 500)}, 'open'
      )
      ON CONFLICT DO NOTHING
    `);
  }

  await recordAuditEvent(tx, {
    actorUserId: input.triggeredByUserId ?? null,
    actorRole: input.triggeredByUserId ? 'admin' : 'system',
    action: input.runType === 'statement_import' ? 'reconciliation.statement_imported' : 'reconciliation.completed',
    entityType: 'reconciliation_run',
    entityId: run.id,
    reference: runRef,
    details: { runType: input.runType, status, discrepancyCount: input.exceptions.length, highSeverityCount: highCount },
  });

  return { run, status, discrepancyCount: input.exceptions.length, highSeverityCount: highCount };
}

/**
 * Runs a full marketplace reconciliation sweep across Steps 1–4:
 * payments, escrow holds, handover/freeze flags, double-entry ledger, audit hash chain, payouts, and refunds.
 */
export async function runMarketplaceReconciliation(options?: {
  runType?: 'scheduled' | 'manual';
  triggeredByUserId?: number | null;
}) {
  const [
    ledgerIntegrity,
    auditIntegrity,
    paidMissingEscrow,
    paidMissingLedger,
    releasedMissingLedger,
    paidPayoutsMissingLedger,
    paidRefundsMissingLedger,
    attemptExceptions,
    refundFlaggedNoRefund,
    frozenOrders,
    overdueUnpaid,
    stalePayouts,
    staleRefunds,
  ] = await Promise.all([
    verifyDoubleEntryIntegrity(),
    verifyAuditEventChain(10000),
    db.execute(sql`
      SELECT mo.id, mo.payment_ref, mo.total_usd
      FROM marketplace_orders mo
      WHERE mo.status IN ('paid', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way', 'delivered')
        AND NOT EXISTS (SELECT 1 FROM escrow_holds eh WHERE eh.order_id = mo.id)
      LIMIT 50
    `),
    db.execute(sql`
      SELECT mo.id, mo.payment_ref, mo.total_usd
      FROM marketplace_orders mo
      WHERE mo.status IN ('paid', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way', 'delivered')
        AND NOT EXISTS (
          SELECT 1 FROM financial_ledger fl
          WHERE fl.reference = mo.payment_ref AND fl.entry_type = 'marketplace_escrow_hold'
        )
      LIMIT 50
    `),
    db.execute(sql`
      SELECT eh.id, eh.order_id, eh.release_reference, eh.amount_usd, eh.seller_delivery_bonus_usd
      FROM escrow_holds eh
      WHERE eh.status = 'released'
        AND eh.release_reference IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM financial_ledger fl
          WHERE fl.reference = eh.release_reference AND fl.entry_type = 'seller_payout_payable'
        )
      LIMIT 50
    `),
    db.execute(sql`
      SELECT id, reference, order_id, amount_usd
      FROM seller_payouts
      WHERE status = 'paid'
        AND NOT EXISTS (
          SELECT 1 FROM financial_ledger fl
          WHERE fl.reference = seller_payouts.reference AND fl.entry_type = 'seller_payout_cleared'
        )
      LIMIT 50
    `),
    db.execute(sql`
      SELECT id, reference, order_id, amount_usd
      FROM marketplace_refunds
      WHERE status = 'paid'
        AND NOT EXISTS (
          SELECT 1 FROM financial_ledger fl
          WHERE fl.reference = marketplace_refunds.reference AND fl.entry_type = 'buyer_refund_paid'
        )
      LIMIT 50
    `),
    db.execute(sql`
      SELECT id, order_id, reference, provider_reference, expected_amount_usd, received_amount_usd, currency, status, reason
      FROM marketplace_payment_attempts
      WHERE status IN ('unmatched', 'amount_mismatch', 'reversed')
      ORDER BY created_at DESC
      LIMIT 50
    `),
    db.execute(sql`
      SELECT mo.id, mo.payment_ref, mo.total_usd
      FROM marketplace_orders mo
      WHERE mo.status = 'refund_flagged'
        AND NOT EXISTS (
          SELECT 1 FROM marketplace_refunds mr
          WHERE mr.order_id = mo.id AND mr.status IN ('pending_approval', 'approved', 'paid')
        )
      LIMIT 50
    `),
    db.execute(sql`
      SELECT id, payment_ref, total_usd, freeze_reason
      FROM marketplace_orders
      WHERE payout_frozen = true AND status NOT IN ('refunded', 'cancelled', 'expired')
      LIMIT 50
    `),
    db.execute(sql`
      SELECT id, payment_ref, total_usd
      FROM marketplace_orders
      WHERE status = 'awaiting_payment'
        AND (
          (expires_at IS NOT NULL AND expires_at <= now() - interval '15 minutes')
          OR (expires_at IS NULL AND created_at <= now() - interval '45 minutes')
        )
      LIMIT 50
    `),
    db.execute(sql`
      SELECT id, reference, amount_usd, status
      FROM seller_payouts
      WHERE status IN ('pending_approval', 'approved')
        AND prepared_at <= now() - interval '48 hours'
      LIMIT 50
    `),
    db.execute(sql`
      SELECT id, reference, amount_usd, status
      FROM marketplace_refunds
      WHERE status IN ('pending_approval', 'approved')
        AND prepared_at <= now() - interval '48 hours'
      LIMIT 50
    `),
  ]);

  const exceptions: MarketplaceExceptionInput[] = [];

  if (!ledgerIntegrity.ok) {
    if (ledgerIntegrity.imbalanceCents !== 0 || ledgerIntegrity.unbalancedReferences.length > 0) {
      exceptions.push({
        exceptionCode: 'LEDGER_IMBALANCE',
        severity: 'high',
        entityType: 'financial_ledger',
        entityId: 'global',
        expectedUsd: Number((ledgerIntegrity.pairedCreditsCents / 100).toFixed(2)),
        actualUsd: Number((ledgerIntegrity.pairedDebitsCents / 100).toFixed(2)),
        detail: `Double-entry imbalance of ${ledgerIntegrity.imbalanceCents} cents across ${ledgerIntegrity.unbalancedReferences.length} reference(s).`,
      });
    }
    if (ledgerIntegrity.nonUsdEntries > 0) {
      exceptions.push({
        exceptionCode: 'NON_USD_LEDGER_ENTRY',
        severity: 'high',
        entityType: 'financial_ledger',
        entityId: 'currency_check',
        detail: `Found ${ledgerIntegrity.nonUsdEntries} non-USD ledger entry(ies).`,
      });
    }
  }

  if (!auditIntegrity.ok) {
    exceptions.push({
      exceptionCode: 'AUDIT_CHAIN_BROKEN',
      severity: 'high',
      entityType: 'audit_events',
      entityId: String(auditIntegrity.brokenAtId ?? 'unknown'),
      detail: auditIntegrity.reason || 'Audit event hash chain verification failed.',
    });
  }

  for (const r of (paidMissingEscrow.rows || []) as any[]) {
    exceptions.push({
      exceptionCode: 'PAID_ORDER_MISSING_ESCROW',
      severity: 'high',
      entityType: 'marketplace_order',
      entityId: r.id,
      orderReference: r.payment_ref,
      expectedUsd: Number(r.total_usd || 0),
      detail: `Paid order #${r.id} has no escrow_holds record.`,
    });
  }
  for (const r of (paidMissingLedger.rows || []) as any[]) {
    exceptions.push({
      exceptionCode: 'PAID_ORDER_MISSING_LEDGER',
      severity: 'high',
      entityType: 'marketplace_order',
      entityId: r.id,
      orderReference: r.payment_ref,
      expectedUsd: Number(r.total_usd || 0),
      detail: `Paid order #${r.id} is missing its marketplace_escrow_hold ledger entry.`,
    });
  }
  for (const r of (releasedMissingLedger.rows || []) as any[]) {
    exceptions.push({
      exceptionCode: 'RELEASED_ESCROW_MISSING_LEDGER',
      severity: 'high',
      entityType: 'escrow_hold',
      entityId: r.id,
      orderReference: r.release_reference,
      expectedUsd: roundMoneyUsd(Number(r.amount_usd || 0) + Number(r.seller_delivery_bonus_usd || 0)),
      detail: `Released escrow #${r.id} (order #${r.order_id}) is missing its seller_payout_payable ledger entry.`,
    });
  }
  for (const r of (paidPayoutsMissingLedger.rows || []) as any[]) {
    exceptions.push({
      exceptionCode: 'PAID_PAYOUT_MISSING_LEDGER',
      severity: 'high',
      entityType: 'seller_payout',
      entityId: r.id,
      orderReference: r.reference,
      expectedUsd: Number(r.amount_usd || 0),
      detail: `Paid seller payout #${r.id} is missing its seller_payout_cleared ledger entry.`,
    });
  }
  for (const r of (paidRefundsMissingLedger.rows || []) as any[]) {
    exceptions.push({
      exceptionCode: 'PAID_REFUND_MISSING_LEDGER',
      severity: 'high',
      entityType: 'marketplace_refund',
      entityId: r.id,
      orderReference: r.reference,
      expectedUsd: Number(r.amount_usd || 0),
      detail: `Paid refund #${r.id} is missing its buyer_refund_paid ledger entry.`,
    });
  }
  for (const r of (attemptExceptions.rows || []) as any[]) {
    exceptions.push({
      exceptionCode: 'PAYMENT_ATTEMPT_EXCEPTION',
      severity: 'high',
      entityType: 'marketplace_payment_attempt',
      entityId: r.id,
      orderReference: r.reference,
      providerReference: r.provider_reference || '',
      expectedUsd: r.expected_amount_usd !== null ? Number(r.expected_amount_usd) : null,
      actualUsd: r.received_amount_usd !== null ? Number(r.received_amount_usd) : null,
      currency: r.currency || 'USD',
      detail: `${r.status}: ${r.reason || 'Payment attempt flagged for staff review.'}`,
    });
  }
  for (const r of (refundFlaggedNoRefund.rows || []) as any[]) {
    exceptions.push({
      exceptionCode: 'REFUND_FLAGGED_AWAITING_ACTION',
      severity: 'medium',
      entityType: 'marketplace_order',
      entityId: r.id,
      orderReference: r.payment_ref,
      expectedUsd: Number(r.total_usd || 0),
      detail: `Order #${r.id} is flagged for refund but has no prepared refund request yet.`,
    });
  }
  for (const r of (frozenOrders.rows || []) as any[]) {
    exceptions.push({
      exceptionCode: 'ORDER_FROZEN_REVIEW',
      severity: 'medium',
      entityType: 'marketplace_order',
      entityId: r.id,
      orderReference: r.payment_ref,
      expectedUsd: Number(r.total_usd || 0),
      detail: `Order #${r.id} payout is frozen: ${r.freeze_reason || 'Pending review.'}`,
    });
  }
  for (const r of (overdueUnpaid.rows || []) as any[]) {
    exceptions.push({
      exceptionCode: 'OVERDUE_UNPAID_ORDER',
      severity: 'medium',
      entityType: 'marketplace_order',
      entityId: r.id,
      orderReference: r.payment_ref,
      expectedUsd: Number(r.total_usd || 0),
      detail: `Unpaid order #${r.id} is past its 30-minute hold window (awaiting Paynow recheck).`,
    });
  }
  for (const r of (stalePayouts.rows || []) as any[]) {
    exceptions.push({
      exceptionCode: 'STALE_PAYOUT_OR_REFUND',
      severity: 'medium',
      entityType: 'seller_payout',
      entityId: r.id,
      orderReference: r.reference,
      expectedUsd: Number(r.amount_usd || 0),
      detail: `Seller payout #${r.id} has remained ${r.status} for over 48 hours.`,
    });
  }
  for (const r of (staleRefunds.rows || []) as any[]) {
    exceptions.push({
      exceptionCode: 'STALE_PAYOUT_OR_REFUND',
      severity: 'medium',
      entityType: 'marketplace_refund',
      entityId: r.id,
      orderReference: r.reference,
      expectedUsd: Number(r.amount_usd || 0),
      detail: `Buyer refund #${r.id} has remained ${r.status} for over 48 hours.`,
    });
  }

  const summary = {
    ledgerIntegrityOk: ledgerIntegrity.ok,
    ledgerEntries: ledgerIntegrity.totalEntries,
    ledgerImbalanceCents: ledgerIntegrity.imbalanceCents,
    auditChainOk: auditIntegrity.ok,
    auditEventsChecked: auditIntegrity.checked,
    counts: {
      paidMissingEscrow: (paidMissingEscrow.rows || []).length,
      paidMissingLedger: (paidMissingLedger.rows || []).length,
      releasedMissingLedger: (releasedMissingLedger.rows || []).length,
      paidPayoutsMissingLedger: (paidPayoutsMissingLedger.rows || []).length,
      paidRefundsMissingLedger: (paidRefundsMissingLedger.rows || []).length,
      attemptExceptions: (attemptExceptions.rows || []).length,
      refundFlaggedNoRefund: (refundFlaggedNoRefund.rows || []).length,
      frozenOrders: (frozenOrders.rows || []).length,
      overdueUnpaid: (overdueUnpaid.rows || []).length,
      stalePayouts: (stalePayouts.rows || []).length,
      staleRefunds: (staleRefunds.rows || []).length,
    },
  };

  const persisted = await db.transaction((tx) =>
    persistReconciliationRunTx(tx, {
      runType: options?.runType || 'manual',
      triggeredByUserId: options?.triggeredByUserId ?? null,
      summary,
      exceptions,
    })
  );

  return { ...persisted, summary, exceptions };
}

/**
 * Reconciles an imported Paynow / merchant statement against marketplace_orders.
 * NEVER marks orders paid automatically — only records exceptions for staff review.
 */
export async function reconcileMerchantStatement(input: {
  adminUserId: number;
  rows: StatementRowInput[];
}) {
  if (!Array.isArray(input.rows) || input.rows.length === 0) {
    return { ok: false as const, status: 400, error: 'Provide at least one statement row.' };
  }
  if (input.rows.length > MAX_STATEMENT_ROWS) {
    return { ok: false as const, status: 400, error: `Maximum ${MAX_STATEMENT_ROWS} rows allowed per import.` };
  }

  const ordRes = await db.execute(sql`
    SELECT id, payment_ref, provider_reference, total_usd, currency, status
    FROM marketplace_orders
    ORDER BY created_at DESC
    LIMIT 5000
  `);
  const ordersByRef = new Map<string, any>();
  const ordersByProvRef = new Map<string, any>();
  for (const r of (ordRes.rows || []) as any[]) {
    const item = {
      id: Number(r.id),
      paymentRef: String(r.payment_ref || ''),
      providerRef: String(r.provider_reference || ''),
      totalUsd: roundMoneyUsd(Number(r.total_usd || 0)),
      currency: String(r.currency || 'USD').toUpperCase(),
      status: String(r.status || ''),
    };
    if (item.paymentRef) ordersByRef.set(item.paymentRef, item);
    if (item.providerRef) ordersByProvRef.set(item.providerRef, item);
  }

  let matched = 0;
  const exceptions: MarketplaceExceptionInput[] = [];
  const matchedOrderIds = new Set<number>();

  for (const row of input.rows) {
    const res = classifyStatementRow(row, ordersByRef, ordersByProvRef);
    if (res.outcome === 'matched') {
      matched += 1;
      matchedOrderIds.add(res.orderId);
    } else if (res.outcome === 'currency_mismatch') {
      exceptions.push({
        exceptionCode: 'STATEMENT_CURRENCY_MISMATCH',
        severity: 'high',
        entityType: res.orderId ? 'marketplace_order' : 'statement_row',
        entityId: res.orderId ?? (row.providerReference || row.reference || 'unknown'),
        orderReference: res.orderRef,
        providerReference: row.providerReference || '',
        actualUsd: roundMoneyUsd(Number(row.amountUsd)),
        currency: row.currency || 'UNKNOWN',
        detail: res.detail,
      });
    } else if (res.outcome === 'amount_mismatch') {
      exceptions.push({
        exceptionCode: 'STATEMENT_AMOUNT_MISMATCH',
        severity: 'high',
        entityType: 'marketplace_order',
        entityId: res.orderId,
        orderReference: res.orderRef,
        providerReference: row.providerReference || '',
        expectedUsd: res.expectedUsd,
        actualUsd: roundMoneyUsd(Number(row.amountUsd)),
        currency: 'USD',
        detail: res.detail,
      });
    } else {
      exceptions.push({
        exceptionCode: 'STATEMENT_MISSING_IN_SYSTEM',
        severity: 'high',
        entityType: 'statement_row',
        entityId: row.providerReference || row.reference || 'unknown',
        orderReference: row.reference || '',
        providerReference: row.providerReference || '',
        actualUsd: roundMoneyUsd(Number(row.amountUsd)),
        currency: 'USD',
        detail: res.detail,
      });
    }
  }

  const summary = {
    totalRows: input.rows.length,
    matched,
    exceptions: exceptions.length,
    matchedOrderIdsCount: matchedOrderIds.size,
  };

  const persisted = await db.transaction((tx) =>
    persistReconciliationRunTx(tx, {
      runType: 'statement_import',
      triggeredByUserId: input.adminUserId,
      summary,
      exceptions,
    })
  );

  return { ok: true as const, ...persisted, summary, exceptions };
}

export async function resolveReconciliationException(input: {
  exceptionId: number;
  adminUserId: number;
  resolutionNote: string;
}) {
  const cleanNote = String(input.resolutionNote || '').trim().slice(0, 500);
  if (cleanNote.length < 6) {
    return { ok: false as const, status: 400, error: 'Resolution note is required (minimum 6 characters).' };
  }

  return db.transaction(async (tx) => {
    const er = await tx.execute(
      sql`SELECT * FROM reconciliation_exceptions WHERE id = ${input.exceptionId} FOR UPDATE`
    );
    const exc = er.rows?.[0] as any;
    if (!exc) return { ok: false as const, status: 404, error: 'Reconciliation exception not found.' };
    if (exc.status !== 'open') {
      return { ok: false as const, status: 409, error: 'Reconciliation exception is already resolved.' };
    }

    const upd = await tx.execute(sql`
      UPDATE reconciliation_exceptions
      SET status = 'resolved',
          resolved_by_user_id = ${input.adminUserId},
          resolution_note = ${cleanNote},
          resolved_at = now()
      WHERE id = ${exc.id}
      RETURNING *
    `);

    await recordAuditEvent(tx, {
      actorUserId: input.adminUserId,
      actorRole: 'admin',
      action: 'reconciliation.exception_resolved',
      entityType: 'reconciliation_exception',
      entityId: exc.id,
      reference: String(exc.reference),
      details: { exceptionCode: exc.exception_code, resolutionNote: cleanNote },
    });

    return { ok: true as const, exception: upd.rows?.[0] };
  });
}

let mpReconTimer: NodeJS.Timeout | null = null;
export function startMarketplaceReconciliationJob(intervalMs = 60 * 60 * 1000): void {
  if (mpReconTimer) return;
  const run = async () => {
    try {
      const result = await runMarketplaceReconciliation({ runType: 'scheduled' });
      if (result.discrepancyCount > 0) {
        console.warn('[Reconciliation] Marketplace discrepancies found:', {
          status: result.status,
          discrepancies: result.discrepancyCount,
          high: result.highSeverityCount,
        });
      }
    } catch (err) {
      console.warn('[Reconciliation] Marketplace sweep skipped:', (err as Error)?.message || err);
    }
  };
  mpReconTimer = setInterval(() => void run(), Math.max(5 * 60_000, intervalMs));
  if (typeof mpReconTimer.unref === 'function') mpReconTimer.unref();
}
