import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { MediaNotch } from "@/plugins/media-notch";
import {
  createDefaultNotchConfig,
  createDefaultNotchFocusState,
  type NotchActionItem,
  type NotchAppearanceMode,
  type NotchConfig,
  type NotchDisplayMetrics,
  type NotchFocusState,
  type NotchHistoryItem,
  type NotchPermissionStatus,
  type NotchTaskItem,
} from "./types";

const EMPTY_PERMS: NotchPermissionStatus = {
  overlay: false,
  notifications: false,
};

export function isAndroidNotchSupported(): boolean {
  if (typeof window === "undefined") return false;
  return (
    Capacitor.getPlatform() === "android" &&
    Capacitor.isPluginAvailable("MediaNotch")
  );
}

export function resolveEffectiveThemeMode(
  themeMode?: "dark" | "light" | "system"
): "light" | "dark" {
  if (themeMode === "dark") return "dark";
  if (themeMode === "light") return "light";
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light";
}

export function resolveNotchAppearanceTheme(
  appearanceMode: NotchAppearanceMode | undefined,
  appThemeMode?: "dark" | "light" | "system"
): "light" | "dark" {
  if (appearanceMode === "light") return "light";
  if (appearanceMode === "dark") return "dark";
  return resolveEffectiveThemeMode(appThemeMode);
}

