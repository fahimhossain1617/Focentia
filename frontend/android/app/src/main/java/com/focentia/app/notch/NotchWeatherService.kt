package com.focentia.app.notch

import android.content.Context
import android.location.Geocoder
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.math.roundToInt

/**
 * Lightweight, privacy-first weather helper using MET Norway (api.met.no).
 *
 * Terms compliance (CC BY 4.0, commercial use permitted):
 * - HTTPS only
 * - Identifying User-Agent header with app name, version, and website
 * - Strictly cached for >= 1 hour; only refreshes when panel opens and city is configured
 * - Zero location permission: uses user-selected city coordinates (curated list or Android Geocoder)
 */
object NotchWeatherService {

    const val CACHE_TTL_MS = 60L * 60_000L
    private const val USER_AGENT = "Focentia/1.1.14 (https://focentia.vercel.app)"
    private val executor = Executors.newSingleThreadExecutor()

    @Volatile
    private var inFlight: Boolean = false

    fun shouldRefresh(
        cached: NotchWeatherSnapshot?,
        cfg: NotchConfig,
        nowWallMs: Long,
    ): Boolean {
        if (cfg.weatherCity.isBlank()) return false
        if (cached == null || !cached.valid) return true
        if (!cached.city.equals(cfg.weatherCity, ignoreCase = true)) return true
        return (nowWallMs - cached.fetchedAtMs) >= CACHE_TTL_MS
    }

    fun isCacheUsable(
        cached: NotchWeatherSnapshot?,
        cfg: NotchConfig,
        nowWallMs: Long,
    ): Boolean {
        if (cfg.weatherCity.isBlank() || cached == null || !cached.valid) return false
        if (!cached.city.equals(cfg.weatherCity, ignoreCase = true)) return false
        // Allow stale cache up to 6 hours if offline, otherwise refresh hourly when online
        return (nowWallMs - cached.fetchedAtMs) < 6L * 60L * 60_000L
    }

    fun refreshIfNeeded(
        context: Context,
        store: NotchStore,
        onUpdated: () -> Unit,
    ) {
        val cfg = store.loadConfig()
        if (cfg.weatherCity.isBlank()) return
        val now = System.currentTimeMillis()
        val cached = store.loadWeatherCache()
        if (!shouldRefresh(cached, cfg, now)) return
        if (!isOnline(context)) return
        if (inFlight) return

        inFlight = true
        executor.execute {
            try {
                val coords = resolveCoordinates(context, cfg)
                if (coords != null) {
                    val (lat, lon) = coords
                    val snap = fetchFromMetNorway(cfg.weatherCity, lat, lon, System.currentTimeMillis())
                    if (snap != null && snap.valid) {
                        store.saveWeatherCache(snap)
                        onUpdated()
                    }
                }
            } catch (_: Throwable) {
            } finally {
                inFlight = false
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun resolveCoordinates(context: Context, cfg: NotchConfig): Pair<Double, Double>? {
        if (!cfg.weatherLat.isNaN() && !cfg.weatherLon.isNaN() &&
            cfg.weatherLat in -90.0..90.0 && cfg.weatherLon in -180.0..180.0
        ) {
            return cfg.weatherLat to cfg.weatherLon
        }
        return try {
            if (!Geocoder.isPresent()) return null
            val geocoder = Geocoder(context, Locale.ENGLISH)
            val list = geocoder.getFromLocationName(cfg.weatherCity, 1)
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
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            parseMetNorwayCompactJson(city, body, nowWallMs)
        } finally {
            conn.disconnect()
        }
    }

    fun parseMetNorwayCompactJson(
        city: String,
        rawJson: String,
        nowWallMs: Long,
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
                valid = true,
            )
        } catch (_: Throwable) {
            null
        }
    }

    fun formatCondition(symbolCode: String, isBn: Boolean): String {
        val base = symbolCode.lowercase(Locale.US)
            .removeSuffix("_day")
            .removeSuffix("_night")
            .removeSuffix("_polartwilight")
        return when {
            base.contains("thunder") -> if (isBn) "বজ্রবৃষ্টি" else "Thunderstorm"
            base.contains("heavyrain") -> if (isBn) "ভারী বৃষ্টি" else "Heavy rain"
            base.contains("lightrain") -> if (isBn) "হালকা বৃষ্টি" else "Light rain"
            base.contains("rain") -> if (isBn) "বৃষ্টি" else "Rain"
            base.contains("snow") || base.contains("sleet") -> if (isBn) "তুষারপাত" else "Snow"
            base.contains("fog") -> if (isBn) "কুয়াশা" else "Foggy"
            base == "clearsky" -> if (isBn) "পরিষ্কার" else "Clear"
            base == "fair" -> if (isBn) "রোদেলা" else "Fair"
            base == "partlycloudy" -> if (isBn) "আংশিক মেঘলা" else "Partly cloudy"
            base == "cloudy" -> if (isBn) "মেঘলা" else "Cloudy"
            else -> if (isBn) "স্বাভাবিক" else "Clear"
        }
    }

    fun isOnline(context: Context): Boolean {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
            val net = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(net) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        } catch (_: Throwable) {
            false
        }
    }
}
