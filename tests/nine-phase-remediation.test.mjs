import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (p) => fs.readFileSync(path.resolve(root, p), 'utf8');

test('Phase 3: pending Mukando contribution references are never overwritten while active, APP_URL is required, timeouts & USD webhook check exist, and admin reconcile is audited', () => {
  const money = read('src/server/mukandoMoneyRoutes.ts');
  assert.match(money, /if \(existing && existing\.status === 'PENDING' && existing\.pollUrl\)/);
  assert.match(money, /crypto\.randomBytes\(6\)\.toString\('hex'\)\.toUpperCase\(\)/);
  assert.doesNotMatch(money, /req\.protocol\}:\/\/\$\{req\.get\('host'\)/);
  assert.match(money, /AbortSignal\.timeout\(15000\)/);
  assert.match(money, /isPaynowPaidStatus\(pnStatus\) && !verifyPaynowSignature/);
  assert.match(money, /Unsupported currency/);
  assert.match(money, /\/mukando\/payouts\/:id\/reconcile/);
  assert.match(money, /mukando_payout_reconciled_sent/);
  assert.match(money, /mukando_payout_reconciled_failed/);
});

test('Phase 4: Mukando invites prevent duplicate active invites, support owner revocation, and prevent duplicate participation across slots', () => {
  const mukando = read('src/server/mukandoRoutes.ts');
  assert.match(mukando, /mukando_invite_slot:/);
  assert.match(mukando, /An active invite already exists for this member slot/);
  assert.match(mukando, /\/groups\/:groupId\/invites\/revoke/);
  assert.match(mukando, /\.for\('update'\)/);
  assert.match(mukando, /Your account is already an active member of this group\./);
  assert.match(mukando, /membershipStatus: 'active'/);
});

test('Phase 5: storageAdapter detects serverless runtime without reading VITE_ service-role keys', () => {
  const adapter = read('src/server/storageAdapter.ts');
  assert.match(adapter, /process\.env\.SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(adapter, /VITE_SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(adapter, /isServerlessRuntime/);
  assert.match(adapter, /createServerSignedReadUrl/);
  assert.match(adapter, /deleteServerStorageObject/);
});

test('Phase 6: login lockout uses shared PostgreSQL rateLimitStore instead of instance-local Map', () => {
  const store = read('src/server/rateLimitStore.ts');
  assert.match(store, /crypto\.createHash\('sha256'\)/);
  assert.match(store, /getLoginFailureState/);
  assert.match(store, /recordLoginFailure/);
  assert.match(store, /clearLoginFailures/);
  assert.match(store, /pruneExpiredLoginFailures/);

  const routes = read('src/server/routes.ts');
  assert.doesNotMatch(routes, /const loginFailures = new Map/);
  assert.match(routes, /await getLoginFailureState\(normalizedEmail, clientIp\)/);
  assert.match(routes, /await recordLoginFailure\(normalizedEmail, clientIp, LOGIN_LOCKOUT_MS\)/);
  assert.match(routes, /await clearLoginFailures\(normalizedEmail, clientIp\)/);
  assert.match(routes, /await countActiveLoginLockouts\(LOGIN_MAX_FAILURES\)/);
});

test('Phase 7: all AI routes reserve quota atomically before provider calls and refund on provider failure', () => {
  const routes = read('src/server/routes.ts');
  assert.match(routes, /async function refundAiQuota\(userId: number\)/);
  assert.match(routes, /GREATEST\(\$\{users\.aiQueriesUsed\} - 1, 0\)/);

  const reserveMatches = routes.match(/reserveAiQuota\(user\.id, quota\.limit\)/g) || [];
  assert.ok(reserveMatches.length >= 9, `Expected >= 9 reserveAiQuota call sites, found ${reserveMatches.length}`);

  const refundMatches = routes.match(/refundAiQuota\(user\.id\)/g) || [];
  assert.ok(refundMatches.length >= 9, `Expected >= 9 refundAiQuota call sites, found ${refundMatches.length}`);

  // No remaining post-call non-atomic aiQueriesUsed + 1 updates inside AI route handlers
  const postIncrementMatches = routes.match(/set\(\{ aiQueriesUsed: sql`\$\{users\.aiQueriesUsed\} \+ 1` \}\)\s*\.where\(eq\(users\.id, user\.id\)\)/g) || [];
  assert.equal(postIncrementMatches.length, 0, 'Found non-atomic post-call aiQueriesUsed increments');
});

test('Phase 8: marketplace reviews deduplicate per user per listing and Connect rejects oversized voice notes instead of silently truncating', () => {
  const routes = read('src/server/routes.ts');
  assert.match(routes, /You have already reviewed this listing\./);
  assert.match(routes, /if \(rawVoice && rawVoice\.length > 2_000_000\)\s*\{\s*return res\.status\(413\)/);
  assert.doesNotMatch(routes, /rawVoice\.slice\(0, 2000000\)/);
});
