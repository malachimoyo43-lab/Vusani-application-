import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  Bookmark,
  BookOpen,
  BriefcaseBusiness,
  Calendar,
  Check,
  ChevronRight,
  Coins,
  HelpCircle,
  LogOut,
  MessageSquare,
  Package,
  Palette,
  Settings,
  Store,
  Users,
  Video,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { useAppMode } from '../lib/appMode.ts';
import { getAiCreditsState } from '../lib/aiCredits.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { Card } from '../components/DesignSystem.tsx';
import { GuestGateSheet } from '../components/GuestGateSheet.tsx';

const THEME_SWATCHES = [
  { id: 'green', label: 'Green', hex: '#0A3D2C', preset: 'Forest Green', dark: false },
  { id: 'purple', label: 'Purple', hex: '#6D28D9', preset: 'Royal Purple', dark: false },
  { id: 'blue', label: 'Blue', hex: '#0369A1', preset: 'Ocean Blue', dark: false },
  { id: 'amber', label: 'Amber', hex: '#B45309', preset: 'Sunset Amber', dark: false },
  { id: 'black', label: 'Black', hex: '#111613', preset: 'Dark', dark: true },
] as const;

interface RoomRowProps {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  right?: string;
  onPress: () => void;
  danger?: boolean;
}

