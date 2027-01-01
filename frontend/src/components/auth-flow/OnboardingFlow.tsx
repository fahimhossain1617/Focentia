'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { Eye, EyeOff, Trash2, User as UserIcon, Users, X } from 'lucide-react';
import Spinner from '@/components/ui/Spinner';
import GloryWrapper from '@/components/auth-flow/GloryWrapper';
import ProgressSegments, { FixedBackButton } from '@/components/auth-flow/ProgressSegments';
import SlideToStart from '@/components/auth-flow/SlideToStart';
import DateOfBirthWheel from '@/components/auth-flow/DateOfBirthWheel';
import VerifyEmailOtp, { type VerifyOtpResult } from '@/components/auth-flow/VerifyEmailOtp';
import PasswordChecklist from '@/components/auth-flow/PasswordChecklist';
import LegalModal from '@/components/auth/LegalModal';
import { isServerPasswordError } from '@/lib/auth-flow/passwordRules';
import WelcomeLoginTransition, { type WelcomePhase } from '@/components/auth-flow/WelcomeLoginTransition';
import SilkWaveBackground, { type SilkWaveThemeMode } from '@/components/auth-flow/SilkWaveBackground';
import { useVisualViewport } from '@/hooks/useVisualViewport';
import { useSubViewBack } from '@/hooks/useSubViewBack';
import { formatDobIso, getDefaultDob, parseDobIso, type DateOfBirth } from '@/lib/auth-flow/dob';
import {
  CODE_LENGTH,
  NAME_MAX_LENGTH,
  formatAuthErrorMessage,
  getSliderGloryReaction,
  validateCreateAccount,
  validateEmail,
  validateName,
  type GloryMood,
} from '@/lib/auth-flow/validation';
import { authService } from '@/services/authService';
import { onboardingStorage } from '@/services/onboardingStorage';
import { useAuth } from '@/context/AuthContext';
import { useAppContext } from '@/context/AppContext';
import type { User } from '@/types';
import { accountManager, type RememberedAccount } from '@/services/accountManager';
import './authFlow.css';

export type FlowScreenId =
  | 'start'
  | 'name'
  | 'dob'
  | 'login'
  | 'signup'
  | 'verify'
  | 'forgot'
  | 'check-email';

export interface OnboardingFlowProps {
  initialScreen?: FlowScreenId;
  initialEmail?: string;
  /** Demo-only 6-digit OTP code accepted strictly on /onboarding-demo preview */
  demoOtpCode?: string;
  onAuthenticated?: () => void;
  onEnteredGuest?: () => void;
}

const EASE_SMOOTH: [number, number, number, number] = [0.22, 1, 0.36, 1];

const ROTATING_FEATURES = [
  'Social apps blocked while you study.',
  'A focus timer that keeps you honest.',
  'Notes, plans and goals in one place.',
  'An AI tutor that explains until you get it.',
] as const;

/**
 * Strict Theme Rule:
 * - Default is ALWAYS Light.
 * - Ignores prefers-color-scheme and legacy auto-saved focusforge_theme values.
 * - Dark mode applies ONLY when the user manually selected Dark inside the app.
 */
function resolveManualDarkPreference(): boolean {
  if (typeof window !== 'undefined') {
    return localStorage.getItem('focentia_manual_theme_v1') === 'dark';
  }
  return false;
}

/** Solid blue-family Google "G" mark from fosentia.zip (every arc fully and solidly colored) */
function GoogleGLogo({ isDark = false }: { isDark?: boolean }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0 opacity-100"
    >
      <path
        d="M21.805 12.23c0-.72-.065-1.41-.185-2.07H12v3.92h5.495a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.05-4.4 3.05-7.49Z"
        fill={isDark ? '#8AAEE0' : '#223A5E'}
      />
      <path
        d="M12 22.2c2.76 0 5.07-.91 6.76-2.48l-3.3-2.56c-.91.61-2.08.98-3.46.98-2.66 0-4.91-1.8-5.72-4.21H2.87v2.64A10.2 10.2 0 0 0 12 22.2Z"
        fill="#3A67B0"
      />
      <path
        d="M6.28 13.93a6.14 6.14 0 0 1 0-3.86V7.43H2.87a10.2 10.2 0 0 0 0 9.14l3.41-2.64Z"
        fill={isDark ? '#A8C5EE' : '#8AAEE0'}
      />
      <path
        d="M12 5.86c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.06 2.8 14.76 1.8 12 1.8A10.2 10.2 0 0 0 2.87 7.43l3.41 2.64C7.09 7.66 9.34 5.86 12 5.86Z"
        fill={isDark ? '#6E95CE' : '#4A6C9B'}
      />
    </svg>
  );
}

