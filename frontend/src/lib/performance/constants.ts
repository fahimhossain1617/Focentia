/**
 * Single constant defining the first day of the global calendar week (0 = Sunday .. 6 = Saturday).
 * Change it here once to shift both Weekly range boundaries and graph day order.
 */
export const WEEK_START = 0; // Sunday

/**
 * Single source of truth for Performance Dashboard scoring weights, targets,
 * retention windows, and live refresh cadence.
 */
export const PERFORMANCE_SCORE_CONFIG = {
  TASK_WEIGHT: 0.50,
  FOCUS_WEIGHT: 0.40,
  DISTRACTION_WEIGHT: 0.10,
  DISTRACTION_PENALTY_CAP: 5,
  DEFAULT_DAILY_FOCUS_TARGET_MINUTES: 120,
} as const;

export const PERFORMANCE_RETENTION = {
  /** Minimum history window needed for Weekly & Monthly views. */
  MIN_HISTORY_DAYS: 62,
  /** Daily aggregates older than this are pruned locally. */
  PRUNE_AFTER_DAYS: 90,
} as const;

export const PERFORMANCE_REFRESH = {
  /** Battery-friendly live refresh cadence (30s) when Home is visible. */
  LIVE_INTERVAL_MS: 30_000,
  /** Short cache TTL for native usage queries on demand. */
  NATIVE_USAGE_CACHE_MS: 15_000,
} as const;
