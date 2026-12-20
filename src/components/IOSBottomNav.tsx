import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  BookOpen,
  Briefcase,
  Calendar,
  Home,
  MessageSquare,
  ShoppingBag,
  TrendingUp,
  User,
  Users,
  Video,
  Wallet,
  BriefcaseBusiness,
} from 'lucide-react';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { useResponsive } from '../hooks/useResponsive.ts';
import {
  AppFeatureId,
  getBottomNavConfig,
  getPickedFeatures,
  subscribeSettings,
} from '../lib/settings.ts';

export type IOSTabId = 'home' | 'assistant' | 'tools' | 'market' | 'marketplace' | 'profile' | 'me' | 'reels' | 'tutorials' | 'wallet' | 'jobs' | 'planner' | 'ecosystem' | 'call' | 'settings';

export interface IOSBottomNavProps {
  activeTab?: string;
  onTabChange?: (tab: string) => void;
  badges?: Partial<Record<string, number | boolean>>;
}

const ALL_TABS: Array<{
  id: IOSTabId;
  path: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  featureId?: AppFeatureId;
}> = [
  { id: 'home', path: '/', label: 'Home', icon: Home },
  { id: 'assistant', path: '/ai', label: 'AI', icon: MessageSquare, featureId: 'ai-partner' },
  { id: 'marketplace', path: '/market', label: 'Market', icon: ShoppingBag, featureId: 'marketplace' },
  { id: 'reels', path: '/reels', label: 'Reels', icon: Video, featureId: 'reels' },
  { id: 'tutorials', path: '/tutorials', label: 'Tutorials', icon: BookOpen, featureId: 'tutorials' },
  { id: 'wallet', path: '/wallet', label: 'Wallet', icon: Wallet, featureId: 'wallet' },
  { id: 'tools', path: '/studios', label: 'Studios', icon: Briefcase, featureId: 'studios' },
  { id: 'jobs', path: '/jobs', label: 'Jobs', icon: BriefcaseBusiness, featureId: 'jobs' },
  { id: 'ecosystem', path: '/ecosystem', label: 'Mukando', icon: Users, featureId: 'mukando' },
  { id: 'planner', path: '/planner', label: 'My Day', icon: Calendar, featureId: 'planner' },
  { id: 'market', path: '/markets', label: 'Markets', icon: TrendingUp, featureId: 'markets' },
  { id: 'profile', path: '/profile', label: 'Profile', icon: User },
];

export const IOSBottomNav: React.FC<IOSBottomNavProps> = ({
  onTabChange,
  badges = {},
}) => {
  const location = useLocation();
  const { size, hasNotch } = useResponsive();
  const [pinnedPaths, setPinnedPaths] = useState<string[]>(() => getBottomNavConfig().pinnedTabs);
  const [pickedFeatures, setPickedFeatures] = useState<AppFeatureId[]>(() => getPickedFeatures());

  useEffect(() => {
    return subscribeSettings(() => {
      setPinnedPaths(getBottomNavConfig().pinnedTabs);
      setPickedFeatures(getPickedFeatures());
    });
  }, []);

  const isTabAllowed = (tab: (typeof ALL_TABS)[number]) => {
    if (!tab.featureId) return true;
    if (tab.id === 'tools') return pickedFeatures.includes('studios') || pickedFeatures.includes('finance');
    return pickedFeatures.includes(tab.featureId);
  };

  const allowedTabs = ALL_TABS.filter(isTabAllowed);
  const pickedFromPinned = pinnedPaths
    .map((p) => allowedTabs.find((t) => t.path === p))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));

  // Always start with Home and fill remaining slots with user-picked features up to 6
  const merged = new Map<string, (typeof ALL_TABS)[number]>();
  const homeTab = ALL_TABS.find((t) => t.path === '/');
  if (homeTab) merged.set(homeTab.path, homeTab);
  pickedFromPinned.forEach((t) => {
    if (merged.size < 6) merged.set(t.path, t);
  });
  allowedTabs.forEach((t) => {
    if (t.featureId && merged.size < 6) merged.set(t.path, t);
  });
  if (merged.size < 3) {
    const profileTab = ALL_TABS.find((t) => t.path === '/profile');
    if (profileTab) merged.set(profileTab.path, profileTab);
  }
  const visibleTabs = Array.from(merged.values()).slice(0, 6);
  const compact = size === 'smallPhone';
  const pathname = location.pathname || '/';

  return (
    <div
      className="md:hidden fixed bottom-0 left-0 right-0 z-[70] pointer-events-auto"
      style={{
        paddingBottom: hasNotch
          ? 'max(18px, env(safe-area-inset-bottom, 18px))'
          : 'max(10px, env(safe-area-inset-bottom, 10px))',
        paddingLeft: compact ? '6px' : '12px',
        paddingRight: compact ? '6px' : '12px',
      }}
    >
      <nav
        aria-label="Mobile Navigation"
        className="pointer-events-auto mx-auto w-full max-w-md rounded-full border border-black/[0.06] dark:border-white/15 bg-white/60 dark:bg-[#171C19]/70 shadow-[0_6px_24px_rgba(0,0,0,0.1)] overflow-hidden"
        style={{
          backdropFilter: 'blur(24px)',
          WebkitBackdropFilter: 'blur(24px)',
          padding: compact ? '5px 5px' : '7px 10px',
        }}
      >
        <div
          className="grid items-center gap-0.5"
          style={{ gridTemplateColumns: `repeat(${Math.max(2, visibleTabs.length)}, minmax(0, 1fr))` }}
        >
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive =
              tab.path === '/' ? pathname === '/' : pathname.startsWith(tab.path);
            const badge = badges[tab.id];
            const showBadge = typeof badge === 'number' ? badge > 0 : Boolean(badge);

            return (
              <Link
                key={tab.id}
                to={tab.path}
                onClick={() => {
                  triggerHaptic('light');
                  onTabChange?.(tab.id);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-full px-1 py-1.5 transition-all duration-150 active:scale-95 touch-manipulation select-none ${
                  isActive
                    ? 'text-[#16A34A] dark:text-[#4ADE80]'
                    : 'text-[#171C19]/65 dark:text-[#F7F7F0]/65 hover:text-[#16A34A] dark:hover:text-[#4ADE80]'
                }`}
              >
                <div className="relative pointer-events-none">
                  <Icon className={compact ? 'w-4 h-4' : 'w-[18px] h-[18px]'} />
                  {showBadge && (
                    <span
                      className="absolute -top-1 -right-1.5 min-w-[8px] h-2 rounded-full bg-[#16A34A] ring-2 ring-white dark:ring-[#171C19]"
                    />
                  )}
                </div>

                <span
                  className={`mt-0.5 truncate max-w-full font-semibold whitespace-nowrap pointer-events-none ${
                    compact ? 'text-[9px]' : 'text-[10px]'
                  } ${isActive ? 'text-[#16A34A] dark:text-[#4ADE80]' : ''}`}
                >
                  {tab.label}
                </span>

                {isActive && (
                  <span
                    aria-hidden="true"
                    className="w-1 h-1 rounded-full bg-[#16A34A] dark:bg-[#4ADE80] mt-0.5 pointer-events-none"
                  />
                )}
              </Link>
            );
          })}
        </div>
      </nav>

      <div className="mt-1.5 flex justify-center pointer-events-none">
        <div className="w-28 h-1 rounded-full bg-[#092A1A]/20 dark:bg-white/25" />
      </div>
    </div>
  );
};

export default IOSBottomNav;
