export type SocialPlatformKey = "facebook" | "instagram" | "youtube" | "tiktok";

export const SOCIAL_PLATFORM_KEYS: SocialPlatformKey[] = [
  "facebook",
  "instagram",
  "youtube",
  "tiktok",
];

export interface PlatformDailyStats {
  totalTimeMs: number;
  openCount: number;
  longestSessionMs?: number;
}

export interface DailyUsageRecord {
  date: string; // YYYY-MM-DD (local date)
  platforms: Record<SocialPlatformKey, PlatformDailyStats>;
  otherSocialMediaTimeMs: number;
  otherSocialMediaOpenCount?: number;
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
    },
    notchTipsEnabled: true,
    waterReminderEnabled: true,
  };
}
