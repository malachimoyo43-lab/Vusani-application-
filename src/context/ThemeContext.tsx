import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  THEME_PRESETS,
  DEFAULT_THEME,
  applyThemeToDocument,
  getSettings,
  getThemeConfig,
  getThemeSlug,
  resolveEffectiveDarkMode,
  saveSettings,
  saveThemeConfig,
  subscribeSettings,
  syncStatusBarMeta,
  type VusaniThemeConfig,
} from '../lib/settings.ts';
import {
  resolveLogoTokens,
  type AppearanceMode,
  type LogoTokens,
} from '../lib/brand.ts';

export type Theme = {
  bg: string;
  card: string;
  text: string;
  grey: string;
  line: string;
  primary: string;
  onPrimary: string;
};

export const themes: Record<string, Theme> = {
  'Forest Green': {
    bg: '#FFFFFF',
    card: '#F0FDF4',
    text: '#111111',
    grey: '#6B7280',
    line: '#E8EDE9',
    primary: '#0A3D2C',
    onPrimary: '#FFFFFF',
  },
  'Ocean Blue': {
    bg: '#FFFFFF',
    card: '#F0F9FF',
    text: '#111111',
    grey: '#6B7280',
    line: '#E2E8F0',
    primary: '#0369A1',
    onPrimary: '#FFFFFF',
  },
  'Sunset Amber': {
    bg: '#FFFFFF',
    card: '#FFFBEB',
    text: '#111111',
    grey: '#6B7280',
    line: '#EDE5DC',
    primary: '#92400E',
    onPrimary: '#FFFFFF',
  },
  'Royal Purple': {
    bg: '#FFFFFF',
    card: '#F5F3FF',
    text: '#111111',
    grey: '#6B7280',
    line: '#E9E5F2',
    primary: '#6D28D9',
    onPrimary: '#FFFFFF',
  },
  Dark: {
    bg: '#0D1310',
    card: '#171C19',
    text: '#FFFFFF',
    grey: '#A3A3A3',
    line: 'rgba(255,255,255,0.12)',
    primary: '#A8C61A',
    onPrimary: '#062E20',
  },
};

function presetToTheme(
  preset: VusaniThemeConfig,
  isDark: boolean,
  logoTokens: LogoTokens,
  materialYouEnabled: boolean
): Theme {
  if (materialYouEnabled) {
    return {
      bg: logoTokens.surface,
      card: logoTokens.surfaceCard,
      text: logoTokens.wordmark,
      grey: isDark ? '#A3A3A3' : '#6B7280',
      line: isDark ? 'rgba(255,255,255,0.12)' : '#E5E7EB',
      primary: logoTokens.primaryButtonBg,
      onPrimary: logoTokens.primaryButtonText,
    };
  }

  if (isDark) {
    return {
      bg: preset.darkBgColor || '#0D1310',
      card: preset.darkCardColor || '#171C19',
      text: '#FFFFFF',
      grey: '#A3A3A3',
      line: 'rgba(255,255,255,0.12)',
      primary: logoTokens.primaryButtonBg,
      onPrimary: logoTokens.primaryButtonText,
    };
  }

  return (
    themes[preset.presetName] || {
      bg: '#FFFFFF',
      card: preset.creamColor || '#F7F7F0',
      text: '#111111',
      grey: '#6B7280',
      line: '#E8EDE9',
      primary: logoTokens.primaryButtonBg,
      onPrimary: logoTokens.primaryButtonText,
    }
  );
}

interface ThemeContextValue {
  theme: Theme;
  name: string;
  slug: 'forest' | 'ocean' | 'amber' | 'purple';
  isDark: boolean;
  appearanceMode: AppearanceMode;
  materialYouEnabled: boolean;
  materialYouSeedColor: string;
  materialYouKeepBrandTrust: boolean;
  logoTokens: LogoTokens;
  preset: VusaniThemeConfig;
  setName: (nextName: string) => void;
  setDarkMode: (dark: boolean) => void;
  setAppearanceMode: (mode: AppearanceMode) => void;
  setMaterialYou: (enabled: boolean, seedColor?: string, keepBrandTrust?: boolean) => void;
}

const initialTokens = resolveLogoTokens('forest', false);

