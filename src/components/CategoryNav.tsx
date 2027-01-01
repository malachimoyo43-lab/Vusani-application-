import React from 'react';
import { ChevronDown, ChevronRight, LayoutGrid } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.tsx';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import type { SubdivisionId } from '../lib/brand.ts';
import { VusaniLogo } from './VusaniLogo.tsx';
import { BottomSheet } from './DesignSystem.tsx';

export interface CategoryNavItem<T extends string = string> {
  id: T;
  label: string;
  subtitle?: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  /** Up to 3 main items shown on category landing screen. */
  primary?: boolean;
}

/**
 * Minimal Apple-style category header:
 * category logo left, small grid/chevron switcher button beside logo,
 * title (category name on landing, or selected feature name inside a feature).
 */
export const CategoryHeader: React.FC<{
  subdivision: SubdivisionId;
  title: string;
  subtitle?: string;
  onOpenSwitcher: () => void;
  switcherAriaLabel?: string;
  action?: React.ReactNode;
}> = ({
  subdivision,
  title,
  subtitle,
  onOpenSwitcher,
  switcherAriaLabel = 'Switch feature',
  action,
}) => {
  const { theme: c } = useTheme();
  return (
    <header className="flex items-start justify-between gap-3 pt-1 pb-2">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <div className="shrink-0">
          <VusaniLogo size={28} subdivision={subdivision} />
        </div>
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onOpenSwitcher();
          }}
          aria-label={switcherAriaLabel}
          className="h-9 px-2 rounded-[10px] inline-flex items-center gap-1 shrink-0 cursor-pointer transition-opacity active:opacity-65 hover:opacity-80"
          style={{
            backgroundColor: 'var(--vusani-stone)',
            color: c.text,
          }}
        >
          <LayoutGrid className="w-4 h-4" strokeWidth={1.9} />
          <ChevronDown className="w-3.5 h-3.5 opacity-70" strokeWidth={2} />
        </button>
        <div className="min-w-0 flex-1 pl-1 text-left">
          <h1
            className="font-bold tracking-[-0.03em] leading-[30px] truncate"
            style={{ fontSize: 24, color: c.text }}
          >
            {title}
          </h1>
          {subtitle && (
            <p
              className="leading-[19px] mt-0.5 truncate"
              style={{ fontSize: 13, color: c.grey }}
            >
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {action && <div className="shrink-0 mt-0.5">{action}</div>}
    </header>
  );
};

/**
 * Plain Apple list rows for category landing screens (max 3 main items).
 * Zero cards, zero borders, zero boxes.
 */
export function CategoryList<T extends string>({
  items,
  onSelect,
}: {
  items: Array<CategoryNavItem<T>>;
  onSelect: (id: T) => void;
}) {
  const { theme: c } = useTheme();
  return (
    <div className="space-y-1 pt-1">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onSelect(item.id);
            }}
            className="w-full min-h-[56px] py-3 flex items-center justify-between gap-3 text-left cursor-pointer transition-opacity active:opacity-65 hover:opacity-80"
          >
            <span className="flex items-center gap-3.5 min-w-0">
              <span
                className="w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--vusani-stone)', color: c.text }}
              >
                <Icon className="w-[18px] h-[18px]" strokeWidth={1.8} />
              </span>
              <span className="min-w-0">
                <span className="block text-[17px] leading-[22px] font-medium truncate" style={{ color: c.text }}>
                  {item.label}
                </span>
                {item.subtitle && (
                  <span className="block text-[14px] leading-[19px] truncate" style={{ color: c.grey }}>
                    {item.subtitle}
                  </span>
                )}
              </span>
            </span>
            <ChevronRight className="w-4 h-4 shrink-0" style={{ color: c.grey }} />
          </button>
        );
      })}
    </div>
  );
}

/**
 * Bottom sheet listing all features in a category as simple Apple list rows:
 * icon/logo + name + chevron. Zero cards, zero borders.
 */
export function CategorySheet<T extends string>({
  open,
  onClose,
  title,
  items,
  activeId,
  onSelect,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  items: Array<CategoryNavItem<T>>;
  activeId: T | null;
  onSelect: (id: T) => void;
  footer?: React.ReactNode;
}) {
  const { theme: c } = useTheme();
  return (
    <BottomSheet open={open} onClose={onClose} title={title}>
      <div className="space-y-1">
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onClose();
                onSelect(item.id);
              }}
              className="w-full min-h-[52px] py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer transition-opacity active:opacity-65 hover:opacity-80"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span
                  className="w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: active ? `${c.primary}18` : 'var(--vusani-stone)',
                    color: active ? c.primary : c.text,
                  }}
                >
                  <Icon className="w-[17px] h-[17px]" strokeWidth={active ? 2.2 : 1.8} />
                </span>
                <span className="min-w-0">
                  <span
                    className="block text-[16px] leading-[21px] truncate"
                    style={{
                      color: active ? c.primary : c.text,
                      fontWeight: active ? 600 : 400,
                    }}
                  >
                    {item.label}
                  </span>
                  {item.subtitle && (
                    <span className="block text-[13px] leading-[17px] truncate" style={{ color: c.grey }}>
                      {item.subtitle}
                    </span>
                  )}
                </span>
              </span>
              <ChevronRight
                className="w-4 h-4 shrink-0"
                style={{ color: active ? c.primary : c.grey }}
              />
            </button>
          );
        })}
        {footer && <div className="pt-4">{footer}</div>}
      </div>
    </BottomSheet>
  );
}
