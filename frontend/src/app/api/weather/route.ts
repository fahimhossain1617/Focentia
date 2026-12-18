import { NextRequest, NextResponse } from "next/server";

const MET_NORWAY_USER_AGENT = "Focentia/1.1.30 (https://focentia.vercel.app)";

/**
 * Server-side weather proxy for Focentia PC/Web Notch.
 * MET Norway (api.met.no) requires a descriptive User-Agent header that browsers
 * cannot set from client-side fetch, so we proxy it cleanly here with hourly caching.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;

  // Optional free key-less geocoding fallback (Open-Meteo -> Nominatim) for any typed city/town (e.g. Cumilla)
  const geocodeQuery = (searchParams.get("geocode") || "").trim();
  if (geocodeQuery) {
    try {
      const omRes = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
          geocodeQuery
        )}&count=1&language=en&format=json`,
        { headers: { Accept: "application/json" } }
      );
      if (omRes.ok) {
        const omJson = (await omRes.json()) as {
          results?: Array<{ name?: string; latitude?: number; longitude?: number }>;
        };
        const first = omJson?.results?.[0];
        if (first && typeof first.latitude === "number" && typeof first.longitude === "number") {
          return NextResponse.json({
            found: true,
            name: (first.name || geocodeQuery).trim(),
            lat: first.latitude,
            lon: first.longitude,
          });
        }
      }

      // Fallback to OpenStreetMap Nominatim (recognizes Cumilla, Bogura, Jashore, and all local spellings)
      const nomRes = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
          geocodeQuery
        )}&format=json&limit=1`,
        {
          headers: {
            "User-Agent": MET_NORWAY_USER_AGENT,
            Accept: "application/json",
          },
        }
      );
      if (nomRes.ok) {
        const nomArr = (await nomRes.json()) as Array<{
          name?: string;
          display_name?: string;
          lat?: string;
          lon?: string;
        }>;
        const first = nomArr?.[0];
        const lat = Number(first?.lat);
        const lon = Number(first?.lon);
        if (first && Number.isFinite(lat) && Number.isFinite(lon)) {
          const shortName =
            (first.name || first.display_name?.split(",")[0] || geocodeQuery).trim();
          return NextResponse.json({
            found: true,
            name: shortName,
            lat,
            lon,
          });
        }
      }
      return NextResponse.json({ found: false }, { status: 404 });
    } catch {
      return NextResponse.json({ found: false }, { status: 502 });
    }
  }

  const latRaw = Number(searchParams.get("lat"));
  const lonRaw = Number(searchParams.get("lon"));
  const city = (searchParams.get("city") || "").trim();

  if (
    !Number.isFinite(latRaw) ||
    !Number.isFinite(lonRaw) ||
    latRaw < -90 ||
    latRaw > 90 ||
    lonRaw < -180 ||
    lonRaw > 180
  ) {
    return NextResponse.json(
      { error: "Valid lat and lon query parameters are required." },
      { status: 400 }
    );
  }

  const latStr = latRaw.toFixed(4);
  const lonStr = lonRaw.toFixed(4);
  const metUrl = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${latStr}&lon=${lonStr}`;

  try {
    const res = await fetch(metUrl, {
      headers: {
        "User-Agent": MET_NORWAY_USER_AGENT,
        Accept: "application/json",
      },
      next: { revalidate: 3600 },
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: "Upstream weather provider unavailable." },
        { status: 502 }
      );
    }

    const json = (await res.json()) as {
      properties?: {
        timeseries?: Array<{
          data?: {
            instant?: { details?: { air_temperature?: number } };
            next_1_hours?: { summary?: { symbol_code?: string } };
            next_6_hours?: { summary?: { symbol_code?: string } };
          };
        }>;
      };
    };

    const first = json?.properties?.timeseries?.[0]?.data;
    const tempRaw = first?.instant?.details?.air_temperature;
    if (typeof tempRaw !== "number" || !Number.isFinite(tempRaw)) {
      return NextResponse.json(
        { error: "Weather data missing temperature." },
        { status: 502 }
      );
    }

    const symbolCode =
      first?.next_1_hours?.summary?.symbol_code ||
      first?.next_6_hours?.summary?.symbol_code ||
      "";

    return NextResponse.json(
      {
        city: city || "Unknown",
        tempC: Math.round(tempRaw),
        symbolCode,
        fetchedAtMs: Date.now(),
        valid: true,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=600",
        },
      }
    );
  } catch {
    return NextResponse.json(
      { error: "Failed to fetch weather." },
      { status: 502 }
    );
  }
}
