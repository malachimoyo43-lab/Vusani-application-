import { useEffect, useState } from 'react';
import { type AppMode, getAppMode, subscribeAppMode } from './appMode.ts';
import { isRemoved } from './v01-scope.ts';

export type VusaniRole = 'buyer' | 'seller';

export type RoomId =
  // Role-specific hidden rooms
  | 'reels'
  | 'ai_partner'
  | 'call_vusani'
  // Shared HIDE_TO_ROOM: Studio
  | 'business_studios'
  | 'reel_factory'
  | 'documents'
  | 'academy'
  | 'finance'
  | 'idea_lab'
  | 'business_plan'
  // Shared HIDE_TO_ROOM: Pricing
  | 'pricing'
  // Shared HIDE_TO_ROOM: Mukando extra tabs
  | 'credits'
  | 'price_checker'
  | 'loan_helper'
  | 'mentors'
  | 'emergency_fund'
  // Shared HIDE_TO_ROOM: Planner
  | 'planner';

export type BottomNavId =
  | 'marketplace'
  | 'mukando'
  | 'jobs'
  | 'me'
  | 'home'
  | 'my_shop';

export type DashboardItemId = 'my_shop' | 'mukando' | 'price_calculator' | 'me';

export type MukandoTabId = 'mukando_group' | 'wallet';

export interface RoomDefinition {
  id: RoomId;
  label: string;
  group: 'Role' | 'Studio' | 'Pricing' | 'Mukando' | 'Planner';
  path: string;
}

export interface RoleLayout {
  role: VusaniRole;
  hidden: RoomId[];
  bottom: BottomNavId[];
  dashboard?: DashboardItemId[];
  mukandoTabs: MukandoTabId[];
}

export const ROOMS_STORAGE_KEY = 'vusani_rooms_v2';

export const HIDE_TO_ROOM: RoomId[] = [
  // Studio
  'business_studios',
  'reel_factory',
  'documents',
  'academy',
  'finance',
  'idea_lab',
  'business_plan',
  // Pricing
  'pricing',
  // Mukando extra tabs
  'credits',
  'price_checker',
  'loan_helper',
  'mentors',
  'emergency_fund',
  // Planner
  'planner',
];

export const ROOM_DEFINITIONS: Record<RoomId, RoomDefinition> = {
  reels: { id: 'reels', label: 'Reels', group: 'Role', path: '/reels' },
  ai_partner: { id: 'ai_partner', label: 'AI Partner', group: 'Role', path: '/ai' },
  call_vusani: { id: 'call_vusani', label: 'Call Vusani', group: 'Role', path: '/call' },

  business_studios: { id: 'business_studios', label: 'Business Studios', group: 'Studio', path: '/studios' },
  reel_factory: { id: 'reel_factory', label: 'Reel Factory', group: 'Studio', path: '/studios?tool=reel-factory' },
  documents: { id: 'documents', label: 'Documents', group: 'Studio', path: '/studios?tool=documents' },
  academy: { id: 'academy', label: 'Academy', group: 'Studio', path: '/studios?tool=academy' },
  finance: { id: 'finance', label: 'Finance', group: 'Studio', path: '/studios?tool=finance' },
  idea_lab: { id: 'idea_lab', label: 'Idea Lab', group: 'Studio', path: '/studios?tool=ideas' },
  business_plan: { id: 'business_plan', label: 'Business Plan', group: 'Studio', path: '/studios?tool=planner' },

  pricing: { id: 'pricing', label: 'Pricing', group: 'Pricing', path: '/studios?tool=finance&sub=calculator' },

  credits: { id: 'credits', label: 'Credits', group: 'Mukando', path: '/ecosystem?tab=credits' },
  price_checker: { id: 'price_checker', label: 'Price Checker', group: 'Mukando', path: '/ecosystem?tab=prices' },
  loan_helper: { id: 'loan_helper', label: 'Loan Helper', group: 'Mukando', path: '/ecosystem?tab=loan' },
  mentors: { id: 'mentors', label: 'Mentors', group: 'Mukando', path: '/ecosystem?tab=mentors' },
  emergency_fund: { id: 'emergency_fund', label: 'Emergency Fund', group: 'Mukando', path: '/ecosystem?tab=emergency' },

  planner: { id: 'planner', label: 'Planner', group: 'Planner', path: '/planner' },
};

export const ROLE_DEFAULT_HIDDEN: Record<VusaniRole, RoomId[]> = {
  buyer: [...HIDE_TO_ROOM, 'reels'],
  seller: [...HIDE_TO_ROOM, 'ai_partner', 'call_vusani'],
};

export const ROLE_BOTTOM_TABS: Record<VusaniRole, BottomNavId[]> = {
  buyer: ['marketplace', 'mukando', 'jobs', 'me'],
  seller: ['home', 'my_shop', 'mukando', 'me'],
};

export const SELLER_DASHBOARD_ITEMS: DashboardItemId[] = [
  'my_shop',
  'mukando',
  'price_calculator',
  'me',
];

export const MUKANDO_DEFAULT_TABS: MukandoTabId[] = ['mukando_group', 'wallet'];

type RoomOverrides = Record<VusaniRole, Partial<Record<RoomId, boolean>>>;

const listeners = new Set<() => void>();

export function modeToRole(mode: AppMode): VusaniRole {
  return mode === 'selling' ? 'seller' : 'buyer';
}

function isValidRoomId(value: string): value is RoomId {
  return value in ROOM_DEFINITIONS;
}

