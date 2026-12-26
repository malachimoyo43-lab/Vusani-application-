import crypto from 'node:crypto';
import { db } from '../db/index.ts';
import { financialLedger } from '../db/schema.ts';
import { isValidPaymentReference, moneyToCents } from './paynow.ts';

export type LedgerDirection = 'credit' | 'debit';

export interface LedgerEntryInput {
  userId: number;
  reference: string;
  entryType: string;
  direction: LedgerDirection;
  amountUsd: number;
  description: string;
  metadata?: Record<string, unknown>;
}

/**
 * Inserts an immutable integer-cent entry into financial_ledger inside a DB transaction.
 * Duplicate (reference, entryType) pairs are ignored idempotently.
 */
export async function recordFinancialEntry(
  tx: any = db,
  input: LedgerEntryInput
) {
  if (!Number.isSafeInteger(input.userId) || input.userId <= 0) {
    throw new Error('Invalid ledger user.');
  }
  if (!isValidPaymentReference(input.reference)) {
    throw new Error('Invalid ledger reference.');
  }
  if (input.direction !== 'credit' && input.direction !== 'debit') {
    throw new Error('Invalid ledger direction.');
  }
  const cents = moneyToCents(input.amountUsd);
  if (cents === null || !Number.isSafeInteger(cents) || cents <= 0) {
    throw new Error('Invalid ledger amount.');
  }
  if (!input.entryType || input.entryType.length > 60 || !/^[a-z0-9_]+$/.test(input.entryType)) {
    throw new Error('Invalid ledger entry type.');
  }

  const [entry] = await tx
    .insert(financialLedger)
    .values({
      userId: input.userId,
      reference: input.reference,
      entryType: input.entryType,
      direction: input.direction,
      amountCents: cents,
      currency: 'USD',
      description: String(input.description || '').slice(0, 250),
      metadata: input.metadata || {},
    })
    .onConflictDoNothing()
    .returning();

  return entry ?? null;
}

/**
 * Records a balanced double-entry movement (one credit + one equal debit) atomically.
 * Both legs share the same transaction reference and integer-cent amount.
 */
export async function recordDoubleEntry(
  tx: any,
  input: {
    userId: number;
    counterpartyUserId?: number;
    reference: string;
    creditEntryType: string;
    debitEntryType: string;
    amountUsd: number;
    description: string;
    metadata?: Record<string, unknown>;
  }
) {
  if (input.creditEntryType === input.debitEntryType) {
    throw new Error('Double-entry credit and debit entry types must differ.');
  }
  const meta = {
    ...(input.metadata || {}),
    doubleEntry: true,
    pairedCreditType: input.creditEntryType,
    pairedDebitType: input.debitEntryType,
  };
  const credit = await recordFinancialEntry(tx, {
    userId: input.userId,
    reference: input.reference,
    entryType: input.creditEntryType,
    direction: 'credit',
    amountUsd: input.amountUsd,
    description: input.description,
    metadata: meta,
  });
  const debit = await recordFinancialEntry(tx, {
    userId: input.counterpartyUserId ?? input.userId,
    reference: input.reference,
    entryType: input.debitEntryType,
    direction: 'debit',
    amountUsd: input.amountUsd,
    description: `[Clearing] ${input.description}`,
    metadata: meta,
  });
  return { credit, debit };
}

/**
 * Records an immutable reversing entry instead of editing or deleting historical ledger rows.
 */
export async function recordReversingEntry(
  tx: any,
  input: {
    userId: number;
    originalReference: string;
    reversalReference: string;
    originalDirection: LedgerDirection;
    reversalEntryType: string;
    amountUsd: number;
    reason: string;
    metadata?: Record<string, unknown>;
  }
) {
  const reverseDirection: LedgerDirection = input.originalDirection === 'credit' ? 'debit' : 'credit';
  return recordFinancialEntry(tx, {
    userId: input.userId,
    reference: input.reversalReference,
    entryType: input.reversalEntryType,
    direction: reverseDirection,
    amountUsd: input.amountUsd,
    description: `Reversal of ${input.originalReference}: ${input.reason}`,
    metadata: {
      ...(input.metadata || {}),
      reversesReference: input.originalReference,
    },
  });
}

export function createFinancialReference(prefix: string): string {
  const safePrefix = prefix.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 16) || 'VUS';
  return `${safePrefix}-${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
}
