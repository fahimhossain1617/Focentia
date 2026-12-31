"use client";

import { Capacitor } from "@capacitor/core";

export const FOCENTIA_LANDING_URL = "https://focentia.vercel.app";
export const DEV_ANDROID_PREVIEW_KEY = "focentia_dev_android_preview";

/**
 * True ONLY on local development / localhost so the owner can preview
 * Android-only UI (Home Permission Card & Stay in Flow) in a desktop browser.
 * Always false on production public origins.
 */
export function isDevPreviewEnvironment(): boolean {
  if (typeof window === "undefined") return false;
  if (process.env.NODE_ENV === "development") return true;
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

/**
 * Checks whether the development-only Android UI preview toggle is active.
 * Triggered via `?preview=android` or `localStorage.setItem('focentia_dev_android_preview', 'true')`
 * strictly on localhost / development builds.
 */
export function isDevAndroidPreviewActive(): boolean {
  if (typeof window === "undefined" || !isDevPreviewEnvironment()) return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const param = params.get("preview");
    if (param === "android") {
      localStorage.setItem(DEV_ANDROID_PREVIEW_KEY, "true");
      return true;
    }
    if (param === "desktop" || param === "off") {
      localStorage.removeItem(DEV_ANDROID_PREVIEW_KEY);
      return false;
    }
    return localStorage.getItem(DEV_ANDROID_PREVIEW_KEY) === "true";
  } catch {
    return false;
  }
}

/**
 * True ONLY when running inside the real Focentia Capacitor Android APK (phone or tablet).
 * Never decided by screen width.
 */
export function isNativeAndroidApp(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
}

/**
 * True when Android-only UI (Home Permission Card, Stay in Flow) should render:
 * real Android APK OR explicit localhost/dev preview mode.
 */
export function isAndroidAppOrDevPreview(): boolean {
  return isNativeAndroidApp() || isDevAndroidPreviewActive();
}

/**
 * True when running in a web browser on an Android phone or Android tablet (not the APK).
 */
export function isAndroidWebBrowser(): boolean {
  if (typeof window === "undefined" || isNativeAndroidApp()) return false;
  const ua = navigator.userAgent || "";
  return /Android/i.test(ua);
}

/**
 * True when running in a phone/tablet web browser (iOS or Android, not the native APK).
 */
export function isMobileOrTabletBrowser(): boolean {
  if (typeof window === "undefined" || isNativeAndroidApp()) return false;
  const ua = navigator.userAgent || "";
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(ua);
  const isIpadOs = navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1;
  return isMobileUa || isIpadOs;
}

/**
 * True when running in a desktop/laptop browser or installed desktop PWA (never by width alone).
 */
export function isDesktopOrLaptopWeb(): boolean {
  if (typeof window === "undefined") return true;
  if (isNativeAndroidApp()) return false;
  return !isMobileOrTabletBrowser();
}
