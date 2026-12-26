import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isTransientDbConnectionError } from '../src/db/index.ts';
import { resolveServerPaymentPrice, resolveCanonicalServiceKey } from '../src/server/pricingCatalog.ts';
import { isAllowedCorsOrigin } from '../src/server/security.ts';

test('Problem 1: package.json runs tests through tsx loader and includes typecheck script', () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.equal(pkg.scripts.test, 'node --import tsx --test tests/*.test.mjs');
  assert.equal(pkg.scripts.typecheck, 'tsc --noEmit');
});

test('SQL pool idle disconnect hardening handles transient server-side closures gracefully', () => {
  const dbSrc = fs.readFileSync('src/db/index.ts', 'utf8');
  assert.match(dbSrc, /57P01/);
  assert.match(dbSrc, /08006/);
  assert.match(dbSrc, /08003/);
  assert.match(dbSrc, /keepAliveInitialDelayMillis:\s*10000/);
  assert.match(dbSrc, /idleTimeoutMillis:\s*15000/);
  assert.match(dbSrc, /if \(isTransientDbConnectionError\(err\)\)[\s\S]*console\.warn/);

  assert.equal(isTransientDbConnectionError(new Error('Connection terminated unexpectedly')), true);
  assert.equal(isTransientDbConnectionError({ code: '57P01', message: 'terminating connection' }), true);
  assert.equal(isTransientDbConnectionError({ code: '08006', message: 'connection failure' }), true);
  assert.equal(isTransientDbConnectionError({ code: '42P01', message: 'relation does not exist' }), false);
});

test('Problem 6: pricingCatalog enforces USD, rejects unknown services, and ignores client price for fixed/plan items', () => {
  assert.equal(resolveCanonicalServiceKey('professional'), 'subscription_professional');
  assert.equal(resolveCanonicalServiceKey('unknown_item'), null);

  const pro = resolveServerPaymentPrice({
    serviceType: 'subscription_professional',
    currency: 'USD',
    clientAmountUsd: 0.01,
    subscriptionSettings: { professional: { priceUsd: 7 } },
  });
  assert.equal(pro.ok, true);
  if (pro.ok) {
    assert.equal(pro.amountUsd, 7);
    assert.equal(pro.currency, 'USD');
  }

  const boost = resolveServerPaymentPrice({
    serviceType: 'video_boost',
    currency: 'USD',
    clientAmountUsd: 0.01,
  });
  assert.equal(boost.ok, true);
  if (boost.ok) {
    assert.equal(boost.amountUsd, 5);
  }

  const badCurrency = resolveServerPaymentPrice({
    serviceType: 'video_boost',
    currency: 'ZWL',
    clientAmountUsd: 5,
  });
  assert.equal(badCurrency.ok, false);

  const badService = resolveServerPaymentPrice({
    serviceType: 'free_money',
    currency: 'USD',
    clientAmountUsd: 1,
  });
  assert.equal(badService.ok, false);

  const badRange = resolveServerPaymentPrice({
    serviceType: 'mukando_topup',
    currency: 'USD',
    clientAmountUsd: 0.1,
  });
  assert.equal(badRange.ok, false);
});

test('Problem 7: server.ts removes open https: wildcard from script-src and sets frame-ancestors + form-action', () => {
  const src = fs.readFileSync('server.ts', 'utf8');
  assert.doesNotMatch(src, /script-src 'self' 'unsafe-inline' https:/);
  assert.match(src, /approvedScriptOrigins/);
  assert.match(src, /frame-ancestors/);
  assert.match(src, /form-action 'self' https:\/\/www\.paynow\.co\.zw https:\/\/checkout\.stripe\.com/);
  assert.doesNotMatch(src, /res\.setHeader\(['"]X-Frame-Options['"]/);
});

test('Problem 8: CORS allows explicit native origins and rejects arbitrary capacitor/ionic hosts', () => {
  assert.equal(isAllowedCorsOrigin('capacitor://localhost'), true);
  assert.equal(isAllowedCorsOrigin('ionic://localhost'), true);
  assert.equal(isAllowedCorsOrigin('https://localhost'), true);

  assert.equal(isAllowedCorsOrigin('capacitor://evil.example'), false);
  assert.equal(isAllowedCorsOrigin('ionic://attacker.test'), false);
  assert.equal(isAllowedCorsOrigin('capacitor://localhost.evil.test'), false);
  assert.equal(isAllowedCorsOrigin('https://evil.example'), false);
  assert.equal(isAllowedCorsOrigin('null'), false);
});

test('Problem 10: rateLimitStore uses bounded emergency in-process throttle instead of failing open', () => {
  const src = fs.readFileSync('src/server/rateLimitStore.ts', 'utf8');
  assert.match(src, /const emergencyFallback = new Map/);
  assert.match(src, /EMERGENCY_MAX_KEYS/);
  assert.match(src, /checkEmergencyLock/);
  assert.match(src, /recordEmergencyFailure/);
  assert.doesNotMatch(src, /catch\s*\{[\s\S]*?return\s*\{\s*locked:\s*false/);
});

test('Problems 3 & 6: routes.ts wires server pricing catalog in /payments/initiate and double-entry ledger entry in /payments/webhook', () => {
  const src = fs.readFileSync('src/server/routes.ts', 'utf8');
  assert.match(src, /resolveServerPaymentPrice\(/);
  assert.match(src, /creditEntryType:\s*'payment_order_verified'/);
  assert.match(src, /recordDoubleEntry\(tx,/);
});

test('Problem 2: CI workflow validates lockfile, typecheck, tests, build, and backend bundle', () => {
  const ci = fs.readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.match(ci, /typecheck/);
  assert.match(ci, /esbuild server\.ts --bundle/);
  assert.match(ci, /build/);
  assert.match(ci, /test/);
});
