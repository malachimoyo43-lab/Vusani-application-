import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  Bookmark,
  BookOpen,
  Briefcase,
  BriefcaseBusiness,
  Calculator,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Coins,
  Compass,
  FileText,
  GraduationCap,
  HelpCircle,
  Lightbulb,
  LogOut,
  MessageSquare,
  Package,
  Palette,
  Phone,
  PiggyBank,
  Search,
  Settings,
  Store,
  Tag,
  Users,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { useAppMode } from '../lib/appMode.ts';
import { getRoleRooms, type RoomDefinition, type RoomId, useRoleRooms } from '../lib/rooms.ts';
import { getAiCreditsState } from '../lib/aiCredits.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { Card } from '../components/DesignSystem.tsx';
import { GuestGateSheet } from '../components/GuestGateSheet.tsx';
import { MaskRise, ScrollReveal } from '../components/MotionPrimitives.tsx';

const THEME_SWATCHES = [
  { id: 'ink', label: 'Ink & Clay', hex: '#1C1917', preset: 'Ink & Clay', dark: false },
  { id: 'purple', label: 'Purple', hex: '#6D28D9', preset: 'Royal Purple', dark: false },
  { id: 'blue', label: 'Blue', hex: '#0369A1', preset: 'Ocean Blue', dark: false },
  { id: 'amber', label: 'Amber', hex: '#B45309', preset: 'Sunset Amber', dark: false },
  { id: 'black', label: 'Black', hex: '#141210', preset: 'Dark', dark: true },
] as const;

type RoomGroupKey = 'create' | 'money' | 'plan_learn';

const ROOM_GROUPS: { key: RoomGroupKey; label: string; ids: RoomId[] }[] = [
  {
    key: 'create',
    label: 'Create',
    ids: ['business_studios', 'documents', 'idea_lab', 'reels', 'ai_partner'],
  },
  {
    key: 'money',
    label: 'Money',
    ids: ['finance', 'pricing'],
  },
  {
    key: 'plan_learn',
    label: 'Plan & Learn',
    ids: ['business_plan', 'academy', 'planner', 'call_vusani'],
  },
];

const ROOM_DESCRIPTIONS: Record<RoomId, string> = {
  business_studios: 'All your business creation and planning tools in one place.',
  reel_factory: 'Turn photos and scripts into short product videos.',
  documents: 'Create clean invoices, quotes, and business letters.',
  idea_lab: 'Test and shape new business ideas quickly.',
  reels: 'Watch and share short community and seller videos.',
  ai_partner: 'Chat through business questions and next steps.',
  finance: 'Track sales, costs, and daily business profit.',
  pricing: 'Calculate fair selling prices and profit margins.',
  price_checker: 'Compare everyday market prices before buying or selling.',
  credits: 'View your balance and credit activity.',
  loan_helper: 'Estimate loan repayments and plan safely.',
  emergency_fund: 'Set aside backup cash for unexpected costs.',
  business_plan: 'Build a clear step-by-step plan for your business.',
  academy: 'Short practical lessons to grow your skills.',
  mentors: 'Connect with experienced guides and founder support.',
  planner: 'Organize daily tasks, goals, and reminders.',
  call_vusani: 'Talk hands-free with your voice business assistant.',
};

interface RoomRowProps {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  right?: string;
  onPress: () => void;
  danger?: boolean;
}

