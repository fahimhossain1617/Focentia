/**
 * Onboarding Storage Service
 * Handles persistent device-level onboarding completion, pending profile (name/DOB),
 * and explicit guest-session state without leaking between accounts or resetting on logout.
 */

import { isNativePlatform } from "../lib/backendUrl";

export interface OnboardingState {
  onboardingCompleted: boolean;
  onboardingCompletedAt?: string | null;
  preferredLanguage: "en" | "bn";
  preferredTheme: "dark" | "light" | "system";
  accountMode: "guest" | "authenticated";
  productTourCompleted: boolean;
  userName?: string;
  dob?: string;
}

export interface PendingOnboardingProfile {
  name?: string;
  dob?: string; // YYYY-MM-DD
}

const STORAGE_KEY = "focusforge_onboarding_state";
const LEGACY_COMPLETED_KEY = "focusforge_onboarding_completed";
const GUEST_COMPLETED_KEY = "focusforge_onboarding_guest_completed";
export const ONBOARDING_COMPLETED_KEY = "focentia_onboarding_completed_v1";
export const PENDING_PROFILE_KEY = "focentia_pending_profile_v1";
export const GUEST_ACTIVE_KEY = "focentia_guest_active_v1";

function hasActiveSupabaseTokenInStorage(): boolean {
  if (typeof window === "undefined") return false;
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith("sb-") && k.endsWith("-auth-token")) {
        const val = localStorage.getItem(k);
        if (val && val.length > 20 && !val.includes('"access_token":""')) {
          return true;
        }
      }
    }
  } catch {}
  return false;
}

function hasNonEmptyAppData(raw: string | null): boolean {
  if (!raw || raw.length <= 2) return false;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return false;
    const arrayKeys = [
      "tasks",
      "notes",
      "mindItems",
      "timeBlocks",
      "focusSessions",
      "diaryTopics",
      "learningFolders",
      "learningLogs",
      "routineTemplates",
      "dailyBig3History",
    ];
    return arrayKeys.some((k) => Array.isArray(parsed[k]) && (parsed[k] as unknown[]).length > 0);
  } catch {
    return false;
  }
}

function hasExistingLocalAppDataSync(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (hasActiveSupabaseTokenInStorage()) return true;

    const rememberedRaw = localStorage.getItem("focusforge_remembered_accounts");
    if (rememberedRaw) {
      const parsed = JSON.parse(rememberedRaw);
      if (Array.isArray(parsed) && parsed.length > 0) return true;
    }

    if (localStorage.getItem(GUEST_ACTIVE_KEY) === "true") return true;

    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (k === "focusforge_data" || k === "focusforge_data_guest") {
        if (hasNonEmptyAppData(localStorage.getItem(k))) return true;
      } else if (k.startsWith("focusforge_data_")) {
        const v = localStorage.getItem(k);
        if (v && v.length > 2) return true;
      }
    }
  } catch {}
  return false;
}

async function hasExistingIndexedDbDataAsync(): Promise<boolean> {
  if (typeof window === "undefined" || !window.indexedDB) return false;
  try {
    const inspectLegacyDb = (): Promise<boolean> =>
      new Promise((resolve) => {
        try {
          const req = window.indexedDB.open("focusforge_db");
          req.onerror = () => resolve(false);
          req.onsuccess = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains("app_state")) {
              db.close();
              resolve(false);
              return;
            }
            const tx = db.transaction("app_state", "readonly");
            const store = tx.objectStore("app_state");
            const keysReq = store.getAllKeys();
            keysReq.onsuccess = () => {
              const keys = (keysReq.result || []) as string[];
              // Any authenticated user state_<uuid> key means existing user data
              if (keys.some((k) => typeof k === "string" && k.startsWith("state_") && k !== "state_guest")) {
                db.close();
                resolve(true);
                return;
              }
              const valReq = store.getAll();
              valReq.onsuccess = () => {
                const rows = valReq.result || [];
                const hasRealData = rows.some((row) =>
                  row && typeof row === "object" && hasNonEmptyAppData(JSON.stringify(row))
                );
                db.close();
                resolve(hasRealData);
              };
              valReq.onerror = () => {
                db.close();
                resolve(false);
              };
            };
            keysReq.onerror = () => {
              db.close();
              resolve(false);
            };
          };
        } catch {
          resolve(false);
        }
      });

    const inspectDexieDb = (): Promise<boolean> =>
      new Promise((resolve) => {
        try {
          const req = window.indexedDB.open("focusforge_local_v3");
          req.onerror = () => resolve(false);
          req.onsuccess = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains("app_state")) {
              db.close();
              resolve(false);
              return;
            }
            const tx = db.transaction("app_state", "readonly");
            const allReq = tx.objectStore("app_state").getAll();
            allReq.onsuccess = () => {
              const rows = (allReq.result || []) as Array<Record<string, unknown>>;
              const hasRealData = rows.some((row) => {
                if (!row || typeof row !== "object") return false;
                if (row.userId && row.userId !== "guest" && !String(row.userId).startsWith("guest_")) {
                  return true;
                }
                const inner = row.data || row;
                return hasNonEmptyAppData(JSON.stringify(inner));
              });
              db.close();
              resolve(hasRealData);
            };
            allReq.onerror = () => {
              db.close();
              resolve(false);
            };
          };
        } catch {
          resolve(false);
        }
      });

    const [hasLegacyIdb, hasDexieIdb] = await Promise.all([
      inspectLegacyDb(),
      inspectDexieDb(),
    ]);
    return hasLegacyIdb || hasDexieIdb;
  } catch {
    return false;
  }
}

