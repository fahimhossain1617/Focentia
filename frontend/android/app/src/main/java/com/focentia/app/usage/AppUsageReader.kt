package com.focentia.app.usage

import android.app.AppOpsManager
import android.app.KeyguardManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.os.Build
import android.os.PowerManager
import android.os.Process
import android.util.Log
import com.focentia.app.blocker.InstalledAppsProvider
import java.util.TimeZone

/**
 * Android framework bridge for Social Time using `UsageStatsManager.queryEvents`.
 *
 * - Single source of truth = raw `UsageEvents` (never `queryUsageStats` buckets).
 * - Zero Accessibility service, zero wake locks, zero extra foreground service.
 * - Emits structured debug logs under tag `FocentiaUsage` for adb logcat diagnostics.
 */
object AppUsageReader {

    const val LOG_TAG = "FocentiaUsage"
    private const val LOOKBACK_MS = 12L * 60L * 60L * 1000L // 12h lookback for cross-midnight sessions
    private const val POST_MIDNIGHT_LOOKAHEAD_MS = 60L * 60L * 1000L // 1h lookahead for past days

    /**
     * Constant deny-list of Android system shells / vendor internals that must NEVER appear
     * in the user-facing "Other apps" list. Easy to extend.
     */
    private val SYSTEM_SHELL_DENY_LIST: Set<String> = setOf(
        "android",
        "com.android.systemui",
        "com.android.settings",
        "com.android.launcher",
        "com.android.launcher2",
        "com.android.launcher3",
        "com.motorola.launcher3",
        "com.google.android.apps.nexuslauncher",
        "com.sec.android.app.launcher",
        "com.miui.home",
        "com.oppo.launcher",
        "com.oneplus.launcher",
        "com.coloros.launcher",
        "com.transsion.hilauncher",
        "com.google.android.dialer",
        "com.android.dialer",
        "com.samsung.android.dialer",
        "com.android.incallui",
        "com.samsung.android.incallui",
        "com.google.android.gms",
        "com.android.vending",
        "com.google.android.gsf",
        "com.google.android.setupwizard",
        "com.android.setupwizard",
        "com.motorola.securityhubext",
        "com.google.android.apps.safetyhub",
        "com.google.android.inputmethod.latin",
        "com.android.inputmethod.latin",
        "com.samsung.android.honeyboard",
        "com.touchtype.swiftkey",
        "com.android.permissioncontroller",
        "com.google.android.permissioncontroller",
        "com.android.packageinstaller",
        "com.google.android.packageinstaller",
        "com.android.phone",
        "com.android.server.telecom",
    )

    private fun isDeniedSystemShell(context: Context, pkg: String): Boolean {
        val lower = pkg.trim().lowercase(java.util.Locale.US)
        if (lower.isEmpty()) return true
        // Focentia itself MUST always be included in usage!
        if (lower == context.packageName.lowercase(java.util.Locale.US) || lower == "com.focentia.app") {
            return false
        }
        if (lower in SYSTEM_SHELL_DENY_LIST) return true
        if (lower.contains(".launcher") || lower.contains("securityhub") || lower.contains("setupwizard")) {
            return true
        }
        return pkg in InstalledAppsProvider.getEnabledImePackages(context)
    }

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

    fun isScreenInteractiveAndUnlocked(context: Context): Boolean {
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val interactive = pm?.isInteractive ?: false
        if (!interactive) return false
        val km = context.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
        val locked = km?.isKeyguardLocked ?: false
        return !locked
    }

    /**
     * Recomputes today's full Social Time state idempotently from local midnight (`DAY_RESET_HOUR = 0`).
     */
    fun computeToday(
        context: Context,
        store: UsageStore,
        reason: String = "recompute",
    ): DayUsageComputation {
        val settings = store.loadSettings()
        val nowMs = System.currentTimeMillis()
        val zone = TimeZone.getDefault()
        val window = AppUsageCalculator.computeLocalDayWindow(nowMs, daysAgo = 0, timeZone = zone)

        if (!settings.enabled || !hasUsageAccessPermission(context)) {
            val cached = store.loadDailyRecord(window.date)
            return DayUsageComputation(record = cached, activeSession = null, hasAnySystemEventsInDay = false)
        }

        val usm = context.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager
            ?: return DayUsageComputation(
                record = store.loadDailyRecord(window.date),
                activeSession = null,
                hasAnySystemEventsInDay = false,
            )

        val queryStart = (window.startMs - LOOKBACK_MS).coerceAtLeast(0L)
        val events = readSimpleEvents(usm, queryStart, window.endMs)
        val displayUsable = isScreenInteractiveAndUnlocked(context)

        val computation = AppUsageCalculator.calculateDayUsage(
            events = events,
            dayStartMs = window.startMs,
            dayEndMs = window.endMs,
            dateKey = window.date,
            enabledPlatforms = settings.enabledPlatforms,
            closeOpenAtEnd = displayUsable,
            collectDebugTrace = true,
        )

        val stored = store.replaceDailyRecordIdempotent(
            computed = enrichOtherAppLabels(context, computation.record),
            isToday = true,
            hasAnySystemEventsInDay = computation.hasAnySystemEventsInDay,
        )

        logComputationSummary(window.date, computation, reason)
        return computation.copy(record = stored)
    }

