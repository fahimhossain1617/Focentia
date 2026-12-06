package com.focentia.app.blocker

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONObject

/**
 * Thread-safe SharedPreferences-backed source of truth for native distraction blocking.
 * Accessible from AccessibilityService, BroadcastReceivers, and ForegroundService
 * even when the Capacitor WebView is not alive.
 */
class BlockRulesStore(context: Context) {

    private val prefs: SharedPreferences = context.applicationContext.getSharedPreferences(
        PREFS_NAME,
        Context.MODE_PRIVATE
    )

    val motivationBag: MotivationBag by lazy {
        MotivationBag(SharedPreferencesBagStateStore(prefs))
    }

    @Synchronized
    fun loadConfig(nowMs: Long = System.currentTimeMillis()): BlockConfig {
        val raw = prefs.getString(KEY_CONFIG_JSON, null) ?: return BlockConfig()
        val parsed = try {
            BlockConfigCodec.fromJson(JSONObject(raw))
        } catch (_: Exception) {
            BlockConfig()
        }

        // Clean up expired countdown session automatically
        val endsAt = parsed.session.endsAtEpochMs
        if (parsed.session.active && endsAt != null && endsAt <= nowMs) {
            val cleaned = parsed.copy(
                session = BlockSessionConfig(
                    active = false,
                    endsAtEpochMs = null,
                    mode = parsed.session.mode,
                    startedAtEpochMs = null,
                )
            )
            saveConfig(cleaned)
            return cleaned
        }

        return parsed
    }

    @Synchronized
    fun saveConfig(config: BlockConfig) {
        val json = BlockConfigCodec.toJson(config).toString()
        prefs.edit().putString(KEY_CONFIG_JSON, json).commit()
    }

    @Synchronized
    fun startSession(
        endsAtEpochMs: Long?,
        mode: String,
        nowMs: Long = System.currentTimeMillis(),
    ): BlockConfig {
        val current = loadConfig(nowMs)
        val cleanMode = if (mode == BlockSessionConfig.MODE_STOPWATCH) {
            BlockSessionConfig.MODE_STOPWATCH
        } else {
            BlockSessionConfig.MODE_COUNTDOWN
        }
        val updated = current.copy(
            session = BlockSessionConfig(
                active = true,
                endsAtEpochMs = if (cleanMode == BlockSessionConfig.MODE_STOPWATCH) null else endsAtEpochMs,
                mode = cleanMode,
                startedAtEpochMs = nowMs,
            )
        )
        saveConfig(updated)
        return updated
    }

    @Synchronized
    fun endSession(nowMs: Long = System.currentTimeMillis()): BlockConfig {
        val current = loadConfig(nowMs)
        val updated = current.copy(
            session = BlockSessionConfig(
                active = false,
                endsAtEpochMs = null,
                mode = current.session.mode,
                startedAtEpochMs = null,
            )
        )
        saveConfig(updated)
        return updated
    }

    @Synchronized
    fun loadPasses(nowMs: Long = System.currentTimeMillis()): Map<String, Long> {
        val raw = prefs.getString(KEY_PASSES_JSON, null) ?: return emptyMap()
        return try {
            val obj = JSONObject(raw)
            val valid = linkedMapOf<String, Long>()
            var changed = false
            val keys = obj.keys()
            while (keys.hasNext()) {
                val pkg = keys.next()
                val expiry = obj.optLong(pkg, 0L)
                if (expiry > nowMs) {
                    valid[pkg] = expiry
                } else {
                    changed = true
                }
            }
            if (changed) {
                savePassesMap(valid)
            }
            valid
        } catch (_: Exception) {
            emptyMap()
        }
    }

    @Synchronized
    fun grantPass(
        pkg: String,
        durationMinutes: Int,
        nowMs: Long = System.currentTimeMillis(),
    ): Long {
        val cleanMinutes = durationMinutes.coerceIn(1, 60)
        val expiresAt = nowMs + cleanMinutes * 60_000L
        val current = loadPasses(nowMs).toMutableMap()
        current[pkg] = expiresAt
        savePassesMap(current)
        return expiresAt
    }

    @Synchronized
    fun purgeExpired(nowMs: Long = System.currentTimeMillis()) {
        loadConfig(nowMs)
        loadPasses(nowMs)
    }

    @Synchronized
    fun isServiceConnected(): Boolean = prefs.getBoolean(KEY_SERVICE_CONNECTED, false)

    @Synchronized
    fun setServiceConnected(connected: Boolean) {
        prefs.edit().putBoolean(KEY_SERVICE_CONNECTED, connected).apply()
    }

    @Synchronized
    fun getLastForegroundPackage(): String? = prefs.getString(KEY_LAST_FG_PKG, null)

    @Synchronized
    fun setLastForegroundPackage(pkg: String?) {
        val editor = prefs.edit()
        if (pkg.isNullOrBlank()) {
            editor.remove(KEY_LAST_FG_PKG)
        } else {
            editor.putString(KEY_LAST_FG_PKG, pkg)
        }
        editor.apply()
    }

    private fun savePassesMap(passes: Map<String, Long>) {
        val obj = JSONObject()
        for ((pkg, exp) in passes) {
            obj.put(pkg, exp)
        }
        prefs.edit().putString(KEY_PASSES_JSON, obj.toString()).commit()
    }

    companion object {
        private const val PREFS_NAME = "focentia_app_blocker_store"
        private const val KEY_CONFIG_JSON = "block_config_json"
        private const val KEY_PASSES_JSON = "block_passes_json"
        private const val KEY_SERVICE_CONNECTED = "accessibility_connected"
        private const val KEY_LAST_FG_PKG = "last_fg_package"
    }
}
