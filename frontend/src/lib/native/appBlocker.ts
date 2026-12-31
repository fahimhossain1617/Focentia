import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { FocentiaNative } from "@/plugins/focentia-native";
import {
  createDefaultBlockerConfig,
  createDefaultFocusState,
  DEFAULT_DARK_BLOCK_THEME,
  DEFAULT_LIGHT_BLOCK_THEME,
  sanitizeBlockerConfig,
  sanitizeFocusState,
  type BlockerConfig,
  type BlockerStateChangedEvent,
  type BlockTheme,
  type FocusState,
  type InstalledAppInfo,
  type PermissionStatus,
} from "@/features/focus/blocker/types";

const EMPTY_PERMISSIONS: PermissionStatus = {
  usageAccess: false,
  overlay: false,
  batteryOptimizationIgnored: false,
  notifications: false,
};

let cachedApps: InstalledAppInfo[] | null = null;
const cachedIcons = new Map<string, string | null>();
const MAX_ICON_CACHE = 350;

export function isAppBlockerSupported(): boolean {
  if (typeof window === "undefined") return false;
  return (
    Capacitor.getPlatform() === "android" &&
    Capacitor.isPluginAvailable("FocentiaNative")
  );
}

function normalizeCssColorToHex(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  const rgbMatch = trimmed.match(
    /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})/i
  );
  if (rgbMatch) {
    const toHex = (n: string) =>
      Math.min(255, Math.max(0, Number.parseInt(n, 10)))
        .toString(16)
        .padStart(2, "0");
    return `#${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`;
  }
  return fallback;
}

export function resolveIsLightTheme(themeMode?: "dark" | "light" | "system"): boolean {
  if (typeof window === "undefined") return themeMode === "light";
  if (themeMode === "light") return true;
  if (themeMode === "dark") return false;
  if (themeMode === "system") {
    return (
      typeof window.matchMedia === "function" &&
      !window.matchMedia("(prefers-color-scheme: dark)").matches
    );
  }
  const root = document.documentElement;
  return (
    root.getAttribute("data-theme") === "light" ||
    root.classList.contains("light")
  );
}

export function readLiveBlockTheme(themeMode?: "dark" | "light" | "system"): BlockTheme {
  const isLight = resolveIsLightTheme(themeMode);
  const defaults = isLight ? DEFAULT_LIGHT_BLOCK_THEME : DEFAULT_DARK_BLOCK_THEME;
  if (typeof window === "undefined" || typeof getComputedStyle !== "function") {
    return { ...defaults };
  }
  try {
    const styles = getComputedStyle(document.documentElement);
    const background = normalizeCssColorToHex(
      styles.getPropertyValue("--color-background"),
      defaults.background
    );
    const foreground = normalizeCssColorToHex(
      styles.getPropertyValue("--color-foreground"),
      defaults.foreground
    );
    const muted = normalizeCssColorToHex(
      styles.getPropertyValue("--color-muted-foreground"),
      defaults.muted
    );
    const primaryVar = isLight
      ? styles.getPropertyValue("--ff-navy") || styles.getPropertyValue("--color-accent")
      : styles.getPropertyValue("--color-accent");
    const primary = normalizeCssColorToHex(primaryVar, defaults.primary);
    return {
      background,
      foreground,
      muted,
      primary,
      onPrimary: defaults.onPrimary,
    };
  } catch {
    return { ...defaults };
  }
}

