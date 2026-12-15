import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const ALLOWED_PUBLIC_ROUTES = new Set([
  "/",
  "/download",
  "/privacy",
  "/terms",
  "/auth/callback",
  "/reset-password",
]);

const STATIC_PUBLIC_EXACT = new Set([
  "/version.json",
  "/sw.js",
  "/robots.txt",
  "/sitemap.xml",
]);

const STATIC_EXT_REGEX =
  /\.(?:png|jpe?g|webp|svg|ico|gif|woff2?|ttf|eot|css|js|map|txt|xml|apk)$/i;

export function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const normalized = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");

  // Allow Next internals, API routes, hosted APK/release files, and static assets untouched
  if (
    normalized.startsWith("/_next/") ||
    normalized.startsWith("/api/") ||
    normalized.startsWith("/downloads/") ||
    normalized.startsWith("/icons/") ||
    normalized.startsWith("/assets/") ||
    STATIC_PUBLIC_EXACT.has(normalized) ||
    STATIC_EXT_REGEX.test(normalized)
  ) {
    return NextResponse.next();
  }

  // Return 410 Gone for removed PWA web app manifests so browsers unregister PWA metadata
  if (normalized === "/manifest.json" || normalized === "/manifest.webmanifest") {
    return NextResponse.json({ error: "PWA disabled" }, { status: 410 });
  }

  // Forward legacy root recovery/auth query links while blocking legacy PWA web-app params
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
      return NextResponse.redirect(new URL("/download", request.url));
    }
    return NextResponse.next();
  }

  if (ALLOWED_PUBLIC_ROUTES.has(normalized) || normalized.startsWith("/s/")) {
    return NextResponse.next();
  }

  // Allow direct app preview on localhost/127.0.0.1 during local development
  const host = request.nextUrl.hostname;
  if (
    process.env.NODE_ENV === "development" &&
    (host === "localhost" || host === "127.0.0.1")
  ) {
    return NextResponse.next();
  }

  // Redirect all web app routes (/app, /admin, /supervisor, /login, /signup, /verify, /reset-pin, demos, etc.)
  return NextResponse.redirect(new URL("/download", request.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|api/|downloads/).*)"],
};
