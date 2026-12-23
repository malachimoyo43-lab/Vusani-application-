# Cards 01–06 & 22–26 Audit and Fix Record

**Date**: 2026-12-23  
**Verification**: `compile_applet`, `lint_applet` (`tsc --noEmit`), `node --test tests/security.test.mjs` (8/8), live HTTP tests against `http://127.0.0.1:3000`, Cloud SQL verification (44 tables present; disposable test rows cleaned up).

| Card | Status | What Was Verified / Fixed | External Setup Needed |
|---|---|---|---|
| **01 Core Authentication** | Verified (partial external) | Registration, login, guest upgrade, logout cookie clear, and non-enumerating password reset work cleanly with Supabase bearer + Vusani cookie sessions and `requireVerifiedAccount`. | Configure Supabase Auth or an email/SMS provider for real email verification & OTP delivery. |
| **02 User Permissions** | Fixed & Verified | Added explicit `requireAdmin` middleware directly on `POST /api/admin/orders/:id/tracking` and `GET /api/admin/upload-logs`. Verified non-admins get `403`. | None. |
| **03 AI Assistant** | Fixed & Verified | Added `checkAiQuota` enforcement (`429`) and `aiQueriesUsed` increments on `POST /api/chat`, `POST /api/ai/tts`, and `POST /api/ai/call-reply`. Verified unauthenticated calls return `401`. | Gemini is active (`aiProvider: "gemini"`); optional open-source LLM/TTS vars remain unset. |
| **04 AI Business Plan Generator** | Fixed & Verified | Authenticated, quota-checked, ownership-scoped; added integer ID validation on `PATCH /api/business-plans/:id` (`400` on malformed ID). | None. |
| **05 AI Idea Lab** | Fixed & Verified | Authenticated, quota-checked, ownership-scoped; added integer ID validation (`400`) and `404` response on `DELETE /api/ideas/:id`. | None. |
| **06 AI Design Studio** | Fixed & Verified | Hardened SVG sanitization in `POST /api/creative/generate` (strips `<script>`, `<foreignObject>`, `<iframe>`, `<object>`, `<embed>`, `<link>`, inline handlers, `javascript:` / `data:text/html` URIs) and verified `businessId` ownership before saving. | None. |
| **22 Network Connectivity** | Verified | `GET /api/health` returns `200 { status: "ok", aiProvider: "gemini" }`; `src/lib/api.ts` tracks browser `online`/`offline` events and surfaces structured `status`/`code` errors. | None. |
| **23 Database Security** | Verified | All 44 tables verified in Cloud SQL `public` schema, including Mukando and `wallet_ledger` tables; runtime DB role is least-privilege. | Install `trg_wallet_ledger_no_update_delete` trigger once as DB admin role for DB-level ledger immutability. |
| **24 Android and PWA** | Fixed & Verified | Added `<link rel="manifest" href="/manifest.json" />` to `index.html`, created `/public/sw.js` (caches static app shell only, never `/api/*`), and registered it in production inside `src/main.tsx`. Both files serve `200`. | None. |
| **25 Subscriptions** | Fixed & Verified | `POST /api/payments/initiate` now enforces server-derived plan prices from `platform_settings` (`$3` Pro, `$15` Business — verified `$0.01` spoof overridden to `$15`). `POST /api/payments/webhook` is now idempotent, validates exact amount in cents, and upgrades `users.subscriptionTier` atomically only after verified webhook confirmation. | Set Paynow / Stripe keys for live charges. |
| **26 Final Integration** | Verified | Build, TypeScript lint, 8/8 security tests, and live cross-feature checks all passed with zero regressions. | Complete the external credentials above before taking live money. |
