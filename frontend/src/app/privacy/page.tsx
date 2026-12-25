import React from "react";
import type { Metadata } from "next";
import { buildPublicMetadata } from "../../lib/siteMetadata";
import LandingSubPage from "../../components/landing/LandingSubPage";

export const metadata: Metadata = buildPublicMetadata({
  title: "Privacy Policy — Focentia",
  description:
    "Your tasks, notes and diary are saved on your device first. Learn how Focentia handles sync, AI features, and permissions.",
  path: "/privacy",
  absoluteTitle: true,
});

export default function PrivacyPage() {
  return <LandingSubPage page="privacy" />;
}
