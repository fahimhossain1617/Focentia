import { createClient } from "@supabase/supabase-js";
import { supabase, supabaseUrl, supabaseAnonKey } from "../lib/supabaseClient";
import { isNativePlatform, resolveApiUrl } from "../lib/backendUrl";
import { User, AuthSession } from "../types";

function mapSupabaseUserToUser(supabaseUser: any, authMethod: 'email' | 'google' = 'email'): User {
  const meta = supabaseUser.user_metadata || {};
  const effectiveName = meta.full_name || meta.display_name || meta.name || supabaseUser.email?.split('@')[0] || 'User';

  return {
    id: supabaseUser.id,
    identifier: supabaseUser.email || '',
    email: supabaseUser.email || '',
    authMethod: supabaseUser.app_metadata?.provider === 'google' ? 'google' : authMethod,
    displayName: effectiveName,
    fullName: meta.full_name || meta.name || effectiveName,
    avatarUrl: meta.avatar_url,
    createdAt: supabaseUser.created_at,
  };
}

export const LIVE_SITE_URL = 'https://focentia.vercel.app';

/**
 * Returns a valid absolute redirect URL for Supabase Auth flows (OAuth, OTP, Password Reset).
 */
export function getAuthRedirectUrl(path: string = '/auth/callback'): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;

  if (!isNativePlatform() && typeof window !== 'undefined' && window.location?.origin) {
    const origin = window.location.origin.replace(/\/$/, '');
    if (!origin.includes('focus-forge-fahimhossain1617')) {
      return `${origin}${cleanPath}`;
    }
  }

  const envUrl = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    ''
  ).trim();
  if (envUrl && !envUrl.includes('focus-forge-fahimhossain1617')) {
    const formatted =
      envUrl.startsWith('http://') || envUrl.startsWith('https://')
        ? envUrl
        : `https://${envUrl}`;
    return `${formatted.replace(/\/$/, '')}${cleanPath}`;
  }

  return `${LIVE_SITE_URL}${cleanPath}`;
}

