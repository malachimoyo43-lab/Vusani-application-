import React, { ReactNode } from 'react';
import { useResponsive } from '../hooks/useResponsive.ts';
import { getSafeArea, scale } from '../lib/responsive.ts';

export interface ResponsiveLayoutProps {
  children: ReactNode;
  maxWidth?: number;
  className?: string;
}

export default function ResponsiveLayout({
  children,
  maxWidth = 480,
  className = '',
}: ResponsiveLayoutProps) {
  const { size, isDesktop, isTablet } = useResponsive();
  const safe = getSafeArea();

  const containerWidth = isDesktop || isTablet ? `${maxWidth}px` : '100%';

  return (
    <div
      className={`mx-auto min-h-screen bg-[#F7F7F0] dark:bg-[#0D1310] text-[#171C19] dark:text-[#F7F7F0] ${className}`}
      style={{
        width: containerWidth,
        paddingTop: safe.top,
        paddingBottom: safe.bottom + 96,
        paddingLeft: scale(16, size),
        paddingRight: scale(16, size),
        boxShadow: isDesktop ? '0 0 60px rgba(9, 42, 26, 0.12)' : 'none',
      }}
    >
      {children}
    </div>
  );
}
