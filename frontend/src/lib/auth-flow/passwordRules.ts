export const PASSWORD_MIN_LENGTH = 8;

/**
 * Exact symbol set enforced by Supabase Auth password policy
 * (matches the server error text verbatim).
 */
export const PASSWORD_SYMBOL_REGEX = /[!@#$%^&*()_+\-=[\]{};':"\\|<>?,./`~]/;

export interface PasswordRuleEvaluation {
  minLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
  passwordsMatch: boolean;
  allPasswordRulesMet: boolean;
  allValid: boolean;
}

export function evaluatePasswordRules(
  password: string,
  confirmPassword?: string
): PasswordRuleEvaluation {
  const safePassword = typeof password === "string" ? password : "";
  const minLength = safePassword.length >= PASSWORD_MIN_LENGTH;
  const hasUppercase = /[A-Z]/.test(safePassword);
  const hasLowercase = /[a-z]/.test(safePassword);
  const hasNumber = /[0-9]/.test(safePassword);
  const hasSymbol = PASSWORD_SYMBOL_REGEX.test(safePassword);
  const allPasswordRulesMet =
    minLength && hasUppercase && hasLowercase && hasNumber && hasSymbol;
  const passwordsMatch =
    confirmPassword === undefined
      ? true
      : safePassword.length > 0 && safePassword === confirmPassword;

  return {
    minLength,
    hasUppercase,
    hasLowercase,
    hasNumber,
    hasSymbol,
    passwordsMatch,
    allPasswordRulesMet,
    allValid: allPasswordRulesMet && passwordsMatch,
  };
}

export function getFirstPasswordRuleError(
  password: string,
  confirmPassword?: string
): string | null {
  const rules = evaluatePasswordRules(password, confirmPassword);
  if (!rules.minLength) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (!rules.hasUppercase) {
    return "Password must include at least one capital letter (A-Z).";
  }
  if (!rules.hasLowercase) {
    return "Password must include at least one small letter (a-z).";
  }
  if (!rules.hasNumber) {
    return "Password must include at least one number (0-9).";
  }
  if (!rules.hasSymbol) {
    return "Password must include at least one symbol (like ! @ # ?).";
  }
  if (confirmPassword !== undefined && !rules.passwordsMatch) {
    return "Passwords do not match.";
  }
  return null;
}

export function isServerPasswordError(rawError: string | null | undefined): boolean {
  const lower = (rawError || "").toLowerCase();
  return (
    lower.includes("password should contain") ||
    lower.includes("password should be") ||
    lower.includes("password must") ||
    lower.includes("weak password") ||
    lower.includes("invalid_password")
  );
}
