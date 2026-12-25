import React from "react";
import type { Metadata } from "next";
import { buildPublicMetadata } from "../../lib/siteMetadata";
import LandingSubPage from "../../components/landing/LandingSubPage";

export const metadata: Metadata = buildPublicMetadata({
  title: "Permissions — Focentia",
  description:
    "Why Focentia asks for Android permissions and how each optional permission works.",
  path: "/permissions",
  absoluteTitle: true,
});

export default function PermissionsPage() {
  return <LandingSubPage page="permissions" />;
}
