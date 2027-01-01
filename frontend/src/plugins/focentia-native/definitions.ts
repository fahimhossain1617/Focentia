import type { PluginListenerHandle } from "@capacitor/core";
import type {
  BlockerConfig,
  BlockerStateChangedEvent,
  FocusState,
  InstalledAppInfo,
  PermissionStatus,
} from "../../features/focus/blocker/types";

export interface OpenSettingsResult {
  opened: boolean;
}

export interface SaveResult {
  saved: boolean;
}

export interface RequestNotificationPermissionResult {
  granted: boolean;
}

export interface RequestMicrophonePermissionResult {
  granted: boolean;
  permanentlyDenied?: boolean;
}

export interface InstalledAppsResult {
  apps: InstalledAppInfo[];
}

export interface AppIconResult {
  iconBase64: string | null;
}

export interface OtaInfoResult {
  activeVersion: string;
  activeBuildNumber: number;
  activePath: string;
  previousVersion: string;
  previousBuildNumber: number;
  nativeVersion: string;
  nativeBuildNumber: number;
  pendingValidation: boolean;
  justUpdatedVersion: string;
  rolledBackVersion: string;
}

export interface FetchOtaManifestResult {
  status: number;
  body: string;
  rateLimited: boolean;
  etag: string;
}

export interface OtaProgressEvent {
  phase: "downloading" | "verifying" | "installing" | "finalizing" | "ready";
  percent: number;
  receivedBytes: number;
  totalBytes: number;
}

export interface DownloadAndStageOtaOptions {
  bundleUrl: string;
  sha256: string;
  version: string;
  buildNumber: number;
  sizeBytes?: number;
}

export interface DownloadAndStageOtaResult extends OtaInfoResult {
  staged: boolean;
  stagedPath: string;
}

export interface ApplyOtaBundleResult {
  applied: boolean;
}

export interface DownloadAndInstallApkOptions {
  apkUrl: string;
  sha256: string;
  version: string;
  buildNumber: number;
  sizeBytes?: number;
}

export interface DownloadAndInstallApkResult {
  launched: boolean;
  needsPermission: boolean;
  stagedPath: string;
}

export interface InstallStagedApkOptions {
  stagedPath?: string;
  versionCode?: number;
}

export interface GoogleNativeSignInOptions {
  serverClientId: string;
  hashedNonce?: string;
}

export interface GoogleNativeSignInResult {
  cancelled: boolean;
  idToken?: string;
  email?: string;
  displayName?: string;
  profilePictureUri?: string;
}

export interface StudyPdfCacheResult {
  filePath: string;
  fileUri: string;
  contentUri: string;
  sizeBytes: number;
  pageCount: number;
}

export interface SaveStudyPdfResult {
  saved: boolean;
  cancelled: boolean;
  uri?: string;
}

export interface BlockedTimeDayRecord {
  date: string;
  apps: Record<string, { label: string; minutes: number; usedPassMinutes?: number }>;
}

export interface BlockedTimeUsageResult {
  days: BlockedTimeDayRecord[];
  todayLive: Record<
    string,
    { label: string; minutes: number; usedPassMinutes?: number; isLive: boolean }
  >;
}

export interface FocentiaNativePlugin {
  // System bars background color sync (for Light/Dark theme on WebView < 140)
  setSystemBarsBackgroundColor(options: { color: string }): Promise<{ applied: boolean }>;

  // Persist chosen app theme natively so next cold start splash matches (default: light)
  setAppTheme(options: { theme: "light" | "dark" }): Promise<{ applied: boolean }>;

  // Soft input mode control for smooth native-feel IME transitions (e.g. Glory chat)
  setSoftInputMode(options: { mode: "adjustNothing" | "adjustResize" }): Promise<{ applied: boolean }>;

  // Reliable native Android clipboard copy
  copyToClipboard(options: { text: string }): Promise<{ copied: boolean }>;

  // Native Google Sign-In
  signInWithGoogleNative(
    options: GoogleNativeSignInOptions
  ): Promise<GoogleNativeSignInResult>;

