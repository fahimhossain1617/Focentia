export type SocialPlatformKey = "facebook" | "instagram" | "youtube" | "tiktok" | "messenger";

export const SOCIAL_PLATFORM_KEYS: SocialPlatformKey[] = [
  "facebook",
  "instagram",
  "youtube",
  "tiktok",
  "messenger",
];

export interface PlatformDailyStats {
  totalTimeMs: number;
  openCount: number;
  longestSessionMs?: number;
}

export interface OtherAppDailyStat {
  packageName: string;
  label: string;
  totalTimeMs: number;
}

export interface DailyUsageRecord {
  date: string; // YYYY-MM-DD (local date)
  platforms: Record<SocialPlatformKey, PlatformDailyStats>;
  otherSocialMediaTimeMs: number;
  otherSocialMediaOpenCount?: number;
  /** Exact total active phone screen-on usage time for this local day (from UsageEvents). */
  totalPhoneTimeMs?: number;
  /** Non-social (and merged other-social) per-app daily usage totals. */
  otherApps?: OtherAppDailyStat[];
}

export interface SocialTimeSettings {
  enabled: boolean;
  platforms: Record<SocialPlatformKey, boolean>;
  notchTipsEnabled: boolean;
  waterReminderEnabled: boolean;
}

export interface SocialTimePermissionStatus {
  usageAccessGranted: boolean;
}

export interface AggregatedSocialSummary {
  range: "today" | "7d";
  daysCount: number;
  platforms: Record<SocialPlatformKey, PlatformDailyStats>;
  otherSocialMediaTimeMs: number;
  otherSocialMediaOpenCount: number;
  totalSocialTimeMs: number;
  totalOpens: number;
  hasAnyData: boolean;
}

export function createEmptyPlatformStats(): PlatformDailyStats {
  return { totalTimeMs: 0, openCount: 0, longestSessionMs: 0 };
}

export function createDefaultSocialTimeSettings(): SocialTimeSettings {
  return {
    enabled: false,
    platforms: {
      facebook: true,
      instagram: true,
      youtube: true,
      tiktok: true,
      messenger: true,
    },
    notchTipsEnabled: true,
    waterReminderEnabled: true,
  };
}
