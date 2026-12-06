import { Capacitor } from "@capacitor/core";
import { FocentiaNative } from "@/plugins/focentia-native";
import {
  DEFAULT_DARK_THEME_TOKENS,
  DEFAULT_LIGHT_THEME_TOKENS,
  type BlockConfig,
  type BlockPermissionStatus,
  type BlockSessionMode,
  type BlockState,
  type BlockThemeTokens,
  type InstalledAppInfo,
} from "@/features/focus/blocker/types";

const EMPTY_BLOCK_STATE: BlockState = {
  armed: false,
  sessionActive: false,
  sessionEndsAtEpochMs: null,
  sessionMode: null,
  sessionStartedAtEpochMs: null,
  schedulesActiveNow: false,
  passes: {},
  serviceConnected: false,
};

const EMPTY_PERMISSION_STATUS: BlockPermissionStatus = {
  accessibility: false,
  overlay: false,
  notifications: false,
  batteryOptimizationIgnored: false,
  restrictedSettingsLikelyNeeded: false,
};

let cachedApps: InstalledAppInfo[] | null = null;
const cachedIcons = new Map<string, string | null>();
const MAX_ICON_CACHE_ENTRIES = 250;

/**
 * True only when running inside the Android Capacitor shell with FocentiaNative registered.
 */
export function isAppBlockerSupported(): boolean {
  if (typeof window === "undefined") return false;
  return (
    Capacitor.getPlatform() === "android" &&
    Capacitor.isPluginAvailable("FocentiaNative")
  );
}

/**
 * Converts CSS color formats (#RGB, #RRGGBB, rgb(...), rgba(...)) into #RRGGBB
 * so Android Color.parseColor always succeeds.
 */
function normalizeCssColorToHex(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed;
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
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
  if (typeof window === "undefined") {
    return themeMode === "light";
  }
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

/**
 * Reads live theme tokens from CSS variables so native BlockActivity matches
 * the active light/dark theme without inventing colors.
 */
export function readLiveBlockTheme(
  themeMode?: "dark" | "light" | "system"
): BlockThemeTokens {
  const isLight = resolveIsLightTheme(themeMode);
  const defaults = isLight
    ? DEFAULT_LIGHT_THEME_TOKENS
    : DEFAULT_DARK_THEME_TOKENS;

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
    // Light mode primary buttons use --ff-navy (#223A5E) per globals.css; dark uses --color-accent (#3B82F6).
    const primaryVar = isLight
      ? styles.getPropertyValue("--ff-navy") || styles.getPropertyValue("--color-accent")
      : styles.getPropertyValue("--color-accent");
    const primary = normalizeCssColorToHex(primaryVar, defaults.primary);

    return {
      isDark: !isLight,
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

  clearAppCache(): void {
    cachedApps = null;
    cachedIcons.clear();
  },

  async getInstalledApps(options?: {
    forceRefresh?: boolean;
    includeIcons?: boolean;
  }): Promise<InstalledAppInfo[]> {
    if (!isAppBlockerSupported()) return [];
    if (cachedApps && !options?.forceRefresh) {
      return cachedApps;
    }
    try {
      const res = await FocentiaNative.getInstalledApps({
        includeIcons: options?.includeIcons ?? false,
      });
      const list = Array.isArray(res?.apps) ? res.apps : [];
      for (const app of list) {
        if (app.iconBase64 && cachedIcons.size < MAX_ICON_CACHE_ENTRIES) {
          cachedIcons.set(app.packageName, app.iconBase64);
        }
      }
      cachedApps = list;
      return list;
    } catch (err) {
      console.warn("[appBlocker] getInstalledApps failed:", err);
      throw err;
    }
  },

  async getAppIcon(packageName: string): Promise<string | null> {
    if (!isAppBlockerSupported() || !packageName) return null;
    if (cachedIcons.has(packageName)) {
      return cachedIcons.get(packageName) ?? null;
    }
    try {
      const res = await FocentiaNative.getAppIcon({ packageName });
      const icon = res?.iconBase64 ?? null;
      if (cachedIcons.size >= MAX_ICON_CACHE_ENTRIES) {
        const firstKey = cachedIcons.keys().next().value;
        if (firstKey !== undefined) cachedIcons.delete(firstKey);
      }
      cachedIcons.set(packageName, icon);
      return icon;
    } catch {
      return null;
    }
  },

  async saveBlockConfig(config: BlockConfig): Promise<boolean> {
    if (!isAppBlockerSupported()) return false;
    try {
      const res = await FocentiaNative.saveBlockConfig({ config });
      return Boolean(res?.saved);
    } catch (err) {
      console.warn("[appBlocker] saveBlockConfig failed:", err);
      return false;
    }
  },

  async getBlockState(): Promise<BlockState> {
    if (!isAppBlockerSupported()) return { ...EMPTY_BLOCK_STATE };
    try {
      const state = await FocentiaNative.getBlockState();
      return state ?? { ...EMPTY_BLOCK_STATE };
    } catch (err) {
      console.warn("[appBlocker] getBlockState failed:", err);
      return { ...EMPTY_BLOCK_STATE };
    }
  },

  async startSession(options: {
    endsAtEpochMs?: number | null;
    mode: BlockSessionMode;
  }): Promise<boolean> {
    if (!isAppBlockerSupported()) return false;
    try {
      const res = await FocentiaNative.startSession({
        endsAtEpochMs: options.endsAtEpochMs ?? null,
        mode: options.mode,
      });
      return Boolean(res?.started);
    } catch (err) {
      console.warn("[appBlocker] startSession failed:", err);
      return false;
    }
  },

  async endSession(): Promise<boolean> {
    if (!isAppBlockerSupported()) return false;
    try {
      const res = await FocentiaNative.endSession();
      return Boolean(res?.ended);
    } catch (err) {
      console.warn("[appBlocker] endSession failed:", err);
      return false;
    }
  },

  async getBlockPermissionStatus(): Promise<BlockPermissionStatus> {
    if (!isAppBlockerSupported()) return { ...EMPTY_PERMISSION_STATUS };
    try {
      const status = await FocentiaNative.getBlockPermissionStatus();
      return status ?? { ...EMPTY_PERMISSION_STATUS };
    } catch (err) {
      console.warn("[appBlocker] getBlockPermissionStatus failed:", err);
      return { ...EMPTY_PERMISSION_STATUS };
    }
  },

  async openAccessibilitySettings(): Promise<boolean> {
    if (!isAppBlockerSupported()) return false;
    try {
      const res = await FocentiaNative.openAccessibilitySettings();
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

  async openAppDetailsSettings(): Promise<boolean> {
    if (!isAppBlockerSupported()) return false;
    try {
      const res = await FocentiaNative.openAppDetailsSettings();
      return Boolean(res?.opened);
    } catch {
      return false;
    }
  },

  async openBatterySettings(options?: { oemAutostart?: boolean }): Promise<boolean> {
    if (!isAppBlockerSupported()) return false;
    try {
      const res = await FocentiaNative.openBatterySettings(options);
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
};
