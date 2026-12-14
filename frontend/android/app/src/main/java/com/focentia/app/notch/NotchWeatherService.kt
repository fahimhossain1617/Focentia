package com.focentia.app.notch

import android.content.Context
import android.location.Geocoder
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.Executors
import kotlin.math.roundToInt

/**
 * Lightweight, privacy-first weather helper using MET Norway (api.met.no).
 *
 * Root-cause fix (Round 2): Removed ConnectivityManager.getActiveNetwork() check because it
 * requires ACCESS_NETWORK_STATE (not declared in AndroidManifest.xml), which previously threw
 * SecurityException and silently blocked every weather request. Now uses direct HTTPS with
 * clean IOException handling and zero extra permissions.
 */
object NotchWeatherService {

    const val MIN_CACHE_TTL_MS = 60L * 60_000L
    private const val USER_AGENT = "Focentia/1.1.14 (https://focentia.vercel.app)"
    private val executor = Executors.newSingleThreadExecutor()

    @Volatile
    private var inFlight: Boolean = false

    @Volatile
    var lastFetchFailed: Boolean = false
        private set

    fun effectiveCity(cfg: NotchConfig): String =
        cfg.weatherCity.trim().ifEmpty { NotchConfig.DEFAULT_WEATHER_CITY }

    fun shouldRefresh(
        cached: NotchWeatherSnapshot?,
        cfg: NotchConfig,
        nowWallMs: Long,
    ): Boolean {
        val city = effectiveCity(cfg)
        if (cached == null || !cached.valid) return true
        if (!cached.city.equals(city, ignoreCase = true)) return true
        val expiryBoundary = maxOf(cached.fetchedAtMs + MIN_CACHE_TTL_MS, cached.expiresAtMs)
        return nowWallMs >= expiryBoundary
    }

    fun isCacheUsable(
        cached: NotchWeatherSnapshot?,
        cfg: NotchConfig,
        nowWallMs: Long,
    ): Boolean {
        if (cached == null || !cached.valid) return false
        val city = effectiveCity(cfg)
        if (!cached.city.equals(city, ignoreCase = true)) return false
        return cached.fetchedAtMs <= nowWallMs + 60_000L
    }

