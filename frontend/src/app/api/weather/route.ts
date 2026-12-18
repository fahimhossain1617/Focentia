import { NextRequest, NextResponse } from "next/server";

const MET_NORWAY_USER_AGENT = "Focentia/1.1.30 (https://focentia.vercel.app)";

/**
 * Server-side weather proxy for Focentia PC/Web Notch.
 * MET Norway (api.met.no) requires a descriptive User-Agent header that browsers
 * cannot set from client-side fetch, so we proxy it cleanly here with hourly caching.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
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
