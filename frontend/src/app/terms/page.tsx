import React from "react";
import type { Metadata } from "next";
import { buildPublicMetadata } from "../../lib/siteMetadata";
import LandingSubPage from "../../components/landing/LandingSubPage";

export const metadata: Metadata = buildPublicMetadata({
  title: "Terms and Conditions — Focentia",
  description:
    "Review the Terms and Conditions for using Focentia, a study and productivity tool.",
  path: "/terms",
  absoluteTitle: true,
});

export default function TermsPage() {
  return <LandingSubPage page="terms" />;
}
