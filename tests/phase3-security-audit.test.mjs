import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('F-01: Mukando payout dispatch validates public HTTPS endpoint, times out, and prevents blind retry', () => {
  const mk = read('src/server/mukandoMoneyRoutes.ts');
  assert.match(mk, /payoutEndpoint\.protocol !== 'https:' \|\| isPrivateHost/);
  assert.match(mk, /AbortSignal\.timeout\(20000\)/);
  assert.match(mk, /status:\s*'RECONCILIATION_REQUIRED'/);
  assert.match(mk, /status\(504\)/);
});

test('F-02: Session tokens stay out of localStorage and HTTPS cookies use Partitioned', () => {
  const api = read('src/lib/api.ts');
  assert.doesNotMatch(api, /localStorage\.setItem\(TOKEN_STORAGE_KEY/);
  assert.doesNotMatch(api, /localStorage\.getItem\(TOKEN_STORAGE_KEY/);
  assert.match(api, /localStorage\.removeItem\(TOKEN_STORAGE_KEY\)/);

  const auth = read('src/middleware/auth.ts');
  assert.match(auth, /partitioned:\s*isHttps/);
});

test('F-03: Stripe and Paynow webhooks enforce USD currency and strictly positive exact amounts', () => {
  const routes = read('src/server/routes.ts');
  assert.match(routes, /provider === 'stripe' && providerCurrency !== 'USD'/);
  assert.match(routes, /provider === 'paynow' && providerCurrency && providerCurrency !== 'USD'/);
  assert.match(routes, /verifyExactUsdAmount\(paidAmountUsd, existing\.amountUsd\)/);
  assert.match(routes, /callbackCurrency && callbackCurrency !== 'USD'/);
});

test('F-05 & F-16: Admin user management blocks self-lockout/last-admin removal and revokes sessions', () => {
  const routes = read('src/server/routes.ts');
  assert.match(routes, /Administrators cannot remove their own admin role\./);
  assert.match(routes, /Administrators cannot suspend their own account\./);
  assert.match(routes, /Cannot remove or suspend the last active administrator\./);
  assert.match(routes, /sessionVersion:\s*sql`\$\{users\.sessionVersion\} \+ 1`/);
});

test('F-06, F-10, F-12, F-13: AI prompt isolation, orphan-fund locking, prod CORS, and poster gating', () => {
  const routes = read('src/server/routes.ts');
  const chatStart = routes.indexOf("apiRouter.post('/chat'");
  const chatBlock = routes.slice(chatStart, chatStart + 1200);
  assert.doesNotMatch(chatBlock, /customSystemPrompt/);
  assert.match(routes, /orphan_fund_total_usd'\)[\s\S]{0,120}\.for\('update'\)/);
  assert.match(routes, /replace\(\/-poster\\\.jpg\$\/i,\s*'\.mp4'\)/);

  const security = read('src/server/security.ts');
  assert.match(security, /process\.env\.NODE_ENV !== 'production'/);
});

test('Phase 1 roadmap: explicit consent, per-email lockout, guest route alignment, change-password, and Supabase email verification', () => {
  const routes = read('src/server/routes.ts');
  assert.match(routes, /if \(acceptedTerms !== true\)/);
  assert.match(routes, /if \(ageConfirmed !== true\)/);
  assert.match(routes, /LOGIN_MAX_FAILURES = 5/);
  assert.match(routes, /ACCOUNT_LOCKED_TEMP/);
  assert.match(routes, /apiRouter\.post\('\/auth\/change-password',\s*requireAuth,/);
  assert.match(routes, /Current password is incorrect\./);

  const gate = read('src/server/apiGate.ts');
  assert.match(gate, /register\|login\|guest\|forgot-password/);

  const server = read('server.ts');
  assert.match(server, /app\.use\('\/api\/auth\/guest',\s*authLimiter\)/);
  assert.match(server, /app\.use\('\/api\/auth\/reset-password',\s*authLimiter\)/);

  const auth = read('src/middleware/auth.ts');
  assert.match(auth, /!supaResolved\.user\.emailVerified/);
});

