import React from 'react';
import { useTheme } from '../context/ThemeContext.tsx';
import type { SubdivisionId } from '../lib/brand.ts';
import { VusaniLogo } from './VusaniLogo.tsx';
import { MaskRise } from './MotionPrimitives.tsx';

export const S = {
  pad: 20,
  gap: 16,
  radius: 16,
} as const;

export function Screen({
  title,
  sub,
  action,
  subdivision,
  children,
}: {
  title: string;
  sub?: string;
  action?: React.ReactNode;
  subdivision?: SubdivisionId;
  children: React.ReactNode;
}) {
  const { theme: c } = useTheme();
  return (
    <div className="w-full max-w-4xl mx-auto px-1 sm:px-2 pt-1 sm:pt-3 pb-4 min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {subdivision && <VusaniLogo size={32} subdivision={subdivision} />}
          <div className="min-w-0">
            <h1
              className="text-[24px] leading-[30px] sm:text-[28px] sm:leading-[34px] font-semibold tracking-[-0.025em] whitespace-pre-line break-words"
              style={{ color: c.text }}
            >
              <MaskRise>{title}</MaskRise>
            </h1>
            {!!sub && (
              <p className="text-[14px] leading-[20px] mt-1" style={{ color: c.grey }}>
                {sub}
              </p>
            )}
          </div>
        </div>
        {action && <div className="shrink-0 max-w-full">{action}</div>}
      </div>
      <div className="mt-6 flex flex-col gap-4 min-w-0">{children}</div>
    </div>
  );
}

export function Btn({
  label,
  onPress,
  type = 'button',
  disabled = false,
  variant = 'brand',
  className = '',
}: {
  label: React.ReactNode;
  onPress?: () => void;
  type?: 'button' | 'submit';
  disabled?: boolean;
  variant?: 'brand' | 'subtle';
  className?: string;
}) {
  const { theme: c } = useTheme();
  const isSubtle = variant === 'subtle';

  return (
    <button
      type={type}
      onClick={onPress}
      disabled={disabled}
      style={
        isSubtle
          ? { backgroundColor: c.card, color: c.text, borderColor: c.line }
          : { backgroundColor: c.primary, color: c.onPrimary }
      }
      className={`w-full min-h-[52px] sm:h-[54px] px-6 rounded-[27px] text-[15px] sm:text-[16px] font-semibold inline-flex items-center justify-center gap-2 motion-press hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap ${
        isSubtle ? 'border' : ''
      } ${className}`}
    >
      {label}
    </button>
  );
}

export function Row({
  title,
  sub,
  right,
  onPress,
}: {
  title: string;
  sub?: string;
  right?: React.ReactNode;
  onPress?: () => void;
}) {
  const { theme: c } = useTheme();
  const content = (
    <>
      <div className="flex-1 min-w-0">
        <div className="text-[16px] sm:text-[17px] leading-[24px] font-semibold truncate" style={{ color: c.text }}>
          {title}
        </div>
        {!!sub && (
          <div className="text-[13px] sm:text-[14px] leading-[20px] truncate mt-0.5" style={{ color: c.grey }}>
            {sub}
          </div>
        )}
      </div>
      {right !== undefined && right !== null && right !== '' && (
        <div
          className="text-[15px] sm:text-[16px] leading-[24px] font-semibold tabular-nums shrink-0"
          style={{ color: c.primary }}
        >
          {right}
        </div>
      )}
    </>
  );

  const rowClass = 'w-full flex items-center justify-between gap-3 sm:gap-4 py-3.5 sm:py-4 border-b text-left min-w-0';

  if (onPress) {
    return (
      <button
        type="button"
        onClick={onPress}
        style={{ borderBottomColor: c.line }}
        className={`${rowClass} min-h-[56px] hover:opacity-80 -mx-2 px-2 rounded-xl transition-opacity cursor-pointer`}
      >
        {content}
      </button>
    );
  }

  return (
    <div style={{ borderBottomColor: c.line }} className={rowClass}>
      {content}
    </div>
  );
}

export function Tabs<K extends string>({
  items,
  value,
  setValue,
}: {
  items: readonly K[];
  value: K;
  setValue: (next: K) => void;
}) {
  const { theme: c } = useTheme();
  return (
    <div className="flex items-center gap-5 sm:gap-6 overflow-x-auto no-scrollbar max-w-full">
      {items.map((x) => {
        const active = value === x;
        return (
          <button
            key={x}
            type="button"
            onClick={() => setValue(x)}
            style={{ color: active ? c.primary : c.grey }}
            className={`min-h-[44px] py-1 text-[15px] sm:text-[16px] leading-[24px] whitespace-nowrap shrink-0 transition-opacity hover:opacity-80 cursor-pointer ${
              active ? 'font-semibold' : 'font-normal'
            }`}
          >
            {x}
          </button>
        );
      })}
    </div>
  );
}

export function Search({
  placeholder = 'Search',
  value,
  onChange,
  onKeyDown,
  className = '',
}: {
  placeholder?: string;
  value?: string;
  onChange?: (next: string) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  className?: string;
}) {
  const { theme: c, isDark } = useTheme();
  return (
    <input
      type="text"
      value={value}
      onChange={onChange ? (e) => onChange(e.target.value) : undefined}
      onKeyDown={onKeyDown}
      placeholder={placeholder}
      aria-label={placeholder}
      style={{
        backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#ECEAE3',
        color: c.text,
      }}
      className={`w-full h-[46px] sm:h-[48px] rounded-[14px] px-4 text-[14.5px] sm:text-[15px] placeholder:opacity-60 focus:outline-none focus:ring-2 focus:ring-current/15 transition-shadow ${className}`}
    />
  );
}
