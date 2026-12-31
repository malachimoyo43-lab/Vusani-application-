import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '../context/ThemeContext.tsx';

export const TOUR_DONE_KEY = 'vusani_tutorial_done';
const AUTO_ADVANCE_MS = 4000;
const SPOTLIGHT_PAD = 6;

interface TourStep {
  id: string;
  selector: string;
  text: string;
}

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'mode-switch',
    selector: '[data-tour="mode-switch"]',
    text: 'Switch here between Buyer mode and Seller mode.',
  },
  {
    id: 'marketplace',
    selector: '[data-tour="marketplace"]',
    text: 'Buy and sell products here in the Marketplace.',
  },
  {
    id: 'jobs',
    selector: '[data-tour="jobs"]',
    text: 'Find jobs or post work here.',
  },
  {
    id: 'me',
    selector: '[data-tour="me"]',
    text: 'Your profile, settings and account are here.',
  },
];

function isTourDone(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(TOUR_DONE_KEY) === 'true';
  } catch {
    return true;
  }
}

function markTourDone() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TOUR_DONE_KEY, 'true');
  } catch {
    // ignore storage restrictions
  }
}

function findVisibleTarget(selector: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  try {
    const nodes = document.querySelectorAll<HTMLElement>(selector);
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i];
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const style = window.getComputedStyle(el);
        if (style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0) {
          return el;
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
  bottom: number;
  right: number;
}

function measureRect(el: HTMLElement): RectBox {
  const r = el.getBoundingClientRect();
  return {
    top: r.top,
    left: r.left,
    width: r.width,
    height: r.height,
    bottom: r.bottom,
    right: r.right,
  };
}

export const FirstTimeTour: React.FC<{ active: boolean }> = ({ active }) => {
  const { isDark } = useTheme();
  const [open, setOpen] = useState(false);
  const [stepIdx, setStepIdx] = useState<number>(-1);
  const [targetRect, setTargetRect] = useState<RectBox | null>(null);
  const [progressKey, setProgressKey] = useState(0);
  const timerRef = useRef<number | null>(null);
  const targetElRef = useRef<HTMLElement | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const finishTour = useCallback(() => {
    clearTimer();
    markTourDone();
    targetElRef.current = null;
    setOpen(false);
    setTargetRect(null);
    setStepIdx(-1);
  }, [clearTimer]);

  const resolveStepFrom = useCallback(
    (startIndex: number) => {
      for (let i = startIndex; i < TOUR_STEPS.length; i += 1) {
        const el = findVisibleTarget(TOUR_STEPS[i].selector);
        if (el) {
          targetElRef.current = el;
          try {
            el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          } catch {
            // ignore scroll errors
          }
          setStepIdx(i);
          setTargetRect(measureRect(el));
          setProgressKey((k) => k + 1);
          setOpen(true);
          return;
        }
      }
      // No remaining visible targets — finish cleanly without crashing.
      finishTour();
    },
    [finishTour]
  );

  const handleNext = useCallback(() => {
    clearTimer();
    if (stepIdx + 1 >= TOUR_STEPS.length) {
      finishTour();
      return;
    }
    resolveStepFrom(stepIdx + 1);
  }, [clearTimer, finishTour, resolveStepFrom, stepIdx]);

  // Trigger tour once when authenticated/guest enters the app for the first time
  useEffect(() => {
    if (!active || open || isTourDone()) return;
    const t = window.setTimeout(() => {
      if (!isTourDone()) {
        resolveStepFrom(0);
      }
    }, 450);
    return () => window.clearTimeout(t);
  }, [active, open, resolveStepFrom]);

  // Auto-advance every 4 seconds while visible
  useEffect(() => {
    if (!open || stepIdx < 0) return;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      handleNext();
    }, AUTO_ADVANCE_MS);
    return clearTimer;
  }, [open, stepIdx, progressKey, clearTimer, handleNext]);

  // Keep spotlight aligned on resize/scroll
  useEffect(() => {
    if (!open || stepIdx < 0) return;
    let raf: number | null = null;
    const sync = () => {
      if (raf !== null) return;
      raf = window.requestAnimationFrame(() => {
        raf = null;
        const el = targetElRef.current || findVisibleTarget(TOUR_STEPS[stepIdx].selector);
        if (!el) {
          handleNext();
          return;
        }
        const rect = measureRect(el);
        if (rect.width <= 0 || rect.height <= 0) {
          handleNext();
          return;
        }
        setTargetRect(rect);
      });
    };
    window.addEventListener('resize', sync);
    window.addEventListener('scroll', sync, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('scroll', sync, { capture: true });
      if (raf !== null) window.cancelAnimationFrame(raf);
    };
  }, [open, stepIdx, handleNext]);

  if (!open || stepIdx < 0 || !targetRect || typeof document === 'undefined') {
    return null;
  }

  const current = TOUR_STEPS[stepIdx];
  const isLast = stepIdx === TOUR_STEPS.length - 1;
  const vw = window.innerWidth || 360;
  const vh = window.innerHeight || 640;

  const holeTop = Math.max(0, targetRect.top - SPOTLIGHT_PAD);
  const holeLeft = Math.max(0, targetRect.left - SPOTLIGHT_PAD);
  const holeWidth = Math.min(vw - holeLeft, targetRect.width + SPOTLIGHT_PAD * 2);
  const holeHeight = Math.min(vh - holeTop, targetRect.height + SPOTLIGHT_PAD * 2);

  const cardWidth = Math.min(312, vw - 32);
  const targetCenterX = holeLeft + holeWidth / 2;
  const cardLeft = Math.max(16, Math.min(vw - cardWidth - 16, targetCenterX - cardWidth / 2));

  const placeAbove = holeTop > vh * 0.55;
  const cardStyle: React.CSSProperties = {
    position: 'fixed',
    left: cardLeft,
    width: cardWidth,
    zIndex: 10002,
    backgroundColor: 'var(--card)',
    color: 'var(--text)',
    borderColor: 'var(--border)',
    ...(placeAbove
      ? { bottom: Math.max(16, vh - holeTop + 12) }
      : { top: Math.min(vh - 180, holeTop + holeHeight + 12) }),
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick app tour"
      data-no-swipe-back="true"
      data-no-feature-swipe="true"
      className="fixed inset-0 z-[10000]"
    >
      {/* Dimmed click-blocking overlay with transparent spotlight cutout */}
      <div
        aria-hidden="true"
        onClick={(e) => e.stopPropagation()}
        className="fixed inset-0"
        style={{ zIndex: 10000 }}
      />
      <div
        aria-hidden="true"
        className="fixed pointer-events-none rounded-2xl transition-all duration-200 ease-out"
        style={{
          top: holeTop,
          left: holeLeft,
          width: holeWidth,
          height: holeHeight,
          zIndex: 10001,
          boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.58)',
          borderWidth: 2,
          borderStyle: 'solid',
          borderColor: isDark ? 'var(--accent)' : 'var(--primary)',
        }}
      />

      {/* Single-sentence tooltip card using theme variables only */}
      <div
        className="rounded-2xl border p-4 shadow-2xl space-y-3"
        style={cardStyle}
      >
        <p className="text-[14px] leading-snug font-medium" style={{ color: 'var(--text)' }}>
          {current.text}
        </p>

        {/* Subtle 4-second auto-advance bar */}
        <div
          aria-hidden="true"
          className="h-1 w-full rounded-full overflow-hidden"
          style={{ backgroundColor: 'var(--border)' }}
        >
          <div
            key={progressKey}
            className="h-full origin-left rounded-full"
            style={{
              backgroundColor: 'var(--primary)',
              animation: `vusani-tour-progress ${AUTO_ADVANCE_MS}ms linear forwards`,
            }}
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={finishTour}
            className="px-3 h-9 rounded-full border text-[12.5px] font-medium cursor-pointer hover:opacity-80"
            style={{
              backgroundColor: 'var(--bg)',
              color: 'var(--muted)',
              borderColor: 'var(--border)',
            }}
          >
            Skip
          </button>

          <button
            type="button"
            onClick={handleNext}
            className="px-4 h-9 rounded-full text-[12.5px] font-semibold cursor-pointer hover:opacity-90"
            style={{
              backgroundColor: 'var(--primary)',
              color: 'var(--on-primary)',
            }}
          >
            {isLast ? 'Done' : 'Next'}
          </button>
        </div>
      </div>

      <style>{`@keyframes vusani-tour-progress { from { transform: scaleX(0); } to { transform: scaleX(1); } }`}</style>
    </div>,
    document.body
  );
};

export default FirstTimeTour;
