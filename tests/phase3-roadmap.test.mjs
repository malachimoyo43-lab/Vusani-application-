import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('AndroidManifest disables device auto-backup', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android:allowBackup="false"/);
  assert.doesNotMatch(manifest, /android:allowBackup="true"/);
});

test('marketplace delete and notify endpoints validate positive integer listing IDs', () => {
  const shop = read('src/server/shopRoutes.ts');
  const delStart = shop.indexOf("shopRouter.delete('/marketplace/listings/:id'");
  const delBlock = shop.slice(delStart, delStart + 400);
  assert.match(delBlock, /if \(!Number\.isInteger\(listingId\) \|\| listingId <= 0\)/);
  assert.match(delBlock, /status\(400\)/);

  const notifyStart = shop.indexOf("shopRouter.post('/marketplace/listings/:id/notify'");
  const notifyBlock = shop.slice(notifyStart, notifyStart + 400);
  assert.match(notifyBlock, /if \(!Number\.isInteger\(listingId\) \|\| listingId <= 0\)/);
  assert.match(notifyBlock, /status\(400\)/);
});

test('/api/health verifies database connectivity and fails closed with 503', () => {
  const routes = read('src/server/routes.ts');
  const start = routes.indexOf("apiRouter.get('/health'");
  const block = routes.slice(start, start + 650);
  assert.match(block, /SELECT 1/);
  assert.match(block, /db:\s*'ok'/);
  assert.match(block, /status\(503\)/);
  assert.match(block, /status:\s*'degraded'/);
});

test('AI chat, stream, and call-reply ignore client system prompts and hide raw upstream errors', () => {
  const routes = read('src/server/routes.ts');

  const chatStart = routes.indexOf("apiRouter.post('/ai/chat'");
  const chatEnd = routes.indexOf("apiRouter.post('/ai/chat/stream'");
  const chatBlock = routes.slice(chatStart, chatEnd);
  assert.doesNotMatch(chatBlock, /customSystemPrompt/);
  assert.doesNotMatch(chatBlock, /error\.message/);
  assert.match(chatBlock, /AI Assistant is temporarily unavailable/);

  const streamStart = chatEnd;
  const streamEnd = routes.indexOf("apiRouter.post('/ai/call-reply'");
  const streamBlock = routes.slice(streamStart, streamEnd);
  assert.doesNotMatch(streamBlock, /customSystemPrompt/);
  assert.match(streamBlock, /Streaming failed\. Please try again\./);
  assert.match(streamBlock, /AI Assistant is temporarily unavailable/);

  const callStart = streamEnd;
  const callEnd = routes.indexOf('// ================= BUSINESS PLAN GENERATOR =================');
  const callBlock = routes.slice(callStart, callEnd);
  assert.doesNotMatch(callBlock, /req\.body[\s\S]{0,120}customSystemPrompt/);
  assert.doesNotMatch(callBlock, /error\?\.message/);
  assert.match(callBlock, /Voice AI is temporarily unavailable/);
});

test('chunked video upload enforces MIME allowlist, session cap, stale cleanup, and atomic finalize lock', () => {
  const routes = read('src/server/routes.ts');
  assert.match(routes, /ALLOWED_VIDEO_UPLOAD_MIMES/);
  assert.match(routes, /MAX_ACTIVE_CHUNK_SESSIONS_PER_USER\s*=\s*3/);
  assert.match(routes, /function cleanupStaleVideoChunks\(\)/);
  assert.match(routes, /setInterval\(cleanupStaleVideoChunks,\s*60 \* 60 \* 1000\)\.unref\(\)/);

  const initStart = routes.indexOf("apiRouter.post('/videos/upload/init'");
  const initEnd = routes.indexOf("apiRouter.put(\n  '/videos/upload/chunk/:uploadId/:chunkIndex'", initStart);
  const initBlock = routes.slice(initStart, initEnd > initStart ? initEnd : initStart + 4000);
  assert.match(initBlock, /INVALID_MIME/);
  assert.match(initBlock, /UPLOAD_LIMIT/);
  assert.match(initBlock, /countUserActiveChunkSessions/);

  const completeStart = routes.indexOf("apiRouter.post('/videos/upload/complete/:uploadId'");
  const completeEnd = routes.indexOf('// Legacy single-shot endpoint', completeStart);
  const completeBlock = routes.slice(completeStart, completeEnd > completeStart ? completeEnd : completeStart + 6500);
  assert.match(completeBlock, /\.finalizing/);
  assert.match(completeBlock, /fs\.openSync\(lockPath,\s*'wx'\)/);
  assert.match(completeBlock, /ALREADY_FINALIZING/);
  assert.match(completeBlock, /finally\s*\{/);
});

test('GET /api/admin/security-summary requires admin role and exposes only safe aggregate counts', () => {
  const routes = read('src/server/routes.ts');
  const start = routes.indexOf("'/admin/security-summary'");
  assert.ok(start > 0, 'security-summary route must exist');
  const block = routes.slice(start, start + 3800);
  assert.match(block, /requireAuth/);
  assert.match(block, /requireAdmin/);
  assert.match(block, /activeLockedAccounts/);
  assert.match(block, /unverifiedUsers/);
  assert.match(block, /activeAdmins/);
  assert.match(block, /pendingWithdrawals/);
  assert.match(block, /mukandoReconciliationRequired/);
  assert.match(block, /staleChunkSessions/);
  assert.doesNotMatch(block, /pollUrl|passwordHash|SESSION_SECRET/);
});

test('phase3 index migration SQL is non-destructive and covers core hot tables', () => {
  const sql = read('migrations/phase3_indexes_and_hardening.sql');
  assert.doesNotMatch(sql, /\b(DROP|TRUNCATE|DELETE|ALTER\s+TABLE\s+.*DROP)\b/i);
  for (const table of [
    'users',
    'video_sales',
    'tutorial_sales',
    'withdrawals',
    'notifications',
    'connect_messages',
    'marketplace_orders',
    'mukando_contributions',
    'mukando_payouts',
  ]) {
    assert.match(sql, new RegExp(`CREATE INDEX IF NOT EXISTS [a-z0-9_]+\\s+ON ${table}\\b`, 'i'));
  }
});