const ThemeCtx = createContext<ThemeContextValue>({
  theme: themes['Forest Green'],
  name: DEFAULT_THEME.presetName,
  slug: 'forest',
  isDark: false,
  appearanceMode: 'system',
  materialYouEnabled: false,
  materialYouSeedColor: '#6B5344',
  materialYouKeepBrandTrust: true,
  logoTokens: initialTokens,
  preset: DEFAULT_THEME,
  setName: () => {},
  setDarkMode: () => {},
  setAppearanceMode: () => {},
  setMaterialYou: () => {},
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [preset, setPreset] = useState<VusaniThemeConfig>(() => getThemeConfig());
  const [appearanceMode, setAppearanceState] = useState<AppearanceMode>(
    () => getSettings().appearanceMode || 'system'
  );
  const [materialYouEnabled, setMaterialYouEnabledState] = useState<boolean>(
    () => Boolean(getSettings().materialYouEnabled)
  );
  const [materialYouSeedColor, setMaterialYouSeedState] = useState<string>(
    () => getSettings().materialYouSeedColor || '#6B5344'
  );
  const [materialYouKeepBrandTrust, setMaterialYouKeepBrandTrustState] = useState<boolean>(
    () => getSettings().materialYouKeepBrandTrust !== false
  );
  const [isDark, setIsDark] = useState<boolean>(() => resolveEffectiveDarkMode());

  // Subscribe to settings changes
  useEffect(() => {
    return subscribeSettings(() => {
      const s = getSettings();
      setPreset(getThemeConfig());
      setAppearanceState(s.appearanceMode || 'system');
      setMaterialYouEnabledState(Boolean(s.materialYouEnabled));
      setMaterialYouSeedState(s.materialYouSeedColor || '#6B5344');
      setMaterialYouKeepBrandTrustState(s.materialYouKeepBrandTrust !== false);
      setIsDark(resolveEffectiveDarkMode(s));
    });
  }, []);

  // Live phone System light/dark change listener (no restart needed!)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      const s = getSettings();
      if ((s.appearanceMode || 'system') === 'system') {
        const nextDark = mq.matches;
        setIsDark(nextDark);
        if (nextDark) document.documentElement.classList.add('dark');
        else document.documentElement.classList.remove('dark');
      }
    };
    mq.addEventListener?.('change', handleChange);
    return () => mq.removeEventListener?.('change', handleChange);
  }, []);

  const slug = getThemeSlug(preset);
  const logoTokens = useMemo(
    () =>
      resolveLogoTokens(slug, isDark, {
        forceBrand: materialYouEnabled && materialYouKeepBrandTrust ? false : false,
        materialYouEnabled,
        materialYouSeedColor,
      }),
    [slug, isDark, materialYouEnabled, materialYouSeedColor, materialYouKeepBrandTrust]
  );

  // Sync <html> class, CSS variables, and status bar meta color immediately on every change
  useEffect(() => {
    if (isDark) document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
    syncStatusBarMeta(logoTokens.statusBarBg, isDark);
  }, [isDark, logoTokens.statusBarBg]);

  const setName = useCallback((nextName: string) => {
    const lower = nextName.trim().toLowerCase();
    if (lower === 'dark') {
      saveSettings({ appearanceMode: 'dark', darkMode: true });
      setAppearanceState('dark');
      setIsDark(true);
      return;
    }
    const matched =
      THEME_PRESETS.find((p) => p.presetName.toLowerCase() === lower) ||
      THEME_PRESETS.find((p) => getThemeSlug(p) === getThemeSlug({ presetName: nextName })) ||
      DEFAULT_THEME;

    saveThemeConfig(matched);
    applyThemeToDocument(matched);
    setPreset(matched);
  }, []);

  const setAppearanceMode = useCallback((mode: AppearanceMode) => {
    const effDark =
      mode === 'dark'
        ? true
        : mode === 'light'
          ? false
          : typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    saveSettings({ appearanceMode: mode, darkMode: Boolean(effDark) });
    setAppearanceState(mode);
    setIsDark(Boolean(effDark));
  }, []);

  const setDarkMode = useCallback(
    (dark: boolean) => {
      setAppearanceMode(dark ? 'dark' : 'light');
    },
    [setAppearanceMode]
  );

  const setMaterialYou = useCallback(
    (enabled: boolean, seedColor?: string, keepBrandTrust?: boolean) => {
      const nextSeed = seedColor || materialYouSeedColor;
      const nextKeep = keepBrandTrust !== undefined ? keepBrandTrust : materialYouKeepBrandTrust;
      saveSettings({
        materialYouEnabled: enabled,
        materialYouSeedColor: nextSeed,
        materialYouKeepBrandTrust: nextKeep,
      });
      setMaterialYouEnabledState(enabled);
      setMaterialYouSeedState(nextSeed);
      setMaterialYouKeepBrandTrustState(nextKeep);
    },
    [materialYouSeedColor, materialYouKeepBrandTrust]
  );

  const theme = useMemo(
    () => presetToTheme(preset, isDark, logoTokens, materialYouEnabled),
    [preset, isDark, logoTokens, materialYouEnabled]
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      name: preset.presetName,
      slug,
      isDark,
      appearanceMode,
      materialYouEnabled,
      materialYouSeedColor,
      materialYouKeepBrandTrust,
      logoTokens,
      preset,
      setName,
      setDarkMode,
      setAppearanceMode,
      setMaterialYou,
    }),
    [
      theme,
      preset,
      slug,
      isDark,
      appearanceMode,
      materialYouEnabled,
      materialYouSeedColor,
      materialYouKeepBrandTrust,
      logoTokens,
      setName,
      setDarkMode,
      setAppearanceMode,
      setMaterialYou,
    ]
  );

  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
};

export const useTheme = () => useContext(ThemeCtx);
