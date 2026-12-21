import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.tsx';
import { MOTION } from '../lib/motion.ts';

function surfaceColors(isDark: boolean, cardColor: string, lineColor: string) {
  return {
    cardBg: isDark ? cardColor : '#FFFFFF',
    cardBorder: isDark ? lineColor : '#E8EDE9',
    inputBg: isDark ? cardColor : '#FFFFFF',
    inputBorder: isDark ? lineColor : '#DDE5DF',
  };
}

/** 1. Compact ScreenHeader (max height ~90px, zero dark hero banner, zero ALL CAPS eyebrow). */
export const ScreenHeader: React.FC<{
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}> = ({ title, subtitle, action }) => {
  const { theme: c } = useTheme();
  return (
    <header
      className="flex items-center justify-between gap-3 py-1"
      style={{ maxHeight: 90 }}
    >
      <div className="min-w-0 flex-1">
        <h1
          className="font-display font-bold tracking-[-0.02em] leading-[26px] truncate"
          style={{ fontSize: 22, color: c.text }}
        >
          {title}
        </h1>
        {subtitle && (
          <p
            className="leading-[18px] mt-0.5 line-clamp-2"
            style={{ fontSize: 13, color: c.grey }}
          >
            {subtitle}
          </p>
        )}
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
}: {
  items: Array<ToolChipItem<T>>;
  value: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
}) {
  const { theme: c, isDark } = useTheme();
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
            whileTap={{ scale: 0.96 }}
            transition={{ duration: MOTION.fast, ease: MOTION.easing }}
            onClick={() => onChange(item.id)}
            className="inline-flex items-center gap-1.5 px-3.5 rounded-full whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-200 ease-out"
            style={{
              height: 38,
              fontSize: 13,
              fontWeight: active ? 600 : 500,
              backgroundColor: active ? `${c.primary}1F` : s.cardBg,
              color: active ? c.primary : c.text,
              border: `1px solid ${active ? `${c.primary}55` : s.cardBorder}`,
            }}
          >
            <Icon className="w-4 h-4 shrink-0" strokeWidth={active ? 2.2 : 1.8} />
            <span>{item.label}</span>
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
}> = ({ panelKey, children, className = '' }) => (
  <motion.div
    key={panelKey}
    initial={{ opacity: 0, y: 8 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: MOTION.enter, ease: MOTION.easing }}
    className={className}
  >
    {children}
  </motion.div>
);

/** 3. Card: white, radius 20, padding 16, border 1px #E8EDE9, no heavy shadow. */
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
        borderRadius: 20,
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
      className={`w-full px-3.5 text-[14px] outline-none transition-colors duration-200 ease-out placeholder:opacity-55 ${className}`}
      style={{
        height: 52,
        borderRadius: 14,
        backgroundColor: s.inputBg,
        border: `1px solid ${s.inputBorder}`,
        color: c.text,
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
      className={`w-full px-3.5 text-[14px] outline-none transition-colors duration-200 ease-out ${className}`}
      style={{
        height: 52,
        borderRadius: 14,
        backgroundColor: s.inputBg,
        border: `1px solid ${s.inputBorder}`,
        color: c.text,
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
      className={`w-full px-3.5 py-3 text-[14px] outline-none transition-colors duration-200 ease-out placeholder:opacity-55 ${className}`}
      style={{
        borderRadius: 14,
        backgroundColor: s.inputBg,
        border: `1px solid ${s.inputBorder}`,
        color: c.text,
        ...style,
      }}
      {...rest}
    />
  );
};

/** 5. PrimaryButton: c.primary, height 52, radius 16, white text. */
export const PrimaryButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { fullWidth?: boolean }
> = ({ className = '', style, fullWidth = false, type = 'button', children, ...rest }) => {
  const { theme: c } = useTheme();
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 px-5 font-semibold text-[14px] cursor-pointer transition-opacity duration-200 ease-out hover:opacity-92 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
      style={{
        height: 52,
        borderRadius: 16,
        backgroundColor: c.primary,
        color: c.onPrimary,
        ...style,
      }}
      {...rest}
    >
      {children}
    </button>
  );
};

/** 6. GhostButton: clean secondary button with border #DDE5DF and no heavy fill. */
export const GhostButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { fullWidth?: boolean; compact?: boolean }
> = ({ className = '', style, fullWidth = false, compact = false, type = 'button', children, ...rest }) => {
  const { theme: c, isDark } = useTheme();
  const s = surfaceColors(isDark, c.card, c.line);
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 px-4 font-semibold text-[14px] cursor-pointer transition-colors duration-200 ease-out hover:bg-black/5 dark:hover:bg-white/5 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
      style={{
        height: compact ? 40 : 52,
        borderRadius: compact ? 12 : 16,
        backgroundColor: 'transparent',
        color: c.primary,
        border: `1px solid ${s.inputBorder}`,
        ...style,
      }}
      {...rest}
    >
      {children}
    </button>
  );
};

/** 7. BottomSheet: grows from tapped origin (250ms ease-out) and shrinks back (150ms ease-out). */
export const BottomSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  origin?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, origin = '50% 80%', children }) => {
  const { theme: c, isDark } = useTheme();
  const s = surfaceColors(isDark, c.card, c.line);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: MOTION.exit, ease: MOTION.easing }}
          className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-sm p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 12, transition: { duration: MOTION.exit, ease: MOTION.easing } }}
            transition={{ duration: MOTION.enter, ease: MOTION.easing }}
            style={{
              transformOrigin: origin,
              backgroundColor: s.cardBg,
              borderColor: s.cardBorder,
              color: c.text,
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[88dvh] overflow-y-auto rounded-t-[24px] sm:rounded-[24px] border p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-[18px] font-bold leading-snug">{title}</h2>
                {subtitle && (
                  <p className="text-[13px] mt-0.5" style={{ color: c.grey }}>
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close sheet"
                className="min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5 shrink-0 cursor-pointer"
                style={{ borderColor: s.cardBorder, color: c.text }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {children}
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
          border: `1px solid ${s.cardBorder}`,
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
