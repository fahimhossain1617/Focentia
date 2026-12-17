import React from "react";
import type { Metadata } from "next";
import { releaseConfig } from "../../config/release.config";
import { buildPublicMetadata } from "../../lib/siteMetadata";
import DownloadLanding from "./DownloadLanding";

export const metadata: Metadata = buildPublicMetadata({
  title: `Focentia v${releaseConfig.version} — Download for Android`,
  description:
    "Plan. Focus. Grow — privately. Local-first study and productivity app for Android with Glory AI and end-to-end encryption.",
  path: "/download",
  absoluteTitle: true,
});

export default function DownloadPage() {
  return <DownloadLanding config={releaseConfig} />;
}