function readOverrides(): RoomOverrides {
  if (typeof window === 'undefined') return { buyer: {}, seller: {} };
  try {
    const raw = window.localStorage.getItem(ROOMS_STORAGE_KEY);
    if (!raw) return { buyer: {}, seller: {} };
    const parsed = JSON.parse(raw) as Partial<RoomOverrides>;
    const clean = (input: unknown): Partial<Record<RoomId, boolean>> => {
      const out: Partial<Record<RoomId, boolean>> = {};
      if (!input || typeof input !== 'object') return out;
      for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
        if (isValidRoomId(key) && typeof val === 'boolean') {
          out[key] = val;
        }
      }
      return out;
    };
    return {
      buyer: clean(parsed?.buyer),
      seller: clean(parsed?.seller),
    };
  } catch {
    return { buyer: {}, seller: {} };
  }
}

function writeOverrides(next: RoomOverrides): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ROOMS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

function resolveCurrentRole(role?: VusaniRole): VusaniRole {
  if (role === 'buyer' || role === 'seller') return role;
  return modeToRole(getAppMode());
}

const ROOM_TO_V01_FLAG: Partial<Record<RoomId, string>> = {
  reel_factory: 'reelFactoryAiGeneration',
  price_checker: 'priceChecker',
  loan_helper: 'loanHelper',
  emergency_fund: 'emergencyFund',
  credits: 'creditsRoom',
  mentors: 'mentors',
};

export function isV01RemovedRoom(room: RoomId): boolean {
  const flag = ROOM_TO_V01_FLAG[room];
  return flag ? isRemoved(flag) : false;
}

export function isRoomActive(room: RoomId, role?: VusaniRole): boolean {
  if (isV01RemovedRoom(room)) return false;
  const targetRole = resolveCurrentRole(role);
  const overrides = readOverrides();
  const explicit = overrides[targetRole]?.[room];
  if (typeof explicit === 'boolean') return explicit;
  return !ROLE_DEFAULT_HIDDEN[targetRole].includes(room);
}

/**
 * Applies Vusani visibility rules (nothing deleted; hidden features live in Me > Rooms):
 * - Always hides HIDE_TO_ROOM by default
 * - buyer: hides "reels", bottom ["marketplace", "mukando", "jobs", "me"]
 * - seller: hides "ai_partner" and "call_vusani", bottom ["home", "my_shop", "mukando", "me"],
 *   dashboard ["my_shop", "mukando", "price_calculator", "me"]
 * - mukando tabs (both roles): ["mukando_group", "wallet"]
 */
export function applyRole(role: VusaniRole): RoleLayout {
  const safeRole: VusaniRole = role === 'seller' ? 'seller' : 'buyer';
  const overrides = readOverrides();
  const allRooms = Object.keys(ROOM_DEFINITIONS) as RoomId[];
  const hidden = allRooms.filter((room) => {
    if (isV01RemovedRoom(room)) return true;
    const explicit = overrides[safeRole]?.[room];
    if (typeof explicit === 'boolean') return !explicit;
    return ROLE_DEFAULT_HIDDEN[safeRole].includes(room);
  });
  return {
    role: safeRole,
    hidden,
    bottom: [...ROLE_BOTTOM_TABS[safeRole]],
    ...(safeRole === 'seller' ? { dashboard: [...SELLER_DASHBOARD_ITEMS] } : {}),
    mukandoTabs: [...MUKANDO_DEFAULT_TABS],
  };
}

export function setRoomActive(room: RoomId, active: boolean, role?: VusaniRole): void {
  const targetRole = resolveCurrentRole(role);
  const current = readOverrides();
  const next: RoomOverrides = {
    buyer: { ...current.buyer },
    seller: { ...current.seller },
  };
  next[targetRole][room] = Boolean(active);
  writeOverrides(next);
}

export function toggleRoom(room: RoomId, role?: VusaniRole): boolean {
  const targetRole = resolveCurrentRole(role);
  const nextActive = !isRoomActive(room, targetRole);
  setRoomActive(room, nextActive, targetRole);
  return nextActive;
}

export function resetRoleRooms(role?: VusaniRole): void {
  if (!role) {
    writeOverrides({ buyer: {}, seller: {} });
    return;
  }
  const current = readOverrides();
  writeOverrides({
    buyer: role === 'buyer' ? {} : { ...current.buyer },
    seller: role === 'seller' ? {} : { ...current.seller },
  });
}

export function getRoleRooms(role?: VusaniRole): RoomDefinition[] {
  const targetRole = resolveCurrentRole(role);
  return ROLE_DEFAULT_HIDDEN[targetRole]
    .filter((id) => !isV01RemovedRoom(id))
    .map((id) => ROOM_DEFINITIONS[id]);
}

export function subscribeRooms(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function useRoleRooms(): {
  role: VusaniRole;
  layout: RoleLayout;
  isActive: (room: RoomId) => boolean;
  setActive: (room: RoomId, active: boolean) => void;
  toggle: (room: RoomId) => boolean;
} {
  const [role, setRole] = useState<VusaniRole>(() => modeToRole(getAppMode()));
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const unsubMode = subscribeAppMode((mode) => {
      setRole(modeToRole(mode));
    });
    const unsubRooms = subscribeRooms(() => {
      setVersion((v) => v + 1);
    });
    return () => {
      unsubMode();
      unsubRooms();
    };
  }, []);

  void version;
  const layout = applyRole(role);

  return {
    role,
    layout,
    isActive: (room: RoomId) => !layout.hidden.includes(room),
    setActive: (room: RoomId, active: boolean) => setRoomActive(room, active, role),
    toggle: (room: RoomId) => toggleRoom(room, role),
  };
}
