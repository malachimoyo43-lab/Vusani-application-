/**
 * Official Vusani Digital Brand & Logo Token System (Single Source of Truth)
 * Official brand palette: Forest #0A3D2C, Lime #A8C61A, White #FFFFFF.
 * Zero leaves, zero extra dots, zero gradients.
 */

export const BRAND_COLORS = {
  forest: '#0A3D2C',
  forestDark: '#062E20',
  lime: '#A8C61A',
  white: '#FFFFFF',
  black: '#000000',
  moneyPositive: '#15803D',
  moneyNegative: '#DC2626',
} as const;

export type ThemeSlug = 'forest' | 'ocean' | 'amber' | 'purple';
export type AppearanceMode = 'system' | 'light' | 'dark';
export type SubdivisionId = 'app' | 'pay' | 'market' | 'learn' | 'studios';

export const SUBDIVISION_ACCENTS: Record<SubdivisionId, { label: string; accent: string }> = {
  app: { label: 'Vusani', accent: '#A8C61A' },
  pay: { label: 'Vusani Pay', accent: '#D4A017' },
  market: { label: 'Vusani Market', accent: '#F97316' },
  learn: { label: 'Vusani Learn', accent: '#38BDF8' },
  studios: { label: 'Vusani Studios', accent: '#A855F7' },
};

export interface LogoTokens {
  logoBg: string;
  logoLeft: string;
  logoRight: string;
  wordmark: string;
  surface: string;
  surfaceCard: string;
  statusBarBg: string;
  primaryButtonBg: string;
  primaryButtonText: string;
  secondaryAccent: string;
}

export const THEME_LOGO_TOKENS: Record<ThemeSlug, { light: LogoTokens; dark: LogoTokens }> = {
  forest: {
    light: {
      logoBg: '#0A3D2C',
      logoLeft: '#FFFFFF',
      logoRight: '#A8C61A',
      wordmark: '#0A3D2C',
      surface: '#F7F7F0',
      surfaceCard: '#FFFFFF',
      statusBarBg: '#FFFFFF',
      primaryButtonBg: '#0A3D2C',
      primaryButtonText: '#FFFFFF',
      secondaryAccent: '#A8C61A',
    },
    dark: {
      logoBg: '#062E20',
      logoLeft: '#FFFFFF',
      logoRight: '#A8C61A',
      wordmark: '#FFFFFF',
      surface: '#0D1310',
      surfaceCard: '#171C19',
      statusBarBg: '#0D1310',
      primaryButtonBg: '#A8C61A',
      primaryButtonText: '#062E20',
      secondaryAccent: '#A8C61A',
    },
  },
  ocean: {
    light: {
      logoBg: '#082F49',
      logoLeft: '#FFFFFF',
      logoRight: '#22D3EE',
      wordmark: '#082F49',
      surface: '#F0F9FF',
      surfaceCard: '#FFFFFF',
      statusBarBg: '#FFFFFF',
      primaryButtonBg: '#0369A1',
      primaryButtonText: '#FFFFFF',
      secondaryAccent: '#22D3EE',
    },
    dark: {
      logoBg: '#062135',
      logoLeft: '#FFFFFF',
      logoRight: '#22D3EE',
      wordmark: '#FFFFFF',
      surface: '#071622',
      surfaceCard: '#0F2436',
      statusBarBg: '#071622',
      primaryButtonBg: '#38BDF8',
      primaryButtonText: '#062135',
      secondaryAccent: '#22D3EE',
    },
  },
  amber: {
    light: {
      // Dark brown/amber-dark bg guarantees crisp contrast with white V (never light amber bg!)
      logoBg: '#451A03',
      logoLeft: '#FFFFFF',
      logoRight: '#F59E0B',
      wordmark: '#451A03',
      surface: '#FFFBEB',
      surfaceCard: '#FFFFFF',
      statusBarBg: '#FFFFFF',
      primaryButtonBg: '#92400E',
      primaryButtonText: '#FFFFFF',
      secondaryAccent: '#F59E0B',
    },
    dark: {
      logoBg: '#2C1102',
      logoLeft: '#FFFFFF',
      logoRight: '#FBBF24',
      wordmark: '#FFFFFF',
      surface: '#1C0D04',
      surfaceCard: '#29150A',
      statusBarBg: '#1C0D04',
      primaryButtonBg: '#FBBF24',
      primaryButtonText: '#2C1102',
      secondaryAccent: '#FBBF24',
    },
  },
  purple: {
    light: {
      logoBg: '#2E1065',
      logoLeft: '#FFFFFF',
      logoRight: '#C084FC',
      wordmark: '#2E1065',
      surface: '#F5F3FF',
      surfaceCard: '#FFFFFF',
      statusBarBg: '#FFFFFF',
      primaryButtonBg: '#6D28D9',
      primaryButtonText: '#FFFFFF',
      secondaryAccent: '#C084FC',
    },
    dark: {
      logoBg: '#1D0A40',
      logoLeft: '#FFFFFF',
      logoRight: '#E879F9',
      wordmark: '#FFFFFF',
      surface: '#140B29',
      surfaceCard: '#1F133B',
      statusBarBg: '#140B29',
      primaryButtonBg: '#C084FC',
      primaryButtonText: '#1D0A40',
      secondaryAccent: '#E879F9',
    },
  },
};

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function channelToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b);
}

