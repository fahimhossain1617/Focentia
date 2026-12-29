import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

const versionCfgPath = path.join(process.cwd(), "..", "version.config.json");
const versionCfg = fs.existsSync(versionCfgPath)
  ? (JSON.parse(fs.readFileSync(versionCfgPath, "utf8")) as {
      versionName?: string;
      versionCode?: number;
    })
  : null;
const pkgJson = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")
) as { version?: string };
const pkgVersion = String(versionCfg?.versionName || pkgJson.version || "1.1.0").trim();
const verParts = pkgVersion
  .split(".")
  .map((part) => Number.parseInt(part.replace(/[^0-9]/g, ""), 10) || 0);
const formulaBuildNumber =
  (verParts[0] || 1) * 10000 + (verParts[1] || 0) * 100 + (verParts[2] || 0);
const computedBuildNumber = Number(versionCfg?.versionCode || formulaBuildNumber);

const isCapacitorBuild = process.env.CAPACITOR_BUILD === "true";

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_APP_VERSION:
      process.env.NEXT_PUBLIC_APP_VERSION || pkgVersion,
    NEXT_PUBLIC_BUILD_NUMBER:
      process.env.NEXT_PUBLIC_BUILD_NUMBER || String(computedBuildNumber),
    NEXT_PUBLIC_CAPACITOR_BUILD: isCapacitorBuild ? "true" : "false",
  },
  ...(isCapacitorBuild
    ? {
        output: "export",
        trailingSlash: true,
      }
    : {}),
  images: {
    unoptimized: true,
  },
  experimental: {
    agentUpgrade: "security",
  } as any,
  ...(!isCapacitorBuild
    ? {
        async headers() {
          return [
            {
              source: "/api/:path*",
              headers: [
                {
                  key: "Access-Control-Allow-Origin",
                  value: "*",
                },
                {
                  key: "Access-Control-Allow-Methods",
                  value: "GET,POST,PUT,PATCH,DELETE,OPTIONS",
                },
                {
                  key: "Access-Control-Allow-Headers",
                  value: "Content-Type, Authorization, apikey, x-user-id",
                },
              ],
            },
            {
              source: "/:path*",
              headers: [
                {
                  key: "X-Frame-Options",
                  value: "DENY",
                },
                {
                  key: "X-Content-Type-Options",
                  value: "nosniff",
                },
                {
                  key: "Referrer-Policy",
                  value: "strict-origin-when-cross-origin",
                },
                {
                  key: "Permissions-Policy",
                  value: "camera=(), geolocation=(), microphone=(self)",
                },
                {
                  key: "Strict-Transport-Security",
                  value: "max-age=63072000; includeSubDomains; preload",
                },
                {
                  key: "X-XSS-Protection",
                  value: "1; mode=block",
                },
              ],
            },
            {
              source: "/silk-wave.html",
              headers: [
                {
                  key: "X-Frame-Options",
                  value: "SAMEORIGIN",
                },
              ],
            },
            {
              source: "/sw.js",
              headers: [
                {
                  key: "Cache-Control",
                  value: "no-cache, no-store, must-revalidate",
                },
                {
                  key: "Service-Worker-Allowed",
                  value: "/",
                },
              ],
            },
            {
              source: "/:path(workbox-.*)",
              headers: [
                {
                  key: "Cache-Control",
                  value: "no-cache, no-store, must-revalidate",
                },
              ],
            },
            {
              source: "/manifest.json",
              headers: [
                {
                  key: "Cache-Control",
                  value: "no-cache, no-store, must-revalidate, max-age=0",
                },
              ],
            },
            {
              source: "/manifest.webmanifest",
              headers: [
                {
                  key: "Content-Type",
                  value: "application/manifest+json; charset=utf-8",
                },
                {
                  key: "Cache-Control",
                  value: "no-cache, no-store, must-revalidate, max-age=0",
                },
              ],
            },
            {
              source: "/downloads/:apkFile((?:Focentia-|focentia-v).*\\.apk)",
              headers: [
                {
                  key: "Content-Type",
                  value: "application/vnd.android.package-archive",
                },
                {
                  key: "Content-Disposition",
                  value: 'attachment; filename=":apkFile"',
                },
                {
                  key: "X-Content-Type-Options",
                  value: "nosniff",
                },
                {
                  key: "Cache-Control",
                  value: "public, max-age=31536000, immutable",
                },
              ],
            },
            {
              source: "/version.json",
              headers: [
                {
                  key: "Cache-Control",
                  value: "no-cache, no-store, must-revalidate, max-age=0",
                },
                {
                  key: "Pragma",
                  value: "no-cache",
                },
                {
                  key: "Expires",
                  value: "0",
                },
                {
                  key: "Access-Control-Allow-Origin",
                  value: "*",
                },
                {
                  key: "X-Content-Type-Options",
                  value: "nosniff",
                },
              ],
            },
            {
              source: "/downloads/release-manifest.json",
              headers: [
                {
                  key: "Cache-Control",
                  value: "no-cache, no-store, must-revalidate, max-age=0",
                },
                {
                  key: "X-Content-Type-Options",
                  value: "nosniff",
                },
              ],
            },
          ];
        },
        async rewrites() {
          return [
            {
              source: "/downloads/focentia-v:ver.apk",
              destination: "/downloads/Focentia-:ver.apk",
            },
          ];
        },
      }
    : {}),
};

export default nextConfig;