export const authService = {
  async getSession(): Promise<AuthSession> {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session || !session.user) return { user: null, rememberMe: false };
      return {
        user: mapSupabaseUserToUser(session.user),
        rememberMe: true,
        token: session.access_token,
        expiresAt: new Date((session.expires_at || 0) * 1000).toISOString()
      };
    } catch {
      return { user: null, rememberMe: false };
    }
  },

  async clearSession(scope: 'local' | 'global' = 'local'): Promise<void> {
    try {
      await supabase.auth.signOut({ scope });
    } catch (err) {
      console.warn("[authService] SignOut warning:", err);
    }
  },

  /**
   * Clears the active session locally on this device WITHOUT calling the Supabase
   * /logout endpoint (so the saved refresh token remains valid for 30-day one-tap login).
   * Stops auto-refresh, removes stored auth keys, and notifies local SIGNED_OUT listeners.
   */
  async clearLocalSessionOnly(): Promise<void> {
    try {
      supabase.auth.stopAutoRefresh();
    } catch {}
    try {
      const clientAny = supabase.auth as unknown as {
        _removeSession?: () => Promise<void>;
        storageKey?: string;
      };
      if (typeof clientAny._removeSession === "function") {
        await clientAny._removeSession();
        return;
      }
      if (typeof window !== "undefined") {
        const key = clientAny.storageKey;
        if (key) {
          window.localStorage.removeItem(key);
          window.localStorage.removeItem(`${key}-user`);
          window.localStorage.removeItem(`${key}-code-verifier`);
        }
      }
    } catch {
      if (typeof window !== "undefined") {
        try {
          for (let i = window.localStorage.length - 1; i >= 0; i--) {
            const k = window.localStorage.key(i);
            if (k && /^sb-.*-auth-token/.test(k)) {
              window.localStorage.removeItem(k);
            }
          }
        } catch {}
      }
    }
  },

  /**
   * Best-effort revocation of a specific saved account's session on the server
   * when the user explicitly taps the trash icon to remove that saved account.
   * Uses an isolated non-persisting client so the currently active user is never disturbed.
   */
  async revokeSavedTokenOnServer(refreshToken: string): Promise<void> {
    if (!refreshToken) return;
    try {
      const tempClient = createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: `focentia_revoke_tmp_${Date.now()}`,
        },
      });
      const { data, error } = await tempClient.auth.refreshSession({ refresh_token: refreshToken });
      if (!error && data?.session) {
        await tempClient.auth.signOut({ scope: "local" }).catch(() => {});
      }
    } catch {
      // Best-effort network revoke; local Keystore copy is already deleted.
    }
  },

  async restoreSavedSession(
    refreshToken: string,
    expectedUserId: string
  ): Promise<{
    success: boolean;
    user?: User;
    refreshToken?: string;
    revoked?: boolean;
    networkError?: boolean;
    error?: string;
  }> {
    if (!refreshToken || !expectedUserId) {
      return { success: false, revoked: true };
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return { success: false, networkError: true, error: "No internet, try again." };
    }
    try {
      const { data, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken });
      if (error || !data?.session?.user) {
        const msg = String(error?.message || "").toLowerCase();
        const status = (error as { status?: number } | null)?.status;
        const isNetwork =
          !error
            ? false
            : status === 0 ||
              (typeof status === "number" && status >= 500) ||
              msg.includes("failed to fetch") ||
              msg.includes("network") ||
              msg.includes("timeout") ||
              msg.includes("abort") ||
              msg.includes("offline") ||
              msg.includes("fetch error");
        if (isNetwork) {
          return {
            success: false,
            networkError: true,
            error: "No internet, try again.",
          };
        }
        return {
          success: false,
          revoked: true,
        };
      }
      // Strict data isolation: never allow a token to restore a different account
      if (data.session.user.id !== expectedUserId) {
        await this.clearLocalSessionOnly();
        return {
          success: false,
          revoked: true,
        };
      }
      try {
        supabase.auth.startAutoRefresh();
      } catch {}
      return {
        success: true,
        user: mapSupabaseUserToUser(data.session.user),
        refreshToken: data.session.refresh_token,
      };
    } catch (err: any) {
      const msg = String(err?.message || "").toLowerCase();
      const isNetwork =
        msg.includes("failed to fetch") ||
        msg.includes("network") ||
        msg.includes("timeout") ||
        msg.includes("abort") ||
        msg.includes("offline");
      if (isNetwork) {
        return {
          success: false,
          networkError: true,
          error: "No internet, try again.",
        };
      }
      return {
        success: false,
        revoked: true,
      };
    }
  },

  async logoutUser(): Promise<void> {
    await this.clearSession('local');
  },

  // ==========================================
  // LOGIN FLOW (Email + Password)
  // ==========================================
  async validateCredentials(email: string, password: string, rememberMe: boolean = true): Promise<{
    success: boolean;
    user?: User;
    error?: string;
    isUnconfirmed?: boolean;
  }> {
    const cleanEmail = email.trim().toLowerCase();
    const res = await supabase.auth.signInWithPassword({ email: cleanEmail, password });

    if (res.error) {
      const msg = res.error.message.toLowerCase();
      const isUnconfirmed = msg.includes("email not confirmed") || msg.includes("confirm your email") || msg.includes("unverified");
      return {
        success: false,
        error: res.error.message,
        isUnconfirmed,
      };
    }

    if (res.data.user) {
      try {
        supabase.auth.startAutoRefresh();
      } catch {}
      return { success: true, user: mapSupabaseUserToUser(res.data.user, 'email') };
    }

    return { success: false, error: "Login failed." };
  },

  // ==========================================
  // SIGNUP FLOW (Pre-Verification: Zero DB writes until OTP verified!)
  // ==========================================
  async signUp(
    fullName: string,
    email: string,
    password: string,
    dateOfBirth?: string,
    legalConsent?: { termsAccepted?: boolean; termsAcceptedAt: string; termsVersion: string }
  ): Promise<{
    success: boolean;
    user?: User;
    session?: any;
    error?: string;
  }> {
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = fullName.trim();
    const cleanDob = dateOfBirth?.trim() || undefined;

    try {
      const resp = await fetch(resolveApiUrl('/api/auth/pre-signup'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: cleanName,
          email: cleanEmail,
          password,
          ...(cleanDob ? { dateOfBirth: cleanDob } : {}),
          ...(legalConsent
            ? {
                termsAccepted: legalConsent.termsAccepted ?? true,
                termsAcceptedAt: legalConsent.termsAcceptedAt,
                termsVersion: legalConsent.termsVersion,
              }
            : {}),
        }),
      });

      const data = await resp.json();

      if (!resp.ok || !data.success) {
        return { success: false, error: data.error || 'Failed to initiate signup verification.' };
      }

      return {
        success: true,
      };
    } catch (err: any) {
      console.error('[authService.signUp] API error, falling back to client signup:', err);
      // Fallback to direct client signup if API is unreachable
      const redirectUrl = getAuthRedirectUrl('/auth/callback');
      const res = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: {
            full_name: cleanName,
            display_name: cleanName,
            ...(cleanDob ? { date_of_birth: cleanDob, dob: cleanDob } : {}),
          },
          emailRedirectTo: redirectUrl,
        }
      });

      if (res.error) {
        return { success: false, error: res.error.message };
      }

      return {
        success: true,
        user: res.data.user ? mapSupabaseUserToUser(res.data.user, 'email') : undefined,
        session: res.data.session,
      };
    }
  },

  // ==========================================
  // OTP VERIFICATION (6-digit code)
  // ==========================================
  async verifyOtp(
    email: string,
    token: string,
    type: 'signup' | 'recovery' | 'email' = 'signup'
  ): Promise<{ success: boolean; error?: string; isExpired?: boolean; user?: User }> {
    const cleanEmail = email.trim().toLowerCase();
    const cleanToken = token.trim();

    // 1. If signup, verify via pre-verification endpoint first
    if (type === 'signup') {
      try {
        const resp = await fetch(resolveApiUrl('/api/auth/verify-signup'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, otp: cleanToken }),
        });
        const data = await resp.json();

        if (resp.ok && data.success) {
          if (data.session?.access_token && data.session?.refresh_token) {
            const sessionRes = await supabase.auth.setSession({
              access_token: data.session.access_token,
              refresh_token: data.session.refresh_token,
            });
            if (sessionRes.data?.user) {
              return { success: true, user: mapSupabaseUserToUser(sessionRes.data.user, 'email') };
            }
          }
          // Legacy credentials fallback (if returned by older servers)
          if (data.credentials?.password) {
            const loginRes = await supabase.auth.signInWithPassword({
              email: cleanEmail,
              password: data.credentials.password,
            });

            if (loginRes.data?.user) {
              return { success: true, user: mapSupabaseUserToUser(loginRes.data.user, 'email') };
            }
          }
          return { success: true };
        } else if (data.isExpired) {
          return { success: false, error: data.error || 'Verification code has expired.', isExpired: true };
        } else if (data.error && !data.error.includes('No pending registration')) {
          return { success: false, error: data.error };
        }
      } catch (e) {
        console.warn('[authService.verifyOtp] pre-verification verify fallback:', e);
      }
    }

    // 2. Primary verifyOtp call via Supabase
    let res = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: cleanToken,
      type: type as any,
    });

    // 3. Fallback: if 'signup' fails, try 'email' (magic link/OTP code)
    if (res.error && type === 'signup') {
      const fallbackRes = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanToken,
        type: 'email',
      });
      if (!fallbackRes.error) {
        res = fallbackRes;
      }
    }

    if (res.error) {
      const msg = res.error.message.toLowerCase();
      const isExpired = msg.includes("expired") || msg.includes("timeout");
      return {
        success: false,
        error: res.error.message,
        isExpired,
      };
    }

    if (res.data?.user) {
      return { success: true, user: mapSupabaseUserToUser(res.data.user, 'email') };
    }

    return { success: true };
  },

  // ==========================================
  // RESEND OTP EMAIL
  // ==========================================
  async resendOtp(email: string, type: 'signup' | 'email_change' = 'signup'): Promise<{
    success: boolean;
    error?: string;
  }> {
    const cleanEmail = email.trim().toLowerCase();

    if (type === 'signup') {
      try {
        const resp = await fetch(resolveApiUrl('/api/auth/resend-signup-otp'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail }),
        });
        const data = await resp.json();
        if (resp.ok && data.success) {
          return { success: true };
        } else if (data.error && !data.error.includes('No pending registration')) {
          return { success: false, error: data.error };
        }
      } catch (e) {
        console.warn('[authService.resendOtp] pre-verification resend fallback:', e);
      }
    }

    const redirectUrl = getAuthRedirectUrl('/auth/callback');

    const { error } = await supabase.auth.resend({
      type,
      email: cleanEmail,
      options: {
        emailRedirectTo: redirectUrl,
      }
    });

    if (error) {
      let friendlyMsg = error.message;
      const lower = error.message.toLowerCase();
      if (lower.includes("rate limit") || lower.includes("over_email_send_rate_limit")) {
        friendlyMsg = "Email send limit reached for this hour. Please check your Spam folder or configure Custom SMTP in Supabase Dashboard.";
      }
      return { success: false, error: friendlyMsg };
    }

    return { success: true };
  },

  // ==========================================
  // PASSWORD RECOVERY / FORGOT PASSWORD
  // ==========================================
  async sendPasswordResetEmail(email: string): Promise<{ success: boolean; error?: string }> {
    const cleanEmail = email.trim().toLowerCase();
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(`focusforge_reset_completed_${cleanEmail}`);
      } catch {}
    }
    const redirectUrl = getAuthRedirectUrl('/reset-password');

    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: redirectUrl,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  },

  async requestPasswordResetOtp(email: string, newPassword?: string): Promise<{ success: boolean; error?: string; message?: string }> {
    const cleanEmail = email.trim().toLowerCase();
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(`focusforge_reset_completed_${cleanEmail}`);
      } catch {}
    }
    try {
      const resp = await fetch(resolveApiUrl('/api/auth/request-reset-otp'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, newPassword }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        return { success: false, error: data.error || 'Failed to request password reset code.' };
      }
      return { success: true, message: data.message };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error requesting reset code.' };
    }
  },

  async resendPasswordResetOtp(email: string): Promise<{ success: boolean; error?: string; message?: string }> {
    const cleanEmail = email.trim().toLowerCase();
    try {
      const resp = await fetch(resolveApiUrl('/api/auth/resend-reset-otp'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        return { success: false, error: data.error || 'Failed to resend reset code.' };
      }
      return { success: true, message: data.message };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error resending reset code.' };
    }
  },

  async verifyPasswordResetOtp(
    email: string,
    otp: string,
    newPassword?: string
  ): Promise<{ success: boolean; error?: string; isExpired?: boolean; message?: string }> {
    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = otp.trim();

    try {
      const resp = await fetch(resolveApiUrl('/api/auth/verify-reset-otp'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, otp: cleanOtp, newPassword }),
      });
      const data = await resp.json();

      if (!resp.ok || !data.success) {
        return {
          success: false,
          error: data.error || 'Failed to verify reset code.',
          isExpired: data.isExpired,
        };
      }

      // If user is currently in a Supabase session or if newPassword passed, also update client Supabase session
      if (newPassword) {
        try {
          await supabase.auth.updateUser({ password: newPassword });
        } catch {}
      }

      return { success: true, message: data.message };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error verifying reset code.' };
    }
  },

  async resetPassword(newPassword: string): Promise<{ success: boolean; error?: string }> {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true };
  },

  // Compatibility alias for createAccount
  async createAccount(email: string, password: string, rememberMe: boolean = true): Promise<{ success: boolean; user?: User; session?: any; error?: string }> {
    return this.signUp(email.split('@')[0] || 'User', email, password);
  },

  // Compatibility alias for sendOtp
  async sendOtp(email: string, purpose: 'signup' | 'login' | 'forgot' = 'login'): Promise<{ success: boolean; message: string; error?: string }> {
    if (purpose === 'forgot') {
      const res = await this.sendPasswordResetEmail(email);
      return { success: res.success, message: res.success ? 'Reset email sent' : '', error: res.error };
    }
    const res = await this.resendOtp(email);
    return { success: res.success, message: res.success ? 'OTP sent' : '', error: res.error };
  },

  // Compatibility alias for changePassword
  async changePassword(currentPassword: string, newPassword: string): Promise<{ success: boolean; error?: string; code?: string }> {
    try {
      const { userService } = await import("./userService");
      return await userService.changePassword(currentPassword, newPassword);
    } catch (err: any) {
      return { success: false, error: err.message || "Failed to update password", code: err.code };
    }
  },

  // ==========================================
  // GOOGLE OAUTH (Native Android Credential Manager + Web Fallback)
  // ==========================================
  async loginWithGoogle(rememberMe: boolean = true): Promise<{
    success: boolean;
    cancelled?: boolean;
    redirecting?: boolean;
    user?: User;
    error?: string;
  }> {
    try {
      if (isNativePlatform()) {
        const serverClientId = process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() || "";
        if (!serverClientId) {
          console.warn("[Auth] Missing NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID for native Google Sign-In");
        }

        // Generate cryptographic rawNonce and SHA-256 hex hashedNonce
        // Google ID token receives hashedNonce; Supabase signInWithIdToken verifies against rawNonce
        const randomBytes = new Uint8Array(32);
        window.crypto.getRandomValues(randomBytes);
        const rawNonce = Array.from(randomBytes, (b) => b.toString(16).padStart(2, "0")).join("");
        const encodedNonce = new TextEncoder().encode(rawNonce);
        const digestBuffer = await window.crypto.subtle.digest("SHA-256", encodedNonce);
        const hashedNonce = Array.from(new Uint8Array(digestBuffer), (b) => b.toString(16).padStart(2, "0")).join("");

        const { FocentiaNative } = await import("../plugins/focentia-native");
        let nativeRes;
        try {
          nativeRes = await FocentiaNative.signInWithGoogleNative({
            serverClientId,
            hashedNonce,
          });
        } catch (nativeErr: any) {
          const msg = nativeErr?.message || "";
          if (!serverClientId && (nativeErr?.code === "MISSING_CLIENT_ID" || /client id/i.test(msg))) {
            return {
              success: false,
              error: "Google Sign-In is not configured (missing NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID).",
            };
          }
          throw nativeErr;
        }

        if (nativeRes.cancelled) {
          return { success: false, cancelled: true };
        }

        if (!nativeRes.idToken) {
          return { success: false, error: "No Google ID token returned." };
        }

        const { data, error } = await supabase.auth.signInWithIdToken({
          provider: "google",
          token: nativeRes.idToken,
          nonce: rawNonce,
        });

        if (error) {
          return { success: false, error: error.message };
        }

        if (data?.user) {
          return { success: true, user: mapSupabaseUserToUser(data.user, "google") };
        }

        return { success: false, error: "Supabase did not return a user session." };
      }

      const redirectUrl = getAuthRedirectUrl('/auth/callback');

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectUrl,
          queryParams: {
            access_type: 'offline',
            prompt: 'consent',
          },
        }
      });

      if (error) return { success: false, error: error.message };
      if (!data?.url) {
        return { success: false, error: "Google OAuth redirect URL was not returned." };
      }
      return { success: true, redirecting: true };
    } catch (err: any) {
      return { success: false, error: err?.message || "Google sign-in error" };
    }
  },

  async getUserProfile(userId: string): Promise<User | null> {
    const { userService } = await import("./userService");
    return await userService.fetchUserProfile(userId);
  },

  async updateUserProfile(userId: string, data: Partial<User>): Promise<{ success: boolean; user?: User; error?: string }> {
    const { userService } = await import("./userService");
    return await userService.updateUserProfile(userId, data);
  }
};
