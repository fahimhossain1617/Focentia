"use client";

import React, { useEffect, useState } from "react";
import { isNativePlatform } from "../lib/backendUrl";
import LandingPage from "./landing/LandingPage";
import WebAppShell from "./WebAppShell";

const IS_CAPACITOR_EXPORT = process.env.NEXT_PUBLIC_CAPACITOR_BUILD === "true";

function isStandalonePwaWindow(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return (
      window.matchMedia?.("(display-mode: standalone)")?.matches ||
      window.matchMedia?.("(display-mode: fullscreen)")?.matches ||
      window.matchMedia?.("(display-mode: minimal-ui)")?.matches ||
      window.matchMedia?.("(display-mode: window-controls-overlay)")?.matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true ||
      document.referrer?.startsWith("android-app://")
    );
  } catch {
    return false;
  }
}

export default function RootRouteGate() {
  const [openApp, setOpenApp] = useState<boolean>(IS_CAPACITOR_EXPORT);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const hash = window.location.hash || "";
      const search = window.location.search || "";
      if (hash.includes("type=recovery") || search.includes("type=recovery")) {
        window.location.replace(`/reset-password${search}${hash}`);
        return;
      }
      if (search.includes("code=") || hash.includes("access_token=")) {
        window.location.replace(`/auth/callback${search}${hash}`);
        return;
      }
    }

    if (IS_CAPACITOR_EXPORT || isNativePlatform()) {
      setOpenApp(true);
      return;
    }
    if (isStandalonePwaWindow()) {
      setOpenApp(true);
      if (window.location.pathname === "/") {
        try {
          window.history.replaceState(
            window.history.state,
            "",
            "/app" + window.location.search + window.location.hash
          );
        } catch {}
      }
    }
  }, []);

  if (openApp) {
    return <WebAppShell />;
  }

  return <LandingPage />;
}
