package com.focentia.app.usage

import org.json.JSONObject

/**
 * Canonical platform identifiers and Android package mappings for Layer A (App Usage Time)
 * and Layer B (Reels Counter). Package variants of one platform always map to a single key.
 */
object SocialPlatformRegistry {
    const val FACEBOOK = "facebook"
    const val INSTAGRAM = "instagram"
    const val YOUTUBE = "youtube"
    const val TIKTOK = "tiktok"

    val ALL_PLATFORMS = listOf(FACEBOOK, INSTAGRAM, YOUTUBE, TIKTOK)

    val PACKAGE_TO_PLATFORM: Map<String, String> = mapOf(
        "com.facebook.katana" to FACEBOOK,
        "com.facebook.lite" to FACEBOOK,
        "com.instagram.android" to INSTAGRAM,
        "com.google.android.youtube" to YOUTUBE,
        "com.zhiliaoapp.musically" to TIKTOK,
        "com.ss.android.ugc.trill" to TIKTOK,
    )

    /**
     * Other common social media packages aggregated into `otherSocialMediaTimeMs`.
     */
    val OTHER_SOCIAL_PACKAGES: Set<String> = setOf(
        "com.snapchat.android",
        "com.twitter.android",
        "com.x.android",
        "com.reddit.frontpage",
        "com.pinterest",
        "com.linkedin.android",
        "com.instagram.barcelona", // Threads
        "com.facebook.orca",       // Messenger
        "com.facebook.mlite",      // Messenger Lite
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

    /**
     * Platform Reels detection verification status:
     * - "verified": Confirmed with real-device diagnostic logs.
     * - "unverified": Heuristic / best-effort pattern implemented, awaiting real-device verification.
     */
    val PLATFORM_REELS_SUPPORT: Map<String, String> = mapOf(
        FACEBOOK to "verified",
        INSTAGRAM to "verified",
        YOUTUBE to "unverified",
        TIKTOK to "unverified",
    )

    fun platformForPackage(packageName: String): String? = PACKAGE_TO_PLATFORM[packageName]

    fun isOtherSocialPackage(packageName: String): Boolean = packageName in OTHER_SOCIAL_PACKAGES

    /** Exact short label for the Glory Notch live counter badge. */
    fun platformShortLabel(platform: String): String = when (platform) {
        FACEBOOK -> "FB"
        INSTAGRAM -> "INSTA"
        YOUTUBE -> "YT"
        TIKTOK -> "TIK"
        else -> ""
    }

    fun platformDisplayName(platform: String): String = when (platform) {
        FACEBOOK -> "Facebook"
        INSTAGRAM -> "Instagram"
        YOUTUBE -> "YouTube"
        TIKTOK -> "TikTok"
        else -> platform
    }
}

data class PlatformDailyStats(
    val totalAppTimeMs: Long = 0L,
    val reelsTimeMs: Long = 0L,
    val reelsCount: Int = 0,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("totalAppTimeMs", totalAppTimeMs.coerceAtLeast(0L))
        put("reelsTimeMs", reelsTimeMs.coerceAtLeast(0L))
        put("reelsCount", reelsCount.coerceAtLeast(0))
    }

    companion object {
        fun fromJson(obj: JSONObject?): PlatformDailyStats {
            if (obj == null) return PlatformDailyStats()
            return PlatformDailyStats(
                totalAppTimeMs = obj.optLong("totalAppTimeMs", 0L).coerceAtLeast(0L),
                reelsTimeMs = obj.optLong("reelsTimeMs", 0L).coerceAtLeast(0L),
                reelsCount = obj.optInt("reelsCount", 0).coerceAtLeast(0),
            )
        }
    }
}

data class DailyUsageRecord(
    val date: String, // YYYY-MM-DD (local date)
    val platforms: Map<String, PlatformDailyStats>,
    val otherSocialMediaTimeMs: Long = 0L,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("date", date)
        val platformsObj = JSONObject()
        for (key in SocialPlatformRegistry.ALL_PLATFORMS) {
            platformsObj.put(key, (platforms[key] ?: PlatformDailyStats()).toJson())
        }
        put("platforms", platformsObj)
        put("otherSocialMediaTimeMs", otherSocialMediaTimeMs.coerceAtLeast(0L))
    }

    companion object {
        fun empty(date: String): DailyUsageRecord = DailyUsageRecord(
            date = date,
            platforms = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { PlatformDailyStats() },
            otherSocialMediaTimeMs = 0L,
        )

        fun fromJson(obj: JSONObject): DailyUsageRecord {
            val date = obj.optString("date", "")
            val pObj = obj.optJSONObject("platforms")
            val platforms = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { key ->
                PlatformDailyStats.fromJson(pObj?.optJSONObject(key))
            }
            return DailyUsageRecord(
                date = date,
                platforms = platforms,
                otherSocialMediaTimeMs = obj.optLong("otherSocialMediaTimeMs", 0L).coerceAtLeast(0L),
            )
        }
    }
}

data class ReelsUsageSettings(
    val usageTrackingEnabled: Boolean = false,
    val reelsCounterEnabled: Boolean = false,
    val enabledPlatforms: Map<String, Boolean> = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { true },
) {
    fun isPlatformEnabled(platform: String): Boolean = enabledPlatforms[platform] ?: true

    fun toJson(): JSONObject = JSONObject().apply {
        put("usageTrackingEnabled", usageTrackingEnabled)
        put("reelsCounterEnabled", reelsCounterEnabled)
        val pObj = JSONObject()
        for (key in SocialPlatformRegistry.ALL_PLATFORMS) {
            pObj.put(key, isPlatformEnabled(key))
        }
        put("platforms", pObj)
    }
}
