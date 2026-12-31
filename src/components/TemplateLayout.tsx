import React, { ReactNode } from 'react';

// ============ SCREEN 1 + 2 SHARED ============

export function ScreenLayout({
  header,
  search,
  chips,
  banner,
  section,
  children,
  bottomNav,
}: {
  header?: ReactNode;
  search?: ReactNode;
  chips?: ReactNode;
  banner?: ReactNode;
  section?: ReactNode;
  children?: ReactNode;
  bottomNav?: ReactNode;
}) {
  return (
    <div className="relative min-h-full" style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
      <div className="mx-auto max-w-4xl px-4 sm:px-6 pt-5 pb-28 space-y-4">
        {header && <div className="flex items-center gap-3">{header}</div>}
        {search}
        {chips && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            {chips}
          </div>
        )}
        {banner}
        {section}
        <div className="space-y-3">{children}</div>
      </div>
      {bottomNav && (
        <div className="fixed left-4 right-4 bottom-5 z-40 flex justify-center pointer-events-none">
          <div className="pointer-events-auto">{bottomNav}</div>
        </div>
      )}
    </div>
  );
}

export function HeaderLayout({
  left,
  center,
  right,
}: {
  left?: ReactNode;
  center?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <>
      <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}>
        {left}
      </div>
      <div className="flex-1 min-w-0 text-center">{center}</div>
      <div className="flex items-center gap-2 shrink-0">{right}</div>
    </>
  );
}

export function SearchLayout({
  left,
  right,
}: {
  left?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div
      className="flex items-center gap-2 border rounded-full pl-4 pr-1.5 h-12"
      style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
    >
      <div className="flex-1 min-w-0 flex items-center">{left}</div>
      {right && (
        <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: 'var(--primary)', color: 'var(--on-primary)' }}>
          {right}
        </div>
      )}
    </div>
  );
}

export function ChipLayout({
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
      aria-pressed={Boolean(active)}
      className="px-4 py-2 rounded-full border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
      style={
        active
          ? { backgroundColor: 'var(--primary)', color: 'var(--on-primary)', borderColor: 'var(--primary)' }
          : { backgroundColor: 'var(--card)', color: 'var(--text)', borderColor: 'var(--border)' }
      }
    >
      {children}
    </button>
  );
}

export function BannerLayout({
  left,
  imageSrc,
  imageAlt = '',
  right,
}: {
  left?: ReactNode;
  imageSrc?: string;
  imageAlt?: string;
  right?: ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row items-stretch border rounded-3xl overflow-hidden min-h-[132px]" style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}>
      <div className="flex-1 p-4 sm:p-5 flex flex-col justify-center gap-2.5 min-w-0">
        {left}
      </div>
      {right ? (
        <div className="w-full sm:w-[36%] shrink-0 flex items-center justify-center p-4 pt-0 sm:pt-4">
          {right}
        </div>
      ) : imageSrc ? (
        <img
          src={imageSrc}
          alt={imageAlt}
          className="w-full sm:w-[38%] max-h-[180px] sm:max-h-none object-cover shrink-0"
        />
      ) : null}
    </div>
  );
}

export function SectionLayout({
  left,
  right,
}: {
  left?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex-1 min-w-0">{left}</div>
      {right && <div className="shrink-0">{right}</div>}
    </div>
  );
}

export function RowCardLayout({
  imageSrc,
  imageAlt = '',
  top,
  right,
  bottom,
  onClick,
}: {
  imageSrc?: string;
  imageAlt?: string;
  top?: ReactNode;
  right?: ReactNode;
  bottom?: ReactNode;
  onClick?: () => void;
}) {
  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={`rounded-2xl border p-3.5 transition-all ${
        onClick ? 'cursor-pointer hover:opacity-95' : ''
      }`}
      style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
    >
      <div className="flex items-start gap-3">
        {imageSrc && (
          <img
            src={imageSrc}
            alt={imageAlt}
            className="w-16 h-16 rounded-xl object-cover shrink-0"
            style={{ backgroundColor: 'var(--bg)' }}
          />
        )}
        <div className="flex-1 min-w-0">{top}</div>
        {right && <div className="shrink-0">{right}</div>}
      </div>
      {bottom && (
        <div className="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-black/5 dark:border-white/10">
          {bottom}
        </div>
      )}
    </div>
  );
}