export function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return Math.round(((bright + 0.05) / (dark + 0.05)) * 100) / 100;
}

/**
 * Derive WCAG-safe Material You dynamic tokens from a wallpaper seed color.
 * Keeps brand logo & money colors protected for user trust when keepBrandLogo is true.
 */
export function buildMaterialYouTokens(seedHex: string, isDark: boolean): LogoTokens {
  const [r, g, b] = parseHex(seedHex || '#5E4B3B');
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const toHex = (rr: number, gg: number, bb: number) =>
    `#${[clamp(rr), clamp(gg), clamp(bb)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

  const primaryContainer = isDark
    ? toHex(r * 0.42, g * 0.42, b * 0.42)
    : toHex(r * 0.52, g * 0.52, b * 0.52);
  const secondary = isDark
    ? toHex(r + (255 - r) * 0.55, g + (255 - g) * 0.55, b + (255 - b) * 0.55)
    : toHex(r + (255 - r) * 0.45, g + (255 - g) * 0.45, b + (255 - b) * 0.45);
  const surface = isDark ? toHex(r * 0.14, g * 0.14, b * 0.14) : toHex(245 + r * 0.03, 245 + g * 0.03, 245 + b * 0.03);
  const surfaceCard = isDark ? toHex(r * 0.22, g * 0.22, b * 0.22) : '#FFFFFF';
  const onPrimary = contrastRatio('#FFFFFF', primaryContainer) >= 4.5 ? '#FFFFFF' : '#111111';
  const onSurface = isDark ? '#FFFFFF' : '#171C19';
  const safeRight = contrastRatio(secondary, primaryContainer) >= 3.0 ? secondary : onPrimary;

  return {
    logoBg: primaryContainer,
    logoLeft: onPrimary,
    logoRight: safeRight,
    wordmark: onSurface,
    surface,
    surfaceCard,
    statusBarBg: isDark ? surface : '#FFFFFF',
    primaryButtonBg: isDark ? secondary : primaryContainer,
    primaryButtonText: isDark ? '#111111' : onPrimary,
    secondaryAccent: safeRight,
  };
}

export function resolveLogoTokens(
  slug: ThemeSlug,
  isDark: boolean,
  options?: { forceBrand?: boolean; materialYouEnabled?: boolean; materialYouSeedColor?: string }
): LogoTokens {
  if (options?.forceBrand) {
    return THEME_LOGO_TOKENS.forest[isDark ? 'dark' : 'light'];
  }
  if (options?.materialYouEnabled) {
    return buildMaterialYouTokens(options.materialYouSeedColor || '#6B5344', isDark);
  }
  return (THEME_LOGO_TOKENS[slug] || THEME_LOGO_TOKENS.forest)[isDark ? 'dark' : 'light'];
}

/**
 * Picks the subdivision right bar/node accent ONLY if it meets >= 3:1 contrast against logoBg.
 * Otherwise falls back safely to the active theme's logoRight color.
 */
export function resolveSubdivisionAccent(subdivision: SubdivisionId, tokens: LogoTokens): string {
  if (subdivision === 'app') return tokens.logoRight;
  const candidate = SUBDIVISION_ACCENTS[subdivision].accent;
  return contrastRatio(candidate, tokens.logoBg) >= 3.0 ? candidate : tokens.logoRight;
}

export const MATERIAL_YOU_WALLPAPER_SEEDS = [
  { id: 'earth', label: 'Warm Earth', hex: '#6B5344' },
  { id: 'sage', label: 'Olive Sage', hex: '#4F6351' },
  { id: 'slate', label: 'River Slate', hex: '#3B566E' },
  { id: 'plum', label: 'Berry Dusk', hex: '#6A4465' },
] as const;

export const SYSTEM_CONTRAST_AUDIT = (['forest', 'ocean', 'amber', 'purple'] as const).flatMap((slug) =>
  (['light', 'dark'] as const).map((mode) => {
    const t = THEME_LOGO_TOKENS[slug][mode];
    return {
      slug,
      mode,
      leftVsBg: contrastRatio(t.logoLeft, t.logoBg),
      rightVsBg: contrastRatio(t.logoRight, t.logoBg),
      wordmarkVsSurface: contrastRatio(t.wordmark, t.surface),
      passMark: contrastRatio(t.logoLeft, t.logoBg) >= 3 && contrastRatio(t.logoRight, t.logoBg) >= 3,
      passWordmark: contrastRatio(t.wordmark, t.surface) >= 4.5,
    };
  })
);
