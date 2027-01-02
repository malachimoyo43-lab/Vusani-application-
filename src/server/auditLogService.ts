import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';

const AUDIT_CHAIN_LOCK_ID = 73910428;
const GENESIS_HASH = 'GENESIS';

const SENSITIVE_KEY_PATTERN =
  /^(pin|mobilepin|ecocashpin|onemoneypin|innbuckspin|mpin|walletpin|password|passwordhash|token|secret|hash|code|pickupcode|deliverycode|codeciphertext|code_ciphertext|codehash|code_hash|codesalt|code_salt|pollurl|poll_url|authorization|cookie)$/i;

export interface AuditEventInput {
  actorUserId?: number | null;
  actorRole?: 'buyer' | 'seller' | 'admin' | 'system' | string;
  action: string;
  entityType: string;
  entityId: string | number;
  reference?: string;
  currency?: string;
  details?: Record<string, unknown>;
}

/**
 * Recursively strips secrets, PINs, tokens, handover codes, and poll URLs before writing audit entries.
 * Masks phone-like values.
 */
export function sanitizeAuditDetails(raw: unknown, depth = 0): unknown {
  if (depth > 4) return '[TRUNCATED]';
  if (raw === null || raw === undefined) return raw;
  if (typeof raw === 'number' || typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') return raw.slice(0, 400);
  if (Array.isArray(raw)) return raw.slice(0, 20).map((item) => sanitizeAuditDetails(item, depth + 1));
  if (typeof raw === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else if (/phone/i.test(k) && typeof v === 'string') {
        const digits = v.replace(/[^\d+]/g, '');
        out[k] = digits.length <= 4 ? '****' : `${digits.slice(0, 3)}****${digits.slice(-3)}`;
      } else {
        out[k] = sanitizeAuditDetails(v, depth + 1);
      }
    }
    return out;
  }
  return String(raw).slice(0, 200);
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

export function computeAuditEventHash(
  prevHash: string,
  payload: {
    actorUserId: number | null;
    actorRole: string;
    action: string;
    entityType: string;
    entityId: string;
    reference: string;
    currency: string;
    detailsJson: unknown;
  }
): string {
  const canonical = stableStringify({ prevHash, ...payload });
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

async function appendAuditEventTx(tx: any, input: AuditEventInput) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${AUDIT_CHAIN_LOCK_ID})`);

  const lastRes = await tx.execute(
    sql`SELECT event_hash FROM audit_events ORDER BY id DESC LIMIT 1`
  );
  const prevHash = String((lastRes.rows?.[0] as any)?.event_hash || GENESIS_HASH);

  const actorUserId =
    input.actorUserId !== undefined && input.actorUserId !== null && Number.isInteger(Number(input.actorUserId))
      ? Number(input.actorUserId)
      : null;
  const actorRole = String(input.actorRole || 'system').trim().slice(0, 24) || 'system';
  const action = String(input.action || '').trim().slice(0, 80);
  const entityType = String(input.entityType || '').trim().slice(0, 60);
  const entityId = String(input.entityId ?? '').trim().slice(0, 120);
  const reference = String(input.reference || '').trim().slice(0, 120);
  const detailsJson = sanitizeAuditDetails(input.details || {}) as Record<string, unknown>;

  const eventHash = computeAuditEventHash(prevHash, {
    actorUserId,
    actorRole,
    action,
    entityType,
    entityId,
    reference,
    currency: 'USD',
    detailsJson,
  });

  const ins = await tx.execute(sql`
    INSERT INTO audit_events (
      actor_user_id, actor_role, action, entity_type, entity_id,
      reference, currency, details_json, prev_hash, event_hash
    ) VALUES (
      ${actorUserId}, ${actorRole}, ${action}, ${entityType}, ${entityId},
      ${reference}, 'USD', ${JSON.stringify(detailsJson)}::jsonb, ${prevHash}, ${eventHash}
    )
    RETURNING id, action, entity_type, entity_id, reference, prev_hash, event_hash, created_at
  `);
  return ins.rows?.[0] || null;
}

/**
 * Appends a tamper-evident hash-chained audit event inside the caller's transaction
 * (or opens a short atomic transaction if called with the root db instance).
 */
export async function recordAuditEvent(txOrDb: any, input: AuditEventInput) {
  if (txOrDb && txOrDb !== db) {
    return appendAuditEventTx(txOrDb, input);
  }
  return db.transaction((tx) => appendAuditEventTx(tx, input));
}

/**
 * Verifies the SHA-256 hash chain across audit_events to detect tampering, gaps, or reordering.
 */
export async function verifyAuditEventChain(maxRows = 5000): Promise<{
  ok: boolean;
  checked: number;
  brokenAtId: number | null;
  reason: string | null;
  headHash: string | null;
}> {
  const limit = Math.max(1, Math.min(20000, Math.floor(maxRows)));
  const res = await db.execute(sql`
    SELECT id, actor_user_id, actor_role, action, entity_type, entity_id,
           reference, currency, details_json, prev_hash, event_hash
    FROM audit_events
    ORDER BY id ASC
    LIMIT ${limit}
  `);
  const rows = (res.rows || []) as any[];
  let expectedPrev = GENESIS_HASH;
  let lastHash: string | null = null;

  for (const row of rows) {
    if (String(row.prev_hash) !== expectedPrev) {
      return {
        ok: false,
        checked: rows.indexOf(row) + 1,
        brokenAtId: Number(row.id),
        reason: `Broken prev_hash link at event #${row.id}.`,
        headHash: lastHash,
      };
    }
    const recomputed = computeAuditEventHash(expectedPrev, {
      actorUserId: row.actor_user_id === null || row.actor_user_id === undefined ? null : Number(row.actor_user_id),
      actorRole: String(row.actor_role),
      action: String(row.action),
      entityType: String(row.entity_type),
      entityId: String(row.entity_id),
      reference: String(row.reference || ''),
      currency: String(row.currency || 'USD'),
      detailsJson: row.details_json || {},
    });
    if (recomputed !== String(row.event_hash)) {
      return {
        ok: false,
        checked: rows.indexOf(row) + 1,
        brokenAtId: Number(row.id),
        reason: `Hash mismatch at event #${row.id} (content modified).`,
        headHash: lastHash,
      };
    }
    expectedPrev = recomputed;
    lastHash = recomputed;
  }

  return {
    ok: true,
    checked: rows.length,
    brokenAtId: null,
    reason: null,
    headHash: lastHash,
  };
}

