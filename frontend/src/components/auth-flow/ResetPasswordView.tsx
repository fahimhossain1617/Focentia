'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { motion, useReducedMotion } from 'motion/react';
import { Check, Eye, EyeOff } from 'lucide-react';
import GloryWrapper from '@/components/auth-flow/GloryWrapper';
import PasswordChecklist from '@/components/auth-flow/PasswordChecklist';
import { FixedBackButton } from '@/components/auth-flow/ProgressSegments';
import SilkWaveBackground from '@/components/auth-flow/SilkWaveBackground';
import { useVisualViewport } from '@/hooks/useVisualViewport';
import { supabase } from '@/lib/supabaseClient';
import { authService } from '@/services/authService';
import { useAppContext } from '@/context/AppContext';
import { resolveIsLightTheme } from '@/utils/resolveTheme';
import { formatAuthErrorMessage, validateResetPassword, type GloryMood } from '@/lib/auth-flow/validation';
import './authFlow.css';

const EASE_SMOOTH: [number, number, number, number] = [0.22, 1, 0.36, 1];

type ResetViewState = 'checking' | 'valid' | 'expired' | 'success';

function resolveAuthIsDark(): boolean {
  if (typeof window !== 'undefined') {
    return localStorage.getItem('focentia_manual_theme_v1') === 'dark';
  }
  return false;
}

