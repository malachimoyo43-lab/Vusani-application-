import React from 'react';
import {
  BRAND_COLORS,
  resolveSubdivisionAccent,
  type LogoTokens,
  type SubdivisionId,
} from '../lib/brand.ts';
import { useTheme } from '../context/ThemeContext.tsx';

export type VusaniLogoVariant =
  | 'auto'
  | 'forest'
  | 'dark'
  | 'light'
  | 'monochrome'
  | 'ios-light'
  | 'ios-dark'
  | 'ios-tinted'
  | 'adaptive-foreground'
  | 'adaptive-monochrome';

export interface VusaniMarkProps {
  size?: number;
  /** Override theme tokens with a fixed variant (e.g. phone icon preview, print, legal docs) */
  variant?: VusaniLogoVariant;
  /** Tool header subdivision accent (changes right bar + node only if contrast >= 3:1) */
  subdivision?: SubdivisionId;
  /** Force official brand Forest #0A3D2C / Lime #A8C61A for receipts, PDFs, legal docs */
  forceBrand?: boolean;
  /** Optional custom tokens (used inside ThemePicker live preview cards) */
  tokens?: LogoTokens;
  /** Monochrome silhouette tint override (e.g. Android Themed Icons wallpaper color) */
  monoColor?: string;
  /** Show rounded square tile background */
  showBackground?: boolean;
  /** Corner radius percentage of tile (0 = full square for adaptive icons, 22 = squircle) */
  cornerRadius?: number;
  className?: string;
}

/**
 * Vusani Official App V Mark (Pure SVG Vector Master — zero leaf, zero extra dots, zero gradients).
 * Left bar = solid bold stroke; Right bar = ends at top-right with 1 circuit node ring.
 * Simplifies automatically at <= 16px (favicon mode: no node hole).
 * Clear space rule: >= 1 node diameter around the mark inside the 100x100 viewBox.
 */
export const VusaniLogo: React.FC<VusaniMarkProps> = ({
  size = 32,
  variant = 'auto',
  subdivision = 'app',
  forceBrand = false,
  tokens: customTokens,
  monoColor = '#2B2118',
  showBackground = true,
  cornerRadius = 22,
  className = '',
}) => {
  const { logoTokens } = useTheme();
  const baseTokens = customTokens || logoTokens;
  const simplifiedFavicon = size <= 18;

  // Determine exact flat colors per variant (no gradients!)
  let bg = baseTokens.logoBg;
  let left = baseTokens.logoLeft;
  let right = resolveSubdivisionAccent(subdivision, baseTokens);
  let renderBg = showBackground;
  let holeColor = bg;
  let isSingleSilhouette = false;
  let safeZoneScale = 1;

  if (forceBrand || variant === 'forest' || variant === 'ios-light') {
    bg = BRAND_COLORS.forest;
    left = BRAND_COLORS.white;
    right = subdivision === 'app' ? BRAND_COLORS.lime : resolveSubdivisionAccent(subdivision, { ...baseTokens, logoBg: BRAND_COLORS.forest, logoRight: BRAND_COLORS.lime });
    holeColor = bg;
  } else if (variant === 'ios-dark') {
    bg = BRAND_COLORS.black;
    left = BRAND_COLORS.white;
    right = BRAND_COLORS.lime;
    holeColor = bg;
  } else if (variant === 'ios-tinted') {
    bg = '#1C1C1E';
    left = '#D4D4D8';
    right = '#A1A1AA';
    holeColor = bg;
  } else if (variant === 'dark') {
    bg = BRAND_COLORS.forestDark;
    left = BRAND_COLORS.white;
    right = subdivision === 'app' ? BRAND_COLORS.lime : resolveSubdivisionAccent(subdivision, { ...baseTokens, logoBg: BRAND_COLORS.forestDark, logoRight: BRAND_COLORS.lime });
    holeColor = bg;
  } else if (variant === 'light') {
    bg = BRAND_COLORS.white;
    left = BRAND_COLORS.forest;
    right = BRAND_COLORS.forest;
    holeColor = bg;
  } else if (variant === 'monochrome' || variant === 'adaptive-monochrome') {
    renderBg = false;
    isSingleSilhouette = true;
    left = monoColor;
    right = monoColor;
    safeZoneScale = variant === 'adaptive-monochrome' ? 0.66 : 0.88;
  } else if (variant === 'adaptive-foreground') {
    renderBg = false;
    left = BRAND_COLORS.white;
    right = BRAND_COLORS.lime;
    holeColor = BRAND_COLORS.forest;
    safeZoneScale = 0.66;
  }

  // Geometry inside 100x100 viewBox with generous clear space = node diameter (~13px)
  const centerTransform =
    safeZoneScale !== 1
      ? `translate(${50 * (1 - safeZoneScale)} ${50 * (1 - safeZoneScale)}) scale(${safeZoneScale})`
      : undefined;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={subdivision === 'app' ? 'Vusani' : `Vusani ${subdivision}`}
      className={`shrink-0 block ${className}`}
    >
      {renderBg && (
        <rect width="100" height="100" rx={cornerRadius} fill={bg} />
      )}

      <g transform={centerTransform}>
        {/* Left V bar — crisp flat geometric polygon */}
        <path
          d="M20 26H35L53 69L46 80L20 26Z"
          fill={left}
        />

        {/* Right V bar — joins cleanly at bottom vertex and reaches top-right node */}
        <path
          d="M46 80L53 69L68 35H80L53 80H46Z"
          fill={right}
        />

        {/* Exactly 1 circuit node at top-right tip of the right V bar */}
        {simplifiedFavicon ? (
          <circle cx="75" cy="27" r="9" fill={right} />
        ) : isSingleSilhouette ? (
          /* True transparent hole using SVG evenodd path so wallpaper shows right through */
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M75 16C81.0751 16 86 20.9249 86 27C86 33.0751 81.0751 38 75 38C68.9249 38 64 33.0751 64 27C64 20.9249 68.9249 16 75 16ZM75 22.5C72.5147 22.5 70.5 24.5147 70.5 27C70.5 29.4853 72.5147 31.5 75 31.5C77.4853 31.5 79.5 29.4853 79.5 27C79.5 24.5147 77.4853 22.5 75 22.5Z"
            fill={right}
          />
        ) : (
          <>
            <circle cx="75" cy="27" r="10.5" fill={right} />
            <circle cx="75" cy="27" r="4.5" fill={holeColor} />
          </>
        )}
      </g>
    </svg>
  );
};

