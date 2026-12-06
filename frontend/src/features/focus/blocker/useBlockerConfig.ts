"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PluginListenerHandle } from "@capacitor/core";
import { App } from "@capacitor/app";
import { db } from "@/lib/db";
import { useAppContext } from "@/context/AppContext";
import { useAuth } from "@/context/AuthContext";
import {
  appBlocker,
  isAppBlockerSupported,
  readLiveBlockTheme,
  resolveIsLightTheme,
} from "@/lib/native/appBlocker";
import {
  createDefaultBlockConfig,
  sanitizeBlockConfig,
  type BlockConfig,
  type BlockPermissionStatus,
  type BlockSchedule,
  type BlockSessionMode,
  type BlockState,
  type BlockerLang,
} from "./types";

const BLOCKER_PREF_RECORD_ID = "distraction_blocker";

const INITIAL_PERMISSIONS: BlockPermissionStatus = {
  accessibility: false,
  overlay: false,
  notifications: false,
  batteryOptimizationIgnored: false,
  restrictedSettingsLikelyNeeded: false,
};

const INITIAL_BLOCK_STATE: BlockState = {
  armed: false,
  sessionActive: false,
  sessionEndsAtEpochMs: null,
  sessionMode: null,
  sessionStartedAtEpochMs: null,
  schedulesActiveNow: false,
  passes: {},
  serviceConnected: false,
};

export interface SetEnabledResult {
  ok: boolean;
  reason?: "accessibility_missing";
}

