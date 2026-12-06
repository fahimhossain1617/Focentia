"use client";

import React, { useEffect, useState } from "react";
import { isNativePlatform } from "../lib/backendUrl";
import { releaseConfig } from "../config/release.config";
import DownloadLanding from "../app/download/DownloadLanding";
import { instrumentSerif, jetbrainsMono } from "../app/download/downloadFonts";
import "../app/download/download.css";
import WebAppShell from "./WebAppShell";

function shouldOpenWebApp(): boolean {
  if (typeof window === "undefined") return false;
  if (isNativePlatform()) return true;

  const isStandalone =
    (typeof window.matchMedia === "function" &&
      (window.matchMedia("(display-mode: standalone)").matches ||
        window.matchMedia("(display-mode: fullscreen)").matches ||
        window.matchMedia("(display-mode: minimal-ui)").matches ||
        window.matchMedia("(display-mode: window-controls-overlay)").matches)) ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true ||
    document.referrer.startsWith("android-app://");

  if (isStandalone) return true;

  const search = window.location.search || "";
  const hash = window.location.hash || "";

  return (
    search.includes("source=pwa") ||
    search.includes("mode=app") ||
    search.includes("shared_note=") ||
    search.includes("page=") ||
    search.includes("type=recovery") ||
    hash.includes("type=recovery")
  );
}

export default function RootRouteGate() {
  const [openApp, setOpenApp] = useState(false);

  useEffect(() => {
    if (shouldOpenWebApp()) {
      setOpenApp(true);
    }
  }, []);

  if (openApp) {
    return <WebAppShell />;
  }

  return (
    <div className={`${instrumentSerif.variable} ${jetbrainsMono.variable} h-full w-full`}>
      <DownloadLanding config={releaseConfig} />
    </div>
  );
}
