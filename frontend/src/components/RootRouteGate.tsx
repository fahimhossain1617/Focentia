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
    if (IS_CAPACITOR_EXPORT || isNativePlatform()) {
      setOpenApp(true);
      return;
    }
    if (isStandalonePwaWindow()) {
      setOpenApp(true);
      if (window.location.pathname === "/") {
        window.history.replaceState(null, "", "/app" + window.location.search + window.location.hash);
      }
    }
  }, []);

  if (openApp) {
    return <WebAppShell />;
  }

  return <LandingPage />;
}
