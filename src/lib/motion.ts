import { useEffect, useState } from 'react';

/**
 * Global single-source overlay layer order (lowest to highest):
 * 1 Screen content (10)
 * 2 Ghost tab (30)
 * 3 Sticky action bar (40)
 * 4 Bottom sheet / product sheet (60)
 * 5 Sheet sticky bar inside sheet (70)
 * 6 Modal / checkout / Voice / AI consent (80)
 * 7 Toast only (100)
 */
export const LAYERS = {
  screen: 10,
  ghostTab: 30,
  stickyBar: 40,
  sheet: 60,
  sheetStickyBar: 70,
  modal: 80,
  toast: 100,
} as const;

export const MOTION = {
  /** Enter duration in ms (0.25s) */
  enterMs: 250,
  /** Sheet/page enter duration in ms (0.30s) */
  sheetEnterMs: 300,
  /** Exit duration in ms (0.15s) */
  exitMs: 150,
  /** Small tap/chip/icon duration in ms (0.2s) */
  fastMs: 200,
  /** Pressed scale duration in ms (0.1s) */
  pressMs: 100,
  /** Reduced motion fade duration in ms (0.1s) */
  reducedMs: 100,
  /** Enter duration in seconds for Motion/Framer */
  enter: 0.25,
  /** Sheet/page enter duration in seconds */
  sheetEnter: 0.3,
  /** Exit duration in seconds for Motion/Framer */
  exit: 0.15,
  /** Fast tap/icon duration in seconds for Motion/Framer */
  fast: 0.2,
  /** Press scale duration in seconds */
  press: 0.1,
  /** Reduced motion fade duration in seconds */
  reduced: 0.1,
  /** Pressed scale factor */
  pressedScale: 0.97,
  /** Ease-out cubic: fast start, soft stop (never linear) */
  easing: [0.33, 1, 0.68, 1] as [number, number, number, number],
  /** Ease-in cubic for exits */
  exitEasing: [0.32, 0, 0.67, 0] as [number, number, number, number],
  /** Tuned spring for active pills & tab shrink/expand */
  spring: {
    type: 'spring' as const,
    damping: 22,
    stiffness: 260,
    mass: 0.9,
  },
  /** Sheet spring with slight overshoot (<= 1.02) */
  sheetSpring: {
    type: 'spring' as const,
    damping: 26,
    stiffness: 310,
    mass: 0.85,
  },
} as const;

export const ENTER_TRANSITION = {
  duration: MOTION.enter,
  ease: MOTION.easing,
};

export const EXIT_TRANSITION = {
  duration: MOTION.exit,
  ease: MOTION.exitEasing,
};

export const FAST_TRANSITION = {
  duration: MOTION.fast,
  ease: MOTION.easing,
};

/**
 * Compute CSS transform-origin string relative to the viewport so menus, sheets,
 * and detail cards visually expand from and shrink back into the exact button tapped.
 */
export function getTapOrigin(el: HTMLElement | null): string {
  if (!el || typeof window === 'undefined') return '50% 50%';
  const rect = el.getBoundingClientRect();
  const cx = Math.round(rect.left + rect.width / 2);
  const cy = Math.round(rect.top + rect.height / 2);
  return `${cx}px ${cy}px`;
}

/** Last tapped origin tracked globally so sheets opened via state grow from the tap point. */
let lastTapOrigin = '50% 80%';
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    (e) => {
      lastTapOrigin = `${Math.round(e.clientX)}px ${Math.round(e.clientY)}px`;
    },
    { passive: true, capture: true }
  );
}
export function getLastTapOrigin(): string {
  return lastTapOrigin;
}

/** Shared counter for open sheets/modals/overlays so GhostTabBar hides while any is open. */
let activeOverlayCount = 0;
const overlayListeners = new Set<(count: number) => void>();

export function registerOpenOverlay(): () => void {
  activeOverlayCount += 1;
  overlayListeners.forEach((cb) => cb(activeOverlayCount));
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeOverlayCount = Math.max(0, activeOverlayCount - 1);
    overlayListeners.forEach((cb) => cb(activeOverlayCount));
  };
}

export function useHasOpenOverlay(): boolean {
  const [count, setCount] = useState(activeOverlayCount);
  useEffect(() => {
    const cb = (n: number) => setCount(n);
    overlayListeners.add(cb);
    setCount(activeOverlayCount);
    return () => {
      overlayListeners.delete(cb);
    };
  }, []);
  return count > 0;
}

/** Respect OS/browser prefers-reduced-motion setting (fade 100ms only when enabled). */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    setReduced(mq.matches);
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else mq.addListener(onChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', onChange);
      else mq.removeListener(onChange);
    };
  }, []);

  return reduced;
}

/** Detect mobile/virtual keyboard open via visualViewport so composer lifts & tab hides. */
export function useKeyboardState(): { open: boolean; offset: number } {
  const [state, setState] = useState({ open: false, offset: 0 });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const vv = window.visualViewport;
    if (!vv) return;

    const update = () => {
      const diff = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      const isOpen = diff > 110;
      setState({ open: isOpen, offset: isOpen ? Math.round(diff) : 0 });
    };

    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);

  return state;
}

/** Track online/offline connectivity for OfflineBanner & cache-first states. */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return online;
}
