/**
 * Central feature flags for unfinished or staged Vusani rooms.
 * Rule: When a flag is false, zero buttons or entry points are rendered anywhere.
 */
export const FEATURE_FLAGS = {
  /** Markets (paper trading / charts) stays hidden until stable */
  MARKETS_ENABLED: false,
} as const;