  // Distraction Blocker API
  getPermissionStatus(): Promise<PermissionStatus>;
  openUsageAccessSettings(): Promise<OpenSettingsResult>;
  openOverlaySettings(): Promise<OpenSettingsResult>;
  openAppInfo(): Promise<OpenSettingsResult>;
  openInstallUnknownAppsSettings(): Promise<OpenSettingsResult>;
  requestIgnoreBatteryOptimizations(): Promise<OpenSettingsResult>;
  openOemBatterySettings(): Promise<OpenSettingsResult>;
  requestNotificationPermission(): Promise<RequestNotificationPermissionResult>;
  requestMicrophonePermission(): Promise<RequestMicrophonePermissionResult>;
  getInstalledApps(options?: { includeIcons?: boolean }): Promise<InstalledAppsResult>;
  getAppIcon(options: { packageName: string }): Promise<AppIconResult>;
  setBlockerConfig(options: { config: BlockerConfig }): Promise<SaveResult>;
  getBlockerConfig(): Promise<BlockerConfig>;
  setFocusState(options: { state: FocusState }): Promise<SaveResult>;
  getFocusState(): Promise<FocusState>;
  getBlockedTimeUsage(options?: { days?: number }): Promise<BlockedTimeUsageResult>;

  addListener(
    eventName: "blockerStateChanged",
    listenerFunc: (event: BlockerStateChangedEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "focusEndedFromBlockScreen",
    listenerFunc: () => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "permissionChanged",
    listenerFunc: (status: PermissionStatus) => void
  ): Promise<PluginListenerHandle>;

  // In-App OTA Update Engine
  getOtaInfo(): Promise<OtaInfoResult>;
  fetchOtaManifest(options: {
    url: string;
    ifNoneMatch?: string;
  }): Promise<FetchOtaManifestResult>;
  downloadAndStageOta(
    options: DownloadAndStageOtaOptions
  ): Promise<DownloadAndStageOtaResult>;
  applyOtaBundle(): Promise<ApplyOtaBundleResult>;
  notifyAppReady(): Promise<OtaInfoResult>;
  rollbackOtaBundle(): Promise<OtaInfoResult>;
  downloadAndInstallApk(
    options: DownloadAndInstallApkOptions
  ): Promise<DownloadAndInstallApkResult>;
  installStagedApk(
    options?: InstallStagedApkOptions
  ): Promise<DownloadAndInstallApkResult>;
  addListener(
    eventName: "otaProgress",
    listenerFunc: (event: OtaProgressEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "apkInstallerLaunched",
    listenerFunc: (event: { launched: boolean }) => void
  ): Promise<PluginListenerHandle>;

  // Study Pages: PDF cache, Bangla-safe HTML->PDF, & ACTION_CREATE_DOCUMENT Save-As
  writeStudyPdfCache(options: {
    base64: string;
    fileName: string;
    pageCount?: number;
  }): Promise<StudyPdfCacheResult>;
  renderHtmlToPdf(options: {
    html: string;
    fileName: string;
  }): Promise<StudyPdfCacheResult>;
  saveStudyPdfToUserLocation(options: {
    filePath: string;
    suggestedFileName: string;
  }): Promise<SaveStudyPdfResult>;

  // Study Pages Print & Direct Save-as-PDF (Problem 6)
  stagePrintAsset(options: {
    jobId: string;
    fileName: string;
    content: string;
    isBase64?: boolean;
  }): Promise<{ folderPath: string; filePath: string }>;
  printNote(options: {
    jobName: string;
    folderPath: string;
  }): Promise<{ started: boolean }>;
  saveNotePdf(options: {
    fileName: string;
    folderPath: string;
  }): Promise<SaveStudyPdfResult & { renderPath?: string }>;

  // Persistent install-scoped onboarding completion flag (stored in noBackupFilesDir)
  getOnboardingCompleted(): Promise<{ completed: boolean; isFreshInstall: boolean }>;
  setOnboardingCompleted(options: { completed: boolean }): Promise<SaveResult>;

  // Encrypted per-account saved login credentials (Android Keystore AES-256-GCM; never localStorage)
  saveAccountCredential(options: {
    accountId: string;
    refreshToken: string;
    savedAt?: number;
    e2eeKey?: string;
  }): Promise<SaveResult>;
  getAccountCredential(options: {
    accountId: string;
  }): Promise<{
    found: boolean;
    expired: boolean;
    refreshToken?: string;
    savedAt?: number;
    e2eeKey?: string;
  }>;
  deleteAccountCredential(options: { accountId: string }): Promise<{ deleted: boolean }>;
  clearAllAccountCredentials(): Promise<{ cleared: boolean }>;
}
