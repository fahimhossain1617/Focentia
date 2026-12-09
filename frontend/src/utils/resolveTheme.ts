/**
 * Resolves whether the effective UI theme is Light.
 * Default for Focentia is Light (when mode is undefined or "light").
 * Only returns false when mode is explicitly "dark", or "system" with a dark OS preference.
 */
export function resolveIsLightTheme(mode?: string | null): boolean {
  if (mode === "dark") return false;
  if (mode === "light") return true;
  if (mode === "system") {
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      return !window.matchMedia("(prefers-color-scheme: dark)").matches;
    }
    return true;
  }
  return true;
}