/**
 * Parent Corporate Identity: Vusani Digital
 * Bold forest V left + 2 circuit traces + 2 circuit nodes right + "VUSANI" bold / "DIGITAL" letterspaced.
 * Always stays official brand Forest #0A3D2C / Lime #A8C61A for websites, invoices, legal docs, proposals.
 */
export const VusaniDigitalLogo: React.FC<{
  height?: number;
  inverted?: boolean;
  className?: string;
}> = ({ height = 38, inverted = false, className = '' }) => {
  const width = Math.round(height * 4.4);
  const vColor = inverted ? BRAND_COLORS.white : BRAND_COLORS.forest;
  const nodeColor = BRAND_COLORS.lime;
  const holeColor = inverted ? BRAND_COLORS.forest : BRAND_COLORS.white;
  const wordColor = inverted ? BRAND_COLORS.white : BRAND_COLORS.forest;

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 264 60"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Vusani Digital"
      className={`shrink-0 block ${className}`}
    >
      {/* Left bold V */}
      <path d="M6 11H17L29 41L23 50L6 11Z" fill={vColor} />
      <path d="M23 50L29 41L41 11H51L29 50H23Z" fill={vColor} />

      {/* 2 circuit traces + 2 nodes right */}
      <path d="M47 21H62" stroke={nodeColor} strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="67" cy="21" r="5" fill={nodeColor} />
      <circle cx="67" cy="21" r="2" fill={holeColor} />

      <path d="M40 36H56" stroke={nodeColor} strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="61" cy="36" r="5" fill={nodeColor} />
      <circle cx="61" cy="36" r="2" fill={holeColor} />

      {/* VUSANI semibold/bold */}
      <text
        x="82"
        y="31"
        fill={wordColor}
        fontFamily="'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
        fontSize="24"
        fontWeight="700"
        letterSpacing="0.03em"
      >
        VUSANI
      </text>
      {/* DIGITAL letterspaced */}
      <text
        x="83"
        y="48"
        fill={wordColor}
        fillOpacity="0.82"
        fontFamily="'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
        fontSize="11"
        fontWeight="600"
        letterSpacing="0.32em"
      >
        DIGITAL
      </text>
    </svg>
  );
};

export default VusaniLogo;
