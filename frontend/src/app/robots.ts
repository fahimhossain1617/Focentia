import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    "https://focentia.vercel.app";
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/download", "/login", "/signup", "/privacy", "/terms"],
        disallow: [
          "/api/",
          "/supervisor",
          "/supervisor/",
          "/verify",
          "/verify/",
          "/auth/",
          "/_next/",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