export default function ResetPasswordView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const prefersReducedMotion = useReducedMotion();
  const vp = useVisualViewport();
  const { state } = useAppContext();

  const [isDark, setIsDark] = useState<boolean>(() => resolveAuthIsDark());

  useEffect(() => {
    setIsDark(resolveAuthIsDark());
  }, [state?.theme?.mode]);

  // Isolate auth screen typography and background from app-wide globals.css !important rules
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.dataset.ffAuthFlow = 'true';
    root.dataset.theme = isDark ? 'dark' : 'light';
    root.classList.toggle('dark', isDark);
    root.classList.toggle('light', !isDark);
    root.style.colorScheme = isDark ? 'dark' : 'light';
    return () => {
      delete root.dataset.ffAuthFlow;
    };
  }, [isDark]);

  const isCompactHeight = vp.visualHeight < 740;
  const isVeryCompactHeight = vp.visualHeight < 650;

  const [viewState, setViewState] = useState<ResetViewState>('checking');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordTyping, setPasswordTyping] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [shakeSeq, setShakeSeq] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [jumpTrigger, setJumpTrigger] = useState(0);
  const [recoveryEmail, setRecoveryEmail] = useState('');

  // Exchange Supabase recovery token / code / hash for an active recovery session
  useEffect(() => {
    let active = true;

    async function verifyRecoverySession() {
      const code = searchParams?.get('code');
      const tokenHash = searchParams?.get('token_hash');
      const typeParam = searchParams?.get('type');
      const emailParam = searchParams?.get('email');
      const queryError = searchParams?.get('error') || searchParams?.get('error_code');
      if (emailParam && active) {
        setRecoveryEmail(emailParam.trim().toLowerCase());
      }

      const hash = typeof window !== 'undefined' ? window.location.hash : '';
      const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
      const hashError = hashParams.get('error') || hashParams.get('error_code');
      const hashAccessToken = hashParams.get('access_token');
      const hashRefreshToken = hashParams.get('refresh_token');
      const hashType = hashParams.get('type');
      const hasAccessTokenInHash = Boolean(hashAccessToken) || hash.includes('access_token=');
      const isRecoveryHash = hasAccessTokenInHash && (hashType === 'recovery' || hash.includes('type=recovery'));

      if (queryError || hashError) {
        if (active) setViewState('expired');
        return;
      }

      let recoveryTokenPresent = Boolean(code || (tokenHash && typeParam === 'recovery') || isRecoveryHash);

      try {
        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) {
            if (active) setViewState('expired');
            return;
          }
        } else if (tokenHash && typeParam === 'recovery') {
          const { error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: 'recovery',
          });
          if (error) {
            if (active) setViewState('expired');
            return;
          }
        } else if (isRecoveryHash && hashAccessToken && hashRefreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: hashAccessToken,
            refresh_token: hashRefreshToken,
          });
          if (error) {
            if (active) setViewState('expired');
            return;
          }
        } else if (hasAccessTokenInHash && hash.includes('type=recovery')) {
          await new Promise((r) => setTimeout(r, 150));
        } else if (typeof window !== 'undefined' && sessionStorage.getItem('focusforge_pending_reset_email') && typeParam === 'recovery') {
          recoveryTokenPresent = true;
        }

        if (!recoveryTokenPresent) {
          if (active) setViewState('expired');
          return;
        }

        // Verify with Supabase Auth server (not cached getSession) so revoked/used links fail cleanly
        const { data: userData, error: userErr } = await supabase.auth.getUser();
        if (!active) return;

        if (!userErr && userData?.user) {
          if (userData.user.email) {
            setRecoveryEmail(userData.user.email.trim().toLowerCase());
          }
          setViewState('valid');
        } else {
          setViewState('expired');
        }
      } catch {
        if (active) setViewState('expired');
      }
    }

    void verifyRecoverySession();

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') {
        if (session?.user?.email) {
          setRecoveryEmail(session.user.email.trim().toLowerCase());
        }
        setViewState((prev) => (prev === 'success' ? 'success' : 'valid'));
      }
    });

    return () => {
      active = false;
      listener?.subscription.unsubscribe();
    };
  }, [searchParams]);

  const returnToLogin = () => {
    router.replace(recoveryEmail ? `/login?email=${encodeURIComponent(recoveryEmail)}` : '/login');
  };

  // Auto-return to Log in shortly after showing tick & "Password updated"
  useEffect(() => {
    if (viewState !== 'success') return;
    const timer = setTimeout(() => {
      returnToLogin();
    }, 1500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewState]);

  const liveMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;
  const displayedError = submitError || (liveMismatch ? 'Passwords don’t match' : null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || viewState !== 'valid') return;
    setPasswordTyping(false);

    const check = validateResetPassword(newPassword, confirmPassword);
    if (!check.valid) {
      setSubmitError(check.error);
      setShakeSeq((s) => s + 1);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await authService.resetPassword(newPassword);
      if (!res.success) {
        const lower = (res.error || '').toLowerCase();
        if (lower.includes('session') || lower.includes('expired') || lower.includes('token')) {
          setViewState('expired');
        } else {
          setSubmitError(formatAuthErrorMessage(res.error, 'Could not update password. Please try again.'));
          setShakeSeq((s) => s + 1);
        }
        return;
      }

      if (typeof window !== 'undefined') {
        try {
          if (recoveryEmail) {
            localStorage.setItem('focusforge_post_reset_email', recoveryEmail);
          }
          await supabase.auth.signOut();
        } catch {}
      }

      setJumpTrigger((j) => j + 1);
      setViewState('success');
    } catch (err: unknown) {
      setSubmitError(formatAuthErrorMessage((err as Error)?.message, 'Failed to update password.'));
      setShakeSeq((s) => s + 1);
    } finally {
      setSubmitting(false);
    }
  };

  const gloryMood: GloryMood = useMemo(() => {
    if (viewState === 'success') return 'celebrate';
    if (viewState === 'expired') return 'sad';
    if (displayedError) return 'sad';
    return 'reassuring';
  }, [displayedError, viewState]);

  const glorySize = useMemo(() => {
    const maxByHeight = Math.floor(vp.visualHeight * 0.34);
    let base: number;
    if (vp.isTwoColumn) {
      if (isVeryCompactHeight) base = 168;
      else if (isCompactHeight) base = 186;
      else if (vp.width >= 1440) base = 216;
      else if (vp.width >= 1024) base = 194;
      else base = 172;
    } else {
      base = isVeryCompactHeight ? 84 : isCompactHeight ? 98 : 114;
    }
    if (vp.keyboardOpen && !vp.isTwoColumn) {
      base = Math.round(base * 0.58);
      return Math.max(66, Math.min(base, maxByHeight));
    }
    return Math.max(68, Math.min(base, maxByHeight));
  }, [isCompactHeight, isVeryCompactHeight, vp.isTwoColumn, vp.keyboardOpen, vp.visualHeight, vp.width]);

  const headlineClass = vp.isTwoColumn
    ? isVeryCompactHeight
      ? 'text-[clamp(26px,2.8vw,34px)] font-normal leading-[1.06] tracking-[-0.022em] text-[var(--text)]'
      : isCompactHeight
        ? 'text-[clamp(30px,3.2vw,38px)] font-normal leading-[1.07] tracking-[-0.022em] text-[var(--text)]'
        : 'text-[clamp(34px,3.6vw,44px)] font-normal leading-[1.08] tracking-[-0.022em] text-[var(--text)]'
    : isVeryCompactHeight
      ? 'text-[clamp(22px,6.3vw,26px)] font-medium leading-[1.12] tracking-[-0.028em] text-[var(--text)]'
      : 'text-[clamp(25px,6.8vw,30px)] font-medium leading-[1.12] tracking-[-0.028em] text-[var(--text)]';

  const subtitleClass = isVeryCompactHeight
    ? 'text-[13.5px] font-normal leading-[1.44] text-[var(--muted)]'
    : 'text-[14.5px] sm:text-[15px] font-normal leading-[1.48] text-[var(--muted)]';

  const inputHeightClass = isVeryCompactHeight ? 'h-[44px]' : isCompactHeight ? 'h-[46px]' : 'h-[50px]';
  const primaryBtnHeightClass = isVeryCompactHeight ? 'h-[48px]' : isCompactHeight ? 'h-[50px]' : 'h-[54px]';

  const cardContainerClass = vp.isTwoColumn
    ? `focentia-desktop-card w-full rounded-[28px] ${
        isVeryCompactHeight ? 'p-4' : isCompactHeight ? 'p-5' : 'p-6'
      }`
    : `focentia-bottom-card relative z-20 w-full rounded-t-[30px] px-[20px] ${
        isVeryCompactHeight
          ? 'pt-5 pb-[max(20px,calc(env(safe-area-inset-bottom)+10px))]'
          : 'pt-6 pb-[max(26px,calc(env(safe-area-inset-bottom)+14px))]'
      }`;

  const renderHeadline = () => (
    <motion.div
      initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: EASE_SMOOTH }}
      className="space-y-1.5"
    >
      {viewState === 'expired' ? (
        <>
          <h1 className={headlineClass}>This link has expired</h1>
          {!vp.keyboardOpen && (
            <p className={subtitleClass}>
              Reset links only stay valid for a short time. Request a new one to continue.
            </p>
          )}
        </>
      ) : viewState === 'success' ? (
        <>
          <h1 className={headlineClass}>Password updated</h1>
          <p className={subtitleClass}>Taking you back to Log in now.</p>
        </>
      ) : (
        <>
          <h1 className={headlineClass}>Set a new password.</h1>
          {!vp.keyboardOpen && (
            <p className={subtitleClass}>
              Choose a password with at least 8 characters.
            </p>
          )}
        </>
      )}
    </motion.div>
  );

  const renderCard = () => {
    if (viewState === 'checking') {
      return (
        <div className={cardContainerClass}>
          <div className="py-8 text-center text-[14.5px] text-[var(--muted)]">
            Checking reset link…
          </div>
        </div>
      );
    }

    if (viewState === 'expired') {
      return (
        <motion.div
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, ease: EASE_SMOOTH }}
          className={cardContainerClass}
          data-testid="reset-expired-state"
        >
          <div className="w-full flex flex-col gap-3">
            <button
              type="button"
              onClick={() => router.push('/login?screen=forgot')}
              className={`focentia-focus ${primaryBtnHeightClass} w-full rounded-full bg-[var(--primary)] text-white text-[16px] font-medium transition-all duration-150 whitespace-nowrap cursor-pointer shadow-[0_10px_24px_-12px_rgba(34,58,94,0.52)] hover:bg-[var(--primary-hover)] active:scale-[0.985]`}
            >
              Request a new link
            </button>
            <button
              type="button"
              onClick={returnToLogin}
              className="focentia-focus min-h-[40px] w-full text-center text-[14px] font-medium text-[var(--fg-accent)] hover:opacity-80 transition-colors cursor-pointer"
            >
              Back to log in
            </button>
          </div>
        </motion.div>
      );
    }

    if (viewState === 'success') {
      return (
        <motion.div
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.32, ease: EASE_SMOOTH }}
          className={cardContainerClass}
          data-testid="reset-success-state"
        >
          <div className="w-full flex flex-col items-center justify-center gap-4 py-5">
            <motion.div
              initial={prefersReducedMotion ? { scale: 1 } : { scale: 0.72, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.42, ease: EASE_SMOOTH }}
              className={`focentia-glass-circle relative w-[78px] h-[78px] rounded-full border-[2.5px] ${
                isDark ? 'border-[#8AAEE0]/85' : 'border-[#3A67B0]/85'
              } flex items-center justify-center`}
            >
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-[3px] rounded-full border ${
                  isDark ? 'border-white/25' : 'border-white/80'
                }`}
              />
              <Check
                className={`relative z-10 w-[34px] h-[34px] ${
                  isDark ? 'text-[#F5F7FA]' : 'text-[#223A5E]'
                }`}
                strokeWidth={2.7}
                aria-hidden="true"
              />
            </motion.div>
            <p className="text-[20px] font-medium tracking-[-0.015em] text-[var(--card-ink)]">
              Password updated
            </p>
            <button
              type="button"
              onClick={returnToLogin}
              className="focentia-focus min-h-[40px] px-3 text-[14px] font-medium text-[var(--fg-accent)] hover:opacity-80 transition-colors cursor-pointer"
            >
              Back to log in
            </button>
          </div>
        </motion.div>
      );
    }

    return (
      <motion.div
        key={`reset-card-${shakeSeq}`}
        animate={
          shakeSeq > 0 && displayedError && !prefersReducedMotion
            ? { x: [0, -10, 10, -7, 7, -3, 3, 0] }
            : { x: 0 }
        }
        transition={{ duration: 0.42, ease: 'easeInOut' }}
        className={cardContainerClass}
      >
        <form
          onSubmit={handleSubmit}
          noValidate
          className={`w-full flex flex-col ${isVeryCompactHeight ? 'gap-2.5' : 'gap-3.5'}`}
        >
          <div className="flex flex-col gap-1">
            <label
              htmlFor="focentia-reset-new-password"
              className="text-[12.5px] font-normal text-[var(--muted)]"
            >
              New password
            </label>
            <div className="relative">
              <input
                id="focentia-reset-new-password"
                name="newPassword"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                disabled={submitting}
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (submitError) setSubmitError(null);
                }}
                onFocus={() => setPasswordTyping(true)}
                onBlur={() => setPasswordTyping(false)}
                placeholder="8 characters or more"
                className={`ff-flow-input focentia-glass-input w-full ${inputHeightClass} rounded-[14px] border pl-4 pr-12 text-[17px] text-[var(--text)] placeholder:text-[var(--muted)]/55 transition-all focus:outline-none focus:ring-2 ${
                  submitError && !liveMismatch
                    ? 'border-[var(--error)] focus:border-[var(--error)] focus:ring-[var(--error)]/20'
                    : 'border-[var(--input-border)] focus:border-[var(--secondary)] focus:ring-[var(--secondary)]/22'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((s) => !s)}
                aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                className="focentia-focus absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full inline-flex items-center justify-center text-[var(--muted)] hover:text-[var(--fg-accent)] cursor-pointer"
              >
                {showNewPassword ? (
                  <EyeOff className="w-[18px] h-[18px]" />
                ) : (
                  <Eye className="w-[18px] h-[18px]" />
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="focentia-reset-confirm-password"
              className="text-[12.5px] font-normal text-[var(--muted)]"
            >
              Confirm password
            </label>
            <div className="relative">
              <input
                id="focentia-reset-confirm-password"
                name="confirmPassword"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                disabled={submitting}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (submitError) setSubmitError(null);
                }}
                onFocus={() => setPasswordTyping(true)}
                onBlur={() => setPasswordTyping(false)}
                placeholder="Re-enter new password"
                className={`ff-flow-input focentia-glass-input w-full ${inputHeightClass} rounded-[14px] border pl-4 pr-12 text-[17px] text-[var(--text)] placeholder:text-[var(--muted)]/55 transition-all focus:outline-none focus:ring-2 ${
                  liveMismatch
                    ? 'border-[var(--error)] focus:border-[var(--error)] focus:ring-[var(--error)]/20'
                    : 'border-[var(--input-border)] focus:border-[var(--secondary)] focus:ring-[var(--secondary)]/22'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((s) => !s)}
                aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                className="focentia-focus absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full inline-flex items-center justify-center text-[var(--muted)] hover:text-[var(--fg-accent)] cursor-pointer"
              >
                {showConfirmPassword ? (
                  <EyeOff className="w-[18px] h-[18px]" />
                ) : (
                  <Eye className="w-[18px] h-[18px]" />
                )}
              </button>
            </div>
          </div>

          <PasswordChecklist
            password={newPassword}
            confirmPassword={confirmPassword}
            highlightMissing={Boolean(submitError)}
          />

          {displayedError && (
            <p
              data-testid="reset-password-error"
              role="alert"
              className="text-[12.5px] leading-[1.35] text-[var(--error)]"
            >
              {displayedError}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className={`focentia-focus ${primaryBtnHeightClass} w-full rounded-full bg-[var(--primary)] text-white text-[16px] font-medium transition-all duration-150 whitespace-nowrap cursor-pointer shadow-[0_10px_24px_-12px_rgba(34,58,94,0.52)] hover:bg-[var(--primary-hover)] active:scale-[0.985] disabled:opacity-60 disabled:cursor-not-allowed`}
          >
            {submitting ? 'Updating password…' : 'Update password'}
          </button>

          <button
            type="button"
            onClick={returnToLogin}
            className="focentia-focus min-h-[40px] w-full text-center text-[14px] font-medium text-[var(--fg-accent)] hover:opacity-80 transition-colors cursor-pointer"
          >
            Back to log in
          </button>
        </form>
      </motion.div>
    );
  };

  return (
    <div
      className="focentia-auth-flow-root relative min-h-dvh w-full overflow-x-hidden"
      data-flow-theme={isDark ? 'dark' : 'light'}
      data-flow-rich={isDark ? 'true' : 'false'}
    >
      <SilkWaveBackground themeMode={isDark ? 'dark-rich' : 'light'} />

      <main
        data-testid="focentia-reset-password"
        data-state={viewState}
        style={{
          minHeight: vp.keyboardOpen ? `${vp.visualHeight}px` : '100dvh',
          height: vp.keyboardOpen ? `${vp.visualHeight}px` : undefined,
        }}
        className="relative z-10 bg-transparent w-full text-[var(--text)] overflow-x-hidden flex flex-col"
      >
        <FixedBackButton onClick={returnToLogin} label="Back to Log in" />

        {vp.isTwoColumn ? (
          <div
            className={`w-full max-w-[1080px] mx-auto flex-1 grid grid-cols-2 items-center gap-8 lg:gap-16 px-6 md:px-10 lg:px-12 ${
              isVeryCompactHeight ? 'pt-2 pb-4' : isCompactHeight ? 'pt-4 pb-6' : 'pt-6 pb-9'
            }`}
          >
            <div className="relative flex items-center justify-center w-full h-full min-h-[200px]">
              <GloryWrapper
                mood={gloryMood}
                lookAt={{ x: 0, y: 0 }}
                size={glorySize}
                eyesClosed={passwordTyping}
                isLight={!isDark}
              />
            </div>

            <div className="w-full max-w-[420px] mx-auto lg:mx-0 flex flex-col gap-5">
              {renderHeadline()}
              <div className="w-full">{renderCard()}</div>
            </div>
          </div>
        ) : (
          <div className="relative flex-1 flex flex-col justify-between w-full">
            <div className="relative z-20 w-full px-[20px] pt-[calc(max(12px,env(safe-area-inset-top))+52px)] flex flex-col gap-4">
              {renderHeadline()}
            </div>

            <div
              className={`relative z-10 flex-1 flex items-center justify-center w-full ${
                vp.keyboardOpen ? 'py-1 min-h-[68px]' : 'py-2 min-h-[104px]'
              }`}
            >
              <GloryWrapper
                mood={gloryMood}
                lookAt={{ x: 0, y: 0 }}
                size={glorySize}
                eyesClosed={passwordTyping}
                isLight={!isDark}
              />
            </div>

            <div className="relative z-20 w-full">{renderCard()}</div>
          </div>
        )}
      </main>
    </div>
  );
}
