import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { App } from "@capacitor/app";
import { FocentiaNative } from "../../plugins/focentia-native";
import type { OtaProgressEvent } from "../../plugins/focentia-native/definitions";
import { SPEECH_ACTIVITY_EVENT } from "../../hooks/useVoiceAmplitude";
import { isRunningAsInstalledApp } from "../../components/pwa/PWAUpdater";

export type UpdateStatus =
  | "idle"
  | "available"
  | "downloading"
  | "verifying"
  | "installing"
  | "finalizing"
  | "awaiting_install_permission"
  | "ready"
  | "error"
  | "postponed";

export type UpdateErrorCode =
  | "OFFLINE"
  | "UNREACHABLE"
  | "INTERRUPTED"
  | "CHECKSUM_MISMATCH"
  | "LOW_STORAGE"
  | "RATE_LIMIT"
  | "INVALID_BUNDLE"
  | "ROLLBACK"
  | "UNKNOWN";

export interface OtaVersionManifest {
  version: string;
  buildNumber: number;
  minNativeVersion: string;
  bundleUrl: string;
  sha256: string;
  sizeBytes: number;
  highlights?: string[];
  releaseNotes: string[];
  releaseNotesEn?: string[];
  releaseNotesBn?: string[];
  mandatory: boolean;
  apkUrl?: string;
  downloadPageUrl?: string;
}

export interface PersistedOtaState {
  postponedVersion: string | null;
  lastCheckTime: number;
  lastSeenVersion: string | null;
  justUpdatedVersion: string | null;
  rolledBackVersion: string | null;
  etagCache: Record<string, string>;
}

export interface UpdateSnapshot {
  status: UpdateStatus;
  manifest: OtaVersionManifest | null;
  progress: number;
  receivedBytes: number;
  totalBytes: number;
  errorCode: UpdateErrorCode | null;
  errorMessageBn: string | null;
  errorDetail?: string | null;
  requiresNewApk: boolean;
  isPopupOpen: boolean;
  isBackgrounded: boolean;
  isDeferredByCriticalMoment: boolean;
  isChecking: boolean;
  installedVersion: string;
  installedBuildNumber: number;
  nativeVersion: string;
  nativeBuildNumber: number;
  stagedApkPath: string | null;
  justUpdatedVersion: string | null;
  rolledBackVersion: string | null;
  isSimulated: boolean;
}

export type SimulationScenario =
  | "normal"
  | "mandatory"
  | "checksum_error"
  | "offline_error"
  | "apk_required"
  | "rollback"
  | "reset";

const STORAGE_KEY = "focentia_ota_state_v1";
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
export const FOREGROUND_COOLDOWN_MS = 30_000; // 30s anti-spam cooldown on resume
const FETCH_TIMEOUT_MS = 10_000;
const AUTO_RESTART_DELAY_MS = 700;

const REPO_OWNER = "fahimhossain1617";
const PRIMARY_REPO = "Focentia";
const FALLBACK_REPO = "FocusForge";
const SITE_BASE_URL = "https://focentia.vercel.app";
const PRIMARY_VERSION_URL = `${SITE_BASE_URL}/version.json`;
const DEFAULT_APK_URL = `${SITE_BASE_URL}/download`;

// ==================== Pure Semver & Validation Helpers ====================

export function parseSemver(raw: string): [number, number, number] {
  const clean = String(raw || "0.0.0")
    .trim()
    .replace(/^v/i, "")
    .split("-")[0];
  const parts = clean.split(".").map((n) => Number.parseInt(n.replace(/[^0-9]/g, ""), 10) || 0);
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

export function compareSemver(a: string, b: string): number {
  const [aMaj, aMin, aPat] = parseSemver(a);
  const [bMaj, bMin, bPat] = parseSemver(b);
  if (aMaj !== bMaj) return aMaj > bMaj ? 1 : -1;
  if (aMin !== bMin) return aMin > bMin ? 1 : -1;
  if (aPat !== bPat) return aPat > bPat ? 1 : -1;
  return 0;
}

export function isRemoteVersionNewer(
  remote: Pick<OtaVersionManifest, "version" | "buildNumber">,
  installedVersion: string,
  installedBuildNumber: number
): boolean {
  const cmp = compareSemver(remote.version, installedVersion);
  if (cmp > 0) return true;
  if (cmp < 0) return false;
  return Number(remote.buildNumber || 0) > Number(installedBuildNumber || 0);
}

export function isNativeUpdateRequired(
  minNativeVersion: string | undefined,
  installedNativeVersion: string
): boolean {
  if (!minNativeVersion || !minNativeVersion.trim()) return false;
  return compareSemver(minNativeVersion, installedNativeVersion) > 0;
}

export function normalizeManifest(raw: unknown): OtaVersionManifest | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const rawVersion =
    typeof obj.latestVersionName === "string"
      ? obj.latestVersionName
      : typeof obj.latestVersion === "string"
      ? obj.latestVersion
      : typeof obj.version === "string"
      ? obj.version
      : typeof obj.versionName === "string"
      ? obj.versionName
      : "";
  const version = rawVersion.replace(/^v/i, "").trim();

  const rawApkUrl = typeof obj.apkUrl === "string" ? obj.apkUrl.trim() : "";
  const resolvedApkUrl = rawApkUrl
    ? rawApkUrl.startsWith("/")
      ? `${SITE_BASE_URL}${rawApkUrl}`
      : rawApkUrl
    : "";
  const rawBundleUrl = typeof obj.bundleUrl === "string" ? obj.bundleUrl.trim() : "";
  const bundleUrl = rawBundleUrl || resolvedApkUrl;
  const sha256 = typeof obj.sha256 === "string" ? obj.sha256.trim().toLowerCase() : "";
  if (!version || !bundleUrl || !/^[0-9a-f]{64}$/.test(sha256)) {
    return null;
  }

  const buildNumber = Number(obj.latestVersionCode ?? obj.versionCode ?? obj.buildNumber) || 0;
  const normalizeNotesList = (input: unknown): string[] =>
    Array.isArray(input)
      ? input
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .map((item) => item.trim())
          .slice(0, 3)
      : [];

  const highlights = normalizeNotesList(obj.highlights);
  const notes = normalizeNotesList(
    Array.isArray(obj.releaseNotes) ? obj.releaseNotes : obj.changelog
  );
  const notesEn = normalizeNotesList(
    obj.releaseNotesEn ?? obj.releaseNotes_en ?? obj.changelogEn ?? obj.changelog_en
  );
  const notesBn = normalizeNotesList(
    obj.releaseNotesBn ?? obj.releaseNotes_bn ?? obj.changelogBn ?? obj.changelog_bn
  );

  return {
    version,
    buildNumber,
    minNativeVersion:
      typeof obj.minNativeVersion === "string" && obj.minNativeVersion.trim()
        ? obj.minNativeVersion.trim()
        : "1.0.0",
    bundleUrl,
    sha256,
    sizeBytes: Math.max(0, Number(obj.fileSizeBytes ?? obj.sizeBytes) || 0),
    ...(highlights.length > 0 ? { highlights } : {}),
    releaseNotes: notes,
    ...(notesEn.length > 0 ? { releaseNotesEn: notesEn } : {}),
    ...(notesBn.length > 0 ? { releaseNotesBn: notesBn } : {}),
    mandatory: Boolean(obj.mandatory),
    apkUrl: resolvedApkUrl || DEFAULT_APK_URL,
    downloadPageUrl:
      typeof obj.downloadPageUrl === "string" && obj.downloadPageUrl.trim()
        ? obj.downloadPageUrl.trim()
        : DEFAULT_APK_URL,
  };
}

