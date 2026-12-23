# Mukando & Real-Money Wallet Audit Record

**Date**: 2026-12-23  
**Scope**: Complete Mukando groups, Paynow EcoCash/OneMoney/card pay-in, immutable `wallet_ledger`, payout queue/dispatch state machine, and Wallet tab (`src/screens/Ecosystem.tsx`, `src/lib/ecosystem.ts`, `src/components/Withdraw.tsx`, `src/lib/api.ts`, `src/middleware/auth.ts`, `src/server/mukandoRoutes.ts`, `src/server/mukandoMoneyRoutes.ts`, `src/server/paynow.ts`, `src/server/shopRoutes.ts`, `src/server/apiGate.ts`, `src/db/schema.ts`, `src/db/ensureMarketplace.ts`).

---

## 1. Findings (Before Fixes)

| Component | Previous State | Issue Found |
|---|---|---|
| `src/screens/Ecosystem.tsx` (Mukando tab) | Simulated / Disconnected | Called client-side `localStorage` helpers instead of backend APIs; faked instant `PAID` contributions and fake auto-payouts. |
| `src/lib/ecosystem.ts` (`SEED_GROUPS`) | Simulated | Seeded a fake `"Mbare Market Sisters Mukando"` group with fake `$80` pool balance. |
| `src/lib/api.ts` (`apiFetch`) | Incomplete error shape | Threw `new Error(message)` without HTTP `status` or structured `code` (`ACCOUNT_NOT_VERIFIED`, `MISSING_TOKEN`). |
| `src/server/shopRoutes.ts` (`POST /mukando/contributions`) | Security gap | Lacked `requireVerifiedAccount`, group membership verification, and server-derived contribution amount. |
| `src/server/mukandoRoutes.ts` (`GET /groups`) | Incomplete | Returned group metadata only without live `wallet_ledger` pool total, member paid count, current round, or payout records. |
| Cloud SQL database | Missing schema | `mukando_groups`, `mukando_group_members`, and `wallet_ledger` tables (plus new columns on `mukando_contributions` and `mukando_payouts`) had not been pushed because the runtime DB role is least-privilege (no DDL rights). |
| External payment keys | Not configured | `PAYNOW_INTEGRATION_ID`, `PAYNOW_INTEGRATION_KEY`, `PAYOUT_API_URL`, and `PAYOUT_API_KEY` are unset in this environment. |

---

## 2. Fixes Applied

1. **Database schema pushed to Cloud SQL (`cloudsql.UpdateSchema`)**:
   - Created `mukando_groups`, `mukando_group_members`, and `wallet_ledger` tables.
   - Extended `mukando_contributions` (`reference`, `status`, `method`, `phone`, `poll_url`, `paid_at`) and `mukando_payouts` (`gross_amount_usd`, `fee_usd`, `reference`, `receiver_phone`, `provider_reference`, `attempts`, `last_error`, `updated_at`) with unique constraints.
   - Verified all 5 tables and column types in `information_schema.columns`.
2. **Backend security & completeness**:
   - Tightened legacy `POST /api/mukando/contributions` with `requireVerifiedAccount`, numeric `groupId` membership check, server-derived `contribution_usd`, and forced `PENDING` status.
   - Enriched `GET /api/mukando/groups` with live `wallet_ledger`-computed `poolHeldUsd`, `paidCount`, `expectedMembers`, `currentRound`, `myStatus`, `myReference`, and payout records.
   - Added `POST /api/contributions/poll` (SSRF-guarded `paynow.co.zw` check, member-scoped, idempotent settlement via `settleMukandoContribution`).
   - Kept `GET /api/wallet/ledger` strictly read-only (`POST`/`PUT`/`DELETE` return `404`).
   - Added `src/server/paynow.ts` constant-time SHA-512 signature verification and exact-host SSRF guard.