export const onboardingStorage = {
  /**
   * Synchronous check for whether onboarding has already been completed on this device/browser.
   */
  isOnboardingCompletedSync(): boolean {
    if (typeof window === "undefined") return false;
    try {
      if (localStorage.getItem(ONBOARDING_COMPLETED_KEY) === "true") return true;
      if (localStorage.getItem(LEGACY_COMPLETED_KEY) === "true") return true;
      if (localStorage.getItem(GUEST_COMPLETED_KEY) === "true") return true;
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<OnboardingState>;
        if (parsed?.onboardingCompleted) return true;
      }
      if (hasExistingLocalAppDataSync()) return true;
    } catch {}
    return false;
  },

  /**
   * Authoritative async check for boot gating:
   * - Respects Android native noBackupFilesDir flag (reset on uninstall+reinstall)
   * - Never forces existing users with an active session or local data through onboarding
   */
  async resolveOnboardingCompletedAsync(): Promise<boolean> {
    if (typeof window === "undefined") return false;

    if (isNativePlatform()) {
      try {
        const { FocentiaNative } = await import("../plugins/focentia-native");
        const fn = (FocentiaNative as unknown as {
          getOnboardingCompleted?: () => Promise<{ completed: boolean; isFreshInstall?: boolean }>;
        }).getOnboardingCompleted;
        if (typeof fn === "function") {
          const nativeRes = await fn();
          if (nativeRes?.completed) {
            this.markCompleted("authenticated");
            return true;
          }
          // Fresh install (or uninstall + reinstall) with no active session:
          // Clear any backed-up localStorage flag so onboarding shows again after reinstall.
          if (nativeRes?.isFreshInstall && !hasActiveSupabaseTokenInStorage()) {
            try {
              localStorage.removeItem(ONBOARDING_COMPLETED_KEY);
              localStorage.removeItem(LEGACY_COMPLETED_KEY);
              localStorage.removeItem(GUEST_COMPLETED_KEY);
              localStorage.removeItem(STORAGE_KEY);
              localStorage.removeItem(GUEST_ACTIVE_KEY);
            } catch {}
            return false;
          }
        }
      } catch {}
    }

    if (this.isOnboardingCompletedSync()) {
      this.markCompleted();
      return true;
    }

    const hasIdb = await hasExistingIndexedDbDataAsync();
    if (hasIdb) {
      this.markCompleted();
      return true;
    }

    return false;
  },

  /**
   * Marks onboarding permanently completed on this installation/browser.
   * Logout never clears this flag.
   */
  markCompleted(accountMode?: "guest" | "authenticated"): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(ONBOARDING_COMPLETED_KEY, "true");
      localStorage.setItem(LEGACY_COMPLETED_KEY, "true");
      localStorage.setItem(GUEST_COMPLETED_KEY, "true");
      this.saveLocalState({
        onboardingCompleted: true,
        onboardingCompletedAt: new Date().toISOString(),
        productTourCompleted: true,
        ...(accountMode ? { accountMode } : {}),
      });
    } catch {}

    if (isNativePlatform()) {
      import("../plugins/focentia-native")
        .then(({ FocentiaNative }) => {
          const fn = (FocentiaNative as unknown as {
            setOnboardingCompleted?: (opts: { completed: boolean }) => Promise<unknown>;
          }).setOnboardingCompleted;
          if (typeof fn === "function") {
            void fn({ completed: true });
          }
        })
        .catch(() => {});
    }
  },

  savePendingProfile(profile: PendingOnboardingProfile): void {
    if (typeof window === "undefined") return;
    try {
      const existing = this.getPendingProfile() || {};
      const next: PendingOnboardingProfile = {
        name: profile.name?.trim() || existing.name,
        dob: profile.dob || existing.dob,
      };
      localStorage.setItem(PENDING_PROFILE_KEY, JSON.stringify(next));
      if (next.name) {
        sessionStorage.setItem("focusforge_pending_name", next.name);
      }
      if (next.dob) {
        sessionStorage.setItem("focusforge_pending_dob", next.dob);
      }
      this.saveLocalState({
        ...(next.name ? { userName: next.name } : {}),
        ...(next.dob ? { dob: next.dob } : {}),
      });
    } catch {}
  },

  getPendingProfile(): PendingOnboardingProfile | null {
    if (typeof window === "undefined") return null;
    try {
      const raw = localStorage.getItem(PENDING_PROFILE_KEY);
      if (raw) {
        return JSON.parse(raw) as PendingOnboardingProfile;
      }
      const sName = sessionStorage.getItem("focusforge_pending_name") || undefined;
      const sDob = sessionStorage.getItem("focusforge_pending_dob") || undefined;
      if (sName || sDob) return { name: sName, dob: sDob };
    } catch {}
    return null;
  },

  clearPendingProfile(): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.removeItem(PENDING_PROFILE_KEY);
      sessionStorage.removeItem("focusforge_pending_name");
      sessionStorage.removeItem("focusforge_pending_dob");
    } catch {}
  },

  isGuestSessionActive(): boolean {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem(GUEST_ACTIVE_KEY) === "true";
    } catch {
      return false;
    }
  },

  setGuestSessionActive(active: boolean): void {
    if (typeof window === "undefined") return;
    try {
      if (active) {
        localStorage.setItem(GUEST_ACTIVE_KEY, "true");
      } else {
        localStorage.removeItem(GUEST_ACTIVE_KEY);
      }
    } catch {}
  },

  /**
   * Retrieves local onboarding state from localStorage.
   */
  getLocalState(): OnboardingState | null {
    if (typeof window === "undefined") return null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return JSON.parse(raw);
      }
      const legacyCompleted =
        localStorage.getItem(ONBOARDING_COMPLETED_KEY) ||
        localStorage.getItem(GUEST_COMPLETED_KEY) ||
        localStorage.getItem(LEGACY_COMPLETED_KEY);
      if (legacyCompleted === "true") {
        return {
          onboardingCompleted: true,
          preferredLanguage: "en",
          preferredTheme: "light",
          accountMode: "guest",
          productTourCompleted: true,
        };
      }
      return null;
    } catch {
      return null;
    }
  },

  /**
   * Persists local onboarding state to localStorage.
   */
  saveLocalState(state: Partial<OnboardingState>): void {
    if (typeof window === "undefined") return;
    try {
      const currentRaw = localStorage.getItem(STORAGE_KEY);
      const current: OnboardingState = currentRaw
        ? JSON.parse(currentRaw)
        : {
            onboardingCompleted: false,
            onboardingCompletedAt: null,
            preferredLanguage: "en",
            preferredTheme: "light",
            accountMode: "guest",
            productTourCompleted: false,
          };
      const merged: OnboardingState = {
        ...current,
        ...state,
        onboardingCompleted: state.onboardingCompleted ?? current.onboardingCompleted,
        productTourCompleted: state.productTourCompleted ?? current.productTourCompleted,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      if (merged.onboardingCompleted) {
        localStorage.setItem(ONBOARDING_COMPLETED_KEY, "true");
        localStorage.setItem(GUEST_COMPLETED_KEY, "true");
        localStorage.setItem(LEGACY_COMPLETED_KEY, "true");
      }
    } catch (e) {
      console.warn("[onboardingStorage] Failed to save local state:", e);
    }
  },

  /**
   * Clears local onboarding state (explicit debug reset only).
   */
  clearLocalState(): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(GUEST_COMPLETED_KEY);
      localStorage.removeItem(LEGACY_COMPLETED_KEY);
      localStorage.removeItem(ONBOARDING_COMPLETED_KEY);
    } catch {}

    if (isNativePlatform()) {
      import("../plugins/focentia-native")
        .then(({ FocentiaNative }) => {
          const fn = (FocentiaNative as unknown as {
            setOnboardingCompleted?: (opts: { completed: boolean }) => Promise<unknown>;
          }).setOnboardingCompleted;
          if (typeof fn === "function") {
            void fn({ completed: false });
          }
        })
        .catch(() => {});
    }
  },
};
