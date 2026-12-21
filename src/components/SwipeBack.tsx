import React, { useRef, useState } from 'react';
import { MOTION } from '../lib/motion.ts';

interface SwipeBackProps {
  onGoBack: () => void;
  enabled?: boolean;
  children: React.ReactNode;
}

/**
 * Returns true if the touch originated inside a region where swipe-back
 * must never steal gestures (maps, vertical reels, horizontal scroll rows, inputs).
 */
function isSwipeBlockedTarget(target: EventTarget | null, stopEl: HTMLElement | null): boolean {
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
      node.hasAttribute('data-no-swipe-back') ||
      node.hasAttribute('data-map-drag') ||
      node.hasAttribute('data-vertical-reels') ||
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
 * Swipe-back-anywhere container for detail screens:
 * - Starts from anywhere (not edge-only) when swipe-back is enabled
 * - Activates after +20px horizontal drag; cancels immediately on ±20px vertical scroll
 * - Skips maps, horizontal scroll rows, vertical reels, and form inputs
 * - Shows a darkened parallax layer underneath representing the previous screen
 * - Release past 35% of screen width OR fast flick (>800 px/s) navigates back
 * - Otherwise springs smoothly back to origin
 */
export const SwipeBack: React.FC<SwipeBackProps> = ({
  onGoBack,
  enabled = true,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [completing, setCompleting] = useState(false);

  const startRef = useRef<{
    x: number;
    y: number;
    t: number;
    lastX: number;
    locked: 'none' | 'x' | 'y';
  }>({
    x: 0,
    y: 0,
    t: 0,
    lastX: 0,
    locked: 'none',
  });

  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth || 390 : 390;
  const progress = Math.min(1, Math.max(0, dx / viewportWidth));

  const resetGesture = () => {
    setDragging(false);
    setCompleting(false);
    setDx(0);
    startRef.current.locked = 'none';
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!enabled || completing || e.touches.length !== 1) return;
    if (isSwipeBlockedTarget(e.target, containerRef.current)) {
      startRef.current.locked = 'y';
      return;
    }
    const t = e.touches[0];
    startRef.current = {
      x: t.clientX,
      y: t.clientY,
      t: Date.now(),
      lastX: t.clientX,
      locked: 'none',
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!enabled || completing || startRef.current.locked === 'y' || e.touches.length !== 1) return;
    const t = e.touches[0];
    const diffX = t.clientX - startRef.current.x;
    const diffY = t.clientY - startRef.current.y;

    if (startRef.current.locked === 'none') {
      if (Math.abs(diffY) > 20) {
        startRef.current.locked = 'y';
        return;
      }
      if (diffX < -12) {
        startRef.current.locked = 'y';
        return;
      }
      if (diffX > 20) {
        startRef.current.locked = 'x';
        setDragging(true);
      }
      return;
    }

    startRef.current.lastX = t.clientX;
    if (diffX > 0) {
      setDx(diffX);
    } else {
      setDx(0);
    }
  };

  const handleTouchEnd = () => {
    if (!enabled || startRef.current.locked !== 'x') {
      startRef.current.locked = 'none';
      return;
    }
    const dt = Math.max(1, Date.now() - startRef.current.t);
    const totalDx = Math.max(0, startRef.current.lastX - startRef.current.x);
    const velocityX = (totalDx / dt) * 1000;
    const shouldGoBack = totalDx > viewportWidth * 0.35 || velocityX > 800;

    startRef.current.locked = 'none';
    setDragging(false);

    if (shouldGoBack) {
      setCompleting(true);
      setDx(viewportWidth);
      window.setTimeout(() => {
        onGoBack();
        resetGesture();
      }, MOTION.exitMs);
    } else {
      setDx(0);
    }
  };

  return (
    <div ref={containerRef} className="relative overflow-x-clip">
      {/* Darkened parallax underlay simulating the previous screen underneath */}
      {(dragging || completing || dx > 0) && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-0 pointer-events-none"
          style={{
            backgroundColor: `rgba(0, 0, 0, ${(0.34 * (1 - progress)).toFixed(3)})`,
            transform: `translate3d(${-24 * (1 - progress)}%, 0, 0)`,
            transition: dragging
              ? 'none'
              : `opacity ${MOTION.exitMs}ms cubic-bezier(${MOTION.easing.join(',')}), transform ${MOTION.enterMs}ms cubic-bezier(${MOTION.easing.join(',')})`,
          }}
        />
      )}

      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={resetGesture}
        style={{
          transform: dx > 0 ? `translate3d(${dx}px, 0, 0)` : undefined,
          transition: dragging
            ? 'none'
            : completing
              ? `transform ${MOTION.exitMs}ms cubic-bezier(${MOTION.easing.join(',')})`
              : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          boxShadow: dx > 4 ? '-12px 0 32px rgba(0, 0, 0, 0.18)' : undefined,
          willChange: dragging || completing ? 'transform' : undefined,
        }}
        className="relative z-10 min-h-[1px]"
      >
        {children}
      </div>
    </div>
  );
};

export default SwipeBack;
