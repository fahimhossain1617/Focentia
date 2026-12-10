package com.focentia.app.blocker

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/**
 * Thread-safe bridge allowing native components (FocentiaBlockerService, BlockerStore)
 * to notify FocentiaNativePlugin listeners when permissions or focus/blocker state change.
 */
object BlockerEventBridge {
    interface Listener {
        fun onBlockerStateChanged()
        fun onFocusEndedFromBlockScreen()
        fun onPermissionChanged()
    }

    @Volatile
    private var listener: Listener? = null

    fun setListener(l: Listener?) {
        listener = l
    }

    fun notifyBlockerStateChanged() {
        listener?.onBlockerStateChanged()
    }

    fun notifyFocusEndedFromBlockScreen() {
        listener?.onFocusEndedFromBlockScreen()
    }

    fun notifyPermissionChanged() {
        listener?.onPermissionChanged()
    }
}

/**
 * SharedPreferences-backed native storage for BlockerConfig and FocusState.
 * Accessible from FocentiaBlockerService even when the WebView / app UI is killed.
 */
class BlockerStore(context: Context) {

    private val appContext = context.applicationContext
    private val prefs: SharedPreferences = appContext.getSharedPreferences(
        PREFS_NAME,
        Context.MODE_PRIVATE
    )

    @Synchronized
    fun loadConfig(): BlockerConfig {
        val raw = prefs.getString(KEY_CONFIG_JSON, null) ?: return BlockerConfig()
        return try {
            BlockerJsonCodec.configFromJson(JSONObject(raw))
        } catch (_: Throwable) {
            BlockerConfig()
        }
    }

    @Synchronized
    fun saveConfig(config: BlockerConfig) {
        val json = BlockerJsonCodec.configToJson(config).toString()
        prefs.edit().putString(KEY_CONFIG_JSON, json).commit()
    }

    @Synchronized
    fun loadFocusState(nowMs: Long = System.currentTimeMillis()): FocusState {
        val raw = prefs.getString(KEY_FOCUS_JSON, null) ?: return FocusState()
        val parsed = try {
            BlockerJsonCodec.focusFromJson(JSONObject(raw))
        } catch (_: Throwable) {
            return FocusState()
        }

        if (parsed.active && !BlockEngine.isFocusLive(parsed, nowMs)) {
            val expired = FocusState(
                active = false,
                phase = FocusState.PHASE_FOCUS,
                endsAtMillis = 0L,
                startedAtMillis = 0L,
            )
            saveFocusState(expired)
            FocusNotificationHelper.cancel(appContext)
            return expired
        }
        return parsed
    }

    @Synchronized
    fun saveFocusState(state: FocusState) {
        val json = BlockerJsonCodec.focusToJson(state).toString()
        prefs.edit().putString(KEY_FOCUS_JSON, json).commit()
    }

    fun endFocusFromBlockScreen() {
        val stopped = FocusState(
            active = false,
            phase = FocusState.PHASE_FOCUS,
            endsAtMillis = 0L,
            startedAtMillis = 0L,
        )
        saveFocusState(stopped)
        FocusNotificationHelper.cancel(appContext)
        BlockerEventBridge.notifyFocusEndedFromBlockScreen()
        BlockerEventBridge.notifyBlockerStateChanged()
    }

    @Synchronized
    fun markOpenedAccessibilitySettings(nowMs: Long = System.currentTimeMillis()) {
        prefs.edit().putLong(KEY_LAST_OPENED_A11Y_MS, nowMs).commit()
    }

    /**
     * Returns true once if openAccessibilitySettings() was called within [windowMs],
     * preventing MainActivity from popping up unexpectedly on device reboot.
     */
    @Synchronized
    fun consumeRecentAccessibilitySettingsOpen(
        windowMs: Long = 300_000L,
        nowMs: Long = System.currentTimeMillis(),
    ): Boolean {
        val ts = prefs.getLong(KEY_LAST_OPENED_A11Y_MS, 0L)
        if (ts <= 0L) return false
        prefs.edit().remove(KEY_LAST_OPENED_A11Y_MS).commit()
        return (nowMs - ts) in 0L..windowMs
    }

    @Synchronized
    fun grantTempPass(
        packageName: String,
        appLabel: String,
        nowElapsedMs: Long,
        durationMs: Long = TEMP_PASS_DURATION_MS,
    ): TempPassState {
        val state = TempPassState(
            packageName = packageName,
            appLabel = appLabel,
            grantedAtElapsedMs = nowElapsedMs,
            expiresAtElapsedMs = nowElapsedMs + durationMs,
            extendedForExpiryElapsedMs = 0L,
            warningShownForExpiryElapsedMs = 0L,
        )
        saveTempPass(state)
        return state
    }