export function useBlockerConfig() {
  const { state } = useAppContext();
  const { user } = useAuth();

  const cleanUserId = user?.id?.trim() || "guest";
  const activeLang: BlockerLang = state?.lang === "en" ? "en" : "bn";
  const themeMode = state?.theme?.mode || "dark";
  const isAndroidSupported = isAppBlockerSupported();

  const [config, setConfig] = useState<BlockConfig>(() =>
    createDefaultBlockConfig(activeLang, !resolveIsLightTheme(themeMode))
  );
  const [isLoading, setIsLoading] = useState(true);
  const [permissions, setPermissions] = useState<BlockPermissionStatus>(INITIAL_PERMISSIONS);
  const [blockState, setBlockState] = useState<BlockState>(INITIAL_BLOCK_STATE);

  const hasLoadedRef = useRef(false);
  const configRef = useRef(config);
  configRef.current = config;

  const persistLocalConfig = useCallback(
    async (userId: string, nextConfig: BlockConfig) => {
      try {
        const localKey = db.makeLocalKey(userId, BLOCKER_PREF_RECORD_ID);
        await db.app_preferences.put({
          localKey,
          userId,
          blockerConfig: nextConfig,
          updatedAt: new Date().toISOString(),
        });
      } catch (err) {
        console.warn("[useBlockerConfig] Failed to save blockerConfig locally:", err);
      }
    },
    []
  );

  const syncToNative = useCallback(
    async (nextConfig: BlockConfig) => {
      if (!isAndroidSupported) return;
      await appBlocker.saveBlockConfig(nextConfig);
      const nextState = await appBlocker.getBlockState();
      setBlockState(nextState);
    },
    [isAndroidSupported]
  );

  const refreshPermissions = useCallback(async (): Promise<BlockPermissionStatus> => {
    if (!isAndroidSupported) return INITIAL_PERMISSIONS;
    const status = await appBlocker.getBlockPermissionStatus();
    setPermissions(status);
    return status;
  }, [isAndroidSupported]);

  const refreshBlockState = useCallback(async (): Promise<BlockState> => {
    if (!isAndroidSupported) return INITIAL_BLOCK_STATE;
    const next = await appBlocker.getBlockState();
    setBlockState(next);
    return next;
  }, [isAndroidSupported]);

  // Initial load from local Dexie store (privacy-first: never queued to sync_queue)
  useEffect(() => {
    let cancelled = false;
    hasLoadedRef.current = false;
    setIsLoading(true);

    const load = async () => {
      let loaded: BlockConfig;
      try {
        const localKey = db.makeLocalKey(cleanUserId, BLOCKER_PREF_RECORD_ID);
        const record = await db.app_preferences.get(localKey);
        loaded = record?.blockerConfig
          ? sanitizeBlockConfig(record.blockerConfig, activeLang)
          : createDefaultBlockConfig(activeLang, !resolveIsLightTheme(themeMode));
      } catch (err) {
        console.warn("[useBlockerConfig] Failed to read blockerConfig:", err);
        loaded = createDefaultBlockConfig(activeLang, !resolveIsLightTheme(themeMode));
      }

      const withLiveMeta: BlockConfig = {
        ...loaded,
        lang: activeLang,
        theme: readLiveBlockTheme(themeMode),
      };

      if (cancelled) return;
      setConfig(withLiveMeta);
      hasLoadedRef.current = true;
      setIsLoading(false);

      if (isAndroidSupported) {
        const [permStatus] = await Promise.all([
          appBlocker.getBlockPermissionStatus(),
          appBlocker.saveBlockConfig(withLiveMeta),
        ]);
        if (cancelled) return;
        setPermissions(permStatus);
        const nativeState = await appBlocker.getBlockState();
        if (!cancelled) {
          setBlockState(nativeState);
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
    // Re-load only when user changes; live theme/lang updates are handled in the sync effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanUserId, isAndroidSupported]);

  // Keep live theme tokens and language synced to native whenever app theme/lang or OS color-scheme changes
  useEffect(() => {
    if (!hasLoadedRef.current) return;

    const applyLiveThemeAndLang = () => {
      const nextTheme = readLiveBlockTheme(themeMode);
      setConfig((prev) => {
        const sameLang = prev.lang === activeLang;
        const sameTheme =
          prev.theme.isDark === nextTheme.isDark &&
          prev.theme.background === nextTheme.background &&
          prev.theme.foreground === nextTheme.foreground &&
          prev.theme.muted === nextTheme.muted &&
          prev.theme.primary === nextTheme.primary &&
          prev.theme.onPrimary === nextTheme.onPrimary;

        if (sameLang && sameTheme) return prev;
        const updated: BlockConfig = {
          ...prev,
          lang: activeLang,
          theme: nextTheme,
        };
        void persistLocalConfig(cleanUserId, updated);
        void syncToNative(updated);
        return updated;
      });
    };

    applyLiveThemeAndLang();

    if (themeMode === "system" && typeof window !== "undefined" && typeof window.matchMedia === "function") {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const handleChange = () => applyLiveThemeAndLang();
      mq.addEventListener?.("change", handleChange);
      return () => mq.removeEventListener?.("change", handleChange);
    }
  }, [activeLang, themeMode, cleanUserId, persistLocalConfig, syncToNative]);

  // Refresh permissions & native block state when returning from Android Settings
  useEffect(() => {
    if (!isAndroidSupported) return;

    let disposed = false;
    let resumeHandle: PluginListenerHandle | null = null;

    const handleResume = () => {
      void refreshPermissions();
      void refreshBlockState();
    };

    const register = async () => {
      try {
        const handle = await App.addListener("appStateChange", ({ isActive }) => {
          if (isActive && !disposed) {
            handleResume();
          }
        });
        if (disposed) {
          void handle.remove();
        } else {
          resumeHandle = handle;
        }
      } catch {
        // Fallback to visibilitychange only
      }
    };

    void register();

    const onVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        handleResume();
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility);
    }

    return () => {
      disposed = true;
      void resumeHandle?.remove().catch(() => {});
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
    };
  }, [isAndroidSupported, refreshPermissions, refreshBlockState]);

  const updateAndSyncConfig = useCallback(
    async (updater: (prev: BlockConfig) => BlockConfig): Promise<BlockConfig> => {
      const nextTheme = readLiveBlockTheme(themeMode);
      const nextConfig: BlockConfig = {
        ...updater(configRef.current),
        lang: activeLang,
        theme: nextTheme,
      };
      setConfig(nextConfig);
      await persistLocalConfig(cleanUserId, nextConfig);
      await syncToNative(nextConfig);
      return nextConfig;
    },
    [activeLang, themeMode, cleanUserId, persistLocalConfig, syncToNative]
  );

  const setEnabled = useCallback(
    async (enabled: boolean): Promise<SetEnabledResult> => {
      if (enabled && isAndroidSupported) {
        const latestPerms = await refreshPermissions();
        if (!latestPerms.accessibility) {
          return { ok: false, reason: "accessibility_missing" };
        }
      }
      await updateAndSyncConfig((prev) => ({ ...prev, enabled }));
      return { ok: true };
    },
    [isAndroidSupported, refreshPermissions, updateAndSyncConfig]
  );

  const setBlockedPackages = useCallback(
    async (packages: string[]) => {
      const unique = Array.from(
        new Set(packages.map((p) => p.trim()).filter(Boolean))
      );
      await updateAndSyncConfig((prev) => ({
        ...prev,
        blockedPackages: unique,
      }));
    },
    [updateAndSyncConfig]
  );

  const setBlockDuringFocusSession = useCallback(
    async (blockDuringFocusSession: boolean) => {
      await updateAndSyncConfig((prev) => ({
        ...prev,
        blockDuringFocusSession,
      }));
    },
    [updateAndSyncConfig]
  );

  const setAlwaysOn = useCallback(
    async (alwaysOn: boolean) => {
      await updateAndSyncConfig((prev) => ({ ...prev, alwaysOn }));
    },
    [updateAndSyncConfig]
  );

  const upsertSchedule = useCallback(
    async (schedule: BlockSchedule) => {
      await updateAndSyncConfig((prev) => {
        const exists = prev.schedules.some((s) => s.id === schedule.id);
        const nextSchedules = exists
          ? prev.schedules.map((s) => (s.id === schedule.id ? schedule : s))
          : [...prev.schedules, schedule];
        return { ...prev, schedules: nextSchedules };
      });
    },
    [updateAndSyncConfig]
  );

  const deleteSchedule = useCallback(
    async (id: string) => {
      await updateAndSyncConfig((prev) => ({
        ...prev,
        schedules: prev.schedules.filter((s) => s.id !== id),
      }));
    },
    [updateAndSyncConfig]
  );

  const toggleSchedule = useCallback(
    async (id: string, enabled: boolean) => {
      await updateAndSyncConfig((prev) => ({
        ...prev,
        schedules: prev.schedules.map((s) =>
          s.id === id ? { ...s, enabled } : s
        ),
      }));
    },
    [updateAndSyncConfig]
  );

  const setUnlockDelay = useCallback(
    async (delaySeconds: 30 | 60) => {
      await updateAndSyncConfig((prev) => ({
        ...prev,
        unlock: { ...prev.unlock, delaySeconds },
      }));
    },
    [updateAndSyncConfig]
  );

  const setPassMinutes = useCallback(
    async (passMinutes: 1 | 5 | 10 | 15) => {
      await updateAndSyncConfig((prev) => ({
        ...prev,
        unlock: { ...prev.unlock, passMinutes },
      }));
    },
    [updateAndSyncConfig]
  );

  const setStrictMode = useCallback(
    async (strict: boolean) => {
      await updateAndSyncConfig((prev) => ({
        ...prev,
        unlock: { ...prev.unlock, strict },
      }));
    },
    [updateAndSyncConfig]
  );

  const startFocusBlockSession = useCallback(
    async (options: { endsAtEpochMs?: number | null; mode: BlockSessionMode }) => {
      const current = configRef.current;
      if (!current.enabled || !current.blockDuringFocusSession || current.blockedPackages.length === 0) {
        return false;
      }
      const startedAt = Date.now();
      await updateAndSyncConfig((prev) => ({
        ...prev,
        session: {
          active: true,
          endsAtEpochMs: options.endsAtEpochMs ?? null,
          mode: options.mode,
          startedAtEpochMs: startedAt,
        },
      }));
      if (isAndroidSupported) {
        const started = await appBlocker.startSession(options);
        await refreshBlockState();
        return started;
      }
      return true;
    },
    [isAndroidSupported, refreshBlockState, updateAndSyncConfig]
  );

  const endFocusBlockSession = useCallback(async () => {
    await updateAndSyncConfig((prev) => ({
      ...prev,
      session: {
        ...prev.session,
        active: false,
        endsAtEpochMs: null,
        startedAtEpochMs: null,
      },
    }));
    if (isAndroidSupported) {
      const ended = await appBlocker.endSession();
      await refreshBlockState();
      return ended;
    }
    return true;
  }, [isAndroidSupported, refreshBlockState, updateAndSyncConfig]);

  const selectedAppCount = config.blockedPackages.length;
  const isBlockingArmed = useMemo(() => {
    if (!config.enabled || selectedAppCount === 0) return false;
    if (isAndroidSupported && !permissions.accessibility) return false;
    return (
      blockState.armed ||
      config.alwaysOn ||
      config.session.active ||
      config.schedules.some((s) => s.enabled)
    );
  }, [
    config.enabled,
    config.alwaysOn,
    config.session.active,
    config.schedules,
    selectedAppCount,
    isAndroidSupported,
    permissions.accessibility,
    blockState.armed,
  ]);

  return {
    isAndroidSupported,
    isLoading,
    config,
    permissions,
    blockState,
    selectedAppCount,
    armedAppCount: isBlockingArmed ? selectedAppCount : 0,
    isBlockingArmed,
    refreshPermissions,
    refreshBlockState,
    setEnabled,
    setBlockedPackages,
    setBlockDuringFocusSession,
    setAlwaysOn,
    upsertSchedule,
    deleteSchedule,
    toggleSchedule,
    setUnlockDelay,
    setPassMinutes,
    setStrictMode,
    startFocusBlockSession,
    endFocusBlockSession,
  };
}
