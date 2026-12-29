import { WebPlugin } from "@capacitor/core";
import {
  createDefaultNotchConfig,
  createDefaultNotchFocusState,
  type NotchAiAuthContext,
  type NotchAiSnapshot,
  type NotchConfig,
  type NotchDisplayMetrics,
  type NotchFocusState,
  type NotchHistoryItem,
  type NotchInboxItem,
  type NotchJobSnapshot,
  type NotchPermissionStatus,
  type NotchTaskItem,
} from "../../features/notch/types";
import type { MediaNotchPlugin } from "./definitions";

export class MediaNotchWeb extends WebPlugin implements MediaNotchPlugin {
  async getPermissions(): Promise<NotchPermissionStatus> {
    return {
      overlay: false,
      notifications: false,
    };
  }

  async openOverlaySettings(): Promise<{ opened: boolean }> {
    return { opened: false };
  }

  async requestNotificationPermission(): Promise<{ granted: boolean }> {
    return { granted: false };
  }

  async openAppInfo(): Promise<{ opened: boolean }> {
    return { opened: false };
  }

  async getConfig(): Promise<NotchConfig> {
    return createDefaultNotchConfig();
  }

  async setConfig(_options: { config: NotchConfig }): Promise<{ saved: boolean }> {
    return { saved: false };
  }

  async setThemeAndLang(_options: {
    accentHex: string;
    language: "en" | "bn";
    themeMode?: "light" | "dark";
  }): Promise<{ saved: boolean }> {
    return { saved: false };
  }

  async setCustomFocusMinutes(_options: {
    minutes: number;
  }): Promise<{ saved: boolean; minutes: number }> {
    return { saved: false, minutes: 0 };
  }

  async setTasksSnapshot(_options: {
    tasks: NotchTaskItem[];
    date: string;
  }): Promise<{ saved: boolean; count: number }> {
    return { saved: false, count: 0 };
  }

  async setHistorySnapshot(_options: {
    items: NotchHistoryItem[];
    date: string;
  }): Promise<{ saved: boolean; count: number }> {
    return { saved: false, count: 0 };
  }

  async setFocusState(_options: {
    state: NotchFocusState;
  }): Promise<{ saved: boolean }> {
    return { saved: false };
  }

  async getFocusState(): Promise<NotchFocusState> {
    return createDefaultNotchFocusState();
  }

  async drainPendingActions() {
    return { actions: [] };
  }

  async clearUserData(): Promise<{ cleared: boolean }> {
    return { cleared: false };
  }

  async previewNotch(): Promise<{ shown: boolean; needsOverlay?: boolean }> {
    return { shown: false };
  }

  async stopPreview(): Promise<{ stopped: boolean }> {
    return { stopped: false };
  }

  async consumePendingRoute(): Promise<{ route: string | null }> {
    return { route: null };
  }

  async setGazeHint(_options: { gaze: "down" | "neutral" }): Promise<{ ok: boolean }> {
    return { ok: false };
  }

  async setAiSnapshot(_options: { snapshot: NotchAiSnapshot }): Promise<{ saved: boolean }> {
    return { saved: false };
  }

  async setAiAuthContext(_options: { auth: NotchAiAuthContext }): Promise<{ saved: boolean }> {
    return { saved: false };
  }

  async drainAiInbox(): Promise<{ items: NotchInboxItem[] }> {
    return { items: [] };
  }

  async ackAiInbox(_options: { assistantMessageId: string }): Promise<{ acked: boolean }> {
    return { acked: false };
  }

  async getActiveAiJobSnapshot(): Promise<{ job: NotchJobSnapshot | null }> {
    return { job: null };
  }

  async setActiveAppRoute(_options: { route: string }): Promise<{ ok: boolean }> {
    return { ok: false };
  }

  async getDisplayMetrics(): Promise<NotchDisplayMetrics> {
    return {
      screenWidthDp: 412,
      statusBarHeightDp: 28,
      cutoutSafeTopDp: 28,
      hasCutout: false,
      cutoutLeftDp: 194,
      cutoutTopDp: 6,
      cutoutRightDp: 218,
      cutoutBottomDp: 26,
      isDebugBuild: false,
    };
  }

  async debugPreview(_options: {
    action?: string;
    fakeUsageMinutes?: number;
  }): Promise<{ ok: boolean; debugOnly?: boolean }> {
    return { ok: false, debugOnly: true };
  }
}
