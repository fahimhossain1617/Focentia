package com.focentia.app.usage

import android.content.Context
import android.os.SystemClock
import android.util.Log
import java.util.TimeZone
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Single shared live state & calculator coordinator used by BOTH:
 * - Kotlin Notch (`NotchOverlayManager`)
 * - Frontend Social Time page (`SocialTimePlugin`)
 *
 * Guarantees the Notch and Social Time page ALWAYS show identical numbers:
 * `liveTimeMs = cachedClosedTotalMs + (SystemClock.elapsedRealtime() - anchorElapsedMs)`.
 *
 * Battery-friendly:
 * - Zero extra polling loops, zero wake locks, zero extra foreground services.
 * - Reuses `FocentiaBlockerService` foreground hints and `NotchOverlayManager`'s existing
 *   screen-on lifecycle, plus 3-minute reconciliation strictly while screen is interactive.
 */
object SocialUsageEngine {

    const val RECONCILE_INTERVAL_MS = 180_000L // 3 minutes while screen is on
    private const val BLOCKER_HINT_FRESH_MS = 1_500L
    private const val PROBE_MIN_INTERVAL_MS = 1_000L

    data class LiveTodayState(
        val date: String,
        val record: DailyUsageRecord,
        val activePlatform: String?,
        val activePackageName: String?,
        val activeSessionElapsedMs: Long,
        val activeSessionStartWallMs: Long,
        val activePlatformTodayMs: Long,
        val activePlatformOpensToday: Int,
        val totalSocialTimeTodayMs: Long,
        val totalOpensToday: Int,
        val isTrackingActive: Boolean,
    )

    interface Listener {
        fun onUsageUpdated(state: LiveTodayState, reason: String)
    }

    private data class CachedAnchor(
        val date: String,
        val baseRecord: DailyUsageRecord,
        val activeSession: ActiveSessionSnapshot?,
        val anchorElapsedMs: Long,
        val anchorWallMs: Long,
    )

    private val lock = Any()
    private val listeners = CopyOnWriteArrayList<Listener>()

    @Volatile
    private var cachedAnchor: CachedAnchor? = null

    @Volatile
    private var lastRecomputeElapsedMs: Long = 0L

    @Volatile
    private var lastBlockerHintPkg: String? = null

    @Volatile
    private var lastBlockerHintElapsedMs: Long = 0L

    @Volatile
    private var lastObservedForegroundPkg: String? = null

    @Volatile
    private var lastProbeElapsedMs: Long = 0L

    fun addListener(listener: Listener) {
        listeners.addIfAbsent(listener)
    }

    fun removeListener(listener: Listener) {
        listeners.remove(listener)
    }

    /**
     * Called by `FocentiaBlockerService` whenever it detects a foreground package,
     * avoiding duplicate `UsageEvents` queries while Blocker is active.
     */
    fun onForegroundPackageHint(context: Context, packageName: String) {
        val nowElapsed = SystemClock.elapsedRealtime()
        val prev = lastBlockerHintPkg
        lastBlockerHintPkg = packageName
        lastBlockerHintElapsedMs = nowElapsed
        if (prev != packageName) {
            val prevObserved = lastObservedForegroundPkg
            lastObservedForegroundPkg = packageName
            if (prevObserved != packageName) {
                val settings = UsageStore(context).loadSettings()
                if (settings.enabled && AppUsageReader.hasUsageAccessPermission(context)) {
                    val involvesSocial = SocialPlatformRegistry.platformForPackage(packageName) != null ||
                        (prevObserved != null && SocialPlatformRegistry.platformForPackage(prevObserved) != null)
                    if (involvesSocial) {
                        recomputeToday(context, reason = "blocker_fg_change:$packageName")
                    }
                }
            }
        }
    }

