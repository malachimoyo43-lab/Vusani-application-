import { apiFetch, isBackendUnavailableError, setOfflineMode } from './api.ts';
import {
  DEFAULT_PLATFORM_SETTINGS,
  OFFLINE_ACADEMY_COURSES,
  OFFLINE_CONNECT_POSTS,
  OFFLINE_CONSULTANCY_SERVICES,
  OFFLINE_LEADERBOARD,
  OFFLINE_MARKETPLACE_LISTINGS,
  OFFLINE_MARKET_UNIVERSE,
} from '../data/offlineSeedData.ts';

export const STORAGE_KEYS = {
  USER: 'vusani_user',
  AUTH_MODE: 'vusani_auth_mode',
  ONBOARDED: 'vusani_onboarded',
  LOCAL_ACCOUNTS: 'vusani_local_accounts',
  WORKSPACE: 'vusani_workspace_state',
  SYNC_QUEUE: 'vusani_sync_queue',
  SYNC_QUEUE_QUARANTINE: 'vusani_sync_queue_quarantine',
  FINANCE_TXS: 'vusani_finance_txs',
  FINANCE_BUDGETS: 'vusani_finance_budgets',
  FINANCE_INVOICES: 'vusani_finance_invoices',
  PLANS: 'vusani_plans_cache_v1',
  IDEAS: 'vusani_ideas_v1',
  CREATIVE: 'vusani_creative_assets_v1',
  DOCUMENTS: 'vusani_documents_v1',
  ACADEMY_ENROLLMENTS: 'vusani_academy_enrollments_v1',
  MARKET_TRADES: 'vusani_market_trades_v1',
  MARKET_LESSONS: 'vusani_market_completed_lessons_v1',
  AI_CONVS: 'vusani_ai_conversations_v1',
  AI_MSGS: 'vusani_ai_messages_v1',
  MKT_LISTINGS: 'vusani_marketplace_listings_v1',
  MKT_ORDERS: 'vusani_marketplace_orders_v1',
  CONSULT_REQUESTS: 'vusani_consult_requests_v1',
  CONNECT_POSTS: 'vusani_connect_posts_v1',
  CONNECT_MESSAGES: 'vusani_connect_messages_v1',
  PAYMENTS: 'vusani_payment_orders_v1',
};

export interface LocalAccountRecord {
  uid: string;
  email: string;
  displayName: string;
  role: string;
  referralCode?: string;
  createdAt: string;
}

export interface SyncQueueOwner {
  id?: number | string | null;
  uid?: string | null;
  isGuest?: boolean;
}

export interface SyncQueueItem {
  id: string;
  idempotencyKey: string;
  ownerUserId: number | string | null;
  ownerUid: string | null;
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;
  body?: any;
  createdAt: string;
  expiresAt: string;
  quarantineReason?: 'owner_mismatch' | 'missing_owner' | 'expired' | 'logout';
  quarantinedAt?: string;
}

const SYNC_ITEM_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const ACCOUNT_CACHE_KEYS = [
  STORAGE_KEYS.FINANCE_TXS,
  STORAGE_KEYS.FINANCE_BUDGETS,
  STORAGE_KEYS.FINANCE_INVOICES,
  STORAGE_KEYS.PLANS,
  STORAGE_KEYS.IDEAS,
  STORAGE_KEYS.CREATIVE,
  STORAGE_KEYS.DOCUMENTS,
  STORAGE_KEYS.ACADEMY_ENROLLMENTS,
  STORAGE_KEYS.MARKET_TRADES,
  STORAGE_KEYS.MARKET_LESSONS,
  STORAGE_KEYS.AI_CONVS,
  STORAGE_KEYS.AI_MSGS,
  STORAGE_KEYS.MKT_ORDERS,
  STORAGE_KEYS.CONSULT_REQUESTS,
  STORAGE_KEYS.CONNECT_MESSAGES,
  STORAGE_KEYS.PAYMENTS,
];

export function readJson<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJson<T>(key: string, value: T): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function createDefaultUserProfile(overrides: Partial<any> = {}) {
  const nowId = overrides.id ?? -Math.floor(Date.now() % 1000000);
  const uid = overrides.uid || `guest-${Date.now()}`;
  const isGuest = overrides.isGuest !== undefined ? Boolean(overrides.isGuest) : true;
  return {
    id: typeof nowId === 'number' ? nowId : 1,
    uid,
    email: overrides.email || 'guest@vusani.local',
    displayName: overrides.displayName || overrides.name || (isGuest ? 'Guest Founder' : 'Vusani Founder'),
    isGuest,
    emailVerified: !isGuest,
    role: overrides.role || 'entrepreneur',
    country: overrides.country || 'Zimbabwe',
    city: overrides.city || 'Harare',
    bio: overrides.bio || '',
    xp: typeof overrides.xp === 'number' ? overrides.xp : 50,
    streakDays: typeof overrides.streakDays === 'number' ? overrides.streakDays : 1,
    subscriptionTier: overrides.subscriptionTier || 'free',
    aiQueriesUsed: typeof overrides.aiQueriesUsed === 'number' ? overrides.aiQueriesUsed : 0,
    virtualBalance: typeof overrides.virtualBalance === 'number' ? overrides.virtualBalance : 10000,
    dashboardLayout: Array.isArray(overrides.dashboardLayout)
      ? overrides.dashboardLayout
      : ['overview', 'cashflow', 'transactions', 'ai_insights', 'challenges', 'quick_tools'],
    referralCode: overrides.referralCode || `VUS-${String(uid).slice(-6).toUpperCase()}`,
    referralProWeeksGranted: overrides.referralProWeeksGranted ?? 0,
    registrationSteps:
      overrides.registrationSteps && typeof overrides.registrationSteps === 'object'
        ? overrides.registrationSteps
        : {},
    wishlistListingIds: Array.isArray(overrides.wishlistListingIds) ? overrides.wishlistListingIds : [],
  };
}

