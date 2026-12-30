import React from 'react';
import { motion } from 'motion/react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import type { AppMode } from '../lib/appMode.ts';

interface ModeSwitchProps {
  mode: AppMode;
  onChange: (next: AppMode) => void;
  compact?: boolean;
  className?: string;
  /** When provided, renders for guests too and triggers Login / Create Shop prompt on Selling tap. */
  onGuestSellingTap?: () => void;
}

/**
 * Single-account Buying | Selling switch pill.
 * Active state: dark forest green pill with crisp white text.
 * Guests tapping Selling are prompted to Login / Create Shop instead of entering seller mode.
 */
export const ModeSwitch: React.FC<ModeSwitchProps> = ({
  mode,
  onChange,
  compact = false,
  className = '',
  onGuestSellingTap,
}) => {
  const { profile } = useAuth();
  const { isDark } = useTheme();
  const isGuest = Boolean(profile?.isGuest);

  if (isGuest && !onGuestSellingTap) return null;

  const activeColor = '#0A3D2C';

  const handleSelect = (next: AppMode) => {
    if (next === mode) return;
    triggerHaptic('light');
    if (isGuest && next === 'selling' && onGuestSellingTap) {
      onGuestSellingTap();
      return;
    }
    onChange(next);
  };

  return (
    <div
      role="tablist"
      aria-label="Switch between Buying and Selling"
      className={`relative inline-grid grid-cols-2 items-center p-0.5 rounded-full shrink-0 select-none ${className}`}
      style={{
        backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : '#ECEFE9',
        borderWidth: 1,
        borderStyle: 'solid',
        borderColor: isDark ? 'rgba(255,255,255,0.14)' : '#DCE2DD',
        height: compact ? 34 : 38,
      }}
    >
      {(['buying', 'selling'] as const).map((option) => {
        const active = mode === option;
        return (
          <button
            key={option}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => handleSelect(option)}
            className={`relative z-10 h-full flex items-center justify-center rounded-full font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              compact ? 'px-2.5 text-[11.5px]' : 'px-3.5 text-[12.5px]'
            }`}
            style={{
              color: active ? '#FFFFFF' : isDark ? 'rgba(255,255,255,0.72)' : '#37413B',
            }}
          >
            {active && (
              <motion.span
                layoutId={compact ? 'vusani-mode-pill-compact' : 'vusani-mode-pill'}
                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                aria-hidden="true"
                className="absolute inset-0 rounded-full"
                style={{ backgroundColor: activeColor }}
              />
            )}
            <span className="relative z-10">
              {option === 'buying' ? 'Buying' : 'Selling'}
            </span>
          </button>
        );
      })}
    </div>
  );
};

export default ModeSwitch;
