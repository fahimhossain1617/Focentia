"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { clearAllConversationFileRefs } from "@/lib/ai/gloryChatHistory";
import { clearExecutedToolIdsCache } from "@/lib/ai/gloryToolExecutor";
import { getOrCreateGuestId, rotateGuestId } from "../lib/guestId";
import { syncEngine } from "../lib/sync";
import { unsubscribeUserFromPush } from "../utils/pushSubscription";
import { localNotificationScheduler } from "../services/localNotificationScheduler";
import { User, AuthModalView } from "../types";
import { authService } from "../services/authService";
import { userService } from "../services/userService";
import { supabase } from "../lib/supabaseClient";
import { useAppContext } from "./AppContext";
import { useTranslation } from "../hooks/useTranslation";
import { clearGuestData } from "../services/indexedDBStorage";
import { localDb } from "../services/localDbService";
import { onboardingStorage } from "../services/onboardingStorage";
import { accountManager, RememberedAccount } from "../services/accountManager";
import { cryptoSession } from "../lib/crypto";
import { cryptoSyncService } from "../services/cryptoSyncService";
import { appBlocker } from "../lib/native/appBlocker";
import { notchBridge } from "../features/notch/notchBridge";
import notificationCenterService from "../services/notificationCenterService";
import GuestTransitionModal from "../components/auth/GuestTransitionModal";
import AccountSwitcherModal from "../components/auth/AccountSwitcherModal";

export type AuthLifecycle =
  | "INITIALIZING"
  | "GUEST"
  | "GUEST_TRANSITION_PENDING"
  | "UNAUTHENTICATED"
  | "AUTHENTICATING"
  | "AUTHENTICATED"
  | "SWITCHING_ACCOUNT"
  | "SIGNING_OUT"
  | "RECOVERING_SESSION"
  | "ERROR";

interface AuthModalState {
  isOpen: boolean;
  view: AuthModalView;
  targetPage?: string;
  onAuthenticated?: () => void;
  initialIdentifier?: string;
}

interface AuthGuardModalState {
  isOpen: boolean;
  targetPage?: string;
  onAuthenticated?: () => void;
}

interface AuthContextType {
  user: User | null;
  isGuest: boolean;
  isLoading: boolean;
  lifecycle: AuthLifecycle;
  isGuestModeDisabled: boolean;
  rememberedAccounts: RememberedAccount[];
  authTransitionPending: boolean;
  setAuthTransitionPending: (pending: boolean) => void;

  // Modals state
  authModal: AuthModalState;
  authGuardModal: AuthGuardModalState;
  logoutConfirmOpen: boolean;
  accountSwitcherOpen: boolean;
  guestTransitionWarningOpen: boolean;

  // Modal controls
  openAuth: (view?: AuthModalView, options?: { targetPage?: string; onAuthenticated?: () => void; initialIdentifier?: string }) => void;
  closeAuth: () => void;
  setAuthView: (view: AuthModalView) => void;
  openAuthGuard: (options?: { targetPage?: string; onAuthenticated?: () => void }) => void;
  closeAuthGuard: () => void;
  openAccountSwitcher: () => void;
  closeAccountSwitcher: () => void;

  // Account switching & management
  switchAccount: (targetAccount?: RememberedAccount) => Promise<void>;
  removeRememberedAccount: (accountId: string) => void;

  // Guard helper
  requireAuth: (action: () => void, targetPage?: string) => void;

  // Actions
  loginWithCredentials: (email: string, password: string, rememberMe?: boolean) => Promise<{ success: boolean; user?: User; error?: string; isUnconfirmed?: boolean }>;
  loginWithSavedAccount: (accountId: string) => Promise<{ success: boolean; user?: User; expired?: boolean; revoked?: boolean; networkError?: boolean; error?: string }>;
  loginWithGoogle: (options?: { onError?: (message: string) => void }) => Promise<{
    success: boolean;
    redirecting?: boolean;
    cancelled?: boolean;
    user?: User;
  }>;
  enterGuestMode: (profile?: { name?: string; dob?: string }) => Promise<void>;
  logout: () => void;
  promptLogout: () => void;
  confirmLogout: () => Promise<void>;
  cancelLogout: () => void;
  updateUserProfile: (data: Partial<User>) => Promise<boolean>;
  onAuthSuccess: (user: User, isNewUser?: boolean) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { showToast, navigateTo } = useAppContext();
  const { t } = useTranslation();

