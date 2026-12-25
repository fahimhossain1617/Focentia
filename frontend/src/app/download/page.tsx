import React from "react";
import type { Metadata } from "next";
import { releaseConfig } from "../../config/release.config";
import { buildPublicMetadata } from "../../lib/siteMetadata";
import { content } from "../../lib/landing/content";
import LandingPage from "../../components/landing/LandingPage";

export const metadata: Metadata = buildPublicMetadata({
  title: `Focentia v${releaseConfig.version} — Download for Android`,
  description: content.hero.sub[0],
  path: "/download",
  absoluteTitle: true,
});

export default function DownloadPage() {
  return <LandingPage />;
}
