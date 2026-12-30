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

function surfaceColors(isDark: boolean, cardColor: string, lineColor: string) {
  return {
    cardBg: isDark ? cardColor : '#FFFFFF',
    cardBorder: isDark ? lineColor : 'rgba(20, 24, 22, 0.08)',
    inputBg: isDark ? cardColor : '#FFFFFF',
    inputBorder: isDark ? lineColor : 'rgba(20, 24, 22, 0.13)',
  };
}

/** 1. Refined ScreenHeader with MaskRise heading entrance and generous breathing room. */
export const ScreenHeader: React.FC<{
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  subdivision?: SubdivisionId;
}> = ({ title, subtitle, action, subdivision }) => {
  const { theme: c } = useTheme();
  return (
    <header className="flex items-start justify-between gap-4 pt-1 pb-3">
      <div className="flex items-start gap-3 min-w-0 flex-1">
        {subdivision && (
          <div className="mt-0.5 shrink-0">
            <VusaniLogo size={26} subdivision={subdivision} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h1
            className="font-semibold tracking-[-0.025em] leading-[30px]"
            style={{ fontSize: 24, color: c.text }}
          >
            <MaskRise>{title}</MaskRise>
          </h1>
          {subtitle && (
            <p
              className="leading-[20px] mt-1 line-clamp-2 max-w-2xl"
              style={{ fontSize: 14, color: c.grey }}
            >
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </header>
  );
};

export interface ToolChipItem<T extends string = string> {
  id: T;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}

/** 2. Single horizontal scrollable chip row — line icons only, zero emojis, height 38px. */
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
  const { theme: c, isDark } = useTheme();
  const reduced = usePrefersReducedMotion();
  const s = surfaceColors(isDark, c.card, c.line);

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar py-0.5 -mx-1 px-1"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = value === item.id;
        return (
          <motion.button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            whileTap={reduced ? undefined : { scale: layoutId ? 0.94 : MOTION.pressedScale }}
            transition={layoutId && !reduced ? marketSpring : { duration: reduced ? MOTION.reduced : MOTION.press, ease: MOTION.easing }}
            onClick={() => {
              triggerHaptic('light');
              onChange(item.id);
            }}
            className="relative inline-flex items-center gap-1.5 px-3.5 rounded-full whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-200 ease-out focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-offset-2"
            style={{
              height: 38,
              fontSize: 13,
              fontWeight: active ? 600 : 500,
              backgroundColor: layoutId ? (active ? 'transparent' : s.cardBg) : active ? `${c.primary}1F` : s.cardBg,
              color: active ? c.primary : c.text,
              borderWidth: 1,
              borderStyle: 'solid',
              borderColor: layoutId ? (active ? 'transparent' : s.cardBorder) : active ? `${c.primary}55` : s.cardBorder,
              ['--tw-ring-color' as any]: c.primary,
            }}
          >
            {layoutId && active && (
              <motion.span
                layoutId={layoutId}
                transition={reduced ? { duration: 0.1 } : marketSpring}
                aria-hidden="true"
                className="absolute inset-0 rounded-full"
                style={{
                  backgroundColor: `${c.primary}1F`,
                  borderWidth: 1,
                  borderStyle: 'solid',
                  borderColor: `${c.primary}55`,
                }}
              />
            )}
            <Icon className="relative z-10 w-4 h-4 shrink-0" strokeWidth={active ? 2.2 : 1.8} />
            <span className="relative z-10">{item.label}</span>
          </motion.button>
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

/** 3. Card: clean surface, subtle hairline border, generous padding, zero heavy shadow. */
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
        borderColor: s.cardBorder,
        borderWidth: 1,
        borderStyle: 'solid',
        borderRadius: 18,
        padding: padded ? 18 : 0,
        color: c.text,
        ...style,
      }}
      {...rest}
    >
      {children}
    </div>
  );
};

/** 4. Input: white background, radius 14, border #DDE5DF, height 52 (no beige). */
export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className = '', style, ...rest }, ref) => {
  const { theme: c, isDark } = useTheme();
  const s = surfaceColors(isDark, c.card, c.line);
  return (
    <input
      ref={ref}
      className={`w-full px-3.5 text-[14px] outline-none transition-colors duration-200 ease-out placeholder:opacity-55 focus-visible:ring-2 focus-visible:ring-offset-1 ${className}`}
      style={{
        height: 52,
        borderRadius: 14,
        backgroundColor: s.inputBg,
        borderWidth: 1,
        borderStyle: 'solid',
        borderColor: s.inputBorder,
        color: c.text,
        ['--tw-ring-color' as any]: c.primary,
        ...style,
      }}
      {...rest}
    />
  );
});
Input.displayName = 'Input';