  const [rememberedAccounts, setRememberedAccounts] = useState<RememberedAccount[]>(() => {
    if (typeof window !== "undefined") {
      return accountManager.getRememberedAccounts();
    }
    return [];
  });
  const [isGuestModeDisabled, setIsGuestModeDisabled] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      return accountManager.isGuestModePermanentlyDisabled();
    }
    return false;
  });
  const [user, setUser] = useState<User | null>(null);
  const [lifecycle, setLifecycle] = useState<AuthLifecycle>("INITIALIZING");
  const [authTransitionPending, setAuthTransitionPending] = useState(false);

  const [authModal, setAuthModal] = useState<AuthModalState>({
    isOpen: false,
    view: "initial",
  });
  const [authGuardModal, setAuthGuardModal] = useState<AuthGuardModalState>({
    isOpen: false,
  });
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [accountSwitcherOpen, setAccountSwitcherOpen] = useState(false);
  const [guestTransitionWarningOpen, setGuestTransitionWarningOpen] = useState(false);

  const pendingAuthActionRef = useRef<(() => void) | null>(null);
  const savedLoginInFlightRef = useRef<string | null>(null);

  // Load remembered accounts and guest mode status on client mount
  useEffect(() => {
    if (typeof window !== "undefined") {
      setRememberedAccounts(accountManager.getRememberedAccounts());
      setIsGuestModeDisabled(accountManager.isGuestModePermanentlyDisabled());
    }
  }, []);

  // Keep Android native SharedPreferences stores scoped to the active owner
  useEffect(() => {
    if (lifecycle === "AUTHENTICATED" && user?.id) {
      void appBlocker.setActiveOwner(user.id);
    } else if (lifecycle === "GUEST") {
      void appBlocker.setActiveOwner(getOrCreateGuestId());
    } else if (lifecycle === "UNAUTHENTICATED") {
      void appBlocker.setActiveOwner(null);
    }
  }, [lifecycle, user?.id]);

  // Central Auth Session Initialization & Single Event Listener
  useEffect(() => {
    let unsubscribeProfile: (() => void) | null = null;
    let isMounted = true;
    const processedUserIdRef = { current: null as string | null };

    async function processAuthenticatedUser(u: any, isInitial: boolean = false) {
      if (!isMounted || !u?.id) return;
      if (processedUserIdRef.current === u.id && isInitial) return;
      processedUserIdRef.current = u.id;

      const meta = u.user_metadata || {};
      const activeUser: User = {
        id: u.id,
        identifier: u.email || u.phone || "",
        email: u.email || "",
        authMethod: u.app_metadata?.provider === "google" ? "google" : u.email ? "email" : "phone",
        displayName: meta.display_name || meta.full_name || u.email?.split("@")[0] || "User",
        fullName: meta.full_name || "",
        phone: meta.phone || u.phone || "",
        dob: meta.dob || meta.date_of_birth || "",
        gender: meta.gender || "",
        country: meta.country || "",
        city: meta.city || "",
        bio: meta.bio || "",
        avatarUrl: meta.avatar_url || undefined,
        createdAt: u.created_at || u.createdAt,
      };

      if (isMounted) {
        onboardingStorage.setGuestSessionActive(false);
        onboardingStorage.markCompleted("authenticated");

        // Attach any pending onboarding Name / DOB collected prior to auth
        const pending = onboardingStorage.getPendingProfile();
        if (pending && (pending.name || pending.dob)) {
          const pendingUpdates: Partial<User> = {};
          if (pending.name && (!activeUser.fullName || activeUser.fullName.trim().length < 2)) {
            pendingUpdates.fullName = pending.name;
            pendingUpdates.displayName = pending.name;
            activeUser.fullName = pending.name;
            activeUser.displayName = pending.name;
          }
          if (pending.dob && !activeUser.dob) {
            pendingUpdates.dob = pending.dob;
            activeUser.dob = pending.dob;
          }
          onboardingStorage.clearPendingProfile();
          if (Object.keys(pendingUpdates).length > 0) {
            void userService.updateUserProfile(activeUser.id, pendingUpdates).catch(() => {});
          }
        }

        setUser(activeUser);
        setLifecycle("AUTHENTICATED");
        accountManager.setGuestModePermanentlyDisabled();
        setIsGuestModeDisabled(true);
        accountManager.saveRememberedAccount({
          id: activeUser.id,
          email: activeUser.identifier || activeUser.email || "",
          displayName: activeUser.displayName || "User",
          fullName: activeUser.fullName,
          avatarUrl: activeUser.avatarUrl,
          authMethod: activeUser.authMethod || "email",
          lastUsedAt: new Date().toISOString(),
        });
      }

      // Fetch latest profile asynchronously in background without blocking app startup
      const isCurrentlyOnline = typeof navigator === "undefined" || navigator.onLine;
      if (isCurrentlyOnline) {
        userService.fetchUserProfile(u.id).then((profile) => {
          if (profile && isMounted) {
            setUser(profile);
            accountManager.saveRememberedAccount({
              id: profile.id,
              email: profile.identifier || profile.email || "",
              displayName: profile.displayName || "User",
              fullName: profile.fullName,
              avatarUrl: profile.avatarUrl,
              authMethod: profile.authMethod || "email",
              lastUsedAt: new Date().toISOString(),
            });
          }
          if (!unsubscribeProfile && isMounted) {
            unsubscribeProfile = userService.subscribeToProfile(u.id, (updatedProfile) => {
              if (isMounted) setUser(updatedProfile);
            });
          }
        }).catch(() => {});
      }

      setRememberedAccounts(accountManager.getRememberedAccounts());
    }

    async function initAuth() {
      try {
        const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
        const sessionPromise = authService.getSession();
        const timeoutPromise = new Promise<{ user: null; rememberMe: false }>((resolve) =>
          setTimeout(() => resolve({ user: null, rememberMe: false }), isOffline ? 300 : 4000)
        );
        const session = await Promise.race([sessionPromise, timeoutPromise]);

        const postResetRequired = typeof window !== "undefined" && localStorage.getItem("focusforge_post_reset_login_required") === "true";
        if (postResetRequired && isMounted) {
          setUser(null);
          setLifecycle("UNAUTHENTICATED");
          const resetEmail = typeof window !== "undefined" ? (localStorage.getItem("focusforge_post_reset_email") || "") : "";
          if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login") && !window.location.pathname.startsWith("/reset-password")) {
            router.push(`/login?reset=success${resetEmail ? `&email=${encodeURIComponent(resetEmail)}` : ""}`);
          }
          return;
        }

        if (session && session.user && isMounted) {
          await processAuthenticatedUser(session.user, true);
        } else if (isMounted && !processedUserIdRef.current) {
          setUser(null);
          const guestActive = onboardingStorage.isGuestSessionActive();
          const guestDisabled = accountManager.isGuestModePermanentlyDisabled();
          setIsGuestModeDisabled(guestDisabled);
          // Only enter guest mode if the user explicitly chose "Continue in guest mode".
          // Otherwise stay UNAUTHENTICATED so Login is shown (never skip to guest).
          setLifecycle(guestActive ? "GUEST" : "UNAUTHENTICATED");
        }

        // Proactively request Android / Web persistent storage to keep data on uninstall ("Keep app data")
        if (typeof navigator !== "undefined" && navigator.storage && navigator.storage.persist) {
          navigator.storage.persist().catch(() => {});
        }
      } catch (err) {
        console.warn("[AuthContext] Session init error:", err);
        if (isMounted && !processedUserIdRef.current) {
          setUser(null);
          setLifecycle(onboardingStorage.isGuestSessionActive() ? "GUEST" : "UNAUTHENTICATED");
        }
      }
    }

    initAuth();

    // Listen to Supabase Auth changes (sign in, sign out, token refresh, etc.)
    const { data: authListener } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!isMounted) return;

      if (event === "PASSWORD_RECOVERY") {
        const recoveryEmail = session?.user?.email;
        if (recoveryEmail && typeof window !== "undefined") {
          sessionStorage.setItem("focusforge_pending_reset_email", recoveryEmail);
        }
        router.replace(`/reset-password${recoveryEmail ? `?email=${encodeURIComponent(recoveryEmail)}` : ""}`);
        return;
      }

      if (event === "TOKEN_REFRESHED" && session?.user?.id && session.refresh_token) {
        let userE2eeKey: string | undefined;
        try {
          userE2eeKey =
            (typeof window !== "undefined"
              ? window.localStorage.getItem(`focentia_recovery_key_${session.user.id}`) ||
                window.localStorage.getItem(`focusforge_recovery_key_${session.user.id}`) ||
                undefined
              : undefined) || undefined;
        } catch {}
        void accountManager.saveSecureCredential(
          session.user.id,
          session.refresh_token,
          userE2eeKey
        );
        const existing = accountManager
          .getRememberedAccounts()
          .find((a) => a.id === session.user.id);
        if (existing) {
          accountManager.saveRememberedAccount({
            ...existing,
            lastUsedAt: new Date().toISOString(),
          });
          setRememberedAccounts(accountManager.getRememberedAccounts());
        }
        return;
      }

      if (event === "SIGNED_IN" || event === "INITIAL_SESSION") {
        const isRecoveryFlow = typeof window !== "undefined" && (
          window.location.pathname.startsWith("/reset-password") ||
          window.location.hash.includes("type=recovery") ||
          window.location.search.includes("type=recovery")
        );

        if (isRecoveryFlow && session?.user?.email) {
          sessionStorage.setItem("focusforge_pending_reset_email", session.user.email);
        }

        if (session?.user) {
          // Always keep Android Keystore holding the newest refresh token for this account.
          if (session.refresh_token) {
            let userE2eeKey: string | undefined;
            try {
              userE2eeKey =
                (typeof window !== "undefined"
                  ? window.localStorage.getItem(`focentia_recovery_key_${session.user.id}`) ||
                    window.localStorage.getItem(`focusforge_recovery_key_${session.user.id}`) ||
                    undefined
                  : undefined) || undefined;
            } catch {}
            void accountManager.saveSecureCredential(
              session.user.id,
              session.refresh_token,
              userE2eeKey
            );
          }

          // If INITIAL_SESSION fires for the same user already processed by initAuth, skip re-processing
          if (event === "INITIAL_SESSION" && processedUserIdRef.current === session.user.id) {
            return;
          }

          await processAuthenticatedUser(session.user, false);

          // Seamlessly migrate all offline guest data to the authenticated user;
          // ONLY clear guest storage if migration is confirmed successful.
          try {
            const migResult = await localDb.migrateGuestRecordsToUser(session.user.id);
            if (migResult.success) {
              await clearGuestData();
            } else {
              console.warn("[AuthContext] Guest migration incomplete; keeping guest data:", migResult.failedStores);
            }
          } catch (migErr) {
            console.warn("[AuthContext] Guest data migration failed; keeping guest data:", migErr);
          }

          setAuthModal((prev) => ({ ...prev, isOpen: false }));
          setAuthGuardModal({ isOpen: false });
          setAccountSwitcherOpen(false);
          setGuestTransitionWarningOpen(false);
        }
      } else if (event === "SIGNED_OUT") {
        setUser(null);
        processedUserIdRef.current = null;
        onboardingStorage.setGuestSessionActive(false);
        if (unsubscribeProfile) {
          unsubscribeProfile();
          unsubscribeProfile = null;
        }
        const guestDisabled = accountManager.isGuestModePermanentlyDisabled();
        setIsGuestModeDisabled(guestDisabled);
        setLifecycle("UNAUTHENTICATED");
      } else if (event === "USER_UPDATED" && session?.user) {
        const profile = await userService.fetchUserProfile(session.user.id);
        if (profile) setUser(profile);
      }
    });

    // Listen for Android App Links / Universal Links routed into Capacitor WebView (e.g. /reset-password, /auth/callback)
    let appUrlListenerHandle: { remove?: () => void } | null = null;
    try {
      const cap = (typeof window !== "undefined" ? (window as any).Capacitor : null);
      const appPlugin = cap?.Plugins?.App;
      if (cap?.isNativePlatform?.() && appPlugin?.addListener) {
        const res = appPlugin.addListener("appUrlOpen", (data: { url?: string }) => {
          if (!isMounted || !data?.url) return;
          try {
            const parsed = new URL(data.url);
            if (parsed.pathname.startsWith("/reset-password") || parsed.pathname.startsWith("/auth/callback")) {
              window.location.href = `${parsed.pathname}${parsed.search}${parsed.hash}`;
            }
          } catch {}
        });
        if (res && typeof res.then === "function") {
          res.then((h: any) => { appUrlListenerHandle = h; }).catch(() => {});
        } else if (res && typeof res.remove === "function") {
          appUrlListenerHandle = res;
        }
      }
    } catch {}

    return () => {
      isMounted = false;
      authListener?.subscription.unsubscribe();
      appUrlListenerHandle?.remove?.();
      if (unsubscribeProfile) unsubscribeProfile();
    };
  }, []);

  const openAuth = useCallback(
    (
      view: AuthModalView = "login",
      options?: { targetPage?: string; onAuthenticated?: () => void; initialIdentifier?: string }
    ) => {
      setAuthGuardModal({ isOpen: false });

      if ((view as string) === "signup") {
        router.push("/signup");
        return;
      }
      if ((view as string) === "verify") {
        router.push("/verify");
        return;
      }
      router.push("/login");
    },
    [router]
  );

  const closeAuth = useCallback(() => {
    setAuthModal((prev) => ({ ...prev, isOpen: false }));
  }, []);

  const setAuthView = useCallback((view: AuthModalView) => {
    setAuthModal((prev) => ({ ...prev, view }));
  }, []);

  const openAuthGuard = useCallback((options?: { targetPage?: string; onAuthenticated?: () => void }) => {
    setAuthModal((prev) => ({ ...prev, isOpen: false }));
    setAuthGuardModal({
      isOpen: true,
      targetPage: options?.targetPage,
      onAuthenticated: options?.onAuthenticated,
    });
  }, []);

  const closeAuthGuard = useCallback(() => {
    setAuthGuardModal({ isOpen: false });
  }, []);

  const openAccountSwitcher = useCallback(() => {
    setRememberedAccounts(accountManager.getRememberedAccounts());
    setAccountSwitcherOpen(true);
  }, []);

  const closeAccountSwitcher = useCallback(() => {
    setAccountSwitcherOpen(false);
  }, []);

  const removeRememberedAccount = useCallback((accountId: string) => {
    void (async () => {
      try {
        const cred = await accountManager.getSecureCredential(accountId);
        if (cred.found && cred.refreshToken) {
          await authService.revokeSavedTokenOnServer(cred.refreshToken);
        }
      } catch {}
    })();
    accountManager.removeRememberedAccount(accountId);
    setRememberedAccounts(accountManager.getRememberedAccounts());
  }, []);

  // Guard helper: allows full access without blocking
  const requireAuth = useCallback((action: () => void, _targetPage?: string) => {
    action();
  }, []);

  // Unified post-auth completion handler
  const onAuthSuccess = useCallback(
    (authedUser: User, isNewUser: boolean = false) => {
      onboardingStorage.setGuestSessionActive(false);
      onboardingStorage.markCompleted("authenticated");

      // Attach any onboarding Name / DOB entered prior to sign-up / login
      let hydratedUser = authedUser;
      const pending = onboardingStorage.getPendingProfile();
      if (pending && (pending.name || pending.dob)) {
        const pendingUpdates: Partial<User> = {};
        if (pending.name && (!hydratedUser.fullName || hydratedUser.fullName.trim().length < 2)) {
          pendingUpdates.fullName = pending.name;
          pendingUpdates.displayName = pending.name;
        }
        if (pending.dob && !hydratedUser.dob) {
          pendingUpdates.dob = pending.dob;
        }
        onboardingStorage.clearPendingProfile();
        if (Object.keys(pendingUpdates).length > 0) {
          hydratedUser = { ...hydratedUser, ...pendingUpdates };
          void userService.updateUserProfile(hydratedUser.id, pendingUpdates).catch((err) => {
            console.warn("[AuthContext] Failed to attach onboarding profile:", err);
          });
        }
      }

      setUser(hydratedUser);
      setLifecycle("AUTHENTICATED");
      accountManager.setGuestModePermanentlyDisabled();
      setIsGuestModeDisabled(true);

      accountManager.saveRememberedAccount({
        id: hydratedUser.id,
        email: hydratedUser.identifier || hydratedUser.email || "",
        displayName: hydratedUser.displayName || "User",
        fullName: hydratedUser.fullName,
        avatarUrl: hydratedUser.avatarUrl,
        authMethod: hydratedUser.authMethod || "email",
        lastUsedAt: new Date().toISOString(),
      });
      setRememberedAccounts(accountManager.getRememberedAccounts());

      // Migrate guest data first; only clear guest storage if migration succeeded
      void localDb
        .migrateGuestRecordsToUser(hydratedUser.id)
        .then((migResult) => {
          if (migResult.success) {
            return clearGuestData();
          }
          console.warn("[AuthContext] Guest migration incomplete in onAuthSuccess; keeping guest data:", migResult.failedStores);
        })
        .catch((err) => {
          console.warn("[AuthContext] Guest migration error in onAuthSuccess; keeping guest data:", err);
        });

      if (typeof window !== "undefined") {
        try {
          localStorage.removeItem("focusforge_post_reset_login_required");
          localStorage.removeItem("focusforge_post_reset_email");
        } catch {}
      }

      const target = authModal.targetPage || authGuardModal.targetPage;
      const callback = authModal.onAuthenticated || authGuardModal.onAuthenticated;

      closeAuth();
      closeAuthGuard();

      if (isNewUser) {
        showToast(t.auth.welcomeToastNew, "success");
        if (typeof window !== "undefined") {
          try {
            // Clear any legacy new-user shield to ensure notifications flow normally
            localStorage.removeItem(`focusforge_new_user_shield_${hydratedUser.id}`);
            notificationCenterService.setUserId(hydratedUser.id);
            notificationCenterService.clearAll();
          } catch {}
        }
      } else {
        showToast(t.auth.welcomeToastReturning, "success");
      }

      // Preserve user's chosen device theme instead of forcing dark
      const guestOnboarding = onboardingStorage.getLocalState();
      const storedTheme =
        typeof window !== "undefined"
          ? (localStorage.getItem("focusforge_theme") as "dark" | "light" | "system" | null)
          : null;
      const effectiveTheme = storedTheme || guestOnboarding?.preferredTheme || "light";

      onboardingStorage.saveLocalState({
        onboardingCompleted: true,
        productTourCompleted: true,
        preferredLanguage: guestOnboarding?.preferredLanguage || "en",
        preferredTheme: effectiveTheme,
      });
      userService.saveOnboardingState(hydratedUser.id, {
        onboardingCompleted: true,
        preferredLanguage: guestOnboarding?.preferredLanguage || "en",
        preferredTheme: effectiveTheme,
        accountMode: "authenticated",
        productTourCompleted: true,
      }).catch((err) => {
        console.warn("[AuthContext] Failed to save onboarding state:", err);
      });

      if (callback) callback();
      if (target) navigateTo(target);
    },
    [authModal, authGuardModal, closeAuth, closeAuthGuard, showToast, navigateTo, t]
  );

  const loginWithCredentials = useCallback(
    async (email: string, password: string, rememberMe: boolean = true) => {
      setLifecycle("AUTHENTICATING");
      try {
        const res = await authService.validateCredentials(email, password, rememberMe);
        if (res.success && res.user) {
          onAuthSuccess(res.user, false);
          return { success: true, user: res.user };
        }
        setLifecycle(onboardingStorage.isGuestSessionActive() ? "GUEST" : "UNAUTHENTICATED");
        return { success: false, error: res.error, isUnconfirmed: res.isUnconfirmed };
      } catch (err: any) {
        setLifecycle(onboardingStorage.isGuestSessionActive() ? "GUEST" : "UNAUTHENTICATED");
        return { success: false, error: err?.message || "Login failed" };
      }
    },
    [onAuthSuccess]
  );

  // One-tap login from a saved account within 30 days using Android Keystore AES-256-GCM credential.
  // Never reads tokens/passwords from localStorage and verifies returned user.id === accountId.
  // Blocks parallel double taps so the same rotating refresh token is never sent twice.
  const loginWithSavedAccount = useCallback(
    async (accountId: string) => {
      if (!accountId || savedLoginInFlightRef.current === accountId) {
        return { success: false, error: "" };
      }
      savedLoginInFlightRef.current = accountId;
      setLifecycle("AUTHENTICATING");
      try {
        const cred = await accountManager.getSecureCredential(accountId);
        if (cred.expired) {
          setLifecycle(onboardingStorage.isGuestSessionActive() ? "GUEST" : "UNAUTHENTICATED");
          return {
            success: false,
            expired: true,
          };
        }
        if (!cred.found || !cred.refreshToken) {
          setLifecycle(onboardingStorage.isGuestSessionActive() ? "GUEST" : "UNAUTHENTICATED");
          return {
            success: false,
            revoked: true,
          };
        }

        const res = await authService.restoreSavedSession(cred.refreshToken, accountId);
        if (!res.success || !res.user) {
          if (res.networkError) {
            // Keep the saved credential intact on network/offline failures
            setLifecycle(onboardingStorage.isGuestSessionActive() ? "GUEST" : "UNAUTHENTICATED");
            return {
              success: false,
              networkError: true,
              error: res.error || "No internet, try again.",
            };
          }
          await accountManager.deleteSecureCredential(accountId);
          setLifecycle(onboardingStorage.isGuestSessionActive() ? "GUEST" : "UNAUTHENTICATED");
          return {
            success: false,
            revoked: Boolean(res.revoked),
          };
        }

        // Persist the rotated refresh token back into Android Keystore immediately
        if (res.refreshToken) {
          await accountManager.saveSecureCredential(res.user.id, res.refreshToken, cred.e2eeKey);
        }

        // Safely unlock ONLY this user's E2EE vault if key was bound to this account
        if (cred.e2eeKey) {
          void cryptoSyncService.unlockEncryption(res.user.id, cred.e2eeKey).catch(() => {});
        }

        onAuthSuccess(res.user, false);
        return { success: true, user: res.user };
      } catch {
        setLifecycle(onboardingStorage.isGuestSessionActive() ? "GUEST" : "UNAUTHENTICATED");
        return {
          success: false,
          revoked: true,
        };
      } finally {
        if (savedLoginInFlightRef.current === accountId) {
          savedLoginInFlightRef.current = null;
        }
      }
    },
    [onAuthSuccess]
  );

  const enterGuestMode = useCallback(async (profile?: { name?: string; dob?: string }) => {
    onboardingStorage.setGuestSessionActive(true);
    onboardingStorage.markCompleted("guest");
    const guestOwnerId = getOrCreateGuestId();
    try {
      void appBlocker.setActiveOwner(guestOwnerId);
    } catch {}
    if (typeof window !== "undefined") {
      const pending = onboardingStorage.getPendingProfile();
      const guestName = profile?.name?.trim() || pending?.name?.trim() || "";
      const guestDob = profile?.dob || pending?.dob || "";
      if (guestName || guestDob) {
        try {
          const existingRaw = localStorage.getItem("focusforge_guest_profile");
          const existing = existingRaw ? JSON.parse(existingRaw) : {};
          localStorage.setItem(
            "focusforge_guest_profile",
            JSON.stringify({
              ...existing,
              ...(guestName ? { displayName: guestName, fullName: guestName } : {}),
              ...(guestDob ? { dob: guestDob } : {}),
            })
          );
        } catch {}
      }
      onboardingStorage.clearPendingProfile();
    }
    setUser(null);
    setIsGuestModeDisabled(false);
    setLifecycle("GUEST");
  }, []);

  const loginWithGoogle = useCallback(async (options?: { onError?: (message: string) => void }): Promise<{
    success: boolean;
    redirecting?: boolean;
    cancelled?: boolean;
    user?: User;
  }> => {
    setLifecycle("AUTHENTICATING");
    try {
      const res = await authService.loginWithGoogle(true);
      if (res.cancelled) {
        setLifecycle(onboardingStorage.isGuestSessionActive() ? "GUEST" : "UNAUTHENTICATED");
        return { success: false, cancelled: true };
      }
      if (!res.success) {
        setLifecycle(onboardingStorage.isGuestSessionActive() ? "GUEST" : "UNAUTHENTICATED");
        const errMsg =
          res.error || "Google login is not configured in Supabase. Please log in directly with Email and Password.";
        options?.onError?.(errMsg);
        showToast(errMsg, "error");
        return { success: false };
      }
      if (res.user) {
        onAuthSuccess(res.user, false);
        return { success: true, user: res.user };
      }
      if (res.redirecting) {
        return { success: true, redirecting: true };
      }
      return { success: true };
    } catch (err: any) {
      setLifecycle(onboardingStorage.isGuestSessionActive() ? "GUEST" : "UNAUTHENTICATED");
      console.error(err);
      const errMsg = err?.message || "Google sign-in encountered an error.";
      options?.onError?.(errMsg);
      showToast(errMsg, "error");
      return { success: false };
    }
  }, [onAuthSuccess, showToast]);

  const promptLogout = useCallback(() => {
    setLogoutConfirmOpen(true);
  }, []);

  const cancelLogout = useCallback(() => {
    setLogoutConfirmOpen(false);
  }, []);

  const cleanupClientUserSession = useCallback(async (rotateGuest: boolean) => {
    syncEngine.cancelAndReset();
    cryptoSession.lockVault();
    clearAllConversationFileRefs();
    clearExecutedToolIdsCache();

    try {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("focentia:account-changed"));
      }
    } catch {}
    try {
      await unsubscribeUserFromPush();
    } catch {}
    try {
      await localNotificationScheduler.clearAllScheduledReminders();
    } catch {}
    try {
      if (typeof window !== "undefined") {
        const keysToClear = [
          "timer_task_history",
          "focusforge_guest_profile",
          "focusforge_pending_focus_launch",
          "focusforge_focus_initial_tab",
          "focusforge_custom_focus_minutes",
          "focusforge_active_page",
          "focusforge_guest_sessions_list",
        ];
        for (const k of keysToClear) {
          window.localStorage.removeItem(k);
        }
      }
    } catch {}

    const nextNativeOwner = rotateGuest ? rotateGuestId() : null;
    try {
      void notchBridge.clearUserData();
      void appBlocker.setFocusState({ active: false, phase: "focus", endsAtMillis: 0, startedAtMillis: 0 });
      void appBlocker.setActiveOwner(nextNativeOwner);
    } catch {}
  }, []);

  // Safe Logout Transaction — never clears onboarding flag or theme, never falls back to guest mode.
  // Stops auto-refresh, saves latest refresh token + per-user E2EE recovery key inside Android Keystore
  // for 30-day one-tap login, then forgets the active session LOCALLY without calling server signOut/revoke.
  const confirmLogout = useCallback(async () => {
    setLifecycle("SIGNING_OUT");
    setLogoutConfirmOpen(false);
    onboardingStorage.setGuestSessionActive(false);

    try {
      try {
        supabase.auth.stopAutoRefresh();
      } catch {}
      const { data: sessionData } = await supabase.auth.getSession();
      const activeSession = sessionData?.session;
      const activeUserId = activeSession?.user?.id || user?.id;
      if (activeUserId && activeSession?.refresh_token) {
        let userE2eeKey: string | undefined;
        try {
          userE2eeKey =
            (typeof window !== "undefined"
              ? window.localStorage.getItem(`focentia_recovery_key_${activeUserId}`) ||
                window.localStorage.getItem(`focusforge_recovery_key_${activeUserId}`) ||
                undefined
              : undefined) || undefined;
        } catch {}
        await accountManager.saveSecureCredential(
          activeUserId,
          activeSession.refresh_token,
          userE2eeKey
        );
        accountManager.markAccountLoggedOut(activeUserId);
      }
      await cleanupClientUserSession(true);
      await authService.clearLocalSessionOnly();
    } catch (err) {
      console.warn("[AuthContext] Logout clear session warning:", err);
    }

    setRememberedAccounts(accountManager.getRememberedAccounts());
    setUser(null);
    const guestDisabled = accountManager.isGuestModePermanentlyDisabled();
    setIsGuestModeDisabled(guestDisabled);
    setLifecycle("UNAUTHENTICATED");

    showToast(t.auth.loggedOutToast, "info");
    router.push("/login");
  }, [cleanupClientUserSession, showToast, t, router, user?.id]);

  const logout = useCallback(() => {
    promptLogout();
  }, [promptLogout]);

  // Account Switching Flow: Sequential switch without full-page reload
  const switchAccount = useCallback(
    async (targetAccount?: RememberedAccount) => {
      setLifecycle("SWITCHING_ACCOUNT");
      setAccountSwitcherOpen(false);

      try {
        try {
          supabase.auth.stopAutoRefresh();
        } catch {}
        const { data: sessionData } = await supabase.auth.getSession();
        const activeSession = sessionData?.session;
        const activeUserId = activeSession?.user?.id || user?.id;
        if (activeUserId && activeSession?.refresh_token) {
          let userE2eeKey: string | undefined;
          try {
            userE2eeKey =
              (typeof window !== "undefined"
                ? window.localStorage.getItem(`focentia_recovery_key_${activeUserId}`) ||
                  window.localStorage.getItem(`focusforge_recovery_key_${activeUserId}`) ||
                  undefined
                : undefined) || undefined;
          } catch {}
          await accountManager.saveSecureCredential(
            activeUserId,
            activeSession.refresh_token,
            userE2eeKey
          );
          accountManager.markAccountLoggedOut(activeUserId);
        }
        await cleanupClientUserSession(false);
        await authService.clearLocalSessionOnly();
      } catch (err) {
        console.warn("[AuthContext] Switch account sign out warning:", err);
      }

      setRememberedAccounts(accountManager.getRememberedAccounts());

      setUser(null);
      setLifecycle("UNAUTHENTICATED");

      if (targetAccount) {
        router.push(`/login?email=${encodeURIComponent(targetAccount.email)}`);
      } else {
        router.push("/login");
      }
    },
    [cleanupClientUserSession, router, user?.id]
  );

  const updateUserProfile = useCallback(
    async (data: Partial<User>): Promise<boolean> => {
      if (!user) return false;
      // Optimistic instant update of local user state
      const optimisticUser: User = { ...user, ...data };
      setUser(optimisticUser);
      try {
        accountManager.saveRememberedAccount({
          id: optimisticUser.id,
          email: optimisticUser.identifier || optimisticUser.email || "",
          displayName: optimisticUser.displayName || "User",
          fullName: optimisticUser.fullName,
          avatarUrl: optimisticUser.avatarUrl,
          authMethod: optimisticUser.authMethod || "email",
          lastUsedAt: new Date().toISOString(),
        });
        setRememberedAccounts(accountManager.getRememberedAccounts());
      } catch {}

      try {
        const res = await authService.updateUserProfile(user.id, data);
        if (res.success && res.user) {
          setUser(res.user);
          return true;
        }
        return Boolean(res.success);
      } catch (err) {
        console.warn("[AuthContext] Background profile sync warning:", err);
        return true; // Retain optimistic update locally
      }
    },
    [user]
  );

  const handleConfirmGuestTransition = () => {
    setGuestTransitionWarningOpen(false);
    if (pendingAuthActionRef.current) {
      pendingAuthActionRef.current();
      pendingAuthActionRef.current = null;
    }
  };

  const handleCancelGuestTransition = () => {
    setGuestTransitionWarningOpen(false);
    pendingAuthActionRef.current = null;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isGuest: !user && lifecycle === "GUEST",
        isLoading: lifecycle === "INITIALIZING",
        lifecycle,
        isGuestModeDisabled,
        rememberedAccounts,
        authTransitionPending,
        setAuthTransitionPending,
        authModal,
        authGuardModal,
        logoutConfirmOpen,
        accountSwitcherOpen,
        guestTransitionWarningOpen,
        openAuth,
        closeAuth,
        setAuthView,
        openAuthGuard,
        closeAuthGuard,
        openAccountSwitcher,
        closeAccountSwitcher,
        switchAccount,
        removeRememberedAccount,
        requireAuth,
        loginWithCredentials,
        loginWithSavedAccount,
        loginWithGoogle,
        enterGuestMode,
        logout,
        promptLogout,
        confirmLogout,
        cancelLogout,
        updateUserProfile,
        onAuthSuccess,
      }}
    >
      {children}

      {/* Permanent One-Way Guest Transition Confirmation Modal */}
      <GuestTransitionModal
        isOpen={guestTransitionWarningOpen}
        onContinue={handleConfirmGuestTransition}
        onCancel={handleCancelGuestTransition}
      />

      {/* Unlimited Multi-Account Switcher Modal */}
      <AccountSwitcherModal
        isOpen={accountSwitcherOpen}
        onClose={closeAccountSwitcher}
        currentUserId={user?.id}
        accounts={rememberedAccounts}
        onSelectAccount={(account) => switchAccount(account)}
        onAddNewAccount={() => switchAccount()}
        onRemoveAccount={removeRememberedAccount}
      />
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