    @Synchronized
    fun extendTempPass(
        packageName: String,
        nowElapsedMs: Long,
        extraMs: Long = TEMP_PASS_DURATION_MS,
    ): TempPassState? {
        val current = loadTempPass(nowElapsedMs) ?: return null
        if (current.packageName != packageName) return null
        if (current.extendedForExpiryElapsedMs == current.expiresAtElapsedMs) return current
        val next = current.copy(
            expiresAtElapsedMs = current.expiresAtElapsedMs + extraMs,
            extendedForExpiryElapsedMs = current.expiresAtElapsedMs,
        )
        saveTempPass(next)
        return next
    }

    @Synchronized
    fun markTempPassWarningShown(expiryElapsedMs: Long, nowElapsedMs: Long) {
        val current = loadTempPass(nowElapsedMs) ?: return
        if (current.expiresAtElapsedMs != expiryElapsedMs) return
        saveTempPass(current.copy(warningShownForExpiryElapsedMs = expiryElapsedMs))
    }

    @Synchronized
    fun loadTempPass(nowElapsedMs: Long): TempPassState? {
        val raw = prefs.getString(KEY_TEMP_PASS_JSON, null) ?: return null
        val parsed = try {
            val obj = JSONObject(raw)
            TempPassState(
                packageName = obj.optString("packageName", "").trim(),
                appLabel = obj.optString("appLabel", "").trim(),
                grantedAtElapsedMs = obj.optLong("grantedAtElapsedMs", 0L),
                expiresAtElapsedMs = obj.optLong("expiresAtElapsedMs", 0L),
                extendedForExpiryElapsedMs = obj.optLong("extendedForExpiryElapsedMs", 0L),
                warningShownForExpiryElapsedMs = obj.optLong("warningShownForExpiryElapsedMs", 0L),
            )
        } catch (_: Throwable) {
            clearTempPass()
            return null
        }
        if (parsed.packageName.isEmpty() ||
            nowElapsedMs < parsed.grantedAtElapsedMs ||
            nowElapsedMs >= parsed.expiresAtElapsedMs
        ) {
            clearTempPass()
            return null
        }
        return parsed
    }

    @Synchronized
    fun clearTempPass() {
        prefs.edit().remove(KEY_TEMP_PASS_JSON).commit()
    }

    @Synchronized
    private fun saveTempPass(state: TempPassState) {
        val obj = JSONObject().apply {
            put("packageName", state.packageName)
            put("appLabel", state.appLabel)
            put("grantedAtElapsedMs", state.grantedAtElapsedMs)
            put("expiresAtElapsedMs", state.expiresAtElapsedMs)
            put("extendedForExpiryElapsedMs", state.extendedForExpiryElapsedMs)
            put("warningShownForExpiryElapsedMs", state.warningShownForExpiryElapsedMs)
        }
        prefs.edit().putString(KEY_TEMP_PASS_JSON, obj.toString()).commit()
    }

    companion object {
        private const val PREFS_NAME = "focentia_blocker_store"
        private const val KEY_CONFIG_JSON = "blocker_config_json"
        private const val KEY_FOCUS_JSON = "focus_state_json"
        private const val KEY_LAST_OPENED_A11Y_MS = "last_opened_a11y_ms"
        private const val KEY_TEMP_PASS_JSON = "temp_pass_state_json"
        const val TEMP_PASS_DURATION_MS = 5L * 60L * 1000L
        const val TEMP_PASS_WARNING_BEFORE_MS = 2L * 60L * 1000L
    }
}

data class TempPassState(
    val packageName: String,
    val appLabel: String,
    val grantedAtElapsedMs: Long,
    val expiresAtElapsedMs: Long,
    val extendedForExpiryElapsedMs: Long = 0L,
    val warningShownForExpiryElapsedMs: Long = 0L,
)

object BlockerJsonCodec {

    fun configToJson(cfg: BlockerConfig): JSONObject {
        val obj = JSONObject()
        obj.put("enabled", cfg.enabled)
        obj.put("focusModeEnabled", cfg.focusModeEnabled)
        obj.put("focusApps", JSONArray(cfg.focusApps.toList()))
        obj.put("alwaysApps", JSONArray(cfg.alwaysApps.toList()))

        val schedArr = JSONArray()
        for (s in cfg.schedules) {
            schedArr.put(
                JSONObject().apply {
                    put("id", s.id)
                    put("name", s.name)
                    put("enabled", s.enabled)
                    put("days", JSONArray(s.days.sorted()))
                    put("startMin", s.startMin)
                    put("endMin", s.endMin)
                    put("apps", JSONArray(s.apps.toList()))
                    put("useFocusApps", s.useFocusApps)
                }
            )
        }
        obj.put("schedules", schedArr)
        obj.put("unblockDuringBreaks", cfg.unblockDuringBreaks)
        obj.put("strictMode", cfg.strictMode)
        obj.put("language", if (cfg.language == "bn") "bn" else "en")

        cfg.theme?.let { t ->
            obj.put(
                "theme",
                JSONObject().apply {
                    put("background", t.background)
                    put("foreground", t.foreground)
                    put("muted", t.muted)
                    put("primary", t.primary)
                    put("onPrimary", t.onPrimary)
                }
            )
        }
        return obj
    }