export const appBlocker = {
  isSupported: isAppBlockerSupported,

  clearCache(): void {
    cachedApps = null;
    cachedIcons.clear();
  },

  getCachedIcon(packageName: string): string | null | undefined {
    return cachedIcons.get(packageName);
  },

  getCachedApps(): InstalledAppInfo[] | null {
    return cachedApps;
  },

  async getPermissionStatus(): Promise<PermissionStatus> {
    if (!isAppBlockerSupported()) return { ...EMPTY_PERMISSIONS };
    try {
      return (await FocentiaNative.getPermissionStatus()) ?? { ...EMPTY_PERMISSIONS };
    } catch {
      return { ...EMPTY_PERMISSIONS };
    }
  },

  async openUsageAccessSettings(): Promise<boolean> {
    if (!isAppBlockerSupported()) return false;
    try {
      const res = await FocentiaNative.openUsageAccessSettings();
      return Boolean(res?.opened);
    } catch {
      return false;
    }
  },

  async openOverlaySettings(): Promise<boolean> {
    if (!isAppBlockerSupported()) return false;
    try {
      const res = await FocentiaNative.openOverlaySettings();
      return Boolean(res?.opened);
    } catch {
      return false;
    }
  },

  async openAppInfo(): Promise<boolean> {
    if (!isAppBlockerSupported()) return false;
    try {
      const res = await FocentiaNative.openAppInfo();
      return Boolean(res?.opened);
    } catch {
      return false;
    }
  },

  async openInstallUnknownAppsSettings(): Promise<boolean> {
    if (!isAppBlockerSupported()) return false;
    try {
      const res = await FocentiaNative.openInstallUnknownAppsSettings();
      return Boolean(res?.opened);
    } catch {
      return false;
    }
  },

  async requestIgnoreBatteryOptimizations(): Promise<boolean> {
    if (!isAppBlockerSupported()) return false;
    try {
      const res = await FocentiaNative.requestIgnoreBatteryOptimizations();
      return Boolean(res?.opened);
    } catch {
      return false;
    }
  },

  async openOemBatterySettings(): Promise<boolean> {
    if (!isAppBlockerSupported()) return false;
    try {
      const res = await FocentiaNative.openOemBatterySettings();
      return Boolean(res?.opened);
    } catch {
      return false;
    }
  },

  async requestNotificationPermission(): Promise<boolean> {
    if (!isAppBlockerSupported()) return false;
    try {
      const res = await FocentiaNative.requestNotificationPermission();
      return Boolean(res?.granted);
    } catch {
      return false;
    }
  },

  async requestMicrophonePermission(): Promise<{ granted: boolean; permanentlyDenied: boolean }> {
    if (!isAppBlockerSupported()) return { granted: false, permanentlyDenied: false };
    try {
      const res = await FocentiaNative.requestMicrophonePermission();
      return {
        granted: Boolean(res?.granted),
        permanentlyDenied: Boolean(res?.permanentlyDenied),
      };
    } catch {
      return { granted: false, permanentlyDenied: false };
    }
  },

  async getInstalledApps(options?: {
    forceRefresh?: boolean;
    includeIcons?: boolean;
  }): Promise<InstalledAppInfo[]> {
    if (!isAppBlockerSupported()) return [];
    if (cachedApps && !options?.forceRefresh) {
      return cachedApps;
    }
    const res = await FocentiaNative.getInstalledApps({
      includeIcons: options?.includeIcons ?? false,
    });
    const list = Array.isArray(res?.apps) ? res.apps : [];
    for (const app of list) {
      if (app.iconBase64 && cachedIcons.size < MAX_ICON_CACHE) {
        cachedIcons.set(app.packageName, app.iconBase64);
      }
    }
    cachedApps = list;
    return list;
  },

  async getAppIcon(packageName: string): Promise<string | null> {
    if (!isAppBlockerSupported() || !packageName) return null;
    if (cachedIcons.has(packageName)) {
      return cachedIcons.get(packageName) ?? null;
    }
    try {
      const res = await FocentiaNative.getAppIcon({ packageName });
      const icon = res?.iconBase64 ?? null;
      if (cachedIcons.size >= MAX_ICON_CACHE) {
        const first = cachedIcons.keys().next().value;
        if (first !== undefined) cachedIcons.delete(first);
      }
      cachedIcons.set(packageName, icon);
      return icon;
    } catch {
      return null;
    }
  },

  async setBlockerConfig(config: BlockerConfig): Promise<boolean> {
    if (!isAppBlockerSupported()) return false;
    try {
      const res = await FocentiaNative.setBlockerConfig({ config });
      return Boolean(res?.saved);
    } catch (err) {
      console.warn("[appBlocker] setBlockerConfig failed:", err);
      return false;
    }
  },

  async getBlockerConfig(): Promise<BlockerConfig> {
    if (!isAppBlockerSupported()) return createDefaultBlockerConfig();
    try {
      const raw = await FocentiaNative.getBlockerConfig();
      return sanitizeBlockerConfig(raw);
    } catch {
      return createDefaultBlockerConfig();
    }
  },

  async setFocusState(state: FocusState): Promise<boolean> {
    if (!isAppBlockerSupported()) return false;
    try {
      const res = await FocentiaNative.setFocusState({ state });
      return Boolean(res?.saved);
    } catch (err) {
      console.warn("[appBlocker] setFocusState failed:", err);
      return false;
    }
  },

  async getFocusState(): Promise<FocusState> {
    if (!isAppBlockerSupported()) return createDefaultFocusState();
    try {
      const raw = await FocentiaNative.getFocusState();
      return sanitizeFocusState(raw);
    } catch {
      return createDefaultFocusState();
    }
  },

  async setActiveOwner(ownerId: string | null): Promise<void> {
    cachedApps = null;
    cachedIcons.clear();
    if (!isAppBlockerSupported()) return;
    try {
      await (FocentiaNative as any).setActiveOwner?.({ ownerId: ownerId || "" });
    } catch (err) {
      console.warn("[appBlocker] setActiveOwner failed:", err);
    }
  },

  async clearUserData(): Promise<void> {
    cachedApps = null;
    cachedIcons.clear();
    if (!isAppBlockerSupported()) return;
    try {
      await (FocentiaNative as any).clearUserData?.();
    } catch (err) {
      console.warn("[appBlocker] clearUserData failed:", err);
    }
  },

  async addPermissionListener(
    cb: (status: PermissionStatus) => void
  ): Promise<PluginListenerHandle | null> {
    if (!isAppBlockerSupported()) return null;
    try {
      return await FocentiaNative.addListener("permissionChanged", cb);
    } catch {
      return null;
    }
  },

  async addStateListener(
    cb: (event: BlockerStateChangedEvent) => void
  ): Promise<PluginListenerHandle | null> {
    if (!isAppBlockerSupported()) return null;
    try {
      return await FocentiaNative.addListener("blockerStateChanged", cb);
    } catch {
      return null;
    }
  },

  async addFocusEndedListener(cb: () => void): Promise<PluginListenerHandle | null> {
    if (!isAppBlockerSupported()) return null;
    try {
      return await FocentiaNative.addListener("focusEndedFromBlockScreen", cb);
    } catch {
      return null;
    }
  },
};
