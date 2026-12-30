import React, { useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../lib/motion.ts';

const APPLE_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

/**
 * 1. MASK RISE
 * Subtle clipped vertical entrance for selected page headings.
 */
export const MaskRise: React.FC<{
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
}> = ({ children, className = '', delayMs = 0 }) => {
  const reduced = usePrefersReducedMotion();
  if (reduced) {
    return <span className={`inline-block max-w-full ${className}`}>{children}</span>;
  }
  return (
    <span className={`inline-block max-w-full overflow-hidden align-bottom ${className}`}>
      <span
        className="inline-block max-w-full motion-mask-rise"
        style={{ animationDelay: `${delayMs}ms` }}
      >
        {children}
      </span>
    </span>
  );
};

/**
 * 2. NUMBER COUNT-UP
 * Smooth eased numerical transition for dashboard statistics and financial figures.
 */
export const NumberCountUp: React.FC<{
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  durationMs?: number;
  className?: string;
  style?: React.CSSProperties;
}> = ({
  value,
  decimals = 0,
  prefix = '',
  suffix = '',
  durationMs = 520,
  className = '',
  style,
}) => {
  const reduced = usePrefersReducedMotion();
  const safeTarget = Number.isFinite(value) ? value : 0;
  const [display, setDisplay] = useState<number>(reduced ? safeTarget : 0);
  const prevRef = useRef<number>(reduced ? safeTarget : 0);

  useEffect(() => {
    if (reduced) {
      setDisplay(safeTarget);
      prevRef.current = safeTarget;
      return;
    }

    const from = prevRef.current;
    const to = safeTarget;
    if (from === to) {
      setDisplay(to);
      return;
    }

    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const current = from + (to - from) * eased;
      setDisplay(current);
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        setDisplay(to);
        prevRef.current = to;
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [safeTarget, durationMs, reduced]);

  const formatted =
    decimals > 0
      ? display.toLocaleString(undefined, {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        })
      : Math.round(display).toLocaleString();

  return (
    <span className={`tabular-nums ${className}`} style={style}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
};

/**
 * 3. SCROLL REVEAL
 * Gentle content appearance as users navigate down a page.
 */
export const ScrollReveal: React.FC<{
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
  style?: React.CSSProperties;
}> = ({ children, className = '', delayMs = 0, style }) => {
  const reduced = usePrefersReducedMotion();
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(reduced);

  useEffect(() => {
    if (reduced) {
      setVisible(true);
      return;
    }
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [reduced]);

  return (
    <div
      ref={ref}
      className={className}
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? 'translate3d(0, 0, 0)' : 'translate3d(0, 12px, 0)',
        transition: reduced
          ? 'none'
          : `opacity 380ms ${APPLE_EASE} ${delayMs}ms, transform 380ms ${APPLE_EASE} ${delayMs}ms`,
        willChange: visible ? 'auto' : 'opacity, transform',
        ...style,
      }}
    >
      {children}
    </div>
  );
};
