-- Phase 01 (Cards 01.3 & 01.5): Authentication Security Migration
-- Run against a backed-up database during a maintenance window.
-- DO NOT run blindly if duplicate registered emails exist — run the preflight query first.

-- 1. Preflight check: must return 0 rows before creating the partial unique index.
SELECT lower(email) AS normalized_email, COUNT(*) AS duplicate_count
FROM users
WHERE is_guest = false
GROUP BY lower(email)
HAVING COUNT(*) > 1;

-- 2. Partial unique index preventing duplicate case-variant registered accounts.
CREATE UNIQUE INDEX IF NOT EXISTS users_registered_lower_email_idx
  ON users (lower(email))
  WHERE is_guest = false;

-- 3. Shared DB-backed auth login attempt tracking (replaces per-instance in-memory Map).
CREATE TABLE IF NOT EXISTS auth_login_attempts (
  key_hash text PRIMARY KEY,
  failure_count integer NOT NULL DEFAULT 0,
  window_reset_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_login_attempts_reset
  ON auth_login_attempts (window_reset_at);