const RoomRow: React.FC<RoomRowProps> = ({ icon: Icon, title, right, onPress, danger }) => {
  const { theme: c } = useTheme();
  return (
    <button
      type="button"
      onClick={() => {
        triggerHaptic('light');
        onPress();
      }}
      className="w-full min-h-[50px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:opacity-80 transition-opacity border-b last:border-b-0"
      style={{ borderColor: 'var(--border)' }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="shrink-0" style={{ color: danger ? '#DC2626' : c.primary }}>
          <Icon className="w-[19px] h-[19px]" />
        </span>
        <span
          className="text-[17px] leading-[22px] font-normal truncate"
          style={{ color: danger ? '#DC2626' : c.text }}
        >
          {title}
        </span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {right && (
          <span className="text-[15px] font-normal tabular-nums" style={{ color: c.grey }}>
            {right}
          </span>
        )}
        {!danger && <ChevronRight className="w-4 h-4 opacity-50" style={{ color: c.grey }} />}
      </div>
    </button>
  );
};

export const MeScreen: React.FC = () => {
  const navigate = useNavigate();
  const { profile, logout, notify } = useAuth();
  const { theme: c, isDark, name: themeName, setName, setDarkMode } = useTheme();
  const [mode, setMode] = useAppMode();
  const { role, isActive: isRoomActive, setActive: setRoomActive } = useRoleRooms();
  const [balance, setBalance] = useState(0);
  const [guestGateOpen, setGuestGateOpen] = useState(false);
  const [roomQuery, setRoomQuery] = useState('');
  const [openGroup, setOpenGroup] = useState<RoomGroupKey | null>(null);

  const roleRooms = useMemo(() => getRoleRooms(role), [role]);
  const normalizedQuery = roomQuery.trim().toLowerCase();

  const matchesQuery = (room: RoomDefinition) =>
    !normalizedQuery || room.label.toLowerCase().includes(normalizedQuery);

  const activatedRooms = useMemo(
    () => roleRooms.filter((room) => isRoomActive(room.id) && matchesQuery(room)),
    [roleRooms, isRoomActive, normalizedQuery]
  );

  const totalActivatedCount = useMemo(
    () => roleRooms.filter((room) => isRoomActive(room.id)).length,
    [roleRooms, isRoomActive]
  );

  const groupedAvailableRooms = useMemo(() => {
    const inactive = roleRooms.filter((room) => !isRoomActive(room.id) && matchesQuery(room));
    const byId = new Map<RoomId, RoomDefinition>(inactive.map((room) => [room.id, room]));
    const placed = new Set<RoomId>();

    const groups = ROOM_GROUPS.map((group) => {
      const items: RoomDefinition[] = [];
      for (const id of group.ids) {
        const room = byId.get(id);
        if (room) {
          items.push(room);
          placed.add(id);
        }
      }
      return { key: group.key, label: group.label, items };
    });

    // Safety net: any unexpected room ID falls into Plan & Learn
    for (const room of inactive) {
      if (!placed.has(room.id)) {
        groups[2].items.push(room);
      }
    }

    return groups;
  }, [roleRooms, isRoomActive, normalizedQuery]);

  const roomIcon = (id: RoomId) => {
    switch (id) {
      case 'reels':
        return Video;
      case 'call_vusani':
        return Phone;
      case 'ai_partner':
        return MessageSquare;
      case 'business_studios':
        return Palette;
      case 'reel_factory':
        return Clapperboard;
      case 'documents':
        return FileText;
      case 'academy':
        return GraduationCap;
      case 'finance':
      case 'pricing':
      case 'loan_helper':
        return Calculator;
      case 'idea_lab':
        return Lightbulb;
      case 'business_plan':
        return Briefcase;
      case 'credits':
        return Coins;
      case 'price_checker':
        return Tag;
      case 'mentors':
        return Compass;
      case 'emergency_fund':
        return PiggyBank;
      case 'planner':
        return Calendar;
    }
  };

  const credits = getAiCreditsState().balance;
  const subtleBorder = 'var(--border)';
  const displayName = profile?.displayName || profile?.email?.split('@')[0] || 'Vusani User';
  const initial = displayName.slice(0, 1).toUpperCase();

  useEffect(() => {
    let active = true;
    apiFetch<{ realBalanceUsd: number }>('/api/wallet')
      .then((data) => {
        if (active) setBalance(Number(data?.realBalanceUsd || 0));
      })
      .catch((err) => {
        if (!isBackendUnavailableError(err)) {
          // stay $0 cleanly for guests
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const balanceLabel = `$${balance.toFixed(balance % 1 === 0 ? 0 : 2)}`;

  const isGuest = Boolean(profile?.isGuest);

  const handleModeSwitch = () => {
    if (isGuest) {
      setGuestGateOpen(true);
      return;
    }
    const next = mode === 'selling' ? 'buying' : 'selling';
    triggerHaptic('medium');
    setMode(next);
    notify(next === 'selling' ? 'Switched to Selling mode' : 'Switched to Buying mode', 'info');
    navigate('/');
  };

  const renderRoomItem = (room: RoomDefinition, active: boolean) => (
    <div
      key={`${role}-${room.id}`}
      className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 border-b last:border-b-0"
      style={{ borderColor: 'var(--border)' }}
    >
      <button
        type="button"
        onClick={() => {
          triggerHaptic('light');
          navigate(room.path);
        }}
        className="flex items-start gap-3 min-w-0 flex-1 text-left cursor-pointer"
      >
        <div className="min-w-0 flex-1">
          <p className="text-[17px] leading-[22px] font-normal truncate" style={{ color: c.text }}>
            {room.label}
          </p>
          <p className="text-[15px] leading-[20px] mt-0.5" style={{ color: c.grey }}>
            {ROOM_DESCRIPTIONS[room.id]}
          </p>
        </div>
      </button>

      {active ? (
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              navigate(room.path);
            }}
            className="text-[15px] font-semibold cursor-pointer inline-flex items-center gap-0.5 min-h-[36px] px-1 hover:opacity-75"
            style={{ color: c.primary }}
          >
            <span>Open</span>
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label={`Remove ${room.label}`}
            title={`Remove ${room.label}`}
            onClick={() => {
              triggerHaptic('light');
              setRoomActive(room.id, false);
            }}
            className="w-8 h-8 flex items-center justify-center cursor-pointer transition-opacity hover:opacity-70"
            style={{ color: c.grey }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            setRoomActive(room.id, true);
          }}
          className="text-[15px] font-semibold cursor-pointer shrink-0 min-h-[36px] px-2 hover:opacity-75"
          style={{ color: c.primary }}
        >
          Add
        </button>
      )}
    </div>
  );

  return (
    <div className="max-w-2xl mx-auto px-0.5 sm:px-2 pt-1 pb-10 space-y-5">
      {/* 1. Open Profile Header (no unnecessary bordered box) */}
      <div className="flex items-center justify-between gap-3 py-2 border-b" style={{ borderColor: subtleBorder }}>
        <button
          type="button"
          onClick={() => navigate('/profile')}
          className="flex items-center gap-3.5 min-w-0 text-left cursor-pointer"
        >
          <div
            className="w-12 h-12 rounded-full flex items-center justify-center font-semibold text-[18px] shrink-0"
            style={{ backgroundColor: c.primary, color: c.onPrimary }}
          >
            {initial}
          </div>
          <div className="min-w-0">
            <h1 className="text-[20px] font-semibold tracking-[-0.02em] truncate" style={{ color: c.text }}>
              <MaskRise>{displayName}</MaskRise>
            </h1>
            <p className="text-[13px] truncate" style={{ color: c.grey }}>
              {profile?.isGuest ? 'Guest · Tap to create account' : `${profile?.xp ?? 0} XP · ${mode === 'selling' ? 'Selling' : 'Buying'} mode`}
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => navigate('/profile')}
          className="text-[13.5px] font-medium cursor-pointer shrink-0 hover:underline"
          style={{ color: c.primary }}
        >
          Profile
        </button>
      </div>

      {/* 2. Mode switch (signed-in users only) or clean Guest upgrade action */}
      {isGuest ? (
        <button
          type="button"
          onClick={() => setGuestGateOpen(true)}
          className="w-full h-[52px] px-5 rounded-2xl text-[14.5px] font-semibold flex items-center justify-between cursor-pointer active:scale-[0.99] transition-transform"
          style={{ backgroundColor: c.primary, color: c.onPrimary }}
        >
          <span>Create Account or Login</span>
          <ChevronRight className="w-[18px] h-[18px]" />
        </button>
      ) : (
        <button
          type="button"
          onClick={handleModeSwitch}
          className="w-full h-[52px] px-5 rounded-2xl text-[14.5px] font-semibold flex items-center justify-between cursor-pointer active:scale-[0.99] transition-transform"
          style={{ backgroundColor: c.primary, color: c.onPrimary }}
        >
          <span className="flex items-center gap-2.5">
            <ArrowLeftRight className="w-[18px] h-[18px]" />
            {mode === 'selling' ? 'Switch to Buying' : 'Switch to Selling'}
          </span>
          <span className="text-[12px] font-medium opacity-85">
            {mode === 'selling' ? 'Marketplace' : 'My Shop'}
          </span>
        </button>
      )}

      {/* 3. Theme Colour quick swatches */}
      <div
        className="py-3 border-b flex items-center justify-between gap-3"
        style={{ borderColor: subtleBorder }}
      >
        <span className="text-[14px] font-medium" style={{ color: c.text }}>
          Theme colour
        </span>
        <div className="flex items-center gap-2">
          {THEME_SWATCHES.map((sw) => {
            const active = sw.dark ? isDark : !isDark && themeName === sw.preset;
            return (
              <button
                key={sw.id}
                type="button"
                aria-label={`Set ${sw.label} theme`}
                onClick={() => {
                  triggerHaptic('light');
                  if (sw.dark) setDarkMode(true);
                  else {
                    setDarkMode(false);
                    setName(sw.preset);
                  }
                }}
                className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-95"
                style={{
                  backgroundColor: sw.hex,
                  borderWidth: active ? 2 : 1,
                  borderStyle: 'solid',
                  borderColor: active ? c.primary : subtleBorder,
                }}
              >
                {active && <Check className="w-3.5 h-3.5 text-white" strokeWidth={3} />}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. Business / Explore */}
      <ScrollReveal>
        <section className="space-y-1.5">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
            {isGuest ? 'Explore' : 'Business'}
          </p>
          <div>
            {!isGuest && (
              <RoomRow
                icon={Store}
                title="My Shop"
                right={mode === 'selling' ? 'Open' : 'Switch'}
                onPress={() => {
                  setMode('selling');
                  navigate('/market');
                }}
              />
            )}
            <RoomRow icon={BriefcaseBusiness} title="Jobs" onPress={() => navigate('/jobs')} />
            {!isGuest && isRoomActive('business_studios') && (
              <RoomRow
                icon={Palette}
                title="Studios"
                onPress={() => {
                  setMode('selling');
                  navigate('/studios');
                }}
              />
            )}
          </div>
        </section>
      </ScrollReveal>

      {/* 5. Money (Mukando + Wallet merged) */}
      <ScrollReveal delayMs={40}>
        <section className="space-y-1.5">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
            Money
          </p>
          <div>
            <RoomRow icon={Users} title="Mukando" onPress={() => navigate('/ecosystem')} />
            <RoomRow icon={Wallet} title="Wallet" right={balanceLabel} onPress={() => navigate('/ecosystem?tab=wallet')} />
            <RoomRow icon={Package} title="Orders" onPress={() => navigate('/market?tab=orders')} />
            {isRoomActive('reels') && (
              <RoomRow icon={Bookmark} title="Saved" onPress={() => navigate('/reels?saved=1')} />
            )}
          </div>
        </section>
      </ScrollReveal>

      {/* 5b. Rooms */}
      <ScrollReveal delayMs={60}>
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Rooms
            </p>
          </div>

          {/* Search input filtering rooms by name */}
          <div className="relative">
            <Search
              className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: c.grey }}
            />
            <input
              type="search"
              value={roomQuery}
              onChange={(e) => setRoomQuery(e.target.value)}
              placeholder="Search rooms..."
              aria-label="Search rooms"
              className="w-full h-11 pl-10 pr-9 rounded-[10px] text-[16px] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/35"
              style={{
                backgroundColor: 'var(--vusani-stone)',
                borderWidth: 0,
                color: c.text,
              }}
            />
            {roomQuery && (
              <button
                type="button"
                aria-label="Clear room search"
                onClick={() => setRoomQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center cursor-pointer"
                style={{ color: c.grey }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Your Rooms (activated only) */}
          <div className="space-y-1.5">
            <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Your Rooms
            </p>
            {activatedRooms.length > 0 ? (
              <div>
                {activatedRooms.map((room) => renderRoomItem(room, true))}
              </div>
            ) : (
              <p className="py-1 text-[15px]" style={{ color: c.grey }}>
                {totalActivatedCount === 0
                  ? 'No rooms added yet. Open a group below to add one.'
                  : 'No matching rooms in Your Rooms.'}
              </p>
            )}
          </div>

          {/* Remaining rooms grouped into collapsible accordions (only one open at a time, all closed by default) */}
          <div className="space-y-1.5">
            {groupedAvailableRooms.map((group) => {
              if (group.items.length === 0) return null;
              const isOpen = normalizedQuery ? true : openGroup === group.key;
              return (
                <div key={group.key}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => {
                      triggerHaptic('light');
                      if (normalizedQuery) return;
                      setOpenGroup((prev) => (prev === group.key ? null : group.key));
                    }}
                    className="w-full min-h-[50px] py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:opacity-80 transition-opacity"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[17px] leading-[22px] font-medium truncate" style={{ color: c.text }}>
                        {group.label}
                      </span>
                      <span className="text-[15px] tabular-nums" style={{ color: c.grey }}>
                        {group.items.length}
                      </span>
                    </div>
                    <ChevronDown
                      className="w-4 h-4 shrink-0 transition-transform duration-150"
                      style={{
                        color: c.grey,
                        transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                      }}
                    />
                  </button>
                  {isOpen && (
                    <div>
                      {group.items.map((room) => renderRoomItem(room, false))}
                    </div>
                  )}
                </div>
              );
            })}

            {normalizedQuery &&
              activatedRooms.length === 0 &&
              groupedAvailableRooms.every((g) => g.items.length === 0) && (
                <p className="py-1 text-[15px]" style={{ color: c.grey }}>
                  No rooms match &ldquo;{roomQuery.trim()}&rdquo;.
                </p>
              )}
          </div>
        </section>
      </ScrollReveal>

      {/* 6. Learning and tools */}
      <ScrollReveal delayMs={80}>
        <section className="space-y-1.5">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
            Learning and tools
          </p>
          <div>
            {isRoomActive('ai_partner') && (
              <RoomRow icon={MessageSquare} title="AI Partner" onPress={() => navigate('/ai')} />
            )}
            <RoomRow icon={GraduationCap} title="Academy" onPress={() => navigate('/studios?tool=academy')} />
            {isRoomActive('planner') && (
              <RoomRow icon={Calendar} title="Planner" onPress={() => navigate('/planner')} />
            )}
            {isRoomActive('reels') && (
              <RoomRow icon={Video} title="Community" onPress={() => navigate('/reels')} />
            )}
          </div>
        </section>
      </ScrollReveal>

      {/* 7. Account */}
      <ScrollReveal delayMs={100}>
        <section className="space-y-1.5">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
            Account
          </p>
          <div>
            <RoomRow icon={Settings} title="Settings" onPress={() => navigate('/settings')} />
            <RoomRow icon={HelpCircle} title="Help" onPress={() => navigate('/settings')} />
            {profile?.isGuest ? (
              <RoomRow icon={LogOut} title="Create Account / Login" onPress={() => setGuestGateOpen(true)} />
            ) : (
              <RoomRow icon={LogOut} title="Logout" danger onPress={() => void logout()} />
            )}
          </div>
        </section>
      </ScrollReveal>

      <GuestGateSheet
        open={guestGateOpen}
        actionLabel="save your account"
        onClose={() => setGuestGateOpen(false)}
      />
    </div>
  );
};

export default MeScreen;
