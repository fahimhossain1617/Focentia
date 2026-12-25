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
        allow: ["/", "/download", "/privacy", "/terms", "/permissions"],
        disallow: [
          "/api/",
          "/app",
          "/app/",
          "/admin",
          "/admin/",
          "/login",
          "/signup",
          "/supervisor",
          "/supervisor/",
          "/verify",
          "/verify/",
          "/reset-pin",
          "/auth/",
          "/_next/",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
