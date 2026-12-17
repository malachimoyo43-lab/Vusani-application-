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
import { getBottomNavConfig, subscribeSettings } from '../lib/settings.ts';

export type IOSTabId = 'home' | 'assistant' | 'tools' | 'market' | 'marketplace' | 'profile' | 'reels' | 'tutorials' | 'wallet' | 'jobs' | 'planner' | 'ecosystem';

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
}> = [
  { id: 'home', path: '/', label: 'Home', icon: Home },
  { id: 'assistant', path: '/ai', label: 'AI', icon: MessageSquare },
  { id: 'marketplace', path: '/market', label: 'Market', icon: ShoppingBag },
  { id: 'reels', path: '/reels', label: 'Reels', icon: Video },
  { id: 'tutorials', path: '/tutorials', label: 'Tutorials', icon: BookOpen },
  { id: 'wallet', path: '/wallet', label: 'Wallet', icon: Wallet },
  { id: 'tools', path: '/studios', label: 'Studios', icon: Briefcase },
  { id: 'jobs', path: '/jobs', label: 'Jobs', icon: BriefcaseBusiness },
  { id: 'ecosystem', path: '/ecosystem', label: 'Mukando', icon: Users },
  { id: 'planner', path: '/planner', label: 'My Day', icon: Calendar },
  { id: 'market', path: '/markets', label: 'Markets', icon: TrendingUp },
  { id: 'profile', path: '/profile', label: 'Profile', icon: User },
];

export const IOSBottomNav: React.FC<IOSBottomNavProps> = ({
  onTabChange,
  badges = {},
}) => {
  const location = useLocation();
  const { size, hasNotch } = useResponsive();
  const [pinnedPaths, setPinnedPaths] = useState<string[]>(() => getBottomNavConfig().pinnedTabs);

  useEffect(() => {
    return subscribeSettings(() => {
      setPinnedPaths(getBottomNavConfig().pinnedTabs);
    });
  }, []);

  const visibleTabs = pinnedPaths
    .map((p) => ALL_TABS.find((t) => t.path === p))
    .filter((t): t is NonNullable<typeof t> => Boolean(t))
    .slice(0, 6);
  const compact = size === 'smallPhone';
  const pathname = location.pathname || '/';

  return (
    <div
      className="md:hidden fixed bottom-0 left-0 right-0 z-[70] pointer-events-auto"
      style={{
        paddingBottom: hasNotch ? '18px' : '10px',
        paddingLeft: compact ? '8px' : '12px',
        paddingRight: compact ? '8px' : '12px',
      }}
    >
      <nav
        aria-label="Mobile Navigation"
        className="pointer-events-auto mx-auto max-w-md rounded-[28px] border border-black/10 dark:border-white/15 bg-white/92 dark:bg-[#171C19]/92 shadow-[0_12px_40px_rgba(9,42,26,0.2)]"
        style={{
          backdropFilter: 'blur(22px)',
          WebkitBackdropFilter: 'blur(22px)',
          padding: compact ? '5px 4px' : '6px 8px',
        }}
      >
        <div
          className="grid items-center gap-0.5"
          style={{ gridTemplateColumns: `repeat(${Math.max(4, visibleTabs.length)}, minmax(0, 1fr))` }}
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
                className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-[20px] px-1 py-1.5 transition-all duration-150 active:scale-95 touch-manipulation select-none ${
                  isActive
                    ? 'bg-[#0F5F2F] text-white shadow-sm'
                    : 'text-[#171C19]/70 dark:text-[#F7F7F0]/70 hover:text-[#0F5F2F] dark:hover:text-[#B7F36B]'
                }`}
              >
                <div className="relative pointer-events-none">
                  <Icon className={compact ? 'w-4 h-4' : 'w-[18px] h-[18px]'} />
                  {showBadge && (
                    <span
                      className={`absolute -top-1 -right-1.5 min-w-[8px] h-2 rounded-full bg-[#B7F36B] ring-2 ${
                        isActive ? 'ring-[#0F5F2F]' : 'ring-white dark:ring-[#171C19]'
                      }`}
                    />
                  )}
                </div>

                <span
                  className={`mt-0.5 truncate max-w-full font-semibold whitespace-nowrap pointer-events-none ${
                    compact ? 'text-[9px]' : 'text-[10px]'
                  } ${isActive ? 'text-[#F7F7F0]' : ''}`}
                >
                  {tab.label}
                </span>

                {isActive && (
                  <span
                    aria-hidden="true"
                    className="w-1 h-1 rounded-full bg-[#B7F36B] mt-0.5 pointer-events-none"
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