    /**
     * Called from `NotchOverlayManager`'s existing screen-on ticker (zero extra polling thread).
     * Detects social foreground changes within ~1s and reconciles every 3 minutes while screen is on.
     */
    fun tickFromNotch(context: Context, isScreenInteractive: Boolean): LiveTodayState {
        if (!isScreenInteractive) {
            return getLiveTodayState(context)
        }
        val settings = UsageStore(context).loadSettings()
        if (!settings.enabled || !AppUsageReader.hasUsageAccessPermission(context)) {
            if (cachedAnchor?.activeSession != null) {
                synchronized(lock) {
                    cachedAnchor = cachedAnchor?.copy(activeSession = null)
                }
            }
            return getLiveTodayState(context)
        }

        val nowElapsed = SystemClock.elapsedRealtime()
        val nowWall = System.currentTimeMillis()
        val todayKey = AppUsageCalculator.computeLocalDayWindow(nowWall, 0, TimeZone.getDefault()).date

        val anchor = cachedAnchor
        val needsDateRollover = anchor == null || anchor.date != todayKey
        val needsPeriodicReconcile = (nowElapsed - lastRecomputeElapsedMs) >= RECONCILE_INTERVAL_MS

        var fgChanged = false
        val blockerFresh = (nowElapsed - lastBlockerHintElapsedMs) <= BLOCKER_HINT_FRESH_MS
        if (!blockerFresh && (nowElapsed - lastProbeElapsedMs) >= PROBE_MIN_INTERVAL_MS) {
            lastProbeElapsedMs = nowElapsed
            val probed = AppUsageReader.probeLatestForegroundPackage(context, nowWall)
            if (probed != null && probed != lastObservedForegroundPkg) {
                val prev = lastObservedForegroundPkg
                lastObservedForegroundPkg = probed
                val involvesSocial = SocialPlatformRegistry.platformForPackage(probed) != null ||
                    (prev != null && SocialPlatformRegistry.platformForPackage(prev) != null) ||
                    anchor?.activeSession != null
                if (involvesSocial) {
                    fgChanged = true
                }
            }
        }

        if (needsDateRollover || needsPeriodicReconcile || fgChanged) {
            val reason = when {
                needsDateRollover -> "date_rollover"
                fgChanged -> "notch_fg_change:${lastObservedForegroundPkg ?: "none"}"
                else -> "periodic_reconcile"
            }
            return recomputeToday(context, reason)
        }

        return getLiveTodayState(context)
    }

    fun onScreenStateChanged(context: Context, interactive: Boolean) {
        if (!interactive) {
            // Freeze active session immediately on screen off; recompute cleanly on next screen on
            synchronized(lock) {
                val a = cachedAnchor
                if (a != null && a.activeSession != null) {
                    cachedAnchor = a.copy(activeSession = null)
                }
            }
            try {
                Log.d(AppUsageReader.LOG_TAG, "screen_off: froze live active session")
            } catch (_: Throwable) {
            }
        } else {
            val settings = UsageStore(context).loadSettings()
            if (settings.enabled && AppUsageReader.hasUsageAccessPermission(context)) {
                recomputeToday(context, "screen_on")
            }
        }
    }

    fun onSystemClockOrDateChanged(context: Context) {
        val settings = UsageStore(context).loadSettings()
        if (settings.enabled && AppUsageReader.hasUsageAccessPermission(context)) {
            recomputeToday(context, "clock_or_tz_changed")
        }
    }

    fun recomputeToday(context: Context, reason: String = "recompute"): LiveTodayState {
        val store = UsageStore(context)
        val nowElapsed = SystemClock.elapsedRealtime()
        val nowWall = System.currentTimeMillis()
        val comp = AppUsageReader.computeToday(context, store, reason)

        synchronized(lock) {
            cachedAnchor = CachedAnchor(
                date = comp.record.date,
                baseRecord = comp.record,
                activeSession = comp.activeSession,
                anchorElapsedMs = nowElapsed,
                anchorWallMs = nowWall,
            )
            lastRecomputeElapsedMs = nowElapsed
        }

        val live = buildLiveState(context, cachedAnchor!!, nowElapsed)
        notifyListeners(live, reason)
        return live
    }

    /**
     * Loads `days` daily records (with today enriched by live `elapsedRealtime` delta)
     * so the Social Time settings page and Notch always agree to the exact second.
     */
    fun loadDailyUsage(context: Context, days: Int = 7, reason: String = "page_load"): List<DailyUsageRecord> {
        val store = UsageStore(context)
        val nowElapsed = SystemClock.elapsedRealtime()
        val nowWall = System.currentTimeMillis()
        val (records, activeSession) = AppUsageReader.loadDailyUsageRecords(context, store, days, reason)
        val todayRec = records.lastOrNull()
        if (todayRec != null) {
            synchronized(lock) {
                cachedAnchor = CachedAnchor(
                    date = todayRec.date,
                    baseRecord = todayRec,
                    activeSession = activeSession,
                    anchorElapsedMs = nowElapsed,
                    anchorWallMs = nowWall,
                )
                lastRecomputeElapsedMs = nowElapsed
            }
            notifyListeners(buildLiveState(context, cachedAnchor!!, nowElapsed), reason)
        }
        return records
    }