    /**
     * Loads daily Social Time records for `days` local calendar days (oldest -> newest).
     * Recomputes each day idempotently from `UsageEvents` when Social Time + Usage Access are enabled.
     */
    fun loadDailyUsageRecords(
        context: Context,
        store: UsageStore,
        days: Int = 7,
        reason: String = "load_daily",
    ): Pair<List<DailyUsageRecord>, ActiveSessionSnapshot?> {
        val clampedDays = days.coerceIn(1, 90)
        val settings = store.loadSettings()
        val hasUsageAccess = hasUsageAccessPermission(context)
        val usm = if (hasUsageAccess) {
            context.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager
        } else {
            null
        }
        val displayUsable = isScreenInteractiveAndUnlocked(context)
        val nowMs = System.currentTimeMillis()
        val zone = TimeZone.getDefault()
        val labelMap = buildLabelMap(context)

        val results = mutableListOf<DailyUsageRecord>()
        var todayActiveSession: ActiveSessionSnapshot? = null

        for (offset in (clampedDays - 1) downTo 0) {
            val window = AppUsageCalculator.computeLocalDayWindow(nowMs, daysAgo = offset, timeZone = zone)
            // Query Android UsageEvents for recent days (last 10 days); older days read cached store
            if (usm != null && offset < 10 && window.endMs > window.startMs) {
                val queryStart = (window.startMs - LOOKBACK_MS).coerceAtLeast(0L)
                val queryEnd = if (window.isToday) {
                    window.endMs
                } else {
                    minOf(nowMs, window.endMs + POST_MIDNIGHT_LOOKAHEAD_MS)
                }
                val simpleEvents = readSimpleEvents(usm, queryStart, queryEnd)
                val computation = AppUsageCalculator.calculateDayUsage(
                    events = simpleEvents,
                    dayStartMs = window.startMs,
                    dayEndMs = window.endMs,
                    dateKey = window.date,
                    enabledPlatforms = settings.enabledPlatforms,
                    closeOpenAtEnd = window.isToday && displayUsable,
                    collectDebugTrace = window.isToday,
                )
                val enriched = enrichOtherAppLabelsWithMap(computation.record, labelMap)
                val saved = store.replaceDailyRecordIdempotent(
                    computed = enriched,
                    isToday = window.isToday,
                    hasAnySystemEventsInDay = computation.hasAnySystemEventsInDay,
                )
                results.add(saved)
                if (window.isToday) {
                    todayActiveSession = computation.activeSession
                    logComputationSummary(window.date, computation, reason)
                }
            } else {
                results.add(enrichOtherAppLabelsWithMap(store.loadDailyRecord(window.date), labelMap))
            }
        }

        store.pruneOldRecords(maxKeepDays = 90)
        return results to todayActiveSession
    }

    private fun buildLabelMap(context: Context): Map<String, String> {
        val map = LinkedHashMap<String, String>()
        try {
            // 1. All user-launchable apps (excluding blocker safe-list)
            for (entry in InstalledAppsProvider.getLaunchableApps(context, includeIcons = false)) {
                if (!isDeniedSystemShell(context, entry.packageName) && entry.label.isNotBlank() && entry.label != entry.packageName) {
                    map[entry.packageName] = entry.label
                }
            }
            // 2. Always include Focentia itself with friendly name "Focentia"
            map[context.packageName] = "Focentia"
            map["com.focentia.app"] = "Focentia"
        } catch (_: Throwable) {
            map[context.packageName] = "Focentia"
            map["com.focentia.app"] = "Focentia"
        }
        return map
    }

    private fun enrichOtherAppLabels(context: Context, record: DailyUsageRecord): DailyUsageRecord {
        if (record.otherApps.isEmpty()) return record
        return enrichOtherAppLabelsWithMap(record, buildLabelMap(context))
    }

    private fun enrichOtherAppLabelsWithMap(
        record: DailyUsageRecord,
        labelMap: Map<String, String>,
    ): DailyUsageRecord {
        if (record.otherApps.isEmpty()) return record
        val mapped = record.otherApps.mapNotNull { app ->
            val pkg = app.packageName.trim()
            if (pkg.isEmpty()) return@mapNotNull null
            if (pkg == "com.focentia.app") {
                return@mapNotNull app.copy(label = "Focentia")
            }
            val resolved = labelMap[pkg]?.trim()
            // Hide any package without a friendly resolved label (never show raw package names)
            if (resolved.isNullOrBlank() || resolved == pkg || resolved.startsWith("com.") || resolved.startsWith("org.android")) {
                return@mapNotNull null
            }
            app.copy(label = resolved)
        }
        return record.copy(otherApps = mapped)
    }

