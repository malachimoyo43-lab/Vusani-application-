import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  THEME_PRESETS,
  DEFAULT_THEME,
  applyThemeToDocument,
  getSettings,
  getThemeConfig,
  getThemeSlug,
  saveSettings,
  saveThemeConfig,
  subscribeSettings,
  type VusaniThemeConfig,
} from '../lib/settings.ts';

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
    grey: '#8A8A8A',
    line: '#EEEEEE',
    primary: '#0F5F2F',
    onPrimary: '#FFFFFF',
  },
  'Ocean Blue': {
    bg: '#FFFFFF',
    card: '#F0F9FF',
    text: '#111111',
    grey: '#8A8A8A',
    line: '#EEEEEE',
    primary: '#0369A1',
    onPrimary: '#FFFFFF',
  },
  'Sunset Amber': {
    bg: '#FFFFFF',
    card: '#FFFBEB',
    text: '#111111',
    grey: '#8A8A8A',
    line: '#EEEEEE',
    primary: '#B45309',
    onPrimary: '#FFFFFF',
  },
  'Royal Purple': {
    bg: '#FFFFFF',
    card: '#F6F2FF',
    text: '#111111',
    grey: '#8A8A8A',
    line: '#EEEEEE',
    primary: '#6D28D9',
    onPrimary: '#FFFFFF',
  },
  Green: {
    bg: '#FFFFFF',
    card: '#F0FDF4',
    text: '#111111',
    grey: '#8A8A8A',
    line: '#EEEEEE',
    primary: '#16A34A',
    onPrimary: '#FFFFFF',
  },
  Purple: {
    bg: '#FFFFFF',
    card: '#F6F2FF',
    text: '#111111',
    grey: '#8A8A8A',
    line: '#EEEEEE',
    primary: '#7C3AED',
    onPrimary: '#FFFFFF',
  },
  Dark: {
    bg: '#111111',
    card: '#1C1C1C',
    text: '#FFFFFF',
    grey: '#A3A3A3',
    line: '#2A2A2A',
    primary: '#B7F36B',
    onPrimary: '#092A1A',
  },
};

function presetToTheme(preset: VusaniThemeConfig, isDark: boolean): Theme {
  if (isDark) {
    return {
      bg: preset.darkBgColor || '#111111',
      card: preset.darkCardColor || '#1C1C1C',
      text: '#FFFFFF',
      grey: '#A3A3A3',
      line: 'rgba(255,255,255,0.12)',
      primary: preset.accentColor || '#B7F36B',
      onPrimary: preset.deepColor || '#111111',
    };
  }

  return (
    themes[preset.presetName] || {
      bg: '#FFFFFF',
      card: preset.creamColor || '#F6F6F6',
      text: '#111111',
      grey: '#8A8A8A',
      line: '#EEEEEE',
      primary: preset.primaryColor || '#0F5F2F',
      onPrimary: '#FFFFFF',
    }
  );
}

interface ThemeContextValue {
  theme: Theme;
  name: string;
  isDark: boolean;
  preset: VusaniThemeConfig;
  setName: (nextName: string) => void;
  setDarkMode: (dark: boolean) => void;
}

const ThemeCtx = createContext<ThemeContextValue>({
  theme: themes['Forest Green'],
  name: DEFAULT_THEME.presetName,
  isDark: false,
  preset: DEFAULT_THEME,
  setName: () => {},
  setDarkMode: () => {},
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [preset, setPreset] = useState<VusaniThemeConfig>(() => getThemeConfig());
  const [isDark, setIsDark] = useState<boolean>(() => Boolean(getSettings().darkMode));

  useEffect(() => {
    return subscribeSettings(() => {
      setPreset(getThemeConfig());
      setIsDark(Boolean(getSettings().darkMode));
    });
  }, []);

  const setName = useCallback((nextName: string) => {
    const lower = nextName.trim().toLowerCase();
    if (lower === 'dark') {
      saveSettings({ darkMode: true });
      document.documentElement.classList.add('dark');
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

  const setDarkMode = useCallback((dark: boolean) => {
    saveSettings({ darkMode: dark });
    if (dark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    setIsDark(dark);
  }, []);

  const theme = useMemo(() => presetToTheme(preset, isDark), [preset, isDark]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      name: preset.presetName,
      isDark,
      preset,
      setName,
      setDarkMode,
    }),
    [theme, preset, isDark, setName, setDarkMode]
  );

  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
};

export const useTheme = () => useContext(ThemeCtx);
