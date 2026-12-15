"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { syncService } from "../../services/syncService";
import { reelsBridge } from "./reelsBridge";
import { computeUsageSummary } from "./reelsAnalytics";
import { reelsSyncService } from "./reelsSyncService";
import {
  createDefaultCapability,
  createDefaultSettings,
  type AggregatedUsageSummary,
  type DailyUsageRecord,
  type ReelsCapability,
  type ReelsPermissionStatus,
  type ReelsUsageSettings,
  type SocialPlatformKey,
} from "./types";

export interface UseReelsCounterDataResult {
  isAndroid: boolean;
  loading: boolean;
  capability: ReelsCapability;
  permissions: ReelsPermissionStatus;
  settings: ReelsUsageSettings;
  dailyRecords: DailyUsageRecord[];
  todaySummary: AggregatedUsageSummary;
  weekSummary: AggregatedUsageSummary;
  isReelsEffectivelyActive: boolean;
  isUsageEffectivelyActive: boolean;
  refresh: () => Promise<void>;
  setReelsCounterEnabled: (enabled: boolean) => Promise<void>;
  setUsageTrackingEnabled: (enabled: boolean) => Promise<void>;
  setPlatformEnabled: (platform: SocialPlatformKey, enabled: boolean) => Promise<void>;
  openAccessibilitySettings: () => Promise<boolean>;
  openUsageAccessSettings: () => Promise<boolean>;
  deleteAllData: () => Promise<boolean>;
}

/**
 * Separated state & data hook for Reels Counter + App Usage Time.
 * Kept independent from Settings UI so the Dashboard can reuse it in a future update.
 */
export function useReelsCounterData(): UseReelsCounterDataResult {
  const { user, isGuest } = useAuth();
  const activeUserId = user?.id ?? null;

  const [isAndroid] = useState<boolean>(() => reelsBridge.isAvailable());
  const [loading, setLoading] = useState<boolean>(true);
  const [capability, setCapability] = useState<ReelsCapability>(() =>
    createDefaultCapability()
  );
  const [permissions, setPermissions] = useState<ReelsPermissionStatus>({
    usageAccessGranted: false,
    accessibilityGranted: false,
  });
  const [settings, setSettings] = useState<ReelsUsageSettings>(() =>
    createDefaultSettings()
  );
  const [dailyRecords, setDailyRecords] = useState<DailyUsageRecord[]>([]);

  const refresh = useCallback(async () => {
    if (!reelsBridge.isAvailable()) {
      setLoading(false);
      return;
    }
    try {
      const [cap, sett, usageRes] = await Promise.all([
        reelsBridge.getCapability(),
        reelsBridge.getSettings(),
        reelsBridge.getDailyUsage(7),
      ]);
      setCapability(cap);
      setSettings(sett);
      setPermissions({
        usageAccessGranted: usageRes.usageAccessGranted,
        accessibilityGranted: usageRes.accessibilityGranted,
      });
      const mergedDays = await reelsSyncService.persistAndLoadMerged(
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

  // Re-check real OS permissions when returning from Android System Settings
  useEffect(() => {
    if (!isAndroid || typeof window === "undefined") return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [isAndroid, refresh]);

  // Auto-refresh when remote E2EE sync pulls records from another device
  useEffect(() => {
    if (!isAndroid || isGuest || !activeUserId) return;
    return syncService.onPull(() => {
      void refresh();
    });
  }, [isAndroid, isGuest, activeUserId, refresh]);

  const setReelsCounterEnabled = useCallback(
    async (enabled: boolean) => {
      const updated = await reelsBridge.setSettings({ reelsCounterEnabled: enabled });
      setSettings(updated);
      await refresh();
    },
    [refresh]
  );

  const setUsageTrackingEnabled = useCallback(
    async (enabled: boolean) => {
      const updated = await reelsBridge.setSettings({ usageTrackingEnabled: enabled });
      setSettings(updated);
      await refresh();
    },
    [refresh]
  );

  const setPlatformEnabled = useCallback(
    async (platform: SocialPlatformKey, enabled: boolean) => {
      const updated = await reelsBridge.setSettings({
        platforms: { [platform]: enabled },
      });
      setSettings(updated);
      await refresh();
    },
    [refresh]
  );

  const deleteAllData = useCallback(async () => {
    const ok = await reelsSyncService.deleteAllData(activeUserId, isGuest);
    if (ok) {
      await refresh();
    }
    return ok;
  }, [activeUserId, isGuest, refresh]);

  const todaySummary = useMemo(
    () => computeUsageSummary(dailyRecords, "today"),
    [dailyRecords]
  );
  const weekSummary = useMemo(
    () => computeUsageSummary(dailyRecords, "7d"),
    [dailyRecords]
  );

  // Real OS state: if a permission is revoked, never report the feature as active
  const isReelsEffectivelyActive =
    capability.reelsCounterSupported &&
    settings.reelsCounterEnabled &&
    permissions.accessibilityGranted;

  const isUsageEffectivelyActive =
    capability.usageStatsSupported &&
    settings.usageTrackingEnabled &&
    permissions.usageAccessGranted;

  return {
    isAndroid,
    loading,
    capability,
    permissions,
    settings,
    dailyRecords,
    todaySummary,
    weekSummary,
    isReelsEffectivelyActive,
    isUsageEffectivelyActive,
    refresh,
    setReelsCounterEnabled,
    setUsageTrackingEnabled,
    setPlatformEnabled,
    openAccessibilitySettings: reelsBridge.openAccessibilitySettings,
    openUsageAccessSettings: reelsBridge.openUsageAccessSettings,
    deleteAllData,
  };
}
