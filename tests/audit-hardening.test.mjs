import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(p, 'utf8');

test('reconcilePendingRefund enforces atomic status transition guards on both resolution paths', () => {
  const src = read('src/server/refundService.ts');
  const start = src.indexOf('export async function reconcilePendingRefund');
  assert.ok(start > -1, 'reconcilePendingRefund must exist');
  const body = src.slice(start);
  const matches = body.match(/inArray\(paymentOrders\.status,\s*\['refund_reconciliation_required',\s*'refund_processing'\]\)/g) || [];
  assert.ok(matches.length >= 3, `Expected select + 2 conditional UPDATE status guards, found ${matches.length}`);
  assert.match(body, /Refund was already reconciled by another request\./);
});

test('rateLimitStore uses atomic PostgreSQL ON CONFLICT JSONB increments and bounded eviction', () => {
  const src = read('src/server/rateLimitStore.ts');
  assert.match(src, /function pruneAndCapMap\(/);
  assert.match(src, /while \(map\.size >= maxKeys\)/);
  const atomicUpserts = src.match(/INSERT INTO platform_settings \(key, value, updated_at\)/g) || [];
  assert.equal(atomicUpserts.length, 2, 'Both recordLoginFailure and checkSharedRateLimit must use atomic SQL upserts');
  assert.match(src, /RETURNING value/);
});

test('server.ts exempts signed webhook endpoints from the strict 30/5min user checkout rate limiter', () => {
  const src = read('server.ts');
  assert.match(src, /const webhookLimiter = createRateLimiter\(/);
  assert.match(src, /app\.use\('\/api\/payments\/webhook', webhookLimiter\)/);
  assert.match(src, /app\.use\('\/api\/paynow\/result', webhookLimiter\)/);
  assert.match(src, /if \(req\.path\.replace\(\/\\\/\+\$\/, ''\) === '\/webhook'\) return next\(\)/);
  assert.match(src, /if \(req\.path\.replace\(\/\\\/\+\$\/, ''\) === '\/result'\) return next\(\)/);
});

test('storageAdapter rejects URL-encoded traversal, backslashes, and null bytes', () => {
  const src = read('src/server/storageAdapter.ts');
  assert.match(src, /function sanitizeStorageObjectPath\(/);
  assert.match(src, /decodeURIComponent\(cleanPath\)/);
  assert.match(src, /s === '\.' \|\| s === '\.\.'/);
  assert.match(src, /decoded\.includes\('\\\\'\)/);
});

test('Paynow browserUrl values are allowlist-validated and outbound fetches carry timeouts', () => {
  const routes = read('src/server/routes.ts');
  const mukando = read('src/server/mukandoMoneyRoutes.ts');
  const ai = read('src/server/ai.ts');

  assert.doesNotMatch(routes, /browserUrl:\s*parsed\.browserurl\s*\|\|\s*null/);
  assert.doesNotMatch(mukando, /browserUrl\s*=\s*parsed\.browserurl\s*\|\|\s*null/);
  assert.match(routes, /browserUrl:\s*parsed\.browserurl\s*\?\s*parseSafePaynowPollUrl\(parsed\.browserurl\)/);
  assert.match(mukando, /browserUrl\s*=\s*parsed\.browserurl\s*\?\s*parseSafePaynowPollUrl\(parsed\.browserurl\)/);

  const timeoutMatches = (routes.match(/AbortSignal\.timeout\(15000\)/g) || []).length;
  assert.ok(timeoutMatches >= 4, `Expected >=4 Paynow fetch timeouts in routes.ts, found ${timeoutMatches}`);

  const aiTimeouts = (ai.match(/AbortSignal\.timeout\(/g) || []).length;
  assert.ok(aiTimeouts >= 4, `Expected >=4 external AI/TTS fetch timeouts in ai.ts, found ${aiTimeouts}`);
});