    /**
     * Returns current live today state by adding `(elapsedRealtime - anchorElapsedMs)`
     * to the cached closed totals whenever a social app session is actively open.
     */
    fun getLiveTodayState(context: Context): LiveTodayState {
        val nowElapsed = SystemClock.elapsedRealtime()
        val anchor = cachedAnchor
        if (anchor != null) {
            return buildLiveState(context, anchor, nowElapsed)
        }
        val store = UsageStore(context)
        val todayKey = AppUsageCalculator.computeLocalDayWindow(System.currentTimeMillis(), 0, TimeZone.getDefault()).date
        val fallback = store.loadDailyRecord(todayKey)
        val settings = store.loadSettings()
        val active = settings.enabled && AppUsageReader.hasUsageAccessPermission(context)
        return LiveTodayState(
            date = todayKey,
            record = fallback,
            activePlatform = null,
            activePackageName = null,
            activeSessionElapsedMs = 0L,
            activeSessionStartWallMs = 0L,
            activePlatformTodayMs = 0L,
            activePlatformOpensToday = 0,
            totalSocialTimeTodayMs = fallback.totalSocialTimeMs(),
            totalOpensToday = fallback.totalOpens(),
            isTrackingActive = active,
        )
    }

    fun onDataCleared(context: Context) {
        val todayKey = AppUsageCalculator.computeLocalDayWindow(System.currentTimeMillis(), 0, TimeZone.getDefault()).date
        val empty = DailyUsageRecord.empty(todayKey)
        val nowElapsed = SystemClock.elapsedRealtime()
        synchronized(lock) {
            cachedAnchor = CachedAnchor(
                date = todayKey,
                baseRecord = empty,
                activeSession = null,
                anchorElapsedMs = nowElapsed,
                anchorWallMs = System.currentTimeMillis(),
            )
            lastRecomputeElapsedMs = nowElapsed
        }
        notifyListeners(buildLiveState(context, cachedAnchor!!, nowElapsed), "data_cleared")
    }

    private fun buildLiveState(
        context: Context,
        anchor: CachedAnchor,
        nowElapsedMs: Long,
    ): LiveTodayState {
        val settings = UsageStore(context).loadSettings()
        val trackingActive = settings.enabled && AppUsageReader.hasUsageAccessPermission(context)
        val activeSess = if (trackingActive && AppUsageReader.isScreenInteractiveAndUnlocked(context)) {
            anchor.activeSession
        } else {
            null
        }

        if (activeSess == null) {
            return LiveTodayState(
                date = anchor.date,
                record = anchor.baseRecord,
                activePlatform = null,
                activePackageName = null,
                activeSessionElapsedMs = 0L,
                activeSessionStartWallMs = 0L,
                activePlatformTodayMs = 0L,
                activePlatformOpensToday = 0,
                totalSocialTimeTodayMs = anchor.baseRecord.totalSocialTimeMs(),
                totalOpensToday = anchor.baseRecord.totalOpens(),
                isTrackingActive = trackingActive,
            )
        }

        // Elapsed since the last recompute anchor (bounded against abnormal clock skips)
        val deltaElapsedMs = (nowElapsedMs - anchor.anchorElapsedMs).coerceIn(0L, RECONCILE_INTERVAL_MS * 2L)
        val segmentAtAnchorMs = (anchor.anchorWallMs - activeSess.segmentStartWallMs).coerceAtLeast(0L)
        val liveSessionMs = activeSess.priorSessionActiveMs + segmentAtAnchorMs + deltaElapsedMs

        val plat = activeSess.platform
        val basePlat = anchor.baseRecord.platforms[plat] ?: PlatformDailyStats()
        val livePlatTotalMs = basePlat.totalTimeMs + deltaElapsedMs
        val liveLongestMs = maxOf(basePlat.longestSessionMs, liveSessionMs)

        val updatedPlatforms = anchor.baseRecord.platforms.toMutableMap().apply {
            put(
                plat,
                basePlat.copy(
                    totalTimeMs = livePlatTotalMs,
                    longestSessionMs = liveLongestMs,
                )
            )
        }
        val liveRecord = anchor.baseRecord.copy(platforms = updatedPlatforms)

        return LiveTodayState(
            date = anchor.date,
            record = liveRecord,
            activePlatform = plat,
            activePackageName = activeSess.packageName,
            activeSessionElapsedMs = liveSessionMs,
            activeSessionStartWallMs = activeSess.sessionStartWallMs,
            activePlatformTodayMs = livePlatTotalMs,
            activePlatformOpensToday = activeSess.openCountToday,
            totalSocialTimeTodayMs = liveRecord.totalSocialTimeMs(),
            totalOpensToday = liveRecord.totalOpens(),
            isTrackingActive = trackingActive,
        )
    }

    private fun notifyListeners(state: LiveTodayState, reason: String) {
        for (l in listeners) {
            try {
                l.onUsageUpdated(state, reason)
            } catch (_: Throwable) {
            }
        }
    }
}
