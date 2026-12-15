import type { AggregatedSocialSummary } from "./types";

/**
 * Pure, reusable Social Habit Score module.
 * All thresholds and weights live in this single constant object so the score
 * can later be displayed directly inside the Home Dashboard Performance section
 * with zero duplication.
 */
export const SOCIAL_HABIT_SCORE_CONFIG = {
  MAX_MINUTES_FOR_FULL_TIME_SCORE: 180,
  TIME_SCORE_WEIGHT: 60,
  MAX_OPENS_FOR_FULL_OPEN_SCORE: 40,
  OPEN_SCORE_WEIGHT: 40,
  LOW_UPPER_BOUND: 35, // score < 35 -> Low
  HIGH_LOWER_BOUND: 65, // 35..65 -> Moderate, > 65 -> High
} as const;

export type SocialHabitLevel = "low" | "moderate" | "high";

export interface SocialHabitScoreResult {
  score: number;
  timeScore: number;
  openScore: number;
  level: SocialHabitLevel;
  dailyAverageMinutes: number;
  dailyAverageOpens: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Computes the Social Habit score (0..100) from daily minutes and daily opens:
 *   timeScore = clamp(totalMinutes / 180, 0, 1) * 60
 *   openScore = clamp(totalOpens / 40, 0, 1) * 40
 *   score = timeScore + openScore
 *   Low < 35, Moderate 35-65, High > 65
 */
export function computeSocialHabitScore(
  totalMinutes: number,
  totalOpens: number
): SocialHabitScoreResult {
  const safeMinutes = Math.max(0, Number.isFinite(totalMinutes) ? totalMinutes : 0);
  const safeOpens = Math.max(0, Number.isFinite(totalOpens) ? totalOpens : 0);
  const c = SOCIAL_HABIT_SCORE_CONFIG;

  const timeScore =
    clamp(safeMinutes / c.MAX_MINUTES_FOR_FULL_TIME_SCORE, 0, 1) * c.TIME_SCORE_WEIGHT;
  const openScore =
    clamp(safeOpens / c.MAX_OPENS_FOR_FULL_OPEN_SCORE, 0, 1) * c.OPEN_SCORE_WEIGHT;
  const score = Math.round((timeScore + openScore) * 10) / 10;

  let level: SocialHabitLevel;
  if (score < c.LOW_UPPER_BOUND) {
    level = "low";
  } else if (score <= c.HIGH_LOWER_BOUND) {
    level = "moderate";
  } else {
    level = "high";
  }

  return {
    score,
    timeScore: Math.round(timeScore * 10) / 10,
    openScore: Math.round(openScore * 10) / 10,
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
