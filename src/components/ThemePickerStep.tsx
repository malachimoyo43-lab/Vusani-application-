import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Moon, Sun } from 'lucide-react';
import {
  APP_FEATURES,
  AppFeatureId,
  applyThemeToDocument,
  getThemeSlug,
  THEME_PRESETS,
  VusaniThemeConfig,
} from '../lib/settings.ts';
import { FeatureIcon } from './featureIcons.tsx';

interface PresetStyleClasses {
  previewBg: string;
  previewAccentText: string;
  description: string;
}

const PRESET_CLASSES: Record<'forest' | 'ocean' | 'amber' | 'purple', PresetStyleClasses> = {
  forest: {
    previewBg: 'bg-[#092A1A]',
    previewAccentText: 'text-[#B7F36B]',
    description: 'Fresh green & lime',
  },
  ocean: {
    previewBg: 'bg-[#082F49]',
    previewAccentText: 'text-[#7DD3FC]',
    description: 'Calm sky & navy',
  },
  amber: {
    previewBg: 'bg-[#451A03]',
    previewAccentText: 'text-[#FCD34D]',
    description: 'Warm gold & amber',
  },
  purple: {
    previewBg: 'bg-[#2E1065]',
    previewAccentText: 'text-[#C4B5FD]',
    description: 'Deep violet & lilac',
  },
};

export interface ThemePickerStepProps {
  pickedFeatureIds: AppFeatureId[];
  initialTheme?: VusaniThemeConfig | null;
  initialDarkMode: boolean;
  requireSelection?: boolean;
  onBack?: () => void;
  onFinish?: (theme: VusaniThemeConfig, darkMode: boolean) => void;
  onInstantChange?: (theme: VusaniThemeConfig, darkMode: boolean) => void;
  onDraftChange?: (theme: VusaniThemeConfig | null, darkMode: boolean) => void;
  finishLabel?: string;
  embedded?: boolean;
}