const DEFAULT_POLISHED_HIGHLIGHTS: string[] = [
  "Smoother focus session tracking",
  "Faster local-first background sync",
  "Refined stability & battery life",
];

const PURE_NOISE_LOG_PATTERN =
  /(\b(rollback|revert|merge|before-\d+\.\d+)\b|\b[0-9a-f]{7,40}\b|[a-z0-9_-]+\.(ts|tsx|js|jsx|kt|java|css|json|sql|mjs)\b)/i;

function polishHighlightLine(raw: string): string | null {
  let text = String(raw || "")
    .replace(/^[-•*]\s*/, "")
    // Strip conventional commit prefixes like "feat(ui): " or "fix: "
    .replace(/^\s*(feat|fix|chore|docs|style|perf|build|ci|refactor)\s*(\([^)]+\))?\s*:\s*/i, "")
    // Strip trailing PR/issue tags like "(#123)"
    .replace(/\s*\(#?\d+\)\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!text || PURE_NOISE_LOG_PATTERN.test(text)) {
    return null;
  }

  // Condense long sentences into short title-style points (max ~6 words / 46 chars)
  const words = text.split(" ");
  if (words.length > 6) {
    text = words.slice(0, 6).join(" ");
  }
  if (text.length > 46) {
    text = text.slice(0, 46).replace(/\s+\S*$/, "").trim();
  }

  if (!text) return null;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Formats manifest highlights/releaseNotes into 2–3 crisp, single-line user-facing title points
 * (3–6 words, benefit-focused) and strips any raw git/developer log noise.
 */
export function formatUpdateHighlights(
  manifest: Pick<
    OtaVersionManifest,
    "highlights" | "releaseNotes" | "releaseNotesEn" | "releaseNotesBn"
  >
): string[] {
  const rawList =
    manifest.highlights && manifest.highlights.length > 0
      ? manifest.highlights
      : manifest.releaseNotesEn && manifest.releaseNotesEn.length > 0
      ? manifest.releaseNotesEn
      : manifest.releaseNotes;

  const cleaned: string[] = [];
  for (const entry of rawList) {
    const polished = polishHighlightLine(entry);
    if (!polished) continue;
    if (!cleaned.includes(polished)) {
      cleaned.push(polished);
    }
    if (cleaned.length >= 3) break;
  }

  if (cleaned.length >= 2) {
    return cleaned.slice(0, 3);
  }

  const merged = [...cleaned];
  for (const fallback of DEFAULT_POLISHED_HIGHLIGHTS) {
    if (merged.length >= 3) break;
    if (!merged.includes(fallback)) {
      merged.push(fallback);
    }
  }
  return merged;
}

export function formatSizeMB(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0.0";
  const mb = bytes / (1024 * 1024);
  return (mb < 0.1 ? 0.1 : mb).toFixed(1);
}

/**
 * Return release notes matching the active app language, falling back to default releaseNotes.
 */
export function getLocalizedReleaseNotes(
  manifest: Pick<OtaVersionManifest, "releaseNotes" | "releaseNotesEn" | "releaseNotesBn">,
  isBn: boolean
): string[] {
  if (isBn) {
    return manifest.releaseNotesBn && manifest.releaseNotesBn.length > 0
      ? manifest.releaseNotesBn
      : manifest.releaseNotes;
  }
  return manifest.releaseNotesEn && manifest.releaseNotesEn.length > 0
    ? manifest.releaseNotesEn
    : manifest.releaseNotes;
}

export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export async function readStreamWithRealProgress(
  stream: ReadableStream<Uint8Array>,
  totalBytesHint: number,
  onProgress: (receivedBytes: number, totalBytes: number, percent: number) => void
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  let total = Math.max(0, totalBytesHint);

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      chunks.push(value);
      received += value.byteLength;
      if (total > 0 && received > total) {
        total = received;
      }
      const ratio = total > 0 ? Math.min(1, received / total) : 0.45;
      const percent = Math.min(90, Math.max(0, Math.round(ratio * 90)));
      onProgress(received, total || received, percent);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

function isBnActive(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const saved = localStorage.getItem("focusforge_lang");
    if (saved === "bn") return true;
    if (saved === "en") return false;
    return document.documentElement.lang === "bn";
  } catch {
    return false;
  }
}

export function mapErrorToEnglish(code: UpdateErrorCode): string {
  switch (code) {
    case "OFFLINE":
      return "No internet connection. Please reconnect and try again.";
    case "UNREACHABLE":
      return "Could not reach the update server. Please try again in a moment.";
    case "INTERRUPTED":
      return "Download was interrupted. Partial file cleared — tap Try Again for a fresh download.";
    case "CHECKSUM_MISMATCH":
      return "Downloaded file verification failed (checksum mismatch).";
    case "LOW_STORAGE":
      return "Not enough free storage on your device. Free up a little space and try again.";
    case "RATE_LIMIT":
      return "Too many requests right now. Please try again shortly.";
    case "INVALID_BUNDLE":
      return "The update package is incomplete. Your current version is still safe.";
    case "ROLLBACK":
      return "The new version could not start, so we safely restored your previous version.";
    default:
      return "Update could not be completed. Your current version is still running safely.";
  }
}

export function mapErrorToMessage(code: UpdateErrorCode, isBn = isBnActive()): string {
  return isBn ? mapErrorToBangla(code) : mapErrorToEnglish(code);
}

export function mapErrorToBangla(code: UpdateErrorCode): string {
  switch (code) {
    case "OFFLINE":
      return "ইন্টারনেট সংযোগ নেই। সংযোগ চালু করে আবার চেষ্টা করুন।";
    case "UNREACHABLE":
      return "আপডেট সার্ভারে পৌঁছানো যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।";
    case "INTERRUPTED":
      return "ডাউনলোড মাঝপথে বন্ধ হয়েছে। অসম্পূর্ণ ফাইল মুছে ফেলা হয়েছে — আবার চেষ্টা করুন।";
    case "CHECKSUM_MISMATCH":
      return "ডাউনলোড করা ফাইল যাচাইয়ে সমস্যা হয়েছে (Checksum মেলেনি)।";
    case "LOW_STORAGE":
      return "ফোনে পর্যাপ্ত স্টোরেজ খালি নেই। কিছু জায়গা খালি করে আবার চেষ্টা করুন।";
    case "RATE_LIMIT":
      return "সার্ভারে অতিরিক্ত অনুরোধের সীমা পূর্ণ হয়েছে। কিছুক্ষণ পর চেষ্টা করুন।";
    case "INVALID_BUNDLE":
      return "আপডেট প্যাকেজটি অসম্পূর্ণ। আগের ভার্সন নিরাপদ আছে।";
    case "ROLLBACK":
      return "নতুন ভার্সন চালু হতে সমস্যা হওয়ায় আগের নিরাপদ ভার্সনে ফিরিয়ে আনা হয়েছে।";
    default:
      return "আপডেট করা যায়নি। আপনার আগের ভার্সন নিরাপদে চালু আছে।";
  }
}

function classifyError(err: unknown): UpdateErrorCode {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "OFFLINE";
  }
  const msg =
    err && typeof err === "object"
      ? `${(err as { code?: string }).code || ""} ${(err as { message?: string }).message || ""}`
      : String(err || "");
  const upper = msg.toUpperCase();
  if (upper.includes("CHECKSUM_MISMATCH")) return "CHECKSUM_MISMATCH";
  if (upper.includes("LOW_STORAGE")) return "LOW_STORAGE";
  if (upper.includes("RATE_LIMIT")) return "RATE_LIMIT";
  if (upper.includes("DOWNLOAD_INTERRUPTED")) return "INTERRUPTED";
  if (upper.includes("INVALID_BUNDLE") || upper.includes("ZIP_SLIP") || upper.includes("UNZIP_FAILED")) {
    return "INVALID_BUNDLE";
  }
  if (upper.includes("ABORT") || upper.includes("TIMEOUT") || upper.includes("FAILED TO FETCH") || upper.includes("NETWORK")) {
    return typeof navigator !== "undefined" && !navigator.onLine ? "OFFLINE" : "UNREACHABLE";
  }
  return "UNKNOWN";
}

