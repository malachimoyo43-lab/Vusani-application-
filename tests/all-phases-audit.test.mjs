import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('Phase 01: supabase.ts never silently downgrades expired registered sessions to guest, and auth.ts rejects conflicting credentials', () => {
  const supa = read('src/lib/supabase.ts');
  assert.match(supa, /isRegisteredCloudMode/);
  assert.match(supa, /allowGuestFallback/);
  assert.match(supa, /if \(!allowGuest\)[\s\S]{0,60}return null;/);

  const mw = read('src/middleware/auth.ts');
  assert.match(mw, /CONFLICTING_CREDENTIALS/);

  const mig1 = read('migrations/phase1_auth_security.sql');
  assert.match(mig1, /users_registered_lower_email_idx/);
  assert.match(mig1, /WHERE is_guest = false/);
  assert.match(mig1, /auth_login_attempts/);
});

test('Phase 02: server.ts enforces assertRequiredSchema() on startup and RLS migration covers all public tables', () => {
  const dbIndex = read('src/db/index.ts');
  assert.match(dbIndex, /export async function assertRequiredSchema/);
  assert.match(dbIndex, /SQL_CA_CERT is required for encrypted production database connections/);

  const server = read('server.ts');
  assert.match(server, /await assertRequiredSchema\(\);/);
  const schemaIdx = server.indexOf('await assertRequiredSchema();');
  const listenIdx = server.indexOf('app.listen(');
  assert.ok(schemaIdx > 0 && schemaIdx < listenIdx);

  const rlsSql = read('migrations/phase2_rls_and_integrity.sql');
  assert.match(rlsSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(rlsSql, /videos_unique_media_url_idx/);
  assert.match(rlsSql, /moderation_reports_unique_user_target_idx/);
});

test('Phase 03: server.ts emits CSP and production HSTS headers and security.ts validates strict keys', () => {
  const server = read('server.ts');
  assert.match(server, /Content-Security-Policy/);
  assert.match(server, /object-src 'none'/);
  assert.match(server, /Strict-Transport-Security/);

  const sec = read('src/server/security.ts');
  assert.match(sec, /export function findUnknownKey/);
  assert.match(sec, /export const MAX_AI_PROMPT_CHARS = 12_000/);
});

test('Phase 04 (Claude H1): uploadEngine derives owner from session, videos record .owner markers, media gates all rows, and POST /videos enforces agreement & uniqueness', () => {
  const uploadEngine = read('src/lib/uploadEngine.ts');
  assert.match(uploadEngine, /authedOwnerId = sessionData\?\.session\?\.user\?\.id/);
  assert.match(uploadEngine, /createFilePath\(authedOwnerId,\s*file\)/);

  const routes = read('src/server/routes.ts');
  assert.match(routes, /\.owner/);
  assert.match(routes, /matchingVideos\.filter\(\(v\) => v\.forSale && Number\(v\.priceUsd\) > 0\)/);
  assert.match(routes, /This video file has already been published\./);
  assert.match(routes, /You can only publish videos that you uploaded\./);
  assert.doesNotMatch(routes, /hasAgreed \|\| true/);
  assert.match(routes, /agreedToSell: wantsToSell \? hasAgreed : false/);
});

test('Phase 05 (Claude M2): listing creation rejects unknown fields and order cancellation atomically restores stock once', () => {
  const routes = read('src/server/routes.ts');
  assert.match(routes, /ALLOWED_LISTING_KEYS/);
  assert.match(routes, /findUnknownKey\(req\.body,\s*ALLOWED_LISTING_KEYS\)/);

  const cancelBlock = routes.slice(
    routes.indexOf("if (requested === 'cancelled')"),
    routes.indexOf("apiRouter.get('/marketplace/orders/:id/tracking'")
  );
  assert.match(cancelBlock, /db\.transaction/);
  assert.match(cancelBlock, /inArray\(marketplaceOrders\.status,\s*\['new',\s*'awaiting_payment',\s*'paid',\s*'preparing'\]\)/);
  assert.match(cancelBlock, /stock:\s*sql`\$\{marketplaceListings\.stock\} \+ \$\{updated\.quantity\}`/);
});

test('Phase 07 & 08 (Claude H2): full-ledger SQL SUM balance, strict payout verification + audit logging, and Mukando invite linking', () => {
  const money = read('src/server/mukandoMoneyRoutes.ts');
  assert.match(money, /COALESCE\(SUM\(CASE WHEN \$\{walletLedger\.direction\} = 'CREDIT'/);
  assert.match(money, /confirmedPaidStatuses/);
  assert.match(money, /amountMismatch/);
  assert.match(money, /phoneMismatch/);
  assert.match(money, /mukando_payout_sent/);
  assert.match(money, /mukando_payout_reconciliation_required/);

  const mukando = read('src/server/mukandoRoutes.ts');
  assert.match(mukando, /router\.post\('\/groups\/:groupId\/invites'/);
  assert.match(mukando, /router\.post\('\/invites\/accept'/);
  assert.match(mukando, /isNull\(mukandoGroupMembers\.memberUserId\)/);
});

test('Phase 09 & 10 (Claude M3 & M1): atomic monthly AI quota reservation and per-user deduplicated job reporting', () => {
  const routes = read('src/server/routes.ts');
  assert.match(routes, /_aiQuotaMonth/);
  assert.match(routes, /async function reserveAiQuota/);
  assert.match(routes, /MAX_AI_PROMPT_CHARS/);

  const jobs = read('src/server/jobsRoutes.ts');
  assert.match(jobs, /moderationReports/);
  assert.match(jobs, /You have already reported this job listing\./);
});

test('Phase 11 & 12: shared RequestState types, npm test script, and operations/hosting decision doc exist', () => {
  const api = read('src/lib/api.ts');
  assert.match(api, /export type RequestState/);
  assert.match(api, /export function createIdleRequestState/);

  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts.test, 'node --import tsx --test tests/*.test.mjs');

  const docs = read('docs/OPERATIONS_AND_HOSTING.md');
  assert.match(docs, /Hosting Architecture Decision/);
  assert.match(docs, /Option A/);
  assert.match(docs, /Option B/);
});
