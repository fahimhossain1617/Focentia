export const DEFAULT_NATIVE_API_BASE_URL =
  "https://focentia.vercel.app";

/**
 * Checks whether the app is currently running inside a Capacitor native shell (Android/iOS).
 */
export function isNativePlatform(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const cap = (window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean };
    }).Capacitor;
    return cap?.isNativePlatform?.() === true;
  } catch {
    return false;
  }
}

function normalizeAbsoluteHttpUrl(candidate: string | undefined): string {
  const trimmed = (candidate || "").trim().replace(/\/$/, "");
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return "";
}

/**
 * Resolves the external API base URL for both web and native Capacitor APK builds.
 * - Uses `NEXT_PUBLIC_API_BASE_URL` when configured as an absolute URL.
 * - Inside a native Capacitor APK (no local Next.js server), ALWAYS resolves to
 *   an absolute production URL (never relative).
 * - In standard browser sessions, preserves local IP / relative `/api` routing.
 */
export function getApiBaseUrl(): string {
  const configuredApiBase = normalizeAbsoluteHttpUrl(process.env.NEXT_PUBLIC_API_BASE_URL);
  if (configuredApiBase) {
    return configuredApiBase;
  }

  const configuredBackend = normalizeAbsoluteHttpUrl(process.env.NEXT_PUBLIC_BACKEND_URL);

  if (typeof window !== "undefined") {
    if (isNativePlatform()) {
      return configuredBackend || DEFAULT_NATIVE_API_BASE_URL;
    }

    const hostname = window.location.hostname;
    if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(hostname) && hostname !== "127.0.0.1") {
      return `http://${hostname}:3000`;
    }
    return "";
  }

  if (configuredBackend && !configuredBackend.includes("5000")) {
    return configuredBackend;
  }

  return "";
}

/**
 * Resolves an endpoint path (e.g. `/api/transcribe`) to a full URL when an external
 * API base URL is required (such as inside the Capacitor Android APK).
 */
export function resolveApiUrl(endpoint: string): string {
  if (/^https?:\/\//i.test(endpoint)) {
    return endpoint;
  }
  const normalizedPath = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  const baseUrl = getApiBaseUrl();
  if (isNativePlatform() && !baseUrl) {
    return `${DEFAULT_NATIVE_API_BASE_URL}${normalizedPath}`;
  }
  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath;
}

/**
 * Dynamically resolves the Backend URL for both local dev, Vercel production, and Capacitor APK.
 */
export function getBackendUrl(): string {
  return getApiBaseUrl();
}
