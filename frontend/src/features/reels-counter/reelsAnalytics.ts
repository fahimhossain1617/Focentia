import {
  createEmptyPlatformStats,
  SOCIAL_PLATFORM_KEYS,
  type AggregatedUsageSummary,
  type DailyUsageRecord,
  type PlatformDailyStats,
  type SocialPlatformKey,
} from "./types";

/**
 * Returns local calendar date formatted as YYYY-MM-DD.
 */
export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Pure aggregation helper shared by Settings → Reels Counter and (in a future update) the Dashboard.
 */
export function computeUsageSummary(
  records: DailyUsageRecord[],
  range: "today" | "7d",
  todayKey: string = getLocalDateKey()
): AggregatedUsageSummary {
  const platforms: Record<SocialPlatformKey, PlatformDailyStats> = {
    facebook: createEmptyPlatformStats(),
    instagram: createEmptyPlatformStats(),
    youtube: createEmptyPlatformStats(),
    tiktok: createEmptyPlatformStats(),
  };

  let otherSocialMediaTimeMs = 0;

  const filtered =
    range === "today"
      ? records.filter((r) => r.date === todayKey)
      : records.slice(-7);

  for (const day of filtered) {
    otherSocialMediaTimeMs += Math.max(0, day.otherSocialMediaTimeMs || 0);
    for (const key of SOCIAL_PLATFORM_KEYS) {
      const stats = day.platforms?.[key];
      if (!stats) continue;
      platforms[key].totalAppTimeMs += Math.max(0, stats.totalAppTimeMs || 0);
      platforms[key].reelsTimeMs += Math.max(0, stats.reelsTimeMs || 0);
      platforms[key].reelsCount += Math.max(0, stats.reelsCount || 0);
    }
  }

  let totalReelsCount = 0;
  let totalReelsTimeMs = 0;
  let totalPlatformAppTimeMs = 0;

  for (const key of SOCIAL_PLATFORM_KEYS) {
    totalReelsCount += platforms[key].reelsCount;
    totalReelsTimeMs += platforms[key].reelsTimeMs;
    totalPlatformAppTimeMs += platforms[key].totalAppTimeMs;
  }

  const totalSocialMediaTimeMs = totalPlatformAppTimeMs + otherSocialMediaTimeMs;
  const hasAnyData =
    totalReelsCount > 0 || totalReelsTimeMs > 0 || totalSocialMediaTimeMs > 0;

  return {
    range,
    platforms,
    otherSocialMediaTimeMs,
    totalReelsCount,
    totalReelsTimeMs,
    totalSocialMediaTimeMs,
    hasAnyData,
  };
}

/**
 * Formats milliseconds into a compact English or Bangla duration string.
 */
export function formatDurationMs(ms: number, lang: "en" | "bn"): string {
  const safeMs = Math.max(0, ms || 0);
  if (safeMs === 0) return lang === "bn" ? "০ মি." : "0m";
  const totalSec = Math.floor(safeMs / 1000);
  if (totalSec < 60) {
    return lang === "bn" ? `${totalSec} সে.` : `${totalSec}s`;
  }
  const totalMin = Math.floor(totalSec / 60);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours === 0) {
    return lang === "bn" ? `${mins} মি.` : `${mins}m`;
  }
  if (mins === 0) {
    return lang === "bn" ? `${hours} ঘ.` : `${hours}h`;
  }
  return lang === "bn" ? `${hours} ঘ. ${mins} মি.` : `${hours}h ${mins}m`;
}
