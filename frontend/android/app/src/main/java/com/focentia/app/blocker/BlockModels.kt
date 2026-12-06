package com.focentia.app.blocker

import org.json.JSONArray
import org.json.JSONObject

data class BlockSessionConfig(
    val active: Boolean = false,
    val endsAtEpochMs: Long? = null,
    val mode: String = MODE_COUNTDOWN,
    val startedAtEpochMs: Long? = null,
) {
    companion object {
        const val MODE_COUNTDOWN = "countdown"
        const val MODE_STOPWATCH = "stopwatch"
    }
}

data class BlockSchedule(
    val id: String,
    /** 0 = Sunday ... 6 = Saturday */
    val days: List<Int>,
    /** Minutes from local midnight (0..1439) */
    val startMin: Int,
    /** Minutes from local midnight (0..1439). If endMin <= startMin, window crosses midnight. */
    val endMin: Int,
    val enabled: Boolean = true,
)

data class BlockUnlockConfig(
    val delaySeconds: Int = 30,
    val passMinutes: Int = 5,
    val strict: Boolean = false,
)

data class BlockThemeTokens(
    val isDark: Boolean = true,
    val background: String = "#0A0E1A",
    val foreground: String = "#F5F7FA",
    val muted: String = "#94A3B8",
    val primary: String = "#3B82F6",
    val onPrimary: String = "#FFFFFF",
)

data class BlockConfig(
    val version: Int = 1,
    val enabled: Boolean = false,
    val blockDuringFocusSession: Boolean = true,
    val blockedPackages: Set<String> = emptySet(),
    val session: BlockSessionConfig = BlockSessionConfig(),
    val alwaysOn: Boolean = false,
    val schedules: List<BlockSchedule> = emptyList(),
    val unlock: BlockUnlockConfig = BlockUnlockConfig(),
    val theme: BlockThemeTokens? = null,
    val lang: String = "bn",
)

enum class BlockReason {
    SESSION,
    ALWAYS_OR_SCHEDULE,
    STRICT_GUARD,
}

sealed class BlockDecision {
    data object Allow : BlockDecision()
    data class Block(val reason: BlockReason, val canUnlock: Boolean) : BlockDecision()
}

/**
 * Shared JSON serializer/deserializer matching the TypeScript `BlockConfig` v1 contract.
 */
object BlockConfigCodec {

    fun toJson(cfg: BlockConfig): JSONObject {
        val root = JSONObject()
        root.put("version", cfg.version)
        root.put("enabled", cfg.enabled)
        root.put("blockDuringFocusSession", cfg.blockDuringFocusSession)

        val pkgArr = JSONArray()
        for (pkg in cfg.blockedPackages) {
            pkgArr.put(pkg)
        }
        root.put("blockedPackages", pkgArr)

        val sessionObj = JSONObject().apply {
            put("active", cfg.session.active)
            put("endsAtEpochMs", cfg.session.endsAtEpochMs ?: JSONObject.NULL)
            put("mode", cfg.session.mode)
            put("startedAtEpochMs", cfg.session.startedAtEpochMs ?: JSONObject.NULL)
        }
        root.put("session", sessionObj)
        root.put("alwaysOn", cfg.alwaysOn)

        val schedulesArr = JSONArray()
        for (s in cfg.schedules) {
            val sObj = JSONObject().apply {
                put("id", s.id)
                put("days", JSONArray(s.days))
                put("startMin", s.startMin)
                put("endMin", s.endMin)
                put("enabled", s.enabled)
            }
            schedulesArr.put(sObj)
        }
        root.put("schedules", schedulesArr)

        val unlockObj = JSONObject().apply {
            put("delaySeconds", cfg.unlock.delaySeconds)
            put("passMinutes", cfg.unlock.passMinutes)
            put("strict", cfg.unlock.strict)
        }
        root.put("unlock", unlockObj)

        if (cfg.theme != null) {
            val themeObj = JSONObject().apply {
                put("isDark", cfg.theme.isDark)
                put("background", cfg.theme.background)
                put("foreground", cfg.theme.foreground)
                put("muted", cfg.theme.muted)
                put("primary", cfg.theme.primary)
                put("onPrimary", cfg.theme.onPrimary)
            }
            root.put("theme", themeObj)
        } else {
            root.put("theme", JSONObject.NULL)
        }

        root.put("lang", cfg.lang)
        return root
    }

