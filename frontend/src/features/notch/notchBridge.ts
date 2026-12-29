import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { MediaNotch } from "@/plugins/media-notch";
import {
  createDefaultNotchConfig,
  createDefaultNotchFocusState,
  NOTCH_DEFAULT_SIZE_DP,
  NOTCH_MAX_SIZE_DP,
  NOTCH_MIN_SIZE_DP,
  type NotchActionItem,
  type NotchAiAuthContext,
  type NotchAiSnapshot,
  type NotchAppearanceMode,
  type NotchBallEdge,
  type NotchConfig,
  type NotchDisplayMetrics,
  type NotchFocusState,
  type NotchHistoryItem,
  type NotchInboxItem,
  type NotchJobSnapshot,
  type NotchPermissionStatus,
  type NotchTaskItem,
} from "./types";

const EMPTY_PERMS: NotchPermissionStatus = {
  overlay: false,
  notifications: false,
};

const WEB_NOTCH_CONFIG_STORAGE_KEY = "focentia_web_notch_config_v1";
export const WEB_NOTCH_CONFIG_EVENT = "focentia:web_notch_config_changed";
export const WEB_NOTCH_PREVIEW_EVENT = "focentia:web_notch_preview";
export const WEB_NOTCH_FOCUS_STATE_EVENT = "focentia:web_notch_focus_state";

let lastWebFocusState: NotchFocusState | null = null;
export function getLastWebFocusState(): NotchFocusState | null {
  return lastWebFocusState;
}

function migrateLegacySizeScale(raw: Record<string, unknown>): number {
  const explicit = Number(raw.sizeScale);
  if (Number.isFinite(explicit) && explicit >= NOTCH_MIN_SIZE_DP && explicit <= NOTCH_MAX_SIZE_DP) {
    return Math.round(explicit);
  }
  const legacyPill = typeof raw.pillSize === "string" ? raw.pillSize.trim().toLowerCase() : "";
  switch (legacyPill) {
    case "low":
      return 42;
    case "medium":
      return 54;
    case "high":
    case "large":
      return 60;
    default:
      return NOTCH_DEFAULT_SIZE_DP;
  }
}

function migrateBallEdge(raw: Record<string, unknown>): NotchBallEdge {
  const edge = typeof raw.ballEdge === "string" ? raw.ballEdge.trim().toLowerCase() : "";
  if (edge === "left" || edge === "right" || edge === "top" || edge === "bottom") {
    return edge;
  }
  const legacyDock = typeof raw.sideDock === "string" ? raw.sideDock.trim().toLowerCase() : "";
  return legacyDock === "left" ? "left" : "right";
}

export function sanitizeNotchConfig(raw: Partial<NotchConfig> | Record<string, unknown> | null | undefined): NotchConfig {
  const def = createDefaultNotchConfig();
  const c = (raw || {}) as Record<string, unknown>;
  const rawOffset =
    c.ballOffsetPercent !== undefined ? Number(c.ballOffsetPercent) : Number(c.sideVerticalPercent);
  const ballOffsetPercent = Number.isFinite(rawOffset)
    ? Math.max(0, Math.min(100, Math.round(rawOffset)))
    : def.ballOffsetPercent;

  const appearanceRaw = typeof c.appearanceMode === "string" ? c.appearanceMode : "follow";
  const appearanceMode: NotchAppearanceMode =
    appearanceRaw === "light" || appearanceRaw === "dark" ? appearanceRaw : "follow";

  return {
    enabled: Boolean(c.enabled),
    // Permanently ON per v2 brief (ignore any legacy stored false)
    showGlory: true,
    gloryMovement: true,
    showTasks: true,
    showFocusTimer: true,
    language: c.language === "bn" ? "bn" : "en",
    accentHex: typeof c.accentHex === "string" && /^#[0-9a-fA-F]{6}$/.test(c.accentHex) ? c.accentHex : def.accentHex,
    themeMode: c.themeMode === "dark" ? "dark" : "light",
    appearanceMode,
    sizeScale: migrateLegacySizeScale(c),
    weatherCity: typeof c.weatherCity === "string" ? c.weatherCity.trim() : def.weatherCity,
    weatherLat: typeof c.weatherLat === "number" && Number.isFinite(c.weatherLat) ? c.weatherLat : def.weatherLat,
    weatherLon: typeof c.weatherLon === "number" && Number.isFinite(c.weatherLon) ? c.weatherLon : def.weatherLon,
    customFocusMinutes:
      typeof c.customFocusMinutes === "number" && Number.isFinite(c.customFocusMinutes)
        ? Math.max(0, Math.min(720, Math.round(c.customFocusMinutes)))
        : 0,
    placementMode: c.placementMode === "side" ? "side" : "top",
    ballEdge: migrateBallEdge(c),
    ballOffsetPercent,
  };
}

