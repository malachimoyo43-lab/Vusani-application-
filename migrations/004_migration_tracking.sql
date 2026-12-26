-- Migration 004: Dedicated database migration tracking table (V6 Problem 9)
-- Safe, non-destructive, idempotent. Run after backing up the database.

CREATE TABLE IF NOT EXISTS schema_migrations (
  id serial PRIMARY KEY,
  version text NOT NULL UNIQUE,
  description text NOT NULL,
  checksum text,
  applied_at timestamp NOT NULL DEFAULT now()
);

INSERT INTO schema_migrations (version, description)
VALUES
  ('001_phase1_auth_security', 'Authentication hardening, session_version, and auth_action_tokens'),
  ('002_phase2_financial_ledger', 'Immutable integer-cent financial_ledger and unique references'),
  ('002b_phase2_rls_and_integrity', 'RLS policies and relational integrity constraints'),
  ('003_phase3_indexes_and_hardening', 'Hot-table indexes and performance hardening'),
  ('004_migration_tracking', 'Dedicated schema_migrations version tracking table')
ON CONFLICT (version) DO NOTHING;
