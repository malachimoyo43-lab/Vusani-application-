import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  THEME_PRESETS,
  DEFAULT_THEME,
  applyAppearanceToDocument,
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
  'Ink & Clay': {
    bg: 'var(--bg)',
    card: 'var(--card)',
    text: 'var(--text)',
    grey: 'var(--muted)',
    line: 'var(--border)',
    primary: '#1C1917',
    onPrimary: '#FFFCF7',
  },
  'Ocean Blue': {
    bg: 'var(--bg)',
    card: 'var(--card)',
    text: 'var(--text)',
    grey: 'var(--muted)',
    line: 'var(--border)',
    primary: '#0369A1',
    onPrimary: '#FFFFFF',
  },
  'Sunset Amber': {
    bg: 'var(--bg)',
    card: 'var(--card)',
    text: 'var(--text)',
    grey: 'var(--muted)',
    line: 'var(--border)',
    primary: '#92400E',
    onPrimary: '#FFFFFF',
  },
  'Royal Purple': {
    bg: 'var(--bg)',
    card: 'var(--card)',
    text: 'var(--text)',
    grey: 'var(--muted)',
    line: 'var(--border)',
    primary: '#6D28D9',
    onPrimary: '#FFFFFF',
  },
  Dark: {
    bg: 'var(--bg)',
    card: 'var(--card)',
    text: 'var(--text)',
    grey: 'var(--muted)',
    line: 'var(--border)',
    primary: '#C2512C',
    onPrimary: '#FFFFFF',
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
      grey: 'var(--muted)',
      line: 'var(--border)',
      primary: logoTokens.primaryButtonBg,
      onPrimary: logoTokens.primaryButtonText,
    };
  }

  if (isDark) {
    return {
      bg: 'var(--bg)',
      card: 'var(--card)',
      text: 'var(--text)',
      grey: 'var(--muted)',
      line: 'var(--border)',
      primary: logoTokens.primaryButtonBg,
      onPrimary: logoTokens.primaryButtonText,
    };
  }

  return (
    themes[preset.presetName] || {
      bg: 'var(--bg)',
      card: 'var(--card)',
      text: 'var(--text)',
      grey: 'var(--muted)',
      line: 'var(--border)',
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
  theme: themes['Ink & Clay'],
  name: DEFAULT_THEME.presetName,
  slug: 'forest',
  isDark: false,
  appearanceMode: 'light',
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
    () => getSettings().appearanceMode || 'light'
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
      setAppearanceState(s.appearanceMode || 'light');
      setMaterialYouEnabledState(Boolean(s.materialYouEnabled));
      setMaterialYouSeedState(s.materialYouSeedColor || '#6B5344');
      setMaterialYouKeepBrandTrustState(s.materialYouKeepBrandTrust !== false);
      setIsDark(resolveEffectiveDarkMode(s));
    });
  }, []);

  // Live phone System light/dark change listener (only when user explicitly selects 'system')
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      const s = getSettings();
      if (s.appearanceMode === 'system') {
        const nextDark = mq.matches;
        setIsDark(nextDark);
        applyAppearanceToDocument(nextDark);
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

  // Sync <html> data-theme + .dark class + CSS tokens + status bar meta color immediately on every change
  useEffect(() => {
    applyAppearanceToDocument(isDark);
    applyThemeToDocument(preset);
    syncStatusBarMeta(logoTokens.statusBarBg, isDark);
  }, [isDark, preset, logoTokens.statusBarBg]);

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