export function readLiveAccentHex(themeMode?: "dark" | "light" | "system"): string {
  const effective = resolveEffectiveThemeMode(themeMode);
  const fallback = effective === "dark" ? "#3B82F6" : "#5B8DEF";
  if (typeof window === "undefined" || typeof getComputedStyle !== "function") {
    return fallback;
  }
  try {
    const styles = getComputedStyle(document.documentElement);
    const raw = styles.getPropertyValue("--color-accent").trim();
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
    if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
      const [, r, g, b] = raw;
      return `#${r}${r}${g}${g}${b}${b}`;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export const notchBridge = {
  isSupported: isAndroidNotchSupported,

  async getPermissions(): Promise<NotchPermissionStatus> {
    if (!isAndroidNotchSupported()) return { ...EMPTY_PERMS };
    try {
      return (await MediaNotch.getPermissions()) ?? { ...EMPTY_PERMS };
    } catch {
      return { ...EMPTY_PERMS };
    }
  },

  async openOverlaySettings(): Promise<boolean> {
    if (!isAndroidNotchSupported()) return false;
    try {
      const res = await MediaNotch.openOverlaySettings();
      return Boolean(res?.opened);
    } catch {
      return false;
    }
  },

  async requestNotificationPermission(): Promise<boolean> {
    if (!isAndroidNotchSupported()) return false;
    try {
      const res = await MediaNotch.requestNotificationPermission();
      return Boolean(res?.granted);
    } catch {
      return false;
    }
  },

  async openAppInfo(): Promise<boolean> {
    if (!isAndroidNotchSupported()) return false;
    try {
      const res = await MediaNotch.openAppInfo();
      return Boolean(res?.opened);
    } catch {
      return false;
    }
  },

  async getConfig(): Promise<NotchConfig> {
    if (!isAndroidNotchSupported()) return createDefaultNotchConfig();
    try {
      return (await MediaNotch.getConfig()) ?? createDefaultNotchConfig();
    } catch {
      return createDefaultNotchConfig();
    }
  },

  async setConfig(config: NotchConfig): Promise<boolean> {
    if (!isAndroidNotchSupported()) return false;
    try {
      const res = await MediaNotch.setConfig({ config });
      return Boolean(res?.saved);
    } catch {
      return false;
    }
  },

  async setThemeAndLang(
    accentHex: string,
    language: "en" | "bn",
    themeMode: "light" | "dark" = "light"
  ): Promise<void> {
    if (!isAndroidNotchSupported()) return;
    try {
      await MediaNotch.setThemeAndLang({ accentHex, language, themeMode });
    } catch {
      // Ignore bridge error
    }
  },

  async setCustomFocusMinutes(minutes: number): Promise<void> {
    if (!isAndroidNotchSupported()) return;
    try {
      await MediaNotch.setCustomFocusMinutes({ minutes: Math.max(0, Math.min(720, Math.round(minutes))) });
    } catch {
      // Ignore bridge error
    }
  },

  async setTasksSnapshot(tasks: NotchTaskItem[], date: string): Promise<void> {
    if (!isAndroidNotchSupported()) return;
    try {
      await MediaNotch.setTasksSnapshot({ tasks, date });
    } catch {
      // Ignore bridge error
    }
  },

  async setHistorySnapshot(items: NotchHistoryItem[], date: string): Promise<void> {
    if (!isAndroidNotchSupported()) return;
    try {
      await MediaNotch.setHistorySnapshot({ items, date });
    } catch {
      // Ignore bridge error
    }
  },

  async setFocusState(state: NotchFocusState): Promise<void> {
    if (!isAndroidNotchSupported()) return;
    try {
      await MediaNotch.setFocusState({ state });
    } catch {
      // Ignore bridge error
    }
  },

  async getFocusState(): Promise<NotchFocusState> {
    if (!isAndroidNotchSupported()) return createDefaultNotchFocusState();
    try {
      return (await MediaNotch.getFocusState()) ?? createDefaultNotchFocusState();
    } catch {
      return createDefaultNotchFocusState();
    }
  },

  async drainPendingActions(): Promise<NotchActionItem[]> {
    if (!isAndroidNotchSupported()) return [];
    try {
      const res = await MediaNotch.drainPendingActions();
      return Array.isArray(res?.actions) ? res.actions : [];
    } catch {
      return [];
    }
  },

  async clearUserData(): Promise<void> {
    if (!isAndroidNotchSupported()) return;
    try {
      await MediaNotch.clearUserData();
    } catch {
      // Ignore
    }
  },

  async previewNotch(durationMs = 3500): Promise<{ shown: boolean; needsOverlay?: boolean }> {
    if (!isAndroidNotchSupported()) return { shown: false };
    try {
      return await MediaNotch.previewNotch({ durationMs });
    } catch {
      return { shown: false };
    }
  },

  async stopPreview(): Promise<void> {
    if (!isAndroidNotchSupported()) return;
    try {
      await MediaNotch.stopPreview();
    } catch {
      // Ignore
    }
  },

  async consumePendingRoute(): Promise<string | null> {
    if (!isAndroidNotchSupported()) return null;
    try {
      const res = await MediaNotch.consumePendingRoute();
      return res?.route ?? null;
    } catch {
      return null;
    }
  },

  async setGazeHint(gaze: "down" | "neutral"): Promise<void> {
    if (!isAndroidNotchSupported()) return;
    try {
      await MediaNotch.setGazeHint({ gaze });
    } catch {
      // Ignore bridge error
    }
  },

  async getDisplayMetrics(): Promise<NotchDisplayMetrics | null> {
    if (!isAndroidNotchSupported()) return null;
    try {
      return await MediaNotch.getDisplayMetrics();
    } catch {
      return null;
    }
  },

  async debugPreview(action?: string, fakeUsageMinutes?: number): Promise<boolean> {
    if (!isAndroidNotchSupported()) return false;
    try {
      const res = await MediaNotch.debugPreview({ action, fakeUsageMinutes });
      return Boolean(res?.ok);
    } catch {
      return false;
    }
  },

  async addActionListener(
    cb: (action: NotchActionItem) => void
  ): Promise<PluginListenerHandle | null> {
    if (!isAndroidNotchSupported()) return null;
    try {
      return await MediaNotch.addListener("notchActionQueued", cb);
    } catch {
      return null;
    }
  },

  async addFocusStateListener(
    cb: (state: NotchFocusState) => void
  ): Promise<PluginListenerHandle | null> {
    if (!isAndroidNotchSupported()) return null;
    try {
      return await MediaNotch.addListener("notchFocusStateChanged", cb);
    } catch {
      return null;
    }
  },

  async addPermissionListener(
    cb: (status: NotchPermissionStatus) => void
  ): Promise<PluginListenerHandle | null> {
    if (!isAndroidNotchSupported()) return null;
    try {
      return await MediaNotch.addListener("notchPermissionChanged", cb);
    } catch {
      return null;
    }
  },

  async addRouteListener(
    cb: (payload: { route: string }) => void
  ): Promise<PluginListenerHandle | null> {
    if (!isAndroidNotchSupported()) return null;
    try {
      return await MediaNotch.addListener("openRouteFromNotch", cb);
    } catch {
      return null;
    }
  },
};
