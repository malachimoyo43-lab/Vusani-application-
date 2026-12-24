-- Phase 2 Financial Ledger & Withdrawal Provider Reference Migration
-- Reference SQL for external/production databases (matches src/db/schema.ts)

BEGIN;

ALTER TABLE withdrawals
  ADD COLUMN IF NOT EXISTS provider_reference TEXT;

CREATE TABLE IF NOT EXISTS financial_ledger (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reference TEXT NOT NULL,
  entry_type TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  description TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT financial_ledger_reference_type_idx UNIQUE (reference, entry_type)
);

CREATE INDEX IF NOT EXISTS financial_ledger_user_created_idx
  ON financial_ledger (user_id, created_at DESC);

COMMIT;
