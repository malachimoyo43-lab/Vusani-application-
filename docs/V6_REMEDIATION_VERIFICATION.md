# Vusani V6 Remediation & Operations Guide

Audit reference: 26 December 2026 (`Vusani-application--main (6).zip`).

## 1. Proxy & Hosting Architecture (Problem 8)
- Express configures `app.set('trust proxy', resolveTrustProxySetting())` from `TRUST_PROXY`.
- **Single-hop managed hosting (AI Studio / Cloud Run / Render)**: default `TRUST_PROXY=1`.
- **Direct exposure (no reverse proxy)**: set `TRUST_PROXY=false`.
- **Multi-hop proxy chain (e.g., Cloudflare → Load Balancer → Node)**: set `TRUST_PROXY` to exact hop count or verified CIDR/IP allowlist.
- Always ensure the edge proxy strips/overwrites client-supplied `X-Forwarded-For` headers.

## 2. CSP & Embedding Policy (Problems 6 & 7)
- Production responses use a **per-request cryptographic nonce** (`script-src 'self' 'nonce-<base64>' ...`) with `'unsafe-inline'` removed from `script-src`.
- OAuth popup callback scripts (`socialAuth.ts`) carry the same per-request nonce.
- To stage changes safely, set `CSP_REPORT_ONLY=true` first, verify auth/maps/payments, then enforce.
- API routes return `frame-ancestors 'none'`. Standalone production HTML defaults to `frame-ancestors 'self'`; set `ALLOWED_FRAME_ANCESTORS` (exact origins only) when embedding is required, or `AI_STUDIO_PREVIEW=true` only inside AI Studio preview.

## 3. Database Migrations & Rollback (Problems 9 & 10)
- Run migrations in order **after backing up PostgreSQL**:
  1. `migrations/phase1_auth_security.sql`
  2. `migrations/phase2_financial_ledger.sql`
  3. `migrations/phase2_rls_and_integrity.sql`
  4. `migrations/phase3_indexes_and_hardening.sql`
  5. `migrations/004_migration_tracking.sql`
- Enable `REQUIRE_MIGRATION_VERSION=true` in production once `schema_migrations` is applied so startup halts if critical columns, unique indexes, check constraints, or migration versions are missing.
- Recovery rule: prefer forward-fix SQL migrations over destructive rollbacks; restore from tested backup/PITR only if data corruption occurs.

## 4. Incident Response & Monitoring (Problems 3, 12 & 13)
- Structured JSON logs redact secrets/tokens/passwords/cookies and correlate frontend reports via `X-Request-Id`.
- Admin endpoints:
  - `GET /api/admin/reconciliation` — live financial discrepancies across orders, ledger, payouts, contributions, and withdrawals.
  - `POST /api/admin/reconciliation/adjust` — auditable ledger adjustment (writes `financial_ledger` + `admin_audit_logs`, never mutates balances silently).
  - `GET /api/admin/monitoring` — uptime, memory, event counters, active alerts, recent incidents, AI daily/global usage, DB integrity, and storage health.

## 5. Android Release Pipeline (Problem 14)
1. Run `npm run typecheck && npm test && npm run build`.
2. Run `npx cap sync android` to copy latest approved `dist/` assets.
3. Run `npm run verify:android` to verify HTTPS-only config, backup disabled, versioning, minify, and no leaked dev endpoints or secret keys.
4. Build signed release artifact in Android Studio / CI keystore and test login, logout, account switching, offline sync quarantine, uploads, and payments on device before rollout.