const RoomRow: React.FC<RoomRowProps> = ({ icon: Icon, title, right, onPress, danger }) => {
  const { theme: c, isDark } = useTheme();
  return (
    <button
      type="button"
      onClick={() => {
        triggerHaptic('light');
        onPress();
      }}
      className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-black/5 dark:hover:bg-white/5 transition-colors border-b last:border-b-0"
      style={{ borderColor: isDark ? 'rgba(255,255,255,0.08)' : '#EDF2EE' }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span
          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
          style={{
            backgroundColor: danger ? 'rgba(220,38,38,0.1)' : `${c.primary}16`,
            color: danger ? '#DC2626' : c.primary,
          }}
        >
          <Icon className="w-4 h-4" />
        </span>
        <span
          className="text-[14.5px] font-semibold truncate"
          style={{ color: danger ? '#DC2626' : c.text }}
        >
          {title}
        </span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {right && (
          <span className="text-[13px] font-medium tabular-nums" style={{ color: c.grey }}>
            {right}
          </span>
        )}
        {!danger && <ChevronRight className="w-4 h-4" style={{ color: c.grey }} />}
      </div>
    </button>
  );
};

export const MeScreen: React.FC = () => {
  const navigate = useNavigate();
  const { profile, logout, notify } = useAuth();
  const { theme: c, isDark, name: themeName, setName, setDarkMode } = useTheme();
  const [mode, setMode] = useAppMode();
  const [balance, setBalance] = useState(0);
  const [guestGateOpen, setGuestGateOpen] = useState(false);

  const credits = getAiCreditsState().balance;
  const subtleBorder = isDark ? c.line : '#E4EAE5';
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

  const handleModeSwitch = () => {
    const next = mode === 'selling' ? 'buying' : 'selling';
    triggerHaptic('medium');
    setMode(next);
    notify(next === 'selling' ? 'Switched to Selling mode' : 'Switched to Buying mode', 'info');
    navigate('/');
  };

  return (
    <div className="max-w-2xl mx-auto px-0.5 sm:px-2 pt-1 pb-10 space-y-5">
      {/* 1. Profile Header */}
      <Card className="p-4 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/profile')}
          className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
        >
          <div
            className="w-12 h-12 rounded-full flex items-center justify-center font-bold text-[18px] shrink-0"
            style={{ backgroundColor: c.primary, color: c.onPrimary }}
          >
            {initial}
          </div>
          <div className="min-w-0">
            <h1 className="text-[18px] font-bold truncate" style={{ color: c.text }}>
              {displayName}
            </h1>
            <p className="text-[12.5px] truncate" style={{ color: c.grey }}>
              {profile?.isGuest ? 'Guest · Tap to create account' : `${profile?.xp ?? 0} XP · ${mode === 'selling' ? 'Selling' : 'Buying'} mode`}
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => navigate('/profile')}
          className="text-[13px] font-semibold cursor-pointer shrink-0 hover:underline"
          style={{ color: c.primary }}
        >
          Profile
        </button>
      </Card>

      {/* 2. Big Switch Buying / Selling Button */}
      <button
        type="button"
        onClick={handleModeSwitch}
        className="w-full h-14 px-5 rounded-2xl text-[15px] font-bold flex items-center justify-between cursor-pointer active:scale-[0.99] transition-transform shadow-sm"
        style={{ backgroundColor: c.primary, color: c.onPrimary }}
      >
        <span className="flex items-center gap-2.5">
          <ArrowLeftRight className="w-5 h-5" />
          {mode === 'selling' ? 'Switch to Buying' : 'Switch to Selling'}
        </span>
        <span className="text-[12px] font-semibold opacity-85">
          {mode === 'selling' ? 'Marketplace' : 'My Shop & AI'}
        </span>
      </button>

      {/* 3. Theme Colour quick swatches */}
      <Card className="p-4 flex items-center justify-between gap-3">
        <span className="text-[14px] font-semibold" style={{ color: c.text }}>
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
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-95"
                style={{
                  backgroundColor: sw.hex,
                  borderWidth: active ? 2.5 : 1,
                  borderStyle: 'solid',
                  borderColor: active ? c.primary : subtleBorder,
                }}
              >
                {active && <Check className="w-3.5 h-3.5 text-white" strokeWidth={3} />}
              </button>
            );
          })}
        </div>
      </Card>

      {/* 4. Make Money */}
      <section className="space-y-2">
        <p className="px-1 text-[12px] font-semibold uppercase tracking-wider" style={{ color: c.grey }}>
          Make Money
        </p>
        <Card padded={false} className="overflow-hidden">
          <RoomRow
            icon={Store}
            title="My Shop"
            right={mode === 'selling' ? 'Open' : 'Switch'}
            onPress={() => {
              setMode('selling');
              navigate('/market');
            }}
          />
          <RoomRow icon={BriefcaseBusiness} title="Jobs" onPress={() => navigate('/jobs')} />
          <RoomRow
            icon={Palette}
            title="Studios"
            onPress={() => {
              setMode('selling');
              navigate('/studios');
            }}
          />
        </Card>
      </section>

      {/* 5. Money */}
      <section className="space-y-2">
        <p className="px-1 text-[12px] font-semibold uppercase tracking-wider" style={{ color: c.grey }}>
          Money
        </p>
        <Card padded={false} className="overflow-hidden">
          <RoomRow icon={Users} title="Mukando" onPress={() => navigate('/ecosystem')} />
          <RoomRow icon={Wallet} title="Wallet" right={balanceLabel} onPress={() => navigate('/ecosystem?tab=wallet')} />
          <RoomRow icon={Coins} title="Credits" right={`${credits}`} onPress={() => navigate('/ecosystem?tab=credits')} />
          <RoomRow icon={Package} title="Orders" onPress={() => navigate('/market?tab=orders')} />
          <RoomRow icon={Bookmark} title="Saved" onPress={() => navigate('/reels?saved=1')} />
        </Card>
      </section>

      {/* 6. Grow */}
      <section className="space-y-2">
        <p className="px-1 text-[12px] font-semibold uppercase tracking-wider" style={{ color: c.grey }}>
          Grow
        </p>
        <Card padded={false} className="overflow-hidden">
          <RoomRow icon={MessageSquare} title="AI Partner" onPress={() => navigate('/ai')} />
          <RoomRow icon={BookOpen} title="Tutorials" onPress={() => navigate('/tutorials')} />
          <RoomRow icon={Calendar} title="Planner" onPress={() => navigate('/planner')} />
          <RoomRow icon={Video} title="Community" onPress={() => navigate('/reels')} />
        </Card>
      </section>

      {/* 7. Account */}
      <section className="space-y-2">
        <p className="px-1 text-[12px] font-semibold uppercase tracking-wider" style={{ color: c.grey }}>
          Account
        </p>
        <Card padded={false} className="overflow-hidden">
          <RoomRow icon={Settings} title="Settings" onPress={() => navigate('/settings')} />
          <RoomRow icon={HelpCircle} title="Help" onPress={() => navigate('/settings')} />
          {profile?.isGuest ? (
            <RoomRow icon={LogOut} title="Create Account / Login" onPress={() => setGuestGateOpen(true)} />
          ) : (
            <RoomRow icon={LogOut} title="Logout" danger onPress={() => void logout()} />
          )}
        </Card>
      </section>

      <GuestGateSheet
        open={guestGateOpen}
        actionLabel="save your account"
        onClose={() => setGuestGateOpen(false)}
      />
    </div>
  );
};

export default MeScreen;
