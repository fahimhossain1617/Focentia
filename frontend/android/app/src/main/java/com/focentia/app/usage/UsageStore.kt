package com.focentia.app.usage

import android.content.Context
import android.content.SharedPreferences
import com.focentia.app.NativeOwnerScope
import org.json.JSONObject

/**
 * Isolated local persistence for Social Time settings, rebuildable daily usage cache,
 * daily milestone flags, and persisted water reminder schedule.
 *
 * STRICT ISOLATION: Uses its own SharedPreferences file (`focentia_reels_usage_prefs` preserved
 * so existing users retain their historical `totalAppTimeMs` -> `totalTimeMs` records cleanly),
 * completely separate from `BlockerStore`.
 */
class UsageStore(context: Context) {

    private val appContext = context.applicationContext
    private val prefs: SharedPreferences
        get() = appContext.getSharedPreferences(
            NativeOwnerScope.prefsNameForOwner(PREFS_NAME, NativeOwnerScope.getActiveOwnerId(appContext)),
            Context.MODE_PRIVATE
        )

    fun loadSettings(): SocialTimeSettings {
        val enabled = if (prefs.contains(KEY_SOCIAL_TIME_ENABLED)) {
            prefs.getBoolean(KEY_SOCIAL_TIME_ENABLED, false)
        } else {
            // Backward compatibility: inherit previous App Usage Time toggle state
            prefs.getBoolean(KEY_LEGACY_USAGE_ENABLED, false)
        }
        val notchTips = prefs.getBoolean(KEY_NOTCH_TIPS_ENABLED, true)
        val waterReminder = prefs.getBoolean(KEY_WATER_REMINDER_ENABLED, true)
        val platforms = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { key ->
            prefs.getBoolean("$KEY_PLATFORM_PREFIX$key", true)
        }
        return SocialTimeSettings(
            enabled = enabled,
            enabledPlatforms = platforms,
            notchTipsEnabled = notchTips,
            waterReminderEnabled = waterReminder,
        )
    }

    fun saveSettings(settings: SocialTimeSettings) {
        val editor = prefs.edit()
            .putBoolean(KEY_SOCIAL_TIME_ENABLED, settings.enabled)
            .putBoolean(KEY_LEGACY_USAGE_ENABLED, settings.enabled)
            .putBoolean(KEY_NOTCH_TIPS_ENABLED, settings.notchTipsEnabled)
            .putBoolean(KEY_WATER_REMINDER_ENABLED, settings.waterReminderEnabled)
        for (key in SocialPlatformRegistry.ALL_PLATFORMS) {
            editor.putBoolean("$KEY_PLATFORM_PREFIX$key", settings.isPlatformEnabled(key))
        }
        editor.apply()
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
            .putString("$KEY_DAY_PREFIX${record.date}", record.toJson(includeSessions = false).toString())
            .apply()
    }

    /**
     * Replaces cached daily totals idempotently from recomputed UsageEvents.
     * For past days where Android's UsageEvents ring buffer has already dropped early or all events,
     * preserves existing complete stored history so older days are never truncated or wiped out.
     */
    @Synchronized
    fun replaceDailyRecordIdempotent(
        computed: DailyUsageRecord,
        isToday: Boolean,
        hasAnySystemEventsInDay: Boolean,
    ): DailyUsageRecord {
        val existing = loadDailyRecord(computed.date)
        if (!isToday) {
            val existingHasData = existing.totalSocialTimeMs() > 0L || existing.totalPhoneTimeMs > 0L
            if (!hasAnySystemEventsInDay && existingHasData) {
                return existing
            }
            if (existingHasData && (
                    computed.totalPhoneTimeMs < existing.totalPhoneTimeMs ||
                        computed.totalSocialTimeMs() < existing.totalSocialTimeMs()
                    )
            ) {
                return existing
            }
        }
        saveDailyRecord(computed)
        return computed
    }

