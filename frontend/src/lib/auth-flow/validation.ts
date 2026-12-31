import {
  PASSWORD_MIN_LENGTH,
  evaluatePasswordRules,
  getFirstPasswordRuleError,
} from './passwordRules';

export { PASSWORD_MIN_LENGTH, evaluatePasswordRules, getFirstPasswordRuleError };
export const NAME_MIN_LENGTH = 2;
export const NAME_MAX_LENGTH = 40;
export const SLIDER_COMPLETE_THRESHOLD = 0.85;
/** Authoritative backend OTP length (Supabase + pre-signup / reset-otp SMTP) */
export const CODE_LENGTH = 6;

export type GloryMood =
  | 'idle'
  | 'happy'
  | 'wink'
  | 'excited'
  | 'surprised'
  | 'curious'
  | 'hopeful'
  | 'motivated'
  | 'eager'
  | 'reassuring'
  | 'sad'
  | 'celebrate';

export interface NameValidationResult {
  valid: boolean;
  trimmed: string;
  reason: 'empty' | 'too_short' | 'too_long' | 'invalid_chars' | 'valid';
}

/**
 * Validates a user's display name:
 * - Required; trimmed only for validation / submission (never strips spaces while typing)
 * - 2 to 40 characters
 * - Accepts letters in any language (including combining marks), spaces, and dots (.)
 * - Must contain at least one letter
 */
export function validateName(raw: string): NameValidationResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { valid: false, trimmed: '', reason: 'empty' };
  }

  const allowedPattern = /^[\p{L}\p{M} .]+$/u;
  const hasLetter = /\p{L}/u.test(trimmed);

  if (!allowedPattern.test(trimmed) || !hasLetter) {
    return { valid: false, trimmed, reason: 'invalid_chars' };
  }

  const chars = Array.from(trimmed);
  if (chars.length < NAME_MIN_LENGTH) {
    return { valid: false, trimmed, reason: 'too_short' };
  }
  if (chars.length > NAME_MAX_LENGTH) {
    return { valid: false, trimmed, reason: 'too_long' };
  }

  return { valid: true, trimmed, reason: 'valid' };
}

/**
 * Basic email syntax check.
 */
export function validateEmail(raw: string): boolean {
  const trimmed = raw.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

/**
 * Validates Create Account form fields (matches server validation rules).
 */
export function validateCreateAccount(
  email: string,
  password: string,
  confirmPassword: string
): { valid: boolean; error: string | null } {
  if (!validateEmail(email)) {
    return { valid: false, error: 'Please enter a valid email address.' };
  }
  const passErr = getFirstPasswordRuleError(password, confirmPassword);
  if (passErr) {
    return { valid: false, error: passErr };
  }
  return { valid: true, error: null };
}

/**
 * Validates Set a New Password fields on the reset password screen.
 */
export function validateResetPassword(
  newPassword: string,
  confirmPassword: string
): { valid: boolean; error: string | null; mismatch: boolean } {
  const rules = evaluatePasswordRules(newPassword, confirmPassword);
  const mismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;
  const passErr = getFirstPasswordRuleError(newPassword, confirmPassword);
  if (passErr) {
    return {
      valid: false,
      error: !rules.passwordsMatch && rules.allPasswordRulesMet ? 'Passwords don’t match' : passErr,
      mismatch,
    };
  }
  return { valid: true, error: null, mismatch: false };
}

/**
 * Clamps slider progress between 0 and 1.
 */
export function clampSliderProgress(rawProgress: number): number {
  if (!Number.isFinite(rawProgress)) return 0;
  return Math.min(1, Math.max(0, rawProgress));
}

/**
 * Determines whether a slider release should complete (snap to end) or spring back.
 */
export function shouldCompleteSlider(progress: number): boolean {
  return clampSliderProgress(progress) >= SLIDER_COMPLETE_THRESHOLD;
}

/**
 * Maps slider drag progress to Glory's emotional state, bounce scale, and gaze offset.
 */
export function getSliderGloryReaction(
  progress: number,
  isDragging: boolean,
  isCompleted: boolean
): { mood: GloryMood; lookAt: { x: number; y: number }; bounceIntensity: number } {
  const clamped = clampSliderProgress(progress);

  if (isCompleted) {
    return { mood: 'celebrate', lookAt: { x: 0, y: -0.2 }, bounceIntensity: 1 };
  }

  if (!isDragging || clamped <= 0.02) {
    return { mood: 'happy', lookAt: { x: 0, y: 0 }, bounceIntensity: 0 };
  }

  const x = clamped * 2 - 1;
  const y = 0.68 - clamped * 0.14;

  if (clamped >= 0.48) {
    return { mood: 'excited', lookAt: { x, y }, bounceIntensity: clamped };
  }
  return { mood: 'happy', lookAt: { x, y }, bounceIntensity: clamped };
}

/**
 * Maps auth/network errors into clear, user-friendly messages.
 */
export function formatAuthErrorMessage(
  rawError: string | null | undefined,
  fallback: string
): string {
  const msg = (rawError || '').trim();
  const lower = msg.toLowerCase();

  if (
    typeof navigator !== 'undefined' &&
    !navigator.onLine
  ) {
    return 'No internet connection. Please check your connection and try again.';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network error') ||
    lower.includes('err_network') ||
    lower.includes('load failed') ||
    lower.includes('econnrefused')
  ) {
    return 'No internet connection. Please check your network and try again.';
  }
  if (
    lower.includes('rate limit') ||
    lower.includes('too many') ||
    lower.includes('over_email_send_rate_limit') ||
    lower.includes('429')
  ) {
    return msg.includes('seconds') || msg.includes('minutes')
      ? msg
      : 'Too many attempts. Please wait a few minutes and try again.';
  }
  if (
    lower.includes('invalid login credentials') ||
    lower.includes('invalid email or password')
  ) {
    return 'Incorrect email or password. Please check and try again.';
  }
  if (
    lower.includes('already registered') ||
    lower.includes('already exists') ||
    lower.includes('user already')
  ) {
    return 'An account with this email already exists. Please log in instead.';
  }
  if (lower.includes('weak password') || lower.includes('password should be') || lower.includes('password should contain')) {
    return 'Password must be at least 8 characters with an uppercase letter, lowercase letter, number, and symbol.';
  }
  return msg || fallback;
}
