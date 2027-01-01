import { WebPlugin } from "@capacitor/core";
import {
  createDefaultBlockerConfig,
  createDefaultFocusState,
  type BlockerConfig,
  type FocusState,
  type PermissionStatus,
} from "../../features/focus/blocker/types";
import type {
  AppIconResult,
  ApplyOtaBundleResult,
  DownloadAndInstallApkOptions,
  DownloadAndInstallApkResult,
  DownloadAndStageOtaOptions,
  DownloadAndStageOtaResult,
  FetchOtaManifestResult,
  FocentiaNativePlugin,
  GoogleNativeSignInOptions,
  GoogleNativeSignInResult,
  InstallStagedApkOptions,
  InstalledAppsResult,
  OpenSettingsResult,
  OtaInfoResult,
  RequestMicrophonePermissionResult,
  RequestNotificationPermissionResult,
  SaveResult,
  SaveStudyPdfResult,
  StudyPdfCacheResult,
} from "./definitions";

/**
 * Web fallback implementation for FocentiaNative.
 */
export class FocentiaNativeWeb extends WebPlugin implements FocentiaNativePlugin {
  async setSystemBarsBackgroundColor(_options: { color: string }): Promise<{ applied: boolean }> {
    return { applied: false };
  }

  async setAppTheme(_options: { theme: "light" | "dark" }): Promise<{ applied: boolean }> {
    return { applied: false };
  }

  async setSoftInputMode(_options: { mode: "adjustNothing" | "adjustResize" }): Promise<{ applied: boolean }> {
    return { applied: false };
  }

  async copyToClipboard(options: { text: string }): Promise<{ copied: boolean }> {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(options.text);
        return { copied: true };
      }
    } catch {}
    return { copied: false };
  }

  async signInWithGoogleNative(
    _options: GoogleNativeSignInOptions
  ): Promise<GoogleNativeSignInResult> {
    return { cancelled: true };
  }

  async getPermissionStatus(): Promise<PermissionStatus> {
    return {
      usageAccess: false,
      overlay: false,
      batteryOptimizationIgnored: false,
      notifications: false,
    };
  }

  async openUsageAccessSettings(): Promise<OpenSettingsResult> {
    return { opened: false };
  }

  async openOverlaySettings(): Promise<OpenSettingsResult> {
    return { opened: false };
  }

  async openAppInfo(): Promise<OpenSettingsResult> {
    return { opened: false };
  }

  async openInstallUnknownAppsSettings(): Promise<OpenSettingsResult> {
    return { opened: false };
  }

  async requestIgnoreBatteryOptimizations(): Promise<OpenSettingsResult> {
    return { opened: false };
  }

  async openOemBatterySettings(): Promise<OpenSettingsResult> {
    return { opened: false };
  }

  async requestNotificationPermission(): Promise<RequestNotificationPermissionResult> {
    return { granted: false };
  }

  async requestMicrophonePermission(): Promise<RequestMicrophonePermissionResult> {
    return { granted: false, permanentlyDenied: false };
  }

  async getInstalledApps(_options?: { includeIcons?: boolean }): Promise<InstalledAppsResult> {
    return { apps: [] };
  }

  async getAppIcon(_options: { packageName: string }): Promise<AppIconResult> {
    return { iconBase64: null };
  }

  async setBlockerConfig(_options: { config: BlockerConfig }): Promise<SaveResult> {
    return { saved: false };
  }

  async getBlockerConfig(): Promise<BlockerConfig> {
    return createDefaultBlockerConfig();
  }

  async setFocusState(_options: { state: FocusState }): Promise<SaveResult> {
    return { saved: false };
  }

  async getFocusState(): Promise<FocusState> {
    return createDefaultFocusState();
  }

  async getBlockedTimeUsage(): Promise<{
    days: Array<{
      date: string;
      apps: Record<string, { label: string; minutes: number; usedPassMinutes?: number }>;
    }>;
    todayLive: Record<
      string,
      { label: string; minutes: number; usedPassMinutes?: number; isLive: boolean }
    >;
  }> {
    return { days: [], todayLive: {} };
  }

  async getOtaInfo(): Promise<OtaInfoResult> {
    const ver = process.env.NEXT_PUBLIC_APP_VERSION || "1.1.2";
    const build = Number(process.env.NEXT_PUBLIC_BUILD_NUMBER || "10102") || 10102;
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

  async downloadAndInstallApk(
    _options: DownloadAndInstallApkOptions
  ): Promise<DownloadAndInstallApkResult> {
    return { launched: false, needsPermission: false, stagedPath: "" };
  }

  async installStagedApk(
    _options?: InstallStagedApkOptions
  ): Promise<DownloadAndInstallApkResult> {
    return { launched: false, needsPermission: false, stagedPath: "" };
  }

  async writeStudyPdfCache(_options: {
    base64: string;
    fileName: string;
    pageCount?: number;
  }): Promise<StudyPdfCacheResult> {
    return { filePath: "", fileUri: "", contentUri: "", sizeBytes: 0, pageCount: 0 };
  }

  async renderHtmlToPdf(_options: {
    html: string;
    fileName: string;
  }): Promise<StudyPdfCacheResult> {
    return { filePath: "", fileUri: "", contentUri: "", sizeBytes: 0, pageCount: 0 };
  }

  async saveStudyPdfToUserLocation(_options: {
    filePath: string;
    suggestedFileName: string;
  }): Promise<SaveStudyPdfResult> {
    return { saved: false, cancelled: true };
  }

  async stagePrintAsset(_options: {
    jobId: string;
    fileName: string;
    content: string;
    isBase64?: boolean;
  }): Promise<{ folderPath: string; filePath: string }> {
    return { folderPath: "", filePath: "" };
  }

  async printNote(_options: {
    jobName: string;
    folderPath: string;
  }): Promise<{ started: boolean }> {
    return { started: false };
  }

  async saveNotePdf(_options: {
    fileName: string;
    folderPath: string;
  }): Promise<SaveStudyPdfResult & { renderPath?: string }> {
    return { saved: false, cancelled: true };
  }

  async getOnboardingCompleted(): Promise<{ completed: boolean; isFreshInstall: boolean }> {
    return { completed: false, isFreshInstall: false };
  }

  async setOnboardingCompleted(_options: { completed: boolean }): Promise<SaveResult> {
    return { saved: false };
  }

  async saveAccountCredential(_options: {
    accountId: string;
    refreshToken: string;
    savedAt?: number;
    e2eeKey?: string;
  }): Promise<SaveResult> {
    return { saved: false };
  }

  async getAccountCredential(_options: {
    accountId: string;
  }): Promise<{
    found: boolean;
    expired: boolean;
    refreshToken?: string;
    savedAt?: number;
    e2eeKey?: string;
  }> {
    return { found: false, expired: false };
  }

  async deleteAccountCredential(_options: { accountId: string }): Promise<{ deleted: boolean }> {
    return { deleted: false };
  }

  async clearAllAccountCredentials(): Promise<{ cleared: boolean }> {
    return { cleared: false };
  }
}