export function getLocalWorkspace() {
  const stored = readJson<{
    user: any | null;
    businesses: any[];
    achievements: any[];
    settings: Record<string, any>;
  } | null>(STORAGE_KEYS.WORKSPACE, null);

  const storedUser = readJson<any | null>(STORAGE_KEYS.USER, null);
  const user = stored?.user || (storedUser ? createDefaultUserProfile(storedUser) : null);

  return {
    user,
    businesses: Array.isArray(stored?.businesses) ? stored.businesses : [],
    achievements: Array.isArray(stored?.achievements) ? stored.achievements : [],
    settings: stored?.settings && Object.keys(stored.settings).length > 0 ? stored.settings : DEFAULT_PLATFORM_SETTINGS,
  };
}

export function saveLocalWorkspace(ws: {
  user: any | null;
  businesses?: any[];
  achievements?: any[];
  settings?: Record<string, any>;
}) {
  const prev = getLocalWorkspace();
  const next = {
    user: ws.user,
    businesses: ws.businesses ?? prev.businesses,
    achievements: ws.achievements ?? prev.achievements,
    settings: ws.settings ?? prev.settings ?? DEFAULT_PLATFORM_SETTINGS,
  };
  writeJson(STORAGE_KEYS.WORKSPACE, next);
  if (ws.user) {
    writeJson(STORAGE_KEYS.USER, {
      ...ws.user,
      name: ws.user.displayName,
      mode: ws.user.isGuest ? 'guest' : readJson(STORAGE_KEYS.AUTH_MODE, 'local'),
    });
  }
  return next;
}

export function awardLocalXp(
  xpAmount: number,
  badge?: { key: string; title: string; description: string }
) {
  const ws = getLocalWorkspace();
  if (!ws.user) return ws;
  const nextXp = Number(ws.user.xp || 0) + xpAmount;
  const nextAchievements = [...ws.achievements];
  if (badge && !nextAchievements.some((a) => a.badgeKey === badge.key)) {
    nextAchievements.unshift({
      id: Date.now(),
      badgeKey: badge.key,
      title: badge.title,
      description: badge.description,
      xpAwarded: xpAmount,
      unlockedAt: new Date().toISOString(),
    });
  }
  let nextTier = ws.user.subscriptionTier;
  if (nextXp >= 500 && !nextAchievements.some((a) => a.badgeKey === 'xp_verified_badge')) {
    nextAchievements.unshift({
      id: Date.now() + 1,
      badgeKey: 'xp_verified_badge',
      title: 'VERIFIED VUSANI BADGE (500 XP)',
      description: 'Unlocked Verified Founder & Marketplace Seller Badge at 500 XP.',
      xpAwarded: 0,
      unlockedAt: new Date().toISOString(),
    });
  }
  if (nextXp >= 1000 && !nextAchievements.some((a) => a.badgeKey === 'xp_pro_month_free')) {
    nextAchievements.unshift({
      id: Date.now() + 2,
      badgeKey: 'xp_pro_month_free',
      title: '1 MONTH VUSANI PRO FREE (1,000 XP)',
      description: 'Reached 1,000 XP and unlocked 1 Month of Vusani Pro ($3/mo value) free.',
      xpAwarded: 0,
      unlockedAt: new Date().toISOString(),
    });
    if (nextTier === 'free') nextTier = 'professional';
  }
  return saveLocalWorkspace({
    ...ws,
    user: { ...ws.user, xp: nextXp, subscriptionTier: nextTier },
    achievements: nextAchievements,
  });
}

// ================= SYNC QUEUE (`vusani_sync_queue`) =================

