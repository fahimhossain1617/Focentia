import React from "react";
import type { Metadata } from "next";
import RootRouteGate from "../components/RootRouteGate";
import { buildPublicMetadata } from "../lib/siteMetadata";

export const metadata: Metadata = buildPublicMetadata({
  title: "Focentia — Plan. Focus. Grow — privately.",
  description:
    "A calm, local-first study and productivity companion for Android with Glory AI and end-to-end encryption.",
  path: "/",
  absoluteTitle: true,
});

export default function HomePage() {
  return <RootRouteGate />;
}
