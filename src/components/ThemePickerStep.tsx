import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Monitor, Moon, Palette, Sun } from 'lucide-react';
import {
  applyThemeToDocument,
  getSettings,
  getThemeSlug,
  saveSettings,
  THEME_PRESETS,
  VusaniThemeConfig,
} from '../lib/settings.ts';
import {
  MATERIAL_YOU_WALLPAPER_SEEDS,
  resolveLogoTokens,
  type AppearanceMode,
} from '../lib/brand.ts';
import { VusaniLogo } from './VusaniLogo.tsx';

export interface ThemePickerStepProps {
  pickedFeatureIds: string[];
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

const PRESET_META: Record<'forest' | 'ocean' | 'amber' | 'purple', string> = {
  forest: 'Brand forest & lime',
  ocean: 'Deep ocean & cyan',
  amber: 'Dark amber & gold',
  purple: 'Deep violet & lilac',
};

export const ThemePickerStep: React.FC<ThemePickerStepProps> = ({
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
  const [appearanceMode, setAppearanceMode] = useState<AppearanceMode>(
    () => getSettings().appearanceMode || 'system'
  );
  const [materialYouEnabled, setMaterialYouEnabled] = useState<boolean>(
    () => Boolean(getSettings().materialYouEnabled)
  );
  const [seedColor, setSeedColor] = useState<string>(
    () => getSettings().materialYouSeedColor || '#6B5344'
  );
  const [keepBrandTrust, setKeepBrandTrust] = useState<boolean>(
    () => getSettings().materialYouKeepBrandTrust !== false
  );

  useEffect(() => {
    setSelectedTheme(initialTheme);
  }, [initialTheme]);

  const effectiveDark =
    appearanceMode === 'dark'
      ? true
      : appearanceMode === 'light'
        ? false
        : typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
          ? true
          : initialDarkMode;

  const selectedSlug = selectedTheme ? getThemeSlug(selectedTheme) : 'forest';
  const previewTokens = resolveLogoTokens(selectedSlug, effectiveDark, {
    materialYouEnabled,
    materialYouSeedColor: seedColor,
  });

  const pickPreset = (preset: VusaniThemeConfig) => {
    setSelectedTheme(preset);
    if (materialYouEnabled) {
      setMaterialYouEnabled(false);
      saveSettings({ materialYouEnabled: false });
    }
    applyThemeToDocument(preset);
    onDraftChange?.(preset, effectiveDark);
    if (embedded && onInstantChange) {
      onInstantChange(preset, effectiveDark);
    }
  };

  const changeAppearance = (mode: AppearanceMode) => {
    setAppearanceMode(mode);
    const nextDark =
      mode === 'dark'
        ? true
        : mode === 'light'
          ? false
          : Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    saveSettings({ appearanceMode: mode, darkMode: nextDark });
    onDraftChange?.(selectedTheme, nextDark);
    if (embedded && onInstantChange && selectedTheme) {
      onInstantChange(selectedTheme, nextDark);
    }
  };

  const toggleMaterialYou = (enabled: boolean, nextSeed?: string, nextKeep?: boolean) => {
    const seed = nextSeed || seedColor;
    const keep = nextKeep !== undefined ? nextKeep : keepBrandTrust;
    setMaterialYouEnabled(enabled);
    setSeedColor(seed);
    setKeepBrandTrust(keep);
    saveSettings({
      materialYouEnabled: enabled,
      materialYouSeedColor: seed,
      materialYouKeepBrandTrust: keep,
    });
  };

  const canFinish = !requireSelection || Boolean(selectedTheme);

  return (
    <div className={embedded ? 'space-y-3.5' : 'space-y-4'}>
      <div>
        <h3
          className={
            embedded
              ? 'text-sm font-bold text-[#171C19] dark:text-[#F7F7F0]'
              : 'font-display text-xl sm:text-2xl font-bold text-[#171C19] dark:text-[#F7F7F0]'
          }
        >
          Theme &amp; Appearance
        </h3>
        <p className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65 mt-0.5">
          Logo, buttons, and status bar adapt instantly with no restart.
        </p>
      </div>

      {/* REAL Live Mini App Preview: Header + Adaptive Logo + Card + Primary Button */}
      <div
        className="rounded-[20px] border overflow-hidden transition-colors"
        style={{
          backgroundColor: previewTokens.surface,
          borderColor: effectiveDark ? 'rgba(255,255,255,0.14)' : '#E5E7EB',
        }}
      >
        {/* Mini App Header */}
        <div
          className="px-3.5 py-2.5 border-b flex items-center justify-between gap-2"
          style={{
            backgroundColor: previewTokens.statusBarBg,
            borderColor: effectiveDark ? 'rgba(255,255,255,0.1)' : '#E8EDE9',
          }}
        >
          <div className="flex items-center gap-2">
            <VusaniLogo size={26} tokens={previewTokens} />
            <span
              className="font-display text-[15px] font-bold tracking-tight"
              style={{ color: previewTokens.wordmark }}
            >
              Vusani
            </span>
          </div>
          <span
            className="px-2 py-0.5 rounded-full text-[10px] font-semibold"
            style={{
              backgroundColor: effectiveDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.06)',
              color: previewTokens.wordmark,
            }}
          >
            {appearanceMode === 'system' ? 'System' : effectiveDark ? 'Dark' : 'Light'}
          </span>
        </div>

        {/* Mini Card + Primary Button */}
        <div className="p-3.5 space-y-2.5">
          <div
            className="rounded-[14px] p-3 border flex items-center justify-between gap-3"
            style={{
              backgroundColor: previewTokens.surfaceCard,
              borderColor: effectiveDark ? 'rgba(255,255,255,0.1)' : '#E8EDE9',
            }}
          >
            <div>
              <p className="text-[11px]" style={{ color: effectiveDark ? '#A3A3A3' : '#6B7280' }}>
                Today&apos;s balance
              </p>
              <p className="text-[16px] font-bold font-mono-num" style={{ color: '#15803D' }}>
                +$42.00
              </p>
            </div>
            <button
              type="button"
              tabIndex={-1}
              className="px-3.5 h-9 rounded-[12px] text-[12px] font-bold pointer-events-none"
              style={{
                backgroundColor: previewTokens.primaryButtonBg,
                color: previewTokens.primaryButtonText,
              }}
            >
              Add Sale
            </button>
          </div>
        </div>
      </div>

      {/* 4 Theme Presets */}
      <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2.5">
        {THEME_PRESETS.map((preset) => {
          const slug = getThemeSlug(preset);
          const isSelected = !materialYouEnabled && selectedSlug === slug;
          const t = resolveLogoTokens(slug, effectiveDark);
          return (
            <button
              key={preset.presetName}
              type="button"
              onClick={() => pickPreset(preset)}
              aria-pressed={isSelected}
              className="relative min-h-[68px] rounded-[16px] border-2 p-3 flex items-center gap-3 text-left transition-all cursor-pointer active:scale-[0.98]"
              style={{
                borderColor: isSelected ? t.primaryButtonBg : effectiveDark ? 'rgba(255,255,255,0.12)' : '#E8EDE9',
                backgroundColor: effectiveDark ? t.surfaceCard : '#FFFFFF',
              }}
            >
              <VusaniLogo size={34} tokens={t} />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-bold truncate" style={{ color: effectiveDark ? '#FFFFFF' : '#171C19' }}>
                  {preset.presetName}
                </p>
                <p className="text-[11px] truncate" style={{ color: effectiveDark ? '#A3A3A3' : '#6B7280' }}>
                  {PRESET_META[slug]}
                </p>
              </div>
              {isSelected && (
                <span
                  className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
                  style={{ backgroundColor: t.primaryButtonBg, color: t.primaryButtonText }}
                >
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Appearance Mode: System (default) / Light / Dark */}
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            { id: 'system', label: 'System', icon: Monitor },
            { id: 'light', label: 'Light', icon: Sun },
            { id: 'dark', label: 'Dark', icon: Moon },
          ] as const
        ).map((opt) => {
          const Icon = opt.icon;
          const active = appearanceMode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => changeAppearance(opt.id)}
              aria-pressed={active}
              className="min-h-[44px] rounded-[14px] border-2 px-2 py-2 flex items-center justify-center gap-1.5 text-[12px] font-bold transition-colors cursor-pointer"
              style={{
                borderColor: active ? previewTokens.primaryButtonBg : effectiveDark ? 'rgba(255,255,255,0.12)' : '#E8EDE9',
                backgroundColor: active ? `${previewTokens.primaryButtonBg}1A` : effectiveDark ? '#171C19' : '#FFFFFF',
                color: active ? (effectiveDark ? '#FFFFFF' : previewTokens.primaryButtonBg) : effectiveDark ? '#A3A3A3' : '#4B5563',
              }}
            >
              <Icon className="w-3.5 h-3.5" /> {opt.label}
            </button>
          );
        })}
      </div>

      {/* Optional Material You Dynamic Colour Toggle (Android Wallpaper Palette) */}
      <div
        className="p-3.5 rounded-[16px] border space-y-2.5"
        style={{
          borderColor: effectiveDark ? 'rgba(255,255,255,0.12)' : '#E8EDE9',
          backgroundColor: effectiveDark ? 'rgba(255,255,255,0.03)' : '#F8FAF8',
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Palette className="w-4 h-4 shrink-0" style={{ color: previewTokens.primaryButtonBg }} />
            <div className="min-w-0">
              <p className="text-[13px] font-semibold" style={{ color: effectiveDark ? '#FFFFFF' : '#171C19' }}>
                Material You Dynamic Colour
              </p>
              <p className="text-[11px]" style={{ color: effectiveDark ? '#A3A3A3' : '#6B7280' }}>
                Buttons &amp; accents follow wallpaper; money green/red stays brand
              </p>
            </div>
          </div>
          <input
            type="checkbox"
            checked={materialYouEnabled}
            onChange={(e) => toggleMaterialYou(e.target.checked)}
            className="w-4 h-4 cursor-pointer"
          />
        </div>

        {materialYouEnabled && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {MATERIAL_YOU_WALLPAPER_SEEDS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => toggleMaterialYou(true, s.hex)}
                className="px-2.5 py-1.5 rounded-full border flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer"
                style={{
                  borderColor: seedColor === s.hex ? previewTokens.primaryButtonBg : 'transparent',
                  backgroundColor: effectiveDark ? 'rgba(255,255,255,0.08)' : '#FFFFFF',
                }}
              >
                <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: s.hex }} />
                {s.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {!embedded && (
        <div className="flex items-center gap-2 pt-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="min-h-[46px] px-4 rounded-2xl border border-black/15 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 text-[#171C19] dark:text-[#F7F7F0] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
          )}
          <button
            type="button"
            onClick={() => selectedTheme && onFinish?.(selectedTheme, effectiveDark)}
            disabled={!canFinish}
            className="flex-1 min-h-[46px] rounded-2xl text-sm font-bold transition-colors disabled:opacity-40 cursor-pointer"
            style={{
              backgroundColor: previewTokens.primaryButtonBg,
              color: previewTokens.primaryButtonText,
            }}
          >
            {finishLabel}
          </button>
        </div>
      )}
    </div>
  );
};