    fun fromJson(obj: JSONObject?): BlockConfig {
        if (obj == null) return BlockConfig()

        val version = obj.optInt("version", 1).coerceAtLeast(1)
        val enabled = obj.optBoolean("enabled", false)
        val blockDuringFocusSession = obj.optBoolean("blockDuringFocusSession", true)

        val packages = linkedSetOf<String>()
        val pkgArr = obj.optJSONArray("blockedPackages")
        if (pkgArr != null) {
            for (i in 0 until pkgArr.length()) {
                val pkg = pkgArr.optString(i, "").trim()
                if (pkg.isNotEmpty()) {
                    packages.add(pkg)
                }
            }
        }

        val sessionObj = obj.optJSONObject("session")
        val sessionMode = if (sessionObj?.optString("mode") == BlockSessionConfig.MODE_STOPWATCH) {
            BlockSessionConfig.MODE_STOPWATCH
        } else {
            BlockSessionConfig.MODE_COUNTDOWN
        }
        val endsAt = optNullableLong(sessionObj, "endsAtEpochMs")
        val startedAt = optNullableLong(sessionObj, "startedAtEpochMs")
        val session = BlockSessionConfig(
            active = sessionObj?.optBoolean("active", false) ?: false,
            endsAtEpochMs = endsAt,
            mode = sessionMode,
            startedAtEpochMs = startedAt,
        )

        val alwaysOn = obj.optBoolean("alwaysOn", false)

        val schedules = mutableListOf<BlockSchedule>()
        val schedulesArr = obj.optJSONArray("schedules")
        if (schedulesArr != null) {
            for (i in 0 until schedulesArr.length()) {
                val sObj = schedulesArr.optJSONObject(i) ?: continue
                val id = sObj.optString("id", "").trim().ifEmpty { "sched_$i" }
                val daysList = mutableListOf<Int>()
                val daysArr = sObj.optJSONArray("days")
                if (daysArr != null) {
                    for (d in 0 until daysArr.length()) {
                        val day = daysArr.optInt(d, -1)
                        if (day in 0..6 && day !in daysList) {
                            daysList.add(day)
                        }
                    }
                }
                val startMin = sObj.optInt("startMin", 480).coerceIn(0, 1439)
                val endMin = sObj.optInt("endMin", 1260).coerceIn(0, 1439)
                val schedEnabled = sObj.optBoolean("enabled", true)
                schedules.add(
                    BlockSchedule(
                        id = id,
                        days = daysList.sorted(),
                        startMin = startMin,
                        endMin = endMin,
                        enabled = schedEnabled,
                    )
                )
            }
        }

        val unlockObj = obj.optJSONObject("unlock")
        val rawDelay = unlockObj?.optInt("delaySeconds", 30) ?: 30
        val delaySeconds = if (rawDelay == 60) 60 else 30
        val rawPass = unlockObj?.optInt("passMinutes", 5) ?: 5
        val passMinutes = when (rawPass) {
            1, 5, 10, 15 -> rawPass
            else -> 5
        }
        val unlock = BlockUnlockConfig(
            delaySeconds = delaySeconds,
            passMinutes = passMinutes,
            strict = unlockObj?.optBoolean("strict", false) ?: false,
        )

        val themeObj = obj.optJSONObject("theme")
        val theme = if (themeObj != null) {
            val isDark = themeObj.optBoolean("isDark", true)
            val fallback = if (isDark) BlockThemeTokens(isDark = true) else BlockThemeTokens(
                isDark = false,
                background = "#F3F7FC",
                foreground = "#111827",
                muted = "#52627A",
                primary = "#223A5E",
                onPrimary = "#FFFFFF",
            )
            BlockThemeTokens(
                isDark = isDark,
                background = optHexColor(themeObj, "background", fallback.background),
                foreground = optHexColor(themeObj, "foreground", fallback.foreground),
                muted = optHexColor(themeObj, "muted", fallback.muted),
                primary = optHexColor(themeObj, "primary", fallback.primary),
                onPrimary = optHexColor(themeObj, "onPrimary", fallback.onPrimary),
            )
        } else {
            null
        }

        val rawLang = obj.optString("lang", "bn").trim().lowercase()
        val lang = if (rawLang == "en") "en" else "bn"

        return BlockConfig(
            version = version,
            enabled = enabled,
            blockDuringFocusSession = blockDuringFocusSession,
            blockedPackages = packages,
            session = session,
            alwaysOn = alwaysOn,
            schedules = schedules,
            unlock = unlock,
            theme = theme,
            lang = lang,
        )
    }

    private fun optNullableLong(obj: JSONObject?, key: String): Long? {
        if (obj == null || !obj.has(key) || obj.isNull(key)) return null
        val v = obj.optLong(key, Long.MIN_VALUE)
        return if (v == Long.MIN_VALUE) null else v
    }

    private fun optHexColor(obj: JSONObject, key: String, fallback: String): String {
        val raw = obj.optString(key, "").trim()
        return if (Regex("^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$").matches(raw)) raw else fallback
    }
}
