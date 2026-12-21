package com.focentia.app.usage

import org.json.JSONArray
import org.json.JSONObject

/**
 * Canonical platform identifiers and Android package mappings for Social Time.
 * Package variants of one platform always map to a single canonical key.
 */
object SocialPlatformRegistry {
    const val FACEBOOK = "facebook"
    const val INSTAGRAM = "instagram"
    const val YOUTUBE = "youtube"
    const val TIKTOK = "tiktok"
    const val MESSENGER = "messenger"

    val ALL_PLATFORMS = listOf(FACEBOOK, INSTAGRAM, YOUTUBE, TIKTOK, MESSENGER)

    val PACKAGE_TO_PLATFORM: Map<String, String> = mapOf(
        "com.facebook.katana" to FACEBOOK,
        "com.facebook.lite" to FACEBOOK,
        "com.instagram.android" to INSTAGRAM,
        "com.google.android.youtube" to YOUTUBE,
        "com.zhiliaoapp.musically" to TIKTOK,
        "com.ss.android.ugc.trill" to TIKTOK,
        "com.facebook.orca" to MESSENGER,
        "com.facebook.mlite" to MESSENGER,
    )

    /**
     * Other common social media packages aggregated into `otherSocialMediaTimeMs`
     * and `otherSocialMediaOpenCount`.
     */
    val OTHER_SOCIAL_PACKAGES: Set<String> = setOf(
        "com.snapchat.android",
        "com.twitter.android",
        "com.x.android",
        "com.reddit.frontpage",
        "com.pinterest",
        "com.linkedin.android",
        "com.instagram.barcelona", // Threads
        "com.whatsapp",
        "com.whatsapp.w4b",
        "org.telegram.messenger",
        "org.telegram.messenger.web",
        "com.discord",
        "com.tumblr",
        "com.viber.voip",
        "com.imo.android.imoim",
        "com.kwai.video",
        "video.like",
        "com.ss.android.ugc.aweme",
    )

    fun platformForPackage(packageName: String): String? = PACKAGE_TO_PLATFORM[packageName]

    fun isOtherSocialPackage(packageName: String): Boolean = packageName in OTHER_SOCIAL_PACKAGES

    /** Exact short label for the Glory Notch live usage badge. */
    fun platformShortLabel(platform: String): String = when (platform) {
        FACEBOOK -> "FB"
        INSTAGRAM -> "INSTA"
        YOUTUBE -> "YT"
        TIKTOK -> "TIK"
        MESSENGER -> "MSG"
        else -> ""
    }

    fun platformDisplayName(platform: String): String = when (platform) {
        FACEBOOK -> "Facebook"
        INSTAGRAM -> "Instagram"
        YOUTUBE -> "YouTube"
        TIKTOK -> "TikTok"
        MESSENGER -> "Messenger"
        else -> platform
    }

    fun platformDisplayNameBn(platform: String): String = when (platform) {
        FACEBOOK -> "ফেসবুক"
        INSTAGRAM -> "ইনস্টাগ্রাম"
        YOUTUBE -> "ইউটিউব"
        TIKTOK -> "টিকটক"
        MESSENGER -> "মেসেঞ্জার"
        else -> platform
    }
}

/**
 * A single merged foreground session interval within a local calendar day.
 * Raw intervals are never synced to cloud; only daily totals leave the device via E2EE sync.
 */
data class UsageSessionInterval(
    val startMs: Long,
    val endMs: Long,
    val activeDurationMs: Long = (endMs - startMs).coerceAtLeast(0L),
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("startMs", startMs)
        put("endMs", endMs)
        put("activeDurationMs", activeDurationMs.coerceAtLeast(0L))
    }

    companion object {
        fun fromJson(obj: JSONObject?): UsageSessionInterval? {
            if (obj == null) return null
            val start = obj.optLong("startMs", 0L)
            val end = obj.optLong("endMs", 0L)
            if (end <= start) return null
            val active = obj.optLong("activeDurationMs", end - start).coerceAtLeast(0L)
            return UsageSessionInterval(startMs = start, endMs = end, activeDurationMs = active)
        }
    }
}

data class PlatformDailyStats(
    val totalTimeMs: Long = 0L,
    val openCount: Int = 0,
    val longestSessionMs: Long = 0L,
    val sessions: List<UsageSessionInterval> = emptyList(),
) {
    fun toJson(includeSessions: Boolean = false): JSONObject = JSONObject().apply {
        put("totalTimeMs", totalTimeMs.coerceAtLeast(0L))
        put("openCount", openCount.coerceAtLeast(0))
        put("longestSessionMs", longestSessionMs.coerceAtLeast(0L))
        if (includeSessions) {
            val arr = JSONArray()
            for (s in sessions) {
                arr.put(s.toJson())
            }
            put("sessions", arr)
        }
    }

    companion object {
        fun fromJson(obj: JSONObject?): PlatformDailyStats {
            if (obj == null) return PlatformDailyStats()
            // Backward compatibility: fall back to legacy `totalAppTimeMs`; safely ignore legacy `reelsCount`/`reelsTimeMs`.
            val timeMs = if (obj.has("totalTimeMs")) {
                obj.optLong("totalTimeMs", 0L)
            } else {
                obj.optLong("totalAppTimeMs", 0L)
            }.coerceAtLeast(0L)
            val opens = obj.optInt("openCount", 0).coerceAtLeast(0)
            val longest = obj.optLong("longestSessionMs", 0L).coerceAtLeast(0L)
            val sessionsArr = obj.optJSONArray("sessions")
            val sessions = if (sessionsArr != null) {
                buildList {
                    for (i in 0 until sessionsArr.length()) {
                        UsageSessionInterval.fromJson(sessionsArr.optJSONObject(i))?.let { add(it) }
                    }
                }
            } else {
                emptyList()
            }
            return PlatformDailyStats(
                totalTimeMs = timeMs,
                openCount = opens,
                longestSessionMs = longest,
                sessions = sessions,
            )
        }
    }
}

