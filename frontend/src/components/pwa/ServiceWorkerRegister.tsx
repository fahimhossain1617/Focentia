"use client";

import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";

/**
 * Safely unregisters any previously installed PWA service worker and clears
 * legacy offline caches when Focentia is opened in a web browser.
 */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window === "undefined" || Capacitor.isNativePlatform()) return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => {
          for (const registration of registrations) {
            void registration.unregister();
          }
        })
        .catch(() => {});
    }

    if ("caches" in window) {
      caches
        .keys()
        .then((keys) => {
          for (const key of keys) {
            void caches.delete(key);
          }
        })
        .catch(() => {});
    }
  }, []);

  return null;
}
