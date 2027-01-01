import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  BriefcaseBusiness,
  Calculator,
  Calendar,
  FileText,
  MessageSquare,
  Palette,
  Phone,
  Plus,
  Search as SearchIcon,
  Store,
  TrendingUp,
  User,
  Users,
  Video,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { setAppMode } from '../lib/appMode.ts';
import { getFirstName } from '../lib/displayName.ts';
import { type RoomId, useRoleRooms } from '../lib/rooms.ts';
import { FEATURE_FLAGS } from '../lib/featureFlags.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { getTapOrigin } from '../lib/motion.ts';
import { AppIcon } from './AppIcon.tsx';
import { ModeSwitch } from './ModeSwitch.tsx';
import { BouncingAIBall } from './BouncingAIBall.tsx';
import { AddProductSheet } from './AddProductSheet.tsx';
import { Card } from './DesignSystem.tsx';
import { MaskRise, NumberCountUp, ScrollReveal } from './MotionPrimitives.tsx';

type SellerFilter = 'all' | 'business' | 'earn' | 'community';

interface SellerToolDoor {
  id: string;
  label: string;
  subtitle?: string;
  path: string;
  group: 'business' | 'grow';
  filter: Exclude<SellerFilter, 'all'>;
  icon: React.ComponentType<{ className?: string }>;
  flagEnabled?: boolean;
  roomId?: RoomId;
  dashboardCore?: boolean;
}

const SELLER_DOORS: SellerToolDoor[] = [
  // Core Seller dashboard items (always visible)
  { id: 'my-shop', label: 'My Shop', subtitle: 'Products & orders', path: '/market', group: 'business', filter: 'business', icon: Store, dashboardCore: true },
  { id: 'mukando', label: 'Mukando', subtitle: 'Groups & wallet', path: '/ecosystem', group: 'business', filter: 'earn', icon: Users, dashboardCore: true },
  { id: 'price-calc', label: 'Price Calculator', subtitle: 'USD / ZiG margin', path: '/studios?tool=finance&sub=calculator', group: 'business', filter: 'business', icon: Calculator, dashboardCore: true },
  { id: 'me', label: 'Me', subtitle: 'Rooms & account', path: '/me', group: 'business', filter: 'business', icon: User, dashboardCore: true },
  // Hidden to Me > Rooms by default (shown when activated)
  { id: 'ai-partner', label: 'AI Partner', subtitle: 'Business chat', path: '/ai', group: 'business', filter: 'business', icon: MessageSquare, roomId: 'ai_partner' },
  { id: 'call-vusani', label: 'Call Vusani', subtitle: 'Voice helper', path: '/call', group: 'business', filter: 'business', icon: Phone, roomId: 'call_vusani' },
  { id: 'invoice-maker', label: 'Invoice Maker', subtitle: 'PDF receipts', path: '/studios?tool=finance&sub=invoices', group: 'business', filter: 'business', icon: FileText, roomId: 'finance' },
  { id: 'studios', label: 'Studios', subtitle: 'Plans & design', path: '/studios', group: 'business', filter: 'business', icon: Palette, roomId: 'business_studios' },
  { id: 'planner', label: 'Planner', subtitle: 'Tasks & delivery', path: '/planner', group: 'business', filter: 'business', icon: Calendar, roomId: 'planner' },
  { id: 'jobs', label: 'Jobs Board', subtitle: 'Hire / find work', path: '/jobs', group: 'grow', filter: 'earn', icon: BriefcaseBusiness, roomId: 'business_studios' },
  { id: 'tutorials', label: 'Tutorials', subtitle: 'Learn & earn XP', path: '/tutorials', group: 'grow', filter: 'business', icon: BookOpen, roomId: 'academy' },
  { id: 'markets', label: 'Markets', subtitle: 'Price charts', path: '/markets', group: 'grow', filter: 'earn', icon: TrendingUp, flagEnabled: FEATURE_FLAGS.MARKETS_ENABLED, roomId: 'business_studios' },
  { id: 'community', label: 'Community', subtitle: 'Reels & creators', path: '/reels', group: 'grow', filter: 'community', icon: Video, roomId: 'reels' },
];

const CHIPS: Array<{ id: SellerFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'business', label: 'Business' },
  { id: 'earn', label: 'Earn' },
  { id: 'community', label: 'Community' },
];

function getGreeting(date: Date): string {
  const h = date.getHours();
  if (h >= 5 && h < 12) return 'Good morning';
  if (h >= 12 && h < 17) return 'Good afternoon';
  if (h >= 17 && h < 22) return 'Good evening';
  return 'Good night';
}

