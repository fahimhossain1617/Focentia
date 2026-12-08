"use client";

import { Capacitor } from "@capacitor/core";

/**
 * Legacy helper kept for compatibility across existing PWA checks.
 */
export function isRunningAsInstalledApp(): boolean {
  if (typeof window === "undefined") return false;
  return Capacitor.isNativePlatform();
}

/**
 * Superseded by the unified GitHub-driven OTA UpdateService + UpdatePopup
 * mounted inside WebAppShell. Kept as a no-op component so layout imports
 * remain untouched.
 */
export default function PWAUpdater() {
  return null;
}
