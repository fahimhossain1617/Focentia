import {
  createEmptyPlatformStats,
  SOCIAL_PLATFORM_KEYS,
  type AggregatedSocialSummary,
  type DailyUsageRecord,
  type PlatformDailyStats,
  type SocialPlatformKey,
} from "./types";

const BANGLA_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

export function toBanglaDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)] ?? d);
}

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
 * Pure aggregation helper shared by Settings -> Social Time and future Dashboard views.
 */
export function computeSocialSummary(
  records: DailyUsageRecord[],
  range: "today" | "7d",
  todayKey: string = getLocalDateKey()
): AggregatedSocialSummary {
  const platforms: Record<SocialPlatformKey, PlatformDailyStats> = {
    facebook: createEmptyPlatformStats(),
    instagram: createEmptyPlatformStats(),
    youtube: createEmptyPlatformStats(),
    tiktok: createEmptyPlatformStats(),
    messenger: createEmptyPlatformStats(),
  };

  let otherSocialMediaTimeMs = 0;
  let otherSocialMediaOpenCount = 0;

  const filtered =
    range === "today"
      ? records.filter((r) => r.date === todayKey)
      : records.slice(-7);

  for (const day of filtered) {
    otherSocialMediaTimeMs += Math.max(0, day.otherSocialMediaTimeMs || 0);
    otherSocialMediaOpenCount += Math.max(0, day.otherSocialMediaOpenCount || 0);
    for (const key of SOCIAL_PLATFORM_KEYS) {
      const stats = day.platforms?.[key];
      if (!stats) continue;
      platforms[key].totalTimeMs += Math.max(0, stats.totalTimeMs || 0);
      platforms[key].openCount += Math.max(0, stats.openCount || 0);
      platforms[key].longestSessionMs = Math.max(
        platforms[key].longestSessionMs || 0,
        Math.max(0, stats.longestSessionMs || 0)
      );
    }
  }

  let totalPlatformTimeMs = 0;
  let totalPlatformOpens = 0;

  for (const key of SOCIAL_PLATFORM_KEYS) {
    totalPlatformTimeMs += platforms[key].totalTimeMs;
    totalPlatformOpens += platforms[key].openCount;
  }

  const totalSocialTimeMs = totalPlatformTimeMs + otherSocialMediaTimeMs;
  const totalOpens = totalPlatformOpens + otherSocialMediaOpenCount;
  const hasAnyData = totalSocialTimeMs > 0 || totalOpens > 0;

  return {
    range,
    daysCount: range === "7d" ? Math.max(1, filtered.length || 7) : 1,
    platforms,
    otherSocialMediaTimeMs,
    otherSocialMediaOpenCount,
    totalSocialTimeMs,
    totalOpens,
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
    return lang === "bn" ? `${toBanglaDigits(totalSec)} সে.` : `${totalSec}s`;
  }
  const totalMin = Math.floor(totalSec / 60);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours === 0) {
    return lang === "bn" ? `${toBanglaDigits(mins)} মি.` : `${mins}m`;
  }
  if (mins === 0) {
    return lang === "bn" ? `${toBanglaDigits(hours)} ঘ.` : `${hours}h`;
  }
  return lang === "bn"
    ? `${toBanglaDigits(hours)} ঘ. ${toBanglaDigits(mins)} মি.`
    : `${hours}h ${mins}m`;
}

export function formatOpensCount(count: number, lang: "en" | "bn"): string {
  const safe = Math.max(0, Math.floor(count || 0));
  if (lang === "bn") {
    return `${toBanglaDigits(safe)} বার`;
  }
  return safe === 1 ? "1 time" : `${safe} times`;
}
