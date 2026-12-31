import React, { ReactNode } from 'react';

// ---------- THEME TOKENS (linked to Vusani's live 4-theme CSS variables) ----------
export const theme = {
  colors: {
    background: 'var(--bg)',
    text: 'var(--text)',
    muted: 'var(--muted)',
    card: 'var(--card)',
    border: 'var(--border)',
    dark: 'var(--vusani-deep, #062E20)',
    accent: 'var(--vusani-forest, #0A3D2C)',
    accentBright: 'var(--accent, #A8D81A)',
    iconBg: 'color-mix(in srgb, var(--vusani-forest, #0A3D2C) 12%, transparent)',
    glass: 'color-mix(in srgb, var(--card) 82%, transparent)',
  },
  spacing: {
    screen: 20,
    gap: 12,
    section: 24,
  },
  radius: {
    banner: 28,
    card: 22,
    icon: 16,
    pill: 99,
  },
  text: {
    small: 'text-[15px] text-[var(--muted)]',
    title:
      'font-display text-3xl sm:text-[38px] sm:leading-[44px] font-bold tracking-[-0.02em] text-[var(--text)]',
    cardTitle: 'text-base sm:text-[18px] font-semibold text-[var(--text)]',
    body: 'text-[15px] sm:text-[16px] leading-[23px] text-white',
    bodyMuted: 'text-[15px] sm:text-[16px] leading-[23px] text-white/70',
    button: 'text-[14px] sm:text-[15px] font-semibold text-[var(--text)]',
  },
};

// ---------- SCREEN ----------
export function ScreenLayout({
  header,
  top,
  banner,
  children,
  bottomBar,
  className = '',
}: {
  header?: ReactNode;
  top?: ReactNode;
  banner?: ReactNode;
  children?: ReactNode;
  bottomBar?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`relative min-h-dvh w-full overflow-x-clip ${className}`}
      style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
    >
      <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-6 pt-5 sm:pt-8 pb-28 sm:pb-32 space-y-6">
        {header && (
          <div className="flex items-center justify-between gap-3">{header}</div>
        )}
        {top && <div className="space-y-2 pt-2 sm:pt-4">{top}</div>}
        {banner}
        {children && (
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
            {children}
          </div>
        )}
      </div>
      {bottomBar}
    </div>
  );
}

// ---------- HEADER: left / right only ----------
export function HeaderLayout({
  left,
  right,
}: {
  left?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <>
      <div className="min-w-0 flex items-center gap-2.5">{left}</div>
      <div className="shrink-0 flex items-center gap-2">{right}</div>
    </>
  );
}

export function AvatarLayout({
  imageSrc,
  alt = 'Profile avatar',
  fallback,
  onClick,
}: {
  imageSrc?: string;
  alt?: string;
  fallback?: ReactNode;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={alt}
      className="w-11 h-11 rounded-full overflow-hidden shrink-0 border flex items-center justify-center transition-transform active:scale-95 hover:opacity-95"
      style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
    >
      {imageSrc ? (
        <img src={imageSrc} alt={alt} className="w-full h-full object-cover" />
      ) : (
        fallback
      )}
    </button>
  );
}

// ---------- BANNER: dark card, content left, graphic right ----------
export function BannerLayout({
  children,
  button,
  imageSrc,
  imageAlt = '',
  graphic,
  onPress,
  className = '',
}: {
  children?: ReactNode;
  button?: ReactNode;
  imageSrc?: string;
  imageAlt?: string;
  graphic?: ReactNode;
  onPress?: () => void;
  className?: string;
}) {
  return (
    <div
      className={`relative overflow-hidden flex flex-col md:flex-row md:items-center justify-between gap-6 bg-[#0A0A0A] text-white rounded-[28px] p-6 sm:p-8 min-h-[210px] sm:min-h-[235px] border border-white/10 shadow-[0_18px_40px_rgba(0,0,0,0.22)] ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#B7F36B]/15 blur-3xl"
      />
      <div className="relative z-10 flex-1 min-w-0 flex flex-col justify-between gap-5">
        <div className="space-y-2">{children}</div>
        {button && (
          <div className="flex flex-wrap items-center gap-2.5">
            {onPress ? (
              <button
                type="button"
                onClick={onPress}
                data-keep-light="true"
                className="self-start inline-flex items-center gap-2 bg-white hover:opacity-90 px-5 py-2.5 rounded-full text-xs sm:text-[14px] font-semibold shadow-sm transition-transform active:scale-95"
                style={{ color: 'var(--vusani-deep)' }}
              >
                {button}
              </button>
            ) : (
              button
            )}
          </div>
        )}
      </div>
      {graphic ? (
        <div className="relative z-10 w-full md:w-auto shrink-0 flex items-center justify-center md:justify-end">
          {graphic}
        </div>
      ) : imageSrc ? (
        <img
          src={imageSrc}
          alt={imageAlt}
          className="relative z-10 w-[180px] h-[180px] sm:w-[210px] sm:h-[210px] rounded-2xl object-contain self-center shrink-0 mix-blend-lighten"
        />
      ) : null}
    </div>
  );
}

// ---------- GRID CARD: tinted icon box top, label below ----------
export function GridCardLayout({
  icon,
  children,
  onClick,
  className = '',
}: {
  icon?: ReactNode;
  children?: ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group w-full text-left rounded-[22px] border p-4 sm:p-5 flex flex-col justify-between gap-6 sm:gap-7 shadow-[0_4px_14px_rgba(0,0,0,0.04)] hover:shadow-[0_10px_24px_rgba(0,0,0,0.08)] transition-all active:scale-[0.98] ${className}`}
      style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
    >
      <div
        className="w-[50px] h-[50px] sm:w-[52px] sm:h-[52px] rounded-[16px] flex items-center justify-center transition-transform group-hover:scale-105 shrink-0"
        style={{ backgroundColor: 'color-mix(in srgb, var(--primary) 12%, transparent)', color: 'var(--primary)' }}
      >
        {icon}
      </div>
      <div className="w-full min-w-0">{children}</div>
    </button>
  );
}

// ---------- BOTTOM BAR: blurred glass ----------
export function BottomBarLayout({
  children,
  className = '',
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className="fixed left-3 right-3 sm:left-5 sm:right-5 bottom-4 z-50 flex justify-center pointer-events-none"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <nav
        className={`pointer-events-auto w-full max-w-md flex items-center justify-around gap-1 rounded-full px-2.5 py-2 border backdrop-blur-2xl shadow-[0_6px_24px_rgba(0,0,0,0.12)] overflow-hidden ${className}`}
        style={{ backgroundColor: 'color-mix(in srgb, var(--card) 82%, transparent)', borderColor: 'var(--border)' }}
      >
        {children}
      </nav>
    </div>
  );
}

export function BarItemLayout({
  active,
  children,
  onClick,
}: {
  active?: boolean;
  children?: ReactNode;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className="flex flex-col items-center justify-center gap-0.5 min-w-[48px] px-2 py-1.5 rounded-full text-[11px] font-semibold transition-colors"
      style={{ color: active ? 'var(--primary)' : 'var(--muted)' }}
    >
      {children}
      {active && (
        <span
          aria-hidden="true"
          className="w-[5px] h-[5px] rounded-full mt-0.5"
          style={{ backgroundColor: 'var(--primary)' }}
        />
      )}
    </button>
  );
}