function generateSyncIdempotencyKey(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `sync-${crypto.randomUUID()}`;
    }
  } catch {
    // fallback below
  }
  return `sync-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function getCurrentQueueOwner(): { id: number | string | null; uid: string | null; isGuest: boolean } {
  const user = readJson<any | null>(STORAGE_KEYS.USER, null);
  const ws = readJson<{ user?: any } | null>(STORAGE_KEYS.WORKSPACE, null);
  const effective = ws?.user || user;
  if (!effective) {
    return { id: null, uid: null, isGuest: true };
  }
  return {
    id: effective.id ?? null,
    uid: typeof effective.uid === 'string' && effective.uid.trim() ? effective.uid.trim() : null,
    isGuest: Boolean(effective.isGuest),
  };
}

export function getSyncQueue(): SyncQueueItem[] {
  const q = readJson<SyncQueueItem[]>(STORAGE_KEYS.SYNC_QUEUE, []);
  return Array.isArray(q) ? q : [];
}

export function getQuarantinedSyncQueue(): SyncQueueItem[] {
  const q = readJson<SyncQueueItem[]>(STORAGE_KEYS.SYNC_QUEUE_QUARANTINE, []);
  return Array.isArray(q) ? q : [];
}

function quarantineItems(
  items: SyncQueueItem[],
  reason: NonNullable<SyncQueueItem['quarantineReason']>
): void {
  if (items.length === 0) return;
  const existing = getQuarantinedSyncQueue();
  const stampedAt = new Date().toISOString();
  const merged = [
    ...existing,
    ...items.map((item) => ({
      ...item,
      quarantineReason: item.quarantineReason || reason,
      quarantinedAt: item.quarantinedAt || stampedAt,
    })),
  ].slice(-200);
  writeJson(STORAGE_KEYS.SYNC_QUEUE_QUARANTINE, merged);
}

/**
 * Clears account-specific local caches on logout or account switch.
 * Pending sync operations are quarantined rather than silently replayed under another account.
 */
export function clearAccountLocalData(options?: {
  clearWorkspace?: boolean;
  quarantinePending?: boolean;
}): void {
  const shouldQuarantine = options?.quarantinePending !== false;
  if (shouldQuarantine) {
    const pending = getSyncQueue();
    if (pending.length > 0) {
      quarantineItems(pending, 'logout');
      writeJson(STORAGE_KEYS.SYNC_QUEUE, []);
    }
  }
  try {
    if (typeof localStorage === 'undefined') return;
    for (const key of ACCOUNT_CACHE_KEYS) {
      localStorage.removeItem(key);
    }
    if (options?.clearWorkspace) {
      localStorage.removeItem(STORAGE_KEYS.USER);
      localStorage.removeItem(STORAGE_KEYS.AUTH_MODE);
      localStorage.removeItem(STORAGE_KEYS.ONBOARDED);
      localStorage.removeItem(STORAGE_KEYS.WORKSPACE);
    }
  } catch {
    // ignore storage errors
  }
}

export function isSyncItemOwnedBy(
  item: Partial<SyncQueueItem>,
  owner: SyncQueueOwner
): boolean {
  const itemUid = typeof item.ownerUid === 'string' && item.ownerUid.trim() ? item.ownerUid.trim() : null;
  const ownerUid = typeof owner.uid === 'string' && owner.uid.trim() ? owner.uid.trim() : null;
  if (!itemUid && item.ownerUserId === null) return false;
  if (!itemUid && item.ownerUserId === undefined) return false;
  if (ownerUid && itemUid) {
    return itemUid === ownerUid;
  }
  if (owner.id !== null && owner.id !== undefined && item.ownerUserId !== null && item.ownerUserId !== undefined) {
    return String(item.ownerUserId) === String(owner.id);
  }
  return false;
}

export function enqueueSync(
  method: SyncQueueItem['method'],
  path: string,
  body?: any,
  explicitOwner?: SyncQueueOwner
): SyncQueueItem[] {
  const owner = explicitOwner ?? getCurrentQueueOwner();
  const now = Date.now();
  const current = getSyncQueue();
  const idempotencyKey = generateSyncIdempotencyKey();
  const next: SyncQueueItem[] = [
    ...current,
    {
      id: idempotencyKey,
      idempotencyKey,
      ownerUserId: owner.id ?? null,
      ownerUid: owner.uid ?? null,
      method,
      path,
      body,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + SYNC_ITEM_TTL_MS).toISOString(),
    },
  ];
  writeJson(STORAGE_KEYS.SYNC_QUEUE, next);
  return next;
}

let flushingQueue = false;
export async function flushSyncQueue(expectedOwner?: SyncQueueOwner): Promise<number> {
  if (flushingQueue) return 0;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
  const queue = getSyncQueue();
  if (queue.length === 0) return 0;

  const activeOwner = expectedOwner ?? getCurrentQueueOwner();
  if (activeOwner.isGuest || (!activeOwner.uid && (activeOwner.id === null || activeOwner.id === undefined))) {
    // Do not flush queued cloud mutations while in guest mode or signed out
    return 0;
  }

  flushingQueue = true;
  let syncedCount = 0;
  const remaining: SyncQueueItem[] = [];
  const toQuarantine: Array<{ item: SyncQueueItem; reason: NonNullable<SyncQueueItem['quarantineReason']> }> = [];
  const now = Date.now();

  try {
    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      const hasOwnerStamp =
        (typeof item.ownerUid === 'string' && item.ownerUid.trim().length > 0) ||
        (item.ownerUserId !== null && item.ownerUserId !== undefined);

      if (!hasOwnerStamp) {
        toQuarantine.push({ item, reason: 'missing_owner' });
        continue;
      }
      if (!isSyncItemOwnedBy(item, activeOwner)) {
        toQuarantine.push({ item, reason: 'owner_mismatch' });
        continue;
      }
      const expMs = item.expiresAt ? Date.parse(item.expiresAt) : NaN;
      if (Number.isFinite(expMs) && expMs <= now) {
        toQuarantine.push({ item, reason: 'expired' });
        continue;
      }

      try {
        const headers: Record<string, string> = {};
        if (item.idempotencyKey) {
          headers['Idempotency-Key'] = item.idempotencyKey;
          headers['X-Idempotency-Key'] = item.idempotencyKey;
        }
        await apiFetch(item.path, {
          method: item.method,
          headers,
          body: item.body !== undefined ? JSON.stringify(item.body) : undefined,
        });
        syncedCount += 1;
      } catch (err: any) {
        if (isBackendUnavailableError(err)) {
          remaining.push(...queue.slice(i));
          break;
        }
        if (err?.status === 401 || err?.status === 403) {
          // Stop queue on auth/permission error instead of dropping or replaying blindly
          remaining.push(...queue.slice(i));
          break;
        }
        // Drop invalid/stale 4xx item so it doesn't block newer items
      }
    }
    if (toQuarantine.length > 0) {
      for (const entry of toQuarantine) {
        quarantineItems([entry.item], entry.reason);
      }
    }
    writeJson(STORAGE_KEYS.SYNC_QUEUE, remaining);
    if (syncedCount > 0 && remaining.length === 0) {
      setOfflineMode(false);
    }
  } finally {
    flushingQueue = false;
  }
  return syncedCount;
}

// ================= LEGACY AUTH CLEANUP =================

export function purgeLegacyAuthArtifacts(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(STORAGE_KEYS.LOCAL_ACCOUNTS);

    const rawMode = localStorage.getItem(STORAGE_KEYS.AUTH_MODE);
    if (rawMode === 'local' || rawMode === '"local"') {
      localStorage.removeItem(STORAGE_KEYS.AUTH_MODE);
    }

    const queue = getSyncQueue();
    if (Array.isArray(queue) && queue.length > 0) {
      const sanitizedQueue = queue.filter((item) => {
        const path = String(item?.path || '').toLowerCase();
        return !path.startsWith('/api/auth/');
      });
      if (sanitizedQueue.length !== queue.length) {
        writeJson(STORAGE_KEYS.SYNC_QUEUE, sanitizedQueue);
      }
    }
  } catch {
    // ignore storage errors
  }
}

export function getLocalAccounts(): LocalAccountRecord[] {
  return [];
}

export function saveLocalAccount(_account: LocalAccountRecord): LocalAccountRecord[] {
  purgeLegacyAuthArtifacts();
  return [];
}

export function findLocalAccount(_email: string, _password?: string): LocalAccountRecord | null {
  purgeLegacyAuthArtifacts();
  return null;
}

// ================= FINANCE LOCAL STORE =================

export function getLocalFinanceData() {
  const txs = readJson<any[]>(STORAGE_KEYS.FINANCE_TXS, []);
  const budgets = readJson<any[]>(STORAGE_KEYS.FINANCE_BUDGETS, []);
  const invoices = readJson<any[]>(STORAGE_KEYS.FINANCE_INVOICES, []);
  return {
    transactions: Array.isArray(txs) ? txs : [],
    budgets: Array.isArray(budgets) ? budgets : [],
    invoices: Array.isArray(invoices) ? invoices : [],
  };
}

export function saveLocalFinanceData(data: {
  transactions?: any[];
  budgets?: any[];
  invoices?: any[];
}) {
  const curr = getLocalFinanceData();
  if (data.transactions !== undefined) writeJson(STORAGE_KEYS.FINANCE_TXS, data.transactions);
  if (data.budgets !== undefined) writeJson(STORAGE_KEYS.FINANCE_BUDGETS, data.budgets);
  if (data.invoices !== undefined) writeJson(STORAGE_KEYS.FINANCE_INVOICES, data.invoices);
  return {
    transactions: data.transactions ?? curr.transactions,
    budgets: data.budgets ?? curr.budgets,
    invoices: data.invoices ?? curr.invoices,
  };
}

// ================= MARKETPLACE / CONNECT / ACADEMY / TRADES =================

export function getLocalMarketplaceData() {
  const storedListings = readJson<any[] | null>(STORAGE_KEYS.MKT_LISTINGS, null);
  const existingListings = Array.isArray(storedListings) && storedListings.length > 0 ? storedListings : [];
  const existingIds = new Set(existingListings.map((l) => l?.id));
  const listings =
    existingListings.length > 0
      ? [...existingListings, ...OFFLINE_MARKETPLACE_LISTINGS.filter((s) => !existingIds.has(s.id))]
      : OFFLINE_MARKETPLACE_LISTINGS;

  const orders = readJson<any[]>(STORAGE_KEYS.MKT_ORDERS, []);
  const consultRequests = readJson<any[]>(STORAGE_KEYS.CONSULT_REQUESTS, []);
  const posts = readJson<any[] | null>(STORAGE_KEYS.CONNECT_POSTS, null);
  const messages = readJson<any[]>(STORAGE_KEYS.CONNECT_MESSAGES, []);
  const paymentOrders = readJson<any[]>(STORAGE_KEYS.PAYMENTS, []);
  return {
    listings,
    orders: Array.isArray(orders) ? orders : [],
    services: OFFLINE_CONSULTANCY_SERVICES,
    consultRequests: Array.isArray(consultRequests) ? consultRequests : [],
    posts: Array.isArray(posts) && posts.length > 0 ? posts : OFFLINE_CONNECT_POSTS,
    messages: Array.isArray(messages) ? messages : [],
    paymentOrders: Array.isArray(paymentOrders) ? paymentOrders : [],
  };
}

export function getLocalAcademyData() {
  const enrollments = readJson<any[]>(STORAGE_KEYS.ACADEMY_ENROLLMENTS, []);
  return {
    courses: OFFLINE_ACADEMY_COURSES,
    enrollments: Array.isArray(enrollments) ? enrollments : [],
  };
}

export function getLocalLeaderboard() {
  const ws = getLocalWorkspace();
  const base = [...OFFLINE_LEADERBOARD];
  if (ws.user) {
    const idx = base.findIndex((u) => u.id === ws.user.id);
    const entry = {
      id: ws.user.id,
      displayName: ws.user.displayName || 'Guest Founder',
      city: ws.user.city || 'Harare',
      country: ws.user.country || 'Zimbabwe',
      virtualBalance: Number(ws.user.virtualBalance ?? 10000),
      xp: Number(ws.user.xp ?? 50),
      streakDays: Number(ws.user.streakDays ?? 1),
    };
    if (idx >= 0) base[idx] = entry;
    else base.push(entry);
  }
  return base.sort((a, b) => b.xp - a.xp);
}

// ================= OFFLINE MARKET SIMULATOR FEED =================

const INTERVAL_SECONDS: Record<string, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '1d': 86400,
};

export function getOfflineLiveMarketSnapshot(requestedSymbol = 'BTCUSD', requestedInterval = '15m') {
  const nowSec = Math.floor(Date.now() / 1000);
  const quotes = OFFLINE_MARKET_UNIVERSE.map((q, idx) => {
    const wave = Math.sin(nowSec / 4 + idx * 1.7) * 0.0014 + Math.cos(nowSec / 9 + idx) * 0.0007;
    const price = Number((q.basePrice * (1 + wave)).toFixed(q.decimals));
    return {
      symbol: q.symbol,
      label: q.label,
      category: q.category,
      price,
      change24hPct: Number((q.change24hPct + wave * 100).toFixed(2)),
      high24h: Number((q.basePrice * 1.008).toFixed(q.decimals)),
      low24h: Number((q.basePrice * 0.992).toFixed(q.decimals)),
      volume24h: Math.round(4500000 + idx * 1200000),
      decimals: q.decimals,
      source: 'Offline Market Preview',
    };
  });

  const active = quotes.find((q) => q.symbol === requestedSymbol) || quotes[0];
  const stepSec = INTERVAL_SECONDS[requestedInterval] || 900;
  const alignedEnd = nowSec - (nowSec % stepSec);
  const count = 90;
  const vol = active.price * (requestedInterval === '1d' ? 0.0045 : 0.0009);

  const deltas: number[] = [];
  for (let i = 0; i < count; i++) {
    const seed = Math.sin((alignedEnd / stepSec - i) * 0.61) * 0.55 + Math.cos((alignedEnd / stepSec - i) * 0.23) * 0.45;
    deltas.push(seed * vol);
  }
  const closes: number[] = new Array(count);
  closes[count - 1] = active.price;
  for (let i = count - 2; i >= 0; i--) {
    closes[i] = closes[i + 1] - deltas[i + 1];
  }
  const candles = [];
  for (let i = 0; i < count; i++) {
    const time = alignedEnd - (count - 1 - i) * stepSec;
    const open = i === 0 ? closes[0] - deltas[0] * 0.4 : closes[i - 1];
    const close = closes[i];
    const wick = Math.abs(vol * (0.45 + Math.abs(Math.sin(i * 1.3)) * 0.55));
    candles.push({
      time,
      open: Number(open.toFixed(active.decimals)),
      high: Number((Math.max(open, close) + wick).toFixed(active.decimals)),
      low: Number((Math.min(open, close) - wick).toFixed(active.decimals)),
      close: Number(close.toFixed(active.decimals)),
      volume: Number((1200 + Math.abs(close - open) * (100000 / active.price)).toFixed(0)),
    });
  }

  const mid = active.price;
  const step = mid > 1000 ? mid * 0.00018 : mid > 10 ? 0.02 : 0.0002;
  const asks: Array<{ price: number; size: number; total: number }> = [];
  const bids: Array<{ price: number; size: number; total: number }> = [];
  let askCum = 0;
  let bidCum = 0;
  for (let i = 1; i <= 7; i++) {
    const askPrice = Number((mid + step * i).toFixed(active.decimals));
    const bidPrice = Number((mid - step * i).toFixed(active.decimals));
    const askSize = Number((1.2 + i * 0.45).toFixed(3));
    const bidSize = Number((1.4 + i * 0.42).toFixed(3));
    askCum = Number((askCum + askSize).toFixed(3));
    bidCum = Number((bidCum + bidSize).toFixed(3));
    asks.push({ price: askPrice, size: askSize, total: askCum });
    bids.push({ price: bidPrice, size: bidSize, total: bidCum });
  }
  const spread = Number((asks[0].price - bids[0].price).toFixed(active.decimals));

  return {
    quotes,
    candles,
    orderBook: {
      bids,
      asks: asks.reverse(),
      spread,
      spreadPct: Number(((spread / mid) * 100).toFixed(4)),
    },
  };
}

// ================= OFFLINE AI / GENERATORS =================

export function generateOfflineBusinessPlan(input: {
  businessName: string;
  industry: string;
  location: string;
  currency: string;
  availableCapital: string;
  targetMarket: string;
  description: string;
  objectives: string;
}) {
  const name = input.businessName || 'Vusani Venture';
  const loc = input.location || 'Harare, Zimbabwe';
  const cur = input.currency || 'USD';
  const cap = input.availableCapital || '$500 USD';
  const target = input.targetMarket || 'Local consumers and SME buyers';
  return {
    id: -Date.now(),
    businessName: name,
    industry: input.industry || 'SME Enterprise',
    location: loc,
    currency: cur,
    availableCapital: cap,
    targetMarket: target,
    objectives: input.objectives || 'Achieve sustainable monthly cashflow.',
    updatedAt: new Date().toISOString(),
    sections: {
      executiveSummary: `${name} is a ${input.industry} enterprise based in ${loc}, operating with dual USD/ZiG pricing to serve ${target}. Launching with ${cap} in initial capital, the venture prioritizes fast-turnover sales and disciplined margin control.`,
      businessDescription: `${name} solves everyday supply and service gaps in ${loc}: ${input.description}. The enterprise maintains separated personal and business ledgers with EcoCash, InnBucks, and cash settlement.`,
      productsServices: `Core Offering:\n• Flagship product/service tailored for ${target}\n• Prepaid & bundle packs priced clearly in USD and ZiG equivalent\n• Direct WhatsApp Business ordering and same-day dispatch in ${loc}.`,
      marketResearch: `Demand across ${loc} remains resilient for essential goods and reliable local services. Customers value consistent stock availability, transparent pricing that accounts for transport and mobile money fees, and trusted vendor accountability.`,
      targetCustomers: `Primary Segment: ${target}.\nBuying Triggers: Fair pricing, reliable quality, WhatsApp convenience, and EcoCash/InnBucks acceptance.`,
      competitorAnalysis: `Informal competitors often underprice without tracking transport or EcoCash cash-out costs, leading to stockouts. ${name} wins through predictable availability, branded ZIMRA-ready receipts, and responsive WhatsApp fulfillment.`,
      marketingStrategy: `1. Daily WhatsApp Status & Catalog broadcasts with clear USD/ZiG prices\n2. Vusani Marketplace listing with Verified Seller badge\n3. Referral discount incentives for repeat neighborhood customers.`,
      operationsPlan: `Weekly stock replenishment cycle, daily cash/EcoCash reconciliation inside Vusani Finance Ledger, and 4-step order tracking (New → Paid → Packed → Delivered).`,
      managementStructure: `Founder / Operations Lead handling sourcing, customer service, and financial ledger controls; scalable part-time delivery or sales commission support as weekly volume doubles.`,
      financialProjections: `Target gross margin: 35%–45% after transport and 2% EcoCash buffer.\nBreak-even target: Within 45–60 days through weekly batch reinvestment.`,
      startupBudget: `Initial Capital (${cap} in ${cur}):\n• 60% Initial fast-moving stock/materials\n• 15% Packaging, branding & signage\n• 15% Transport & delivery float\n• 10% Emergency working capital reserve.`,
      riskAnalysis: `Key Risks: Exchange-rate swings, stock spoilage, and credit defaults.\nMitigation: Price using the Vusani Smart Price Calculator (USD + ZiG), require 50% deposits on custom orders, and reconcile cash daily.`,
      growthStrategy: `Months 1–3: Lock in 30 recurring customers.\nMonths 4–6: Complete DCIP Name Search, PBC incorporation, and ZIMRA BPN.\nMonths 7–12: Expand wholesale distribution via Vusani Connect B2B.`,
    },
  };
}

export function generateOfflineBusinessIdeas(input: {
  capitalTier: 'zero' | 'low' | 'growth';
  industry: string;
  location: string;
  skills: string;
}) {
  const loc = input.location || 'Harare, Zimbabwe';
  const ind = input.industry || 'Commerce & Services';
  const skills = input.skills || 'Sales, WhatsApp marketing & customer care';
  const costLabel =
    input.capitalTier === 'zero'
      ? '$0 – $20 USD'
      : input.capitalTier === 'low'
        ? '$100 – $400 USD'
        : '$1,000+ USD';
  const now = Date.now();
  return [
    {
      id: -(now + 1),
      title: `${loc.split(',')[0]} WhatsApp Bulk-Buy & Pre-Order Broker`,
      capitalTier: input.capitalTier,
      industry: ind,
      location: loc,
      estimatedCost: costLabel,
      targetMarket: 'Neighborhood households & office workers',
      revenueModel: '15%–25% markup collected via upfront EcoCash/USD pre-orders',
      monetisation: 'Weekly group orders (groceries, baobab, poultry, or stationery) with zero dead stock',
      description: `Use your skills (${skills}) to collect paid customer pre-orders before buying wholesale in bulk, eliminating inventory risk.`,
    },
    {
      id: -(now + 2),
      title: `SME Digital Catalog & ZIMRA-Ready Invoice Setup Service`,
      capitalTier: input.capitalTier,
      industry: 'Digital & Business Services',
      location: loc,
      estimatedCost: costLabel,
      targetMarket: 'CBD salons, tuckshops, mechanics & boutique sellers',
      revenueModel: '$25–$60 per setup + $15/mo upkeep',
      monetisation: 'WhatsApp Business catalogs, promo flyers, and weekly receipt organization',
      description: `Help busy shop owners in ${loc} get organized online using Vusani Design Studio and structured pricing calculators.`,
    },
    {
      id: -(now + 3),
      title: `Curated ${ind} Express Delivery & Convenience Packs`,
      capitalTier: input.capitalTier,
      industry: ind,
      location: loc,
      estimatedCost: costLabel,
      targetMarket: 'Busy professionals & campus students',
      revenueModel: 'Bundle margin + fixed local delivery fee',
      monetisation: 'Ready-made daily or weekly packs sold via Vusani Marketplace',
      description: `Package high-demand essentials into standardized convenient bundles with transparent USD & ZiG pricing.`,
    },
    {
      id: -(now + 4),
      title: `B2B Micro-Supply Aggregation for Offices & Schools`,
      capitalTier: input.capitalTier,
      industry: ind,
      location: loc,
      estimatedCost: costLabel,
      targetMarket: 'Private clinics, schools, lodges & SMEs',
      revenueModel: 'Recurring monthly supply retainer with 50% deposit',
      monetisation: 'Reliable scheduled replenishment with formal quotations and receipts',
      description: `Register a PBC, generate formal quotations, and lock in recurring monthly supply contracts.`,
    },
  ];
}

export function generateOfflineCreativeAsset(input: {
  businessName: string;
  assetType: string;
  platform: string;
  offerDetails: string;
  primaryColor: string;
  accentColor: string;
}) {
  const safeName = (input.businessName || 'Vusani Venture').replace(/[<>&]/g, '');
  const safeOffer = (input.offerDetails || 'Quality local products & services').slice(0, 95).replace(/[<>&]/g, '');
  const primary = input.primaryColor || '#0F5F2F';
  const accent = input.accentColor || '#B7F36B';
  const svgMarkup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600">
  <rect width="600" height="600" rx="36" fill="#092A1A"/>
  <circle cx="520" cy="90" r="140" fill="${primary}" opacity="0.55"/>
  <circle cx="90" cy="520" r="120" fill="${accent}" opacity="0.18"/>
  <rect x="44" y="44" width="512" height="512" rx="28" fill="none" stroke="${accent}" stroke-width="2" stroke-opacity="0.45"/>
  <text x="64" y="110" fill="${accent}" font-family="sans-serif" font-size="18" font-weight="700" letter-spacing="2">${input.platform.toUpperCase()} · ${input.assetType.replace('_', ' ').toUpperCase()}</text>
  <text x="64" y="210" fill="#FFFFFF" font-family="sans-serif" font-size="42" font-weight="800">${safeName.slice(0, 22)}</text>
  <foreignObject x="64" y="250" width="472" height="170">
    <div xmlns="http://www.w3.org/1999/xhtml" style="color:#E7EFE9;font-family:sans-serif;font-size:22px;line-height:1.45;font-weight:500;">${safeOffer}</div>
  </foreignObject>
  <rect x="64" y="455" width="240" height="54" rx="16" fill="${accent}"/>
  <text x="184" y="489" text-anchor="middle" fill="#092A1A" font-family="sans-serif" font-size="18" font-weight="800">ORDER ON WHATSAPP</text>
</svg>`;

  return {
    id: -Date.now(),
    assetType: input.assetType,
    platform: input.platform,
    title: `${safeName} — ${input.assetType.replace('_', ' ')}`,
    slogan: 'Built Local. Priced Fair. Delivered Fast.',
    caption: `${safeName} — ${input.offerDetails}\n\nPay cleanly via USD Cash, ZiG, EcoCash or InnBucks. Message us today to place your order!`,
    svgMarkup,
    palette: ['#092A1A', primary, accent, '#F7F7F0'],
    calendarItems: [
      { day: 'Day 1 (Mon)', format: 'Hero Offer Graphic', topic: `Launch ${safeName}: ${safeOffer.slice(0, 48)}` },
      { day: 'Day 2 (Tue)', format: 'Behind the Scenes', topic: 'Show quality sourcing, packaging & preparation' },
      { day: 'Day 3 (Wed)', format: 'Pricing Breakdown', topic: 'Clear USD & ZiG pricing + EcoCash convenience' },
      { day: 'Day 4 (Thu)', format: 'Customer Proof', topic: 'Share customer review or WhatsApp order screenshot' },
      { day: 'Day 5 (Fri)', format: 'Weekend Bundle', topic: 'Promote fast Friday/Saturday combo deal' },
      { day: 'Day 6 (Sat)', format: 'Status Flash Poll', topic: 'Ask customers which flavor/size they want next' },
      { day: 'Day 7 (Sun)', format: 'Pre-Order Call', topic: 'Open Monday morning delivery slots' },
    ],
  };
}

