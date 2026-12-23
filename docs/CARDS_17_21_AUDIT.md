# Cards 17–21 Audit & Verification Report

Date: 2026-12-23
Scope: Cards 17 (Business Management), 18 (Withdrawals), 19 (Notifications), 20 (Administration), and 21 (File Storage).

## Summary of Fixes

### Card 17 — Business Management
- **Issue**: Finance and document creation routes accepted `businessId` from the request body without verifying ownership, and several update/delete routes did not strictly validate numeric IDs or return `404` for missing records.
- **Fix**: Added `verifyOwnedBusinessId(userId, rawBusinessId)` and enforced it on `POST /api/finance/transactions`, `POST /api/finance/budgets`, `POST /api/finance/invoices`, and `POST /api/documents/generate` (spoofed or unowned `businessId` values are rejected/nulled). Added strict positive-integer ID validation (`400`) and missing-record handling (`404`) on `DELETE /api/finance/transactions/:id`, `PATCH /api/finance/invoices/:id/status`, and `PATCH /api/documents/:id`.

### Card 18 — Withdrawals
- **Issue**: Users could request withdrawals, but there were no user-scoped withdrawal history routes, no admin withdrawal review/settlement queue, no confirmation-reference check for marking withdrawals as sent, and no atomic refund on rejection.
- **Fix**: Added `GET /api/withdrawals` (user-scoped), `GET /api/admin/withdrawals` (`requireAuth`, `requireAdmin`), and `PATCH /api/admin/withdrawals/:id` (`requireAuth`, `requireAdmin`). Marking a withdrawal `sent` requires a provider payout confirmation `reference`. Marking a withdrawal `rejected` runs inside a database transaction guarded by `status = 'pending'`, preventing double refunds and atomically returning funds to `realBalanceUsd`. Withdrawal creation and decisions also emit in-app notifications and admin audit log entries.

### Card 19 — Notifications
- **Issue**: No persistent in-app notification table, delivery status tracking, or user notification endpoints existed.
- **Fix**: Added the `notifications` table to Cloud SQL (pushed via schema update and verified) with category, title, body, channel, delivery status, read flag, and metadata. Added `GET /api/notifications`, `PATCH /api/notifications/read-all`, and `PATCH /api/notifications/:id/read` with user scoping and strict ID validation (`400`/`404`).

### Card 20 — Administration
- **Issue**: No persistent admin audit log table existed, and listing moderation, report resolution, and settings update routes lacked strict allowlist/key validation and audit logging.
- **Fix**: Added the `admin_audit_logs` table to Cloud SQL (pushed and verified) and added read-only `GET /api/admin/audit-logs` (`requireAuth`, `requireAdmin`). Added `logAdminAudit` calls and strict validation on `PATCH /api/admin/users/:id` (plus suspension/restoration notifications), `PATCH /api/admin/listings/:id` (`pending|approved|rejected|flagged` allowlist + `404`), `PATCH /api/admin/reports/:id` (`open|reviewing|resolved|dismissed` allowlist + `404`), and `PUT /api/admin/settings/:key` (key format validation).

### Card 21 — File Storage
- **Issue**: Video deletion endpoint was missing, leaving uploaded media files with no owner/admin deletion flow and safe path enforcement.
- **Fix**: Added `DELETE /api/videos/:id` (`requireAuth`, owner or admin only) with strict ID validation (`400`/`404`). Unlinks the canonical `.mp4`, `-480.mp4`, and `-poster.jpg` files safely using `path.basename` and a `VIDEO_UPLOAD_DIR` prefix guard, and logs an admin audit entry when an admin deletes another user's video.

## Live Verification Results (2026-12-23)

- **Health & Regression Suite**: `GET /api/health` returned `200`; `node --test tests/security.test.mjs` passed `8/8`.
- **Type Check & Build**: Clean (`tsc --noEmit` exit `0`, production build succeeded).
- **Unauthenticated Access (`401 MISSING_TOKEN`)**:
  - `GET /api/withdrawals` → `401`
  - `GET /api/notifications` → `401`
  - `GET /api/admin/audit-logs` → `401`
  - `GET /api/admin/withdrawals` → `401`
  - `PATCH /api/admin/withdrawals/1` → `401`
  - `DELETE /api/videos/1` → `401`
- **Role Isolation (`403`)** (disposable buyer user `105`):
  - `GET /api/admin/audit-logs` → `403`
  - `GET /api/admin/withdrawals` → `403`
  - `PATCH /api/admin/withdrawals/1` → `403`
- **Input Validation (`400`) & Missing Records (`404`)**:
  - `DELETE /api/finance/transactions/abc` → `400`
  - `PATCH /api/finance/invoices/abc/status` → `400`
  - `PATCH /api/documents/abc` → `400`
  - `PATCH /api/notifications/abc/read` → `400`
  - `DELETE /api/videos/abc` → `400`
  - `DELETE /api/videos/999999` → `404`
  - `PATCH /api/notifications/999999/read` → `404`
- **Ownership Enforcement**:
  - `POST /api/finance/invoices` with spoofed `businessId: 999999` → created with `businessId: null`.
- **Admin Validation (`400`)** (disposable user temporarily promoted to `admin`):
  - `PATCH /api/admin/listings/999999` (`moderationStatus: "hacked"`) → `400`
  - `PATCH /api/admin/reports/999999` (`status: "hacked"`) → `400`
  - `PUT /api/admin/settings/bad!key` → `400`
  - `PATCH /api/admin/withdrawals/999999` (`status: "sent"`, missing `reference`) → `400`
  - `PATCH /api/admin/withdrawals/abc` → `400`
- **End-to-End Withdrawal, Refund, Notifications & Audit Log**:
  - `POST /api/withdrawals` (`$10.00`, `EcoCash`) → `201`, balance `$25.00` → `$15.00`, reference generated, notification logged.
  - `PATCH /api/admin/withdrawals/1` (`rejected`) → `200`, refund notification logged, balance restored to `$25.00`, `admin_reject_withdrawal` audit log recorded.
  - Second `PATCH /api/admin/withdrawals/1` (`rejected`) → `409 Withdrawal not found or already processed.` (double refund blocked).
  - `GET /api/notifications` → `200` (`unreadCount: 2`); `PATCH /api/notifications/:id/read` → `200`; `PATCH /api/notifications/read-all` → `200`.
  - `GET /api/admin/audit-logs` → `200` (`readOnly: true`, `count: 1`).
- **Cleanup**: Disposable user `105`, invoice, withdrawal, notifications, and audit log row deleted from Cloud SQL; temporary token file removed.

## Remaining External Setup Required
1. **Outbound Email / SMS Provider**: Connect an email/SMS provider (and/or Supabase Auth) to deliver outbound email notifications, email verification, and OTPs beyond in-app notifications.
2. **Live Payment & Payout Credentials**: Set `PAYNOW_INTEGRATION_ID`, `PAYNOW_INTEGRATION_KEY`, `PAYNOW_RETURN_URL`, `PAYOUT_API_URL`, and `PAYOUT_API_KEY` on the server to enable live EcoCash/Paynow collections and automated withdrawal payouts.
3. **Database Admin Hardening**: Install a one-time append-only trigger on `wallet_ledger` (and optionally `admin_audit_logs`) using a database admin role, since the runtime database role is least-privilege and cannot run DDL.
