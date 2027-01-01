import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLANS,
  HIDDEN_OFFERS,
  PAYWALL,
  isActive,
  canAccess,
  canMakeReel,
  isFeatured,
} from '../src/lib/pricing.ts';
import { prepareReelUpload } from '../src/lib/compressReel.ts';

const baseUser = {
  plan: 'free',
  expiresAt: null,
  credits: 0,
  reelsUsedThisMonth: 0,
  aiMessagesUsed: 0,
  vusaniMinutesUsed: 0,
  featuredUntil: null,
};

test('pricing: free plan accesses core rooms only and blocks paid rooms', () => {
  assert.equal(isActive(baseUser), true);
  for (const room of PLANS.free.rooms) {
    assert.equal(canAccess(baseUser, room), true);
  }
  assert.equal(canAccess(baseUser, 'reelFactory'), false);
  assert.equal(canAccess(baseUser, 'aiPartner'), false);
  assert.equal(canAccess(baseUser, 'callVusani'), false);
  assert.equal(canMakeReel(baseUser), false);
});

test('pricing: weekly plan unlocks reelFactory up to 12 reels when active', () => {
  const activeWeekly = { ...baseUser, plan: 'weekly', expiresAt: Date.now() + 60_000 };
  assert.equal(isActive(activeWeekly), true);
  assert.equal(canAccess(activeWeekly, 'reelFactory'), true);
  assert.equal(canAccess(activeWeekly, 'aiPartner'), false);
  assert.equal(canAccess(activeWeekly, 'callVusani'), false);
  assert.equal(canMakeReel(activeWeekly), true);
  assert.equal(canMakeReel({ ...activeWeekly, reelsUsedThisMonth: 12 }), false);

  const expiredWeekly = { ...baseUser, plan: 'weekly', expiresAt: Date.now() - 1000 };
  assert.equal(isActive(expiredWeekly), false);
  assert.equal(canAccess(expiredWeekly, 'reelFactory'), false);
  assert.equal(canMakeReel(expiredWeekly), false);
});

test('pricing: growth plan unlocks reelFactory, aiPartner, and callVusani up to 30 reels', () => {
  const activeGrowth = { ...baseUser, plan: 'growth', expiresAt: Date.now() + 60_000 };
  assert.equal(canAccess(activeGrowth, 'reelFactory'), true);
  assert.equal(canAccess(activeGrowth, 'aiPartner'), true);
  assert.equal(canAccess(activeGrowth, 'callVusani'), true);
  assert.equal(canMakeReel({ ...activeGrowth, reelsUsedThisMonth: 29 }), true);
  assert.equal(canMakeReel({ ...activeGrowth, reelsUsedThisMonth: 30 }), false);
});

test('pricing: isFeatured, hidden offers, and paywall copy match specification', () => {
  assert.equal(isFeatured(baseUser), false);
  assert.equal(isFeatured({ ...baseUser, featuredUntil: Date.now() - 1000 }), false);
  assert.equal(isFeatured({ ...baseUser, featuredUntil: Date.now() + 60_000 }), true);

  assert.equal(HIDDEN_OFFERS.dayPass.priceUsd, 0.5);
  assert.equal(HIDDEN_OFFERS.growthWeek.priceUsd, 2);
  assert.deepEqual([...HIDDEN_OFFERS.creditPacks], [1, 2, 5]);
  assert.equal(HIDDEN_OFFERS.clientBoost.length, 3);
  assert.equal(PAYWALL.weekly.button, 'Invest $1');
  assert.equal(PAYWALL.growth.button, 'Start Investing');
});

test('prepareReelUpload: rejects free users and files over 200MB before compression', async () => {
  const smallFile = new File([new Uint8Array(10)], 'clip.mp4', { type: 'video/mp4' });
  await assert.rejects(() => prepareReelUpload(smallFile, baseUser), /PAYWALL_REEL_FACTORY/);

  const activeWeekly = { ...baseUser, plan: 'weekly', expiresAt: Date.now() + 60_000 };
  const oversized = { size: 200 * 1024 * 1024 + 1 };
  await assert.rejects(() => prepareReelUpload(oversized, activeWeekly), /max 200MB/);
});
