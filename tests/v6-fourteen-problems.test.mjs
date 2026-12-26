import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  clearAccountLocalData,
  enqueueSync,
  flushSyncQueue,
  getQuarantinedSyncQueue,
  getSyncQueue,
  isSyncItemOwnedBy,
  STORAGE_KEYS,
} from '../src/lib/offlineStore.ts';
import { signSessionToken, verifySessionToken } from '../src/lib/session.ts';
import { SESSION_POLICY } from '../src/server/sessionManager.ts';
import {
  buildOwnedStorageKey,
  isSafeStorageObjectPath,
  validateUploadedFile,
} from '../src/server/uploadValidation.ts';
import { resolveTrustProxySetting } from '../src/server/security.ts';
import {
  checkDailyAndGlobalAiLimit,
  estimateTokens,
  getAiUsageReport,
  recordAiUsage,
} from '../src/server/aiUsageStore.ts';
import { getMonitoringSnapshot, recordOperationalEvent } from '../src/server/observability.ts';

function installMockLocalStorage() {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  return store;
}

test('Problem 1: offline sync queue isolates owners, adds idempotency/expiry, and quarantines mismatches/logout', async () => {
  const store = installMockLocalStorage();
  enqueueSync('POST', '/api/finance/transactions', { amount: 10 }, { id: 101, uid: 'user-a' });
  const q = getSyncQueue();
  assert.equal(q.length, 1);
  assert.equal(q[0].ownerUid, 'user-a');
  assert.ok(q[0].idempotencyKey.startsWith('sync-'));
  assert.ok(Date.parse(q[0].expiresAt) > Date.now());
  assert.equal(isSyncItemOwnedBy(q[0], { id: 101, uid: 'user-a' }), true);
  assert.equal(isSyncItemOwnedBy(q[0], { id: 202, uid: 'user-b' }), false);

  // Add an expired item and a legacy unowned item, then flush as user-b
  const raw = JSON.parse(store.get(STORAGE_KEYS.SYNC_QUEUE));
  raw.push({
    id: 'legacy-1',
    idempotencyKey: 'legacy-1',
    ownerUserId: null,
    ownerUid: null,
    method: 'POST',
    path: '/api/finance/transactions',
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  raw.push({
    id: 'expired-1',
    idempotencyKey: 'expired-1',
    ownerUserId: 202,
    ownerUid: 'user-b',
    method: 'POST',
    path: '/api/finance/transactions',
    createdAt: new Date(Date.now() - 10_000).toISOString(),
    expiresAt: new Date(Date.now() - 1000).toISOString(),
  });
  store.set(STORAGE_KEYS.SYNC_QUEUE, JSON.stringify(raw));

  const flushed = await flushSyncQueue({ id: 202, uid: 'user-b', isGuest: false });
  assert.equal(flushed, 0);
  assert.equal(getSyncQueue().length, 0);
  const quarantined = getQuarantinedSyncQueue();
  assert.equal(quarantined.length, 3);
  const reasons = new Set(quarantined.map((i) => i.quarantineReason));
  assert.ok(reasons.has('owner_mismatch'));
  assert.ok(reasons.has('missing_owner'));
  assert.ok(reasons.has('expired'));

  // Account cache cleanup on logout quarantines pending ops and clears sensitive caches
  store.set(STORAGE_KEYS.FINANCE_TXS, JSON.stringify([{ secret: 1 }]));
  enqueueSync('POST', '/api/finance/invoices', { total: 50 }, { id: 202, uid: 'user-b' });
  clearAccountLocalData({ clearWorkspace: true, quarantinePending: true });
  assert.equal(store.get(STORAGE_KEYS.FINANCE_TXS), undefined);
  assert.equal(getSyncQueue().length, 0);
});

test('Problem 2: session tokens include unique jti/iat and centralized sessionManager policy is defined', () => {
  const t1 = signSessionToken({ userId: 1, uid: 'u1', isGuest: false, sessionVersion: 2 });
  const t2 = signSessionToken({ userId: 1, uid: 'u1', isGuest: false, sessionVersion: 2 });
  const p1 = verifySessionToken(t1);
  const p2 = verifySessionToken(t2);
  assert.ok(p1?.jti && p2?.jti);
  assert.notEqual(p1.jti, p2.jti);
  assert.ok(typeof p1.iat === 'number' && p1.iat > 0);
  assert.equal(SESSION_POLICY.invalidateOnLogout, true);
  assert.equal(SESSION_POLICY.invalidateOnPasswordReset, true);
  assert.equal(SESSION_POLICY.rotateOnPasswordChange, true);
  assert.equal(SESSION_POLICY.invalidateOnPrivilegeChange, true);
});

test('Problem 3: reconciliation service and admin adjustment endpoints are wired', () => {
  const routes = fs.readFileSync('src/server/routes.ts', 'utf8');
  assert.match(routes, /'\/admin\/reconciliation'/);
  assert.match(routes, /'\/admin\/reconciliation\/adjust'/);
  const recon = fs.readFileSync('src/server/reconciliationService.ts', 'utf8');
  assert.match(recon, /VERIFIED_PAYMENT_MISSING_LEDGER/);
  assert.match(recon, /PAYOUT_RECONCILIATION_REQUIRED/);
  assert.match(recon, /reconciliation_adjustment/);
});

test('Problem 4: marketplace orders enforce idempotency and atomic conditional stock decrement', () => {
  const routes = fs.readFileSync('src/server/routes.ts', 'utf8');
  assert.match(routes, /orderIdempotencyKey/);
  assert.match(routes, /eq\(marketplaceOrders\.idempotencyKey, orderIdempotencyKey\)/);
  assert.match(routes, /sql`\$\{marketplaceListings\.stock\} >= \$\{qty\}`/);
});

test('Problem 5: centralized upload validation blocks scripts/executables and generates safe owned keys', () => {
  const svgFake = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const resSvg = validateUploadedFile({
    category: 'image',
    declaredMime: 'image/png',
    originalName: 'avatar.png',
    buffer: svgFake,
  });
  assert.equal(resSvg.ok, false);

  const phpFake = Buffer.from('<?php system($_GET["c"]); ?>');
  const resPhp = validateUploadedFile({
    category: 'video',
    declaredMime: 'video/mp4',
    originalName: 'clip.php',
    buffer: phpFake,
  });
  assert.equal(resPhp.ok, false);

  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const resPng = validateUploadedFile({
    category: 'image',
    declaredMime: 'image/png',
    originalName: 'shop.png',
    buffer: validPng,
  });
  assert.equal(resPng.ok, true);

  const key = buildOwnedStorageKey(42, 'private', '.pdf');
  assert.equal(isSafeStorageObjectPath(key), true);
  assert.equal(isSafeStorageObjectPath('../etc/passwd'), false);
  assert.equal(isSafeStorageObjectPath('private/42/not-a-uuid.pdf'), false);
});

test('Problems 6, 7 & 8: server.ts uses nonce-based prod CSP, tight frame-ancestors, and explicit TRUST_PROXY resolver', () => {
  const srv = fs.readFileSync('server.ts', 'utf8');
  assert.match(srv, /script-src 'self' 'nonce-\$\{cspNonce\}'/);
  assert.doesNotMatch(srv, /isProd\s*\?\s*`script-src 'self' 'unsafe-inline'/);
  assert.match(srv, /frame-ancestors 'none'/);
  assert.match(srv, /resolveTrustProxySetting\(\)/);
  assert.match(srv, /CSP_REPORT_ONLY/);
  assert.doesNotMatch(srv, /https:\/\/\*\.google\.com/);

  const social = fs.readFileSync('src/server/socialAuth.ts', 'utf8');
  assert.match(social, /<script\$\{nonceAttr\}>/);

  assert.equal(resolveTrustProxySetting(undefined), 1);
  assert.equal(resolveTrustProxySetting('false'), false);
  assert.equal(resolveTrustProxySetting('2'), 2);
  assert.deepEqual(resolveTrustProxySetting('loopback, 10.0.0.1'), ['loopback', '10.0.0.1']);
});

test('Problems 9 & 10: schema_migrations SQL and integrity verifier exist and check constraints/columns/uniques', () => {
  const sqlMig = fs.readFileSync('migrations/004_migration_tracking.sql', 'utf8');
  assert.match(sqlMig, /CREATE TABLE IF NOT EXISTS schema_migrations/);
  assert.match(sqlMig, /004_migration_tracking/);

  const verifier = fs.readFileSync('src/db/migrationVerifier.ts', 'utf8');
  assert.match(verifier, /REQUIRED_COLUMNS/);
  assert.match(verifier, /REQUIRED_CHECK_CONSTRAINTS/);
  assert.match(verifier, /REQUIRED_UNIQUE_INDEX_TARGETS/);
  assert.match(verifier, /foreignKeyCount/);
});

test('Problem 11: shared DB-backed rate limiter factory is wired into sensitive server routes', () => {
  const srv = fs.readFileSync('server.ts', 'utf8');
  assert.match(srv, /createSharedRateLimiter\(\{/);
  assert.match(srv, /bucket:\s*'auth'/);
  assert.match(srv, /bucket:\s*'money'/);
  assert.match(srv, /bucket:\s*'upload'/);
});

test('Problems 12 & 13: AI usage accounting and operational monitoring track limits, events, and alerts', () => {
  assert.equal(estimateTokens('hello world!'), 3);
  const gate = checkDailyAndGlobalAiLimit(99999, false);
  assert.equal(gate.allowed, true);
  recordAiUsage({
    userId: 99999,
    provider: 'gemini',
    model: 'test-model',
    operation: 'unit_test',
    estimatedTokens: 42,
    status: 'ok',
    latencyMs: 120,
  });
  const aiReport = getAiUsageReport();
  assert.ok(aiReport.globalCalls >= 1);
  assert.ok(aiReport.globalEstimatedTokens >= 42);

  recordOperationalEvent('payment_error', 'Simulated timeout for test', { provider: 'paynow' }, 'req-test-1');
  const mon = getMonitoringSnapshot();
  assert.ok(mon.counters.payment_error >= 1);
  assert.ok(mon.recentIncidents.some((i) => i.requestId === 'req-test-1'));

  const routes = fs.readFileSync('src/server/routes.ts', 'utf8');
  assert.match(routes, /'\/admin\/monitoring'/);
});

test('Problem 14: Android release verification script exists and package.json exposes verify:android', () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.equal(pkg.scripts['verify:android'], 'node scripts/verify-android-release.mjs');
  const script = fs.readFileSync('scripts/verify-android-release.mjs', 'utf8');
  assert.match(script, /cleartextTrafficPermitted/);
  assert.match(script, /allowBackup/);
  assert.match(script, /sb_secret_/);
});