    fun refreshIfNeeded(
        context: Context,
        store: NotchStore,
        onUpdated: () -> Unit,
    ) {
        val cfg = store.loadConfig()
        val city = effectiveCity(cfg)
        val now = System.currentTimeMillis()
        val cached = store.loadWeatherCache()
        if (!shouldRefresh(cached, cfg, now)) return
        if (inFlight) return

        inFlight = true
        executor.execute {
            try {
                val coords = resolveCoordinates(context, cfg, city)
                val snap = if (coords != null) {
                    fetchFromMetNorway(city, coords.first, coords.second, System.currentTimeMillis())
                } else {
                    null
                }
                if (snap != null && snap.valid) {
                    lastFetchFailed = false
                    store.saveWeatherCache(snap)
                    onUpdated()
                } else {
                    lastFetchFailed = true
                    onUpdated()
                }
            } catch (_: Throwable) {
                lastFetchFailed = true
                onUpdated()
            } finally {
                inFlight = false
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun resolveCoordinates(
        context: Context,
        cfg: NotchConfig,
        city: String,
    ): Pair<Double, Double>? {
        if (city.equals(NotchConfig.DEFAULT_WEATHER_CITY, ignoreCase = true) &&
            (cfg.weatherLat.isNaN() || cfg.weatherLon.isNaN())
        ) {
            return NotchConfig.DEFAULT_WEATHER_LAT to NotchConfig.DEFAULT_WEATHER_LON
        }
        if (!cfg.weatherLat.isNaN() && !cfg.weatherLon.isNaN() &&
            cfg.weatherLat in -90.0..90.0 && cfg.weatherLon in -180.0..180.0
        ) {
            return cfg.weatherLat to cfg.weatherLon
        }
        return try {
            if (!Geocoder.isPresent()) return null
            val geocoder = Geocoder(context, Locale.ENGLISH)
            val list = geocoder.getFromLocationName(city, 1)
            val first = list?.firstOrNull() ?: return null
            first.latitude to first.longitude
        } catch (_: Throwable) {
            null
        }
    }

    private fun fetchFromMetNorway(
        city: String,
        lat: Double,
        lon: Double,
        nowWallMs: Long,
    ): NotchWeatherSnapshot? {
        val latStr = String.format(Locale.US, "%.4f", lat)
        val lonStr = String.format(Locale.US, "%.4f", lon)
        val url = URL("https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=$latStr&lon=$lonStr")
        val conn = (url.openConnection() as? HttpURLConnection) ?: return null
        return try {
            conn.requestMethod = "GET"
            conn.connectTimeout = 6000
            conn.readTimeout = 6000
            conn.setRequestProperty("User-Agent", USER_AGENT)
            conn.setRequestProperty("Accept", "application/json")
            if (conn.responseCode !in 200..299) return null
            val expiresAt = parseExpiryMs(
                cacheControl = conn.getHeaderField("Cache-Control"),
                expiresHeader = conn.getHeaderField("Expires"),
                nowWallMs = nowWallMs
            )
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            parseMetNorwayCompactJson(city, body, nowWallMs, expiresAt)
        } finally {
            conn.disconnect()
        }
    }

    fun parseExpiryMs(
        cacheControl: String?,
        expiresHeader: String?,
        nowWallMs: Long,
    ): Long {
        val minExpiry = nowWallMs + MIN_CACHE_TTL_MS
        if (!cacheControl.isNullOrBlank()) {
            val match = Regex("max-age=(\\d+)").find(cacheControl.lowercase(Locale.US))
            val sec = match?.groupValues?.getOrNull(1)?.toLongOrNull()
            if (sec != null && sec > 0L) {
                return maxOf(minExpiry, nowWallMs + sec * 1000L)
            }
        }
        if (!expiresHeader.isNullOrBlank()) {
            try {
                val fmt = SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss zzz", Locale.US).apply {
                    timeZone = TimeZone.getTimeZone("GMT")
                }
                val parsed = fmt.parse(expiresHeader)?.time
                if (parsed != null && parsed > minExpiry) {
                    return parsed
                }
            } catch (_: Throwable) {
            }
        }
        return minExpiry
    }

    fun parseMetNorwayCompactJson(
        city: String,
        rawJson: String,
        nowWallMs: Long,
        expiresAtMs: Long = nowWallMs + MIN_CACHE_TTL_MS,
    ): NotchWeatherSnapshot? {
        return try {
            val root = JSONObject(rawJson)
            val props = root.optJSONObject("properties") ?: return null
            val series = props.optJSONArray("timeseries") ?: return null
            if (series.length() == 0) return null
            val first = series.getJSONObject(0)
            val data = first.optJSONObject("data") ?: return null
            val instant = data.optJSONObject("instant")?.optJSONObject("details") ?: return null
            if (!instant.has("air_temperature")) return null
            val tempC = instant.getDouble("air_temperature").roundToInt()
            val symbol = data.optJSONObject("next_1_hours")
                ?.optJSONObject("summary")
                ?.optString("symbol_code", "")
                ?.ifBlank {
                    data.optJSONObject("next_6_hours")
                        ?.optJSONObject("summary")
                        ?.optString("symbol_code", "")
                        .orEmpty()
                }
                .orEmpty()
            NotchWeatherSnapshot(
                city = city.trim(),
                tempC = tempC,
                symbolCode = symbol,
                fetchedAtMs = nowWallMs,
                expiresAtMs = maxOf(expiresAtMs, nowWallMs + MIN_CACHE_TTL_MS),
                valid = true,
            )
        } catch (_: Throwable) {
            null
        }
    }

    fun formatCondition(symbolCode: String, tempC: Int, isBn: Boolean): String {
        val base = symbolCode.lowercase(Locale.US)
            .removeSuffix("_day")
            .removeSuffix("_night")
            .removeSuffix("_polartwilight")
        return when {
            base.contains("thunder") -> if (isBn) "বজ্রবৃষ্টি" else "Storm"
            base.contains("rain") -> if (isBn) "বৃষ্টি" else "Rain"
            base.contains("snow") || base.contains("sleet") -> if (isBn) "তুষার" else "Snow"
            base.contains("fog") -> if (isBn) "কুয়াশা" else "Foggy"
            base.contains("cloudy") -> if (isBn) "মেঘলা" else "Cloudy"
            tempC >= 32 -> if (isBn) "গরম" else "Hot"
            tempC <= 18 -> if (isBn) "ঠান্ডা" else "Cold"
            else -> if (isBn) "স্বাভাবিক" else "Clear"
        }
    }
}
