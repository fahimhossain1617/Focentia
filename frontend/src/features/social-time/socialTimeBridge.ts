import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import {
  createDefaultSocialTimeSettings,
  type DailyUsageRecord,
  type SocialPlatformKey,
  type SocialTimePermissionStatus,
  type SocialTimeSettings,
} from "./types";

export interface SocialUsageUpdateEvent {
  date?: string;
  activePlatform?: SocialPlatformKey;
  totalSocialTimeTodayMs?: number;
  totalOpensToday?: number;
  reason?: string;
}

interface SocialTimeNativePlugin {
  getPermissionStatus(): Promise<SocialTimePermissionStatus>;
  getSettings(): Promise<SocialTimeSettings>;
  setSettings(options: {
    enabled?: boolean;
    notchTipsEnabled?: boolean;
    waterReminderEnabled?: boolean;
    platforms?: Partial<Record<SocialPlatformKey, boolean>>;
  }): Promise<SocialTimeSettings>;
  openUsageAccessSettings(): Promise<{ opened: boolean }>;
  openAppInfo(): Promise<{ opened: boolean }>;
  getTodayStats(): Promise<{
    day: DailyUsageRecord;
    usageAccessGranted: boolean;
    activePlatform?: SocialPlatformKey;
    activeSessionElapsedMs?: number;
  }>;
  getDailyUsage(options?: { days?: number }): Promise<{
    days: DailyUsageRecord[];
    usageAccessGranted: boolean;
  }>;
  deleteAllData(): Promise<{ deleted: boolean }>;
  addListener(
    eventName: "onUsageUpdate",
    listenerFunc: (event: SocialUsageUpdateEvent) => void
  ): Promise<PluginListenerHandle>;
}

const SocialTime = registerPlugin<SocialTimeNativePlugin>("SocialTime");

export function isAndroidSocialTimeAvailable(): boolean {
  if (typeof window === "undefined") return false;
  return (
    Capacitor.getPlatform() === "android" &&
    Capacitor.isPluginAvailable("SocialTime")
  );
}

export const socialTimeBridge = {
  isAvailable: isAndroidSocialTimeAvailable,

  async getPermissionStatus(): Promise<SocialTimePermissionStatus> {
    if (!isAndroidSocialTimeAvailable()) {
      return { usageAccessGranted: false };
    }
    try {
      const res = await SocialTime.getPermissionStatus();
      return { usageAccessGranted: Boolean(res?.usageAccessGranted) };
    } catch {
      return { usageAccessGranted: false };
    }
  },

  async getSettings(): Promise<SocialTimeSettings> {
    if (!isAndroidSocialTimeAvailable()) return createDefaultSocialTimeSettings();
    try {
      const res = await SocialTime.getSettings();
      return {
        enabled: Boolean(res?.enabled),
        notchTipsEnabled: res?.notchTipsEnabled ?? true,
        waterReminderEnabled: res?.waterReminderEnabled ?? true,
        platforms: {
          ...createDefaultSocialTimeSettings().platforms,
          ...(res?.platforms ?? {}),
        },
      };
    } catch {
      return createDefaultSocialTimeSettings();
    }
  },

  async setSettings(patch: {
    enabled?: boolean;
    notchTipsEnabled?: boolean;
    waterReminderEnabled?: boolean;
    platforms?: Partial<Record<SocialPlatformKey, boolean>>;
  }): Promise<SocialTimeSettings> {
    if (!isAndroidSocialTimeAvailable()) return createDefaultSocialTimeSettings();
    const res = await SocialTime.setSettings(patch);
    return {
      enabled: Boolean(res?.enabled),
      notchTipsEnabled: res?.notchTipsEnabled ?? true,
      waterReminderEnabled: res?.waterReminderEnabled ?? true,
      platforms: {
        ...createDefaultSocialTimeSettings().platforms,
        ...(res?.platforms ?? {}),
      },
    };
  },

  async openUsageAccessSettings(): Promise<boolean> {
    if (!isAndroidSocialTimeAvailable()) return false;
    try {
      const res = await SocialTime.openUsageAccessSettings();
      return Boolean(res?.opened);
    } catch {
      return false;
    }
  },

  async openAppInfo(): Promise<boolean> {
    if (!isAndroidSocialTimeAvailable()) return false;
    try {
      const res = await SocialTime.openAppInfo();
      return Boolean(res?.opened);
    } catch {
      return false;
    }
  },

  async getDailyUsage(days = 7): Promise<{
    days: DailyUsageRecord[];
    usageAccessGranted: boolean;
  }> {
    if (!isAndroidSocialTimeAvailable()) {
      return { days: [], usageAccessGranted: false };
    }
    try {
      const res = await SocialTime.getDailyUsage({ days });
      return {
        days: Array.isArray(res?.days) ? res.days : [],
        usageAccessGranted: Boolean(res?.usageAccessGranted),
      };
    } catch {
      return { days: [], usageAccessGranted: false };
    }
  },

  async deleteAllData(): Promise<boolean> {
    if (!isAndroidSocialTimeAvailable()) return false;
    try {
      const res = await SocialTime.deleteAllData();
      return Boolean(res?.deleted);
    } catch {
      return false;
    }
  },

  async onUsageUpdate(
    listener: (event: SocialUsageUpdateEvent) => void
  ): Promise<() => void> {
    if (!isAndroidSocialTimeAvailable()) return () => {};
    try {
      const handle = await SocialTime.addListener("onUsageUpdate", listener);
      return () => {
        void handle.remove();
      };
    } catch {
      return () => {};
    }
  },
};
