"use client";

import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";

const IS_CAPACITOR_EXPORT = process.env.NEXT_PUBLIC_CAPACITOR_BUILD === "true";

/**
 * Registers the Focentia PWA service worker in web browsers so Windows PWA
 * installation works while keeping native Capacitor APK builds free of SW registration.
 */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      IS_CAPACITOR_EXPORT ||
      Capacitor.isNativePlatform()
    ) {
      return;
    }

    if (!("serviceWorker" in navigator)) return;

    let isDisposed = false;

    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((registration) => {
        if (isDisposed) return;
        registration.update().catch(() => {});
      })
      .catch(() => {});

    return () => {
      isDisposed = true;
    };
  }, []);

  return null;
}