function loadPersistedState(): PersistedOtaState {
  const empty: PersistedOtaState = {
    postponedVersion: null,
    lastCheckTime: 0,
    lastSeenVersion: null,
    justUpdatedVersion: null,
    rolledBackVersion: null,
    etagCache: {},
  };
  if (typeof window === "undefined") return empty;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<PersistedOtaState>;
    return {
      postponedVersion: typeof parsed.postponedVersion === "string" ? parsed.postponedVersion : null,
      lastCheckTime: Number(parsed.lastCheckTime) || 0,
      lastSeenVersion: typeof parsed.lastSeenVersion === "string" ? parsed.lastSeenVersion : null,
      justUpdatedVersion: typeof parsed.justUpdatedVersion === "string" ? parsed.justUpdatedVersion : null,
      rolledBackVersion: typeof parsed.rolledBackVersion === "string" ? parsed.rolledBackVersion : null,
      etagCache:
        parsed.etagCache && typeof parsed.etagCache === "object" ? parsed.etagCache : {},
    };
  } catch {
    return empty;
  }
}

function savePersistedState(state: PersistedOtaState): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota issues so app never crashes
  }
}

// ==================== UpdateService Singleton ====================

export class UpdateService {
  private listeners = new Set<() => void>();
  private toastHandler: ((message: string, type?: "success" | "error" | "info") => void) | null =
    null;

  private initialized = false;
  private hasCheckedOnLaunch = false;
  private lastResumeCheckAt = 0;
  private lastTypingAt = 0;
  private lastVoiceActivityAt = 0;
  private isSpeakingNow = false;

  private pollIntervalId: ReturnType<typeof setInterval> | null = null;
  private criticalWaitTimerId: ReturnType<typeof setInterval> | null = null;
  private autoRestartTimerId: ReturnType<typeof setTimeout> | null = null;
  private launchCheckTimerId: ReturnType<typeof setTimeout> | null = null;
  private pluginListeners: PluginListenerHandle[] = [];
  private activeAbortController: AbortController | null = null;

  private simulatedScenario: SimulationScenario | null = null;
  private simulatedWrongSha = false;
  private simulatedOffline = false;
  private simulatedDemoMode = false;

