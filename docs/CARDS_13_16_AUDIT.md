# Cards 13–17 Audit & Verification Report

Date: 2026-12-23
Scope: Cards 13 (Video Uploads & Course Management), 14 (Jobs Board), 15 (Vusani Academy), 16 (Market Hub), and re-check of 17 (Business Management — previously verified in `docs/CARDS_17_21_AUDIT.md`).

## Summary of Fixes

### Card 13 — Video Uploads, Course Management, Access Permissions & Progress
- **Video chunked upload session hijack & bounds**: Bound each chunked upload session (`init`, `chunk`, `complete`) to the uploader via a `.owner` file inside the session directory so other users cannot hijack, overwrite, or finalize someone else's upload (`403`). Capped `chunkIndex` and `totalChunks` at `150` (`400`) and enforced total assembled byte size `<= 500MB` (`413`).
- **Tutorial review status & moderation**: Added `status` column to `tutorials` (default `'published'` for existing seeded rows; new creator submissions are saved as `'review_pending'`). `GET /api/tutorials` now hides `review_pending`/`rejected` tutorials from non-owners/non-admins. Added `DELETE /api/tutorials/:id` (owner or admin) and `PATCH /api/admin/tutorials/:id` (`requireAuth`, `requireAdmin`, audit logged).
- **Tutorial requests privacy**: Added `requireAuth` to `GET /api/tutorials/requests` and `POST /api/tutorials/requests`, and stripped `userId` from non-admin responses.
- **Paynow tutorial amount verification**: Verified `fields.amount` matches `sale.amountUsd` (within `$0.01`) inside `POST /api/tutorials/paynow/poll` before settling.

### Card 14 — Jobs Board
- **Issue**: Previously 100% browser `localStorage` with simulated payments, self-granted `companyVerified` badges, no employer ownership checks, and applicants able to change their own application status to `Shortlisted`.
- **Fix**:
  - Added `jobs` and `job_applications` tables to Cloud SQL (with unique index on `(job_id, applicant_user_id)` preventing duplicate applications).
  - Created `/src/server/jobsRoutes.ts` mounted at `/api`: `GET /api/jobs`, `POST /api/jobs` (server-side anti-scam checks, `companyVerified` forced `false`), `PATCH /api/jobs/:id` (employer or admin only), `POST /api/jobs/:id/flag`, `POST /api/jobs/:id/apply` (blocks self-apply, closed jobs, and duplicates), `GET /api/jobs/applications/mine`, `GET /api/jobs/:id/applications` (employer or admin only), `PATCH /api/jobs/applications/:id/status` (employer or admin only, notifies applicant), and `PATCH /api/admin/jobs/:id/verify` (admin only, audit logged).
  - Connected `src/screens/Jobs.tsx`, `src/screens/PostJob.tsx`, and `src/screens/MyApplications.tsx` to the real `/api/jobs` endpoints, removed fake payment simulation from posting, and made applicant status read-only for applicants.

### Card 15 — Vusani Academy
- **Answer leak**: Stripped `correctIndex` from quiz questions returned by `GET /api/academy`.
- **Self-graded quizzes & fake lesson IDs**: Updated `POST /api/academy/progress` to validate `courseId` (`400`), verify `lessonId` belongs to `course.lessons` (`400`), ignore client-supplied `quizScore`, grade `quizAnswers` exclusively server-side, and award XP only for newly completed valid lessons or newly passed quizzes. Updated `src/components/tools/AcademyTool.tsx` to send `quizAnswers` for server grading (offline mode queues answers instead of self-certifying).
- **Certificate verification & course management**: Added `GET /api/academy/certificates/verify/:code`, `PATCH /api/admin/courses/:id`, and `DELETE /api/admin/courses/:id` (admin routes audit logged).