export function generateOfflineDocument(input: {
  docType: string;
  businessName: string;
  recipientOrPartner: string;
  location: string;
  currency: string;
  details: string;
}) {
  const biz = input.businessName || 'Vusani Enterprise';
  const rec = input.recipientOrPartner || 'Valued Partner / Client';
  const loc = input.location || 'Harare, Zimbabwe';
  const cur = input.currency || 'USD';
  const today = new Date().toISOString().slice(0, 10);
  const label = input.docType.replace('_', ' ').toUpperCase();
  const requiresLegalReview = ['agreement', 'memorandum'].includes(input.docType);

  const content = `${label}
Date: ${today}
Location: ${loc}
Issued By: ${biz}
Addressed To: ${rec}

1. PURPOSE & EXECUTIVE OVERVIEW
${biz} presents this ${label.toLowerCase()} to ${rec} outlining the proposed deliverables, commercial terms (${cur}), and execution timeline.

2. SCOPE OF WORK / DETAILS
${input.details}

3. COMMERCIAL TERMS & SETTLEMENT (${cur})
• Settlement accepted in ${cur} (or prevailing ZiG equivalent), EcoCash, InnBucks, or Bank Transfer.
• Standard terms: 50% deposit upon confirmation, 50% upon delivery/sign-off.
• ZIMRA-ready receipt or formal tax invoice issued upon payment.

4. TIMELINE & RESPONSIBILITIES
Both parties commit to clear communication, timely inspection upon delivery, and mutual protection of confidential commercial terms.

${requiresLegalReview ? 'NOTICE: This structured template should be reviewed by a qualified legal practitioner prior to binding signature.\n\n' : ''}Signed for ${biz}: ______________________   Date: __________
Signed for ${rec}: ______________________   Date: __________`;

  return {
    id: -Date.now(),
    docType: input.docType,
    title: `${biz} — ${label}`,
    content,
    requiresLegalReview,
    createdAt: new Date().toISOString(),
  };
}

