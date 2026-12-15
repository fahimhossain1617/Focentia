"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { syncService } from "../../services/syncService";
import { socialTimeBridge } from "./socialTimeBridge";
import { computeSocialSummary } from "./socialTimeAnalytics";
import { socialTimeSyncService } from "./socialTimeSyncService";
import {
  createDefaultSocialTimeSettings,
  type AggregatedSocialSummary,
  type DailyUsageRecord,
  type SocialPlatformKey,
  type SocialTimePermissionStatus,
  type SocialTimeSettings,
} from "./types";

const LIVE_VISIBLE_REFRESH_MS = 15_000;

export interface UseSocialTimeDataResult {
  isAndroid: boolean;
  loading: boolean;
  permissions: SocialTimePermissionStatus;
  settings: SocialTimeSettings;
  dailyRecords: DailyUsageRecord[];
  todaySummary: AggregatedSocialSummary;
  weekSummary: AggregatedSocialSummary;
  isEffectivelyActive: boolean;
  refresh: () => Promise<void>;
  setEnabled: (enabled: boolean) => Promise<void>;
  setPlatformEnabled: (platform: SocialPlatformKey, enabled: boolean) => Promise<void>;
  setNotchTipsEnabled: (enabled: boolean) => Promise<void>;
  setWaterReminderEnabled: (enabled: boolean) => Promise<void>;
  openUsageAccessSettings: () => Promise<boolean>;
  openAppInfo: () => Promise<boolean>;
  deleteAllData: () => Promise<boolean>;
}

/**
 * State & data hook for Settings -> Social Time.
 * Reads live values from the shared Android `SocialUsageEngine` via `SocialTime` bridge
 * so the page and Notch always display identical numbers.
 */
export function useSocialTimeData(): UseSocialTimeDataResult {
  const { user, isGuest } = useAuth();
  const activeUserId = user?.id ?? null;

  const [isAndroid] = useState<boolean>(() => socialTimeBridge.isAvailable());
  const [loading, setLoading] = useState<boolean>(true);
  const [permissions, setPermissions] = useState<SocialTimePermissionStatus>({
    usageAccessGranted: false,
  });
  const [settings, setSettings] = useState<SocialTimeSettings>(() =>
    createDefaultSocialTimeSettings()
  );
  const [dailyRecords, setDailyRecords] = useState<DailyUsageRecord[]>([]);

  const refresh = useCallback(async () => {
    if (!socialTimeBridge.isAvailable()) {
      setLoading(false);
      return;
    }
    try {
      const [sett, usageRes] = await Promise.all([
        socialTimeBridge.getSettings(),
        socialTimeBridge.getDailyUsage(7),
      ]);
      setSettings(sett);
      setPermissions({ usageAccessGranted: usageRes.usageAccessGranted });
      const mergedDays = await socialTimeSyncService.persistAndLoadMerged(
        activeUserId,
        isGuest,
        usageRes.days
      );
      setDailyRecords(mergedDays.length > 0 ? mergedDays : usageRes.days);
    } finally {
      setLoading(false);
    }
  }, [activeUserId, isGuest]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!isAndroid) return;
    let unsub: (() => void) | null = null;
    let cancelled = false;
    void socialTimeBridge.onUsageUpdate(() => {
      if (!cancelled) {
        void refresh();
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unsub = fn;
    });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [isAndroid, refresh]);

  useEffect(() => {
    if (!isAndroid || typeof window === "undefined") return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    }, LIVE_VISIBLE_REFRESH_MS);

    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [isAndroid, refresh]);

  useEffect(() => {
    if (!isAndroid || isGuest || !activeUserId) return;
    return syncService.onPull(() => {
      void refresh();
    });
  }, [isAndroid, isGuest, activeUserId, refresh]);

  const setEnabled = useCallback(
    async (enabled: boolean) => {
      const updated = await socialTimeBridge.setSettings({ enabled });
      setSettings(updated);
      await refresh();
    },
    [refresh]
  );

  const setPlatformEnabled = useCallback(
    async (platform: SocialPlatformKey, enabled: boolean) => {
      const updated = await socialTimeBridge.setSettings({
        platforms: { [platform]: enabled },
      });
      setSettings(updated);
      await refresh();
    },
    [refresh]
  );

  const setNotchTipsEnabled = useCallback(
    async (notchTipsEnabled: boolean) => {
      const updated = await socialTimeBridge.setSettings({ notchTipsEnabled });
      setSettings(updated);
    },
    []
  );

  const setWaterReminderEnabled = useCallback(
    async (waterReminderEnabled: boolean) => {
      const updated = await socialTimeBridge.setSettings({ waterReminderEnabled });
      setSettings(updated);
    },
    []
  );

  const deleteAllData = useCallback(async () => {
    const ok = await socialTimeSyncService.deleteAllData(activeUserId, isGuest);
    if (ok) {
      await refresh();
    }
    return ok;
  }, [activeUserId, isGuest, refresh]);

  const todaySummary = useMemo(
    () => computeSocialSummary(dailyRecords, "today"),
    [dailyRecords]
  );
  const weekSummary = useMemo(
    () => computeSocialSummary(dailyRecords, "7d"),
    [dailyRecords]
  );

  const isEffectivelyActive =
    isAndroid && settings.enabled && permissions.usageAccessGranted;

  return {
    isAndroid,
    loading,
    permissions,
    settings,
    dailyRecords,
    todaySummary,
    weekSummary,
    isEffectivelyActive,
    refresh,
    setEnabled,
    setPlatformEnabled,
    setNotchTipsEnabled,
    setWaterReminderEnabled,
    openUsageAccessSettings: socialTimeBridge.openUsageAccessSettings,
    openAppInfo: socialTimeBridge.openAppInfo,
    deleteAllData,
  };
}