/**
 * Verifies double-entry ledger balance invariants in exact integer USD cents.
 */
export async function verifyDoubleEntryIntegrity(): Promise<{
  ok: boolean;
  totalEntries: number;
  totalCreditsCents: number;
  totalDebitsCents: number;
  pairedCreditsCents: number;
  pairedDebitsCents: number;
  imbalanceCents: number;
  unbalancedReferences: Array<{ reference: string; diffCents: number }>;
  nonUsdEntries: number;
}> {
  const [totalsRes, pairedRes, unbalancedRes, nonUsdRes] = await Promise.all([
    db.execute(sql`
      SELECT
        COUNT(*)::int AS total_entries,
        COALESCE(SUM(amount_cents) FILTER (WHERE direction = 'credit'), 0)::bigint AS credits_cents,
        COALESCE(SUM(amount_cents) FILTER (WHERE direction = 'debit'), 0)::bigint AS debits_cents
      FROM financial_ledger
    `),
    db.execute(sql`
      SELECT
        COALESCE(SUM(amount_cents) FILTER (WHERE direction = 'credit'), 0)::bigint AS paired_credits_cents,
        COALESCE(SUM(amount_cents) FILTER (WHERE direction = 'debit'), 0)::bigint AS paired_debits_cents
      FROM financial_ledger
      WHERE metadata->>'doubleEntry' = 'true'
    `),
    db.execute(sql`
      SELECT
        reference,
        SUM(CASE WHEN direction = 'credit' THEN amount_cents ELSE -amount_cents END)::bigint AS diff_cents
      FROM financial_ledger
      WHERE metadata->>'doubleEntry' = 'true'
      GROUP BY reference
      HAVING SUM(CASE WHEN direction = 'credit' THEN amount_cents ELSE -amount_cents END) <> 0
      LIMIT 50
    `),
    db.execute(sql`
      SELECT COUNT(*)::int AS non_usd_count
      FROM financial_ledger
      WHERE currency <> 'USD'
    `),
  ]);

  const totals = (totalsRes.rows?.[0] || {}) as any;
  const paired = (pairedRes.rows?.[0] || {}) as any;
  const pairedCreditsCents = Number(paired.paired_credits_cents || 0);
  const pairedDebitsCents = Number(paired.paired_debits_cents || 0);
  const imbalanceCents = pairedCreditsCents - pairedDebitsCents;
  const unbalancedReferences = ((unbalancedRes.rows || []) as any[]).map((r) => ({
    reference: String(r.reference),
    diffCents: Number(r.diff_cents || 0),
  }));
  const nonUsdEntries = Number((nonUsdRes.rows?.[0] as any)?.non_usd_count || 0);

  return {
    ok: imbalanceCents === 0 && unbalancedReferences.length === 0 && nonUsdEntries === 0,
    totalEntries: Number(totals.total_entries || 0),
    totalCreditsCents: Number(totals.credits_cents || 0),
    totalDebitsCents: Number(totals.debits_cents || 0),
    pairedCreditsCents,
    pairedDebitsCents,
    imbalanceCents,
    unbalancedReferences,
    nonUsdEntries,
  };
}
