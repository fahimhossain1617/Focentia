export type SocialPlatformKey = "facebook" | "instagram" | "youtube" | "tiktok";

export type PlatformSupportStatus = "verified" | "not_supported" | "unverified";

export const SOCIAL_PLATFORM_KEYS: SocialPlatformKey[] = [
  "facebook",
  "instagram",
  "youtube",
  "tiktok",
];

export interface PlatformDailyStats {
  totalAppTimeMs: number;
  reelsTimeMs: number;
  reelsCount: number;
}

export interface DailyUsageRecord {
  date: string; // YYYY-MM-DD (local date)
  platforms: Record<SocialPlatformKey, PlatformDailyStats>;
  otherSocialMediaTimeMs: number;
}

export interface ReelsUsageSettings {
  usageTrackingEnabled: boolean;
  reelsCounterEnabled: boolean;
  platforms: Record<SocialPlatformKey, boolean>;
}

export interface ReelsPermissionStatus {
  usageAccessGranted: boolean;
  accessibilityGranted: boolean;
  accessibilityDisabledBySystem?: boolean;
}

export interface ReelsCapability {
  reelsCounterSupported: boolean;
  usageStatsSupported: boolean;
  applicationId: string;
  platformSupport: Record<SocialPlatformKey, PlatformSupportStatus>;
}

export interface AggregatedUsageSummary {
  range: "today" | "7d";
  platforms: Record<SocialPlatformKey, PlatformDailyStats>;
  otherSocialMediaTimeMs: number;
  totalReelsCount: number;
  totalReelsTimeMs: number;
  totalSocialMediaTimeMs: number;
  hasAnyData: boolean;
}

export function createEmptyPlatformStats(): PlatformDailyStats {
  return { totalAppTimeMs: 0, reelsTimeMs: 0, reelsCount: 0 };
}

export function createDefaultSettings(): ReelsUsageSettings {
  return {
    usageTrackingEnabled: false,
    reelsCounterEnabled: false,
    platforms: {
      facebook: true,
      instagram: true,
      youtube: true,
      tiktok: true,
    },
  };
}

export function createDefaultCapability(isNativeAndroid = false): ReelsCapability {
  return {
    reelsCounterSupported: isNativeAndroid,
    usageStatsSupported: isNativeAndroid,
    applicationId: isNativeAndroid ? "com.focentia.app" : "",
    platformSupport: {
      facebook: "verified",
      instagram: "verified",
      youtube: "unverified",
      tiktok: "unverified",
    },
  };
}
