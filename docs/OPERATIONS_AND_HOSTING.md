# Vusani Production Operations, Hosting & Release Guide

This document records the external infrastructure, hosting, security, and release decisions required before accepting real users or real money (Phases 01–12).

## 1. Hosting Architecture Decision (Claude H3 — Owner Sign-Off Required)
Vusani currently uses:
- Local filesystem video storage (`uploads/videos/`) and `.owner` sidecar markers
- Background `ffmpeg` transcoding processes
- In-memory login/OTP/OAuth state maps (plus SQL migration files for DB-backed login attempts)

**This architecture is NOT compatible with stateless serverless platforms (e.g., Vercel serverless functions).**
Choose **one** before production traffic:
- **Option A — Always-On Container Host (Recommended shortest path)**: Run `server.ts` on a persistent Node.js container (e.g., Cloud Run with min-instances=1 + persistent volume or object storage, Railway, Fly.io, Render) where `ffmpeg` and long-running uploads work reliably. Add Redis for multi-instance rate limiting/OTP/OAuth state.
- **Option B — Serverless + External Services**: Move video storage + `.owner` metadata to durable S3/Supabase/GCS object storage with presigned URLs, move transcoding to a background worker/service, and move login/OTP/OAuth state and rate limits into Redis/PostgreSQL.

## 2. Required Production Environment Variables (Fail Closed)
Set these in server secrets (never prefix private keys with `VITE_`):
- `NODE_ENV=production`
- `SESSION_SECRET` (random secret, **>= 32 UTF-8 bytes** — server refuses to start otherwise)
- `APP_URL` (canonical HTTPS origin; never derived from `Host` header)
- `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`
- `SQL_CA_CERT` (PEM CA cert for encrypted TLS TCP database connections; required when connecting over non-socket TCP in production)
- `PAYNOW_INTEGRATION_ID`, `PAYNOW_INTEGRATION_KEY`, `PAYNOW_RETURN_URL`
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
- `PAYOUT_API_URL` (public HTTPS), `PAYOUT_API_KEY`
- `RESEND_API_KEY`, `AUTH_EMAIL_FROM="Vusani <vusanidigital@gmail.com>"`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` (or `APPLE_CLIENT_SECRET`)

## 3. Migrations & Database Backups
Before running any migration in production:
1. Take a full PostgreSQL snapshot/backup and verify restore into a staging database.
2. Run preflight duplicate queries inside:
   - `migrations/phase1_auth_security.sql`
   - `migrations/phase2_rls_and_integrity.sql`
   - `migrations/phase3_indexes_and_hardening.sql`
3. Apply migrations in order during a maintenance window.
4. Confirm `assertRequiredSchema()` passes on boot and `GET /api/health` returns `200 { status: "ok", db: "ok" }`.

## 4. Release Checklist (Pre-Live-Money Gate)
- [ ] Hosting decision (Option A or B) signed off
- [ ] All CI checks passing (`lint`, `test`, `build`)
- [ ] Sandbox end-to-end payment + webhook replay tested for Paynow and Stripe
- [ ] Mukando invite/accept flow tested between two real accounts before enabling real contributions
- [ ] Transitive package advisories from `bun audit` upgraded one at a time and retested (standardize on `bun.lock` OR `package-lock.json` — avoid mixing `npm --legacy-peer-deps` with `bun.lock`)
- [ ] Android **release** APK/AAB built with production signing keystore (do not ship debug APK)
- [ ] `REQUIRE_VERIFIED_EMAIL=true` enabled after email delivery verification
- [ ] Live backup & restore drill verified and logged