export function PillButtonLayout({
  children,
  dark = true,
  onClick,
  disabled,
}: {
  children?: ReactNode;
  dark?: boolean;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="px-5 py-2.5 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 cursor-pointer border"
      style={
        dark
          ? { backgroundColor: 'var(--primary)', color: 'var(--on-primary)', borderColor: 'var(--primary)' }
          : { backgroundColor: 'var(--card)', color: 'var(--text)', borderColor: 'var(--border)' }
      }
    >
      {children}
    </button>
  );
}

export function BottomNavLayout({ children }: { children?: ReactNode }) {
  return (
    <nav
      className="flex items-center gap-4 sm:gap-9 max-w-full overflow-x-auto no-scrollbar backdrop-blur-xl rounded-full px-4 sm:px-7 py-2.5 shadow-[0_6px_24px_rgba(0,0,0,0.12)] border"
      style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
    >
      {children}
    </nav>
  );
}

export function NavItemLayout({
  children,
  active,
  onClick,
}: {
  children?: ReactNode;
  active?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className="flex flex-col items-center gap-0.5 text-[11px] font-semibold transition-colors"
      style={{ color: active ? 'var(--primary)' : 'var(--muted)' }}
    >
      {children}
    </button>
  );
}

// ============ SCREEN 3: OVERVIEW ============

export function OverviewLayout({
  header,
  imageSrc,
  imageAlt = '',
  meta,
  title,
  body,
  selectors,
  bottom,
}: {
  header?: ReactNode;
  imageSrc?: string;
  imageAlt?: string;
  meta?: ReactNode;
  title?: ReactNode;
  body?: ReactNode;
  selectors?: ReactNode;
  bottom?: ReactNode;
}) {
  return (
    <div
      className="min-h-full flex flex-col"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
    >
      <div className="flex-1 mx-auto w-full max-w-2xl px-4 sm:px-6 pt-5 pb-28 space-y-4">
        {header && <div className="flex items-center gap-3">{header}</div>}
        {imageSrc && (
          <div
            className="rounded-3xl border overflow-hidden flex items-center justify-center p-4"
            style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
          >
            <img
              src={imageSrc}
              alt={imageAlt}
              className="w-full max-h-[320px] object-contain"
            />
          </div>
        )}
        {meta && <div className="flex items-center justify-between gap-3">{meta}</div>}
        {title && <div>{title}</div>}
        {body && <div>{body}</div>}
        {selectors && <div>{selectors}</div>}
      </div>
      {bottom && (
        <div className="sticky bottom-0 backdrop-blur-md border-t px-4 sm:px-6 py-3.5" style={{ backgroundColor: 'color-mix(in srgb, var(--bg) 94%, transparent)', borderColor: 'var(--border)' }}>
          <div className="mx-auto max-w-2xl flex items-center gap-3">{bottom}</div>
        </div>
      )}
    </div>
  );
}

export function SelectorLayout({
  left,
  right,
}: {
  left?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
      <div className="min-w-0">{left}</div>
      <div className="min-w-0">{right}</div>
    </div>
  );
}

export function DotLayout({
  colorClass = 'bg-[var(--primary)]',
  active,
  label,
  onClick,
}: {
  colorClass?: string;
  active?: boolean;
  label?: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={Boolean(active)}
      className={`w-6 h-6 rounded-full transition-transform ${colorClass} ${
        active
          ? 'ring-2 ring-offset-2 ring-[var(--primary)] dark:ring-[var(--accent)] scale-110'
          : 'opacity-85 hover:opacity-100'
      }`}
    />
  );
}

export function BottomBarLayout({
  left,
  right,
}: {
  left?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <>
      <div className="flex-1 min-w-0">{left}</div>
      <div className="flex-1 min-w-0">{right}</div>
    </>
  );
}