/** Live Name Headline: crisp single-line hero on mobile with eyebrow; preserves spaces verbatim */
function LiveNameHeadline({
  rawName,
  baseHeadlineClass,
  isTwoColumn,
  prefersReducedMotion,
}: {
  rawName: string;
  baseHeadlineClass: string;
  isTwoColumn: boolean;
  prefersReducedMotion: boolean | null;
}) {
  const hasTyped = rawName.trim().length > 0;
  const charCount = Array.from(rawName).length;

  const adaptiveSizeClass =
    charCount > 26
      ? 'text-[clamp(19px,5.2vw,26px)] md:text-[clamp(22px,2.4vw,30px)]'
      : charCount > 16
        ? 'text-[clamp(22px,6vw,29px)] md:text-[clamp(26px,2.8vw,34px)]'
        : '';

  return (
    <div>
      <AnimatePresence mode="wait" initial={false}>
        {!hasTyped ? (
          <motion.div
            key="name-question"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, filter: 'blur(8px)', y: 4 }
            }
            animate={{ opacity: 1, filter: 'blur(0px)', y: 0 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, filter: 'blur(6px)', y: -4 }
            }
            transition={{ duration: 0.24, ease: EASE_SMOOTH }}
          >
            {isTwoColumn ? (
              <h1 className={baseHeadlineClass}>
                <span className="block">First things first.</span>
                <span className="block">What do I call you?</span>
              </h1>
            ) : (
              <div className="space-y-0.5">
                <p className="text-[13.5px] font-medium tracking-[-0.01em] focentia-accent-text">
                  First things first.
                </p>
                <h1 className={baseHeadlineClass}>What do I call you?</h1>
              </div>
            )}
          </motion.div>
        ) : (
          <motion.h1
            key="name-greeting"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, filter: 'blur(8px)', y: 4 }
            }
            animate={{ opacity: 1, filter: 'blur(0px)', y: 0 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, filter: 'blur(6px)', y: -4 }
            }
            transition={{ duration: 0.22, ease: EASE_SMOOTH }}
            className={`${baseHeadlineClass} ${adaptiveSizeClass} whitespace-pre-wrap break-words`}
          >
            {`Hello, ${rawName}.`}
          </motion.h1>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function OnboardingFlow({
  initialScreen = 'start',
  initialEmail = '',
  demoOtpCode,
  onAuthenticated,
  onEnteredGuest,
}: OnboardingFlowProps) {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();
  const vp = useVisualViewport();
  const {
    loginWithCredentials,
    loginWithSavedAccount,
    loginWithGoogle,
    enterGuestMode,
    onAuthSuccess,
    rememberedAccounts,
    removeRememberedAccount,
    setAuthTransitionPending,
  } = useAuth();
  const { state, showToast } = useAppContext();

  const isCompactHeight = vp.visualHeight < 740;
  const isVeryCompactHeight = vp.visualHeight < 650;

  // Read pending profile entered earlier on this device (if any)
  const pendingProfile = useMemo(() => onboardingStorage.getPendingProfile(), []);

  const [screen, setScreen] = useState<FlowScreenId>(initialScreen);
  const [name, setName] = useState<string>(() => pendingProfile?.name || '');
  const [dob, setDob] = useState<DateOfBirth>(() => {
    const parsed = parseDobIso(pendingProfile?.dob);
    return parsed || getDefaultDob();
  });

  // Get Started rotating feature line
  const [featureIdx, setFeatureIdx] = useState(0);

  // Log in form state — NEVER prefilled with demo email or "guest"
  const [loginEmail, setLoginEmail] = useState<string>(() => {
    if (initialEmail && initialEmail.includes('@')) return initialEmail;
    if (typeof window !== 'undefined') {
      const storedReset = localStorage.getItem('focusforge_post_reset_email');
      if (storedReset && storedReset.includes('@')) return storedReset;
    }
    return '';
  });
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginShakeSeq, setLoginShakeSeq] = useState(0);
  const [loginSubmitting, setLoginSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [guestSubmitting, setGuestSubmitting] = useState(false);
  const [loginSuccess, setLoginSuccess] = useState(false);
  const [welcomePhase, setWelcomePhase] = useState<WelcomePhase | null>(null);
  const [welcomeAuthState, setWelcomeAuthState] = useState<'pending' | 'success' | 'error'>('pending');
  const [welcomeUserName, setWelcomeUserName] = useState<string>('');
  const [savedPasswordPlaceholder, setSavedPasswordPlaceholder] = useState(false);
  const [showSavedSheet, setShowSavedSheet] = useState(false);
  const loginPasswordInputRef = useRef<HTMLInputElement>(null);
  const signupErrorRef = useRef<HTMLParagraphElement>(null);
  const screenRef = useRef<FlowScreenId>(screen);
  screenRef.current = screen;
  const flowGenRef = useRef<number>(0);

  const openSavedSheet = useCallback(() => {
    if (rememberedAccounts.length === 0) return;
    setShowSavedSheet(true);
  }, [rememberedAccounts.length]);

  const closeSavedSheet = useCallback(() => {
    setShowSavedSheet(false);
  }, []);

  useSubViewBack({
    active: screen === 'login' && showSavedSheet && rememberedAccounts.length > 0,
    subViewName: 'saved-accounts-sheet',
    onBack: closeSavedSheet,
  });

  useEffect(() => {
    if (!showSavedSheet) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeSavedSheet();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showSavedSheet, closeSavedSheet]);

  useEffect(() => {
    if (showSavedSheet && rememberedAccounts.length === 0) {
      closeSavedSheet();
    }
  }, [showSavedSheet, rememberedAccounts.length, closeSavedSheet]);

  const handleSelectRememberedAccount = useCallback(
    async (account: RememberedAccount) => {
      if (loginSubmitting || welcomePhase !== null) return;
      const isBn =
        state?.lang === 'bn' ||
        (typeof document !== 'undefined' && document.documentElement.lang?.startsWith('bn'));

      setLoginEmail(account.email);
      setLoginError(null);
      setShowLoginPassword(false);
      closeSavedSheet();

      // Check 30-day window first (fast path before asking Keystore)
      if (!accountManager.isWithinSavedWindow(account)) {
        void (async () => {
          try {
            const oldCred = await accountManager.getSecureCredential(account.id);
            if (oldCred.found && oldCred.refreshToken) {
              const { authService } = await import('@/services/authService');
              await authService.revokeSavedTokenOnServer(oldCred.refreshToken);
            }
          } catch {}
          await accountManager.deleteSecureCredential(account.id);
        })();
        setSavedPasswordPlaceholder(false);
        setLoginPassword('');
        setLoginError(null);
        if (account.authMethod === 'google') {
          void loginWithGoogle();
          return;
        }
        setTimeout(() => {
          loginPasswordInputRef.current?.focus();
        }, 120);
        return;
      }

      // Check if an encrypted Android Keystore credential exists for this account
      const cred = await accountManager.getSecureCredential(account.id);
      if (cred.expired || !cred.found || !cred.refreshToken) {
        setSavedPasswordPlaceholder(false);
        setLoginPassword('');
        setLoginError(null);
        if (account.authMethod === 'google') {
          void loginWithGoogle();
          return;
        }
        setTimeout(() => {
          loginPasswordInputRef.current?.focus();
        }, 120);
        return;
      }

      // Within 30 days & Keystore credential present:
      // Show masked dots placeholder (eye closed & disabled), DO NOT open keyboard, play login animation at once!
      const resolvedName =
        account.displayName || account.fullName || account.email.split('@')[0] || '';
      setSavedPasswordPlaceholder(true);
      setLoginPassword('');
      setPasswordTyping(false);
      setActiveFieldFocused(false);
      (document.activeElement as HTMLElement | null)?.blur?.();

      setWelcomeUserName(resolvedName);
      setLoginSubmitting(true);
      setAuthTransitionPending(true);
      setWelcomeAuthState('pending');
      setWelcomePhase('pressed');

      try {
        const res = await loginWithSavedAccount(account.id);
        if (res.success && res.user) {
          setWelcomeUserName(res.user.displayName || res.user.fullName || resolvedName);
          setLoginSuccess(true);
          setWelcomeAuthState('success');
        } else if (res.networkError) {
          // Network failure: keep token intact and show a simple retry message
          setAuthTransitionPending(false);
          setLoginSuccess(false);
          setWelcomeAuthState('error');
          setWelcomePhase(null);
          setSavedPasswordPlaceholder(false);
          setLoginPassword('');
          setLoginError(
            isBn
              ? 'ইন্টারনেট নেই, আবার চেষ্টা করুন।'
              : 'No internet, try again.'
          );
        } else {
          // Expired / revoked / password changed: show normal password screen with NO error message
          // (for Google accounts, start Google sign-in instead of asking for a password).
          setAuthTransitionPending(false);
          setLoginSuccess(false);
          setWelcomeAuthState('pending');
          setWelcomePhase(null);
          setSavedPasswordPlaceholder(false);
          setLoginPassword('');
          setLoginError(null);
          if (account.authMethod === 'google') {
            void loginWithGoogle();
            return;
          }
          setTimeout(() => {
            loginPasswordInputRef.current?.focus();
          }, 120);
        }
      } catch {
        setAuthTransitionPending(false);
        setLoginSuccess(false);
        setWelcomeAuthState('pending');
        setWelcomePhase(null);
        setSavedPasswordPlaceholder(false);
        setLoginPassword('');
        setLoginError(null);
        if (account.authMethod === 'google') {
          void loginWithGoogle();
          return;
        }
        setTimeout(() => {
          loginPasswordInputRef.current?.focus();
        }, 120);
      } finally {
        setLoginSubmitting(false);
      }
    },
    [
      closeSavedSheet,
      loginSubmitting,
      loginWithGoogle,
      loginWithSavedAccount,
      setAuthTransitionPending,
      state?.lang,
      welcomePhase,
    ]
  );

  // Forgot password & Check inbox state
  const [forgotEmail, setForgotEmail] = useState<string>(() =>
    initialEmail && initialEmail.includes('@') ? initialEmail : ''
  );
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [forgotShakeSeq, setForgotShakeSeq] = useState(0);
  const [forgotSubmitting, setForgotSubmitting] = useState(false);
  const [resetSentEmail, setResetSentEmail] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resendingReset, setResendingReset] = useState(false);

  // Create account form state
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupConfirm, setSignupConfirm] = useState('');
  const [signupAttemptedSubmit, setSignupAttemptedSubmit] = useState(false);
  const [signupConsentChecked, setSignupConsentChecked] = useState(false);
  const [legalModalTab, setLegalModalTab] = useState<'terms' | 'privacy' | null>(null);
  const [showSignupPassword, setShowSignupPassword] = useState(false);
  const [showSignupConfirm, setShowSignupConfirm] = useState(false);
  const [signupError, setSignupError] = useState<string | null>(null);
  const [signupShakeSeq, setSignupShakeSeq] = useState(0);
  const [signupSubmitting, setSignupSubmitting] = useState(false);

  // Verify email state
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState<string>(() => {
    if (initialEmail && initialEmail.includes('@')) return initialEmail;
    if (typeof window !== 'undefined') {
      const stored = sessionStorage.getItem('focusforge_pending_email') || '';
      if (stored.includes('@')) return stored;
    }
    return '';
  });
  const [verifyErrorFlash, setVerifyErrorFlash] = useState(false);
  const [verifySuccess, setVerifySuccess] = useState(false);
  const [otpResendCooldown, setOtpResendCooldown] = useState(0);
  const verifiedUserRef = useRef<User | null>(null);

  // Choreographed ~1s transition state
  const [isExiting, setIsExiting] = useState(false);
  const [transitionEyesClosed, setTransitionEyesClosed] = useState(false);
  const [dimmedControl, setDimmedControl] = useState<string | null>(null);
  const transitionTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  // Calm, mature Glory eye-focus states (NO cursor tracking, NO bouncing/shaking)
  const [wheelLook, setWheelLook] = useState<{ x: number; y: number }>({ x: 0, y: 0.62 });
  const [sliderProgress, setSliderProgress] = useState(0);
  const [sliderDragging, setSliderDragging] = useState(false);
  const [sliderCompleted, setSliderCompleted] = useState(false);
  const [nameFocused, setNameFocused] = useState(false);
  const [activeFieldFocused, setActiveFieldFocused] = useState(false);
  const [passwordTyping, setPasswordTyping] = useState(false);
  const [welcomeGlanceDown, setWelcomeGlanceDown] = useState(false);
  const [loginGlanceForm, setLoginGlanceForm] = useState(false);

  const verifyErrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Strict theme rule: default is ALWAYS Light; Onboarding is ALWAYS Light.
  // Auth screens use Dark Mode ONLY if user manually chose Dark inside the app.
  const [manualDarkPref, setManualDarkPref] = useState<boolean>(() =>
    resolveManualDarkPreference()
  );

  useEffect(() => {
    setManualDarkPref(resolveManualDarkPreference());
  }, [state?.theme?.mode]);

  const isOnboardingStep = screen === 'start' || screen === 'name' || screen === 'dob';
  const isFlowDark = !isOnboardingStep && manualDarkPref;
  const isRichDarkScreen = isFlowDark && (screen === 'forgot' || screen === 'check-email');
  const silkThemeMode: SilkWaveThemeMode = isFlowDark
    ? isRichDarkScreen
      ? 'dark-rich'
      : 'dark'
    : 'light';

  // Isolate auth flow from globals.css !important h1/main overrides & sync theme-color
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.dataset.ffAuthFlow = 'true';
    const hex = isFlowDark ? (isRichDarkScreen ? '#0A1428' : '#0A1224') : '#C9DBF2';
    root.dataset.theme = isFlowDark ? 'dark' : 'light';
    root.classList.toggle('dark', isFlowDark);
    root.classList.toggle('light', !isFlowDark);
    root.style.colorScheme = isFlowDark ? 'dark' : 'light';
    const ffTheme = document.getElementById('ff-theme-color');
    if (ffTheme) ffTheme.setAttribute('content', hex);
    return () => {
      delete root.dataset.ffAuthFlow;
    };
  }, [isFlowDark, isRichDarkScreen]);

  const clearTransitionTimers = useCallback(() => {
    transitionTimersRef.current.forEach((t) => clearTimeout(t));
    transitionTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearTransitionTimers();
      if (verifyErrorTimerRef.current) clearTimeout(verifyErrorTimerRef.current);
    };
  }, [clearTransitionTimers]);

  // Support optional ?screen=... query params when accessed directly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const screenParam = params.get('screen') || params.get('view');
    const emailParam = params.get('email');
    if (emailParam && emailParam.includes('@')) {
      const clean = emailParam.trim().toLowerCase();
      setLoginEmail((prev) => prev || clean);
      setPendingVerifyEmail((prev) => prev || clean);
      setForgotEmail((prev) => prev || clean);
      setResetSentEmail((prev) => prev || clean);
    }
    if (screenParam === 'start') {
      setScreen('start');
    } else if (screenParam === 'name') {
      setScreen('name');
    } else if (screenParam === 'dob') {
      setScreen('dob');
    } else if (screenParam === 'forgot') {
      setScreen('forgot');
    } else if (screenParam === 'check-email') {
      setScreen('check-email');
    } else if (screenParam === 'signup') {
      setScreen('signup');
    } else if (screenParam === 'verify') {
      setScreen('verify');
    } else if (screenParam === 'login') {
      setScreen('login');
    }
    if (params.get('reset') === 'success') {
      showToast('Password updated! Log in with your new password.', 'success');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Gentle periodic eye-glance on Welcome screen (invites user down toward Slide to start, then returns calmly)
  useEffect(() => {
    if (screen !== 'start' || sliderDragging || sliderCompleted || prefersReducedMotion) {
      setWelcomeGlanceDown(false);
      return;
    }
    let active = true;
    const timers: Array<ReturnType<typeof setTimeout>> = [];

    const runCycle = () => {
      const t1 = setTimeout(() => {
        if (!active) return;
        setWelcomeGlanceDown(true);
        const t2 = setTimeout(() => {
          if (!active) return;
          setWelcomeGlanceDown(false);
          const t3 = setTimeout(() => {
            if (active) runCycle();
          }, 4800);
          timers.push(t3);
        }, 1800);
        timers.push(t2);
      }, 2600);
      timers.push(t1);
    };

    runCycle();
    return () => {
      active = false;
      timers.forEach(clearTimeout);
    };
  }, [prefersReducedMotion, screen, sliderCompleted, sliderDragging]);

  // Gentle periodic eye-glance on Login screen toward the form every ~5.5s
  useEffect(() => {
    if (screen !== 'login' || activeFieldFocused || passwordTyping || loginSuccess || prefersReducedMotion) {
      setLoginGlanceForm(false);
      return;
    }
    let active = true;
    const timers: Array<ReturnType<typeof setTimeout>> = [];

    const runCycle = () => {
      const t1 = setTimeout(() => {
        if (!active) return;
        setLoginGlanceForm(true);
        const t2 = setTimeout(() => {
          if (!active) return;
          setLoginGlanceForm(false);
          const t3 = setTimeout(() => {
            if (active) runCycle();
          }, 4600);
          timers.push(t3);
        }, 1700);
        timers.push(t2);
      }, 2800);
      timers.push(t1);
    };

    runCycle();
    return () => {
      active = false;
      timers.forEach(clearTimeout);
    };
  }, [activeFieldFocused, loginSuccess, passwordTyping, prefersReducedMotion, screen]);

  // 60-second countdown timer on Check your inbox screen
  useEffect(() => {
    if (screen !== 'check-email' || resendCooldown <= 0) return;
    const interval = setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [resendCooldown, screen]);

  // 60-second countdown timer on Verify OTP screen
  useEffect(() => {
    if (screen !== 'verify' || otpResendCooldown <= 0) return;
    const interval = setInterval(() => {
      setOtpResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [otpResendCooldown, screen]);

  // Rotate Get Started feature line smoothly every 2.7 seconds (exact zip timing)
  useEffect(() => {
    if (screen !== 'start') return;
    const interval = setInterval(() => {
      setFeatureIdx((idx) => (idx + 1) % ROTATING_FEATURES.length);
    }, 2700);
    return () => clearInterval(interval);
  }, [screen]);

  const nameValidation = useMemo(() => validateName(name), [name]);

  const completeToDashboard = useCallback(() => {
    if (onAuthenticated) {
      onAuthenticated();
    } else {
      router.replace('/app');
    }
  }, [onAuthenticated, router]);

  const handleInputFocusScroll = useCallback((e: React.FocusEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    setTimeout(() => {
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch {}
    }, 180);
  }, []);

  // Choreographed ~1-second overlapping transition between screens
  const transitionToScreen = useCallback(
    (target: FlowScreenId, triggerControlId?: string) => {
      clearTransitionTimers();
      flowGenRef.current += 1;
      setShowSavedSheet(false);

      if (prefersReducedMotion) {
        setScreen(target);
        setActiveFieldFocused(false);
        setPasswordTyping(false);
        setLoginError(null);
        setSignupError(null);
        setForgotError(null);
        setResendError(null);
        setResendNotice(null);
        setVerifyErrorFlash(false);
        setDimmedControl(null);
        setTransitionEyesClosed(false);
        setIsExiting(false);
        if (target === 'start') {
          setSliderCompleted(false);
          setSliderProgress(0);
          setSliderDragging(false);
        }
        if (target !== 'login') {
          setLoginSuccess(false);
          setWelcomePhase(null);
        }
        if (target !== 'verify') setVerifySuccess(false);
        return;
      }

      if (triggerControlId) setDimmedControl(triggerControlId);
      setTransitionEyesClosed(true);

      const t1 = setTimeout(() => {
        setIsExiting(true);
      }, 100);

      const t2 = setTimeout(() => {
        setScreen(target);
        setActiveFieldFocused(false);
        setPasswordTyping(false);
        setLoginError(null);
        setSignupError(null);
        setForgotError(null);
        setResendError(null);
        setResendNotice(null);
        setVerifyErrorFlash(false);
        setTransitionEyesClosed(false);
        setIsExiting(false);
        setDimmedControl(null);
        if (target === 'start') {
          setSliderCompleted(false);
          setSliderProgress(0);
          setSliderDragging(false);
        }
        if (target !== 'login') {
          setLoginSuccess(false);
          setWelcomePhase(null);
        }
        if (target !== 'verify') setVerifySuccess(false);
      }, 240);

      transitionTimersRef.current.push(t1, t2);
    },
    [clearTransitionTimers, prefersReducedMotion]
  );

  useSubViewBack({
    active: legalModalTab !== null,
    subViewName: 'onboarding-legal-modal',
    onBack: () => setLegalModalTab(null),
  });

  useSubViewBack({
    active: screen !== initialScreen && screen !== 'start',
    subViewName: `onboarding-step-${screen}`,
    onBack: () => {
      const cur = screenRef.current;
      if (cur === 'name') transitionToScreen('start');
      else if (cur === 'dob') transitionToScreen('name');
      else if (cur === 'login') transitionToScreen(initialScreen === 'start' ? 'dob' : initialScreen);
      else if (cur === 'signup' || cur === 'forgot') transitionToScreen('login');
      else if (cur === 'check-email') transitionToScreen('forgot');
      else if (cur === 'verify') transitionToScreen('signup');
    },
  });

  // Screen 0: Slider callbacks
  const handleSliderProgress = useCallback((progress: number, dragging: boolean) => {
    setSliderProgress(progress);
    setSliderDragging(dragging);
  }, []);

  const handleSliderComplete = useCallback(() => {
    setSliderCompleted(true);
    setSliderDragging(false);
    setSliderProgress(1);

    clearTransitionTimers();
    const waitTimer = setTimeout(() => {
      transitionToScreen('name');
    }, 650);
    transitionTimersRef.current.push(waitTimer);
  }, [clearTransitionTimers, transitionToScreen]);

  // Screen 1: Name handlers
  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setName(e.target.value);
  };

  const handleNameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameValidation.valid) return;
    const cleaned = nameValidation.trimmed;
    setName(cleaned);
    onboardingStorage.savePendingProfile({ name: cleaned, dob: formatDobIso(dob) });
    transitionToScreen('dob', 'name-continue');
  };

  // Screen 2: Date of Birth submit -> Onboarding is completed once Login is reached
  const handleDobSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = nameValidation.trimmed || name.trim();
    onboardingStorage.savePendingProfile({ name: cleanedName, dob: formatDobIso(dob) });
    onboardingStorage.markCompleted();
    transitionToScreen('login', 'dob-continue');
  };

  const isAnyLoginBusy =
    loginSubmitting ||
    googleSubmitting ||
    guestSubmitting ||
    loginSuccess ||
    welcomePhase !== null;

  // Screen 3: Real Email + Password Login -> Welcome transition -> Dashboard
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAnyLoginBusy) return;
    setPasswordTyping(false);

    const cleanEmail = loginEmail.trim().toLowerCase();
    if (!validateEmail(cleanEmail)) {
      setLoginError('Please enter a valid email address.');
      setLoginShakeSeq((s) => s + 1);
      return;
    }
    if (!loginPassword) {
      setLoginError('Please enter your password.');
      setLoginShakeSeq((s) => s + 1);
      return;
    }

    setLoginError(null);
    setLoginSubmitting(true);
    setAuthTransitionPending(true);
    setWelcomeUserName(nameValidation.trimmed || name.trim() || cleanEmail.split('@')[0] || '');
    setWelcomeAuthState('pending');
    // Start the zip login animation immediately; real auth runs behind it (no second spinner).
    setWelcomePhase('pressed');
    (document.activeElement as HTMLElement | null)?.blur?.();

    try {
      const res = await loginWithCredentials(cleanEmail, loginPassword, true);
      if (res.success && res.user) {
        const resolvedName =
          nameValidation.trimmed ||
          name.trim() ||
          res.user.displayName ||
          res.user.fullName ||
          '';
        setWelcomeUserName(resolvedName);
        setLoginError(null);
        setLoginSuccess(true);
        setWelcomeAuthState('success');
      } else {
        setAuthTransitionPending(false);
        setLoginSuccess(false);
        setWelcomeAuthState('error');
        setWelcomePhase(null);
        if (res.isUnconfirmed) {
          setPendingVerifyEmail(cleanEmail);
          setLoginError('Your email is not verified yet. Please check your verification code.');
        } else {
          setLoginError(
            formatAuthErrorMessage(res.error, 'Incorrect email or password. Please try again.')
          );
        }
        setLoginShakeSeq((s) => s + 1);
      }
    } catch (err: unknown) {
      setAuthTransitionPending(false);
      setLoginSuccess(false);
      setWelcomeAuthState('error');
      setWelcomePhase(null);
      setLoginError(
        formatAuthErrorMessage((err as Error)?.message, 'Unable to log in right now. Please try again.')
      );
      setLoginShakeSeq((s) => s + 1);
    } finally {
      setLoginSubmitting(false);
    }
  };

  const handleWelcomeComplete = useCallback(() => {
    setLoginSuccess(false);
    setWelcomePhase(null);
    setWelcomeAuthState('pending');
    setSavedPasswordPlaceholder(false);
    setLoginPassword('');
    setAuthTransitionPending(false);
    completeToDashboard();
  }, [completeToDashboard, setAuthTransitionPending]);

  const handleOpenForgotPassword = () => {
    if (isAnyLoginBusy) return;
    if (loginEmail.trim()) {
      setForgotEmail(loginEmail.trim());
    }
    setForgotError(null);
    transitionToScreen('forgot');
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (forgotSubmitting) return;

    const cleanEmail = forgotEmail.trim().toLowerCase();
    if (!validateEmail(cleanEmail)) {
      setForgotError('Please enter a valid email address.');
      setForgotShakeSeq((s) => s + 1);
      return;
    }

    setForgotError(null);
    setForgotSubmitting(true);

    try {
      const res = await authService.sendPasswordResetEmail(cleanEmail);
      if (!res.success) {
        setForgotError(
          formatAuthErrorMessage(res.error, 'Failed to send reset email. Please try again.')
        );
        setForgotShakeSeq((s) => s + 1);
        return;
      }

      if (typeof window !== 'undefined') {
        sessionStorage.setItem('focusforge_pending_reset_email', cleanEmail);
      }
      setResetSentEmail(cleanEmail);
      setResendCooldown(60);
      setResendNotice(null);
      setResendError(null);
      transitionToScreen('check-email', 'forgot-submit');
    } catch (err: unknown) {
      setForgotError(
        formatAuthErrorMessage((err as Error)?.message, 'Failed to send reset link. Please try again.')
      );
      setForgotShakeSeq((s) => s + 1);
    } finally {
      setForgotSubmitting(false);
    }
  };

  const handleResendResetLink = async () => {
    if (resendCooldown > 0 || resendingReset) return;
    const targetEmail = (resetSentEmail || forgotEmail).trim().toLowerCase();
    if (!validateEmail(targetEmail)) return;

    setResendingReset(true);
    setResendError(null);
    setResendNotice(null);
    try {
      const res = await authService.sendPasswordResetEmail(targetEmail);
      if (!res.success) {
        setResendError(formatAuthErrorMessage(res.error, 'Could not resend reset link. Please try again.'));
        return;
      }
      setResendCooldown(60);
      setResendNotice('Reset link sent again.');
    } catch (err: unknown) {
      setResendError(formatAuthErrorMessage((err as Error)?.message, 'Could not resend reset link.'));
    } finally {
      setResendingReset(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (isAnyLoginBusy) return;
    if (screen === 'signup' && !signupConsentChecked) {
      setSignupError('Please agree to the Terms of Service and Privacy Policy to continue.');
      setSignupShakeSeq((s) => s + 1);
      return;
    }
    onboardingStorage.markCompleted();
    setLoginError(null);
    setGoogleSubmitting(true);
    setDimmedControl('login-google');

    try {
      const res = await loginWithGoogle({
        onError: (msg) => {
          setLoginError(formatAuthErrorMessage(msg, 'Google Sign-In failed. Please try again.'));
          setLoginShakeSeq((s) => s + 1);
        },
      });

      if (res.cancelled) {
        setDimmedControl(null);
        return;
      }
      if (res.redirecting) {
        return;
      }
      if (res.success && res.user) {
        completeToDashboard();
      }
    } catch (err: unknown) {
      setLoginError(formatAuthErrorMessage((err as Error)?.message, 'Google Sign-In failed.'));
      setLoginShakeSeq((s) => s + 1);
    } finally {
      setDimmedControl(null);
      setGoogleSubmitting(false);
    }
  };

  const handleGuestContinue = async () => {
    if (isAnyLoginBusy) return;
    setLoginError(null);
    setGuestSubmitting(true);
    setDimmedControl('login-guest');

    try {
      const cleanedName = nameValidation.trimmed || name.trim();
      const dobIso = formatDobIso(dob);
      onboardingStorage.savePendingProfile({ name: cleanedName, dob: dobIso });
      onboardingStorage.markCompleted('guest');
      await enterGuestMode({
        name: cleanedName || undefined,
        dob: dobIso || undefined,
      });
      if (onEnteredGuest) {
        onEnteredGuest();
      } else {
        completeToDashboard();
      }
    } finally {
      setDimmedControl(null);
      setGuestSubmitting(false);
    }
  };

  // Screen 4: Create account -> Backend Pre-Signup -> 6-digit OTP
  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signupSubmitting) return;
    setPasswordTyping(false);

    if (!signupConsentChecked) {
      const isBn =
        state?.lang === 'bn' ||
        (typeof document !== 'undefined' && document.documentElement.lang?.startsWith('bn'));
      setSignupError(
        isBn
          ? 'অনুগ্রহ করে আমাদের Terms of Service এবং Privacy Policy মেনে নিন।'
          : 'Please accept our Terms of Service and Privacy Policy.'
      );
      setSignupShakeSeq((s) => s + 1);
      requestAnimationFrame(() => {
        signupErrorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
      return;
    }

    const check = validateCreateAccount(signupEmail, signupPassword, signupConfirm);
    if (!check.valid) {
      setSignupAttemptedSubmit(true);
      setSignupError(check.error);
      setSignupShakeSeq((s) => s + 1);
      return;
    }
    setSignupAttemptedSubmit(false);

    const consentAcceptedAt = new Date().toISOString();
    const consentVersion = '2026-09';
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(
          'focentia_legal_consent_v1',
          JSON.stringify({ acceptedAt: consentAcceptedAt, policyVersion: consentVersion })
        );
      }
    } catch {}

    const cleanEmail = signupEmail.trim().toLowerCase();
    const cleanedName =
      nameValidation.trimmed ||
      name.trim() ||
      cleanEmail.split('@')[0]?.replace(/[._-]+/g, ' ').trim() ||
      'Focentia User';
    const dobIso = formatDobIso(dob);

    setSignupError(null);
    setSignupSubmitting(true);

    try {
      onboardingStorage.savePendingProfile({ name: cleanedName, dob: dobIso });
      onboardingStorage.markCompleted();

      const res = await authService.signUp(cleanedName, cleanEmail, signupPassword, dobIso, {
        termsAccepted: true,
        termsAcceptedAt: consentAcceptedAt,
        termsVersion: consentVersion,
      });
      if (!res.success) {
        setSignupError(formatAuthErrorMessage(res.error, 'Could not create account. Please try again.'));
        setSignupShakeSeq((s) => s + 1);
        return;
      }

      if (typeof window !== 'undefined') {
        sessionStorage.setItem('focusforge_pending_email', cleanEmail);
        sessionStorage.setItem('focusforge_pending_name', cleanedName);
        sessionStorage.setItem('focusforge_pending_dob', dobIso);
      }

      setPendingVerifyEmail(cleanEmail);
      setLoginEmail(cleanEmail);
      setOtpResendCooldown(60);
      verifiedUserRef.current = null;
      transitionToScreen('verify', 'signup-submit');
    } catch (err: unknown) {
      setSignupError(
        formatAuthErrorMessage((err as Error)?.message, 'Failed to create account. Please try again.')
      );
      setSignupShakeSeq((s) => s + 1);
    } finally {
      setSignupSubmitting(false);
    }
  };

  // Screen 5: Verify email callbacks
  const handleVerifyCode = useCallback(
    async (code: string): Promise<VerifyOtpResult> => {
      if (demoOtpCode) {
        if (code === demoOtpCode) {
          return { ok: true };
        }
        return {
          ok: false,
          error: `Incorrect verification code. Enter ${demoOtpCode} to preview the success animation.`,
        };
      }
      const targetEmail = (pendingVerifyEmail || signupEmail || loginEmail).trim().toLowerCase();
      if (!targetEmail) {
        return { ok: false, error: 'Missing email address. Please sign up again.' };
      }
      try {
        // Keep OnboardingFlow mounted while the OTP circle-to-tick animation finishes
        setAuthTransitionPending(true);
        const res = await authService.verifyOtp(targetEmail, code, 'signup');
        if (!res.success) {
          setAuthTransitionPending(false);
          if (isServerPasswordError(res.error)) {
            setSignupAttemptedSubmit(true);
            setSignupError(
              formatAuthErrorMessage(
                res.error,
                'Password must be at least 8 characters with an uppercase letter, lowercase letter, number, and symbol.'
              )
            );
            setSignupShakeSeq((s) => s + 1);
            transitionToScreen('signup');
            return { ok: false, error: '' };
          }
          return {
            ok: false,
            error: formatAuthErrorMessage(
              res.error,
              res.isExpired
                ? 'Verification code expired. Please resend a new code.'
                : 'Incorrect verification code. Please check and try again.'
            ),
            isExpired: res.isExpired,
          };
        }
        verifiedUserRef.current = res.user || null;
        return { ok: true };
      } catch (err: unknown) {
        setAuthTransitionPending(false);
        return {
          ok: false,
          error: formatAuthErrorMessage((err as Error)?.message, 'Verification failed. Please try again.'),
        };
      }
    },
    [demoOtpCode, loginEmail, pendingVerifyEmail, signupEmail]
  );

  const handleResendOtp = useCallback(async () => {
    if (demoOtpCode) {
      setOtpResendCooldown(60);
      return { ok: true };
    }
    const targetEmail = (pendingVerifyEmail || signupEmail || loginEmail).trim().toLowerCase();
    if (!targetEmail) {
      return { ok: false, error: 'Missing email address.' };
    }
    const res = await authService.resendOtp(targetEmail, 'signup');
    if (!res.success) {
      return { ok: false, error: formatAuthErrorMessage(res.error, 'Could not resend code.') };
    }
    setOtpResendCooldown(60);
    return { ok: true };
  }, [demoOtpCode, loginEmail, pendingVerifyEmail, signupEmail]);

  const handleOtpWrongCode = useCallback(() => {
    setVerifyErrorFlash(true);
    if (verifyErrorTimerRef.current) clearTimeout(verifyErrorTimerRef.current);
    verifyErrorTimerRef.current = setTimeout(() => {
      setVerifyErrorFlash(false);
    }, 1100);
  }, []);

  const handleOtpSuccess = useCallback(async () => {
    setVerifyErrorFlash(false);
    setVerifySuccess(true);

    if (demoOtpCode) {
      completeToDashboard();
      return;
    }

    let authedUser = verifiedUserRef.current;
    if (!authedUser) {
      const session = await authService.getSession();
      authedUser = session.user;
    }

    if (authedUser) {
      onAuthSuccess(authedUser, true);
    }
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('focusforge_pending_email');
    }
    setAuthTransitionPending(false);
    completeToDashboard();
  }, [completeToDashboard, demoOtpCode, onAuthSuccess, setAuthTransitionPending]);

  // Calm, mature Glory eye & expression reactions (zero mouse tracking, zero childish jumps/lines)
  const gloryState = useMemo((): {
    mood: GloryMood;
    lookAt: { x: number; y: number };
  } => {
    const formGaze = vp.isTwoColumn ? { x: 0.72, y: 0.14 } : { x: 0, y: 0.62 };

    if (screen === 'start') {
      if (sliderDragging || sliderCompleted) {
        const react = getSliderGloryReaction(sliderProgress, sliderDragging, sliderCompleted);
        return {
          mood: 'happy',
          lookAt: react.lookAt,
        };
      }
      return {
        mood: 'happy',
        lookAt: welcomeGlanceDown
          ? vp.isTwoColumn
            ? { x: 0.68, y: 0.42 }
            : { x: 0, y: 0.68 }
          : { x: 0, y: 0 },
      };
    }

    if (screen === 'name') {
      return {
        mood: nameValidation.valid && !nameFocused ? 'happy' : 'curious',
        lookAt: nameFocused ? formGaze : { x: 0, y: 0 },
      };
    }

    if (screen === 'dob') {
      return {
        mood: 'curious',
        lookAt: vp.isTwoColumn ? { x: 0.72, y: wheelLook.y * 0.42 } : wheelLook,
      };
    }

    if (screen === 'login') {
      if (loginSuccess) {
        return { mood: 'happy', lookAt: { x: 0, y: 0 } };
      }
      if (loginError) {
        return { mood: 'sad', lookAt: { x: 0, y: 0.2 } };
      }
      return {
        mood: 'hopeful',
        lookAt: activeFieldFocused || loginGlanceForm ? formGaze : { x: 0, y: 0 },
      };
    }

    if (screen === 'signup') {
      if (signupError) {
        return { mood: 'sad', lookAt: { x: 0, y: 0.2 } };
      }
      return {
        mood: 'curious',
        lookAt: activeFieldFocused ? formGaze : { x: 0, y: 0 },
      };
    }

    if (screen === 'forgot') {
      if (forgotError) {
        return { mood: 'sad', lookAt: { x: 0, y: 0.2 } };
      }
      return {
        mood: 'reassuring',
        lookAt: activeFieldFocused ? formGaze : { x: 0, y: 0 },
      };
    }

    if (screen === 'check-email') {
      return {
        mood: 'happy',
        lookAt: { x: 0, y: 0 },
      };
    }

    if (verifySuccess) {
      return { mood: 'happy', lookAt: { x: 0, y: 0 } };
    }
    if (verifyErrorFlash) {
      return { mood: 'sad', lookAt: { x: 0, y: 0.2 } };
    }
    return {
      mood: 'curious',
      lookAt: formGaze,
    };
  }, [
    activeFieldFocused,
    forgotError,
    loginError,
    loginGlanceForm,
    loginSuccess,
    nameFocused,
    nameValidation.valid,
    screen,
    signupError,
    sliderCompleted,
    sliderDragging,
    sliderProgress,
    verifyErrorFlash,
    verifySuccess,
    vp.isTwoColumn,
    welcomeGlanceDown,
    wheelLook,
  ]);

  const eyesClosed = transitionEyesClosed || passwordTyping;

  // Responsive Glory sizing matching the zip on every screen size
  const glorySize = useMemo(() => {
    const maxByHeight = Math.floor(vp.visualHeight * 0.38);
    const isAuthFormScreen =
      screen === 'login' || screen === 'signup' || screen === 'forgot' || screen === 'check-email';
    let base: number;

    if (vp.isTwoColumn) {
      if (isVeryCompactHeight) {
        base = isAuthFormScreen || screen === 'verify' ? 168 : 196;
      } else if (isCompactHeight) {
        base = isAuthFormScreen || screen === 'verify' ? 184 : 216;
      } else if (isAuthFormScreen || screen === 'verify') {
        base = vp.width >= 1440 ? 216 : vp.width >= 1024 ? 194 : 172;
      } else if (vp.width >= 1440) {
        base = 258;
      } else if (vp.width >= 1024) {
        base = 232;
      } else {
        base = 204;
      }
    } else {
      if (screen === 'start') {
        base = isVeryCompactHeight ? 156 : isCompactHeight ? 182 : 204;
      } else if (screen === 'name') {
        base = isVeryCompactHeight ? 128 : isCompactHeight ? 150 : 172;
      } else if (screen === 'verify') {
        base = isVeryCompactHeight ? 108 : isCompactHeight ? 126 : 142;
      } else if (screen === 'dob' || screen === 'forgot' || screen === 'check-email') {
        base = isVeryCompactHeight ? 94 : isCompactHeight ? 112 : 130;
      } else {
        base = isVeryCompactHeight ? 56 : isCompactHeight ? 84 : 98;
      }
    }

    if (vp.keyboardOpen && !vp.isTwoColumn) {
      base = Math.round(base * 0.54);
      return Math.max(66, Math.min(base, maxByHeight));
    }

    return Math.max(68, Math.min(base, maxByHeight));
  }, [
    isCompactHeight,
    isVeryCompactHeight,
    screen,
    vp.isTwoColumn,
    vp.keyboardOpen,
    vp.visualHeight,
    vp.width,
  ]);

  // Exact zip typography scale & light, elegant font-normal weight on desktop
  const headlineClass = vp.isTwoColumn
    ? isVeryCompactHeight
      ? 'text-[clamp(26px,2.8vw,34px)] font-normal leading-[1.06] tracking-[-0.022em] focentia-heading-text'
      : isCompactHeight
        ? 'text-[clamp(30px,3.2vw,38px)] font-normal leading-[1.07] tracking-[-0.022em] focentia-heading-text'
        : 'text-[clamp(34px,3.6vw,44px)] font-normal leading-[1.08] tracking-[-0.022em] focentia-heading-text'
    : isVeryCompactHeight
      ? 'text-[clamp(22px,6.3vw,26px)] font-medium leading-[1.12] tracking-[-0.028em] focentia-heading-text'
      : 'text-[clamp(25px,6.8vw,30px)] font-medium leading-[1.12] tracking-[-0.028em] focentia-heading-text';

  const subtitleClass = isVeryCompactHeight
    ? 'text-[13.5px] font-normal leading-[1.44] focentia-muted-text'
    : 'text-[14.5px] sm:text-[15px] font-normal leading-[1.48] focentia-muted-text';

  const displayName = nameValidation.trimmed || name.trim() || 'friend';

  const showOnboardingSegments =
    initialScreen === 'start' && (screen === 'name' || screen === 'dob' || screen === 'login');
  const progressStep: 1 | 2 | 3 | null =
    showOnboardingSegments
      ? screen === 'name'
        ? 1
        : screen === 'dob'
          ? 2
          : 3
      : null;

  const backTarget: { screen: FlowScreenId; label: string } | null =
    welcomePhase !== null
      ? null
      : screen === 'name'
        ? { screen: 'start', label: 'Back to Get Started' }
        : screen === 'dob'
          ? { screen: 'name', label: 'Back to your name' }
          : screen === 'login' && initialScreen === 'start'
            ? { screen: 'dob', label: 'Back to date of birth' }
            : screen === 'signup'
              ? { screen: 'login', label: 'Back to Log in' }
              : screen === 'verify'
                ? { screen: 'signup', label: 'Back to Create account' }
                : screen === 'forgot'
                  ? { screen: 'login', label: 'Back to Log in' }
                  : screen === 'check-email'
                    ? { screen: 'forgot', label: 'Back to Forgot password' }
                    : null;

  const headlineMotionProps = prefersReducedMotion
    ? {
        initial: { opacity: 0 },
        animate: isExiting ? { opacity: 0 } : { opacity: 1 },
        transition: { duration: 0.18 },
      }
    : {
        initial: { opacity: 0, filter: 'blur(14px)', y: 8 },
        animate: isExiting
          ? { opacity: 0, filter: 'blur(14px)', y: -4 }
          : { opacity: 1, filter: 'blur(0px)', y: 0 },
        transition: {
          duration: 0.32,
          delay: isExiting ? 0 : screen === 'start' ? 0.05 : 0.14,
          ease: EASE_SMOOTH,
        },
      };

  const cardShellMotionProps = prefersReducedMotion
    ? {
        initial: { opacity: 0 },
        animate: isExiting ? { opacity: 0 } : { opacity: 1 },
        transition: { duration: 0.18 },
      }
    : {
        initial: { y: 64, opacity: 0.25 },
        animate: isExiting ? { y: 28, opacity: 0 } : { y: 0, opacity: 1 },
        transition: {
          duration: 0.34,
          delay: isExiting ? 0 : 0.02,
          ease: EASE_SMOOTH,
        },
      };

  const cardInnerMotionProps = prefersReducedMotion
    ? {
        initial: { opacity: 0 },
        animate: isExiting ? { opacity: 0 } : { opacity: 1 },
        transition: { duration: 0.18 },
      }
    : {
        initial: { opacity: 0, filter: 'blur(10px)', y: 6 },
        animate: isExiting
          ? { opacity: 0, filter: 'blur(14px)' }
          : { opacity: 1, filter: 'blur(0px)', y: 0 },
        transition: {
          duration: 0.36,
          delay: isExiting ? 0 : 0.32,
          ease: EASE_SMOOTH,
        },
      };

  const inputHeightClass = isVeryCompactHeight ? 'h-[42px]' : isCompactHeight ? 'h-[46px]' : 'h-[50px]';
  const primaryBtnHeightClass = isVeryCompactHeight ? 'h-[44px]' : isCompactHeight ? 'h-[50px]' : 'h-[54px]';
  const secondaryBtnHeightClass = isVeryCompactHeight ? 'h-[44px]' : isCompactHeight ? 'h-[48px]' : 'h-[52px]';

  // Exact zip overlapping blur-glide rotating feature ticker in BLUE (#3A67B0 light / #8AAEE0 dark)
  const renderRotatingFeatureLine = (centered: boolean) => (
    <div className="relative h-[26px] w-full overflow-hidden" aria-live="polite">
      <AnimatePresence mode="sync" initial={false}>
        <motion.p
          key={featureIdx}
          data-testid="rotating-feature-line"
          initial={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, y: 10, filter: 'blur(6px)' }
          }
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, y: -10, filter: 'blur(6px)' }
          }
          transition={{
            duration: prefersReducedMotion ? 0.2 : 0.72,
            ease: EASE_SMOOTH,
          }}
          className={`absolute inset-0 flex items-center ${
            centered ? 'justify-center text-center' : 'justify-start text-left'
          } text-[14px] font-medium focentia-accent-text leading-[1.4] whitespace-nowrap`}
        >
          {ROTATING_FEATURES[featureIdx]}
        </motion.p>
      </AnimatePresence>
    </div>
  );

  const renderHeadlineBlock = () => (
    <motion.div key={`headline-${screen}`} {...headlineMotionProps} className="w-full">
      {screen === 'start' && (
        <div
          className={
            vp.isTwoColumn
              ? isCompactHeight
                ? 'space-y-2'
                : 'space-y-2.5'
              : 'space-y-2.5 text-left flex flex-col items-start'
          }
        >
          <h1
            className={
              vp.isTwoColumn
                ? headlineClass
                : 'text-[clamp(27px,7.5vw,33px)] font-medium leading-[1.1] tracking-[-0.03em] text-left focentia-heading-text'
            }
          >
            <span className="block">Hi, I’m Glory.</span>
            <span className="block">Let’s beat distraction.</span>
          </h1>
          {!vp.keyboardOpen && (
            <div
              className={`w-full ${
                vp.isTwoColumn
                  ? isCompactHeight
                    ? 'space-y-1.5'
                    : 'space-y-2'
                  : 'space-y-2 flex flex-col items-start'
              }`}
            >
              <p className={`${subtitleClass} text-left`}>
                Plan your day, lock in your focus, and watch your streak grow.
              </p>
              {renderRotatingFeatureLine(false)}
            </div>
          )}
        </div>
      )}

      {screen === 'name' && (
        <div className="space-y-1.5">
          <LiveNameHeadline
            rawName={name}
            baseHeadlineClass={headlineClass}
            isTwoColumn={vp.isTwoColumn}
            prefersReducedMotion={prefersReducedMotion}
          />
          {!vp.keyboardOpen && (
            <p className={`${subtitleClass} text-left`}>
              Every great study streak starts with a name.
            </p>
          )}
        </div>
      )}

      {screen === 'dob' && (
        <div className="space-y-1.5">
          {vp.isTwoColumn ? (
            <h1
              className={`${headlineClass} ${
                displayName.length > 14
                  ? isCompactHeight
                    ? 'text-[clamp(23px,2.5vw,30px)]'
                    : 'text-[clamp(26px,2.9vw,34px)]'
                  : ''
              } break-words`}
            >
              <span className="block">{`Nice to meet you, ${displayName}.`}</span>
              <span className="block">When’s your birthday?</span>
            </h1>
          ) : (
            <div className="space-y-0.5">
              <p className="text-[13.5px] font-medium tracking-[-0.01em] focentia-accent-text truncate">
                {`Nice to meet you, ${displayName}.`}
              </p>
              <h1 className={headlineClass}>When’s your birthday?</h1>
            </div>
          )}
          {!vp.keyboardOpen && (
            <p className={`${subtitleClass} text-left`}>
              So your journey starts at the right place.
            </p>
          )}
        </div>
      )}

      {screen === 'login' && (
        <div className="space-y-1.5">
          {vp.isTwoColumn ? (
            <h1 className={headlineClass}>
              <span className="block">Your focus</span>
              <span className="block">starts here.</span>
            </h1>
          ) : (
            <h1 className={headlineClass}>Your focus starts here.</h1>
          )}
          {!vp.keyboardOpen && (
            <p className={`${subtitleClass} text-left`}>
              Log in to keep your plans, streaks and notes safe.
            </p>
          )}
        </div>
      )}

      {screen === 'signup' && (
        <div className="space-y-0.5">
          {vp.isTwoColumn ? (
            <h1 className={headlineClass}>
              <span className="block">Build the habit.</span>
              <span className="block">Own your day.</span>
            </h1>
          ) : (
            <>
              <p className="text-[13.5px] font-medium tracking-[-0.01em] focentia-accent-text">
                Build the habit.
              </p>
              <h1 className={headlineClass}>Own your day.</h1>
            </>
          )}
        </div>
      )}

      {screen === 'forgot' && (
        <div className="space-y-1.5">
          <h1 className={headlineClass}>
            <span className="block">Forgot it?</span>
            <span className="block">No stress.</span>
          </h1>
          {!vp.keyboardOpen && (
            <p className={`${subtitleClass} text-left`}>
              Enter your email and we’ll send you a reset link.
            </p>
          )}
        </div>
      )}

      {screen === 'check-email' && (
        <div className="space-y-1.5">
          <h1 className={headlineClass}>Check your inbox.</h1>
          {!vp.keyboardOpen && (
            <p className={`${subtitleClass} text-left break-words`}>
              If an account exists for{' '}
              <span className="focentia-ink-text font-medium">
                {resetSentEmail || forgotEmail}
              </span>
              , a reset link is on its way.
            </p>
          )}
        </div>
      )}

      {screen === 'verify' && (
        <div className="space-y-1.5 text-center flex flex-col items-center">
          <div className="space-y-0.5 text-center">
            <p className="text-[13.5px] font-medium tracking-[-0.01em] focentia-accent-text">
              One last step.
            </p>
            <h1 className={`${headlineClass} text-center`}>Check your inbox.</h1>
          </div>
          <p className={`${subtitleClass} text-center max-w-[310px] break-words`}>
            Enter the {CODE_LENGTH}-digit code sent to{' '}
            <span className="focentia-ink-text font-medium">
              {pendingVerifyEmail || signupEmail}
            </span>
            .
          </p>
        </div>
      )}
    </motion.div>
  );

  const renderActionBlock = () => {
    const isCenteredMobileVerify = !vp.isTwoColumn && screen === 'verify';

    const cardContainerClass = vp.isTwoColumn
      ? `focentia-desktop-card w-full rounded-[28px] ${
          isVeryCompactHeight ? 'p-4' : isCompactHeight ? 'p-5' : 'p-6'
        }`
      : isCenteredMobileVerify
        ? 'focentia-desktop-card w-full max-w-[380px] rounded-[28px] px-5 py-6'
        : `focentia-bottom-card relative z-20 w-full rounded-t-[30px] px-[20px] ${
            vp.keyboardOpen
              ? screen === 'name' || screen === 'dob'
                ? isVeryCompactHeight
                  ? 'pt-5 pb-[max(22px,calc(var(--safe-area-bottom,env(safe-area-inset-bottom,0px))+12px))]'
                  : 'pt-6 pb-[max(28px,calc(var(--safe-area-bottom,env(safe-area-inset-bottom,0px))+16px))]'
                : isVeryCompactHeight
                  ? 'pt-4 pb-[max(14px,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))]'
                  : 'pt-5 pb-[max(18px,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))]'
              : screen === 'name' || screen === 'dob'
                ? isVeryCompactHeight
                  ? 'pt-5 pb-[calc(var(--safe-area-bottom,env(safe-area-inset-bottom,0px))+32px)]'
                  : 'pt-6 pb-[calc(var(--safe-area-bottom,env(safe-area-inset-bottom,0px))+32px)]'
                : isVeryCompactHeight
                  ? 'pt-3.5 pb-[calc(var(--safe-area-bottom,env(safe-area-inset-bottom,0px))+14px)]'
                  : 'pt-5 pb-[calc(var(--safe-area-bottom,env(safe-area-inset-bottom,0px))+32px)]'
          }`;

    if (screen === 'start') {
      return (
        <motion.div
          key="actions-start"
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
          animate={
            isExiting
              ? prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, filter: 'blur(16px)' }
              : { opacity: 1, y: 0, filter: 'blur(0px)' }
          }
          transition={{ duration: 0.32, ease: EASE_SMOOTH }}
          className="w-full"
        >
          <SlideToStart
            onProgressChange={handleSliderProgress}
            onComplete={handleSliderComplete}
            disabled={isExiting}
          />
        </motion.div>
      );
    }

    if (screen === 'name') {
      return (
        <motion.div key="card-name" {...cardShellMotionProps} className={cardContainerClass}>
          <motion.form
            onSubmit={handleNameSubmit}
            noValidate
            {...cardInnerMotionProps}
            className={`w-full flex flex-col ${isCompactHeight ? 'gap-4' : 'gap-5'}`}
          >
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="focentia-name-input"
                className="text-[13px] font-normal focentia-muted-text"
              >
                Your name
              </label>
              <input
                id="focentia-name-input"
                name="name"
                type="text"
                inputMode="text"
                autoComplete="name"
                maxLength={NAME_MAX_LENGTH}
                value={name}
                onChange={handleNameChange}
                onFocus={(e) => {
                  setNameFocused(true);
                  handleInputFocusScroll(e);
                }}
                onBlur={() => setNameFocused(false)}
                placeholder="Type your name"
                className={`ff-flow-input focentia-glass-input w-full ${isCompactHeight ? 'h-[50px]' : 'h-[54px]'} rounded-[16px] border border-[var(--input-border)] px-4 text-[17px] text-[var(--text)] placeholder:text-[var(--muted)]/55 transition-all focus:border-[var(--secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--secondary)]/22`}
              />
            </div>

            <button
              type="submit"
              disabled={!nameValidation.valid}
              className={`focentia-focus focentia-primary-btn ${primaryBtnHeightClass} w-full rounded-full text-[16px] font-medium transition-all duration-150 whitespace-nowrap ${
                !nameValidation.valid
                  ? 'opacity-40 cursor-not-allowed'
                  : dimmedControl === 'name-continue'
                    ? 'opacity-70 scale-[0.98] cursor-pointer'
                    : 'opacity-100 active:scale-[0.985] cursor-pointer'
              }`}
            >
              Continue
            </button>
          </motion.form>
        </motion.div>
      );
    }

    if (screen === 'dob') {
      return (
        <motion.div key="card-dob" {...cardShellMotionProps} className={cardContainerClass}>
          <motion.form
            onSubmit={handleDobSubmit}
            noValidate
            {...cardInnerMotionProps}
            className={`w-full flex flex-col ${isCompactHeight ? 'gap-2.5' : 'gap-3.5'}`}
          >
            <DateOfBirthWheel
              value={dob}
              onChange={setDob}
              onWheelLook={setWheelLook}
              compact={isCompactHeight}
            />

            <button
              type="submit"
              className={`focentia-focus focentia-primary-btn ${primaryBtnHeightClass} w-full rounded-full text-[16px] font-medium transition-all duration-150 whitespace-nowrap cursor-pointer active:scale-[0.985] ${
                dimmedControl === 'dob-continue' ? 'opacity-70 scale-[0.98]' : 'opacity-100'
              }`}
            >
              Continue
            </button>
          </motion.form>
        </motion.div>
      );
    }

    if (screen === 'login') {
      return (
        <motion.div
          key={`card-login-${loginShakeSeq}`}
          {...cardShellMotionProps}
          animate={
            isExiting
              ? { y: 28, opacity: 0 }
              : loginShakeSeq > 0 && loginError && !prefersReducedMotion
                ? { y: 0, opacity: 1, x: [0, -10, 10, -7, 7, -3, 3, 0] }
                : { y: 0, opacity: 1, x: 0 }
          }
          transition={
            loginShakeSeq > 0 && loginError
              ? { x: { duration: 0.42, ease: 'easeInOut' }, y: { duration: 0.34 }, opacity: { duration: 0.34 } }
              : cardShellMotionProps.transition
          }
          className={cardContainerClass}
        >
          <motion.form
            onSubmit={handleLoginSubmit}
            noValidate
            {...cardInnerMotionProps}
            className={`w-full flex flex-col ${isVeryCompactHeight ? 'gap-1.5' : isCompactHeight ? 'gap-2.5' : 'gap-3'}`}
          >
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2 min-h-[20px]">
                <label
                  htmlFor="focentia-login-email"
                  className="text-[12.5px] font-normal focentia-muted-text"
                >
                  Email
                </label>
                {rememberedAccounts.length > 0 && (
                  <button
                    type="button"
                    onClick={openSavedSheet}
                    disabled={isAnyLoginBusy}
                    data-testid="saved-accounts-trigger"
                    className="focentia-focus inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] leading-none font-medium focentia-accent-text bg-[var(--secondary-soft)] border border-[var(--border)] hover:opacity-85 transition-opacity cursor-pointer disabled:opacity-50"
                    title={`${rememberedAccounts.length} saved account${rememberedAccounts.length > 1 ? 's' : ''}`}
                  >
                    <Users className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>{`Saved · ${rememberedAccounts.length}`}</span>
                  </button>
                )}
              </div>
              <input
                id="focentia-login-email"
                name="email"
                type="email"
                autoComplete="email"
                disabled={isAnyLoginBusy}
                value={loginEmail}
                onChange={(e) => {
                  setLoginEmail(e.target.value);
                  if (loginError) setLoginError(null);
                }}
                onFocus={(e) => {
                  setActiveFieldFocused(true);
                  handleInputFocusScroll(e);
                }}
                onBlur={() => setActiveFieldFocused(false)}
                placeholder="you@example.com"
                className={`ff-flow-input focentia-glass-input w-full ${inputHeightClass} rounded-[14px] border px-4 text-[17px] text-[var(--text)] placeholder:text-[var(--muted)]/55 transition-all focus:outline-none focus:ring-2 ${
                  loginError
                    ? 'border-[var(--error)] focus:border-[var(--error)] focus:ring-[var(--error)]/20'
                    : 'border-[var(--input-border)] focus:border-[var(--secondary)] focus:ring-[var(--secondary)]/22'
                }`}
              />
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="focentia-login-password"
                className="text-[12.5px] font-normal focentia-muted-text"
              >
                Password
              </label>
              <div className="relative">
                <input
                  ref={loginPasswordInputRef}
                  id="focentia-login-password"
                  name="password"
                  type={savedPasswordPlaceholder ? 'password' : showLoginPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  readOnly={savedPasswordPlaceholder}
                  disabled={isAnyLoginBusy}
                  value={savedPasswordPlaceholder ? '••••••••••••' : loginPassword}
                  onChange={(e) => {
                    if (savedPasswordPlaceholder) {
                      setSavedPasswordPlaceholder(false);
                      setShowLoginPassword(false);
                      setLoginPassword('');
                      return;
                    }
                    setLoginPassword(e.target.value);
                    if (loginError) setLoginError(null);
                  }}
                  onFocus={(e) => {
                    if (savedPasswordPlaceholder) {
                      e.target.blur();
                      return;
                    }
                    setActiveFieldFocused(true);
                    setPasswordTyping(true);
                    handleInputFocusScroll(e);
                  }}
                  onBlur={() => {
                    setActiveFieldFocused(false);
                    setPasswordTyping(false);
                  }}
                  placeholder="Enter password"
                  className={`ff-flow-input focentia-glass-input w-full ${inputHeightClass} rounded-[14px] border pl-4 pr-12 text-[17px] text-[var(--text)] placeholder:text-[var(--muted)]/55 transition-all focus:outline-none focus:ring-2 ${
                    loginError
                      ? 'border-[var(--error)] focus:border-[var(--error)] focus:ring-[var(--error)]/20'
                      : 'border-[var(--input-border)] focus:border-[var(--secondary)] focus:ring-[var(--secondary)]/22'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => {
                    if (savedPasswordPlaceholder) return;
                    setShowLoginPassword((s) => !s);
                  }}
                  disabled={savedPasswordPlaceholder}
                  aria-label={
                    savedPasswordPlaceholder
                      ? 'Saved session cannot be revealed'
                      : showLoginPassword
                        ? 'Hide password'
                        : 'Show password'
                  }
                  className="focentia-focus absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full inline-flex items-center justify-center focentia-muted-text hover:opacity-80 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {savedPasswordPlaceholder || showLoginPassword ? (
                    <EyeOff className="w-[18px] h-[18px]" />
                  ) : (
                    <Eye className="w-[18px] h-[18px]" />
                  )}
                </button>
              </div>
              <div className="flex justify-end -mt-0.5">
                <button
                  type="button"
                  onClick={handleOpenForgotPassword}
                  disabled={isAnyLoginBusy}
                  className="focentia-focus min-h-[32px] px-1 text-[13px] font-medium focentia-accent-text hover:opacity-80 transition-opacity cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  Forgot password?
                </button>
              </div>
            </div>

            {loginError && (
              <p
                id="focentia-login-error"
                data-testid="login-error"
                role="alert"
                className="text-[12.5px] leading-[1.35] focentia-error-text"
              >
                {loginError}
              </p>
            )}

            <button
              type="submit"
              disabled={isAnyLoginBusy || welcomePhase !== null}
              className={`focentia-focus focentia-primary-btn ${primaryBtnHeightClass} w-full rounded-full text-[16px] font-medium inline-flex items-center justify-center gap-2 transition-all duration-150 whitespace-nowrap cursor-pointer active:scale-[0.985] disabled:opacity-75 disabled:cursor-not-allowed`}
            >
              <span>Log in</span>
            </button>

            <div className="flex items-center gap-3" aria-hidden="true">
              <div className="h-[1px] flex-1 bg-[var(--divider-line)]" />
              <span className="text-[12px] focentia-muted-text">or</span>
              <div className="h-[1px] flex-1 bg-[var(--divider-line)]" />
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isAnyLoginBusy}
              className={`focentia-focus focentia-glass-secondary-btn ${secondaryBtnHeightClass} w-full rounded-full focentia-heading-text text-[15px] font-medium inline-flex items-center justify-center gap-2.5 px-5 transition-all duration-150 whitespace-nowrap cursor-pointer active:scale-[0.985] disabled:opacity-65 disabled:cursor-not-allowed ${
                dimmedControl === 'login-google' ? 'opacity-70 scale-[0.985]' : 'opacity-100'
              }`}
            >
              {googleSubmitting ? (
                <>
                  <Spinner size={16} tone="theme" />
                  <span>Connecting to Google...</span>
                </>
              ) : (
                <>
                  <GoogleGLogo isDark={isFlowDark} />
                  <span>Continue with Google</span>
                </>
              )}
            </button>

            <div
              data-testid="login-bottom-layers"
              className={`w-full flex flex-col items-center text-center ${
                isVeryCompactHeight ? 'gap-0.5 pt-0' : 'gap-2 pt-1'
              }`}
            >
              {/* Layer 1: New here? Create account */}
              <button
                type="button"
                onClick={() => transitionToScreen('signup')}
                disabled={isAnyLoginBusy}
                className="focentia-focus min-h-[44px] px-3 inline-flex items-center justify-center gap-1.5 text-[14px] leading-snug hover:opacity-85 transition-opacity cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <span className="focentia-muted-text font-normal">New here?</span>
                <span className="focentia-accent-text font-semibold">Create account</span>
              </button>

              {/* Layer 2: Continue in guest mode */}
              <button
                type="button"
                onClick={handleGuestContinue}
                disabled={isAnyLoginBusy}
                className={`focentia-focus min-h-[44px] px-3 inline-flex items-center justify-center text-[14px] leading-snug font-medium focentia-muted-text hover:opacity-85 transition-opacity cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                  dimmedControl === 'login-guest' ? 'opacity-60' : 'opacity-100'
                }`}
              >
                {guestSubmitting ? 'Entering guest mode...' : 'Continue in guest mode'}
              </button>

              {/* Very thin soft divider above Layer 3 */}
              <div
                className="w-full max-w-[280px] h-[1px] bg-[var(--divider-line)] opacity-75 my-0.5"
                aria-hidden="true"
              />

              {/* Layer 3: Balanced 2-line Terms & Privacy consent (full stop stays with Privacy Policy) */}
              <p
                data-testid="login-legal-consent"
                className="max-w-[285px] mx-auto text-center text-[11.5px] leading-[1.45] focentia-muted-text pt-0.5"
              >
                By continuing, you agree to our{' '}
                <span className="whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => setLegalModalTab('terms')}
                    className="underline underline-offset-2 font-medium focentia-accent-text hover:opacity-80 cursor-pointer"
                  >
                    Terms of Service
                  </button>
                </span>{' '}
                and{' '}
                <span className="whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => setLegalModalTab('privacy')}
                    className="underline underline-offset-2 font-medium focentia-accent-text hover:opacity-80 cursor-pointer"
                  >
                    Privacy Policy
                  </button>
                  .
                </span>
              </p>
            </div>
          </motion.form>
        </motion.div>
      );
    }

    if (screen === 'signup') {
      return (
        <motion.div
          key={`card-signup-${signupShakeSeq}`}
          {...cardShellMotionProps}
          animate={
            isExiting
              ? { y: 28, opacity: 0 }
              : signupShakeSeq > 0 && signupError && !prefersReducedMotion
                ? { y: 0, opacity: 1, x: [0, -10, 10, -7, 7, -3, 3, 0] }
                : { y: 0, opacity: 1, x: 0 }
          }
          transition={
            signupShakeSeq > 0 && signupError
              ? { x: { duration: 0.42, ease: 'easeInOut' }, y: { duration: 0.34 }, opacity: { duration: 0.34 } }
              : cardShellMotionProps.transition
          }
          className={cardContainerClass}
        >
          <motion.form
            onSubmit={handleSignupSubmit}
            noValidate
            {...cardInnerMotionProps}
            className={`w-full flex flex-col ${isVeryCompactHeight ? 'gap-2.5' : 'gap-3'}`}
          >
            <div className="flex flex-col gap-1">
              <label
                htmlFor="focentia-signup-email"
                className="text-[12.5px] font-normal focentia-muted-text"
              >
                Email
              </label>
              <input
                id="focentia-signup-email"
                name="signupEmail"
                type="email"
                autoComplete="email"
                disabled={signupSubmitting}
                value={signupEmail}
                onChange={(e) => {
                  setSignupEmail(e.target.value);
                  if (signupError) setSignupError(null);
                }}
                onFocus={(e) => {
                  setActiveFieldFocused(true);
                  handleInputFocusScroll(e);
                }}
                onBlur={() => setActiveFieldFocused(false)}
                placeholder="you@example.com"
                className={`ff-flow-input focentia-glass-input w-full ${inputHeightClass} rounded-[14px] border border-[var(--input-border)] px-4 text-[17px] text-[var(--text)] placeholder:text-[var(--muted)]/55 transition-all focus:border-[var(--secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--secondary)]/22`}
              />
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="focentia-signup-password"
                className="text-[12.5px] font-normal focentia-muted-text"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="focentia-signup-password"
                  name="signupPassword"
                  type={showSignupPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  disabled={signupSubmitting}
                  value={signupPassword}
                  onChange={(e) => {
                    setSignupPassword(e.target.value);
                    if (signupError) setSignupError(null);
                  }}
                  onFocus={(e) => {
                    setActiveFieldFocused(true);
                    setPasswordTyping(true);
                    handleInputFocusScroll(e);
                  }}
                  onBlur={() => {
                    setActiveFieldFocused(false);
                    setPasswordTyping(false);
                  }}
                  placeholder="8 characters or more"
                  className={`ff-flow-input focentia-glass-input w-full ${inputHeightClass} rounded-[14px] border border-[var(--input-border)] pl-4 pr-12 text-[17px] text-[var(--text)] placeholder:text-[var(--muted)]/55 transition-all focus:border-[var(--secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--secondary)]/22`}
                />
                <button
                  type="button"
                  onClick={() => setShowSignupPassword((s) => !s)}
                  aria-label={showSignupPassword ? 'Hide password' : 'Show password'}
                  className="focentia-focus absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full inline-flex items-center justify-center focentia-muted-text hover:opacity-80 cursor-pointer"
                >
                  {showSignupPassword ? (
                    <EyeOff className="w-[18px] h-[18px]" />
                  ) : (
                    <Eye className="w-[18px] h-[18px]" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="focentia-signup-confirm"
                className="text-[12.5px] font-normal focentia-muted-text"
              >
                Confirm password
              </label>
              <div className="relative">
                <input
                  id="focentia-signup-confirm"
                  name="signupConfirm"
                  type={showSignupConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  disabled={signupSubmitting}
                  value={signupConfirm}
                  onChange={(e) => {
                    setSignupConfirm(e.target.value);
                    if (signupError) setSignupError(null);
                  }}
                  onFocus={(e) => {
                    setActiveFieldFocused(true);
                    setPasswordTyping(true);
                    handleInputFocusScroll(e);
                  }}
                  onBlur={() => {
                    setActiveFieldFocused(false);
                    setPasswordTyping(false);
                  }}
                  placeholder="Re-enter password"
                  className={`ff-flow-input focentia-glass-input w-full ${inputHeightClass} rounded-[14px] border border-[var(--input-border)] pl-4 pr-12 text-[17px] text-[var(--text)] placeholder:text-[var(--muted)]/55 transition-all focus:border-[var(--secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--secondary)]/22`}
                />
                <button
                  type="button"
                  onClick={() => setShowSignupConfirm((s) => !s)}
                  aria-label={showSignupConfirm ? 'Hide confirm password' : 'Show confirm password'}
                  className="focentia-focus absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full inline-flex items-center justify-center focentia-muted-text hover:opacity-80 cursor-pointer"
                >
                  {showSignupConfirm ? (
                    <EyeOff className="w-[18px] h-[18px]" />
                  ) : (
                    <Eye className="w-[18px] h-[18px]" />
                  )}
                </button>
              </div>
            </div>

            <PasswordChecklist
              password={signupPassword}
              confirmPassword={signupConfirm}
              highlightMissing={signupAttemptedSubmit}
            />

            <label
              data-testid="signup-legal-consent"
              className="flex items-start gap-2.5 pt-1 cursor-pointer select-none"
            >
              <input
                type="checkbox"
                checked={signupConsentChecked}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setSignupConsentChecked(checked);
                  if (checked || signupError) setSignupError(null);
                }}
                disabled={signupSubmitting}
                className="mt-0.5 w-4 h-4 rounded border border-[var(--input-border)] accent-[var(--primary)] cursor-pointer shrink-0"
              />
              <span className="text-[12px] leading-[1.4] focentia-muted-text">
                I agree to the{' '}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setLegalModalTab('terms');
                  }}
                  className="underline underline-offset-2 font-medium focentia-accent-text hover:opacity-80 cursor-pointer"
                >
                  Terms of Service
                </button>{' '}
                and{' '}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setLegalModalTab('privacy');
                  }}
                  className="underline underline-offset-2 font-medium focentia-accent-text hover:opacity-80 cursor-pointer"
                >
                  Privacy Policy
                </button>
              </span>
            </label>

            <AnimatePresence initial={false}>
              {signupError && (
                <motion.p
                  ref={signupErrorRef}
                  id="focentia-signup-error"
                  data-testid="signup-error"
                  role="alert"
                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -3 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -2 }}
                  transition={{ duration: prefersReducedMotion ? 0.08 : 0.2, ease: EASE_SMOOTH }}
                  className="text-[12.5px] leading-[1.35] focentia-error-text"
                >
                  {signupError}
                </motion.p>
              )}
            </AnimatePresence>

            <button
              type="submit"
              disabled={signupSubmitting}
              className={`focentia-focus focentia-primary-btn ${primaryBtnHeightClass} w-full rounded-full text-[16px] font-medium inline-flex items-center justify-center gap-2 transition-all duration-150 whitespace-nowrap cursor-pointer active:scale-[0.985] disabled:opacity-55 disabled:cursor-not-allowed ${
                dimmedControl === 'signup-submit' ? 'opacity-70 scale-[0.98]' : 'opacity-100'
              }`}
            >
              {signupSubmitting ? (
                <>
                  <Spinner size={16} tone="current" />
                  <span>Sending code...</span>
                </>
              ) : (
                <span>Create account</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => transitionToScreen('login')}
              disabled={signupSubmitting}
              className={`focentia-focus ${isVeryCompactHeight ? 'min-h-[36px]' : 'min-h-[40px]'} w-full text-center text-[14px] font-medium focentia-accent-text hover:opacity-80 transition-opacity cursor-pointer`}
            >
              I already have an account
            </button>
          </motion.form>
        </motion.div>
      );
    }

    if (screen === 'forgot') {
      return (
        <motion.div
          key={`card-forgot-${forgotShakeSeq}`}
          {...cardShellMotionProps}
          animate={
            isExiting
              ? { y: 28, opacity: 0 }
              : forgotShakeSeq > 0 && forgotError && !prefersReducedMotion
                ? { y: 0, opacity: 1, x: [0, -10, 10, -7, 7, -3, 3, 0] }
                : { y: 0, opacity: 1, x: 0 }
          }
          transition={
            forgotShakeSeq > 0 && forgotError
              ? { x: { duration: 0.42, ease: 'easeInOut' }, y: { duration: 0.34 }, opacity: { duration: 0.34 } }
              : cardShellMotionProps.transition
          }
          className={cardContainerClass}
        >
          <motion.form
            onSubmit={handleForgotSubmit}
            noValidate
            {...cardInnerMotionProps}
            className={`w-full flex flex-col ${isCompactHeight ? 'gap-3' : 'gap-4'}`}
          >
            <div className="flex flex-col gap-1">
              <label
                htmlFor="focentia-forgot-email"
                className="text-[12.5px] font-normal focentia-muted-text"
              >
                Email
              </label>
              <input
                id="focentia-forgot-email"
                name="forgotEmail"
                type="email"
                autoComplete="email"
                disabled={forgotSubmitting}
                value={forgotEmail}
                onChange={(e) => {
                  setForgotEmail(e.target.value);
                  if (forgotError) setForgotError(null);
                }}
                onFocus={(e) => {
                  setActiveFieldFocused(true);
                  handleInputFocusScroll(e);
                }}
                onBlur={() => setActiveFieldFocused(false)}
                placeholder="you@example.com"
                className={`ff-flow-input focentia-glass-input w-full ${inputHeightClass} rounded-[14px] border px-4 text-[17px] text-[var(--text)] placeholder:text-[var(--muted)]/55 transition-all focus:outline-none focus:ring-2 ${
                  forgotError
                    ? 'border-[var(--error)] focus:border-[var(--error)] focus:ring-[var(--error)]/20'
                    : 'border-[var(--input-border)] focus:border-[var(--secondary)] focus:ring-[var(--secondary)]/22'
                }`}
              />
            </div>

            {forgotError && (
              <p
                data-testid="forgot-error"
                role="alert"
                className="text-[12.5px] leading-[1.35] focentia-error-text"
              >
                {forgotError}
              </p>
            )}

            <button
              type="submit"
              disabled={forgotSubmitting}
              className={`focentia-focus focentia-primary-btn ${primaryBtnHeightClass} w-full rounded-full text-[16px] font-medium inline-flex items-center justify-center gap-2 transition-all duration-150 whitespace-nowrap cursor-pointer active:scale-[0.985] disabled:opacity-75 disabled:cursor-not-allowed ${
                dimmedControl === 'forgot-submit' ? 'opacity-70 scale-[0.98]' : 'opacity-100'
              }`}
            >
              {forgotSubmitting ? (
                <>
                  <Spinner size={16} tone="current" />
                  <span>Sending reset link...</span>
                </>
              ) : (
                <span>Send reset link</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => transitionToScreen('login')}
              disabled={forgotSubmitting}
              className="focentia-focus min-h-[40px] w-full text-center text-[14px] font-medium focentia-accent-text hover:opacity-80 transition-opacity cursor-pointer"
            >
              Back to log in
            </button>
          </motion.form>
        </motion.div>
      );
    }

    if (screen === 'check-email') {
      return (
        <motion.div key="card-check-email" {...cardShellMotionProps} className={cardContainerClass}>
          <motion.div
            {...cardInnerMotionProps}
            className={`w-full flex flex-col ${isCompactHeight ? 'gap-3' : 'gap-3.5'}`}
          >
            <p className="text-center text-[13px] leading-[1.45] focentia-muted-text">
              Open the reset link in your email to choose a new password. Remember to check spam if you don’t see it.
            </p>

            <button
              type="button"
              onClick={handleResendResetLink}
              disabled={resendCooldown > 0 || resendingReset}
              data-testid="resend-reset-link-btn"
              className={`focentia-focus focentia-glass-secondary-btn ${secondaryBtnHeightClass} w-full rounded-full text-[15px] font-medium inline-flex items-center justify-center gap-2 transition-all duration-150 whitespace-nowrap tabular-nums ${
                resendCooldown > 0 || resendingReset
                  ? 'focentia-muted-text opacity-65 cursor-not-allowed'
                  : 'focentia-ink-text active:scale-[0.985] cursor-pointer'
              }`}
            >
              {resendingReset ? (
                <>
                  <Spinner size={16} tone="theme" />
                  <span>Resending...</span>
                </>
              ) : resendCooldown > 0 ? (
                `Resend link (${resendCooldown}s)`
              ) : (
                'Resend link'
              )}
            </button>

            {resendError && (
              <p role="alert" className="text-center text-[12.5px] focentia-error-text">
                {resendError}
              </p>
            )}

            {resendNotice && (
              <p className="text-center text-[12.5px] focentia-accent-text">
                {resendNotice}
              </p>
            )}

            <button
              type="button"
              onClick={() => transitionToScreen('login')}
              className={`focentia-focus focentia-primary-btn ${primaryBtnHeightClass} w-full rounded-full text-[15.5px] font-medium transition-all duration-150 whitespace-nowrap cursor-pointer active:scale-[0.985]`}
            >
              Back to log in
            </button>
          </motion.div>
        </motion.div>
      );
    }

    // Verify email card
    return (
      <motion.div key="card-verify" {...cardShellMotionProps} className={cardContainerClass}>
        <motion.div {...cardInnerMotionProps} className="w-full">
          <VerifyEmailOtp
            onVerifyCode={handleVerifyCode}
            onWrongCode={handleOtpWrongCode}
            onSuccess={() => {
              void handleOtpSuccess();
            }}
            onResendCode={handleResendOtp}
            resendCooldown={otpResendCooldown}
            compact={isCompactHeight}
            isDark={isFlowDark}
          />
        </motion.div>
      </motion.div>
    );
  };

  const isLoginBlurring =
    welcomePhase === 'entering' || welcomePhase === 'breathing';
  const isLoginHiddenForWelcome =
    welcomePhase === 'sweeping' ||
    welcomePhase === 'welcome' ||
    welcomePhase === 'fading-out';

  return (
    <div
      className="focentia-auth-flow-root"
      data-flow-theme={isFlowDark ? 'dark' : 'light'}
      data-flow-rich={isRichDarkScreen ? 'true' : 'false'}
    >
      <SilkWaveBackground themeMode={silkThemeMode} />

      <LayoutGroup>
        <main
          data-testid="focentia-onboarding"
          data-step={screen}
          data-theme-mode={isFlowDark ? 'dark' : 'light'}
          style={{
            minHeight: '100%',
          }}
          className="relative z-10 bg-transparent w-full text-[var(--text)] overflow-x-hidden flex flex-col"
        >
          {/* Welcome animation overlay — runs immediately on email or saved-account login */}
          {welcomePhase !== null && (
            <WelcomeLoginTransition
              name={welcomeUserName || nameValidation.trimmed || name.trim()}
              isDark={isFlowDark}
              authState={welcomeAuthState}
              onPhaseChange={setWelcomePhase}
              onComplete={handleWelcomeComplete}
            />
          )}

          {/* Clean frameless Back arrow pinned top-left */}
          <AnimatePresence>
            {backTarget && (
              <FixedBackButton
                key="fixed-back-btn"
                onClick={() => transitionToScreen(backTarget.screen)}
                label={backTarget.label}
              />
            )}
          </AnimatePresence>

          <motion.div
            animate={
              isLoginHiddenForWelcome
                ? { opacity: 0, scale: 0.92, filter: prefersReducedMotion ? 'blur(0px)' : 'blur(20px)' }
                : isLoginBlurring
                  ? { opacity: 0.24, scale: 0.94, filter: prefersReducedMotion ? 'blur(0px)' : 'blur(16px)' }
                  : { opacity: 1, scale: 1, filter: 'blur(0px)' }
            }
            transition={{ duration: prefersReducedMotion ? 0.12 : 0.4, ease: EASE_SMOOTH }}
            className={`flex-1 flex flex-col w-full ${welcomePhase !== null ? 'pointer-events-none select-none' : ''}`}
          >
            {screen === 'verify' ? (
              <div className="relative flex-1 flex flex-col w-full">
                {!vp.isTwoColumn ? (
                  <>
                    <div className="relative z-20 w-full px-[20px] pt-[calc(var(--safe-area-top,env(safe-area-inset-top,0px))+64px)] flex flex-col items-center">
                      {renderHeadlineBlock()}
                    </div>

                    <div className="relative flex-1 flex flex-col items-center justify-center w-full px-[20px] pb-16">
                      {renderActionBlock()}
                    </div>
                  </>
                ) : (
                  <div className="relative flex-1 flex flex-col items-center justify-center w-full px-6 py-10 my-auto">
                    <div className="w-full max-w-[420px] flex flex-col items-center gap-6">
                      {renderHeadlineBlock()}
                      <div className="w-full">{renderActionBlock()}</div>
                    </div>
                  </div>
                )}
              </div>
            ) : vp.isTwoColumn ? (
              <div
                className={`w-full max-w-[1080px] mx-auto my-auto grid grid-cols-2 items-center gap-8 lg:gap-16 px-6 md:px-10 lg:px-12 ${
                  isVeryCompactHeight
                    ? 'py-8'
                    : isCompactHeight
                      ? 'py-8'
                      : vp.width < 1024
                        ? 'pt-8 pb-14'
                        : 'py-9'
                }`}
              >
                <div className="relative flex items-center justify-center w-full h-full min-h-[200px]">
                  <GloryWrapper
                    mood={gloryState.mood}
                    lookAt={gloryState.lookAt}
                    size={glorySize}
                    peeking={false}
                    eyesClosed={eyesClosed}
                    exiting={isExiting}
                    isLight={!isFlowDark}
                  />
                </div>

                <div
                  className={`w-full max-w-[420px] mx-auto lg:mx-0 flex flex-col ${
                    isVeryCompactHeight ? 'gap-3.5' : isCompactHeight ? 'gap-4' : 'gap-5'
                  }`}
                >
                  {progressStep !== null && <ProgressSegments currentStep={progressStep} />}

                  {renderHeadlineBlock()}

                  <div className="w-full">{renderActionBlock()}</div>
                </div>
              </div>
            ) : screen === 'start' ? (
              <div className="relative flex-1 flex flex-col justify-between w-full px-[20px]">
                <div
                  className={`relative flex-1 flex items-center justify-center w-full ${
                    isVeryCompactHeight ? 'pt-6 pb-1 min-h-[160px]' : 'pt-10 pb-2 min-h-[200px]'
                  }`}
                >
                  <GloryWrapper
                    mood={gloryState.mood}
                    lookAt={gloryState.lookAt}
                    size={glorySize}
                    peeking={false}
                    eyesClosed={eyesClosed}
                    exiting={isExiting}
                    isLight={!isFlowDark}
                  />
                </div>

                <div
                  className={`relative z-20 w-full flex flex-col ${
                    isVeryCompactHeight
                      ? 'gap-5 pb-[calc(var(--safe-area-bottom,env(safe-area-inset-bottom,0px))+64px)]'
                      : 'gap-6 pb-[calc(var(--safe-area-bottom,env(safe-area-inset-bottom,0px))+72px)]'
                  }`}
                >
                  {renderHeadlineBlock()}
                  {renderActionBlock()}
                </div>
              </div>
            ) : (
              <div className="relative flex-1 flex flex-col justify-between w-full">
                <div
                  className={`relative z-20 w-full px-[20px] flex flex-col ${
                    progressStep !== null
                      ? isVeryCompactHeight
                        ? 'pt-[calc(var(--safe-area-top,env(safe-area-inset-top,0px))+44px)]'
                        : 'pt-[calc(var(--safe-area-top,env(safe-area-inset-top,0px))+60px)]'
                      : isVeryCompactHeight
                        ? 'pt-[calc(var(--safe-area-top,env(safe-area-inset-top,0px))+44px)]'
                        : 'pt-[calc(var(--safe-area-top,env(safe-area-inset-top,0px))+64px)]'
                  } ${
                    vp.keyboardOpen
                      ? 'gap-3'
                      : 'gap-4'
                  }`}
                >
                  {progressStep !== null && <ProgressSegments currentStep={progressStep} />}
                  {renderHeadlineBlock()}
                </div>

                <motion.div
                  layout={!prefersReducedMotion}
                  key={`floating-glory-${screen}`}
                  initial={prefersReducedMotion ? { opacity: 0 } : { y: 20, opacity: 0 }}
                  animate={
                    isExiting
                      ? prefersReducedMotion
                        ? { opacity: 0 }
                        : { y: 12, opacity: 0, filter: 'blur(12px)' }
                      : { y: 0, opacity: 1, filter: 'blur(0px)' }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0.18 }
                      : {
                          type: 'spring',
                          stiffness: 220,
                          damping: 24,
                          delay: isExiting ? 0 : 0.16,
                        }
                  }
                  className={`relative z-10 flex-1 flex items-center justify-center w-full ${
                    vp.keyboardOpen
                      ? 'py-1 min-h-[68px]'
                      : screen === 'login' || screen === 'signup'
                        ? isVeryCompactHeight
                          ? 'py-1 min-h-[76px]'
                          : 'py-2 min-h-[96px]'
                        : isVeryCompactHeight
                          ? 'py-2 min-h-[104px]'
                          : 'py-3 min-h-[132px]'
                  }`}
                >
                  <GloryWrapper
                    mood={gloryState.mood}
                    lookAt={gloryState.lookAt}
                    size={glorySize}
                    peeking={false}
                    eyesClosed={eyesClosed}
                    exiting={isExiting}
                    isLight={!isFlowDark}
                  />
                </motion.div>

                <div className="relative z-20 w-full">{renderActionBlock()}</div>
              </div>
            )}
          </motion.div>
        </main>
      </LayoutGroup>

      {/* Saved Accounts Bottom Sheet (slides smoothly upward from bottom) */}
      <AnimatePresence>
        {screen === 'login' && showSavedSheet && rememberedAccounts.length > 0 && (
          <motion.div
            key="saved-accounts-backdrop"
            data-testid="saved-accounts-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="saved-accounts-sheet-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.12 : 0.22 }}
            onClick={() => closeSavedSheet()}
            className="fixed inset-0 z-50 flex items-end justify-center bg-[#0A1224]/50 backdrop-blur-[4px]"
          >
            <motion.div
              key="saved-accounts-panel"
              initial={prefersReducedMotion ? { opacity: 0 } : { y: '100%' }}
              animate={prefersReducedMotion ? { opacity: 1 } : { y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { y: '100%' }}
              transition={{ duration: prefersReducedMotion ? 0.12 : 0.28, ease: EASE_SMOOTH }}
              onClick={(e) => e.stopPropagation()}
              className="focentia-saved-sheet w-full max-w-[460px] rounded-t-[26px] px-5 pt-4 pb-[max(22px,calc(env(safe-area-inset-bottom)+14px))]"
            >
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--border)]" aria-hidden="true" />
              <div className="flex items-center justify-between gap-2 mb-3">
                <div>
                  <h2
                    id="saved-accounts-sheet-title"
                    className="text-[15px] font-semibold focentia-heading-text tracking-tight"
                  >
                    Saved accounts
                  </h2>
                  <p className="text-[12px] focentia-muted-text mt-0.5">
                    Choose an account on this device
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => closeSavedSheet()}
                  aria-label="Close saved accounts"
                  className="focentia-focus inline-flex items-center justify-center w-8 h-8 rounded-full focentia-muted-text hover:opacity-80 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div className="divide-y divide-[var(--divider-line)] max-h-[260px] overflow-y-auto focentia-no-scrollbar">
                {rememberedAccounts.map((account) => (
                  <div
                    key={account.id}
                    data-testid={`saved-account-row-${account.id}`}
                    className="flex items-center justify-between gap-2 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectRememberedAccount(account)}
                      className="focentia-focus flex items-center gap-3 min-w-0 flex-1 text-left rounded-xl px-1.5 py-1 hover:bg-[var(--secondary-soft)]/60 transition-colors cursor-pointer"
                    >
                      {account.avatarUrl ? (
                        <img
                          src={account.avatarUrl}
                          alt={account.displayName}
                          className="w-9 h-9 rounded-full object-cover shrink-0 border border-[var(--border)]"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-[var(--primary)] text-white flex items-center justify-center text-[13px] font-semibold uppercase shrink-0">
                          {account.displayName ? account.displayName[0] : <UserIcon className="w-4 h-4" />}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] font-medium focentia-heading-text truncate">
                          {account.displayName}
                        </p>
                        <p className="text-[12px] focentia-muted-text truncate">
                          {account.email}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeRememberedAccount(account.id);
                      }}
                      aria-label={`Remove ${account.email}`}
                      title="Remove from saved accounts"
                      data-testid={`remove-saved-account-${account.id}`}
                      className="focentia-focus inline-flex items-center justify-center w-8 h-8 rounded-full focentia-muted-text hover:text-[var(--error)] hover:bg-[var(--secondary-soft)]/60 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() => closeSavedSheet()}
                className="focentia-focus w-full mt-3 h-[42px] rounded-full text-[13px] font-medium focentia-muted-text bg-[var(--secondary-soft)] hover:opacity-85 transition-opacity cursor-pointer"
              >
                Use a different account
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <LegalModal
        isOpen={legalModalTab !== null}
        onClose={() => setLegalModalTab(null)}
        initialTab={legalModalTab || 'terms'}
      />
    </div>
  );
}
