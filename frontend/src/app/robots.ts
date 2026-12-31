import type { MetadataRoute } from "next";
import { SITE_URL } from "../lib/siteMetadata";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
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
          "/reset-password",
          "/reset-pin",
          "/auth/",
          "/s/",
          "/_next/",
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
