# Cards 07–12 Audit & Verification Report

Date: 2026-12-24
Scope: Cards 07 (Wallet), 08 (Payments), 09 (Mukando — previously verified in `docs/MUKANDO_AUDIT.md`), 10 (Marketplace), 11 (Vusani Connect), and 12 (Reels), plus Supabase key safety guards.

## Critical Key-Safety Notice
- Never put an `sb_secret_` key into `VITE_SUPABASE_ANON_KEY`, `SUPABASE_ANON_KEY`, or client code.
- Both `src/middleware/auth.ts` and `src/lib/supabase.ts` now refuse to initialize the anon/browser Supabase client if an `sb_secret_` key is mistakenly supplied.
- Any secret key previously pasted in chat must be rotated in the Supabase Dashboard (`Settings → API Keys`) and stored only as a server-side secret.

## Summary of Fixes

### Card 07 — Wallet
- Added read-only `GET /api/wallet/reconciliation` (`requireAuth`) computing expected balance (`paid video sales + paid tutorial sales − pending/sent withdrawals`), actual `realBalanceUsd`, `discrepancyUsd`, and recent `videoSales`, `tutorialSales`, `withdrawals`, and `creditEvents`.
- Scoped `event_key` conflicts in `POST /api/credits/spend` (`src/server/shopRoutes.ts`) to the owning `user_id`, returning `409` if another user attempts to reuse someone else's idempotency key.

### Card 08 — Payments
- Updated `POST /api/payments/:id/refund-request` to validate positive integer IDs (`400`), require `status = 'verified'`, transition to `'refund_requested'` (removing self-refunding to `'refunded'`), and notify the user.
- Added `PATCH /api/admin/payments/:id/refund` (`requireAuth`, `requireAdmin`, audit logged) to approve (`refunded`) or decline (`verified`) refund requests and notify the user.
- Updated `POST /api/payments/webhook` so `refund_requested`/`refunded` orders cannot be overwritten back to `'verified'`.
- Added amount verification (`±$0.01`) in `POST /api/paynow/poll` and `POST /api/paynow/result` for both `VUSVID-` and `VUSTUT-` transactions before settling.

### Card 09 — Mukando
- Previously audited, fixed, and verified live in `docs/MUKANDO_AUDIT.md` (10x parallel replay test, amount mismatch check, non-member isolation, verified-account gate, incomplete-round payout guard).

### Card 10 — Marketplace
- Wrapped stock decrement, order insert, and initial delivery-tracking seed in `POST /api/marketplace/orders` inside a single database transaction so failed inserts never lose stock; added self-purchase block (`400`).
- Added positive integer ID validation (`400`) on `POST /api/marketplace/listings/:id/boost`, `PATCH /api/marketplace/orders/:id/status`, `GET /api/marketplace/orders/:id/tracking`, `POST /api/admin/orders/:id/tracking`, and `POST /api/marketplace/reviews`.
- Restricted seller order transitions (`preparing`, `ready_for_pickup`) to orders in `paid` or `preparing` status (preventing fulfilling unpaid or cancelled orders).
- Hardened `POST /api/marketplace/reviews` to verify listing existence (`404`), block reviewing own listings (`403`), clamp rating to integer `1–5`, and cap comment length (`800`).
- Updated duplicate-key detection in `POST /api/marketplace/orders/atomic` (`src/server/shopRoutes.ts`) to also check `err.cause.code === '23505'`.

### Card 11 — Vusani Connect
- Updated `GET /api/connect` to filter out posts from users blocked by the requester via `blocked_users.blocker_user_id`.
- Added length/format trimming on `POST /api/connect/posts` and added `DELETE /api/connect/posts/:id` (post owner or admin only; audit logged when admin removes another user's post).
- Hardened `POST /api/connect/messages` to validate `voiceDataUrl` matches `data:audio/*;base64,` when present (`400`) and cap field lengths.
- Hardened `POST /api/moderation/reports` with an allowlisted `targetType`, positive integer `targetId` (`400`), and reason length validation (`3–500` chars).

### Card 12 — Reels
- Updated `POST /api/videos/:id/comments` to block commenting on `hidden`, `review_pending`, or `processing` videos unless the user is the owner or an admin (`403`).

## Live Verification Results (2026-12-24)
- **Type Check, Build & Security Suite**: `tsc --noEmit` exit `0`, production build succeeded, `node --test tests/security.test.mjs` passed `8/8`.
- **Unauthenticated (`401`)**: `GET /api/wallet/reconciliation`, `POST /api/payments/1/refund-request`, `PATCH /api/admin/payments/1/refund`, `DELETE /api/connect/posts/1`, `POST /api/moderation/reports`.
- **Card 07**: `GET /api/wallet/reconciliation` → `200` (`discrepancy: 0`, totals present); cross-user reused `eventKey` in `POST /api/credits/spend` → `409`.
- **Card 08**: Bad refund ID → `400`; non-admin refund approval → `403`.
- **Card 10**: Boost entitlement gate → `403`; invalid order status/tracking IDs → `400`; invalid review listing ID → `400`; missing review listing → `404`.
- **Card 11**: Create post → `201`; non-owner delete → `403`; blocked user post hidden from feed (`true`); owner delete → `200`; HTML data URL voice note → `400`; invalid report type/ID → `400`.
- **Card 12**: Pending-review paid video comment by other user → `403`; owner comment → `201`; owner delete → `200`.
- **Cleanup**: Disposable test users `108`/`109`, block entries, credit events, posts, comments, and video deleted from Cloud SQL.

## Remaining External Setup Required
1. **Rotate Exposed Supabase Secret Key**: Rotate the `sb_secret_` key in Supabase Dashboard immediately and configure only the **publishable/anon** key in `VITE_SUPABASE_ANON_KEY` and `SUPABASE_ANON_KEY` (along with `VITE_SUPABASE_URL` and `SUPABASE_URL`) in your hosting environment.
2. **Payment Gateway Credentials**: Add `PAYNOW_INTEGRATION_ID`, `PAYNOW_INTEGRATION_KEY`, `PAYNOW_RETURN_URL`, `STRIPE_SECRET_KEY`, and `STRIPE_WEBHOOK_SECRET` (plus `PAYOUT_API_URL` and `PAYOUT_API_KEY` for automated cashouts) on the server.
3. **Database Admin Hardening**: Install the one-time append-only trigger on `wallet_ledger` (and optionally `admin_audit_logs`) using a DB admin role.
