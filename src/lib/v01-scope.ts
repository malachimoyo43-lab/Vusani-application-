// Vusani v0.1 final scope: what stays, what is removed
export const REMOVED_IN_V01 = [
  'reelFactoryAiGeneration', // too expensive per reel, upload own reel instead
  'priceChecker', // never accurate
  'loanHelper', // later version
  'emergencyFund', // later version
  'tutorials', // duplicate of Academy
  'mentors', // no real mentors yet
  'creditsRoom', // duplicate, confusing with Business Credits
  'markets', // paper trading, scattered
  'paperTrading',
] as const;

export type RemovedFeature = (typeof REMOVED_IN_V01)[number];

export const FEATURE_FLAGS: Record<RemovedFeature, false> = {
  reelFactoryAiGeneration: false,
  priceChecker: false,
  loanHelper: false,
  emergencyFund: false,
  tutorials: false,
  mentors: false,
  creditsRoom: false,
  markets: false,
  paperTrading: false,
};

export const isRemoved = (feature: string): feature is RemovedFeature =>
  (REMOVED_IN_V01 as readonly string[]).includes(feature);

// Rooms that ARE in v0.1; Me page shows only these, same bland row style
export const ROOMS_V01 = [
  { id: 'money', label: 'Money', plan: 'free' },
  { id: 'pricing', label: 'Pricing', plan: 'free' },
  { id: 'documents', label: 'Documents', plan: 'free' },
  { id: 'businessStudios', label: 'Business Studios', plan: 'free' },
  { id: 'ideaLab', label: 'Idea Lab', plan: 'free' },
  { id: 'businessPlan', label: 'Business Plan', plan: 'free' },
  { id: 'academy', label: 'Academy', plan: 'free' },
  { id: 'planner', label: 'Planner', plan: 'free' },
  { id: 'reels', label: 'Reels', plan: 'free' }, // upload own, 720p, no AI generation
  { id: 'aiPartner', label: 'AI Partner', plan: 'growth' },
  { id: 'callVusani', label: 'Call Vusani', plan: 'growth' },
] as const;

export type RoomId = (typeof ROOMS_V01)[number]['id'];

// Old routes/deep links redirect, never crash, never show removed room
export const REMOVED_ROUTES: Record<string, RoomId> = {
  '/rooms/reel-factory': 'reels',
  '/rooms/price-checker': 'pricing',
  '/rooms/loan-helper': 'money',
  '/rooms/emergency-fund': 'money',
  '/rooms/credits': 'money',
  '/rooms/tutorials': 'academy',
  '/rooms/mentors': 'academy',
  '/rooms/markets': 'money',
};

// Merged, not separate rooms
export const MERGED_INTO = {
  wallet: 'money', // withdrawals
  mukando: 'money', // where money is
} as const;

// Guard: use in navigation, search, and room rendering
export function visibleRooms() {
  return ROOMS_V01.filter((room) => !isRemoved(room.id));
}

export function resolveRoom(id: string): RoomId {
  const room = ROOMS_V01.find((r) => r.id === id);
  return room ? room.id : 'money'; // removed/unknown falls back safely
}
