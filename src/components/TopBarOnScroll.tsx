import React, { useEffect, useState } from 'react';

const SCROLL_START = 80;
const SCROLL_END = 140;
const HIDDEN_OFFSET_PX = -70;

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Web equivalent of useTopBar():
 * Tracks vertical scroll and smoothly reveals the header between 80px and 140px.
 */
export function useTopBar(enabled: boolean) {
  const [progress, setProgress] = useState<number>(() => {
    if (!enabled || typeof window === 'undefined') return 1;
    return clamp01((window.scrollY - SCROLL_START) / (SCROLL_END - SCROLL_START));
  });

  useEffect(() => {
    if (!enabled) {
      setProgress(1);
      return;
    }

    let frame = 0;
    const update = () => {
      frame = 0;
      const y = window.scrollY || 0;
      setProgress(clamp01((y - SCROLL_START) / (SCROLL_END - SCROLL_START)));
    };

    const onScroll = () => {
      if (!frame) {
        frame = window.requestAnimationFrame(update);
      }
    };

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [enabled]);

  const opacity = enabled ? progress : 1;
  const translateY = enabled ? HIDDEN_OFFSET_PX * (1 - progress) : 0;
  const interactive = !enabled || progress > 0.05;

  const style: React.CSSProperties = enabled
    ? {
        opacity,
        transform: `translate3d(0, ${translateY.toFixed(2)}px, 0)`,
        pointerEvents: interactive ? 'auto' : 'none',
        willChange: 'transform, opacity',
      }
    : {};

  return { progress, opacity, translateY, interactive, style };
}

export const TopBarOnScroll: React.FC<{
  active: boolean;
  style?: React.CSSProperties;
  topInset?: string;
  children: React.ReactNode;
}> = ({ active, style, topInset, children }) => {
  if (!active) {
    return <>{children}</>;
  }

  return (
    <div
      style={{
        ...style,
        paddingTop: topInset,
      }}
      className="fixed top-0 left-0 right-0 z-50"
    >
      {children}
    </div>
  );
};
