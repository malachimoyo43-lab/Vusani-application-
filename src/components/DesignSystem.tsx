import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { spring as marketSpring } from '../lib/marketMotion.ts';
import { AlertCircle, Check, Lock, RefreshCw, WifiOff, X } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.tsx';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import {
  getLastTapOrigin,
  MOTION,
  registerOpenOverlay,
  useOnlineStatus,
  usePrefersReducedMotion,
} from '../lib/motion.ts';
import type { SubdivisionId } from '../lib/brand.ts';
import { VusaniLogo } from './VusaniLogo.tsx';
import { MaskRise } from './MotionPrimitives.tsx';

function surfaceColors(_isDark: boolean, _cardColor: string, _lineColor: string) {
  return {
    cardBg: 'var(--card)',
    cardBorder: 'var(--border)',
    inputBg: 'var(--card)',
    inputBorder: 'var(--border)',
  };
}

/** 1. Apple iOS Large Title ScreenHeader (top left, 28px bold, 15px grey subtitle). */
export const ScreenHeader: React.FC<{
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  subdivision?: SubdivisionId;
}> = ({ title, subtitle, action, subdivision }) => {
  const { theme: c } = useTheme();
  return (
    <header className="flex items-start justify-between gap-4 pt-1 pb-2">
      <div className="flex items-start gap-3 min-w-0 flex-1">
        {subdivision && (
          <div className="mt-1.5 shrink-0">
            <VusaniLogo size={24} subdivision={subdivision} />
          </div>
        )}
        <div className="min-w-0 flex-1 text-left">
          <h1
            className="font-bold tracking-[-0.03em] leading-[34px]"
            style={{ fontSize: 28, color: c.text }}
          >
            <MaskRise>{title}</MaskRise>
          </h1>
          {subtitle && (
            <p
              className="leading-[21px] mt-0.5 max-w-2xl"
              style={{ fontSize: 15, color: c.grey }}
            >
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {action && <div className="shrink-0 mt-1">{action}</div>}
    </header>
  );
};

export interface ToolChipItem<T extends string = string> {
  id: T;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}

/** 2. Apple segmented control (<=3 items) or inset grouped list rows (>3 items). Zero scrolling pill chips. */
export function ToolChips<T extends string>({
  items,
  value,
  onChange,
  ariaLabel = 'Tool sections',
  layoutId,
}: {
  items: Array<ToolChipItem<T>>;
  value: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  layoutId?: string;
}) {
  const { theme: c } = useTheme();
  const reduced = usePrefersReducedMotion();

  if (items.length <= 3) {
    return (
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="flex items-center p-[3px] rounded-[10px]"
        style={{ backgroundColor: 'var(--vusani-stone)' }}
      >
        {items.map((item) => {
          const active = value === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                triggerHaptic('light');
                onChange(item.id);
              }}
              className="relative flex-1 min-h-[34px] px-3 rounded-[8px] text-[14px] whitespace-nowrap cursor-pointer transition-colors"
              style={{
                color: active ? c.text : c.grey,
                fontWeight: active ? 600 : 500,
              }}
            >
              {active && (
                <motion.span
                  layoutId={layoutId}
                  transition={reduced ? { duration: 0.08 } : marketSpring}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-[8px]"
                  style={{
                    backgroundColor: 'var(--card)',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
                  }}
                />
              )}
              <span className="relative z-10">{item.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="rounded-[12px] overflow-hidden"
      style={{ backgroundColor: 'var(--card)' }}
    >
      {items.map((item, idx) => {
        const Icon = item.icon;
        const active = value === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => {
              triggerHaptic('light');
              onChange(item.id);
            }}
            className="w-full min-h-[48px] px-4 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
            style={{
              borderBottomWidth: idx < items.length - 1 ? 1 : 0,
              borderBottomStyle: 'solid',
              borderBottomColor: 'var(--border)',
              color: active ? c.primary : c.text,
            }}
          >
            <span className="flex items-center gap-3 min-w-0">
              <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={active ? 2.2 : 1.7} />
              <span className="text-[17px] truncate" style={{ fontWeight: active ? 600 : 400 }}>
                {item.label}
              </span>
            </span>
            {active && <Check className="w-4 h-4 shrink-0" strokeWidth={2.5} />}
          </button>
        );
      })}
    </div>
  );
}

/** Smooth 250ms ease-out reveal wrapper for chip-selected content sections. */
export const ToolPanel: React.FC<{
  panelKey: string;
  children: React.ReactNode;
  className?: string;
}> = ({ panelKey, children, className = '' }) => {
  const reduced = usePrefersReducedMotion();
  return (
    <motion.div
      key={panelKey}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
      transition={{ duration: reduced ? MOTION.reduced : MOTION.enter, ease: MOTION.easing }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

/** 3. Apple iOS inset grouped surface — clean background, zero outer border. */
export const Card: React.FC<
  React.HTMLAttributes<HTMLDivElement> & { padded?: boolean }
> = ({ className = '', style, padded = true, children, ...rest }) => {
  const { theme: c, isDark } = useTheme();
  const s = surfaceColors(isDark, c.card, c.line);
  return (
    <div
      className={className}
      style={{
        backgroundColor: s.cardBg,
        borderWidth: 0,
        borderRadius: 12,
        padding: padded ? 16 : 0,
        color: c.text,
        ...style,
      }}
      {...rest}
    >
      {children}
    </div>
  );
};

/** 4. Input: light fill only, no border. */
export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className = '', style, ...rest }, ref) => {
  const { theme: c } = useTheme();
  return (
    <input
      ref={ref}
      className={`w-full px-3.5 text-[16px] outline-none transition-opacity placeholder:opacity-50 focus-visible:ring-2 focus-visible:ring-offset-1 ${className}`}
      style={{
        height: 46,
        borderRadius: 10,
        backgroundColor: 'var(--vusani-stone)',
        borderWidth: 0,
        color: c.text,
        ['--tw-ring-color' as any]: c.primary,
        ...style,
      }}
      {...rest}
    />
  );
});
Input.displayName = 'Input';

/** Select styled identically to Input (fill only, no border). */
export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({
  className = '',
  style,
  children,
  ...rest
}) => {
  const { theme: c } = useTheme();
  return (
    <select
      className={`w-full px-3.5 text-[16px] outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-offset-1 ${className}`}
      style={{
        height: 46,
        borderRadius: 10,
        backgroundColor: 'var(--vusani-stone)',
        borderWidth: 0,
        color: c.text,
        ['--tw-ring-color' as any]: c.primary,
        ...style,
      }}
      {...rest}
    >
      {children}
    </select>
  );
};

/** Textarea styled identically to Input (fill only, no border). */
export const Textarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({
  className = '',
  style,
  ...rest
}) => {
  const { theme: c } = useTheme();
  return (
    <textarea
      className={`w-full px-3.5 py-2.5 text-[16px] outline-none transition-opacity placeholder:opacity-50 focus-visible:ring-2 focus-visible:ring-offset-1 ${className}`}
      style={{
        borderRadius: 10,
        backgroundColor: 'var(--vusani-stone)',
        borderWidth: 0,
        color: c.text,
        ['--tw-ring-color' as any]: c.primary,
        ...style,
      }}
      {...rest}
    />
  );
};

/** Visible helper explaining why a button is disabled. */
export const DisabledReason: React.FC<{ reason?: string; className?: string }> = ({
  reason,
  className = '',
}) => {
  const { theme: c } = useTheme();
  if (!reason) return null;
  return (
    <p
      className={`inline-flex items-center gap-1.5 text-[12px] leading-snug mt-1.5 ${className}`}
      style={{ color: c.grey }}
    >
      <Lock className="w-3.5 h-3.5 shrink-0" />
      <span>{reason}</span>
    </p>
  );
};

export interface SmartButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  fullWidth?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  success?: boolean;
  successLabel?: string;
  errorText?: string | null;
  disabledReason?: string;
  height?: number;
}

const ButtonSpinner: React.FC = () => (
  <span
    aria-hidden="true"
    className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin shrink-0"
  />
);

/** 5. PrimaryButton — full 7-state button (default, hover, pressed, focus, loading, disabled, success/error). */
export const PrimaryButton: React.FC<SmartButtonProps> = ({
  className = '',
  style,
  fullWidth = false,
  type = 'button',
  loading = false,
  loadingLabel,
  success = false,
  successLabel,
  errorText,
  disabledReason,
  disabled = false,
  height = 52,
  onClick,
  children,
  ...rest
}) => {
  const { theme: c } = useTheme();
  const reduced = usePrefersReducedMotion();
  const [showDisabledTip, setShowDisabledTip] = useState(false);

  const isDisabled = disabled || loading;
  const bg = success ? '#15803D' : isDisabled && disabled ? '#94A3B8' : c.primary;
  const fg = success ? '#FFFFFF' : isDisabled && disabled ? '#FFFFFF' : c.onPrimary;

  const content = loading ? (
    <>
      <ButtonSpinner />
      <span>{loadingLabel || children}</span>
    </>
  ) : success ? (
    <>
      <Check className="w-4 h-4 shrink-0" strokeWidth={2.6} />
      <span>{successLabel || 'Done'}</span>
    </>
  ) : disabled && disabledReason ? (
    <>
      <Lock className="w-4 h-4 shrink-0 opacity-90" />
      <span>{children}</span>
    </>
  ) : (
    children
  );

  const btn = (
    <motion.button
      type={type}
      disabled={loading}
      aria-disabled={isDisabled}
      whileHover={!isDisabled && !reduced ? { y: -2 } : undefined}
      whileTap={!isDisabled && !reduced ? { scale: MOTION.pressedScale } : undefined}
      animate={errorText && !reduced ? { x: [0, -4, 4, -4, 4, -2, 0] } : { x: 0 }}
      transition={{
        duration: errorText ? MOTION.shakeMs / 1000 : reduced ? MOTION.reduced : MOTION.press,
        ease: errorText ? MOTION.easeInOut : MOTION.easing,
      }}
      onClick={(e) => {
        if (disabled) {
          e.preventDefault();
          if (disabledReason) setShowDisabledTip(true);
          return;
        }
        if (loading) {
          e.preventDefault();
          return;
        }
        setShowDisabledTip(false);
        triggerHaptic('light');
        onClick?.(e);
      }}
      className={`inline-flex items-center justify-center gap-2 px-5 font-semibold text-[14px] min-h-[52px] transition-colors duration-200 ease-out focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-offset-2 ${
        isDisabled ? 'cursor-not-allowed opacity-80' : 'cursor-pointer'
      } ${fullWidth ? 'w-full' : ''} ${className}`}
      style={{
        height,
        borderRadius: 16,
        backgroundColor: bg,
        color: fg,
        ['--tw-ring-color' as any]: c.primary,
        ...style,
      }}
      {...(rest as any)}
    >
      {content}
    </motion.button>
  );

  if (!errorText && !(disabled && disabledReason && showDisabledTip)) return btn;

  return (
    <div className={fullWidth ? 'w-full' : 'inline-flex flex-col items-start'}>
      {btn}
      {errorText && (
        <p role="alert" className="inline-flex items-center gap-1.5 text-[12px] text-red-600 dark:text-red-400 mt-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorText}</span>
        </p>
      )}
      {disabled && disabledReason && showDisabledTip && (
        <DisabledReason reason={disabledReason} />
      )}
    </div>
  );
};

/** 6. GhostButton — 7-state secondary button with clean border #DDE5DF. */
export const GhostButton: React.FC<
  SmartButtonProps & { compact?: boolean }
> = ({
  className = '',
  style,
  fullWidth = false,
  compact = false,
  type = 'button',
  loading = false,
  loadingLabel,
  success = false,
  successLabel,
  errorText,
  disabledReason,
  disabled = false,
  onClick,
  children,
  ...rest
}) => {
  const { theme: c, isDark } = useTheme();
  const reduced = usePrefersReducedMotion();
  const s = surfaceColors(isDark, c.card, c.line);
  const isDisabled = disabled || loading;

  return (
    <div className={fullWidth ? 'w-full' : 'inline-flex flex-col items-start'}>
      <motion.button
        type={type}
        disabled={isDisabled}
        whileHover={!isDisabled && !reduced ? { y: -1 } : undefined}
        whileTap={!isDisabled && !reduced ? { scale: MOTION.pressedScale } : undefined}
        transition={{ duration: reduced ? MOTION.reduced : MOTION.press, ease: MOTION.easing }}
        onClick={(e) => {
          triggerHaptic('light');
          onClick?.(e);
        }}
        className={`inline-flex items-center justify-center gap-1.5 px-2 font-medium text-[15px] cursor-pointer transition-opacity duration-150 hover:opacity-75 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-[2px] focus-visible:ring-offset-2 ${
          fullWidth ? 'w-full' : ''
        } ${className}`}
        style={{
          height: compact ? 36 : 44,
          minHeight: compact ? 36 : 44,
          borderRadius: 10,
          backgroundColor: 'transparent',
          color: success ? '#15803D' : c.primary,
          borderWidth: 0,
          ['--tw-ring-color' as any]: c.primary,
          ...style,
        }}
        {...(rest as any)}
      >
        {loading ? (
          <>
            <ButtonSpinner />
            <span>{loadingLabel || children}</span>
          </>
        ) : success ? (
          <>
            <Check className="w-4 h-4 shrink-0" />
            <span>{successLabel || 'Done'}</span>
          </>
        ) : (
          children
        )}
      </motion.button>
      {errorText && (
        <p role="alert" className="text-[12px] text-red-600 dark:text-red-400 mt-1">
          {errorText}
        </p>
      )}
      {disabled && disabledReason && <DisabledReason reason={disabledReason} />}
    </div>
  );
};

/** DangerButton — destructive action button (red, 7-state). */
export const DangerButton: React.FC<SmartButtonProps> = ({
  className = '',
  style,
  fullWidth = false,
  type = 'button',
  loading = false,
  loadingLabel,
  disabled = false,
  height = 52,
  onClick,
  children,
  ...rest
}) => {
  const reduced = usePrefersReducedMotion();
  const isDisabled = disabled || loading;
  return (
    <motion.button
      type={type}
      disabled={isDisabled}
      whileHover={!isDisabled && !reduced ? { y: -2 } : undefined}
      whileTap={!isDisabled && !reduced ? { scale: MOTION.pressedScale } : undefined}
      transition={{ duration: reduced ? MOTION.reduced : MOTION.press, ease: MOTION.easing }}
      onClick={(e) => {
        triggerHaptic('medium');
        onClick?.(e);
      }}
      className={`inline-flex items-center justify-center gap-2 px-5 font-semibold text-[14px] min-h-[48px] bg-red-600 hover:bg-red-700 text-white cursor-pointer transition-colors duration-200 ease-out disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-red-500 focus-visible:ring-offset-2 ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
      style={{
        height,
        borderRadius: 16,
        ...style,
      }}
      {...(rest as any)}
    >
      {loading ? (
        <>
          <ButtonSpinner />
          <span>{loadingLabel || children}</span>
        </>
      ) : (
        children
      )}
    </motion.button>
  );
};

/** IconButton — minimum 48x48 accessible touch target. */
export const IconButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; size?: number }
> = ({ label, size = 48, className = '', style, onClick, children, ...rest }) => {
  const { theme: c, isDark } = useTheme();
  const reduced = usePrefersReducedMotion();
  const s = surfaceColors(isDark, c.card, c.line);
  return (
    <motion.button
      type="button"
      aria-label={label}
      whileTap={reduced ? undefined : { scale: MOTION.pressedScale }}
      transition={{ duration: reduced ? MOTION.reduced : MOTION.press, ease: MOTION.easing }}
      onClick={(e) => {
        triggerHaptic('light');
        onClick?.(e);
      }}
      className={`inline-flex items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[2px] focus-visible:ring-offset-2 ${className}`}
      style={{
        width: size,
        height: size,
        minWidth: 44,
        minHeight: 44,
        borderWidth: 0,
        color: c.text,
        ['--tw-ring-color' as any]: c.primary,
        ...style,
      }}
      {...(rest as any)}
    >
      {children}
    </motion.button>
  );
};

/** 7. BottomSheet: grows from tapped origin (250-300ms ease-out / spring), hides GhostTabBar & top header while open. */
export const BottomSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  origin?: string;
  fullHeight?: boolean;
  hideHeader?: boolean;
  stickyFooter?: React.ReactNode;
  layer?: 'sheet' | 'modal';
  /** Disable spring overshoot/bounce on money, payment, and checkout sheets (Rule 9). */
  noBounce?: boolean;
  children: React.ReactNode;
}> = ({
  open,
  onClose,
  title,
  subtitle,
  origin,
  fullHeight = false,
  hideHeader = false,
  stickyFooter,
  layer = 'sheet',
  noBounce = false,
  children,
}) => {
  const { theme: c, isDark } = useTheme();
  const reduced = usePrefersReducedMotion();
  const s = surfaceColors(isDark, c.card, c.line);
  const resolvedOrigin = origin || getLastTapOrigin();
  const zIndex = layer === 'modal' ? 80 : 60;

  useEffect(() => {
    if (!open) return;
    return registerOpenOverlay();
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{
            duration: reduced ? MOTION.reduced : MOTION.exit,
            ease: MOTION.easing,
          }}
          className={`fixed inset-0 flex items-end sm:items-center justify-center bg-black/40 ${
            fullHeight ? 'p-0' : 'p-0 sm:p-4'
          }`}
          style={{ zIndex }}
          onClick={onClose}
        >
          <motion.div
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 20 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={
              reduced
                ? { opacity: 0, transition: { duration: MOTION.reduced } }
                : { opacity: 0, scale: 0.96, y: 16, transition: { duration: MOTION.exit, ease: MOTION.exitEasing } }
            }
            transition={
              reduced
                ? { duration: MOTION.reduced }
                : noBounce
                  ? MOTION.noBounceSheet
                  : MOTION.sheetSpring
            }
            style={{
              transformOrigin: resolvedOrigin,
              backgroundColor: s.cardBg,
              borderColor: s.cardBorder,
              color: c.text,
            }}
            onClick={(e) => e.stopPropagation()}
            className={
              fullHeight
                ? 'w-full h-[100dvh] sm:h-[94dvh] sm:max-w-xl flex flex-col sm:rounded-[24px] border overflow-hidden'
                : 'w-full max-w-lg max-h-[88dvh] flex flex-col rounded-t-[24px] sm:rounded-[24px] border overflow-hidden'
            }
          >
            {!hideHeader && (
              <div
                className="flex items-start justify-between gap-3 px-4 sm:px-5 pt-4 pb-3 border-b shrink-0"
                style={{ borderColor: s.cardBorder }}
              >
                <div className="min-w-0">
                  <h2 className="text-[18px] font-semibold tracking-[-0.018em] leading-snug">{title}</h2>
                  {subtitle && (
                    <p className="text-[13px] mt-0.5" style={{ color: c.grey }}>
                      {subtitle}
                    </p>
                  )}
                </div>
                <IconButton label="Close sheet" size={44} onClick={onClose}>
                  <X className="w-4 h-4" />
                </IconButton>
              </div>
            )}
            <div className={`flex-1 overflow-y-auto motion-rubber-scroll ${hideHeader ? '' : 'px-4 sm:px-5 py-4 space-y-4'} ${stickyFooter ? 'pb-28' : 'pb-6'}`}>
              {children}
            </div>
            {stickyFooter && (
              <div
                className="shrink-0 px-4 sm:px-5 pt-3 border-t"
                style={{
                  zIndex: 70,
                  backgroundColor: s.cardBg,
                  borderColor: s.cardBorder,
                  paddingBottom: 'max(14px, env(safe-area-inset-bottom, 14px))',
                }}
              >
                {stickyFooter}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/** 8. EmptyState: plain text line, zero card or icon box. */
export const EmptyState: React.FC<{
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => {
  const { theme: c } = useTheme();
  return (
    <div className="py-6 px-1 text-left space-y-2">
      <p className="text-[15px] leading-snug" style={{ color: c.grey }}>
        {title}. {description}
      </p>
      {action && <div>{action}</div>}
    </div>
  );
};

/** 9. ErrorState: plain surface text with recovery action, no bordered card. */
export const ErrorState: React.FC<{
  title?: string;
  message: string;
  code?: string;
  onRetry?: () => void;
  retryLabel?: string;
}> = ({
  title = 'Could not load this right now',
  message,
  code,
  onRetry,
  retryLabel = 'Try Again',
}) => {
  const { theme: c } = useTheme();
  return (
    <div className="py-6 px-1 text-left space-y-2">
      <p className="text-[17px] font-semibold" style={{ color: c.text }}>
        {title}
      </p>
      <p className="text-[15px] leading-snug" style={{ color: c.grey }}>
        {message}
      </p>
      {code && (
        <p className="text-[12px] font-mono-num" style={{ color: c.grey }}>
          Ref: {code}
        </p>
      )}
      {onRetry && (
        <div className="pt-1">
          <PrimaryButton onClick={onRetry} height={44}>
            <RefreshCw className="w-4 h-4" />
            {retryLabel}
          </PrimaryButton>
        </div>
      )}
    </div>
  );
};

/** 10. SuccessSheet: celebratory check confirmation with reference ID and next action. */
export const SuccessSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  referenceId?: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({
  open,
  onClose,
  title,
  description,
  referenceId,
  actionLabel = 'Done',
  onAction,
}) => {
  const { theme: c } = useTheme();
  const reduced = usePrefersReducedMotion();
  return (
    <BottomSheet open={open} onClose={onClose} title={title}>
      <div className="py-4 flex flex-col items-center text-center gap-3">
        <div className="relative w-16 h-16 flex items-center justify-center">
          {!reduced && (
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full motion-success-ring pointer-events-none"
              style={{ borderWidth: 2, borderStyle: 'solid', borderColor: c.primary }}
            />
          )}
          <motion.div
            initial={reduced ? { opacity: 0 } : { scale: 0.84, opacity: 0 }}
            animate={reduced ? { opacity: 1 } : { scale: 1, opacity: 1 }}
            transition={reduced ? { duration: MOTION.reduced } : { duration: MOTION.enter, ease: MOTION.easing }}
            className="w-16 h-16 rounded-full flex items-center justify-center"
            style={{ backgroundColor: `${c.primary}1A`, color: c.primary }}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className={`w-8 h-8 ${reduced ? '' : 'motion-success-tick'}`}
              stroke="currentColor"
              strokeWidth={2.8}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 13l4 4L19 7" />
            </svg>
          </motion.div>
        </div>
        {description && (
          <p className="text-[14px] max-w-xs leading-relaxed" style={{ color: c.grey }}>
            {description}
          </p>
        )}
        {referenceId && (
          <span
            className="px-3 py-1 rounded-full text-[12px] font-mono-num font-semibold"
            style={{ backgroundColor: `${c.primary}12`, color: c.primary }}
          >
            Ref: {referenceId}
          </span>
        )}
        <PrimaryButton
          fullWidth
          onClick={() => {
            onAction?.();
            onClose();
          }}
        >
          {actionLabel}
        </PrimaryButton>
      </div>
    </BottomSheet>
  );
};

/** 11. OfflineBanner: compact top bar shown whenever the device loses network connectivity. */
export const OfflineBanner: React.FC = () => {
  const online = useOnlineStatus();
  const reduced = usePrefersReducedMotion();
  return (
    <AnimatePresence>
      {!online && (
        <motion.div
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
          animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
          transition={{ duration: MOTION.fast, ease: MOTION.easing }}
          role="status"
          className="bg-amber-600 text-white px-4 py-2 text-[12px] font-semibold flex items-center justify-center gap-2 sticky top-0 z-[75]"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>You&apos;re offline, showing saved items</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/** Subtle cache-refresh indicator pill ("Updating"). */
export const UpdatingPill: React.FC<{ visible: boolean }> = ({ visible }) => {
  const { theme: c } = useTheme();
  if (!visible) return null;
  return (
    <span
      role="status"
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold"
      style={{ backgroundColor: `${c.primary}14`, color: c.primary }}
    >
      <span className="w-2 h-2 rounded-full animate-pulse" style={{ backgroundColor: c.primary }} />
      Updating
    </span>
  );
};

/** 12. SkeletonCard: exact-shape shimmer placeholders for lists & chat (no full-screen spinners). */
export const SkeletonCard: React.FC<{
  variant?: 'product' | 'job' | 'reel' | 'order' | 'mukando' | 'chat';
  count?: number;
}> = ({ variant = 'product', count = 1 }) => {
  const { isDark } = useTheme();
  const block = isDark ? 'bg-white/10' : 'bg-black/8';
  const pulse = 'motion-skeleton rounded-lg';

  const items = Array.from({ length: count });

  if (variant === 'product') {
    return (
      <>
        {items.map((_, i) => (
          <Card key={i} className="space-y-3">
            <div className={`w-full h-36 rounded-2xl ${block} animate-pulse`} />
            <div className={`h-4 w-3/4 ${block} ${pulse}`} />
            <div className={`h-3 w-1/2 ${block} ${pulse}`} />
            <div className="flex justify-between items-center pt-1">
              <div className={`h-5 w-16 ${block} ${pulse}`} />
              <div className={`h-9 w-24 rounded-xl ${block} animate-pulse`} />
            </div>
          </Card>
        ))}
      </>
    );
  }

  if (variant === 'reel') {
    return (
      <>
        {items.map((_, i) => (
          <Card key={i} className="p-0 overflow-hidden">
            <div className={`w-full h-72 ${block} animate-pulse`} />
            <div className="p-4 space-y-2">
              <div className={`h-4 w-2/3 ${block} ${pulse}`} />
              <div className={`h-3 w-1/3 ${block} ${pulse}`} />
            </div>
          </Card>
        ))}
      </>
    );
  }

  if (variant === 'chat') {
    return (
      <div className="space-y-3 py-2">
        {items.map((_, i) => (
          <div key={i} className={`h-14 rounded-2xl ${block} animate-pulse`} />
        ))}
      </div>
    );
  }

  return (
    <>
      {items.map((_, i) => (
        <Card key={i} className="space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className={`h-4 w-1/2 ${block} ${pulse}`} />
            <div className={`h-6 w-16 rounded-full ${block} animate-pulse`} />
          </div>
          <div className={`h-3 w-4/5 ${block} ${pulse}`} />
          <div className={`h-3 w-2/5 ${block} ${pulse}`} />
        </Card>
      ))}
    </>
  );
};