/** Select styled identically to Input. */
export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({
  className = '',
  style,
  children,
  ...rest
}) => {
  const { theme: c, isDark } = useTheme();
  const s = surfaceColors(isDark, c.card, c.line);
  return (
    <select
      className={`w-full px-3.5 text-[14px] outline-none transition-colors duration-200 ease-out focus-visible:ring-2 focus-visible:ring-offset-1 ${className}`}
      style={{
        height: 52,
        borderRadius: 14,
        backgroundColor: s.inputBg,
        borderWidth: 1,
        borderStyle: 'solid',
        borderColor: s.inputBorder,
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

/** Textarea styled identically to Input. */
export const Textarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({
  className = '',
  style,
  ...rest
}) => {
  const { theme: c, isDark } = useTheme();
  const s = surfaceColors(isDark, c.card, c.line);
  return (
    <textarea
      className={`w-full px-3.5 py-3 text-[14px] outline-none transition-colors duration-200 ease-out placeholder:opacity-55 focus-visible:ring-2 focus-visible:ring-offset-1 ${className}`}
      style={{
        borderRadius: 14,
        backgroundColor: s.inputBg,
        borderWidth: 1,
        borderStyle: 'solid',
        borderColor: s.inputBorder,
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
        className={`inline-flex items-center justify-center gap-2 px-4 font-semibold text-[14px] cursor-pointer transition-colors duration-200 ease-out hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-offset-2 ${
          fullWidth ? 'w-full' : ''
        } ${className}`}
        style={{
          height: compact ? 40 : 52,
          minHeight: compact ? 40 : 48,
          borderRadius: compact ? 12 : 16,
          backgroundColor: 'transparent',
          color: success ? '#15803D' : c.primary,
          borderWidth: 1,
          borderStyle: 'solid',
          borderColor: success ? '#15803D55' : s.inputBorder,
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
      className={`inline-flex items-center justify-center rounded-xl border hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer shrink-0 transition-colors duration-200 ease-out focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-offset-2 ${className}`}
      style={{
        width: size,
        height: size,
        minWidth: 44,
        minHeight: 44,
        borderColor: s.cardBorder,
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

/** 8. EmptyState: crisp white card with line icon, 16px semibold title, 14px grey body. */
export const EmptyState: React.FC<{
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon: Icon, title, description, action }) => {
  const { theme: c, isDark } = useTheme();
  const s = surfaceColors(isDark, c.card, c.line);
  return (
    <Card className="py-10 px-6 flex flex-col items-center text-center gap-3">
      <span
        className="w-12 h-12 rounded-2xl flex items-center justify-center"
        style={{
          backgroundColor: `${c.primary}14`,
          borderWidth: 1,
          borderStyle: 'solid',
          borderColor: s.cardBorder,
          color: c.primary,
        }}
      >
        <Icon className="w-6 h-6" strokeWidth={1.8} />
      </span>
      <div className="space-y-1 max-w-sm">
        <p className="text-[16px] font-semibold leading-snug" style={{ color: c.text }}>
          {title}
        </p>
        <p className="text-[14px] leading-snug" style={{ color: c.grey }}>
          {description}
        </p>
      </div>
      {action && <div className="pt-1">{action}</div>}
    </Card>
  );
};

/** 9. ErrorState: explains what went wrong, why, and how to recover with Retry + small code. */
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
    <Card className="py-8 px-5 flex flex-col items-center text-center gap-3">
      <span className="w-12 h-12 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 flex items-center justify-center">
        <AlertCircle className="w-6 h-6" strokeWidth={1.9} />
      </span>
      <div className="space-y-1 max-w-sm">
        <p className="text-[16px] font-semibold" style={{ color: c.text }}>
          {title}
        </p>
        <p className="text-[13px] leading-relaxed" style={{ color: c.grey }}>
          {message}
        </p>
        {code && (
          <p className="text-[11px] font-mono-num opacity-60 pt-0.5" style={{ color: c.grey }}>
            Ref: {code}
          </p>
        )}
      </div>
      {onRetry && (
        <PrimaryButton onClick={onRetry} height={44}>
          <RefreshCw className="w-4 h-4" />
          {retryLabel}
        </PrimaryButton>
      )}
    </Card>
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
