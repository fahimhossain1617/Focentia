import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const ALLOWED_PUBLIC_ROUTES = new Set([
  "/",
  "/app",
  "/download",
  "/privacy",
  "/terms",
  "/permissions",
  "/login",
  "/signup",
  "/verify",
  "/auth/callback",
  "/reset-password",
  "/reset-pin",
]);

const RESET_PASSWORD_ALIASES = new Set([
  "/auth/reset-password",
  "/forgot-password",
  "/new-password",
  "/update-password",
  "/reset",
]);

const STATIC_PUBLIC_EXACT = new Set([
  "/version.json",
  "/manifest.webmanifest",
  "/manifest.json",
  "/sw.js",
  "/robots.txt",
  "/sitemap.xml",
  "/silk-wave.html",
]);

const STATIC_EXT_REGEX =
  /\.(?:png|jpe?g|webp|svg|ico|gif|mp4|webm|woff2?|ttf|eot|css|js|map|txt|xml|apk|webmanifest)$/i;

export function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const normalized = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");

  // Enforce https://focentia.vercel.app as the single canonical web & notification origin.
  // Redirect the legacy focus-forge-*.vercel.app host permanently (keep /api/* intact for CORS).
  const reqHost = (request.headers.get("host") || request.nextUrl.hostname || "").toLowerCase();
  if (
    reqHost.includes("focus-forge") &&
    reqHost.endsWith(".vercel.app") &&
    !normalized.startsWith("/api/")
  ) {
    const canonicalUrl = new URL(request.nextUrl.pathname + request.nextUrl.search, "https://focentia.vercel.app");
    return NextResponse.redirect(canonicalUrl, 308);
  }

  // Allow Next internals, API routes, hosted APK/release files, and static assets untouched
  if (
    normalized.startsWith("/_next/") ||
    normalized.startsWith("/api/") ||
    normalized.startsWith("/downloads/") ||
    normalized.startsWith("/icons/") ||
    normalized.startsWith("/media/") ||
    normalized.startsWith("/.well-known/") ||
    STATIC_PUBLIC_EXACT.has(normalized) ||
    STATIC_EXT_REGEX.test(normalized)
  ) {
    return NextResponse.next();
  }

  // Forward legacy / variant password-reset paths cleanly with query params intact
  if (RESET_PASSWORD_ALIASES.has(normalized)) {
    const target = request.nextUrl.clone();
    target.pathname = "/reset-password";
    return NextResponse.redirect(target);
  }

  if (normalized === "/auth/confirm" || normalized === "/auth/verify") {
    const target = request.nextUrl.clone();
    target.pathname = searchParams.get("type") === "recovery" ? "/reset-password" : "/auth/callback";
    return NextResponse.redirect(target);
  }

  // Forward root recovery/auth/PWA launch query links cleanly
  if (normalized === "/") {
    if (searchParams.get("type") === "recovery") {
      const target = request.nextUrl.clone();
      target.pathname = "/reset-password";
      return NextResponse.redirect(target);
    }
    if (searchParams.has("code")) {
      const target = request.nextUrl.clone();
      target.pathname = "/auth/callback";
      return NextResponse.redirect(target);
    }
    if (
      searchParams.has("source") ||
      searchParams.has("mode") ||
      searchParams.has("shared_note") ||
      searchParams.has("page")
    ) {
      const target = request.nextUrl.clone();
      target.pathname = "/app";
      return NextResponse.redirect(target);
    }
    return NextResponse.next();
  }

  if (ALLOWED_PUBLIC_ROUTES.has(normalized) || normalized.startsWith("/s/")) {
    return NextResponse.next();
  }

  // Allow direct app preview on localhost/127.0.0.1 during local development
  const host = request.nextUrl.hostname;
  if (
    (host === "localhost" || host === "127.0.0.1") &&
    (process.env.NODE_ENV === "development" ||
      normalized === "/notch-ai-demo" ||
      normalized === "/onboarding-demo" ||
      normalized === "/notification-icon-demo")
  ) {
    return NextResponse.next();
  }

  // Redirect unexposed routes (/admin, /supervisor, demos, etc.)
  return NextResponse.redirect(new URL("/", request.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|api/|downloads/).*)"],
};
