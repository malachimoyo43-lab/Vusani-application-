import React from 'react';
import { motion } from 'motion/react';
import {
  Briefcase,
  Home,
  MessageSquare,
  ShoppingBag,
  TrendingUp,
  User,
} from 'lucide-react';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { useResponsive } from '../hooks/useResponsive.ts';

export type IOSTabId = 'home' | 'assistant' | 'tools' | 'market' | 'marketplace' | 'profile';

export interface IOSBottomNavProps {
  activeTab: IOSTabId;
  onTabChange: (tab: IOSTabId) => void;
  badges?: Partial<Record<IOSTabId, number | boolean>>;
}

const TABS: Array<{
  id: IOSTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'assistant', label: 'AI', icon: MessageSquare },
  { id: 'tools', label: 'Studios', icon: Briefcase },
  { id: 'market', label: 'Markets', icon: TrendingUp },
  { id: 'marketplace', label: 'Market', icon: ShoppingBag },
  { id: 'profile', label: 'Profile', icon: User },
];

export const IOSBottomNav: React.FC<IOSBottomNavProps> = ({
  activeTab,
  onTabChange,
  badges = {},
}) => {
  const { size, hasNotch } = useResponsive();
  const compact = size === 'smallPhone';

  return (
    <div
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 pointer-events-none"
      style={{ paddingBottom: hasNotch ? '18px' : '10px', paddingLeft: compact ? '8px' : '12px', paddingRight: compact ? '8px' : '12px' }}
    >
      <nav
        aria-label="Mobile Navigation"
        className="pointer-events-auto mx-auto max-w-md rounded-[28px] border border-black/10 dark:border-white/15 bg-white/85 dark:bg-[#171C19]/88 shadow-[0_12px_40px_rgba(9,42,26,0.18)]"
        style={{
          backdropFilter: 'blur(22px)',
          WebkitBackdropFilter: 'blur(22px)',
          padding: compact ? '5px 4px' : '6px 8px',
        }}
      >
        <div className="grid grid-cols-6 items-center gap-0.5">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            const badge = badges[tab.id];
            const showBadge = typeof badge === 'number' ? badge > 0 : Boolean(badge);

            return (
              <motion.button
                key={tab.id}
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={() => {
                  triggerHaptic('light');
                  onTabChange(tab.id);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center min-h-[46px] rounded-[20px] px-1 py-1.5 transition-all duration-200 ${
                  isActive
                    ? 'bg-[#0F5F2F] text-white shadow-sm'
                    : 'text-[#171C19]/65 dark:text-[#F7F7F0]/65 hover:text-[#0F5F2F] dark:hover:text-[#B7F36B]'
                }`}
              >
                <div className="relative">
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
                  className={`mt-0.5 truncate max-w-full font-semibold ${
                    compact ? 'text-[9px]' : 'text-[10px]'
                  } ${isActive ? 'text-[#F7F7F0]' : ''}`}
                >
                  {tab.label}
                </span>

                {isActive && (
                  <span
                    aria-hidden="true"
                    className="w-1 h-1 rounded-full bg-[#B7F36B] mt-0.5"
                  />
                )}
              </motion.button>
            );
          })}
        </div>
      </nav>

      {/* Subtle iOS Home Bar Indicator */}
      <div className="mt-1.5 flex justify-center">
        <div className="w-28 h-1 rounded-full bg-[#092A1A]/20 dark:bg-white/25" />
      </div>
    </div>
  );
};

export default IOSBottomNav;
