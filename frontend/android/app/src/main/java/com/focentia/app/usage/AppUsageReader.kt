package com.focentia.app.usage

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.PowerManager
import android.os.Process
import android.provider.Settings
import android.text.TextUtils
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

/**
 * Android framework bridge for Layer A (App Usage Time) using `UsageStatsManager.queryEvents`.
 *
 * - Runs strictly on-demand (no background polling loop, zero wake locks).
 * - Never relies on `queryUsageStats()` (`totalTimeInForeground`) interval buckets.
 * - Strictly separate from `FocentiaBlockerService` / `BlockerStore`.
 */
object AppUsageReader {

    private const val LOOKBACK_MS = 6L * 60L * 60L * 1000L // 6 hours for cross-midnight sessions
    private const val REELS_SERVICE_CLASS = "com.focentia.app.reels.ReelsCounterService"

    fun hasUsageAccessPermission(context: Context): Boolean {
        val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager ?: return false
        val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            appOps.unsafeCheckOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS,
                Process.myUid(),
                context.packageName,
            )
        } else {
            @Suppress("DEPRECATION")
            appOps.checkOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS,
                Process.myUid(),
                context.packageName,
            )
        }
        return mode == AppOpsManager.MODE_ALLOWED
    }

    fun isReelsAccessibilityEnabled(context: Context): Boolean {
        val enabledServices = Settings.Secure.getString(
            context.contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
        ) ?: return false

        val expectedComponent = ComponentName(context.packageName, REELS_SERVICE_CLASS)
        val splitter = TextUtils.SimpleStringSplitter(':')
        splitter.setString(enabledServices)
        while (splitter.hasNext()) {
            val flattened = splitter.next()
            val parsed = ComponentName.unflattenFromString(flattened)
            if (parsed != null && parsed == expectedComponent) {
                return true
            }
        }
        return false
    }

    /**
     * Reads daily usage records for today and the previous `days - 1` local calendar days
     * (ordered oldest -> newest, or caller can sort).
     *
     * When `usageTrackingEnabled` is true AND Usage Access is granted, queries `UsageStatsManager.queryEvents`
     * for each local day, merges `totalAppTimeMs` & `otherSocialMediaTimeMs` with any stored
     * Reels Counter stats (`reelsCount`, `reelsTimeMs`), and persists locally.
     *
     * When `usageTrackingEnabled` is false or permission is missing, never queries UsageStats
     * and simply returns existing locally persisted records.
     */
    fun loadDailyUsageRecords(context: Context, store: UsageStore, days: Int = 7): List<DailyUsageRecord> {
        val clampedDays = days.coerceIn(1, 30)
        val settings = store.loadSettings()
        val canQueryUsage = settings.usageTrackingEnabled && hasUsageAccessPermission(context)
        val usageStatsManager = if (canQueryUsage) {
            context.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager
        } else {
            null
        }
        val powerManager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val isScreenInteractive = powerManager?.isInteractive ?: false

        val nowMs = System.currentTimeMillis()
        val dateFormat = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        val results = mutableListOf<DailyUsageRecord>()

        for (offset in (clampedDays - 1) downTo 0) {
            val calStart = Calendar.getInstance().apply {
                timeInMillis = nowMs
                add(Calendar.DAY_OF_YEAR, -offset)
                set(Calendar.HOUR_OF_DAY, 0)
                set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }
            val dayStartMs = calStart.timeInMillis
            val calEnd = (calStart.clone() as Calendar).apply {
                add(Calendar.DAY_OF_YEAR, 1)
            }
            val isToday = offset == 0
            val dayEndMs = if (isToday) nowMs else calEnd.timeInMillis
            val dateStr = dateFormat.format(calStart.time)

            val existing = store.loadDailyRecord(dateStr)

            if (usageStatsManager != null && dayEndMs > dayStartMs) {
                val queryStart = (dayStartMs - LOOKBACK_MS).coerceAtLeast(0L)
                val simpleEvents = readSimpleEvents(usageStatsManager, queryStart, dayEndMs)
                val computed = AppUsageCalculator.calculateDayUsage(
                    events = simpleEvents,
                    dayStartMs = dayStartMs,
                    dayEndMs = dayEndMs,
                    enabledPlatforms = settings.enabledPlatforms,
                    closeOpenAtEnd = isToday && isScreenInteractive,
                )

                val mergedPlatforms = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { key ->
                    val prev = existing.platforms[key] ?: PlatformDailyStats()
                    prev.copy(totalAppTimeMs = computed.platformTimeMs[key] ?: 0L)
                }
                val updated = DailyUsageRecord(
                    date = dateStr,
                    platforms = mergedPlatforms,
                    otherSocialMediaTimeMs = computed.otherSocialMediaTimeMs,
                )
                store.saveDailyRecord(updated)
                results.add(updated)
            } else {
                results.add(existing)
            }
        }

        return results
    }

    private fun readSimpleEvents(
        usageStatsManager: UsageStatsManager,
        startMs: Long,
        endMs: Long,
    ): List<SimpleUsageEvent> {
        val list = mutableListOf<SimpleUsageEvent>()
        val usageEvents = try {
            usageStatsManager.queryEvents(startMs, endMs)
        } catch (_: Throwable) {
            return emptyList()
        } ?: return emptyList()

        val event = UsageEvents.Event()
        while (usageEvents.hasNextEvent()) {
            usageEvents.getNextEvent(event)
            val kind = mapEventType(event.eventType) ?: continue
            val pkg = event.packageName ?: ""
            if (kind != UsageEventKind.SCREEN_OFF && pkg.isEmpty()) continue
            list.add(
                SimpleUsageEvent(
                    packageName = pkg,
                    timestampMs = event.timeStamp,
                    kind = kind,
                )
            )
        }
        return list
    }

    private fun mapEventType(eventType: Int): UsageEventKind? {
        return when (eventType) {
            UsageEvents.Event.MOVE_TO_FOREGROUND -> UsageEventKind.FOREGROUND
            UsageEvents.Event.MOVE_TO_BACKGROUND -> UsageEventKind.BACKGROUND
            UsageEvents.Event.SCREEN_NON_INTERACTIVE,
            UsageEvents.Event.KEYGUARD_SHOWN,
            UsageEvents.Event.DEVICE_SHUTDOWN -> UsageEventKind.SCREEN_OFF
            else -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    when (eventType) {
                        UsageEvents.Event.ACTIVITY_RESUMED -> UsageEventKind.FOREGROUND
                        UsageEvents.Event.ACTIVITY_PAUSED,
                        UsageEvents.Event.ACTIVITY_STOPPED -> UsageEventKind.BACKGROUND
                        else -> null
                    }
                } else {
                    null
                }
            }
        }
    }
}
