import React, { useState } from 'react';
import { CheckCircle2, Smartphone } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.tsx';
import {
  SUBDIVISION_ACCENTS,
  SYSTEM_CONTRAST_AUDIT,
  type SubdivisionId,
} from '../lib/brand.ts';
import { VusaniDigitalLogo, VusaniLogo } from './VusaniLogo.tsx';
import { Card } from './DesignSystem.tsx';

/**
 * Interactive Brand & Adaptive Icon Spec Sheet inside Settings.
 * Lets users visually test Android Themed Icons ON/OFF across light & dark wallpapers,
 * iOS 18 Light/Dark/Tinted variants, Parent Vusani Digital logo, Subdivision marks,
 * and WCAG contrast ratios for every theme (light + dark).
 */
export const BrandSystemPreview: React.FC = () => {
  const { theme: c, isDark } = useTheme();
  const [themedOn, setThemedOn] = useState(false);
  const [wallpaper, setWallpaper] = useState<'light' | 'dark'>('light');
  const subtleBorder = isDark ? c.line : '#E8EDE9';

  const monoBg = wallpaper === 'light' ? '#E9DFD3' : '#2B241E';
  const monoTint = wallpaper === 'light' ? '#3B281B' : '#E7D5C4';
  const stageBg = wallpaper === 'light' ? '#F4EFE8' : '#161311';

  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[16px] font-semibold flex items-center gap-2" style={{ color: c.text }}>
            <Smartphone className="w-4 h-4" style={{ color: c.primary }} />
            App Icons, Brand Marks &amp; Contrast
          </h3>
          <p className="text-[12px]" style={{ color: c.grey }}>
            Pure SVG vector masters — zero leaves, zero extra dots, zero gradients
          </p>
        </div>
      </div>

      {/* Android Themed Icons ON / OFF Interactive Preview */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] font-semibold" style={{ color: c.text }}>
            Android Adaptive Icon (3 layers)
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setThemedOn((v) => !v)}
              className="px-3 h-8 rounded-full border text-[12px] font-semibold cursor-pointer"
              style={{
                borderColor: themedOn ? c.primary : subtleBorder,
                backgroundColor: themedOn ? `${c.primary}1A` : 'transparent',
                color: themedOn ? c.primary : c.text,
              }}
            >
              Themed Icons: {themedOn ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => setWallpaper((w) => (w === 'light' ? 'dark' : 'light'))}
              className="px-3 h-8 rounded-full border text-[12px] font-semibold cursor-pointer"
              style={{ borderColor: subtleBorder, color: c.text }}
            >
              {wallpaper === 'light' ? 'Light Wallpaper' : 'Dark Wallpaper'}
            </button>
          </div>
        </div>

        <div
          className="rounded-[18px] p-4 flex flex-wrap items-center justify-around gap-4 border transition-colors"
          style={{ backgroundColor: stageBg, borderColor: subtleBorder }}
        >
          {/* Live Home Screen Icon Simulation */}
          <div className="flex flex-col items-center gap-1.5">
            {themedOn ? (
              <div
                className="w-16 h-16 rounded-full flex items-center justify-center shadow-sm"
                style={{ backgroundColor: monoBg }}
              >
                <VusaniLogo size={54} variant="adaptive-monochrome" monoColor={monoTint} showBackground={false} />
              </div>
            ) : (
              <div
                className="w-16 h-16 rounded-full flex items-center justify-center shadow-sm"
                style={{ backgroundColor: '#0A3D2C' }}
              >
                <VusaniLogo size={54} variant="adaptive-foreground" showBackground={false} />
              </div>
            )}
            <span
              className="text-[11px] font-medium"
              style={{ color: wallpaper === 'light' ? '#1C1917' : '#F5F5F4' }}
            >
              Vusani
            </span>
          </div>

          {/* 3 Layer Breakdown */}
          <div className="flex items-center gap-3">
            <div className="flex flex-col items-center gap-1">
              <div
                className="w-12 h-12 rounded-[12px] border border-dashed flex items-center justify-center"
                style={{ borderColor: wallpaper === 'light' ? '#9CA3AF' : '#57534E', backgroundColor: '#0A3D2C22' }}
              >
                <VusaniLogo size={42} variant="adaptive-foreground" showBackground={false} />
              </div>
              <span className="text-[10px]" style={{ color: wallpaper === 'light' ? '#44403C' : '#D6D3D1' }}>
                Foreground
              </span>
            </div>
            <div className="flex flex-col items-center gap-1">
              <div className="w-12 h-12 rounded-[12px]" style={{ backgroundColor: '#0A3D2C' }} />
              <span className="text-[10px]" style={{ color: wallpaper === 'light' ? '#44403C' : '#D6D3D1' }}>
                Background
              </span>
            </div>
            <div className="flex flex-col items-center gap-1">
              <div
                className="w-12 h-12 rounded-[12px] border border-dashed flex items-center justify-center bg-white"
                style={{ borderColor: '#9CA3AF' }}
              >
                <VusaniLogo size={42} variant="adaptive-monochrome" monoColor="#000000" showBackground={false} />
              </div>
              <span className="text-[10px]" style={{ color: wallpaper === 'light' ? '#44403C' : '#D6D3D1' }}>
                Monochrome
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* iOS 18 Icon Variants */}
      <div className="space-y-2">
        <p className="text-[13px] font-semibold" style={{ color: c.text }}>
          iOS 18 Icon Variants (Xcode Asset Catalog)
        </p>
        <div className="flex flex-wrap items-center gap-5">
          {[
            { label: 'Light', variant: 'ios-light' as const },
            { label: 'Dark', variant: 'ios-dark' as const },
            { label: 'Tinted', variant: 'ios-tinted' as const },
          ].map((item) => (
            <div key={item.label} className="flex flex-col items-center gap-1.5">
              <VusaniLogo size={54} variant={item.variant} cornerRadius={22} />
              <span className="text-[11px]" style={{ color: c.grey }}>
                {item.label}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Parent Brand: Vusani Digital + Subdivision Tool Marks */}
      <div className="space-y-3 pt-3 border-t" style={{ borderColor: subtleBorder }}>
        <p className="text-[13px] font-semibold" style={{ color: c.text }}>
          Parent Brand (Legal, Invoices, Website)
        </p>
        <div
          className="p-3.5 rounded-[14px] border inline-block"
          style={{ backgroundColor: '#FFFFFF', borderColor: '#E8EDE9' }}
        >
          <VusaniDigitalLogo height={38} />
        </div>

        <p className="text-[13px] font-semibold pt-1" style={{ color: c.text }}>
          Subdivision Tool Header Marks (contrast-safe node accent)
        </p>
        <div className="flex flex-wrap gap-3">
          {(['app', 'pay', 'market', 'learn', 'studios'] as SubdivisionId[]).map((sub) => (
            <div
              key={sub}
              className="px-3 py-2 rounded-[14px] border flex items-center gap-2"
              style={{ borderColor: subtleBorder }}
            >
              <VusaniLogo size={28} subdivision={sub} />
              <span className="text-[12px] font-semibold" style={{ color: c.text }}>
                {SUBDIVISION_ACCENTS[sub].label}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Live WCAG Contrast Audit */}
      <div className="space-y-2 pt-3 border-t" style={{ borderColor: subtleBorder }}>
        <p className="text-[13px] font-semibold" style={{ color: c.text }}>
          Theme Contrast Audit (Mark ≥ 3:1 · Wordmark ≥ 4.5:1)
        </p>
        <div className="grid sm:grid-cols-2 gap-2 text-[11px]">
          {SYSTEM_CONTRAST_AUDIT.map((row) => (
            <div
              key={`${row.slug}-${row.mode}`}
              className="px-3 py-2 rounded-[12px] border flex items-center justify-between gap-2"
              style={{ borderColor: subtleBorder }}
            >
              <span className="font-semibold capitalize" style={{ color: c.text }}>
                {row.slug} · {row.mode}
              </span>
              <span className="font-mono-num flex items-center gap-1" style={{ color: row.passMark && row.passWordmark ? '#15803D' : '#DC2626' }}>
                <CheckCircle2 className="w-3.5 h-3.5" />
                L:{row.leftVsBg} R:{row.rightVsBg} W:{row.wordmarkVsSurface}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
};
