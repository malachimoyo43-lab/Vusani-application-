import React from 'react';
import { motion } from 'motion/react';
import { useTheme } from '../context/ThemeContext.tsx';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import type { AppMode } from '../lib/appMode.ts';

interface ModeSwitchProps {
  mode: AppMode;
  onChange: (next: AppMode) => void;
  compact?: boolean;
  className?: string;
}

/**
 * Single-account Buying | Selling switch pill.
 * Uses a smooth compositor-only sliding indicator.
 */
export const ModeSwitch: React.FC<ModeSwitchProps> = ({
  mode,
  onChange,
  compact = false,
  className = '',
}) => {
  const { theme: c, isDark } = useTheme();

  const handleSelect = (next: AppMode) => {
    if (next === mode) return;
    triggerHaptic('light');
    onChange(next);
  };

  return (
    <div
      role="tablist"
      aria-label="Switch between Buying and Selling"
      className={`relative inline-grid grid-cols-2 items-center p-1 rounded-full shrink-0 select-none ${className}`}
      style={{
        backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#EBF0EC',
        borderWidth: 1,
        borderStyle: 'solid',
        borderColor: isDark ? 'rgba(255,255,255,0.12)' : '#DCE4DE',
        height: compact ? 36 : 40,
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
              compact ? 'px-3 text-[12px]' : 'px-3.5 text-[12.5px]'
            }`}
            style={{
              color: active ? c.onPrimary : c.grey,
            }}
          >
            {active && (
              <motion.span
                layoutId={compact ? 'vusani-mode-pill-compact' : 'vusani-mode-pill'}
                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                aria-hidden="true"
                className="absolute inset-0 rounded-full shadow-xs"
                style={{ backgroundColor: c.primary }}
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
