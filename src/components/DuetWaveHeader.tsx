import React from 'react';
import { motion } from 'motion/react';
import { VusaniLogo } from './VusaniLogo.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { usePrefersReducedMotion } from '../lib/motion.ts';

export interface DuetWaveHeaderProps {
  /** Number of progress dots shown top-right (default 3) */
  totalSteps?: number;
  /** Current active dot index (0-based) */
  activeStep?: number;
  /** Large headline text inside dark-green wave zone */
  title: string;
  /** Subtitle underneath headline */
  subtitle?: string;
  /** Compact mode shrinks header height for Features / Theme / Keyboard open */
  compact?: boolean;
  /** Optional extra content top-right instead of or next to dots */
  rightSlot?: React.ReactNode;
}

/**
 * Duet-inspired deep green (#06281D) wave header with slow low-opacity green/lime/soft gold waves.
 * Respects prefers-reduced-motion cleanly.
 */
export const DuetWaveHeader: React.FC<DuetWaveHeaderProps> = ({
  totalSteps = 3,
  activeStep = 0,
  title,
  subtitle,
  compact = false,
  rightSlot,
}) => {
  const reduced = usePrefersReducedMotion();
  const { logoTokens, theme: c } = useTheme();

  return (
    <div
      className="relative w-full overflow-hidden flex flex-col justify-between shrink-0 transition-colors duration-200"
      style={{
        backgroundColor: logoTokens.logoBg,
        minHeight: compact ? 164 : '42dvh',
        paddingTop: 'max(20px, env(safe-area-inset-top, 20px))',
        paddingBottom: compact ? 42 : 52,
      }}
    >
      {/* Animated low-opacity layered waves tinted with active theme */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 320"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-[65%]"
      >
        <motion.path
          d="M0,192 C240,120 480,260 720,180 C960,100 1200,240 1440,160 L1440,320 L0,320 Z"
          fill={c.primary}
          fillOpacity="0.22"
          animate={reduced ? undefined : { x: [0, -24, 0] }}
          transition={{ duration: 10, repeat: Infinity, ease: 'easeInOut' }}
        />
        <motion.path
          d="M0,224 C320,140 560,290 880,190 C1120,120 1280,250 1440,210 L1440,320 L0,320 Z"
          fill={logoTokens.logoRight}
          fillOpacity="0.14"
          animate={reduced ? undefined : { x: [0, 20, 0] }}
          transition={{ duration: 13, repeat: Infinity, ease: 'easeInOut' }}
        />
        <motion.path
          d="M0,256 C280,200 620,300 960,225 C1180,176 1320,275 1440,240 L1440,320 L0,320 Z"
          fill="#FFFFFF"
          fillOpacity="0.06"
          animate={reduced ? undefined : { x: [0, -16, 0] }}
          transition={{ duration: 16, repeat: Infinity, ease: 'easeInOut' }}
        />
      </svg>

      {/* Top row: V logo + Vusani left, progress dots right */}
      <div className="relative z-10 w-full max-w-lg mx-auto px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <VusaniLogo size={36} />
          <span className="font-display text-[19px] font-bold tracking-tight text-white">
            Vusani
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {rightSlot}
          {totalSteps > 1 && (
            <div className="flex items-center gap-1.5" aria-label={`Step ${activeStep + 1} of ${totalSteps}`}>
              {Array.from({ length: totalSteps }).map((_, idx) => {
                const active = idx === activeStep;
                return (
                  <span
                    key={idx}
                    className="h-1.5 rounded-full transition-all duration-200 ease-out"
                    style={{
                      width: active ? 20 : 6,
                      backgroundColor: active ? logoTokens.logoRight : 'rgba(255,255,255,0.32)',
                    }}
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Headline + Subtitle */}
      <div className="relative z-10 w-full max-w-lg mx-auto px-6 pt-6">
        <h1
          className="font-display font-bold tracking-[-0.02em] text-white leading-[1.12]"
          style={{ fontSize: compact ? 24 : 32 }}
        >
          {title}
        </h1>
        {subtitle && (
          <p className="mt-2 text-[14px] text-white/80 leading-relaxed max-w-sm">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
};
