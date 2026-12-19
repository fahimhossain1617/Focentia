export interface CuratedCity {
  name: string;
  bn: string;
  lat: number;
  lon: number;
}

export interface GeocodedCity {
  name: string;
  lat: number;
  lon: number;
}

export interface WebWeatherSnapshot {
  city: string;
  tempC: number;
  symbolCode: string;
  fetchedAtMs: number;
  valid: boolean;
}

export const CURATED_CITIES: CuratedCity[] = [
  { name: "Dhaka", bn: "ঢাকা", lat: 23.8103, lon: 90.4125 },
  { name: "Chattogram", bn: "চট্টগ্রাম", lat: 22.3569, lon: 91.7832 },
  { name: "Sylhet", bn: "সিলেট", lat: 24.8949, lon: 91.8687 },
  { name: "Rajshahi", bn: "রাজশাহী", lat: 24.3745, lon: 88.6042 },
  { name: "Khulna", bn: "খুলনা", lat: 22.8456, lon: 89.5403 },
  { name: "Barishal", bn: "বরিশাল", lat: 22.701, lon: 90.3535 },
  { name: "Rangpur", bn: "রংপুর", lat: 25.7439, lon: 89.2752 },
  { name: "Mymensingh", bn: "ময়মনসিংহ", lat: 24.7471, lon: 90.4203 },
  { name: "Kolkata", bn: "কলকাতা", lat: 22.5726, lon: 88.3639 },
  { name: "London", bn: "লন্ডন", lat: 51.5072, lon: -0.1276 },
  { name: "New York", bn: "নিউ ইয়র্ক", lat: 40.7128, lon: -74.006 },
  { name: "Dubai", bn: "দুবাই", lat: 25.2048, lon: 55.2708 },
];

const WEATHER_CACHE_KEY = "focentia_web_weather_cache_v1";
const WEATHER_TTL_MS = 60 * 60 * 1000; // 1 hour

/**
 * Resolves ANY typed city or town in the world to coordinates using the free,
 * key-less Open-Meteo Geocoding API (checking curated shortcuts first for instant hit).
 * Returns null if the place cannot be found.
 */
export async function geocodeCityName(rawQuery: string): Promise<GeocodedCity | null> {
  const trimmed = rawQuery.trim();
  if (!trimmed) return null;

  const curated = CURATED_CITIES.find(
    (c) => c.name.toLowerCase() === trimmed.toLowerCase() || c.bn === trimmed
  );
  if (curated) {
    return { name: curated.name, lat: curated.lat, lon: curated.lon };
  }

  // 1. Try server-side geocoder (/api/weather?geocode=...) which combines Open-Meteo + Nominatim
  try {
    const res = await fetch(`/api/weather?geocode=${encodeURIComponent(trimmed)}`, {
      method: "GET",
    });
    if (res.ok) {
      const data = (await res.json()) as {
        found?: boolean;
        name?: string;
        lat?: number;
        lon?: number;
      };
      if (
        data?.found &&
        typeof data.lat === "number" &&
        typeof data.lon === "number" &&
        Number.isFinite(data.lat) &&
        Number.isFinite(data.lon)
      ) {
        return {
          name: (data.name || trimmed).trim(),
          lat: data.lat,
          lon: data.lon,
        };
      }
    }
    if (res.status === 404) return null;
  } catch {
    // Fallback to direct Open-Meteo (e.g. inside static Capacitor Android WebView)
  }

  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      trimmed
    )}&count=1&language=en&format=json`;
    const res = await fetch(url, { method: "GET" });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: Array<{ name?: string; latitude?: number; longitude?: number }>;
    };
    const first = data?.results?.[0];
    if (
      !first ||
      typeof first.latitude !== "number" ||
      typeof first.longitude !== "number" ||
      !Number.isFinite(first.latitude) ||
      !Number.isFinite(first.longitude)
    ) {
      return null;
    }
    return {
      name: (first.name || trimmed).trim(),
      lat: first.latitude,
      lon: first.longitude,
    };
  } catch {
    return null;
  }
}

export function loadCachedWebWeather(city: string): WebWeatherSnapshot | null {
  if (typeof window === "undefined" || !city.trim()) return null;
  try {
    const raw = localStorage.getItem(WEATHER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WebWeatherSnapshot;
    if (!parsed?.valid) return null;
    if (parsed.city.toLowerCase() !== city.trim().toLowerCase()) return null;
    if (Date.now() - parsed.fetchedAtMs > WEATHER_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearCachedWebWeather(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(WEATHER_CACHE_KEY);
  } catch {
    // ignore
  }
}

export async function fetchWebWeather(
  city: string,
  lat?: number,
  lon?: number
): Promise<WebWeatherSnapshot | null> {
  const cleanCity = city.trim();
  if (!cleanCity) return null;

  const cached = loadCachedWebWeather(cleanCity);
  if (cached) return cached;

  let resolvedLat = lat;
  let resolvedLon = lon;
  let resolvedName = cleanCity;

  if (
    typeof resolvedLat !== "number" ||
    typeof resolvedLon !== "number" ||
    !Number.isFinite(resolvedLat) ||
    !Number.isFinite(resolvedLon)
  ) {
    const geo = await geocodeCityName(cleanCity);
    if (!geo) return null;
    resolvedLat = geo.lat;
    resolvedLon = geo.lon;
    resolvedName = geo.name;
  }

  try {
    const res = await fetch(
      `/api/weather?lat=${encodeURIComponent(String(resolvedLat))}&lon=${encodeURIComponent(
        String(resolvedLon)
      )}&city=${encodeURIComponent(resolvedName)}`
    );
    if (!res.ok) return null;
    const snap = (await res.json()) as WebWeatherSnapshot;
    if (!snap?.valid || typeof snap.tempC !== "number") return null;
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(snap));
      } catch {
        // ignore
      }
    }
    return snap;
  } catch {
    return null;
  }
}

/**
 * Exact mirror of `NotchWeatherService.formatCondition` in Kotlin.
 */
export function formatWeatherCondition(
  symbolCode: string,
  tempC: number,
  isBn: boolean
): string {
  const base = (symbolCode || "")
    .toLowerCase()
    .replace(/_day$/, "")
    .replace(/_night$/, "")
    .replace(/_polartwilight$/, "");
  if (base.includes("thunder")) return isBn ? "বজ্রবৃষ্টি" : "Storm";
  if (base.includes("rain")) return isBn ? "বৃষ্টি" : "Rain";
  if (base.includes("snow") || base.includes("sleet")) return isBn ? "তুষার" : "Snow";
  if (base.includes("fog")) return isBn ? "কুয়াশা" : "Foggy";
  if (base.includes("cloudy")) return isBn ? "মেঘলা" : "Cloudy";
  if (tempC >= 32) return isBn ? "গরম" : "Hot";
  if (tempC <= 18) return isBn ? "ঠান্ডা" : "Cold";
  return isBn ? "স্বাভাবিক" : "Clear";
}

export function localizeDigits(text: string, isBn: boolean): string {
  if (!isBn) return text;
  const bnDigits = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];
  return text.replace(/[0-9]/g, (d) => bnDigits[Number(d)] ?? d);
}
