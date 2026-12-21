export const MOTION = {
  /** Enter duration in ms (0.25s) */
  enterMs: 250,
  /** Exit duration in ms (0.15s) */
  exitMs: 150,
  /** Small tap/chip/icon duration in ms (0.2s) */
  fastMs: 200,
  /** Enter duration in seconds for Motion/Framer */
  enter: 0.25,
  /** Exit duration in seconds for Motion/Framer */
  exit: 0.15,
  /** Fast tap/icon duration in seconds for Motion/Framer */
  fast: 0.2,
  /** Ease-out cubic: fast start, soft stop (never linear) */
  easing: [0.33, 1, 0.68, 1] as [number, number, number, number],
  /** Tuned spring for active pills & sheet snap-back */
  spring: {
    type: 'spring' as const,
    damping: 22,
    stiffness: 260,
    mass: 0.9,
  },
} as const;

export const ENTER_TRANSITION = {
  duration: MOTION.enter,
  ease: MOTION.easing,
};

export const EXIT_TRANSITION = {
  duration: MOTION.exit,
  ease: MOTION.easing,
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
