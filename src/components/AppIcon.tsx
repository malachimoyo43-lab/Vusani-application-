import React from 'react';
import { AppIconSize } from '../lib/appIcons.ts';
import type { LogoTokens, SubdivisionId } from '../lib/brand.ts';
import { VusaniLogo, type VusaniLogoVariant } from './VusaniLogo.tsx';

export interface AppIconProps {
  size?: AppIconSize | number;
  variant?: 'default' | 'dark' | 'light' | 'monochrome' | 'auto' | 'ios-light' | 'ios-dark' | 'ios-tinted';
  showLabel?: boolean;
  subdivision?: SubdivisionId;
  forceBrand?: boolean;
  tokens?: LogoTokens;
  className?: string;
}

/**
 * Theme-aware AppIcon wrapper backed by the pure SVG VusaniLogo vector master.
 * Zero leaves, zero extra dots, zero gradients.
 */
export const AppIcon: React.FC<AppIconProps> = ({
  size = 64,
  variant = 'auto',
  showLabel = false,
  subdivision = 'app',
  forceBrand = false,
  tokens,
  className = '',
}) => {
  const mappedVariant: VusaniLogoVariant =
    variant === 'default' ? 'auto' : variant;

  return (
    <div className={`inline-flex flex-col items-center gap-1.5 shrink-0 ${className}`}>
      <VusaniLogo
        size={size}
        variant={mappedVariant}
        subdivision={subdivision}
        forceBrand={forceBrand}
        tokens={tokens}
        cornerRadius={22}
      />

      {showLabel && (
        <span className="font-display text-xs font-bold tracking-tight">
          Vusani
        </span>
      )}
    </div>
  );
};

export default AppIcon;