export function generateOfflineAiReply(
  message: string,
  mode: 'business' | 'market_educator',
  context?: { businessName?: string; industry?: string; location?: string }
): string {
  const q = message.toLowerCase();
  const biz = context?.businessName || 'your venture';

  if (mode === 'market_educator') {
    if (q.includes('risk') || q.includes('stop') || q.includes('lot')) {
      return `Risk Management Principle (Educational Only):\n\n1. Never risk more than 1%–2% of your $10,000 virtual equity on a single setup ($100–$200 max loss).\n2. Always place your Stop-Loss BEFORE clicking Buy or Sell — never move your Stop-Loss further away when a trade goes against you.\n3. Aim for at least a 1:2 Risk-to-Reward ratio so one winning trade covers two small controlled losses.\n\nPractice sizing your next position using the 1% Eq / 2% Eq buttons in the Execution Desk above.`;
    }
    return `Market Education Breakdown (Offline Study Mode):\n\n1. Structure First: Check the 15m and 1h chart candles against the EMA9 and SMA20 trend before planning an entry.\n2. Patience & Journal: Write your exact entry thesis in the Trade Journal box so you don't trade emotionally.\n3. Zimbabwe Perspective: Just like hedging USD vs ZAR/ZiG exposure in business, trading is about protecting capital first and compounding consistent setups over time.\n\nNote: Vusani Market Hub is 100% educational virtual practice — no real money at risk.`;
  }

  if (q.includes('pbc') || q.includes('zimra') || q.includes('register')) {
    return `Zimbabwe Registration Roadmap for ${biz}:\n\n1. Name Search (DCIP): Submit up to 4 name options and secure your CV4 reservation.\n2. Incorporation (PBC or Pvt Ltd): For most solo founders or small partnerships, a Private Business Corporation (PBC) is faster and lower cost.\n3. ZIMRA Registration: Register for a Business Partner Number (BPN) and work toward an ITF263 Tax Clearance Certificate to unlock corporate & NGO tenders.\n4. Separate Banking: Open a business EcoCash Merchant / InnBucks line and commercial bank account so personal cash never mixes with working capital.\n\nTip: Check off each step inside Studios > Zim Registration to save your reference numbers offline.`;
  }

  if (q.includes('price') || q.includes('zig') || q.includes('unit') || q.includes('cost')) {
    return `Smart Pricing Formula (USD & ZiG) for ${biz}:\n\n1. Add direct stock cost + kombi/transport + packaging.\n2. Add your desired net profit per unit.\n3. Divide by (1 - 0.02) to protect against ~2% EcoCash/mobile money cash-out fees.\n4. Convert to ZiG at the day's realistic replacement rate so you can always restock.\n\nOpen Studios > Finance & Invoices > Smart Price Calculator to compute the exact USD & ZiG price in seconds.`;
  }

  if (q.includes('whatsapp') || q.includes('customer') || q.includes('marketing')) {
    return `30-Day WhatsApp & Local Growth Playbook for ${biz}:\n\n1. WhatsApp Catalog First: Upload crisp product photos with clear USD pricing and "Order on WhatsApp" calls to action.\n2. Daily 08:00 & 17:00 Status Rhythm: Post 1 product benefit, 1 customer proof screenshot, and 1 urgent batch cut-off.\n3. Vusani Marketplace + Referrals: Publish your listing with your EcoCash number and reward repeat buyers who refer 2 friends.\n\nTip: Create matching flyers & a 7-day calendar offline inside Studios > Design Studio.`;
  }

  return `Strategic Action Plan for ${biz} (${context?.location || 'Zimbabwe'}):\n\n1. Separate Cashflow Today: Log every sale and expense in Studios > Finance (works 100% without mobile data and syncs when online).\n2. Protect Margins: Account for transport, packaging, and EcoCash fees in both USD and ZiG using the Smart Price Calculator.\n3. Formalize & Plan: Draft your 13-section Business Plan in Studios > Business Plan using a Zimbabwe template and track your DCIP/PBC/ZIMRA steps in Zim Registration.\n\nAsk me a specific question about pricing, ZIMRA/PBC, WhatsApp sales, or competitive strategy anytime!`;
}
