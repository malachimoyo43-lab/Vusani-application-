import { readJson, writeJson } from './offlineStore.ts';

export const AI_CREDITS_KEY = 'vusani_ai_credits';
export const LAST_CREDIT_MONTH_KEY = 'vusani_last_credit_month';
export const CREDIT_LISTINGS_KEY = 'vusani_credit_listings';

export interface AiCreditsState {
  balance: number;
  earnedTotal: number;
  spentTotal: number;
  reelsWatchedToday: number;
  lastReelDate: string;
  soldToday: number;
  lastSellDate: string;
  dailyLoginClaimedDate: string;
  history: Array<{ id: string; delta: number; reason: string; date: string }>;
}

export interface CreditSaleListing {
  id: string;
  sellerName: string;
  sellerCity: string;
  creditsAmount: number;
  askingPriceUsd: number;
  paymentMethod: 'ecocash' | 'onemoney' | 'innbucks' | 'paynow';
  status: 'active' | 'sold';
  createdAt: string;
}

const listeners = new Set<() => void>();

export function subscribeAiCredits(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function notifyCredits() {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore
    }
  });
}

function currentMonthKey() {
  return new Date().toISOString().slice(0, 7); // YYYY-MM
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function getAiCreditsState(): AiCreditsState {
  const today = todayIso();
  const month = currentMonthKey();
  const saved = readJson<Partial<AiCreditsState> | null>(AI_CREDITS_KEY, null);
  const lastMonth = readJson<string | null>(LAST_CREDIT_MONTH_KEY, null);

  let state: AiCreditsState = saved
    ? {
        balance: Number(saved.balance ?? 1500),
        earnedTotal: Number(saved.earnedTotal ?? 1500),
        spentTotal: Number(saved.spentTotal ?? 0),
        reelsWatchedToday: saved.lastReelDate === today ? Number(saved.reelsWatchedToday || 0) : 0,
        lastReelDate: today,
        soldToday: saved.lastSellDate === today ? Number(saved.soldToday || 0) : 0,
        lastSellDate: today,
        dailyLoginClaimedDate: saved.dailyLoginClaimedDate || '',
        history: Array.isArray(saved.history) ? saved.history : [],
      }
    : {
        balance: 1500,
        earnedTotal: 1500,
        spentTotal: 0,
        reelsWatchedToday: 0,
        lastReelDate: today,
        soldToday: 0,
        lastSellDate: today,
        dailyLoginClaimedDate: '',
        history: [
          {
            id: 'welcome-credits',
            delta: 1500,
            reason: 'Welcome Month-0 Free AI Credits',
            date: new Date().toISOString(),
          },
        ],
      };

  // Monthly +1,000 top-up on new month
  if (lastMonth && lastMonth !== month) {
    state = {
      ...state,
      balance: state.balance + 1000,
      earnedTotal: state.earnedTotal + 1000,
      history: [
        {
          id: `monthly-${month}`,
          delta: 1000,
          reason: `Monthly Free AI Credits (${month})`,
          date: new Date().toISOString(),
        },
        ...state.history,
      ].slice(0, 40),
    };
    writeJson(LAST_CREDIT_MONTH_KEY, month);
    writeJson(AI_CREDITS_KEY, state);
  } else if (!lastMonth) {
    writeJson(LAST_CREDIT_MONTH_KEY, month);
    writeJson(AI_CREDITS_KEY, state);
  }

  return state;
}

export function earnAiCredits(amount: number, reason: string, extraPatch?: Partial<AiCreditsState>): AiCreditsState {
  const curr = getAiCreditsState();
  const next: AiCreditsState = {
    ...curr,
    ...extraPatch,
    balance: curr.balance + amount,
    earnedTotal: curr.earnedTotal + amount,
    history: [
      { id: `cr-${Date.now()}`, delta: amount, reason, date: new Date().toISOString() },
      ...curr.history,
    ].slice(0, 40),
  };
  writeJson(AI_CREDITS_KEY, next);
  notifyCredits();
  return next;
}

export function spendAiCredits(amount: number, reason: string): { ok: boolean; state: AiCreditsState } {
  const curr = getAiCreditsState();
  if (curr.balance < amount) {
    // Soft floor: record activity without crashing offline mode
    return { ok: false, state: curr };
  }
  const next: AiCreditsState = {
    ...curr,
    balance: Math.max(0, curr.balance - amount),
    spentTotal: curr.spentTotal + amount,
    history: [
      { id: `sp-${Date.now()}`, delta: -amount, reason, date: new Date().toISOString() },
      ...curr.history,
    ].slice(0, 40),
  };
  writeJson(AI_CREDITS_KEY, next);
  notifyCredits();
  return { ok: true, state: next };
}

export function claimDailyLoginCredits(): { claimed: boolean; state: AiCreditsState } {
  const curr = getAiCreditsState();
  const today = todayIso();
  if (curr.dailyLoginClaimedDate === today) {
    return { claimed: false, state: curr };
  }
  const next = earnAiCredits(10, 'Daily Vusani Login Bonus', { dailyLoginClaimedDate: today });
  return { claimed: true, state: next };
}

export function recordReelWatchReward(isTutorial = false): {
  earned: number;
  bonusEarned: number;
  state: AiCreditsState;
} {
  const curr = getAiCreditsState();
  const today = todayIso();
  const nextReelsCount = (curr.lastReelDate === today ? curr.reelsWatchedToday : 0) + 1;
  const baseReward = isTutorial ? 20 : 5;
  const bonusEarned = nextReelsCount === 10 ? 50 : 0;
  const total = baseReward + bonusEarned;

  const state = earnAiCredits(
    total,
    bonusEarned > 0
      ? `Watched ${isTutorial ? 'Tutorial' : 'Reel'} (+${baseReward}) + 10-Reel Daily Bonus (+50)!`
      : `Watched ${isTutorial ? 'Full Tutorial' : '60s Reel'}`,
    {
      reelsWatchedToday: nextReelsCount,
      lastReelDate: today,
    }
  );
  return { earned: baseReward, bonusEarned, state };
}

export function getCreditListings(): CreditSaleListing[] {
  const saved = readJson<CreditSaleListing[] | null>(CREDIT_LISTINGS_KEY, null);
  if (Array.isArray(saved) && saved.length > 0) return saved;
  const seeded: CreditSaleListing[] = [
    {
      id: 'cl-1',
      sellerName: 'Tendai M.',
      sellerCity: 'Harare',
      creditsAmount: 500,
      askingPriceUsd: 1.5,
      paymentMethod: 'ecocash',
      status: 'active',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'cl-2',
      sellerName: 'Nomsa K.',
      sellerCity: 'Bulawayo',
      creditsAmount: 1000,
      askingPriceUsd: 2.8,
      paymentMethod: 'innbucks',
      status: 'active',
      createdAt: new Date().toISOString(),
    },
  ];
  writeJson(CREDIT_LISTINGS_KEY, seeded);
  return seeded;
}

export function createCreditListing(input: {
  sellerName: string;
  sellerCity: string;
  creditsAmount: number;
  askingPriceUsd: number;
  paymentMethod: CreditSaleListing['paymentMethod'];
}): { ok: boolean; error?: string; listings: CreditSaleListing[] } {
  const curr = getAiCreditsState();
  const amt = Math.round(Number(input.creditsAmount || 0));
  if (amt < 50 || amt > 1000) {
    return { ok: false, error: 'You can sell between 50 and 1,000 credits per day.', listings: getCreditListings() };
  }
  if (curr.soldToday + amt > 1000) {
    return {
      ok: false,
      error: `Daily limit is 1,000 credits. You have ${Math.max(0, 1000 - curr.soldToday)} left today.`,
      listings: getCreditListings(),
    };
  }
  if (curr.balance < amt) {
    return { ok: false, error: 'Not enough AI Credits in your balance.', listings: getCreditListings() };
  }

  // Deduct credits into escrow listing
  const spent = spendAiCredits(amt, `Listed ${amt} AI Credits for $${input.askingPriceUsd.toFixed(2)}`);
  const updatedState = { ...spent.state, soldToday: curr.soldToday + amt, lastSellDate: todayIso() };
  writeJson(AI_CREDITS_KEY, updatedState);
  notifyCredits();

  const created: CreditSaleListing = {
    id: `cl-${Date.now()}`,
    sellerName: input.sellerName || 'Vusani Founder',
    sellerCity: input.sellerCity || 'Harare',
    creditsAmount: amt,
    askingPriceUsd: Math.max(0.25, Number(input.askingPriceUsd || 1)),
    paymentMethod: input.paymentMethod,
    status: 'active',
    createdAt: new Date().toISOString(),
  };
  const next = [created, ...getCreditListings()];
  writeJson(CREDIT_LISTINGS_KEY, next);
  return { ok: true, listings: next };
}

export function buyCreditListing(listingId: string): {
  ok: boolean;
  listing?: CreditSaleListing;
  vusaniFeeUsd: number;
  sellerReceivesUsd: number;
  listings: CreditSaleListing[];
} {
  const all = getCreditListings();
  const target = all.find((l) => l.id === listingId && l.status === 'active');
  if (!target) {
    return { ok: false, vusaniFeeUsd: 0, sellerReceivesUsd: 0, listings: all };
  }
  const vusaniFeeUsd = Number((target.askingPriceUsd * 0.05).toFixed(2));
  const sellerReceivesUsd = Number((target.askingPriceUsd - vusaniFeeUsd).toFixed(2));

  earnAiCredits(target.creditsAmount, `Bought ${target.creditsAmount} Credits from ${target.sellerName}`);

  const next = all.map((l) => (l.id === listingId ? { ...l, status: 'sold' as const } : l));
  writeJson(CREDIT_LISTINGS_KEY, next);
  return { ok: true, listing: target, vusaniFeeUsd, sellerReceivesUsd, listings: next };
}
