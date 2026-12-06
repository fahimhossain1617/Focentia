import React from "react";
import type { Metadata } from "next";
import { releaseConfig } from "../../config/release.config";
import DownloadLanding from "./DownloadLanding";

export const metadata: Metadata = {
  title: `Focentia v${releaseConfig.version} — Download for Android`,
  description:
    "Plan. Focus. Grow — privately. Local-first study and productivity app for Android with Glory AI and end-to-end encryption.",
  alternates: {
    canonical: "/download",
  },
  openGraph: {
    title: "Focentia for Android",
    description:
      "Plan. Focus. Grow — privately. Local-first study and productivity app for Android.",
    url: "/download",
    siteName: "Focentia",
    type: "website",
    images: [
      {
        url: "/icons/icon-512x512.png",
        width: 512,
        height: 512,
        alt: "Focentia for Android",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: "Focentia for Android",
    description:
      "Plan. Focus. Grow — privately. Local-first study and productivity app for Android.",
    images: ["/icons/icon-512x512.png"],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function DownloadPage() {
  return <DownloadLanding config={releaseConfig} />;
}
