export type PlanId = 'free' | 'weekly' | 'growth';

export interface UserPlan {
  plan: PlanId;
  expiresAt: number | null; // null = free
  credits: number;
  reelsUsedThisMonth: number;
  aiMessagesUsed: number;
  vusaniMinutesUsed: number;
  featuredUntil: number | null;
}

export const PLANS = {
  free: {
    label: 'Free',
    priceUsd: 0,
    days: 0,
    rooms: ['money', 'documents', 'businessStudios', 'ideaLab', 'planLearn', 'marketplace'],
    reelsPerMonth: 0,
    aiMessages: 0,
    vusaniMinutes: 0,
  },
  weekly: {
    // main screen: Weekly Investment
    label: 'Weekly Investment',
    priceUsd: 1,
    days: 7,
    rooms: ['reelFactory'],
    reelsPerMonth: 12,
    aiMessages: 5,
    vusaniMinutes: 0,
  },
  growth: {
    // main screen: Growth Investment
    label: 'Growth Investment',
    priceUsd: 5,
    days: 30,
    rooms: ['reelFactory', 'aiPartner', 'callVusani'],
    reelsPerMonth: 30,
    aiMessages: 300,
    vusaniMinutes: 60,
  },
} as const;

// Hidden offers: only in bottom sheets, never main paywall
export const HIDDEN_OFFERS = {
  dayPass: { label: "Today's Investment", priceUsd: 0.5, days: 1, plan: 'weekly' as const },
  growthWeek: { label: 'Growth Week', priceUsd: 2, days: 7, plan: 'growth' as const },
  creditPacks: [1, 2, 5], // USD top-ups
  clientBoost: [
    // Marketplace Featured
    { priceUsd: 0.5, days: 1 },
    { priceUsd: 1, days: 3 },
    { priceUsd: 2, days: 7 },
  ],
} as const;

export const isActive = (u: UserPlan): boolean =>
  u.plan === 'free' || (u.expiresAt !== null && u.expiresAt > Date.now());

export function canAccess(u: UserPlan, room: string): boolean {
  if ((PLANS.free.rooms as readonly string[]).includes(room)) return true;
  return isActive(u) && (PLANS[u.plan].rooms as readonly string[]).includes(room);
}

export function canMakeReel(u: UserPlan): boolean {
  return canAccess(u, 'reelFactory') && u.reelsUsedThisMonth < PLANS[u.plan].reelsPerMonth;
}

export const isFeatured = (u: UserPlan): boolean =>
  u.featuredUntil !== null && u.featuredUntil > Date.now();

// Paywall copy: investment language, no guaranteed income
export const PAYWALL = {
  weekly: {
    title: 'Invest $1 this week',
    body: 'Make reels that bring clients directly to your WhatsApp. You keep 100% of what they pay you.',
    button: 'Invest $1',
  },
  growth: {
    title: 'Growth Investment $5/month',
    body: 'Reels, AI Partner and Call Vusani. Earn directly from your clients, no commission.',
    button: 'Start Investing',
  },
} as const;
