import React from "react";
import type { Metadata } from "next";
import RootRouteGate from "../components/RootRouteGate";
import { buildPublicMetadata } from "../lib/siteMetadata";
import { content } from "../lib/landing/content";

const siteTitle = "Focentia: plan, focus and study";
const siteDescription = content.hero.sub[0];

export const metadata: Metadata = buildPublicMetadata({
  title: siteTitle,
  description: siteDescription,
  path: "/",
  absoluteTitle: true,
});

export default function HomePage() {
  return <RootRouteGate />;
}
