"use client";

import { Capacitor } from "@capacitor/core";

/**
 * Legacy helper kept for compatibility across existing PWA checks.
 */
export function isRunningAsInstalledApp(): boolean {
  if (typeof window === "undefined") return false;
  if (Capacitor.isNativePlatform()) return true;
  try {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      window.matchMedia("(display-mode: minimal-ui)").matches ||
      window.matchMedia("(display-mode: window-controls-overlay)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
      document.referrer.startsWith("android-app://") ||
      window.location.search.includes("source=pwa") ||
      window.location.search.includes("mode=app") ||
      Boolean((window as unknown as { isAppInstalled?: boolean }).isAppInstalled)
    );
  } catch {
    return false;
  }
}

/**
 * Superseded by the unified GitHub-driven OTA UpdateService + UpdatePopup
 * mounted inside WebAppShell. Kept as a no-op component so layout imports
 * remain untouched.
 */
export default function PWAUpdater() {
  return null;
}
