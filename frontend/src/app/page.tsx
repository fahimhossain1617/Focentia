import React from "react";
import type { Metadata } from "next";
import RootRouteGate from "../components/RootRouteGate";

export const metadata: Metadata = {
  title: "Focentia — Plan. Focus. Grow — privately.",
  description:
    "A calm, local-first study and productivity companion for Android and web with Glory AI and end-to-end encryption.",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "Focentia — Plan. Focus. Grow — privately.",
    description:
      "A calm, local-first study and productivity companion for Android and web with Glory AI.",
    url: "/",
    siteName: "Focentia",
    type: "website",
    images: [
      {
        url: "/icons/icon-512x512.png",
        width: 512,
        height: 512,
        alt: "Focentia",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: "Focentia — Plan. Focus. Grow — privately.",
    description:
      "A calm, local-first study and productivity companion for Android and web with Glory AI.",
    images: ["/icons/icon-512x512.png"],
  },
};

export default function HomePage() {
  return <RootRouteGate />;
}