export function loadWebNotchConfig(): NotchConfig {
  if (typeof window === "undefined") return createDefaultNotchConfig();
  try {
    const raw = localStorage.getItem(WEB_NOTCH_CONFIG_STORAGE_KEY);
    if (!raw) {
      // Enable PC notch by default on desktop web so user sees it immediately
      return sanitizeNotchConfig({ enabled: true });
    }
    return sanitizeNotchConfig(JSON.parse(raw) as Partial<NotchConfig>);
  } catch {
    return sanitizeNotchConfig({ enabled: true });
  }
}

export function saveWebNotchConfig(config: NotchConfig): NotchConfig {
  const clean = sanitizeNotchConfig(config);
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(WEB_NOTCH_CONFIG_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // ignore quota errors
    }
    window.dispatchEvent(new CustomEvent(WEB_NOTCH_CONFIG_EVENT, { detail: clean }));
  }
  return clean;
}

export function triggerWebNotchPreview(durationMs = 3500): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(WEB_NOTCH_PREVIEW_EVENT, { detail: { durationMs } }));
}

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
  const fallback = effective === "dark" ? "#8AAEE0" : "#4A6C9B";
  if (typeof window === "undefined" || typeof getComputedStyle !== "function") {
    return fallback;
  }
  try {
    const styles = getComputedStyle(document.documentElement);
    const raw = (
      styles.getPropertyValue("--secondary") ||
      styles.getPropertyValue("--primary")
    ).trim();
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
    if (!isAndroidNotchSupported()) return loadWebNotchConfig();
    try {
      const cfg = await MediaNotch.getConfig();
      return sanitizeNotchConfig(cfg);
    } catch {
      return createDefaultNotchConfig();
    }
  },

  async setConfig(config: NotchConfig): Promise<boolean> {
    const clean = sanitizeNotchConfig(config);
    if (!isAndroidNotchSupported()) {
      saveWebNotchConfig(clean);
      return true;
    }
    try {
      const res = await MediaNotch.setConfig({ config: clean });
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
    if (!isAndroidNotchSupported()) {
      lastWebFocusState = state;
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent<NotchFocusState>(WEB_NOTCH_FOCUS_STATE_EVENT, { detail: state }));
      }
      return;
    }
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
    if (!isAndroidNotchSupported()) {
      triggerWebNotchPreview(durationMs);
      return { shown: true };
    }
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

  async setAiSnapshot(snapshot: NotchAiSnapshot): Promise<void> {
    if (!isAndroidNotchSupported()) return;
    try {
      await MediaNotch.setAiSnapshot({ snapshot });
    } catch {
      // Ignore bridge error
    }
  },

  async setAiAuthContext(auth: NotchAiAuthContext): Promise<void> {
    if (!isAndroidNotchSupported()) return;
    try {
      await MediaNotch.setAiAuthContext({ auth });
    } catch {
      // Ignore bridge error
    }
  },

  async drainAiInbox(): Promise<NotchInboxItem[]> {
    if (!isAndroidNotchSupported()) return [];
    try {
      const res = await MediaNotch.drainAiInbox();
      return Array.isArray(res?.items) ? res.items : [];
    } catch {
      return [];
    }
  },

  async ackAiInbox(assistantMessageId: string): Promise<void> {
    if (!isAndroidNotchSupported() || !assistantMessageId) return;
    try {
      await MediaNotch.ackAiInbox({ assistantMessageId });
    } catch {
      // Ignore
    }
  },

  async getActiveAiJobSnapshot(): Promise<NotchJobSnapshot | null> {
    if (!isAndroidNotchSupported()) return null;
    try {
      const res = await MediaNotch.getActiveAiJobSnapshot();
      return res?.job ?? null;
    } catch {
      return null;
    }
  },

  async setActiveAppRoute(route: string): Promise<void> {
    if (!isAndroidNotchSupported()) return;
    try {
      await MediaNotch.setActiveAppRoute({ route });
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

  async addAiPromptListener(
    cb: (payload: { prompt: string; sessionId: string }) => void
  ): Promise<PluginListenerHandle | null> {
    if (!isAndroidNotchSupported()) return null;
    try {
      return await MediaNotch.addListener("notchAiPromptRequested", cb);
    } catch {
      return null;
    }
  },

  async addAiStopListener(cb: () => void): Promise<PluginListenerHandle | null> {
    if (!isAndroidNotchSupported()) return null;
    try {
      return await MediaNotch.addListener("notchAiStopRequested", cb);
    } catch {
      return null;
    }
  },

  async addAiInboxListener(cb: () => void): Promise<PluginListenerHandle | null> {
    if (!isAndroidNotchSupported()) return null;
    try {
      return await MediaNotch.addListener("notchAiInboxUpdated", cb);
    } catch {
      return null;
    }
  },
};
