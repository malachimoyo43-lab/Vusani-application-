import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Card 1: routes.ts does not assign admin by email during signup or guest upgrade', () => {
  const routes = read('src/server/routes.ts');
  assert.doesNotMatch(routes, /INITIAL_ADMIN_EMAIL/);
  assert.doesNotMatch(routes, /\?\s*'admin'\s*:\s*requestedRole/);
  assert.match(routes, /const assignedRole = requestedRole;/);
});

test('Card 2: shopRoutes.ts removes /credits/earn credit minting endpoint', () => {
  const shop = read('src/server/shopRoutes.ts');
  assert.doesNotMatch(shop, /shopRouter\.post\(\s*['"]\/credits\/earn['"]/);
});

test('Card 3: shopRoutes.ts restricts /mukando/payouts to requireAuth + requireAdmin', () => {
  const shop = read('src/server/shopRoutes.ts');
  assert.match(shop, /import\s*\{[^}]*requireAdmin[^}]*\}\s*from\s*['"]\.\.\/middleware\/auth\.ts['"]/);
  assert.match(shop, /shopRouter\.post\(\s*['"]\/mukando\/payouts['"]\s*,\s*requireAuth\s*,\s*requireAdmin\b/);
});

test('Card 4: AI routes require authentication directly', () => {
  const routes = read('src/server/routes.ts');
  assert.match(routes, /apiRouter\.post\(\s*['"]\/chat['"]\s*,\s*requireAuth\b/);
  assert.match(routes, /apiRouter\.post\(\s*['"]\/ai\/tts['"]\s*,\s*requireAuth\b/);
  assert.match(routes, /apiRouter\.post\(\s*['"]\/ai\/call-reply['"]\s*,\s*requireAuth\b/);
});

test('Card 5: security.ts does not blanket-allow all *.run.app CORS origins', () => {
  const security = read('src/server/security.ts');
  assert.doesNotMatch(security, /host\.endsWith\(\s*['"]\.run\.app['"]\s*\)/);
});

test('Card 6: shopRoutes.ts scopes idempotency receipt reads in 23505 branch to user_id', () => {
  const shop = read('src/server/shopRoutes.ts');
  const matches = shop.match(/SELECT response_json FROM idempotency_keys WHERE key = \$\{idempotencyKey\} AND user_id = \$\{userId\} LIMIT 1/g) || [];
  assert.ok(matches.length >= 2, `Expected at least 2 user-scoped idempotency_keys queries, found ${matches.length}`);
  assert.doesNotMatch(shop, /WHERE key = \$\{idempotencyKey\}\s+LIMIT 1/);
});

test('Card 7: routes.ts gates -480.mp4 and -poster.jpg variants against the canonical .mp4 record', () => {
  const routes = read('src/server/routes.ts');
  assert.match(routes, /safeName\s*\.replace\(\/-480\\\.mp4\$\/i,\s*'\.mp4'\)/);
  assert.match(routes, /\.replace\(\/-poster\\\.jpg\$\/i,\s*'\.mp4'\)/);
});

test('Card 8: ReelFactoryTool AI generation UI is removed in v0.1', () => {
  assert.equal(fs.existsSync(path.join(root, 'src/components/tools/ReelFactoryTool.tsx')), false);
  const tools = read('src/components/BusinessToolsView.tsx');
  assert.doesNotMatch(tools, /ReelFactoryTool/);
});
