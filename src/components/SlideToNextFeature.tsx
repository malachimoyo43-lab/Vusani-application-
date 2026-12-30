import React, { useRef, useState } from 'react';
import { MOTION, usePrefersReducedMotion } from '../lib/motion.ts';

interface SlideToNextFeatureProps {
  /** Ordered list of primary feature route paths (e.g. ['/', '/reels', '/ecosystem', '/me']). */
  featurePaths: string[];
  currentPath: string;
  onNavigate: (path: string) => void;
  enabled?: boolean;
  children: React.ReactNode;
}

/**
 * Check whether touch began inside an interactive control, scroll shelf, map, or vertical reel
 * where horizontal feature swiping must never steal gestures.
 */
function shouldIgnoreHorizontalSwipe(target: EventTarget | null, stopEl: HTMLElement | null): boolean {
  let node = target as HTMLElement | null;
  while (node && node !== stopEl) {
    const tag = node.tagName;
    if (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      tag === 'OPTION' ||
      node.isContentEditable
    ) {
      return true;
    }
    if (
      node.hasAttribute('data-no-feature-swipe') ||
      node.hasAttribute('data-no-swipe-back') ||
      node.hasAttribute('data-map-drag') ||
      node.classList?.contains('gm-style')
    ) {
      return true;
    }
    if (typeof window !== 'undefined' && node.scrollWidth > node.clientWidth + 4) {
      const ox = window.getComputedStyle(node).overflowX;
      if (ox === 'auto' || ox === 'scroll') {
        return true;
      }
    }
    node = node.parentElement;
  }
  return false;
}

/**
 * Interruptible "Slide to next feature" horizontal swipe container for primary tabs:
 * - Strictly uses transform + opacity (safe on low-end Android)
 * - Cancels immediately on vertical scroll or multi-touch
 * - Applies rubber-band resistance at the first and last tab, snapping back in 220ms
 * - Never blocks Back/Pay/Upload or horizontal scroll rows
 * - Honors prefers-reduced-motion (disables drag offset translation)
 */
export const SlideToNextFeature: React.FC<SlideToNextFeatureProps> = ({
  featurePaths,
  currentPath,
  onNavigate,
  enabled = true,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const reduced = usePrefersReducedMotion();
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const gestureRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    startTime: number;
    locked: 'none' | 'x' | 'y';
  }>({
    startX: 0,
    startY: 0,
    lastX: 0,
    startTime: 0,
    locked: 'none',
  });

  const normalized = currentPath.split('?')[0].replace(/\/+$/, '') || '/';
  const currentIndex = featurePaths.findIndex((p) => {
    const base = p.split('?')[0].replace(/\/+$/, '') || '/';
    return base === '/' ? normalized === '/' : normalized === base || normalized.startsWith(`${base}/`);
  });
  const active = enabled && currentIndex >= 0 && featurePaths.length > 1;

  const reset = () => {
    setDragging(false);
    setDragX(0);
    gestureRef.current.locked = 'none';
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!active || e.touches.length !== 1) return;
    if (shouldIgnoreHorizontalSwipe(e.target, containerRef.current)) {
      gestureRef.current.locked = 'y';
      return;
    }
    const touch = e.touches[0];
    gestureRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      lastX: touch.clientX,
      startTime: Date.now(),
      locked: 'none',
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!active || gestureRef.current.locked === 'y' || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const diffX = touch.clientX - gestureRef.current.startX;
    const diffY = touch.clientY - gestureRef.current.startY;

    if (gestureRef.current.locked === 'none') {
      if (Math.abs(diffY) > 16) {
        gestureRef.current.locked = 'y';
        return;
      }
      if (Math.abs(diffX) > 22 && Math.abs(diffX) > Math.abs(diffY) * 1.4) {
        gestureRef.current.locked = 'x';
        setDragging(true);
      } else {
        return;
      }
    }

    gestureRef.current.lastX = touch.clientX;
    const movingPrev = diffX > 0;
    const atBoundary =
      (movingPrev && currentIndex === 0) ||
      (!movingPrev && currentIndex === featurePaths.length - 1);

    // Rubber-band resistance at boundary (0.28x), soft capped drag inside tabs (0.65x)
    const damped = atBoundary ? diffX * 0.25 : Math.max(-96, Math.min(96, diffX * 0.55));
    setDragX(reduced ? 0 : damped);
  };

  const handleTouchEnd = () => {
    if (!active || gestureRef.current.locked !== 'x') {
      gestureRef.current.locked = 'none';
      return;
    }
    const dt = Math.max(1, Date.now() - gestureRef.current.startTime);
    const totalDx = gestureRef.current.lastX - gestureRef.current.startX;
    const velocity = Math.abs((totalDx / dt) * 1000);
    const threshold = 76;
    const fastFlick = velocity > 700 && Math.abs(totalDx) > 36;

    const direction = totalDx < 0 ? 1 : -1;
    const nextIndex = currentIndex + direction;
    const canSlide =
      (Math.abs(totalDx) > threshold || fastFlick) &&
      nextIndex >= 0 &&
      nextIndex < featurePaths.length;

    reset();
    if (canSlide) {
      onNavigate(featurePaths[nextIndex]);
    }
  };

  return (
    <div
      ref={containerRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={reset}
      className="relative min-w-0 w-full"
      style={{
        transform: dragX !== 0 ? `translate3d(${dragX}px, 0, 0)` : undefined,
        opacity: dragX !== 0 ? Math.max(0.88, 1 - Math.abs(dragX) / 480) : undefined,
        transition: dragging
          ? 'none'
          : `transform ${MOTION.normalMs}ms cubic-bezier(${MOTION.easing.join(',')}), opacity ${MOTION.fastMs}ms cubic-bezier(${MOTION.easing.join(',')})`,
        willChange: dragging ? 'transform, opacity' : undefined,
      }}
    >
      {children}
    </div>
  );
};

export default SlideToNextFeature;