3. **Frontend real integration**:
   - Removed fake `SEED_GROUPS` (`$80`) from `src/lib/ecosystem.ts`.
   - Rewired `EcosystemScreen` Mukando tab to `GET/POST /api/mukando/groups`, `POST /api/contributions/pay`, and `POST /api/contributions/poll` with honest `PENDING` status, sign-in (`401`), verification (`403 ACCOUNT_NOT_VERIFIED`), and network Retry states.
   - Attached HTTP `status` and `code` to errors thrown by `apiFetch`.
   - Added read-only **Verified ledger (read-only)** display in `Withdraw.tsx` backed by `GET /api/wallet/ledger`.

---

## 3. Verification Results

All checks executed against the live server (`http://127.0.0.1:3000`) and Cloud SQL database (disposable test users/records deleted afterwards):

| Category | Check | Result |
|---|---|---|
| Build & Types | `compile_applet` + `lint_applet` (`tsc --noEmit`) | Passed |
| Static security suite | `node --test tests/security.test.mjs` | 8/8 passed |
| Crypto & SSRF | Valid Paynow hash / tampered amount / missing hash | `true` / `false` / `false` |
| Crypto & SSRF | `https://www.paynow.co.zw/...` / `evilpaynow.co.zw` / `http://...` | `true` / `false` / `false` |
| Health / CORS | `GET /api/health` + untrusted `https://evil.run.app` origin | `200`, no `Access-Control-Allow-Origin` header |
| Unauthorised | No auth / invalid bearer on groups, pay, poll, legacy contrib, payouts, ledger | `401 MISSING_TOKEN` / `401 INVALID_SESSION` |
| CSRF | `POST /api/mukando/groups` without `Origin` header | `403` |
| RBAC (Unverified) | `GET /api/mukando/groups`, `POST /api/contributions/pay` | `403 ACCOUNT_NOT_VERIFIED` |
| RBAC (Isolation) | Non-member sees owner's group / pay / pool | `false` / `403` / `403` |
| RBAC (Spoofing) | Spoofed `ownerUserId` on create & `amount: 0.01` on pay | Ignored (`isOwner: true`, `amount: 20`) |
| RBAC (Admin) | Non-admin `POST /api/mukando/payouts/queue` | `403` |
| Normal Flow | Verified create group (`201`), pay (`202 PENDING`, no fake paid tick), poll (`200 PENDING`) | Passed |
| Failure Handling | Invalid group create (`400`), webhook without keys (`400`), insufficient withdrawal (`400`) | Passed |
| Idempotency | Amount mismatch (`$1` vs `$20`) & 10 parallel settlement replays | `amount_mismatch`; 1 `paid`, 10 `duplicate`; pool `$20`, 1 ledger row |
| Payout Gate | Admin queue on incomplete round (`1/3 paid`) | `409` blocked |
| Immutability | `POST` / `DELETE /api/wallet/ledger` (even as admin) | `404` |

---

## 4. Remaining External / Operational Items (Explicitly Documented)

1. **Merchant / payout credentials**: Set `PAYNOW_INTEGRATION_ID`, `PAYNOW_INTEGRATION_KEY`, `PAYNOW_RETURN_URL`, `PAYOUT_API_URL`, and `PAYOUT_API_KEY` on the server before accepting real EcoCash/card payments or sending automated cashouts.
2. **Email/phone verification for built-in accounts**: Built-in `/auth/register` accounts default to `emailVerified = false`, so they see the honest verification prompt on Mukando until verified via Supabase email/phone confirmation or a future Vusani verification flow.
3. **Database-level append-only trigger**: `trg_wallet_ledger_no_update_delete` is not currently installed in Cloud SQL because the runtime DB role lacks DDL rights. API routes expose read-only `GET /api/wallet/ledger` only; run the trigger SQL once as the DB admin role during production hardening for defense-in-depth.
4. **Still local-only tools inside `EcosystemScreen`**: Emergency Savings (`emergency`), Price Checker (`prices`), Loan Helper (`loan`), and Mentors (`mentors`) remain client-side calculators/planners/directories (not real-money accounts).
