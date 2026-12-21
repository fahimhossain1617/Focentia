"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { useAppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { socialTimeBridge } from "../../features/social-time/socialTimeBridge";
import { socialTimeSyncService } from "../../features/social-time/socialTimeSyncService";
import type { DailyUsageRecord } from "../../features/social-time/types";
import { FocentiaNative } from "../../plugins/focentia-native";
import { syncService } from "../../services/syncService";
import { PERFORMANCE_REFRESH, PERFORMANCE_RETENTION } from "./constants";
import { computePerformanceStats } from "./calculations";
import { blockedTimeStore } from "./blockedTimeStore";
import { getLocalMidnightBoundsMs, toLocalDateKey } from "./dateRanges";
import type {
  DailyBlockedAppRecord,
  LiveFocusSnapshot,
  PerformanceMode,
  PerformanceStatsResult,
} from "./types";

interface NativeUsageCache {
  fetchedAt: number;
  todayDate: string;
  socialRecords: DailyUsageRecord[];
  usageAccessGranted: boolean;
  socialTimeEnabled: boolean;
  blockedRecords: DailyBlockedAppRecord[];
  liveBlockedTodayByPkg: Record<string, { label: string; minutes: number; isLive: boolean }>;
  appIconsByPkg: Record<string, string | null>;
}

let sharedNativeCache: NativeUsageCache | null = null;
let sharedIconMap: Record<string, string | null> | null = null;

/**
 * Single central reactive stats hook for the redesigned Home Dashboard.
 * Reads live Dexie/AppContext tasks & focus sessions and on-demand Android native
 * usage/blocker aggregates, refreshing at local midnight and on foreground return.
 */