    fun configFromJson(obj: JSONObject): BlockerConfig {
        val enabled = obj.optBoolean("enabled", false)
        val focusModeEnabled = obj.optBoolean("focusModeEnabled", true)
        val focusApps = readStringSet(obj.optJSONArray("focusApps"))
        val alwaysApps = readStringSet(obj.optJSONArray("alwaysApps"))
        val unblockDuringBreaks = obj.optBoolean("unblockDuringBreaks", false)
        val strictMode = obj.optBoolean("strictMode", false)
        val language = if (obj.optString("language", "en") == "bn") "bn" else "en"

        val schedules = mutableListOf<BlockSchedule>()
        val schedArr = obj.optJSONArray("schedules")
        if (schedArr != null) {
            for (i in 0 until schedArr.length()) {
                val sObj = schedArr.optJSONObject(i) ?: continue
                val id = sObj.optString("id", "").trim()
                if (id.isEmpty()) continue
                val days = readIsoDays(sObj.optJSONArray("days"))
                val startMin = sObj.optInt("startMin", 420).coerceIn(0, 1439)
                val endMin = sObj.optInt("endMin", 1260).coerceIn(0, 1439)
                val apps = readStringSet(sObj.optJSONArray("apps"))
                val useFocusApps = sObj.optBoolean("useFocusApps", true)
                schedules.add(
                    BlockSchedule(
                        id = id,
                        name = sObj.optString("name", "").trim(),
                        enabled = sObj.optBoolean("enabled", true),
                        days = days,
                        startMin = startMin,
                        endMin = endMin,
                        apps = apps,
                        useFocusApps = useFocusApps,
                    )
                )
            }
        }

        val themeObj = obj.optJSONObject("theme")
        val theme = if (themeObj != null) {
            BlockTheme(
                background = themeObj.optString("background", "").takeIf { it.isNotBlank() },
                foreground = themeObj.optString("foreground", "").takeIf { it.isNotBlank() },
                muted = themeObj.optString("muted", "").takeIf { it.isNotBlank() },
                primary = themeObj.optString("primary", "").takeIf { it.isNotBlank() },
                onPrimary = themeObj.optString("onPrimary", "").takeIf { it.isNotBlank() },
            )
        } else {
            null
        }

        return BlockerConfig(
            enabled = enabled,
            focusModeEnabled = focusModeEnabled,
            focusApps = focusApps,
            alwaysApps = alwaysApps,
            schedules = schedules,
            unblockDuringBreaks = unblockDuringBreaks,
            strictMode = strictMode,
            language = language,
            theme = theme,
        )
    }

    fun focusToJson(state: FocusState): JSONObject = JSONObject().apply {
        put("active", state.active)
        put("phase", state.phase)
        put("endsAtMillis", state.endsAtMillis)
        put("startedAtMillis", state.startedAtMillis)
    }

    fun focusFromJson(obj: JSONObject): FocusState {
        val rawPhase = obj.optString("phase", FocusState.PHASE_FOCUS)
        val phase = if (rawPhase == FocusState.PHASE_BREAK) FocusState.PHASE_BREAK else FocusState.PHASE_FOCUS
        return FocusState(
            active = obj.optBoolean("active", false),
            phase = phase,
            endsAtMillis = obj.optLong("endsAtMillis", 0L).coerceAtLeast(0L),
            startedAtMillis = obj.optLong("startedAtMillis", 0L).coerceAtLeast(0L),
        )
    }

    private fun readStringSet(arr: JSONArray?): Set<String> {
        if (arr == null) return emptySet()
        val set = linkedSetOf<String>()
        for (i in 0 until arr.length()) {
            val v = arr.optString(i, "").trim()
            if (v.isNotEmpty()) set.add(v)
        }
        return set
    }

    private fun readIsoDays(arr: JSONArray?): Set<Int> {
        if (arr == null || arr.length() == 0) return ALL_DAYS
        val set = linkedSetOf<Int>()
        for (i in 0 until arr.length()) {
            val d = arr.optInt(i, -1)
            if (d in 1..7) set.add(d)
        }
        return if (set.isEmpty()) ALL_DAYS else set
    }
}