export const SellerHome: React.FC = () => {
  const { profile } = useAuth();
  const { theme: c, isDark } = useTheme();
  const navigate = useNavigate();
  const { isActive: isRoomActive } = useRoleRooms();
  const showAiPartner = isRoomActive('ai_partner');

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SellerFilter>('all');
  const [addOpen, setAddOpen] = useState(false);
  const [addOrigin, setAddOrigin] = useState('50% 60%');
  const [todaySalesUsd, setTodaySalesUsd] = useState(0);
  const [newOrdersCount, setNewOrdersCount] = useState(0);

  const loadStats = useCallback(async () => {
    try {
      const res = await apiFetch<{
        sellerStats?: { todaySalesUsd?: number; pendingPrepareCount?: number };
      }>('/api/marketplace');
      setTodaySalesUsd(Number(res?.sellerStats?.todaySalesUsd || 0));
      setNewOrdersCount(Number(res?.sellerStats?.pendingPrepareCount || 0));
    } catch {
      // keep 0 cleanly when offline or guest
    }
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const firstName = useMemo(() => getFirstName(profile, 'Founder'), [profile]);

  const greeting = useMemo(() => getGreeting(new Date()), []);
  const subtleBorder = 'var(--border)';

  const visibleDoors = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SELLER_DOORS.filter((d) => d.flagEnabled !== false)
      .filter((d) => {
        if (d.dashboardCore) return true;
        if (d.roomId) return isRoomActive(d.roomId);
        return true;
      })
      .filter((d) => (filter === 'all' ? true : d.filter === filter))
      .filter((d) => {
        if (!q) return true;
        return (
          d.label.toLowerCase().includes(q) ||
          (d.subtitle || '').toLowerCase().includes(q)
        );
      });
  }, [filter, query, isRoomActive]);

  const businessDoors = visibleDoors.filter((d) => d.group === 'business');
  const growDoors = visibleDoors.filter((d) => d.group === 'grow');

  return (
    <div className="w-full max-w-4xl mx-auto px-0.5 sm:px-2 pt-1 pb-10 space-y-6 min-w-0">
      {/* 1. Top row: [Buying | Selling] switch + Profile initial */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <AppIcon size={30} />
          <ModeSwitch mode="selling" onChange={setAppMode} compact />
        </div>
        <button
          type="button"
          onClick={() => navigate('/me')}
          aria-label="Open Me page"
          className="w-10 h-10 rounded-full flex items-center justify-center font-bold text-[14px] cursor-pointer shrink-0"
          style={{ backgroundColor: 'var(--vusani-stone)', color: c.text }}
        >
          {firstName.slice(0, 1).toUpperCase()}
        </button>
      </div>

      {/* 2. Greeting + AI Partner orb */}
      <div className="flex items-center justify-between gap-4 pt-1">
        <div className="min-w-0 flex-1">
          <p className="text-[15px]" style={{ color: c.grey }}>
            {greeting}, {firstName}
          </p>
          <h1
            className="mt-0.5 text-[28px] leading-[1.12] font-bold tracking-[-0.03em]"
            style={{ color: c.text }}
          >
            <MaskRise>Business dashboard</MaskRise>
          </h1>
        </div>
        {showAiPartner && (
          <div className="shrink-0">
            <BouncingAIBall
              size={84}
              label="Open AI Partner"
              onPress={() => {
                triggerHaptic('light');
                navigate('/ai');
              }}
            />
          </div>
        )}
      </div>

      {/* 3. Plain KPI readout (no card, no borders) */}
      <div className="flex flex-wrap items-center justify-between gap-4 py-1">
        <div className="flex items-center gap-8 min-w-0">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Sales today
            </p>
            <p className="text-[28px] font-bold tracking-[-0.03em] mt-0.5" style={{ color: c.text }}>
              <NumberCountUp value={todaySalesUsd} prefix="$" decimals={0} />
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/market?tab=orders')}
            className="text-left cursor-pointer group"
          >
            <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              New orders
            </p>
            <p className="text-[28px] font-bold tracking-[-0.03em] mt-0.5 group-hover:opacity-80 transition-opacity" style={{ color: c.primary }}>
              <NumberCountUp value={newOrdersCount} />
            </p>
          </button>
        </div>

        <button
          type="button"
          onClick={(e) => {
            triggerHaptic('light');
            setAddOrigin(getTapOrigin(e.currentTarget));
            setAddOpen(true);
          }}
          className="h-11 px-5 rounded-[12px] text-[15px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-[0.98] transition-transform"
          style={{ backgroundColor: c.primary, color: c.onPrimary }}
        >
          <Plus className="w-4 h-4" />
          Add Product
        </button>
      </div>

      {/* 4. Fill-only search bar (no border) */}
      <div
        className="flex items-center gap-2.5 rounded-[10px] px-3.5 h-[44px]"
        style={{ backgroundColor: 'var(--vusani-stone)' }}
      >
        <SearchIcon className="w-4 h-4 shrink-0 opacity-55" style={{ color: c.text }} />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search tools or products"
          aria-label="Search seller tools and products"
          className="flex-1 min-w-0 bg-transparent text-[15px] outline-none placeholder:opacity-55"
          style={{ color: c.text }}
        />
      </div>

      {/* 5. Open AI Partner primary CTA (hidden in Seller Rooms unless activated) */}
      {showAiPartner && (
        <div>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              navigate('/ai');
            }}
            className="w-full sm:w-auto min-w-[210px] h-[48px] px-6 rounded-[12px] text-[16px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-transform"
            style={{ backgroundColor: c.primary, color: c.onPrimary }}
          >
            <span>Open AI Partner</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 6. Segmented filter: All | Business | Earn | Community */}
      <div
        className="grid grid-cols-4 gap-1 p-1 rounded-[10px]"
        style={{ backgroundColor: 'var(--vusani-stone)' }}
      >
        {CHIPS.map((item) => {
          const active = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setFilter(item.id);
              }}
              aria-pressed={active}
              className="h-8 rounded-[8px] text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors"
              style={
                active
                  ? { backgroundColor: c.card, color: c.text }
                  : { backgroundColor: 'transparent', color: c.grey }
              }
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* 7. Business Tools — Apple inset grouped list */}
      {businessDoors.length > 0 && (
        <ScrollReveal>
          <section className="space-y-2">
            <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Business Tools
            </p>
            <div className="space-y-1">
              {businessDoors.map((door) => {
                const Icon = door.icon;
                return (
                  <button
                    key={door.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      navigate(door.path);
                    }}
                    className="w-full py-3 text-left flex items-center justify-between gap-3 cursor-pointer hover:opacity-75 transition-opacity min-w-0"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="shrink-0" style={{ color: c.primary }}>
                        <Icon className="w-[18px] h-[18px]" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[17px] leading-[22px] font-medium truncate" style={{ color: c.text }}>
                          {door.label}
                        </p>
                        {door.subtitle && (
                          <p className="text-[14px] truncate" style={{ color: c.grey }}>
                            {door.subtitle}
                          </p>
                        )}
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 shrink-0 opacity-35" style={{ color: c.text }} />
                  </button>
                );
              })}
            </div>
          </section>
        </ScrollReveal>
      )}

      {/* 8. More Tools — Apple inset grouped list */}
      {growDoors.length > 0 && (
        <ScrollReveal delayMs={60}>
          <section className="space-y-2">
            <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              More Tools
            </p>
            <div className="space-y-1">
              {growDoors.map((door) => {
                const Icon = door.icon;
                return (
                  <button
                    key={door.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      navigate(door.path);
                    }}
                    className="w-full py-3 text-left flex items-center justify-between gap-3 cursor-pointer hover:opacity-75 transition-opacity min-w-0"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="shrink-0" style={{ color: c.primary }}>
                        <Icon className="w-[18px] h-[18px]" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[17px] leading-[22px] font-medium truncate" style={{ color: c.text }}>
                          {door.label}
                        </p>
                        {door.subtitle && (
                          <p className="text-[14px] truncate" style={{ color: c.grey }}>
                            {door.subtitle}
                          </p>
                        )}
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 shrink-0 opacity-35" style={{ color: c.text }} />
                  </button>
                );
              })}
            </div>
          </section>
        </ScrollReveal>
      )}

      {visibleDoors.length === 0 && (
        <div className="py-4 px-1 flex items-center gap-3">
          <p className="text-[15px]" style={{ color: c.grey }}>
            No matching tools.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setFilter('all');
            }}
            className="text-[15px] font-medium cursor-pointer"
            style={{ color: c.primary }}
          >
            Reset search
          </button>
        </div>
      )}

      {/* Quick Sell Product sheet directly from Seller Home */}
      <AddProductSheet
        open={addOpen}
        origin={addOrigin}
        onClose={() => setAddOpen(false)}
        onSaved={() => {
          void loadStats();
        }}
      />
    </div>
  );
};

export default SellerHome;
