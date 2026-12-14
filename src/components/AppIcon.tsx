import React, { useId } from 'react';
import { AppIconSize } from '../lib/appIcons.ts';

export interface AppIconProps {
  size?: AppIconSize;
  variant?: 'default' | 'dark' | 'light' | 'monochrome';
  showLabel?: boolean;
  className?: string;
}

export const AppIcon: React.FC<AppIconProps> = ({
  size = 64,
  variant = 'default',
  showLabel = false,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const bgGradId = `vusaniBg-${uid}`;
  const glossId = `vusaniGloss-${uid}`;
  const cornerRadius = 24;

  const palette = {
    default: {
      start: '#0F5F2F',
      end: '#092A1A',
      vStroke: '#FFFFFF',
      leaf: '#B7F36B',
      dot: '#B7F36B',
      ring: 'rgba(183, 243, 107, 0.25)',
    },
    dark: {
      start: '#092A1A',
      end: '#123D27',
      vStroke: '#B7F36B',
      leaf: '#F7F7F0',
      dot: '#B7F36B',
      ring: 'rgba(183, 243, 107, 0.35)',
    },
    light: {
      start: '#F7F7F0',
      end: '#FFFFFF',
      vStroke: '#0F5F2F',
      leaf: '#092A1A',
      dot: '#0F5F2F',
      ring: 'rgba(15, 95, 47, 0.18)',
    },
    monochrome: {
      start: '#171C19',
      end: '#171C19',
      vStroke: '#FFFFFF',
      leaf: '#D4D4D4',
      dot: '#FFFFFF',
      ring: 'rgba(255, 255, 255, 0.18)',
    },
  }[variant];

  return (
    <div className={`inline-flex flex-col items-center gap-1.5 shrink-0 ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="Vusani App Icon"
        className="drop-shadow-sm"
      >
        <defs>
          <linearGradient id={bgGradId} x1="0" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={palette.start} />
            <stop offset="100%" stopColor={palette.end} />
          </linearGradient>
          <linearGradient id={glossId} x1="0" y1="0" x2="80" y2="65" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* iOS Squircle Background */}
        <rect width="100" height="100" rx={cornerRadius} fill={`url(#${bgGradId})`} />
        <rect
          x="1"
          y="1"
          width="98"
          height="98"
          rx={cornerRadius - 1}
          stroke={palette.ring}
          strokeWidth="2"
        />

        {/* Subtle Top Gloss */}
        <path
          d="M0 24C0 10.7452 10.7452 0 24 0H76C89.2548 0 100 10.7452 100 24V38C74 28 32 34 0 54V24Z"
          fill={`url(#${glossId})`}
        />

        {/* Bold Vusani V Monogram */}
        <path
          d="M27 32L50 72L73 32"
          stroke={palette.vStroke}
          strokeWidth="11"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Rising Leaf Accent */}
        <path
          d="M66 20C74 20 79 26 76 34C68 35 63 29 66 20Z"
          fill={palette.leaf}
        />

        {/* Founder Crown Dot */}
        <circle cx="50" cy="24" r="5" fill={palette.dot} />
      </svg>

      {showLabel && (
        <span className="font-display text-xs font-bold tracking-tight text-[#092A1A] dark:text-[#F7F7F0]">
          Vusani
        </span>
      )}
    </div>
  );
};

export default AppIcon;
