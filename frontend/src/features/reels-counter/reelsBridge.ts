import { Capacitor, registerPlugin } from "@capacitor/core";
import {
  createDefaultCapability,
  createDefaultSettings,
  type DailyUsageRecord,
  type ReelsCapability,
  type ReelsPermissionStatus,
  type ReelsUsageSettings,
  type SocialPlatformKey,
} from "./types";

interface ReelsUsageNativePlugin {
  getCapability(): Promise<ReelsCapability>;
  getPermissionStatus(): Promise<ReelsPermissionStatus>;
  getSettings(): Promise<ReelsUsageSettings>;
  setSettings(options: {
    usageTrackingEnabled?: boolean;
    reelsCounterEnabled?: boolean;
    platforms?: Partial<Record<SocialPlatformKey, boolean>>;
  }): Promise<ReelsUsageSettings>;
  openUsageAccessSettings(): Promise<{ opened: boolean }>;
  openAccessibilitySettings(): Promise<{ opened: boolean; reason?: string }>;
  getDailyUsage(options?: { days?: number }): Promise<{
    days: DailyUsageRecord[];
    usageAccessGranted: boolean;
    accessibilityGranted: boolean;
  }>;
  deleteAllData(): Promise<{ deleted: boolean }>;
}

const ReelsUsage = registerPlugin<ReelsUsageNativePlugin>("ReelsUsage");

export function isAndroidReelsBridgeAvailable(): boolean {
  if (typeof window === "undefined") return false;
  return (
    Capacitor.getPlatform() === "android" &&
    Capacitor.isPluginAvailable("ReelsUsage")
  );
}

export const reelsBridge = {
  isAvailable: isAndroidReelsBridgeAvailable,

  async getCapability(): Promise<ReelsCapability> {
    if (!isAndroidReelsBridgeAvailable()) return createDefaultCapability();
    try {
      const res = await ReelsUsage.getCapability();
      return {
        ...createDefaultCapability(),
        ...res,
        platformSupport: {
          ...createDefaultCapability().platformSupport,
          ...(res?.platformSupport ?? {}),
        },
      };
    } catch {
      return createDefaultCapability();
    }
  },

  async getPermissionStatus(): Promise<ReelsPermissionStatus> {
    if (!isAndroidReelsBridgeAvailable()) {
      return { usageAccessGranted: false, accessibilityGranted: false };
    }
    try {
      const res = await ReelsUsage.getPermissionStatus();
      return {
        usageAccessGranted: Boolean(res?.usageAccessGranted),
        accessibilityGranted: Boolean(res?.accessibilityGranted),
      };
    } catch {
      return { usageAccessGranted: false, accessibilityGranted: false };
    }
  },

  async getSettings(): Promise<ReelsUsageSettings> {
    if (!isAndroidReelsBridgeAvailable()) return createDefaultSettings();
    try {
      const res = await ReelsUsage.getSettings();
      return {
        usageTrackingEnabled: Boolean(res?.usageTrackingEnabled),
        reelsCounterEnabled: Boolean(res?.reelsCounterEnabled),
        platforms: {
          ...createDefaultSettings().platforms,
          ...(res?.platforms ?? {}),
        },
      };
    } catch {
      return createDefaultSettings();
    }
  },

  async setSettings(patch: {
    usageTrackingEnabled?: boolean;
    reelsCounterEnabled?: boolean;
    platforms?: Partial<Record<SocialPlatformKey, boolean>>;
  }): Promise<ReelsUsageSettings> {
    if (!isAndroidReelsBridgeAvailable()) return createDefaultSettings();
    const res = await ReelsUsage.setSettings(patch);
    return {
      usageTrackingEnabled: Boolean(res?.usageTrackingEnabled),
      reelsCounterEnabled: Boolean(res?.reelsCounterEnabled),
      platforms: {
        ...createDefaultSettings().platforms,
        ...(res?.platforms ?? {}),
      },
    };
  },

  async openUsageAccessSettings(): Promise<boolean> {
    if (!isAndroidReelsBridgeAvailable()) return false;
    try {
      const res = await ReelsUsage.openUsageAccessSettings();
      return Boolean(res?.opened);
    } catch {
      return false;
    }
  },

  async openAccessibilitySettings(): Promise<boolean> {
    if (!isAndroidReelsBridgeAvailable()) return false;
    try {
      const res = await ReelsUsage.openAccessibilitySettings();
      return Boolean(res?.opened);
    } catch {
      return false;
    }
  },

  async getDailyUsage(days = 7): Promise<{
    days: DailyUsageRecord[];
    usageAccessGranted: boolean;
    accessibilityGranted: boolean;
  }> {
    if (!isAndroidReelsBridgeAvailable()) {
      return { days: [], usageAccessGranted: false, accessibilityGranted: false };
    }
    try {
      const res = await ReelsUsage.getDailyUsage({ days });
      return {
        days: Array.isArray(res?.days) ? res.days : [],
        usageAccessGranted: Boolean(res?.usageAccessGranted),
        accessibilityGranted: Boolean(res?.accessibilityGranted),
      };
    } catch {
      return { days: [], usageAccessGranted: false, accessibilityGranted: false };
    }
  },

  async deleteAllData(): Promise<boolean> {
    if (!isAndroidReelsBridgeAvailable()) return false;
    try {
      const res = await ReelsUsage.deleteAllData();
      return Boolean(res?.deleted);
    } catch {
      return false;
    }
  },
};
