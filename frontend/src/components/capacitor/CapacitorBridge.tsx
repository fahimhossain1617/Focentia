"use client";

import { useEffect, useRef } from "react";
import { Capacitor, SystemBars, SystemBarsStyle, type PluginListenerHandle } from "@capacitor/core";
import { App } from "@capacitor/app";
import { StatusBar, Style } from "@capacitor/status-bar";
import { SplashScreen } from "@capacitor/splash-screen";
import { Keyboard, KeyboardResize } from "@capacitor/keyboard";
import { LocalNotifications } from "@capacitor/local-notifications";
import { useAppContext } from "@/context/AppContext";
import { backNavigationStack } from "@/lib/backNavigationStack";

/**
 * Native Capacitor bridge mounted once inside AppProvider.
 * Strictly no-ops when running in a standard web browser.
 */
export default function CapacitorBridge() {
  const { state, navigateTo, navigateBack } = useAppContext();
  const activePageRef = useRef<string>(state?.activePage || "today");
  const navigateToRef = useRef(navigateTo);
  const navigateBackRef = useRef(navigateBack);

  useEffect(() => {
    activePageRef.current = state?.activePage || "today";
  }, [state?.activePage]);

  useEffect(() => {
    navigateToRef.current = navigateTo;
  }, [navigateTo]);

  useEffect(() => {
    navigateBackRef.current = navigateBack;
  }, [navigateBack]);

  // One-time native shell setup (back button, splash, keyboard, local notifications)
  useEffect(() => {
    if (typeof window === "undefined" || !Capacitor.isNativePlatform()) return;

    const root = document.documentElement;
    root.classList.add("capacitor-native");
    if (Capacitor.getPlatform() === "android") {
      root.classList.add("capacitor-android");
    }

    const listeners: PluginListenerHandle[] = [];
    let isDisposed = false;

    let splashHidden = false;
    const hideNativeSplash = () => {
      if (splashHidden) return;
      splashHidden = true;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          void SplashScreen.hide().catch(() => {});
        });
      });
    };

    const onFirstPaint = () => hideNativeSplash();
    if ((window as unknown as { __ffFirstScreenPainted?: boolean }).__ffFirstScreenPainted) {
      hideNativeSplash();
    } else {
      window.addEventListener("focentia:first-screen-painted", onFirstPaint, { once: true });
    }
    const splashSafetyTimer = window.setTimeout(hideNativeSplash, 5000);

    const setup = async () => {
      // Single keyboard resizer rule (Task 8):
      // Let Android windowSoftInputMode="adjustResize" handle resizing cleanly in one motion.
      // Do NOT call Keyboard.setResizeMode(Body) here, which competes with adjustResize.

      try {
        const backHandle = await App.addListener("backButton", ({ canGoBack }) => {
          // 1. Always close the top-most active overlay / reader / note / sub-view first (LIFO)
          if (backNavigationStack.handleBack()) {
            return;
          }

          const pathname = window.location.pathname || "/";
          const isRootPath = pathname === "/" || pathname === "/index.html";

          if (!isRootPath) {
            if (pathname === "/app" || pathname === "/app/") {
              if (activePageRef.current !== "today") {
                navigateBackRef.current();
              } else {
                void App.exitApp();
              }
              return;
            }
            if (canGoBack && window.history.length > 1) {
              window.history.back();
            } else {
              navigateToRef.current("today", true);
            }
            return;
          }

          if (activePageRef.current !== "today") {
            navigateBackRef.current();
            return;
          }

          void App.exitApp();
        });
        if (isDisposed) {
          void backHandle.remove();
        } else {
          listeners.push(backHandle);
        }
      } catch (err) {
        console.warn("[CapacitorBridge] Back button listener failed:", err);
      }

      try {
        const scrollFocusedIntoView = (el?: HTMLElement | null) => {
          const target = el || (document.activeElement as HTMLElement | null);
          if (
            target &&
            (target.tagName === "INPUT" ||
              target.tagName === "TEXTAREA" ||
              target.isContentEditable)
          ) {
            setTimeout(() => {
              try {
                target.scrollIntoView({ block: "nearest", behavior: "smooth" });
              } catch {}
            }, 80);
          }
        };
        const onKbShow = (info?: { keyboardHeight?: number }) => {
          const kbHeight = Math.max(0, Math.round(info?.keyboardHeight || 0));
          document.documentElement.style.setProperty("--ff-kb-height", `${kbHeight}px`);
          document.documentElement.classList.add("cap-keyboard-open");
          window.dispatchEvent(
            new CustomEvent("focentia:keyboard", { detail: { open: true, height: kbHeight } })
          );
          scrollFocusedIntoView();
        };
        const onKbHide = () => {
          document.documentElement.style.setProperty("--ff-kb-height", "0px");
          document.documentElement.classList.remove("cap-keyboard-open");
          window.dispatchEvent(
            new CustomEvent("focentia:keyboard", { detail: { open: false, height: 0 } })
          );
        };
        const onFocusIn = (e: FocusEvent) => {
          if (document.documentElement.classList.contains("cap-keyboard-open")) {
            scrollFocusedIntoView(e.target as HTMLElement | null);
          }
        };
        document.addEventListener("focusin", onFocusIn, true);
        const kbWillShowHandle = await Keyboard.addListener("keyboardWillShow", onKbShow);
        const kbShowHandle = await Keyboard.addListener("keyboardDidShow", onKbShow);
        const kbWillHideHandle = await Keyboard.addListener("keyboardWillHide", onKbHide);
        const kbHideHandle = await Keyboard.addListener("keyboardDidHide", onKbHide);
        if (isDisposed) {
          document.removeEventListener("focusin", onFocusIn, true);
          void kbWillShowHandle.remove();
          void kbShowHandle.remove();
          void kbWillHideHandle.remove();
          void kbHideHandle.remove();
        } else {
          listeners.push(kbWillShowHandle, kbShowHandle, kbWillHideHandle, kbHideHandle);
          listeners.push({
            remove: async () => {
              document.removeEventListener("focusin", onFocusIn, true);
            },
          });
        }
      } catch {
        // Ignore keyboard listener errors
      }

      try {
        const urlHandle = await App.addListener("appUrlOpen", (event) => {
          try {
            const rawUrl = event?.url || "";
            if (!rawUrl) return;
            const parsed = new URL(rawUrl);
            const path =
              parsed.protocol === "com.focentia.app:"
                ? `/${(parsed.host + parsed.pathname).replace(/^\/+/, "")}`
                : parsed.pathname;
            const queryAndHash = `${parsed.search || ""}${parsed.hash || ""}`;
            if (
              path.startsWith("/reset-password") ||
              rawUrl.includes("type=recovery")
            ) {
              window.location.href = `/reset-password${queryAndHash}`;
            } else if (path.startsWith("/auth/callback") || parsed.searchParams.has("code")) {
              window.location.href = `/auth/callback${queryAndHash}`;
            } else if (path.startsWith("/login") || path.startsWith("/app")) {
              window.location.href = `${path}${queryAndHash}`;
            }
          } catch {}
        });
        if (isDisposed) {
          void urlHandle.remove();
        } else {
          listeners.push(urlHandle);
        }
      } catch {
        // Ignore appUrlOpen setup error
      }

      try {
        const notifHandle = await LocalNotifications.addListener(
          "localNotificationActionPerformed",
          (action) => {
            const extra = action.notification?.extra as
              | { actionRoute?: string; taskId?: string | number }
              | undefined;
            if (extra?.actionRoute) {
              window.dispatchEvent(
                new CustomEvent("focusforge:navigate", {
                  detail: {
                    route: extra.actionRoute,
                    taskId: extra.taskId,
                    action: action.actionId,
                  },
                })
              );
            }
          }
        );
        if (isDisposed) {
          void notifHandle.remove();
        } else {
          listeners.push(notifHandle);
        }
      } catch {
        // Ignore if LocalNotifications unavailable
      }
    };

    void setup();

    return () => {
      isDisposed = true;
      window.clearTimeout(splashSafetyTimer);
      window.removeEventListener("focentia:first-screen-painted", onFirstPaint);
      document.documentElement.style.setProperty("--ff-kb-height", "0px");
      document.documentElement.classList.remove("cap-keyboard-open");
      if (Capacitor.getPlatform() === "android") {
        void import("@/plugins/focentia-native")
          .then(({ FocentiaNative }) => FocentiaNative.setSoftInputMode({ mode: "adjustResize" }))
          .catch(() => {});
      }
      for (const handle of listeners) {
        void handle.remove().catch(() => {});
      }
    };
  }, []);

  // Single IME resizer: keep Android windowSoftInputMode set to adjustResize so
  // Capacitor 8 SystemBars on decorView receives real WindowInsetsCompat.Type.ime()
  // and shrinks the WebView cleanly in one place (never adjustNothing, never double padding).
  useEffect(() => {
    if (typeof window === "undefined" || !Capacitor.isNativePlatform()) return;
    if (Capacitor.getPlatform() !== "android") return;

    const enforceAdjustResize = () => {
      void import("@/plugins/focentia-native")
        .then(({ FocentiaNative }) => FocentiaNative.setSoftInputMode({ mode: "adjustResize" }))
        .catch(() => {});
    };

    enforceAdjustResize();

    let disposed = false;
    let resumeHandle: PluginListenerHandle | null = null;
    void App.addListener("appStateChange", ({ isActive }) => {
      if (isActive && !disposed) {
        enforceAdjustResize();
      }
    })
      .then((handle) => {
        if (disposed) {
          void handle.remove();
        } else {
          resumeHandle = handle;
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      if (resumeHandle) {
        void resumeHandle.remove().catch(() => {});
      }
    };
  }, []);

  // Sync Android StatusBar theme with app theme
  useEffect(() => {
    if (typeof window === "undefined" || !Capacitor.isNativePlatform()) return;

    const themeMode = state?.theme?.mode || "light";
    const isLight =
      themeMode === "light" ||
      (themeMode === "system" &&
        typeof window.matchMedia === "function" &&
        !window.matchMedia("(prefers-color-scheme: dark)").matches);

    const syncStatusBar = async () => {
      const bgHex = isLight ? "#F3F6FB" : "#0A0E1A";
      try {
        await SystemBars.setStyle({
          style: isLight ? SystemBarsStyle.Light : SystemBarsStyle.Dark,
        });
      } catch {
        // Ignore if SystemBars unavailable
      }
      try {
        await StatusBar.setStyle({
          style: isLight ? Style.Light : Style.Dark,
        });
      } catch {
        // Ignore on unsupported platforms
      }
      try {
        const { FocentiaNative } = await import("@/plugins/focentia-native");
        await FocentiaNative.setSystemBarsBackgroundColor({ color: bgHex });
        await FocentiaNative.setAppTheme({ theme: isLight ? "light" : "dark" });
      } catch {
        // Ignore if plugin unavailable
      }
    };

    void syncStatusBar();
  }, [state?.theme?.mode]);

  return null;
}