export function usePerformanceStats(
  mode: PerformanceMode,
  anchorDateOverride?: string
): PerformanceStatsResult & {
  refreshNative: () => Promise<void>;
  openUsageAccessSettings: () => Promise<boolean>;
} {
  const { state, isLoaded } = useAppContext();
  const { user, isGuest } = useAuth();
  const activeUserId = user?.id ?? null;
  const lang: "en" | "bn" = state.lang === "bn" ? "bn" : "en";

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const todayDate = toLocalDateKey(new Date(nowMs));
  const anchorDate = anchorDateOverride || todayDate;

  const isNativeAndroid = useMemo(() => {
    if (typeof window === "undefined") return false;
    return Capacitor.getPlatform() === "android" && socialTimeBridge.isAvailable();
  }, []);

  const [socialRecords, setSocialRecords] = useState<DailyUsageRecord[]>(
    () => sharedNativeCache?.socialRecords ?? []
  );
  const [blockedRecords, setBlockedRecords] = useState<DailyBlockedAppRecord[]>(
    () => sharedNativeCache?.blockedRecords ?? []
  );
  const [liveBlockedTodayByPkg, setLiveBlockedTodayByPkg] = useState<
    Record<string, { label: string; minutes: number; isLive: boolean }> | undefined
  >(() => sharedNativeCache?.liveBlockedTodayByPkg);
  const [appIconsByPkg, setAppIconsByPkg] = useState<Record<string, string | null>>(
    () => sharedIconMap ?? {}
  );
  const [liveFocus, setLiveFocus] = useState<LiveFocusSnapshot | null>(null);
  const [usageAccessGranted, setUsageAccessGranted] = useState<boolean>(
    () => sharedNativeCache?.usageAccessGranted ?? false
  );
  const [socialTimeEnabled, setSocialTimeEnabled] = useState<boolean>(
    () => sharedNativeCache?.socialTimeEnabled ?? false
  );
  const [isNativeLoading, setIsNativeLoading] = useState<boolean>(
    () => isNativeAndroid && !sharedNativeCache
  );
  const [usageError, setUsageError] = useState<boolean>(false);
  const [blockerError, setBlockerError] = useState<boolean>(false);

  const inFlightRef = useRef<boolean>(false);

  const fetchNativeData = useCallback(
    async (force = false) => {
      if (!isNativeAndroid) {
        setIsNativeLoading(false);
        return;
      }
      if (inFlightRef.current) return;

      const now = Date.now();
      const currentDayKey = toLocalDateKey(new Date(now));
      if (
        !force &&
        sharedNativeCache &&
        sharedNativeCache.todayDate === currentDayKey &&
        now - sharedNativeCache.fetchedAt < PERFORMANCE_REFRESH.NATIVE_USAGE_CACHE_MS
      ) {
        setSocialRecords(sharedNativeCache.socialRecords);
        setBlockedRecords(sharedNativeCache.blockedRecords);
        setLiveBlockedTodayByPkg(sharedNativeCache.liveBlockedTodayByPkg);
        setUsageAccessGranted(sharedNativeCache.usageAccessGranted);
        setSocialTimeEnabled(sharedNativeCache.socialTimeEnabled);
        setIsNativeLoading(false);
        return;
      }

      inFlightRef.current = true;
      try {
        // 1. Social Time + Phone Time + Other Apps (62+ days history)
        let nextSocialRecords = socialRecords;
        let nextUsageGranted = usageAccessGranted;
        let nextSocialEnabled = socialTimeEnabled;
        try {
          const [sett, usageRes] = await Promise.all([
            socialTimeBridge.getSettings(),
            socialTimeBridge.getDailyUsage(PERFORMANCE_RETENTION.MIN_HISTORY_DAYS),
          ]);
          nextSocialEnabled = sett.enabled;
          nextUsageGranted = usageRes.usageAccessGranted;
          const merged = await socialTimeSyncService.persistAndLoadMerged(
            activeUserId,
            isGuest,
            usageRes.days
          );
          nextSocialRecords = merged.length > 0 ? merged : usageRes.days;
          setSocialRecords(nextSocialRecords);
          setUsageAccessGranted(nextUsageGranted);
          setSocialTimeEnabled(nextSocialEnabled);
          setUsageError(false);
        } catch {
          setUsageError(true);
        }

        // 2. Blocked Time + Live Focus State
        let nextBlockedRecords = blockedRecords;
        let nextLiveBlocked: Record<string, { label: string; minutes: number; isLive: boolean }> =
          {};
        try {
          const [blockedRes, focusRes] = await Promise.all([
            FocentiaNative.getBlockedTimeUsage({ days: PERFORMANCE_RETENTION.MIN_HISTORY_DAYS }),
            FocentiaNative.getFocusState(),
          ]);

          if (focusRes && focusRes.active) {
            setLiveFocus({
              active: true,
              phase: focusRes.phase === "break" ? "break" : "focus",
              startedAtMillis: Number(focusRes.startedAtMillis) || 0,
              endsAtMillis: Number(focusRes.endsAtMillis) || 0,
            });
          } else {
            setLiveFocus(null);
          }

          const nativeBlockedDays = Array.isArray(blockedRes?.days) ? blockedRes.days : [];
          if (blockedRes?.todayLive && typeof blockedRes.todayLive === "object") {
            nextLiveBlocked = blockedRes.todayLive;
          }
          nextBlockedRecords = await blockedTimeStore.persistAndLoadMerged(
            activeUserId,
            isGuest,
            nativeBlockedDays
          );
          setBlockedRecords(nextBlockedRecords);
          setLiveBlockedTodayByPkg(nextLiveBlocked);
          setBlockerError(false);
        } catch {
          try {
            const fallbackBlocked = await blockedTimeStore.loadMerged(activeUserId, isGuest);
            setBlockedRecords(fallbackBlocked);
          } catch {
            // quiet fallback
          }
          setBlockerError(true);
        }

        // 3. Installed app icons (fetched once per session, cached)
        let icons = sharedIconMap;
        if (!icons) {
          try {
            const appsRes = await FocentiaNative.getInstalledApps({ includeIcons: true });
            const map: Record<string, string | null> = {};
            for (const app of appsRes?.apps || []) {
              if (app?.packageName) {
                map[app.packageName] = app.iconBase64 || null;
              }
            }
            sharedIconMap = map;
            icons = map;
            setAppIconsByPkg(map);
          } catch {
            icons = {};
          }
        }

        sharedNativeCache = {
          fetchedAt: Date.now(),
          todayDate: currentDayKey,
          socialRecords: nextSocialRecords,
          usageAccessGranted: nextUsageGranted,
          socialTimeEnabled: nextSocialEnabled,
          blockedRecords: nextBlockedRecords,
          liveBlockedTodayByPkg: nextLiveBlocked,
          appIconsByPkg: icons || {},
        };
      } finally {
        inFlightRef.current = false;
        setIsNativeLoading(false);
      }
    },
    [
      isNativeAndroid,
      activeUserId,
      isGuest,
      socialRecords,
      usageAccessGranted,
      socialTimeEnabled,
      blockedRecords,
    ]
  );

  // Initial load on mount / user change
  useEffect(() => {
    void fetchNativeData(false);
  }, [fetchNativeData]);

  // Refresh when app returns to foreground or after E2EE sync pull
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onForeground = () => {
      if (document.visibilityState === "visible") {
        setNowMs(Date.now());
        void fetchNativeData(true);
      }
    };
    window.addEventListener("focus", onForeground);
    document.addEventListener("visibilitychange", onForeground);
    return () => {
      window.removeEventListener("focus", onForeground);
      document.removeEventListener("visibilitychange", onForeground);
    };
  }, [fetchNativeData]);

  useEffect(() => {
    if (!isNativeAndroid || isGuest || !activeUserId) return;
    return syncService.onPull(() => {
      void fetchNativeData(true);
    });
  }, [isNativeAndroid, isGuest, activeUserId, fetchNativeData]);

  // Schedule exact local-midnight refresh (no polling loop)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const { endMs } = getLocalMidnightBoundsMs(todayDate);
    const delayMs = Math.max(1_000, endMs - Date.now() + 500);
    const timer = window.setTimeout(() => {
      setNowMs(Date.now());
      void fetchNativeData(true);
    }, Math.min(delayMs, 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [todayDate, fetchNativeData]);

  // Lightweight 30s live tick ONLY when page is visible and a live focus or live block rule is active
  const hasAnyLiveRule = useMemo(() => {
    if (liveFocus?.active) return true;
    if (!liveBlockedTodayByPkg) return false;
    return Object.values(liveBlockedTodayByPkg).some((v) => v.isLive);
  }, [liveFocus, liveBlockedTodayByPkg]);

  useEffect(() => {
    if (typeof window === "undefined" || !hasAnyLiveRule) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setNowMs(Date.now());
        if (isNativeAndroid) {
          void fetchNativeData(true);
        }
      }
    }, PERFORMANCE_REFRESH.LIVE_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [hasAnyLiveRule, isNativeAndroid, fetchNativeData]);

  const stats = useMemo<PerformanceStatsResult>(() => {
    return computePerformanceStats({
      mode,
      anchorDate,
      todayDate,
      nowMs,
      lang,
      tasks: state.tasks || [],
      timeBlocks: state.timeBlocks || [],
      focusSessions: state.focusSessions || [],
      liveFocus,
      socialDailyRecords: socialRecords,
      blockedDailyRecords: blockedRecords,
      liveBlockedTodayByPkg,
      appIconsByPkg,
      flags: {
        nativeAvailable: isNativeAndroid,
        usageAccessGranted,
        socialTimeEnabled,
        isLoading: !isLoaded || isNativeLoading,
        usageError,
        blockerError,
      },
    });
  }, [
    mode,
    anchorDate,
    todayDate,
    nowMs,
    lang,
    state.tasks,
    state.timeBlocks,
    state.focusSessions,
    liveFocus,
    socialRecords,
    blockedRecords,
    liveBlockedTodayByPkg,
    appIconsByPkg,
    isNativeAndroid,
    usageAccessGranted,
    socialTimeEnabled,
    isLoaded,
    isNativeLoading,
    usageError,
    blockerError,
  ]);

  const refreshNative = useCallback(async () => {
    setNowMs(Date.now());
    await fetchNativeData(true);
  }, [fetchNativeData]);

  return {
    ...stats,
    refreshNative,
    openUsageAccessSettings: socialTimeBridge.openUsageAccessSettings,
  };
}
