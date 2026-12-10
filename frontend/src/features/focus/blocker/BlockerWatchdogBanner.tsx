"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ChevronRight } from "lucide-react";
import { App } from "@capacitor/app";
import type { PluginListenerHandle } from "@capacitor/core";
import { appBlocker, isAppBlockerSupported } from "@/lib/native/appBlocker";
import { useTranslation } from "@/hooks/useTranslation";
import { getBlockerStrings } from "./blockerStrings";
import { SetupSheet } from "./SetupSheet";
import type { PermissionStatus } from "./types";

const INITIAL_PERMS: PermissionStatus = {
  usageAccess: true,
  overlay: true,
  batteryOptimizationIgnored: true,
  notifications: true,
};

/**
 * Watchdog banner (Section 2.4):
 * On app start / resume, if config.enabled is true but Usage Access or Display over other apps
 * is disabled, shows a red banner that opens the Setup sheet directly.
 */
export function BlockerWatchdogBanner() {
  const { lang } = useTranslation();
  const S = getBlockerStrings(lang === "bn" ? "bn" : "en");
  const isAndroid = isAppBlockerSupported();
  const [configEnabled, setConfigEnabled] = useState(false);
  const [permissions, setPermissions] = useState<PermissionStatus>(INITIAL_PERMS);
  const [setupOpen, setSetupOpen] = useState(false);

  const checkWatchdog = useCallback(async () => {
    if (!isAndroid) return;
    const [cfg, perms] = await Promise.all([
      appBlocker.getBlockerConfig(),
      appBlocker.getPermissionStatus(),
    ]);
    setConfigEnabled(cfg.enabled);
    setPermissions(perms);
  }, [isAndroid]);

  useEffect(() => {
    if (!isAndroid) return;
    let disposed = false;
    const handles: PluginListenerHandle[] = [];

    void checkWatchdog();

    const register = async () => {
      const [hPerm, hState, hApp] = await Promise.all([
        appBlocker.addPermissionListener((perms) => {
          if (!disposed) setPermissions(perms);
        }),
        appBlocker.addStateListener((evt) => {
          if (!disposed && evt?.config) {
            setConfigEnabled(Boolean(evt.config.enabled));
          }
        }),
        App.addListener("appStateChange", ({ isActive }) => {
          if (isActive && !disposed) void checkWatchdog();
        }).catch(() => null),
      ]);
      for (const h of [hPerm, hState, hApp]) {
        if (h) {
          if (disposed) void h.remove().catch(() => {});
          else handles.push(h);
        }
      }
    };
    void register();

    return () => {
      disposed = true;
      for (const h of handles) void h.remove().catch(() => {});
    };
  }, [isAndroid, checkWatchdog]);

  if (!isAndroid || !configEnabled || (permissions.usageAccess && permissions.overlay)) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setSetupOpen(true)}
        className="w-full min-h-[48px] px-4 py-2.5 bg-[var(--color-danger)] text-white flex items-center justify-between gap-3 text-left text-xs sm:text-sm font-semibold cursor-pointer shrink-0"
      >
        <span className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="truncate">{S.watchdogBanner}</span>
        </span>
        <ChevronRight className="w-4 h-4 shrink-0" />
      </button>

      <SetupSheet
        isOpen={setupOpen}
        permissions={permissions}
        onRefreshPermissions={appBlocker.getPermissionStatus}
        onClose={() => setSetupOpen(false)}
      />
    </>
  );
}
