"use client";

import React, { useEffect, useState } from "react";
import { isNativePlatform } from "../lib/backendUrl";
import { releaseConfig } from "../config/release.config";
import DownloadLanding from "../app/download/DownloadLanding";
import { instrumentSerif, jetbrainsMono } from "../app/download/downloadFonts";
import "../app/download/download.css";
import WebAppShell from "./WebAppShell";

const IS_CAPACITOR_EXPORT = process.env.NEXT_PUBLIC_CAPACITOR_BUILD === "true";

export default function RootRouteGate() {
  const [openApp, setOpenApp] = useState<boolean>(IS_CAPACITOR_EXPORT);

  useEffect(() => {
    if (IS_CAPACITOR_EXPORT || isNativePlatform()) {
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
