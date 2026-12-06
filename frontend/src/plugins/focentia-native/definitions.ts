import type {
  BlockConfig,
  BlockPermissionStatus,
  BlockSessionMode,
  BlockState,
  InstalledAppInfo,
} from "../../features/focus/blocker/types";

export interface FocentiaStubResult {
  implemented: boolean;
  message?: string;
}

export interface StartFocusModeOptions {
  blockedPackages?: string[];
  durationSeconds?: number;
  sessionId?: string;
}

export interface ShowOverlayOptions {
  mood?: string;
  message?: string;
  position?: "top" | "center" | "floating";
}

export interface StartReelsCounterOptions {
  targetPackages?: string[];
}

export type PermissionSettingType =
  | "usage_stats"
  | "overlay"
  | "dnd"
  | "accessibility"
  | "notifications"
  | "microphone";

export interface ForegroundAppResult extends FocentiaStubResult {
  packageName: string | null;
}

export interface ReelsCountResult extends FocentiaStubResult {
  count: number;
}

export interface PermissionsStatusResult extends FocentiaStubResult {
  usageStats: boolean;
  overlay: boolean;
  dnd: boolean;
  accessibility: boolean;
  notifications: boolean;
  microphone: boolean;
}

export interface InstalledAppsResult {
  apps: InstalledAppInfo[];
}

export interface AppIconResult {
  iconBase64: string | null;
}

export interface SaveBlockConfigResult {
  saved: boolean;
}

export interface StartBlockSessionOptions {
  endsAtEpochMs?: number | null;
  mode: BlockSessionMode;
}

export interface StartBlockSessionResult {
  started: boolean;
}

export interface EndBlockSessionResult {
  ended: boolean;
}

export interface OpenSettingsResult {
  opened: boolean;
}

export interface RequestNotificationPermissionResult {
  granted: boolean;
}

export type {
  BlockConfig,
  BlockPermissionStatus,
  BlockSessionMode,
  BlockState,
  InstalledAppInfo,
};

export interface FocentiaNativePlugin {
  startFocusMode(options?: StartFocusModeOptions): Promise<FocentiaStubResult>;
  stopFocusMode(): Promise<FocentiaStubResult>;
  enableDoNotDisturb(): Promise<FocentiaStubResult>;
  disableDoNotDisturb(): Promise<FocentiaStubResult>;
  getForegroundApp(): Promise<ForegroundAppResult>;
  showOverlay(options?: ShowOverlayOptions): Promise<FocentiaStubResult>;
  hideOverlay(): Promise<FocentiaStubResult>;
  startReelsCounter(options?: StartReelsCounterOptions): Promise<FocentiaStubResult>;
  stopReelsCounter(): Promise<FocentiaStubResult>;
  getReelsCount(): Promise<ReelsCountResult>;
  checkPermissions(): Promise<PermissionsStatusResult>;
  openPermissionSettings(options: { type: PermissionSettingType }): Promise<FocentiaStubResult>;

  // Distraction Blocker API
  getInstalledApps(options?: { includeIcons?: boolean }): Promise<InstalledAppsResult>;
  getAppIcon(options: { packageName: string }): Promise<AppIconResult>;
  saveBlockConfig(options: { config: BlockConfig }): Promise<SaveBlockConfigResult>;
  getBlockState(): Promise<BlockState>;
  startSession(options: StartBlockSessionOptions): Promise<StartBlockSessionResult>;
  endSession(): Promise<EndBlockSessionResult>;
  getBlockPermissionStatus(): Promise<BlockPermissionStatus>;
  openAccessibilitySettings(): Promise<OpenSettingsResult>;
  openOverlaySettings(): Promise<OpenSettingsResult>;
  openAppDetailsSettings(): Promise<OpenSettingsResult>;
  openBatterySettings(options?: { oemAutostart?: boolean }): Promise<OpenSettingsResult>;
  requestNotificationPermission(): Promise<RequestNotificationPermissionResult>;
}