data class OtherAppDailyStat(
    val packageName: String,
    val label: String,
    val totalTimeMs: Long,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("packageName", packageName)
        put("label", label)
        put("totalTimeMs", totalTimeMs.coerceAtLeast(0L))
    }

    companion object {
        fun fromJson(obj: JSONObject?): OtherAppDailyStat? {
            if (obj == null) return null
            val pkg = obj.optString("packageName", "").trim()
            if (pkg.isEmpty()) return null
            val label = obj.optString("label", pkg).trim().ifEmpty { pkg }
            val ms = obj.optLong("totalTimeMs", 0L).coerceAtLeast(0L)
            if (ms <= 0L) return null
            return OtherAppDailyStat(packageName = pkg, label = label, totalTimeMs = ms)
        }
    }
}

data class DailyUsageRecord(
    val date: String, // YYYY-MM-DD (local date)
    val platforms: Map<String, PlatformDailyStats>,
    val otherSocialMediaTimeMs: Long = 0L,
    val otherSocialMediaOpenCount: Int = 0,
    val totalPhoneTimeMs: Long = 0L,
    val otherApps: List<OtherAppDailyStat> = emptyList(),
) {
    fun totalSocialTimeMs(): Long =
        platforms.values.sumOf { it.totalTimeMs } + otherSocialMediaTimeMs

    fun totalOpens(): Int =
        platforms.values.sumOf { it.openCount } + otherSocialMediaOpenCount

    fun toJson(includeSessions: Boolean = false): JSONObject = JSONObject().apply {
        put("date", date)
        val platformsObj = JSONObject()
        for (key in SocialPlatformRegistry.ALL_PLATFORMS) {
            platformsObj.put(key, (platforms[key] ?: PlatformDailyStats()).toJson(includeSessions))
        }
        put("platforms", platformsObj)
        put("otherSocialMediaTimeMs", otherSocialMediaTimeMs.coerceAtLeast(0L))
        put("otherSocialMediaOpenCount", otherSocialMediaOpenCount.coerceAtLeast(0))
        put("totalPhoneTimeMs", totalPhoneTimeMs.coerceAtLeast(0L))
        val otherArr = JSONArray()
        for (app in otherApps) {
            otherArr.put(app.toJson())
        }
        put("otherApps", otherArr)
    }

    companion object {
        fun empty(date: String): DailyUsageRecord = DailyUsageRecord(
            date = date,
            platforms = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { PlatformDailyStats() },
            otherSocialMediaTimeMs = 0L,
            otherSocialMediaOpenCount = 0,
            totalPhoneTimeMs = 0L,
            otherApps = emptyList(),
        )

        fun fromJson(obj: JSONObject): DailyUsageRecord {
            val date = obj.optString("date", "")
            val pObj = obj.optJSONObject("platforms")
            val platforms = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { key ->
                PlatformDailyStats.fromJson(pObj?.optJSONObject(key))
            }
            val otherArr = obj.optJSONArray("otherApps")
            val otherApps = if (otherArr != null) {
                buildList {
                    for (i in 0 until otherArr.length()) {
                        OtherAppDailyStat.fromJson(otherArr.optJSONObject(i))?.let { add(it) }
                    }
                }
            } else {
                emptyList()
            }
            return DailyUsageRecord(
                date = date,
                platforms = platforms,
                otherSocialMediaTimeMs = obj.optLong("otherSocialMediaTimeMs", 0L).coerceAtLeast(0L),
                otherSocialMediaOpenCount = obj.optInt("otherSocialMediaOpenCount", 0).coerceAtLeast(0),
                totalPhoneTimeMs = obj.optLong("totalPhoneTimeMs", 0L).coerceAtLeast(0L),
                otherApps = otherApps,
            )
        }
    }
}

data class SocialTimeSettings(
    val enabled: Boolean = false,
    val enabledPlatforms: Map<String, Boolean> = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { true },
    val notchTipsEnabled: Boolean = true,
    val waterReminderEnabled: Boolean = true,
) {
    fun isPlatformEnabled(platform: String): Boolean = enabledPlatforms[platform] ?: true

    fun toJson(): JSONObject = JSONObject().apply {
        put("enabled", enabled)
        put("notchTipsEnabled", notchTipsEnabled)
        put("waterReminderEnabled", waterReminderEnabled)
        val pObj = JSONObject()
        for (key in SocialPlatformRegistry.ALL_PLATFORMS) {
            pObj.put(key, isPlatformEnabled(key))
        }
        put("platforms", pObj)
    }
}
