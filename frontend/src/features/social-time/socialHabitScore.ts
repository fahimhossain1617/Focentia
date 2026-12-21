import type { AggregatedSocialSummary } from "./types";

/**
 * Pure, reusable Social Habit Rating module (single source of truth for thresholds).
 * Daily thresholds based on total Social time (Facebook + Instagram + YouTube + TikTok + Messenger):
 * - Under 1 hour (< 60m): Low
 * - 1 to 2.5 hours (60m .. <150m): Moderate
 * - 2.5 to 4 hours (150m .. <240m): High
 * - 4 hours and above (>= 240m): Extreme
 * Weekly and Monthly reuse the exact same scale on the daily average.
 */
export const SOCIAL_HABIT_SCORE_CONFIG = {
  LOW_MAX_MINUTES: 60,        // < 1h
  MODERATE_MAX_MINUTES: 150,  // 1h .. 2.5h
  HIGH_MAX_MINUTES: 240,      // 2.5h .. 4h
  EXTREME_FULL_MINUTES: 300,  // 5h reads near-full (~95-100)
  MAX_CAP_MINUTES: 360,       // 6h = 100
  SCORE_AT_LOW_MAX: 25,
  SCORE_AT_MODERATE_MAX: 55,
  SCORE_AT_HIGH_MAX: 82,
  SCORE_AT_EXTREME_5H: 95,
} as const;

export type SocialHabitLevel = "low" | "moderate" | "high" | "extreme";

export interface SocialHabitScoreResult {
  score: number;
  timeScore: number;
  openScore: number;
  level: SocialHabitLevel;
  dailyAverageMinutes: number;
  dailyAverageOpens: number;
}

function lerp(value: number, inMin: number, inMax: number, outMin: number, outMax: number): number {
  if (inMax <= inMin) return outMax;
  const t = Math.min(1, Math.max(0, (value - inMin) / (inMax - inMin)));
  return outMin + t * (outMax - outMin);
}

export function getSocialHabitLevel(totalMinutes: number): SocialHabitLevel {
  const m = Math.max(0, Number.isFinite(totalMinutes) ? totalMinutes : 0);
  const c = SOCIAL_HABIT_SCORE_CONFIG;
  if (m < c.LOW_MAX_MINUTES) return "low";
  if (m < c.MODERATE_MAX_MINUTES) return "moderate";
  if (m < c.HIGH_MAX_MINUTES) return "high";
  return "extreme";
}

/**
 * Computes the continuous Social Habit score (0..100) from daily social minutes:
 *   - 0m   -> 0   (Low)
 *   - 60m  -> 25  (Moderate starts)
 *   - 150m -> 55  (High starts)
 *   - 240m -> 82  (Extreme starts)
 *   - 300m -> 95  (5 hours clearly reads very high)
 *   - 360m+ -> 100
 */
export function computeSocialHabitScore(
  totalMinutes: number,
  totalOpens: number = 0
): SocialHabitScoreResult {
  const safeMinutes = Math.max(0, Number.isFinite(totalMinutes) ? totalMinutes : 0);
  const safeOpens = Math.max(0, Number.isFinite(totalOpens) ? totalOpens : 0);
  const c = SOCIAL_HABIT_SCORE_CONFIG;

  let rawScore: number;
  if (safeMinutes <= 0) {
    rawScore = 0;
  } else if (safeMinutes < c.LOW_MAX_MINUTES) {
    rawScore = lerp(safeMinutes, 0, c.LOW_MAX_MINUTES, 0, c.SCORE_AT_LOW_MAX);
  } else if (safeMinutes < c.MODERATE_MAX_MINUTES) {
    rawScore = lerp(
      safeMinutes,
      c.LOW_MAX_MINUTES,
      c.MODERATE_MAX_MINUTES,
      c.SCORE_AT_LOW_MAX,
      c.SCORE_AT_MODERATE_MAX
    );
  } else if (safeMinutes < c.HIGH_MAX_MINUTES) {
    rawScore = lerp(
      safeMinutes,
      c.MODERATE_MAX_MINUTES,
      c.HIGH_MAX_MINUTES,
      c.SCORE_AT_MODERATE_MAX,
      c.SCORE_AT_HIGH_MAX
    );
  } else if (safeMinutes < c.EXTREME_FULL_MINUTES) {
    rawScore = lerp(
      safeMinutes,
      c.HIGH_MAX_MINUTES,
      c.EXTREME_FULL_MINUTES,
      c.SCORE_AT_HIGH_MAX,
      c.SCORE_AT_EXTREME_5H
    );
  } else {
    rawScore = lerp(safeMinutes, c.EXTREME_FULL_MINUTES, c.MAX_CAP_MINUTES, c.SCORE_AT_EXTREME_5H, 100);
  }

  const score = Math.round(rawScore * 10) / 10;
  const level = getSocialHabitLevel(safeMinutes);

  return {
    score,
    timeScore: score,
    openScore: 0,
    level,
    dailyAverageMinutes: Math.round(safeMinutes * 10) / 10,
    dailyAverageOpens: Math.round(safeOpens * 10) / 10,
  };
}

/**
 * Evaluates Social Habit score for a Today or Last 7 Days summary.
 * For Last 7 Days, uses the daily average across the 7-day window.
 */
export function computeSocialHabitScoreForSummary(
  summary: Pick<AggregatedSocialSummary, "range" | "daysCount" | "totalSocialTimeMs" | "totalOpens">
): SocialHabitScoreResult {
  const divisor = summary.range === "7d" ? Math.max(1, summary.daysCount || 7) : 1;
  const avgMinutes = Math.max(0, summary.totalSocialTimeMs || 0) / 60_000 / divisor;
  const avgOpens = Math.max(0, summary.totalOpens || 0) / divisor;
  return computeSocialHabitScore(avgMinutes, avgOpens);
}