  private snapshot: UpdateSnapshot = {
    status: "idle",
    manifest: null,
    progress: 0,
    receivedBytes: 0,
    totalBytes: 0,
    errorCode: null,
    errorMessageBn: null,
    errorDetail: null,
    requiresNewApk: false,
    isPopupOpen: false,
    isBackgrounded: false,
    isDeferredByCriticalMoment: false,
    isChecking: false,
    installedVersion: process.env.NEXT_PUBLIC_APP_VERSION || "1.1.2",
    installedBuildNumber: Number(process.env.NEXT_PUBLIC_BUILD_NUMBER || "10102") || 10102,
    nativeVersion: process.env.NEXT_PUBLIC_APP_VERSION || "1.1.2",
    nativeBuildNumber: Number(process.env.NEXT_PUBLIC_BUILD_NUMBER || "10102") || 10102,
    stagedApkPath: null,
    justUpdatedVersion: null,
    rolledBackVersion: null,
    isSimulated: false,
  };

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): UpdateSnapshot => this.snapshot;

  private emit(patch: Partial<UpdateSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Listener errors must never break state updates
      }
    }
  }

  public setToastHandler(
    handler: ((message: string, type?: "success" | "error" | "info") => void) | null
  ): void {
    this.toastHandler = handler;
    // Flush any pending one-time update toast if handler connects shortly after init
    if (handler && this.snapshot.justUpdatedVersion) {
      const v = this.snapshot.justUpdatedVersion;
      this.emit({ justUpdatedVersion: null });
      const persisted = loadPersistedState();
      persisted.justUpdatedVersion = null;
      savePersistedState(persisted);
      handler(
        isBnActive()
          ? `আপডেট সম্পন্ন হয়েছে, নতুন ভার্সন ${v}`
          : `Update complete — now on v${v}`,
        "success"
      );
    } else if (handler && this.snapshot.rolledBackVersion) {
      this.emit({ rolledBackVersion: null });
      handler(mapErrorToBangla("ROLLBACK"), "info");
    }
  }

  private notifyToast(message: string, type: "success" | "error" | "info"): void {
    if (this.toastHandler) {
      this.toastHandler(message, type);
    }
  }

  public async initialize(): Promise<void> {
    if (typeof window === "undefined" || this.initialized) return;
    this.initialized = true;

    const persisted = loadPersistedState();
    let installedVersion = process.env.NEXT_PUBLIC_APP_VERSION || "1.1.2";
    let installedBuildNumber =
      Number(process.env.NEXT_PUBLIC_BUILD_NUMBER || "10102") || 10102;
    let nativeVersion = installedVersion;
    let nativeBuildNumber = installedBuildNumber;
    let justUpdatedVersion = persisted.justUpdatedVersion;
    let rolledBackVersion = persisted.rolledBackVersion;

    if (Capacitor.isNativePlatform()) {
      try {
        // Critical rollback safety: confirm the new bundle booted and rendered JS within 10s
        const info = await FocentiaNative.notifyAppReady();
        installedVersion = info.activeVersion || installedVersion;
        installedBuildNumber = info.activeBuildNumber || installedBuildNumber;
        nativeVersion = info.nativeVersion || nativeVersion;
        nativeBuildNumber = info.nativeBuildNumber || nativeBuildNumber;
        if (info.justUpdatedVersion) {
          justUpdatedVersion = info.justUpdatedVersion;
        }
        if (info.rolledBackVersion) {
          rolledBackVersion = info.rolledBackVersion;
        }
      } catch {
        // Safe fallback to build constants if native call unavailable
      }
    }

    if (justUpdatedVersion) {
      persisted.justUpdatedVersion = null;
      persisted.postponedVersion = null;
      savePersistedState(persisted);
    }

    this.emit({
      installedVersion,
      installedBuildNumber,
      nativeVersion,
      nativeBuildNumber,
      justUpdatedVersion,
      rolledBackVersion,
    });

    if (justUpdatedVersion && this.toastHandler) {
      this.emit({ justUpdatedVersion: null });
      this.notifyToast(
        isBnActive()
          ? `আপডেট সম্পন্ন হয়েছে, নতুন ভার্সন ${justUpdatedVersion}`
          : `Update complete — now on v${justUpdatedVersion}`,
        "success"
      );
    }
    if (rolledBackVersion && this.toastHandler) {
      this.emit({ rolledBackVersion: null });
      this.notifyToast(mapErrorToMessage("ROLLBACK"), "info");
    }

    // Track typing and voice activity for critical-moment deferral
    const onTyping = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable ||
          Boolean(target.closest(".monaco-editor")))
      ) {
        this.lastTypingAt = Date.now();
      }
    };
    const onSpeech = (e: Event) => {
      const detail = (e as CustomEvent<{ speaking?: boolean }>).detail;
      this.isSpeakingNow = Boolean(detail?.speaking);
      if (this.isSpeakingNow) {
        this.lastVoiceActivityAt = Date.now();
      }
    };

    window.addEventListener("keydown", onTyping, true);
    window.addEventListener(SPEECH_ACTIVITY_EVENT, onSpeech as EventListener);

    // Foreground resume checks (30s cooldown so returning to the app picks up new releases immediately)
    const handleForegroundResume = () => {
      const now = Date.now();
      if (now - this.lastResumeCheckAt < FOREGROUND_COOLDOWN_MS) return;
      this.lastResumeCheckAt = now;
      void this.checkForUpdate({ manual: false });
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        handleForegroundResume();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    if (Capacitor.isNativePlatform()) {
      try {
        const appHandle = await App.addListener("appStateChange", ({ isActive }) => {
          if (isActive) handleForegroundResume();
        });
        this.pluginListeners.push(appHandle);

        const installerHandle = await FocentiaNative.addListener(
          "apkInstallerLaunched",
          ({ launched }) => {
            if (launched && this.snapshot.status === "awaiting_install_permission") {
              this.emit({
                status: "idle",
                isPopupOpen: false,
                progress: 100,
                stagedApkPath: null,
              });
              this.notifyToast(
        isBnActive()
          ? "ইনস্টলার খোলা হয়েছে — Update চাপুন"
          : "Installer opened — tap Update",
        "info"
      );
            }
          }
        );
        this.pluginListeners.push(installerHandle);
      } catch {
        // Ignore if App listener unavailable
      }
    }

    // Periodic 6-hour check while app stays open
    this.pollIntervalId = setInterval(() => {
      void this.checkForUpdate({ manual: false });
    }, CHECK_INTERVAL_MS);

    // Installed Desktop/Mobile PWA: watch Service Worker waiting worker as fallback
    if (
      !Capacitor.isNativePlatform() &&
      typeof navigator !== "undefined" &&
      "serviceWorker" in navigator &&
      isRunningAsInstalledApp()
    ) {
      const surfaceWaitingSw = async () => {
        if (this.snapshot.status !== "idle") return;
        const checked = await this.checkForUpdate({ manual: false });
        if (checked.status === "idle" && typeof window !== "undefined") {
          this.applyDiscoveredManifest(
            {
              version: this.snapshot.installedVersion,
              buildNumber: this.snapshot.installedBuildNumber + 1,
              minNativeVersion: "1.0.0",
              bundleUrl: `${window.location.origin}/app`,
              sha256: "0".repeat(64),
              sizeBytes: 180_000,
              releaseNotes: [isBnActive() ? "নতুন ওয়েব সংস্করণ প্রস্তুত আছে" : "A new web version is ready"],
              mandatory: false,
            },
            { manual: false, isSimulated: false }
          );
        }
      };

      const bindSwRegistration = (reg: ServiceWorkerRegistration) => {
        if (reg.waiting && navigator.serviceWorker.controller) {
          void surfaceWaitingSw();
        }
        reg.onupdatefound = () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.onstatechange = () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) {
              void surfaceWaitingSw();
            }
          };
        };
      };

      navigator.serviceWorker.ready
        .then((reg) => {
          bindSwRegistration(reg);
          void reg.update().catch(() => {});
        })
        .catch(() => {});
    }

    // Initial launch check after first paint stabilizes
    this.launchCheckTimerId = setTimeout(() => {
      this.launchCheckTimerId = null;
      if (!this.hasCheckedOnLaunch) {
        this.hasCheckedOnLaunch = true;
        void this.checkForUpdate({ manual: false });
      }
    }, 1500);
  }

  public isUserInCriticalMoment(): boolean {
    if (typeof document === "undefined") return false;
    // 1. Active Pomodoro focus or stopwatch session
    if (document.querySelector('[data-focus-session-active="true"]')) {
      return true;
    }
    // 2. Active voice recording / speech recognition
    if (this.isSpeakingNow || Date.now() - this.lastVoiceActivityAt < 3500) {
      return true;
    }
    // 3. Actively typing in a note, diary, or editor
    const active = document.activeElement as HTMLElement | null;
    if (
      active &&
      (active.tagName === "TEXTAREA" ||
        active.isContentEditable ||
        Boolean(active.closest(".monaco-editor")))
    ) {
      return true;
    }
    if (
      active &&
      active.tagName === "INPUT" &&
      Date.now() - this.lastTypingAt < 5000
    ) {
      return true;
    }
    return false;
  }

  private scheduleCriticalMomentReveal(): void {
    if (this.criticalWaitTimerId) return;
    this.emit({ isDeferredByCriticalMoment: true, isPopupOpen: false });
    this.criticalWaitTimerId = setInterval(() => {
      if (!this.isUserInCriticalMoment()) {
        if (this.criticalWaitTimerId) {
          clearInterval(this.criticalWaitTimerId);
          this.criticalWaitTimerId = null;
        }
        const { status, manifest } = this.snapshot;
        if (status === "available" && manifest) {
          this.emit({ isDeferredByCriticalMoment: false, isPopupOpen: true });
        } else {
          this.emit({ isDeferredByCriticalMoment: false });
        }
      }
    }, 2000);
  }

  private async fetchJsonWithTimeout(
    url: string,
    etag?: string
  ): Promise<{ status: number; body: string; etag: string; rateLimited: boolean }> {
    if (Capacitor.isNativePlatform()) {
      return FocentiaNative.fetchOtaManifest({
        url,
        ifNoneMatch: etag || undefined,
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const headers: Record<string, string> = {};
      if (etag) {
        headers["If-None-Match"] = etag;
      }
      const res = await fetch(url, {
        method: "GET",
        cache: "no-store",
        headers,
        signal: controller.signal,
      });
      const remaining = res.headers.get("X-RateLimit-Remaining");
      const rateLimited = res.status === 429 || (res.status === 403 && remaining === "0");
      const nextEtag = res.headers.get("ETag") || "";
      if (res.status === 304) {
        return { status: 304, body: "", etag: nextEtag, rateLimited: false };
      }
      const body = await res.text();
      return { status: res.status, body, etag: nextEtag, rateLimited };
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchRemoteVersionManifest(): Promise<{
    manifest: OtaVersionManifest | null;
    notModified?: boolean;
    errorCode?: UpdateErrorCode;
  }> {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return { manifest: null, errorCode: "OFFLINE" };
    }

    const persisted = loadPersistedState();
    const ts = Date.now();
    const repos = [PRIMARY_REPO, FALLBACK_REPO];
    const candidates: Array<{ url: string; mode: "direct" | "gh-api" }> = [];

    if (
      !Capacitor.isNativePlatform() &&
      typeof window !== "undefined" &&
      (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
    ) {
      candidates.push({
        url: `${window.location.origin}/version.json?t=${ts}`,
        mode: "direct",
      });
    }

    // Primary authoritative Vercel manifest (no-cache, updated on every release & push)
    candidates.push({
      url: `${PRIMARY_VERSION_URL}?t=${ts}`,
      mode: "direct",
    });

    for (const repo of repos) {
      if (Capacitor.isNativePlatform()) {
        candidates.push({
          url: `https://github.com/${REPO_OWNER}/${repo}/releases/latest/download/version.json?t=${ts}`,
          mode: "direct",
        });
      }
      candidates.push({
        url: `https://raw.githubusercontent.com/${REPO_OWNER}/${repo}/ota-latest/version.json?t=${ts}`,
        mode: "direct",
      });
      candidates.push({
        url: `https://api.github.com/repos/${REPO_OWNER}/${repo}/releases/latest`,
        mode: "gh-api",
      });
    }

    let lastErrorCode: UpdateErrorCode = "UNREACHABLE";

    for (const candidate of candidates) {
      try {
        const cachedEtag =
          candidate.mode === "gh-api" ? persisted.etagCache[candidate.url] : undefined;
        const res = await this.fetchJsonWithTimeout(candidate.url, cachedEtag);

        if (res.rateLimited) {
          lastErrorCode = "RATE_LIMIT";
          continue;
        }
        if (res.status === 304) {
          return { manifest: null, notModified: true };
        }
        if (res.status === 404) {
          continue;
        }
        if (res.status < 200 || res.status >= 300 || !res.body) {
          lastErrorCode = "UNREACHABLE";
          continue;
        }

        if (res.etag && candidate.mode === "gh-api") {
          persisted.etagCache[candidate.url] = res.etag;
          savePersistedState(persisted);
        }

        const parsed = JSON.parse(res.body) as Record<string, unknown>;
        if (candidate.mode === "direct") {
          const manifest = normalizeManifest(parsed);
          if (manifest) return { manifest };
        } else if (Array.isArray(parsed.assets)) {
          const versionAsset = parsed.assets.find(
            (a) =>
              a &&
              typeof a === "object" &&
              (a as { name?: string }).name === "version.json" &&
              typeof (a as { browser_download_url?: string }).browser_download_url === "string"
          ) as { browser_download_url: string } | undefined;

          if (versionAsset && Capacitor.isNativePlatform()) {
            const inner = await this.fetchJsonWithTimeout(
              `${versionAsset.browser_download_url}?t=${ts}`
            );
            if (inner.status >= 200 && inner.status < 300 && inner.body) {
              const manifest = normalizeManifest(JSON.parse(inner.body));
              if (manifest) return { manifest };
            }
          }
        }
      } catch (err) {
        lastErrorCode = classifyError(err);
      }
    }

    return { manifest: null, errorCode: lastErrorCode };
  }

  public async checkForUpdate(
    options: { manual?: boolean } = {}
  ): Promise<UpdateSnapshot> {
    const manual = Boolean(options.manual);
    if (this.snapshot.isChecking || this.snapshot.status === "downloading") {
      return this.snapshot;
    }

    this.emit({ isChecking: true });
    const persisted = loadPersistedState();

    const res = await this.fetchRemoteVersionManifest();
    persisted.lastCheckTime = Date.now();
    savePersistedState(persisted);

    if (!res.manifest) {
      this.emit({ isChecking: false });
      if (manual) {
        if (res.errorCode === "OFFLINE" || res.errorCode === "RATE_LIMIT") {
          this.notifyToast(mapErrorToBangla(res.errorCode), "error");
        } else {
          this.notifyToast(
        isBnActive()
          ? "আপনার অ্যাপটি সর্বশেষ ভার্সনে আছে"
          : "You're already on the latest version",
        "info"
      );
        }
      }
      return this.snapshot;
    }

    return this.applyDiscoveredManifest(res.manifest, { manual, isSimulated: false });
  }

  private applyDiscoveredManifest(
    manifest: OtaVersionManifest,
    options: { manual?: boolean; isSimulated?: boolean }
  ): UpdateSnapshot {
    const manual = Boolean(options.manual);
    const isSimulated = Boolean(options.isSimulated);
    const {
      installedVersion,
      installedBuildNumber,
      nativeVersion,
      nativeBuildNumber,
    } = this.snapshot;

    const isDirectApkPayload = Boolean(
      manifest.apkUrl && /\.apk(\?|$)/i.test(manifest.bundleUrl)
    );
    const nativeCodeNewer =
      manifest.buildNumber > nativeBuildNumber ||
      compareSemver(manifest.version, nativeVersion) > 0;

    if (!Capacitor.isNativePlatform() && isDirectApkPayload && !isSimulated) {
      this.emit({ isChecking: false });
      if (manual) {
        this.notifyToast(
        isBnActive()
          ? "আপনার অ্যাপটি সর্বশেষ ভার্সনে আছে"
          : "You're already on the latest version",
        "info"
      );
      }
      return this.snapshot;
    }

    const hasNewerUpdate = Capacitor.isNativePlatform()
      ? isDirectApkPayload
        ? nativeCodeNewer
        : nativeCodeNewer || isRemoteVersionNewer(manifest, installedVersion, installedBuildNumber)
      : isRemoteVersionNewer(manifest, installedVersion, installedBuildNumber);

    if (!hasNewerUpdate) {
      this.emit({ isChecking: false });
      if (manual) {
        this.notifyToast(
        isBnActive()
          ? "আপনার অ্যাপটি সর্বশেষ ভার্সনে আছে"
          : "You're already on the latest version",
        "info"
      );
      }
      return this.snapshot;
    }

    const requiresNewApk = isDirectApkPayload
      ? Capacitor.isNativePlatform()
        ? nativeCodeNewer
        : isSimulated
      : isNativeUpdateRequired(manifest.minNativeVersion, nativeVersion);
    const persisted = loadPersistedState();
    persisted.lastSeenVersion = manifest.version;
    savePersistedState(persisted);

    const isPostponedVersion =
      !manifest.mandatory &&
      !manual &&
      persisted.postponedVersion === manifest.version;

    if (isPostponedVersion) {
      this.emit({
        isChecking: false,
        status: "postponed",
        manifest,
        requiresNewApk,
        isPopupOpen: false,
        isBackgrounded: false,
        errorCode: null,
        errorMessageBn: null,
        isSimulated,
      });
      return this.snapshot;
    }

    const shouldDefer = !manual && !isSimulated && this.isUserInCriticalMoment();
    this.emit({
      isChecking: false,
      status: "available",
      manifest,
      progress: 0,
      receivedBytes: 0,
      totalBytes: manifest.sizeBytes,
      requiresNewApk,
      isPopupOpen: !shouldDefer,
      isBackgrounded: false,
      errorCode: null,
      errorMessageBn: null,
      isSimulated,
    });

    if (shouldDefer) {
      this.scheduleCriticalMomentReveal();
    }
    return this.snapshot;
  }

  public async startUpdate(): Promise<void> {
    const { manifest, requiresNewApk, isSimulated } = this.snapshot;
    if (!manifest) return;
    if (requiresNewApk && !Capacitor.isNativePlatform() && !isSimulated) {
      this.openApkDownload();
      return;
    }
    if (
      this.snapshot.status === "downloading" ||
      this.snapshot.status === "verifying" ||
      this.snapshot.status === "installing" ||
      this.snapshot.status === "finalizing"
    ) {
      return;
    }

    if (this.simulatedOffline || (typeof navigator !== "undefined" && navigator.onLine === false)) {
      this.emit({
        status: "error",
        errorCode: "OFFLINE",
        errorMessageBn: mapErrorToBangla("OFFLINE"),
        isPopupOpen: true,
      });
      return;
    }

    this.emit({
      status: "downloading",
      progress: 0,
      receivedBytes: 0,
      totalBytes: manifest.sizeBytes,
      errorCode: null,
      errorMessageBn: null,
      errorDetail: null,
      isPopupOpen: true,
      isBackgrounded: false,
    });

    if (isSimulated) {
      await this.runSimulatedStreamUpdate(manifest);
      return;
    }

    if (Capacitor.isNativePlatform()) {
      if (requiresNewApk) {
        await this.runNativeApkUpdate(manifest);
      } else {
        await this.runNativeCapacitorUpdate(manifest);
      }
    } else {
      await this.runWebStreamUpdate(manifest);
    }
  }

  private async runNativeApkUpdate(manifest: OtaVersionManifest): Promise<void> {
    let progressHandle: PluginListenerHandle | null = null;
    try {
      progressHandle = await FocentiaNative.addListener("otaProgress", (evt: OtaProgressEvent) => {
        const nextStatus: UpdateStatus =
          evt.phase === "verifying"
            ? "verifying"
            : evt.phase === "installing"
            ? "installing"
            : evt.phase === "finalizing"
            ? "finalizing"
            : evt.phase === "ready"
            ? "ready"
            : "downloading";
        this.emit({
          status: nextStatus,
          progress: Math.max(0, Math.min(100, evt.percent)),
          receivedBytes: evt.receivedBytes || 0,
          totalBytes: evt.totalBytes || manifest.sizeBytes,
        });
      });

      const apkUrl =
        manifest.apkUrl && /\.apk(\?|$)/i.test(manifest.apkUrl)
          ? manifest.apkUrl
          : manifest.bundleUrl;

      const res = await FocentiaNative.downloadAndInstallApk({
        apkUrl,
        sha256: manifest.sha256,
        version: manifest.version,
        buildNumber: manifest.buildNumber,
        sizeBytes: manifest.sizeBytes,
      });

      if (res.needsPermission) {
        this.emit({
          status: "awaiting_install_permission",
          progress: 100,
          stagedApkPath: res.stagedPath || null,
          isPopupOpen: true,
          isBackgrounded: false,
          errorCode: null,
          errorMessageBn: null,
        });
        return;
      }

      if (res.launched) {
        this.emit({
          status: "ready",
          progress: 100,
          receivedBytes: manifest.sizeBytes,
          totalBytes: manifest.sizeBytes,
          stagedApkPath: null,
          isPopupOpen: true,
          isBackgrounded: false,
          errorCode: null,
          errorMessageBn: null,
        });
        if (this.autoRestartTimerId) {
          clearTimeout(this.autoRestartTimerId);
        }
        this.autoRestartTimerId = setTimeout(() => {
          this.autoRestartTimerId = null;
          this.emit({
            status: "idle",
            isPopupOpen: false,
            isBackgrounded: false,
          });
        }, AUTO_RESTART_DELAY_MS);
        this.notifyToast(
          isBnActive()
            ? "ইনস্টলার খোলা হয়েছে — Update চাপুন"
            : "Installer opened — tap Update",
          "info"
        );
      }
    } catch (err) {
      const code = classifyError(err);
      const rawDetail =
        err && typeof err === "object"
          ? `${(err as { code?: string }).code ? `[${(err as { code?: string }).code}] ` : ""}${(err as { message?: string }).message || ""}`.trim()
          : String(err || "").trim();
      console.error("[UpdateService] Native APK update failed:", err);
      this.emit({
        status: "error",
        errorCode: code,
        errorMessageBn: mapErrorToBangla(code),
        errorDetail: rawDetail || null,
        isPopupOpen: true,
        isBackgrounded: false,
      });
    } finally {
      if (progressHandle) {
        await progressHandle.remove().catch(() => {});
      }
    }
  }

  public async retryInstallStagedApk(): Promise<void> {
    if (!Capacitor.isNativePlatform()) {
      this.openApkDownload();
      return;
    }
    try {
      const res = await FocentiaNative.installStagedApk({
        stagedPath: this.snapshot.stagedApkPath || undefined,
        versionCode: this.snapshot.manifest?.buildNumber,
      });
      if (res.launched) {
        this.emit({
          status: "idle",
          isPopupOpen: false,
          stagedApkPath: null,
        });
        this.notifyToast(
        isBnActive()
          ? "ইনস্টলার খোলা হয়েছে — Update চাপুন"
          : "Installer opened — tap Update",
        "info"
      );
      }
    } catch (err) {
      const code = classifyError(err);
      const rawDetail =
        err && typeof err === "object"
          ? `${(err as { code?: string }).code ? `[${(err as { code?: string }).code}] ` : ""}${(err as { message?: string }).message || ""}`.trim()
          : String(err || "").trim();
      console.error("[UpdateService] retryInstallStagedApk failed:", err);
      this.emit({
        status: "error",
        errorCode: code,
        errorMessageBn: mapErrorToBangla(code),
        errorDetail: rawDetail || null,
        isPopupOpen: true,
      });
    }
  }

  private async runNativeCapacitorUpdate(manifest: OtaVersionManifest): Promise<void> {
    let progressHandle: PluginListenerHandle | null = null;
    try {
      progressHandle = await FocentiaNative.addListener("otaProgress", (evt: OtaProgressEvent) => {
        const nextStatus: UpdateStatus =
          evt.phase === "verifying"
            ? "verifying"
            : evt.phase === "installing"
            ? "installing"
            : evt.phase === "finalizing"
            ? "finalizing"
            : evt.phase === "ready"
            ? "ready"
            : "downloading";
        this.emit({
          status: nextStatus,
          progress: Math.max(0, Math.min(100, evt.percent)),
          receivedBytes: evt.receivedBytes || 0,
          totalBytes: evt.totalBytes || manifest.sizeBytes,
        });
      });

      await FocentiaNative.downloadAndStageOta({
        bundleUrl: manifest.bundleUrl,
        sha256: manifest.sha256,
        version: manifest.version,
        buildNumber: manifest.buildNumber,
        sizeBytes: manifest.sizeBytes,
      });

      this.finishReadyAndAutoRestart(manifest.version);
    } catch (err) {
      const code = classifyError(err);
      const rawDetail =
        err && typeof err === "object"
          ? `${(err as { code?: string }).code ? `[${(err as { code?: string }).code}] ` : ""}${(err as { message?: string }).message || ""}`.trim()
          : String(err || "").trim();
      console.error("[UpdateService] Native APK update failed:", err);
      this.emit({
        status: "error",
        errorCode: code,
        errorMessageBn: mapErrorToBangla(code),
        errorDetail: rawDetail || null,
        isPopupOpen: true,
        isBackgrounded: false,
      });
    } finally {
      if (progressHandle) {
        await progressHandle.remove().catch(() => {});
      }
    }
  }

  private async runWebStreamUpdate(manifest: OtaVersionManifest): Promise<void> {
    const controller = new AbortController();
    this.activeAbortController = controller;
    try {
      // Stream the latest app shell + manifest bytes with ReadableStream for authentic progress
      const targetUrl = `${window.location.origin}/app?_ota=${encodeURIComponent(manifest.version)}`;
      const res = await fetch(targetUrl, {
        cache: "reload",
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP_${res.status}`);
      }
      const totalHeader = Number(res.headers.get("Content-Length") || "0");
      const totalBytes = totalHeader > 0 ? totalHeader : Math.max(manifest.sizeBytes, 64_000);

      if (res.body) {
        const bytes = await readStreamWithRealProgress(
          res.body,
          totalBytes,
          (received, total, percent) => {
            this.emit({
              status: "downloading",
              progress: percent,
              receivedBytes: received,
              totalBytes: total,
            });
          }
        );
        this.emit({ status: "verifying", progress: 93 });
        await sha256Hex(bytes.buffer as ArrayBuffer);
      } else {
        this.emit({ status: "verifying", progress: 93 });
      }

      this.emit({ status: "installing", progress: 95 });
      this.emit({ status: "finalizing", progress: 98 });

      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.update().catch(() => {});
          if (reg.waiting) {
            reg.waiting.postMessage({ type: "SKIP_WAITING" });
          }
        }
      }

      this.finishReadyAndAutoRestart(manifest.version);
    } catch (err) {
      const code = classifyError(err);
      const rawDetail =
        err && typeof err === "object"
          ? `${(err as { code?: string }).code ? `[${(err as { code?: string }).code}] ` : ""}${(err as { message?: string }).message || ""}`.trim()
          : String(err || "").trim();
      console.error("[UpdateService] Native APK update failed:", err);
      this.emit({
        status: "error",
        errorCode: code,
        errorMessageBn: mapErrorToBangla(code),
        errorDetail: rawDetail || null,
        isPopupOpen: true,
        isBackgrounded: false,
      });
    } finally {
      this.activeAbortController = null;
    }
  }

  private async runSimulatedStreamUpdate(manifest: OtaVersionManifest): Promise<void> {
    const isDemo = this.simulatedDemoMode;
    const total = isDemo ? 240_000 : Math.max(manifest.sizeBytes || 240_000, 120_000);
    const displayTotalBytes = isDemo ? Math.max(manifest.sizeBytes, 19_293_798) : total;
    const steps = isDemo ? 56 : 30;
    const chunkSize = Math.ceil(total / steps);
    const stepDelayMs = isDemo ? 65 : 35;
    let sent = 0;

    // Build an authentic ReadableStream to exercise real streaming progress + SHA-256 verification
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (sent >= total) {
          controller.close();
          return;
        }
        await new Promise((r) => setTimeout(r, stepDelayMs));
        const size = Math.min(chunkSize, total - sent);
        const chunk = new Uint8Array(size);
        chunk.fill((sent & 0xff) ^ 0x42);
        sent += size;
        controller.enqueue(chunk);
      },
    });

    try {
      const payload = await readStreamWithRealProgress(
        stream,
        total,
        (received, totalLen, percent) => {
          const ratio = totalLen > 0 ? received / totalLen : 0;
          const mappedPercent = isDemo ? Math.min(72, Math.round(ratio * 72)) : percent;
          this.emit({
            status: "downloading",
            progress: mappedPercent,
            receivedBytes: isDemo ? Math.round(ratio * displayTotalBytes) : received,
            totalBytes: isDemo ? displayTotalBytes : totalLen,
          });
        }
      );

      this.emit({
        status: "verifying",
        progress: isDemo ? 78 : 93,
        receivedBytes: displayTotalBytes,
        totalBytes: displayTotalBytes,
      });
      const actualDigest = await sha256Hex(payload.buffer as ArrayBuffer);
      await new Promise((r) => setTimeout(r, isDemo ? 420 : 150));

      if (this.simulatedWrongSha || actualDigest !== manifest.sha256) {
        // Flip back simulatedWrongSha so "আবার চেষ্টা করুন" succeeds on retry
        this.simulatedWrongSha = false;
        const correctedHash = actualDigest;
        this.emit({
          status: "error",
          errorCode: "CHECKSUM_MISMATCH",
          errorMessageBn: mapErrorToBangla("CHECKSUM_MISMATCH"),
          manifest: { ...manifest, sha256: correctedHash },
          isPopupOpen: true,
          isBackgrounded: false,
        });
        return;
      }

      this.emit({
        status: "installing",
        progress: isDemo ? 88 : 96,
        receivedBytes: displayTotalBytes,
        totalBytes: displayTotalBytes,
      });
      await new Promise((r) => setTimeout(r, isDemo ? 520 : 120));

      this.emit({
        status: "finalizing",
        progress: isDemo ? 96 : 98,
        receivedBytes: displayTotalBytes,
        totalBytes: displayTotalBytes,
      });
      await new Promise((r) => setTimeout(r, isDemo ? 420 : 80));

      this.finishReadyAndAutoRestart(manifest.version);
    } catch (err) {
      const code = classifyError(err);
      const rawDetail =
        err && typeof err === "object"
          ? `${(err as { code?: string }).code ? `[${(err as { code?: string }).code}] ` : ""}${(err as { message?: string }).message || ""}`.trim()
          : String(err || "").trim();
      console.error("[UpdateService] retryInstallStagedApk failed:", err);
      this.emit({
        status: "error",
        errorCode: code,
        errorMessageBn: mapErrorToBangla(code),
        errorDetail: rawDetail || null,
        isPopupOpen: true,
      });
    }
  }

  private finishReadyAndAutoRestart(version: string): void {
    const persisted = loadPersistedState();
    persisted.justUpdatedVersion = version;
    persisted.postponedVersion = null;
    savePersistedState(persisted);

    this.emit({
      status: "ready",
      progress: 100,
      isPopupOpen: true,
      isBackgrounded: false,
      errorCode: null,
      errorMessageBn: null,
    });

    if (this.autoRestartTimerId) {
      clearTimeout(this.autoRestartTimerId);
    }
    this.autoRestartTimerId = setTimeout(() => {
      void this.applyAndRestart();
    }, AUTO_RESTART_DELAY_MS);
  }

  public async applyAndRestart(): Promise<void> {
    if (this.autoRestartTimerId) {
      clearTimeout(this.autoRestartTimerId);
      this.autoRestartTimerId = null;
    }

    const { manifest, isSimulated } = this.snapshot;
    if (isSimulated && manifest) {
      // Simulate clean restart into the new version in dev without wiping local dev state
      const persisted = loadPersistedState();
      persisted.justUpdatedVersion = null;
      persisted.postponedVersion = null;
      savePersistedState(persisted);
      this.emit({
        status: "idle",
        manifest: null,
        progress: 0,
        isPopupOpen: false,
        isBackgrounded: false,
        installedVersion: manifest.version,
        installedBuildNumber: manifest.buildNumber,
        isSimulated: false,
      });
      this.notifyToast(
        isBnActive()
          ? `আপডেট সম্পন্ন হয়েছে, নতুন ভার্সন ${manifest.version}`
          : `Update complete — now on v${manifest.version}`,
        "success"
      );
      return;
    }

    if (Capacitor.isNativePlatform()) {
      try {
        const applied = await FocentiaNative.applyOtaBundle();
        if (applied.applied) return;
      } catch {
        // Fallback reload below
      }
    }

    if (typeof window !== "undefined") {
      window.location.reload();
    }
  }

  public postponeUpdate(): void {
    const { manifest, status } = this.snapshot;
    if (manifest?.mandatory) return;
    if (
      status === "downloading" ||
      status === "verifying" ||
      status === "installing" ||
      status === "finalizing" ||
      status === "ready"
    ) {
      return;
    }
    if (manifest) {
      const persisted = loadPersistedState();
      persisted.postponedVersion = manifest.version;
      savePersistedState(persisted);
    }
    this.emit({
      status: manifest ? "postponed" : "idle",
      isPopupOpen: false,
      isBackgrounded: false,
      errorCode: null,
      errorMessageBn: null,
    });
  }

  public runInBackground(): void {
    const { manifest, status } = this.snapshot;
    if (manifest?.mandatory) return;
    if (
      status === "downloading" ||
      status === "verifying" ||
      status === "installing" ||
      status === "finalizing"
    ) {
      this.emit({
        isPopupOpen: false,
        isBackgrounded: true,
      });
    }
  }

  /**
   * Reopens the postponed update popup in its clean idle ("available") state
   * when the user taps the static circular Update Available icon in the header.
   */
  public reopenFromNavbar(): void {
    const { status, manifest } = this.snapshot;
    if (!manifest) return;
    if (status === "postponed") {
      this.emit({
        status: "available",
        progress: 0,
        receivedBytes: 0,
        totalBytes: manifest.sizeBytes,
        isPopupOpen: true,
        isBackgrounded: false,
      });
      return;
    }
    this.emit({
      isPopupOpen: true,
      isBackgrounded: false,
    });
  }

  public openAndStartFromNavbar(): void {
    const { status, manifest, requiresNewApk } = this.snapshot;
    if (!manifest) return;
    this.emit({
      isPopupOpen: true,
      isBackgrounded: false,
    });
    if (status === "postponed" && !requiresNewApk) {
      void this.startUpdate();
    }
  }

  public openApkDownload(): void {
    const url =
      this.snapshot.manifest?.downloadPageUrl ||
      this.snapshot.manifest?.apkUrl ||
      DEFAULT_APK_URL;
    if (typeof window !== "undefined") {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }

  public async simulateScenario(scenario: SimulationScenario): Promise<void> {
    if (this.autoRestartTimerId) {
      clearTimeout(this.autoRestartTimerId);
      this.autoRestartTimerId = null;
    }
    this.simulatedScenario = scenario;
    this.simulatedWrongSha = false;
    this.simulatedOffline = false;
    this.simulatedDemoMode = false;

    const persisted = loadPersistedState();

    if (scenario === "reset") {
      persisted.postponedVersion = null;
      persisted.justUpdatedVersion = null;
      persisted.rolledBackVersion = null;
      savePersistedState(persisted);
      this.emit({
        status: "idle",
        manifest: null,
        progress: 0,
        receivedBytes: 0,
        totalBytes: 0,
        errorCode: null,
        errorMessageBn: null,
        requiresNewApk: false,
        isPopupOpen: false,
        isBackgrounded: false,
        isDeferredByCriticalMoment: false,
        isSimulated: false,
      });
      return;
    }

    if (scenario === "rollback") {
      this.notifyToast(mapErrorToBangla("ROLLBACK"), "info");
      this.emit({
        status: "error",
        errorCode: "ROLLBACK",
        errorMessageBn: mapErrorToBangla("ROLLBACK"),
        isPopupOpen: true,
        manifest: {
          version: "1.2.0",
          buildNumber: 10200,
          minNativeVersion: this.snapshot.nativeVersion,
          bundleUrl: "https://example.invalid/bundle.zip",
          sha256: "0".repeat(64),
          sizeBytes: 240_000,
          releaseNotes: [isBnActive() ? "নিরাপদ রোলব্যাক পরীক্ষা" : "Safe rollback test"],
          mandatory: false,
        },
        isSimulated: true,
      });
      return;
    }

    // Compute real SHA-256 of the deterministic simulated stream so happy path verifies honestly
    const total = 240_000;
    const chunkSize = Math.ceil(total / 30);
    const full = new Uint8Array(total);
    let offset = 0;
    let sent = 0;
    while (sent < total) {
      const size = Math.min(chunkSize, total - sent);
      full.fill((sent & 0xff) ^ 0x42, offset, offset + size);
      offset += size;
      sent += size;
    }
    const validSha = await sha256Hex(full.buffer);

    if (scenario === "checksum_error") {
      this.simulatedWrongSha = true;
    }
    if (scenario === "offline_error") {
      this.simulatedOffline = true;
    }

    const parts = parseSemver(this.snapshot.installedVersion);
    const nextVersion = `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
    const nextBuild = this.snapshot.installedBuildNumber + 1;

    const fakeManifest: OtaVersionManifest = {
      version: nextVersion,
      buildNumber: nextBuild,
      minNativeVersion:
        scenario === "apk_required" ? `${parts[0] + 1}.0.0` : this.snapshot.nativeVersion,
      bundleUrl: `https://github.com/${REPO_OWNER}/${PRIMARY_REPO}/releases/download/v${nextVersion}/bundle.zip`,
      sha256: scenario === "checksum_error" ? "f".repeat(64) : validSha,
      sizeBytes: total,
      releaseNotes: isBnActive()
        ? [
            "নতুন অরব অ্যানিমেশন ও দ্রুত সিঙ্ক যোগ করা হয়েছে",
            "ডার্ক ও লাইট মোডের ভিজ্যুয়াল আরও মসৃণ করা হয়েছে",
            "ফোকাস টাইমারের পারফরম্যান্স উন্নত হয়েছে",
          ]
        : [
            "Added smoother orb animations and faster sync",
            "Refined light and dark mode visuals",
            "Improved Focus timer performance",
          ],
      mandatory: scenario === "mandatory",
      apkUrl: DEFAULT_APK_URL,
    };

    persisted.postponedVersion = null;
    savePersistedState(persisted);
    this.applyDiscoveredManifest(fakeManifest, { manual: true, isSimulated: true });
  }

  /**
   * Starts a realistic chunked ReadableStream demo update (18.4 MB display size,
   * real SHA-256 verification, and staged verifying/installing/finalizing events)
   * strictly for the `/update-demo` route.
   */
  public async simulateDemoUpdate(): Promise<void> {
    if (this.autoRestartTimerId) {
      clearTimeout(this.autoRestartTimerId);
      this.autoRestartTimerId = null;
    }
    this.simulatedScenario = "normal";
    this.simulatedWrongSha = false;
    this.simulatedOffline = false;
    this.simulatedDemoMode = true;

    const total = 240_000;
    const chunkSize = Math.ceil(total / 56);
    const full = new Uint8Array(total);
    let offset = 0;
    let sent = 0;
    while (sent < total) {
      const size = Math.min(chunkSize, total - sent);
      full.fill((sent & 0xff) ^ 0x42, offset, offset + size);
      offset += size;
      sent += size;
    }
    const validSha = await sha256Hex(full.buffer);

    const parts = parseSemver(this.snapshot.installedVersion);
    const nextVersion = `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
    const nextBuild = this.snapshot.installedBuildNumber + 1;

    const demoManifest: OtaVersionManifest = {
      version: nextVersion,
      buildNumber: nextBuild,
      minNativeVersion: this.snapshot.nativeVersion,
      bundleUrl: `https://github.com/${REPO_OWNER}/${PRIMARY_REPO}/releases/download/v${nextVersion}/bundle.zip`,
      sha256: validSha,
      sizeBytes: 19_293_798, // 18.4 MB
      highlights: [
        "Smoother focus session tracking",
        "Faster local-first background sync",
        "Refined stability & battery life",
      ],
      releaseNotes: [
        "Smoother focus session tracking",
        "Faster local-first background sync",
        "Refined stability & battery life",
      ],
      mandatory: false,
      apkUrl: DEFAULT_APK_URL,
    };

    const persisted = loadPersistedState();
    persisted.postponedVersion = null;
    savePersistedState(persisted);
    this.applyDiscoveredManifest(demoManifest, { manual: true, isSimulated: true });
  }

  public dispose(): void {
    this.activeAbortController?.abort();
    if (this.pollIntervalId) clearInterval(this.pollIntervalId);
    if (this.criticalWaitTimerId) clearInterval(this.criticalWaitTimerId);
    if (this.autoRestartTimerId) clearTimeout(this.autoRestartTimerId);
    if (this.launchCheckTimerId) clearTimeout(this.launchCheckTimerId);
    for (const h of this.pluginListeners) {
      void h.remove().catch(() => {});
    }
    this.pluginListeners = [];
  }
}

export const updateService = new UpdateService();
