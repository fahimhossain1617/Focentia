"use client";

import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";

const IS_CAPACITOR_EXPORT = process.env.NEXT_PUBLIC_CAPACITOR_BUILD === "true";
const DEV_SW_HEALED_FLAG = "ff_dev_sw_healed";

function isLocalhostHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    hostname === "::1"
  );
}

/**
 * Registers the Focentia PWA service worker in production web browsers so Windows PWA
 * installation works while keeping native Capacitor APK builds and local/dev hosts free of stale SW caches.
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
    const isNonProd = process.env.NODE_ENV !== "production";
    const isLocalhost = isLocalhostHost(window.location.hostname);

    if (isNonProd || isLocalhost) {
      (async () => {
        try {
          const hadController = Boolean(navigator.serviceWorker.controller);
          const registrations = await navigator.serviceWorker
            .getRegistrations()
            .catch(() => [] as ServiceWorkerRegistration[]);
          const unregisterResults = await Promise.all(
            registrations.map((reg) => reg.unregister().catch(() => false))
          );
          const unregisteredAny = unregisterResults.some(Boolean);

          if ("caches" in window) {
            const cacheKeys = await caches.keys().catch(() => [] as string[]);
            await Promise.all(
              cacheKeys.map((key) => caches.delete(key).catch(() => false))
            );
          }

          if (!isDisposed && (hadController || unregisteredAny)) {
            let alreadyHealed = false;
            try {
              alreadyHealed =
                window.sessionStorage.getItem(DEV_SW_HEALED_FLAG) === "1";
              if (!alreadyHealed) {
                window.sessionStorage.setItem(DEV_SW_HEALED_FLAG, "1");
              }
            } catch {
              alreadyHealed = false;
            }
            if (!alreadyHealed) {
              window.location.reload();
            }
          }
        } catch {
          // Best-effort dev cache healing; never touch IndexedDB or localStorage.
        }
      })();

      return () => {
        isDisposed = true;
      };
    }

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
