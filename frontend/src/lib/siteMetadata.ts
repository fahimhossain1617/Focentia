import type { Metadata } from "next";

const rawSiteUrl = (
  process.env.NEXT_PUBLIC_APP_URL ||
  process.env.NEXT_PUBLIC_SITE_URL ||
  "https://focentia.vercel.app"
)
  .trim()
  .replace(/\/+$/, "");

export const SITE_URL = rawSiteUrl.includes("focus-forge-fahimhossain1617")
  ? "https://focentia.vercel.app"
  : rawSiteUrl;

export const OG_SHARE_IMAGE = {
  url: "/og-share.png",
  width: 1200,
  height: 630,
  type: "image/png",
  alt: "Focentia — Plan. Focus. Grow — privately.",
};

export const OG_SQUARE_IMAGE = {
  url: "/og-square.png",
  width: 600,
  height: 600,
  type: "image/png",
  alt: "Focentia",
};

export const SHARED_OG_IMAGES = [OG_SHARE_IMAGE, OG_SQUARE_IMAGE];

export function buildPublicMetadata(params: {
  title: string;
  description: string;
  path: string;
  absoluteTitle?: boolean;
  index?: boolean;
  follow?: boolean;
}): Metadata {
  const {
    title,
    description,
    path,
    absoluteTitle = false,
    index = true,
    follow = true,
  } = params;
  const cleanPath = path.startsWith("/") ? path : `/${path}`;

  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: {
      canonical: cleanPath,
    },
    openGraph: {
      title,
      description,
      url: cleanPath,
      siteName: "Focentia",
      locale: "en_US",
      type: "website",
      images: SHARED_OG_IMAGES,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [OG_SHARE_IMAGE.url],
    },
    robots: {
      index,
      follow,
    },
  };
}
