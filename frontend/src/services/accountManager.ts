/**
 * FocusForge Account & Session Management Service
 * Handles unlimited multi-account registry, remembered account selection,
 * and permanent one-way guest transition enforcement.
 */

import { Capacitor } from '@capacitor/core';
import { FocentiaNative } from '@/plugins/focentia-native';

export interface RememberedAccount {
  id: string; // Supabase Auth user UUID
  email: string;
  displayName: string;
  fullName?: string;
  avatarUrl?: string | null;
  authMethod: 'email' | 'google' | 'phone';
  lastUsedAt: string; // ISO string
  lastLoggedOutAt?: string; // ISO string set on normal logout
}

export const SAVED_ACCOUNT_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const REMEMBERED_ACCOUNTS_KEY = 'focusforge_remembered_accounts';
const GUEST_DISABLED_KEY = 'focusforge_guest_permanently_disabled';
const GUEST_WARNING_SEEN_KEY = 'focusforge_guest_warning_acknowledged';

function canUseNativeKeystore(): boolean {
  return (
    typeof window !== 'undefined' &&
    Capacitor.getPlatform() === 'android' &&
    Capacitor.isPluginAvailable('FocentiaNative')
  );
}

export const accountManager = {
  /**
   * Returns all remembered accounts from local storage, sorted by most recently used.
   * No application-imposed maximum limit. NEVER stores passwords or refresh tokens here.
   */
  getRememberedAccounts(): RememberedAccount[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(REMEMBERED_ACCOUNTS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.sort((a, b) => new Date(b.lastUsedAt || 0).getTime() - new Date(a.lastUsedAt || 0).getTime());
      }
      return [];
    } catch {
      return [];
    }
  },

  /**
   * Adds or updates a remembered account entry.
   * Only stores non-sensitive profile information for the switcher UI.
   */
  saveRememberedAccount(account: RememberedAccount): void {
    if (typeof window === 'undefined' || !account.id) return;
    try {
      const current = this.getRememberedAccounts();
      const existing = current.find(
        (acc) => acc.id === account.id || acc.email.toLowerCase() === account.email.toLowerCase()
      );
      const filtered = current.filter(
        (acc) => acc.id !== account.id && acc.email.toLowerCase() !== account.email.toLowerCase()
      );
      const updated: RememberedAccount[] = [
        {
          id: account.id,
          email: account.email.trim().toLowerCase(),
          displayName: account.displayName || account.fullName || account.email.split('@')[0] || 'User',
          fullName: account.fullName,
          avatarUrl: account.avatarUrl || null,
          authMethod: account.authMethod || 'email',
          lastUsedAt: new Date().toISOString(),
          lastLoggedOutAt: account.lastLoggedOutAt ?? existing?.lastLoggedOutAt,
        },
        ...filtered,
      ];
      localStorage.setItem(REMEMBERED_ACCOUNTS_KEY, JSON.stringify(updated));
    } catch (err) {
      console.warn('[accountManager] Failed to save remembered account:', err);
    }
  },

  markAccountLoggedOut(accountId: string, loggedOutAtIso: string = new Date().toISOString()): void {
    if (typeof window === 'undefined' || !accountId) return;
    try {
      const current = this.getRememberedAccounts();
      const updated = current.map((acc) =>
        acc.id === accountId ? { ...acc, lastLoggedOutAt: loggedOutAtIso } : acc
      );
      localStorage.setItem(REMEMBERED_ACCOUNTS_KEY, JSON.stringify(updated));
    } catch {}
  },

  isWithinSavedWindow(account: RememberedAccount, nowMs: number = Date.now()): boolean {
    const refIso = account.lastLoggedOutAt || account.lastUsedAt;
    if (!refIso) return false;
    const refMs = new Date(refIso).getTime();
    if (!Number.isFinite(refMs) || refMs <= 0) return false;
    // Reject if device clock was rolled backwards by > 60s
    if (nowMs < refMs - 60_000) return false;
    return nowMs - refMs < SAVED_ACCOUNT_TTL_MS;
  },

  /**
   * Saves the refresh token (+ optional per-user E2EE key) strictly in Android Keystore (AES-256-GCM).
   * NEVER writes credentials to localStorage.
   */
  async saveSecureCredential(
    accountId: string,
    refreshToken: string,
    e2eeKey?: string
  ): Promise<boolean> {
    if (!accountId || !refreshToken || !canUseNativeKeystore()) return false;
    try {
      const res = await FocentiaNative.saveAccountCredential({
        accountId,
        refreshToken,
        savedAt: Date.now(),
        ...(e2eeKey ? { e2eeKey } : {}),
      });
      return Boolean(res?.saved);
    } catch {
      return false;
    }
  },

  async getSecureCredential(accountId: string): Promise<{
    found: boolean;
    expired: boolean;
    refreshToken?: string;
    savedAt?: number;
    e2eeKey?: string;
  }> {
    if (!accountId || !canUseNativeKeystore()) {
      return { found: false, expired: false };
    }
    try {
      return await FocentiaNative.getAccountCredential({ accountId });
    } catch {
      return { found: false, expired: false };
    }
  },

  async deleteSecureCredential(accountId: string): Promise<void> {
    if (!accountId) return;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(`focentia_recovery_key_${accountId}`);
        window.localStorage.removeItem(`focusforge_recovery_key_${accountId}`);
      } catch {}
    }
    if (!canUseNativeKeystore()) return;
    try {
      await FocentiaNative.deleteAccountCredential({ accountId });
    } catch {}
  },

  async clearAllSecureCredentials(): Promise<void> {
    if (!canUseNativeKeystore()) return;
    try {
      await FocentiaNative.clearAllAccountCredentials();
    } catch {}
  },

  /**
   * Removes a remembered account entry from the switcher list AND wipes its Keystore credential.
   * Does NOT delete the user in Supabase or remove their database records.
   */
  removeRememberedAccount(accountId: string): void {
    if (typeof window === 'undefined') return;
    try {
      const current = this.getRememberedAccounts();
      const updated = current.filter((acc) => acc.id !== accountId);
      localStorage.setItem(REMEMBERED_ACCOUNTS_KEY, JSON.stringify(updated));
    } catch (err) {
      console.warn('[accountManager] Failed to remove remembered account:', err);
    }
    void this.deleteSecureCredential(accountId);
  },

  /**
   * Checks whether Guest Mode has been permanently disabled for this browser profile.
   */
  isGuestModePermanentlyDisabled(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem(GUEST_DISABLED_KEY) === 'true';
    } catch {
      return false;
    }
  },

  /**
   * Permanently disables Guest Mode for this browser profile after the first successful login.
   */
  setGuestModePermanentlyDisabled(): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(GUEST_DISABLED_KEY, 'true');
    } catch (err) {
      console.warn('[accountManager] Failed to set guest mode disabled:', err);
    }
  },

  /**
   * Checks if user has acknowledged or seen the first-time guest transition warning.
   */
  hasSeenGuestTransitionWarning(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem(GUEST_WARNING_SEEN_KEY) === 'true';
    } catch {
      return false;
    }
  },

  /**
   * Marks that the user acknowledged the guest mode transition dialog.
   */
  setSeenGuestTransitionWarning(): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(GUEST_WARNING_SEEN_KEY, 'true');
    } catch {}
  },
};
