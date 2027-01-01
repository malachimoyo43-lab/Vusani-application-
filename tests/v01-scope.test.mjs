import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REMOVED_IN_V01,
  FEATURE_FLAGS,
  isRemoved,
  ROOMS_V01,
  REMOVED_ROUTES,
  MERGED_INTO,
  visibleRooms,
  resolveRoom,
} from '../src/lib/v01-scope.ts';

test('v01-scope: all removed features are disabled in FEATURE_FLAGS and detected by isRemoved', () => {
  for (const feature of REMOVED_IN_V01) {
    assert.equal(FEATURE_FLAGS[feature], false);
    assert.equal(isRemoved(feature), true);
  }
  assert.equal(isRemoved('money'), false);
  assert.equal(isRemoved('reels'), false);
  assert.equal(isRemoved('unknownFeature'), false);
});

test('v01-scope: ROOMS_V01 exposes the 11 active rooms and visibleRooms excludes removed ones', () => {
  assert.equal(ROOMS_V01.length, 11);
  assert.deepEqual(
    visibleRooms().map((r) => r.id),
    ROOMS_V01.map((r) => r.id)
  );
  const growthRooms = ROOMS_V01.filter((r) => r.plan === 'growth').map((r) => r.id);
  assert.deepEqual(growthRooms, ['aiPartner', 'callVusani']);
});

test('v01-scope: resolveRoom returns matching active room or falls back safely to money', () => {
  assert.equal(resolveRoom('academy'), 'academy');
  assert.equal(resolveRoom('aiPartner'), 'aiPartner');
  assert.equal(resolveRoom('priceChecker'), 'money');
  assert.equal(resolveRoom('loanHelper'), 'money');
  assert.equal(resolveRoom('does-not-exist'), 'money');
});

test('v01-scope: removed route redirects and merged rooms map to valid ROOMS_V01 IDs', () => {
  const validIds = new Set(ROOMS_V01.map((r) => r.id));
  for (const [route, target] of Object.entries(REMOVED_ROUTES)) {
    assert.ok(route.startsWith('/rooms/'));
    assert.ok(validIds.has(target), `${route} -> ${target} must be a valid v0.1 room`);
  }
  assert.equal(MERGED_INTO.wallet, 'money');
  assert.equal(MERGED_INTO.mukando, 'money');
});
