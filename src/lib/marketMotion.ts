import type { HTMLMotionProps, Transition, Variants } from 'motion/react';

/** Core snappy spring for Marketplace interactions (stiffness 420, damping 34). */
export const spring: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 34,
};

/** Softer spring for dock entrances and larger panels. */
export const softSpring: Transition = {
  type: 'spring',
  stiffness: 320,
  damping: 30,
};

/** Slide + fade screen transition for Marketplace views. */
export const screenMotion: Pick<HTMLMotionProps<'div'>, 'initial' | 'animate' | 'exit' | 'transition'> = {
  initial: { opacity: 0, x: 24 },
  animate: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: -24 },
  transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] },
};

/** Parent stagger container for product grids and horizontal shelves. */
export const stagger: Variants = {
  initial: {},
  animate: {
    transition: {
      staggerChildren: 0.045,
      delayChildren: 0.03,
    },
  },
};

/** Child entrance animation for product cards. */
export const popUp: Variants = {
  initial: { opacity: 0, y: 14, scale: 0.96 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: spring,
  },
};

/** Tactile tap scale 0.94 preset for Marketplace cards and buttons. */
export const tap: Pick<HTMLMotionProps<'div'>, 'whileTap' | 'transition'> = {
  whileTap: { scale: 0.94 },
  transition: spring,
};
