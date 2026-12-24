"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PluginListenerHandle } from "@capacitor/core";
import { App } from "@capacitor/app";
import { db } from "@/lib/db";
import { resolveOwnerId } from "@/lib/guestId";
import { useAppContext } from "@/context/AppContext";
import { useAuth } from "@/context/AuthContext";
import {
  appBlocker,
  isAppBlockerSupported,
  readLiveBlockTheme,
} from "@/lib/native/appBlocker";
import {
  createDefaultBlockerConfig,
  createDefaultFocusState,
  isFocusLiveNow,
  sanitizeBlockerConfig,
  sanitizeFocusState,
  type BlockerConfig,
  type BlockSchedule,
  type FocusState,
  type PermissionStatus,
} from "./types";

const BLOCKER_PREF_ID = "distraction_blocker";

const INITIAL_PERMS: PermissionStatus = {
  usageAccess: false,
  overlay: false,
  batteryOptimizationIgnored: false,
  notifications: false,
};

export interface UseBlockerOptions {
  onSaved?: () => void;
  onFocusEndedFromBlockScreen?: () => void;
}

export function useBlocker(options?: UseBlockerOptions) {
  const { state } = useAppContext();
  const { user } = useAuth();

  const cleanUserId = resolveOwnerId(user?.id);
  const themeMode = state?.theme?.mode || "light";
  const appLang: "en" | "bn" = state?.lang === "bn" ? "bn" : "en";
  const isAndroidSupported = isAppBlockerSupported();

  const [config, setConfig] = useState<BlockerConfig>(() => createDefaultBlockerConfig());
  const [focusState, setFocusState] = useState<FocusState>(() => createDefaultFocusState());
  const [permissions, setPermissions] = useState<PermissionStatus>(INITIAL_PERMS);
  const [isLoading, setIsLoading] = useState(true);
  const [serviceConnected, setServiceConnected] = useState(false);

  const configRef = useRef(config);
  configRef.current = config;
  const hasLoadedRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSavedRef = useRef(options?.onSaved);
  onSavedRef.current = options?.onSaved;
  const onFocusEndedRef = useRef(options?.onFocusEndedFromBlockScreen);
  onFocusEndedRef.current = options?.onFocusEndedFromBlockScreen;

  const persistDexie = useCallback(
    async (userId: string, nextConfig: BlockerConfig) => {
      try {
        const localKey = db.makeLocalKey(userId, BLOCKER_PREF_ID);
        await db.app_preferences.put({
          localKey,
          userId,
          blockerConfig: nextConfig,
          updatedAt: new Date().toISOString(),
        });
      } catch (err) {
        console.warn("[useBlocker] Failed to save Dexie backup:", err);
      }
    },
    []
  );

  const pushConfigToNative = useCallback(
    async (nextConfig: BlockerConfig, showSavedFeedback: boolean) => {
      await persistDexie(cleanUserId, nextConfig);
      if (isAndroidSupported) {
        const saved = await appBlocker.setBlockerConfig(nextConfig);
        if (saved && showSavedFeedback) {
          onSavedRef.current?.();
        }
      } else if (showSavedFeedback) {
        onSavedRef.current?.();
      }
    },
    [cleanUserId, isAndroidSupported, persistDexie]
  );

  const commitConfig = useCallback(
    (
      updater: (prev: BlockerConfig) => BlockerConfig,
      opts?: { immediate?: boolean; silent?: boolean }
    ): BlockerConfig => {
      const next: BlockerConfig = {
        ...updater(configRef.current),
        language: appLang,
        theme: readLiveBlockTheme(themeMode),
      };
      configRef.current = next;
      setConfig(next);

      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      if (opts?.immediate) {
        void pushConfigToNative(next, !opts?.silent);
      } else {
        saveTimerRef.current = setTimeout(() => {
          saveTimerRef.current = null;
          void pushConfigToNative(configRef.current, !opts?.silent);
        }, 220);
      }
      return next;
    },
    [pushConfigToNative, themeMode, appLang]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const refreshPermissions = useCallback(async (): Promise<PermissionStatus> => {
    if (!isAndroidSupported) return INITIAL_PERMS;
    const status = await appBlocker.getPermissionStatus();
    setPermissions(status);
    return status;
  }, [isAndroidSupported]);

  const refreshFocusState = useCallback(async (): Promise<FocusState> => {
    if (!isAndroidSupported) return createDefaultFocusState();
    const fs = await appBlocker.getFocusState();
    setFocusState(fs);
    return fs;
  }, [isAndroidSupported]);

  // Initial load: prefer native SharedPreferences as source of truth on Android, migrating Dexie if needed
  useEffect(() => {
    let cancelled = false;
    hasLoadedRef.current = false;
    setIsLoading(true);

    const loadAll = async () => {
      let dexieConfig: BlockerConfig | null = null;
      try {
        const localKey = db.makeLocalKey(cleanUserId, BLOCKER_PREF_ID);
        const rec = await db.app_preferences.get(localKey);
        if (rec?.blockerConfig) {
          dexieConfig = sanitizeBlockerConfig(rec.blockerConfig);
        }
      } catch {
        // ignore Dexie read warning
      }

      let resolvedConfig = dexieConfig ?? createDefaultBlockerConfig();

      if (isAndroidSupported) {
        const [nativeCfg, nativeFocus, perms] = await Promise.all([
          appBlocker.getBlockerConfig(),
          appBlocker.getFocusState(),
          appBlocker.getPermissionStatus(),
        ]);
        if (cancelled) return;

        const nativeHasData =
          nativeCfg.enabled ||
          nativeCfg.focusApps.length > 0 ||
          nativeCfg.alwaysApps.length > 0 ||
          nativeCfg.schedules.length > 0;

        const dexieHasData =
          Boolean(dexieConfig) &&
          (dexieConfig!.enabled ||
            dexieConfig!.focusApps.length > 0 ||
            dexieConfig!.alwaysApps.length > 0 ||
            dexieConfig!.schedules.length > 0);

        if (nativeHasData) {
          resolvedConfig = nativeCfg;
        } else if (dexieHasData) {
          resolvedConfig = dexieConfig!;
        }

        const withTheme: BlockerConfig = {
          ...resolvedConfig,
          language: appLang,
          theme: readLiveBlockTheme(themeMode),
        };
        setConfig(withTheme);
        setFocusState(nativeFocus);
        setPermissions(perms);
        hasLoadedRef.current = true;
        setIsLoading(false);

        await appBlocker.setBlockerConfig(withTheme);
        await persistDexie(cleanUserId, withTheme);
      } else {
        if (cancelled) return;
        const withTheme: BlockerConfig = {
          ...resolvedConfig,
          language: appLang,
          theme: readLiveBlockTheme(themeMode),
        };
        setConfig(withTheme);
        hasLoadedRef.current = true;
        setIsLoading(false);
      }
    };

    void loadAll();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanUserId, isAndroidSupported]);

  // Keep native theme tokens and language synced silently when theme or language changes
  useEffect(() => {
    if (!hasLoadedRef.current) return;
    const nextTheme = readLiveBlockTheme(themeMode);
    const cur = configRef.current.theme;
    const sameTheme =
      cur &&
      cur.background === nextTheme.background &&
      cur.foreground === nextTheme.foreground &&
      cur.muted === nextTheme.muted &&
      cur.primary === nextTheme.primary &&
      cur.onPrimary === nextTheme.onPrimary;
    const sameLang = configRef.current.language === appLang;
    if (!sameTheme || !sameLang) {
      commitConfig((prev) => ({ ...prev, language: appLang, theme: nextTheme }), {
        immediate: true,
        silent: true,
      });
    }
  }, [themeMode, appLang, commitConfig]);

  // Listen to native events + app resume
  useEffect(() => {
    if (!isAndroidSupported) return;
    let disposed = false;
    const handles: PluginListenerHandle[] = [];

    const registerListeners = async () => {
      const [hPerm, hState, hFocusEnded, hApp] = await Promise.all([
        appBlocker.addPermissionListener((status) => {
          if (!disposed) setPermissions(status);
        }),
        appBlocker.addStateListener((evt) => {
          if (disposed) return;
          if (evt?.focus) setFocusState(sanitizeFocusState(evt.focus));
          if (typeof evt?.serviceConnected === "boolean") {
            setServiceConnected(evt.serviceConnected);
          }
        }),
        appBlocker.addFocusEndedListener(() => {
          if (disposed) return;
          setFocusState(createDefaultFocusState());
          onFocusEndedRef.current?.();
        }),
        App.addListener("appStateChange", ({ isActive }) => {
          if (isActive && !disposed) {
            void refreshPermissions();
            void refreshFocusState();
          }
        }).catch(() => null),
      ]);

      for (const h of [hPerm, hState, hFocusEnded, hApp]) {
        if (h) {
          if (disposed) {
            void h.remove().catch(() => {});
          } else {
            handles.push(h);
          }
        }
      }
    };

    void registerListeners();

    const onVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void refreshPermissions();
        void refreshFocusState();
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility);
    }

    return () => {
      disposed = true;
      for (const h of handles) {
        void h.remove().catch(() => {});
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
    };
  }, [isAndroidSupported, refreshPermissions, refreshFocusState]);

  // Config mutations
  const setEnabled = useCallback(
    async (enabled: boolean): Promise<{ ok: boolean; needsPermissions?: boolean }> => {
      if (enabled && isAndroidSupported) {
        const perms = await refreshPermissions();
        if (!perms.usageAccess || !perms.overlay) {
          return { ok: false, needsPermissions: true };
        }
      }
      commitConfig((prev) => ({ ...prev, enabled }), { immediate: true });
      return { ok: true };
    },
    [commitConfig, isAndroidSupported, refreshPermissions]
  );

  const setFocusModeEnabled = useCallback(
    (focusModeEnabled: boolean) => {
      commitConfig((prev) => ({ ...prev, focusModeEnabled }), { immediate: true });
    },
    [commitConfig]
  );

  const setFocusApps = useCallback(
    (packages: string[]) => {
      const unique = Array.from(new Set(packages.map((p) => p.trim()).filter(Boolean)));
      commitConfig((prev) => ({ ...prev, focusApps: unique }), { immediate: true });
    },
    [commitConfig]
  );

  const setAlwaysApps = useCallback(
    (packages: string[]) => {
      const unique = Array.from(new Set(packages.map((p) => p.trim()).filter(Boolean)));
      commitConfig((prev) => ({ ...prev, alwaysApps: unique }), { immediate: true });
    },
    [commitConfig]
  );

  const removeAlwaysApp = useCallback(
    (pkg: string) => {
      commitConfig(
        (prev) => ({
          ...prev,
          alwaysApps: prev.alwaysApps.filter((p) => p !== pkg),
        }),
        { immediate: true }
      );
    },
    [commitConfig]
  );

  const upsertSchedule = useCallback(
    (schedule: BlockSchedule) => {
      commitConfig(
        (prev) => {
          const exists = prev.schedules.some((s) => s.id === schedule.id);
          const schedules = exists
            ? prev.schedules.map((s) => (s.id === schedule.id ? schedule : s))
            : [...prev.schedules, schedule];
          return { ...prev, schedules };
        },
        { immediate: true }
      );
    },
    [commitConfig]
  );

  const deleteSchedule = useCallback(
    (id: string) => {
      commitConfig(
        (prev) => ({
          ...prev,
          schedules: prev.schedules.filter((s) => s.id !== id),
        }),
        { immediate: true }
      );
    },
    [commitConfig]
  );

  const toggleSchedule = useCallback(
    (id: string, enabled: boolean) => {
      commitConfig(
        (prev) => ({
          ...prev,
          schedules: prev.schedules.map((s) => (s.id === id ? { ...s, enabled } : s)),
        }),
        { immediate: true }
      );
    },
    [commitConfig]
  );

  // Forced permanently on (More Options UI removed per owner decision; keys retained silently).
  const setUnblockDuringBreaks = useCallback(
    (_unblockDuringBreaks: boolean) => {
      commitConfig((prev) => ({ ...prev, unblockDuringBreaks: true }), { immediate: true });
    },
    [commitConfig]
  );

  const setStrictMode = useCallback(
    (_strictMode: boolean) => {
      commitConfig((prev) => ({ ...prev, strictMode: true }), { immediate: true });
    },
    [commitConfig]
  );

  // Mode A Focus Session Sync (Section 2.5)
  const syncFocusStart = useCallback(
    async (opts: { endsAtMillis: number; startedAtMillis?: number }) => {
      const next: FocusState = {
        active: true,
        phase: "focus",
        endsAtMillis: opts.endsAtMillis > 0 ? Math.floor(opts.endsAtMillis) : 0,
        startedAtMillis: Math.floor(opts.startedAtMillis ?? Date.now()),
      };
      setFocusState(next);
      if (isAndroidSupported) {
        await appBlocker.setFocusState(next);
      }
    },
    [isAndroidSupported]
  );

  const syncFocusPhase = useCallback(
    async (phase: "focus" | "break", endsAtMillis = 0) => {
      const next: FocusState = {
        active: true,
        phase,
        endsAtMillis: endsAtMillis > 0 ? Math.floor(endsAtMillis) : 0,
        startedAtMillis: focusState.startedAtMillis || Date.now(),
      };
      setFocusState(next);
      if (isAndroidSupported) {
        await appBlocker.setFocusState(next);
      }
    },
    [focusState.startedAtMillis, isAndroidSupported]
  );

  const syncFocusStop = useCallback(async () => {
    const next = createDefaultFocusState();
    setFocusState(next);
    if (isAndroidSupported) {
      await appBlocker.setFocusState(next);
    }
  }, [isAndroidSupported]);

  const totalSelectedApps = useMemo(() => {
    const set = new Set<string>([...config.focusApps, ...config.alwaysApps]);
    for (const s of config.schedules) {
      if (!s.useFocusApps) {
        for (const p of s.apps) set.add(p);
      }
    }
    return set.size;
  }, [config.focusApps, config.alwaysApps, config.schedules]);

  const isFocusBlockingReady = useMemo(() => {
    return (
      isAndroidSupported &&
      permissions.usageAccess &&
      permissions.overlay &&
      config.enabled &&
      config.focusModeEnabled &&
      config.focusApps.length > 0
    );
  }, [
    isAndroidSupported,
    permissions.usageAccess,
    permissions.overlay,
    config.enabled,
    config.focusModeEnabled,
    config.focusApps.length,
  ]);

  const isBlockerHealthy = useMemo(() => {
    return (
      isAndroidSupported &&
      permissions.usageAccess &&
      permissions.overlay &&
      config.enabled &&
      totalSelectedApps > 0
    );
  }, [
    isAndroidSupported,
    permissions.usageAccess,
    permissions.overlay,
    config.enabled,
    totalSelectedApps,
  ]);

  const isFocusSessionLive = useMemo(() => isFocusLiveNow(focusState), [focusState]);

  return {
    isAndroidSupported,
    isLoading,
    config,
    focusState,
    permissions,
    serviceConnected,
    totalSelectedApps,
    isFocusBlockingReady,
    isBlockerHealthy,
    isFocusSessionLive,
    refreshPermissions,
    refreshFocusState,
    setEnabled,
    setFocusModeEnabled,
    setFocusApps,
    setAlwaysApps,
    removeAlwaysApp,
    upsertSchedule,
    deleteSchedule,
    toggleSchedule,
    setUnblockDuringBreaks,
    setStrictMode,
    syncFocusStart,
    syncFocusPhase,
    syncFocusStop,
  };
}