    /**
     * Lightweight recent foreground package probe (last 10 seconds) used only when Blocker
     * has not pushed a recent foreground hint and Notch is visible while screen is on.
     */
    fun probeLatestForegroundPackage(context: Context, nowMs: Long = System.currentTimeMillis()): String? {
        if (!hasUsageAccessPermission(context)) return null
        val usm = context.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager ?: return null
        val usageEvents = try {
            usm.queryEvents((nowMs - 10_000L).coerceAtLeast(0L), nowMs)
        } catch (_: Throwable) {
            return null
        } ?: return null

        var latestPkg: String? = null
        var latestTs = 0L
        val event = UsageEvents.Event()
        while (usageEvents.hasNextEvent()) {
            usageEvents.getNextEvent(event)
            val kind = mapEventType(event.eventType) ?: continue
            if (kind == UsageEventKind.ACTIVITY_RESUMED && !event.packageName.isNullOrBlank()) {
                if (event.timeStamp >= latestTs) {
                    latestTs = event.timeStamp
                    latestPkg = event.packageName.trim()
                }
            } else if (kind == UsageEventKind.SCREEN_NON_INTERACTIVE || kind == UsageEventKind.KEYGUARD_SHOWN) {
                if (event.timeStamp >= latestTs) {
                    latestTs = event.timeStamp
                    latestPkg = null
                }
            }
        }
        return latestPkg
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
            val pkg = event.packageName?.trim().orEmpty()
            val needsPkg = kind == UsageEventKind.ACTIVITY_RESUMED ||
                kind == UsageEventKind.ACTIVITY_PAUSED ||
                kind == UsageEventKind.ACTIVITY_STOPPED
            if (needsPkg && pkg.isEmpty()) continue
            list.add(
                SimpleUsageEvent(
                    packageName = pkg,
                    timestampMs = event.timeStamp,
                    kind = kind,
                    className = event.className?.trim().orEmpty(),
                )
            )
        }
        return list
    }

    private fun mapEventType(eventType: Int): UsageEventKind? {
        return when (eventType) {
            UsageEvents.Event.MOVE_TO_FOREGROUND -> UsageEventKind.ACTIVITY_RESUMED
            UsageEvents.Event.MOVE_TO_BACKGROUND -> UsageEventKind.ACTIVITY_PAUSED
            UsageEvents.Event.SCREEN_INTERACTIVE -> UsageEventKind.SCREEN_INTERACTIVE
            UsageEvents.Event.SCREEN_NON_INTERACTIVE -> UsageEventKind.SCREEN_NON_INTERACTIVE
            UsageEvents.Event.KEYGUARD_SHOWN -> UsageEventKind.KEYGUARD_SHOWN
            UsageEvents.Event.KEYGUARD_HIDDEN -> UsageEventKind.KEYGUARD_HIDDEN
            UsageEvents.Event.DEVICE_SHUTDOWN -> UsageEventKind.DEVICE_SHUTDOWN
            UsageEvents.Event.DEVICE_STARTUP -> UsageEventKind.DEVICE_STARTUP
            else -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    when (eventType) {
                        UsageEvents.Event.ACTIVITY_RESUMED -> UsageEventKind.ACTIVITY_RESUMED
                        UsageEvents.Event.ACTIVITY_PAUSED -> UsageEventKind.ACTIVITY_PAUSED
                        UsageEvents.Event.ACTIVITY_STOPPED -> UsageEventKind.ACTIVITY_STOPPED
                        else -> null
                    }
                } else {
                    null
                }
            }
        }
    }

    private fun logComputationSummary(
        date: String,
        comp: DayUsageComputation,
        reason: String,
    ) {
        try {
            val summary = SocialPlatformRegistry.ALL_PLATFORMS.joinToString(", ") { k ->
                val p = comp.record.platforms[k]
                "$k=${(p?.totalTimeMs ?: 0L) / 1000L}s/${p?.openCount ?: 0}x"
            }
            val active = comp.activeSession?.let {
                "${it.platform}(pkg=${it.packageName},open#${it.openCountToday})"
            } ?: "none"
            Log.d(
                LOG_TAG,
                "date=$date reason=$reason total=${comp.record.totalSocialTimeMs() / 1000L}s " +
                    "opens=${comp.record.totalOpens()} active=$active [$summary] " +
                    "other=${comp.record.otherSocialMediaTimeMs / 1000L}s/${comp.record.otherSocialMediaOpenCount}x"
            )
        } catch (_: Throwable) {
        }
    }
}