export const ThemePickerStep: React.FC<ThemePickerStepProps> = ({
  pickedFeatureIds,
  initialTheme = null,
  initialDarkMode,
  requireSelection = false,
  onBack,
  onFinish,
  onInstantChange,
  onDraftChange,
  finishLabel = 'Continue',
  embedded = false,
}) => {
  const [selectedTheme, setSelectedTheme] = useState<VusaniThemeConfig | null>(initialTheme);
  const [darkMode, setDarkMode] = useState<boolean>(initialDarkMode);

  useEffect(() => {
    setSelectedTheme(initialTheme);
  }, [initialTheme]);

  useEffect(() => {
    setDarkMode(initialDarkMode);
  }, [initialDarkMode]);

  const pickPreset = (preset: VusaniThemeConfig) => {
    setSelectedTheme(preset);
    applyThemeToDocument(preset);
    onDraftChange?.(preset, darkMode);
    if (embedded && onInstantChange) {
      onInstantChange(preset, darkMode);
    }
  };

  const toggleDarkMode = (nextDark: boolean) => {
    setDarkMode(nextDark);
    if (typeof document !== 'undefined') {
      if (nextDark) document.documentElement.classList.add('dark');
      else document.documentElement.classList.remove('dark');
    }
    onDraftChange?.(selectedTheme, nextDark);
    if (embedded && onInstantChange && selectedTheme) {
      onInstantChange(selectedTheme, nextDark);
    }
  };

  const selectedSlug = selectedTheme ? getThemeSlug(selectedTheme) : null;
  const activeStyles = selectedSlug ? PRESET_CLASSES[selectedSlug] : PRESET_CLASSES.forest;
  const previewFeatures = APP_FEATURES.filter((f) => pickedFeatureIds.includes(f.id)).slice(0, 4);
  const canFinish = !requireSelection || Boolean(selectedTheme);

  return (
    <div className={embedded ? 'space-y-3' : 'space-y-4'}>
      <div>
        <h3
          className={
            embedded
              ? 'text-sm font-bold text-[#171C19] dark:text-[#F7F7F0]'
              : 'font-display text-xl sm:text-2xl font-bold text-[#171C19] dark:text-[#F7F7F0]'
          }
        >
          Choose 1 of 4 themes
        </h3>
        <p className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65 mt-0.5">
          Tap a theme to preview it live across the entire app. You can change this anytime in Settings.
        </p>
      </div>

      {/* Live Preview */}
      {!embedded && (
        <div
          className={`rounded-2xl p-4 text-white transition-colors ${
            selectedTheme ? activeStyles.previewBg : 'bg-[#171C19]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <p
                className={`text-[11px] font-bold ${
                  selectedTheme ? activeStyles.previewAccentText : 'text-white/70'
                }`}
              >
                {selectedTheme ? selectedTheme.presetName : 'Tap a theme below to apply it'}
              </p>
              <p className="text-sm font-bold mt-0.5">
                {pickedFeatureIds.length} feature{pickedFeatureIds.length === 1 ? '' : 's'} will appear on your app
              </p>
            </div>
            <span className="text-xs text-white/75">{darkMode ? 'Dark mode' : 'Light mode'}</span>
          </div>
          {previewFeatures.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {previewFeatures.map((f) => (
                <div
                  key={f.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/10 text-xs font-semibold text-white"
                >
                  <FeatureIcon
                    id={f.id}
                    className={`w-3.5 h-3.5 ${selectedTheme ? activeStyles.previewAccentText : 'text-white/80'}`}
                  />
                  <span>{f.title}</span>
                </div>
              ))}
              {pickedFeatureIds.length > 4 && (
                <span className="inline-flex items-center px-2 py-1.5 text-xs text-white/75">
                  +{pickedFeatureIds.length - 4} more
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* 4 Theme Presets — swatches use literal preset colours so global overrides never alter them */}
      <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2.5 sm:gap-3">
        {THEME_PRESETS.map((preset) => {
          const slug = getThemeSlug(preset);
          const isSelected = selectedSlug === slug;
          const classes = PRESET_CLASSES[slug];
          return (
            <button
              key={preset.presetName}
              type="button"
              onClick={() => pickPreset(preset)}
              aria-pressed={isSelected}
              className={`relative min-h-[76px] rounded-2xl border-2 p-3.5 flex items-center gap-3 text-left transition-all active:scale-[0.98] ${
                isSelected
                  ? 'border-[#0F5F2F] dark:border-[#B7F36B] bg-[#0F5F2F]/10 dark:bg-[#B7F36B]/15'
                  : 'border-black/10 dark:border-white/10 bg-white dark:bg-[#0D1310] hover:border-black/25 dark:hover:border-white/25'
              }`}
            >
              <span className="flex -space-x-1.5 shrink-0">
                <span
                  className="w-7 h-7 rounded-full border-2 border-white dark:border-[#171C19]"
                  style={{ backgroundColor: preset.primaryColor }}
                />
                <span
                  className="w-7 h-7 rounded-full border-2 border-white dark:border-[#171C19]"
                  style={{ backgroundColor: preset.accentColor }}
                />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-[#171C19] dark:text-[#F7F7F0] truncate">
                  {preset.presetName}
                </p>
                <p className="text-[11px] text-[#171C19]/60 dark:text-[#F7F7F0]/60 truncate">
                  {classes.description}
                </p>
              </div>
              {isSelected && (
                <span className="w-5 h-5 rounded-full bg-[#0F5F2F] dark:bg-[#B7F36B] text-white dark:text-[#092A1A] flex items-center justify-center shrink-0">
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Light / Dark Appearance Toggle */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => toggleDarkMode(false)}
          aria-pressed={!darkMode}
          className={`min-h-[46px] rounded-2xl border-2 px-3 py-2 flex items-center justify-center gap-2 text-xs font-bold transition-colors ${
            !darkMode
              ? 'border-[#0F5F2F] bg-[#0F5F2F]/10 text-[#092A1A] dark:text-[#F7F7F0]'
              : 'border-black/10 dark:border-white/10 bg-white dark:bg-[#0D1310] text-[#171C19]/70 dark:text-[#F7F7F0]/70'
          }`}
        >
          <Sun className="w-4 h-4" /> Light mode
        </button>
        <button
          type="button"
          onClick={() => toggleDarkMode(true)}
          aria-pressed={darkMode}
          className={`min-h-[46px] rounded-2xl border-2 px-3 py-2 flex items-center justify-center gap-2 text-xs font-bold transition-colors ${
            darkMode
              ? 'border-[#B7F36B] bg-[#092A1A] text-[#B7F36B]'
              : 'border-black/10 dark:border-white/10 bg-white dark:bg-[#0D1310] text-[#171C19]/70 dark:text-[#F7F7F0]/70'
          }`}
        >
          <Moon className="w-4 h-4" /> Dark mode
        </button>
      </div>

      {!embedded && (
        <div className="flex items-center gap-2 pt-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="min-h-[46px] px-4 rounded-2xl border border-black/15 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 text-[#171C19] dark:text-[#F7F7F0] hover:bg-black/5 dark:hover:bg-white/5"
            >
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
          )}
          <button
            type="button"
            onClick={() => selectedTheme && onFinish?.(selectedTheme, darkMode)}
            disabled={!canFinish}
            className="flex-1 min-h-[46px] rounded-2xl bg-[#0F5F2F] hover:bg-[#092A1A] text-white text-sm font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {finishLabel}
          </button>
        </div>
      )}
    </div>
  );
};
