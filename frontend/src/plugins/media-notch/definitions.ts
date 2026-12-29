import type { PluginListenerHandle } from "@capacitor/core";
import type {
  NotchActionItem,
  NotchAiAuthContext,
  NotchAiSnapshot,
  NotchConfig,
  NotchDisplayMetrics,
  NotchFocusState,
  NotchHistoryItem,
  NotchInboxItem,
  NotchJobSnapshot,
  NotchPermissionStatus,
  NotchTaskItem,
} from "../../features/notch/types";

export interface MediaNotchPlugin {
  getPermissions(): Promise<NotchPermissionStatus>;
  openOverlaySettings(): Promise<{ opened: boolean }>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  openAppInfo(): Promise<{ opened: boolean }>;

  getConfig(): Promise<NotchConfig>;
  setConfig(options: { config: NotchConfig }): Promise<{ saved: boolean }>;
  setThemeAndLang(options: {
    accentHex: string;
    language: "en" | "bn";
    themeMode?: "light" | "dark";
  }): Promise<{ saved: boolean }>;
  setCustomFocusMinutes(options: {
    minutes: number;
  }): Promise<{ saved: boolean; minutes: number }>;
  setTasksSnapshot(options: {
    tasks: NotchTaskItem[];
    date: string;
  }): Promise<{ saved: boolean; count: number }>;
  setHistorySnapshot(options: {
    items: NotchHistoryItem[];
    date: string;
  }): Promise<{ saved: boolean; count: number }>;
  setFocusState(options: { state: NotchFocusState }): Promise<{ saved: boolean }>;
  getFocusState(): Promise<NotchFocusState>;
  drainPendingActions(): Promise<{ actions: NotchActionItem[] }>;
  clearUserData(): Promise<{ cleared: boolean }>;
  previewNotch(options?: {
    durationMs?: number;
  }): Promise<{ shown: boolean; needsOverlay?: boolean }>;
  stopPreview(): Promise<{ stopped: boolean }>;
  consumePendingRoute(): Promise<{ route: string | null }>;
  setGazeHint(options: { gaze: "down" | "neutral" }): Promise<{ ok: boolean }>;
  setAiSnapshot(options: { snapshot: NotchAiSnapshot }): Promise<{ saved: boolean }>;
  setAiAuthContext(options: { auth: NotchAiAuthContext }): Promise<{ saved: boolean }>;
  drainAiInbox(): Promise<{ items: NotchInboxItem[] }>;
  ackAiInbox(options: { assistantMessageId: string }): Promise<{ acked: boolean }>;
  getActiveAiJobSnapshot(): Promise<{ job: NotchJobSnapshot | null }>;
  setActiveAppRoute(options: { route: string }): Promise<{ ok: boolean }>;
  getDisplayMetrics(): Promise<NotchDisplayMetrics>;
  debugPreview(options: {
    action?: string;
    fakeUsageMinutes?: number;
  }): Promise<{ ok: boolean; debugOnly?: boolean }>;

  addListener(
    eventName: "notchActionQueued",
    listenerFunc: (action: NotchActionItem) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "notchFocusStateChanged",
    listenerFunc: (state: NotchFocusState) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "notchPermissionChanged",
    listenerFunc: (status: NotchPermissionStatus) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "openRouteFromNotch",
    listenerFunc: (payload: { route: string }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "notchAiPromptRequested",
    listenerFunc: (payload: { prompt: string; sessionId: string }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "notchAiStopRequested",
    listenerFunc: () => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "notchAiInboxUpdated",
    listenerFunc: () => void
  ): Promise<PluginListenerHandle>;
}
