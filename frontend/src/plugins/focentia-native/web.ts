import { WebPlugin } from "@capacitor/core";
import type {
  AppIconResult,
  ApplyOtaBundleResult,
  BlockConfig,
  BlockPermissionStatus,
  BlockState,
  DownloadAndStageOtaOptions,
  DownloadAndStageOtaResult,
  EndBlockSessionResult,
  FetchOtaManifestResult,
  FocentiaNativePlugin,
  FocentiaStubResult,
  ForegroundAppResult,
  InstalledAppsResult,
  OpenSettingsResult,
  OtaInfoResult,
  PermissionsStatusResult,
  PermissionSettingType,
  ReelsCountResult,
  RequestNotificationPermissionResult,
  SaveBlockConfigResult,
  ShowOverlayOptions,
  StartBlockSessionOptions,
  StartBlockSessionResult,
  StartFocusModeOptions,
  StartReelsCounterOptions,
} from "./definitions";

/**
 * Web fallback implementation for FocentiaNative.
 * Ensures the Next.js website build and browser sessions resolve cleanly without errors.
 */
export class FocentiaNativeWeb extends WebPlugin implements FocentiaNativePlugin {
  async startFocusMode(_options?: StartFocusModeOptions): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async stopFocusMode(): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async enableDoNotDisturb(): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async disableDoNotDisturb(): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async getForegroundApp(): Promise<ForegroundAppResult> {
    return { implemented: false, packageName: null };
  }

  async showOverlay(_options?: ShowOverlayOptions): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async hideOverlay(): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async startReelsCounter(_options?: StartReelsCounterOptions): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async stopReelsCounter(): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async getReelsCount(): Promise<ReelsCountResult> {
    return { implemented: false, count: 0 };
  }

  async checkPermissions(): Promise<PermissionsStatusResult> {
    return {
      implemented: false,
      usageStats: false,
      overlay: false,
      dnd: false,
      accessibility: false,
      notifications: false,
      microphone: false,
    };
  }

  async openPermissionSettings(_options: { type: PermissionSettingType }): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async getInstalledApps(_options?: { includeIcons?: boolean }): Promise<InstalledAppsResult> {
    return { apps: [] };
  }

  async getAppIcon(_options: { packageName: string }): Promise<AppIconResult> {
    return { iconBase64: null };
  }

  async saveBlockConfig(_options: { config: BlockConfig }): Promise<SaveBlockConfigResult> {
    return { saved: false };
  }

  async getBlockState(): Promise<BlockState> {
    return {
      armed: false,
      sessionActive: false,
      sessionEndsAtEpochMs: null,
      sessionMode: null,
      sessionStartedAtEpochMs: null,
      schedulesActiveNow: false,
      passes: {},
      serviceConnected: false,
    };
  }

  async startSession(_options: StartBlockSessionOptions): Promise<StartBlockSessionResult> {
    return { started: false };
  }

  async endSession(): Promise<EndBlockSessionResult> {
    return { ended: false };
  }

  async getBlockPermissionStatus(): Promise<BlockPermissionStatus> {
    return {
      accessibility: false,
      overlay: false,
      notifications: false,
      batteryOptimizationIgnored: false,
      restrictedSettingsLikelyNeeded: false,
    };
  }

  async openAccessibilitySettings(): Promise<OpenSettingsResult> {
    return { opened: false };
  }

  async openOverlaySettings(): Promise<OpenSettingsResult> {
    return { opened: false };
  }

  async openAppDetailsSettings(): Promise<OpenSettingsResult> {
    return { opened: false };
  }

  async openBatterySettings(_options?: { oemAutostart?: boolean }): Promise<OpenSettingsResult> {
    return { opened: false };
  }

  async requestNotificationPermission(): Promise<RequestNotificationPermissionResult> {
    return { granted: false };
  }

  async getOtaInfo(): Promise<OtaInfoResult> {
    const ver = process.env.NEXT_PUBLIC_APP_VERSION || "1.1.0";
    const build = Number(process.env.NEXT_PUBLIC_BUILD_NUMBER || "10100") || 10100;
    return {
      activeVersion: ver,
      activeBuildNumber: build,
      activePath: "",
      previousVersion: "",
      previousBuildNumber: 0,
      nativeVersion: ver,
      nativeBuildNumber: build,
      pendingValidation: false,
      justUpdatedVersion: "",
      rolledBackVersion: "",
    };
  }

  async fetchOtaManifest(_options: {
    url: string;
    ifNoneMatch?: string;
  }): Promise<FetchOtaManifestResult> {
    return { status: 0, body: "", rateLimited: false, etag: "" };
  }

  async downloadAndStageOta(
    _options: DownloadAndStageOtaOptions
  ): Promise<DownloadAndStageOtaResult> {
    const info = await this.getOtaInfo();
    return { ...info, staged: false, stagedPath: "" };
  }

  async applyOtaBundle(): Promise<ApplyOtaBundleResult> {
    return { applied: false };
  }

  async notifyAppReady(): Promise<OtaInfoResult> {
    return this.getOtaInfo();
  }

  async rollbackOtaBundle(): Promise<OtaInfoResult> {
    return this.getOtaInfo();
  }
}