    /**
     * Prunes locally cached daily records older than `maxKeepDays` (default 90 days)
     * so storage stays compact while preserving 62+ days of Weekly/Monthly history.
     */
    fun pruneOldRecords(maxKeepDays: Int = 90) {
        val cutoffWindow = AppUsageCalculator.computeLocalDayWindow(
            nowMs = System.currentTimeMillis(),
            daysAgo = maxKeepDays.coerceAtLeast(62),
        )
        val cutoffDate = cutoffWindow.date
        val editor = prefs.edit()
        var removedAny = false
        for (key in prefs.all.keys) {
            if (key.startsWith(KEY_DAY_PREFIX)) {
                val datePart = key.removePrefix(KEY_DAY_PREFIX)
                if (datePart.length == 10 && datePart < cutoffDate) {
                    editor.remove(key)
                    removedAny = true
                }
            }
        }
        if (removedAny) {
            editor.apply()
        }
    }

    // Daily total milestones across all social apps (30, 60, 120, 180 min) — persisted across restarts
    fun hasNotifiedDailyTotalMilestone(date: String, minutes: Int): Boolean {
        return prefs.getBoolean("$KEY_DAILY_MILESTONE_PREFIX${date}_$minutes", false)
    }

    fun markDailyTotalMilestoneNotified(date: String, minutes: Int) {
        prefs.edit().putBoolean("$KEY_DAILY_MILESTONE_PREFIX${date}_$minutes", true).apply()
    }

    // Persisted Water Reminder screen-on accumulator & cooldown across restarts
    fun loadWaterScreenOnAccumMs(): Long =
        prefs.getLong(KEY_WATER_SCREEN_ON_ACCUM_MS, 0L).coerceAtLeast(0L)

    fun saveWaterScreenOnAccumMs(accumMs: Long) {
        prefs.edit().putLong(KEY_WATER_SCREEN_ON_ACCUM_MS, accumMs.coerceAtLeast(0L)).apply()
    }

    fun loadLastWaterShownWallMs(): Long =
        prefs.getLong(KEY_WATER_LAST_SHOWN_WALL_MS, 0L).coerceAtLeast(0L)

    fun saveLastWaterShownWallMs(wallMs: Long) {
        prefs.edit().putLong(KEY_WATER_LAST_SHOWN_WALL_MS, wallMs.coerceAtLeast(0L)).apply()
    }

    /**
     * Deletes all locally stored daily usage records and milestone markers
     * while preserving user toggle preferences.
     */
    fun deleteAllDailyData() {
        val editor = prefs.edit()
        for (key in prefs.all.keys) {
            if (key.startsWith(KEY_DAY_PREFIX) ||
                key.startsWith(KEY_DAILY_MILESTONE_PREFIX) ||
                key.startsWith(KEY_LEGACY_TOAST_PREFIX)
            ) {
                editor.remove(key)
            }
        }
        editor.apply()
    }

    companion object {
        private const val PREFS_NAME = "focentia_reels_usage_prefs"
        private const val KEY_SOCIAL_TIME_ENABLED = "social_time_enabled"
        private const val KEY_LEGACY_USAGE_ENABLED = "usage_tracking_enabled"
        private const val KEY_NOTCH_TIPS_ENABLED = "notch_tips_enabled"
        private const val KEY_WATER_REMINDER_ENABLED = "water_reminder_enabled"
        private const val KEY_PLATFORM_PREFIX = "platform_enabled_"
        private const val KEY_DAY_PREFIX = "day_record_"
        private const val KEY_DAILY_MILESTONE_PREFIX = "daily_total_milestone_"
        private const val KEY_LEGACY_TOAST_PREFIX = "usage_toast_"
        private const val KEY_WATER_SCREEN_ON_ACCUM_MS = "water_screen_on_accum_ms"
        private const val KEY_WATER_LAST_SHOWN_WALL_MS = "water_last_shown_wall_ms"
    }
}
