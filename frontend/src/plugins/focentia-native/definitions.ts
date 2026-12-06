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
}
