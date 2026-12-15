package com.focentia.app.usage

import android.content.Context
import org.json.JSONObject

/**
 * Isolated local persistence for App Usage Time & Reels Counter settings and daily records.
 *
 * STRICT ISOLATION: Uses its own SharedPreferences file (`focentia_reels_usage_prefs`),
 * completely separate from `BlockerStore` so toggling App Usage Time or Reels Counter
 * can NEVER affect the Distraction Blocker.
 */
class UsageStore(context: Context) {

    private val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun loadSettings(): ReelsUsageSettings {
        val usageEnabled = prefs.getBoolean(KEY_USAGE_ENABLED, false)
        val reelsEnabled = prefs.getBoolean(KEY_REELS_ENABLED, false)
        val platforms = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { key ->
            prefs.getBoolean("$KEY_PLATFORM_PREFIX$key", true)
        }
        return ReelsUsageSettings(
            usageTrackingEnabled = usageEnabled,
            reelsCounterEnabled = reelsEnabled,
            enabledPlatforms = platforms,
        )
    }

    fun saveSettings(settings: ReelsUsageSettings) {
        val editor = prefs.edit()
            .putBoolean(KEY_USAGE_ENABLED, settings.usageTrackingEnabled)
            .putBoolean(KEY_REELS_ENABLED, settings.reelsCounterEnabled)
        for (key in SocialPlatformRegistry.ALL_PLATFORMS) {
            editor.putBoolean("$KEY_PLATFORM_PREFIX$key", settings.isPlatformEnabled(key))
        }
        if (!settings.reelsCounterEnabled) {
            editor.putBoolean(KEY_WAS_ACCESSIBILITY_GRANTED, false)
        }
        editor.apply()
    }

    fun syncAccessibilityObservedState(currentlyGranted: Boolean) {
        if (currentlyGranted) {
            prefs.edit().putBoolean(KEY_WAS_ACCESSIBILITY_GRANTED, true).apply()
        }
    }

    /**
     * Returns true when the user had Reels Counter turned ON and Accessibility granted,
     * but Android / OEM battery saver subsequently disabled the Accessibility service.
     */
    fun isAccessibilityDisabledBySystem(currentlyGranted: Boolean): Boolean {
        val settings = loadSettings()
        if (!settings.reelsCounterEnabled) return false
        if (currentlyGranted) {
            syncAccessibilityObservedState(true)
            return false
        }
        return prefs.getBoolean(KEY_WAS_ACCESSIBILITY_GRANTED, false)
    }

    fun loadDailyRecord(date: String): DailyUsageRecord {
        val raw = prefs.getString("$KEY_DAY_PREFIX$date", null) ?: return DailyUsageRecord.empty(date)
        return try {
            DailyUsageRecord.fromJson(JSONObject(raw))
        } catch (_: Throwable) {
            DailyUsageRecord.empty(date)
        }
    }

    fun saveDailyRecord(record: DailyUsageRecord) {
        prefs.edit()
            .putString("$KEY_DAY_PREFIX${record.date}", record.toJson().toString())
            .apply()
    }

    /**
     * Atomically increments `reelsCount` and/or `reelsTimeMs` for a given local date (`YYYY-MM-DD`)
     * and canonical platform key, preserving `totalAppTimeMs` and `otherSocialMediaTimeMs`.
     * Returns the updated `DailyUsageRecord`.
     */
    @Synchronized
    fun addReelsDelta(date: String, platform: String, countDelta: Int, timeMsDelta: Long): DailyUsageRecord {
        val existing = loadDailyRecord(date)
        if ((countDelta <= 0 && timeMsDelta <= 0L) || platform !in SocialPlatformRegistry.ALL_PLATFORMS) {
            return existing
        }

        val prev = existing.platforms[platform] ?: PlatformDailyStats()
        val updatedPlatform = prev.copy(
            reelsCount = (prev.reelsCount + countDelta.coerceAtLeast(0)).coerceAtLeast(0),
            reelsTimeMs = (prev.reelsTimeMs + timeMsDelta.coerceAtLeast(0L)).coerceAtLeast(0L),
        )
        val nextPlatforms = existing.platforms.toMutableMap().apply {
            put(platform, updatedPlatform)
        }
        val updated = existing.copy(platforms = nextPlatforms)
        saveDailyRecord(updated)
        return updated
    }

    /**
     * Merges computed UsageStatsManager app durations into the stored daily record using max-merge
     * so multiple sessions in one day never lose previously accumulated time or reels counts.
     */
    @Synchronized
    fun mergeAppUsageTime(
        date: String,
        platformTimeMs: Map<String, Long>,
        otherSocialMediaTimeMs: Long,
    ): DailyUsageRecord {
        val existing = loadDailyRecord(date)
        val mergedPlatforms = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { key ->
            val prev = existing.platforms[key] ?: PlatformDailyStats()
            val computedMs = (platformTimeMs[key] ?: 0L).coerceAtLeast(0L)
            prev.copy(totalAppTimeMs = maxOf(prev.totalAppTimeMs, computedMs))
        }
        val updated = DailyUsageRecord(
            date = date,
            platforms = mergedPlatforms,
            otherSocialMediaTimeMs = maxOf(existing.otherSocialMediaTimeMs, otherSocialMediaTimeMs.coerceAtLeast(0L)),
        )
        saveDailyRecord(updated)
        return updated
    }

    fun hasNotifiedUsageMilestone(date: String, platform: String, minutes: Int): Boolean {
        return prefs.getBoolean("$KEY_TOAST_PREFIX${date}_${platform}_$minutes", false)
    }

    fun markUsageMilestoneNotified(date: String, platform: String, minutes: Int) {
        prefs.edit().putBoolean("$KEY_TOAST_PREFIX${date}_${platform}_$minutes", true).apply()
    }

    /**
     * Deletes all locally stored daily usage, reels records, and toast milestones
     * while preserving user toggle preferences.
     */
    fun deleteAllDailyData() {
        val editor = prefs.edit()
        for (key in prefs.all.keys) {
            if (key.startsWith(KEY_DAY_PREFIX) || key.startsWith(KEY_TOAST_PREFIX)) {
                editor.remove(key)
            }
        }
        editor.apply()
    }

    companion object {
        private const val PREFS_NAME = "focentia_reels_usage_prefs"
        private const val KEY_USAGE_ENABLED = "usage_tracking_enabled"
        private const val KEY_REELS_ENABLED = "reels_counter_enabled"
        private const val KEY_WAS_ACCESSIBILITY_GRANTED = "was_accessibility_granted"
        private const val KEY_PLATFORM_PREFIX = "platform_enabled_"
        private const val KEY_DAY_PREFIX = "day_record_"
        private const val KEY_TOAST_PREFIX = "usage_toast_"
    }
}
