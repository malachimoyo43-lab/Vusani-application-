import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, X } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.tsx';
import { LAYERS, registerOpenOverlay } from '../lib/motion.ts';

let activeFullScreenScrollLocks = 0;

function acquireScrollLock(): () => void {
  activeFullScreenScrollLocks += 1;
  document.body.style.overflow = 'hidden';
  document.documentElement.style.overflow = 'hidden';

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeFullScreenScrollLocks = Math.max(0, activeFullScreenScrollLocks - 1);
    if (activeFullScreenScrollLocks === 0) {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    }
  };
}

interface FullScreenSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
  backIcon?: 'arrow' | 'close';
  hideHeader?: boolean;
  stickyFooter?: React.ReactNode;
  maxWidthClass?: string;
  noBodyPadding?: boolean;
  layer?: 'sheet' | 'modal';
  noBounce?: boolean;
  children: React.ReactNode;
}

/**
 * True full-screen solid page overlay for primary flows
 * (Login / Create Account, Product details, Service booking, Cart, Checkout, Order confirmation, Add Product).
 * Portaled to document.body so parent transforms, perspective, or stacking contexts can never clip or cover controls.
 * Zero backdrop blur, zero dim overlay, and ref-counted scroll lock so closing always restores scrolling immediately.
 */
export const FullScreenSheet: React.FC<FullScreenSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  headerRight,
  backIcon = 'arrow',
  hideHeader = false,
  stickyFooter,
  maxWidthClass = 'max-w-3xl',
  noBodyPadding = false,
  layer = 'sheet',
  children,
}) => {
  const { theme: c, isDark } = useTheme();

  useEffect(() => {
    if (!open) return;
    const unregister = registerOpenOverlay();
    const releaseScroll = acquireScrollLock();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unregister();
      releaseScroll();
    };
  }, [open, onClose]);

  if (!open) return null;

  const zIndex = layer === 'modal' ? LAYERS.modal : LAYERS.sheet;
  const solidBg = isDark ? '#0D1310' : '#FFFFFF';
  const subtleBorder = isDark ? 'rgba(255,255,255,0.1)' : '#E5E9E6';

  const sheetNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Details'}
      data-no-swipe-back="true"
      data-no-feature-swipe="true"
      className="fixed inset-0 flex flex-col overflow-hidden pointer-events-auto"
      style={{
        zIndex,
        backgroundColor: solidBg,
        color: c.text,
      }}
    >
      {!hideHeader && (
        <header
          className="relative z-10 shrink-0 w-full border-b pointer-events-auto"
          style={{
            borderColor: subtleBorder,
            backgroundColor: solidBg,
            paddingTop: 'env(safe-area-inset-top, 0px)',
          }}
        >
          <div className={`mx-auto w-full ${maxWidthClass} px-4 sm:px-6 h-14 flex items-center justify-between gap-3`}>
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={onClose}
                aria-label={backIcon === 'close' ? 'Close' : 'Back'}
                className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center cursor-pointer transition-colors hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
                style={{ color: c.text }}
              >
                {backIcon === 'close' ? (
                  <X className="w-5 h-5" />
                ) : (
                  <ArrowLeft className="w-5 h-5" />
                )}
              </button>
              <div className="min-w-0">
                {title && (
                  <h2 className="text-[16px] font-semibold tracking-[-0.015em] truncate" style={{ color: c.text }}>
                    {title}
                  </h2>
                )}
                {subtitle && (
                  <p className="text-[12px] truncate" style={{ color: c.grey }}>
                    {subtitle}
                  </p>
                )}
              </div>
            </div>
            {headerRight && <div className="shrink-0 flex items-center gap-2">{headerRight}</div>}
          </div>
        </header>
      )}

      <div
        className="relative z-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain pointer-events-auto"
        style={{
          WebkitOverflowScrolling: 'touch',
          paddingBottom: stickyFooter ? 12 : 'max(24px, env(safe-area-inset-bottom, 24px))',
        }}
      >
        <div className={`mx-auto w-full ${maxWidthClass} ${noBodyPadding ? '' : 'px-4 sm:px-6 py-5'}`}>
          {children}
        </div>
      </div>

      {stickyFooter && (
        <footer
          className="relative z-20 shrink-0 w-full border-t pointer-events-auto"
          style={{
            borderColor: subtleBorder,
            backgroundColor: solidBg,
            paddingBottom: 'max(14px, env(safe-area-inset-bottom, 14px))',
          }}
        >
          <div className={`mx-auto w-full ${maxWidthClass} px-4 sm:px-6 pt-3`}>
            {stickyFooter}
          </div>
        </footer>
      )}
    </div>
  );

  if (typeof document === 'undefined') return sheetNode;
  return createPortal(sheetNode, document.body);
};

export default FullScreenSheet;