### Card 16 — Market Hub
- **Trading simulator integrity**: Updated `POST /api/market-hub/simulator/trade` and `POST /api/market-hub/simulator/close/:id` to validate symbol against `MARKET_UNIVERSE`, direction (`BUY`/`SELL`), finite unit bounds, and positive integer trade IDs, and fetch authoritative live market prices server-side via `getLiveMarketSnapshot` (ignoring client-supplied `entryPrice` and `exitPrice`).
- **Atomic trade closes**: Executed close + `virtualBalance` update inside a DB transaction guarded by `status = 'open'` (`409` on double close).
- **Fixed server-side lesson rewards**: Added unique index on `achievements (user_id, badge_key)` and updated `POST /api/market-hub/lessons/complete` to validate `lessonId` (`1–30`), ignore client-supplied `xpReward`/`virtualBonus`, apply fixed server rewards, and atomically return `alreadyCompleted: true, xpAwarded: 0, virtualBonusAdded: 0` on duplicates.

### Card 17 — Business Management
- Previously audited, fixed, verified live, and documented in `docs/CARDS_17_21_AUDIT.md` (ownership checks via `verifyOwnedBusinessId` and strict `400`/`404` validation on business records, invoices, transactions, and documents).

## Live Verification Results (2026-12-23)
- **Type Check, Build & Security Suite**: `tsc --noEmit` exit `0`, production build succeeded, `node --test tests/security.test.mjs` passed `8/8`.
- **Unauthenticated (`401`)**: `GET /api/jobs`, `POST /api/jobs`, `GET /api/academy`, `POST /api/market-hub/simulator/trade`, `GET /api/tutorials/requests`, `POST /api/tutorials/requests`.
- **Card 13**: Upload hijack init/chunk → `403`, out-of-bounds chunk `999` → `400`, creator tutorial saved as `review_pending` (hidden from other users, visible to owner), delete other → `403`, admin moderate non-admin → `403`, delete owner → `200`, `GET /api/tutorials/requests` strips `userId`.
- **Card 14**: Fee-scam job → `400`, spoofed `companyVerified: true` overridden to `false`, self-apply → `400`, valid apply → `201`, duplicate apply → `409`, applicant self-shortlist → `403`, non-owner view applicants → `403`, employer view applicants → `200`, employer shortlist → `200`, non-owner mark filled → `403`, employer mark filled → `200`, non-admin verify → `403`.
- **Card 15**: `GET /api/academy` omits `correctIndex`, invalid `lessonId` → `400`, spoofed `quizScore: 100` ignored (`null`), invalid cert format → `400`, missing cert → `404`, server-graded `quizAnswers` returned `quizScore: 50` and awarded `50 XP`.
- **Card 16**: Unsupported symbol → `400`, spoofed `entryPrice: 0.01` overridden with live BTC price (`$47,184.83`), spoofed `exitPrice: 99999999` overridden with live BTC price (`$47,184.83`), second close → `409`, invalid lesson ID → `400`, spoofed `xpReward: 9999` / `virtualBonus: 9999` overridden with fixed `25 XP` / `100`, duplicate lesson claim → `alreadyCompleted: true, xpAwarded: 0, virtualBonusAdded: 0`.
- **Bug Caught & Fixed During Live Testing**: Updated duplicate-key detection in both `src/server/jobsRoutes.ts` and `src/server/routes.ts` to inspect `err.cause.code` alongside `err.code` (since Drizzle wraps Postgres `23505` inside `cause`). Re-tested live and both passed (`409` duplicate job application and `alreadyCompleted: true, xpAwarded: 0, virtualBonusAdded: 0`).
- **Cleanup**: Disposable test users `106`/`107`, job `1`, application, notifications, trades, achievements, enrollments, upload chunk dir, and test tutorial request deleted.

## Remaining External Setup Required
1. **Live Payment Credentials**: Set `PAYNOW_INTEGRATION_ID`, `PAYNOW_INTEGRATION_KEY`, and `PAYNOW_RETURN_URL` for live paid tutorial checkout and optional paid job listings.
2. **External Market Data Providers**: Public Binance and Frankfurter endpoints are used with automatic fallback; add a dedicated licensed market data API key if you need guaranteed SLA feeds or ZSE/local equity pricing.
3. **Employer Verification Operations**: Grant verified badges via `PATCH /api/admin/jobs/:id/verify` after manual business/document review.
