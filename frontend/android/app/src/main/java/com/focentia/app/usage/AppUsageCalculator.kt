package com.focentia.app.usage

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/**
 * Pure, framework-independent event model mirrored from Android UsageEvents.Event
 * so all foreground/background/screen/lock/reboot interval reconstruction can be
 * thoroughly golden-tested on the JVM without Android dependencies.
 */
enum class UsageEventKind {
    ACTIVITY_RESUMED,
    ACTIVITY_PAUSED,
    ACTIVITY_STOPPED,
    SCREEN_INTERACTIVE,
    SCREEN_NON_INTERACTIVE,
    KEYGUARD_SHOWN,
    KEYGUARD_HIDDEN,
    DEVICE_SHUTDOWN,
    DEVICE_STARTUP,
}

data class SimpleUsageEvent(
    val packageName: String,
    val timestampMs: Long,
    val kind: UsageEventKind,
    val className: String = "",
)

data class DayWindow(
    val date: String,
    val startMs: Long,
    val endMs: Long,
    val isToday: Boolean,
)

data class ActiveSessionSnapshot(
    val packageName: String,
    val platform: String,
    val sessionStartWallMs: Long,
    val priorSessionActiveMs: Long,
    val segmentStartWallMs: Long,
    val openCountToday: Int,
)

data class DayUsageComputation(
    val record: DailyUsageRecord,
    val activeSession: ActiveSessionSnapshot? = null,
    val hasAnySystemEventsInDay: Boolean = false,
    val debugTrace: List<String> = emptyList(),
)

/**
 * Idempotent, single-source-of-truth calculator for Social Time from Android UsageEvents.
 *
 * Rules & Guarantees:
 * - Recomputes every value from raw events since local midnight (`DAY_RESET_HOUR = 0`); never
 *   accumulates incrementally, so drift and double-counting cannot occur.
 * - Tracks package-level resumed activity sets (`className`) so overlapping activities within
 *   the same package (share sheet, photo viewer, in-app browser) never double-count or split opens.
 * - Closes active intervals immediately on `SCREEN_NON_INTERACTIVE`, `KEYGUARD_SHOWN`, or
 *   `DEVICE_SHUTDOWN`, and reopens on unlock (`SCREEN_INTERACTIVE` / `KEYGUARD_HIDDEN`) ONLY if
 *   the package still has a resumed activity.
 * - Handles duplicate events, out-of-order events, missing pause events (app killed / replaced by
 *   another package or `ACTIVITY_STOPPED`), reboot gaps (even without shutdown event), DST,
 *   timezone shifts, midnight splits, and 0-length intervals.
 * - Multi-window / Picture-in-Picture: counts only while the package is actively resumed; when
 *   another package takes focus (`ACTIVITY_RESUMED`), the previous package interval closes at that
 *   exact timestamp so simultaneous windows are never double-counted.
 * - Open count: merges consecutive foreground intervals of the same package separated by
 *   `<= SESSION_MERGE_GAP_MS` (15 seconds) into one session (summing only active foreground time,
 *   never counting the gap). Longer gaps create a new open.
 */
object AppUsageCalculator {

    const val DAY_RESET_HOUR = 0
    const val SESSION_MERGE_GAP_MS = 15_000L
    private const val DEFAULT_ACTIVITY = "__default__"

    /**
     * Computes local calendar day window `[startMs, endMs]` using `DAY_RESET_HOUR = 0`
     * in the given timezone (DST-safe for 23h and 25h days).
     */
    fun computeLocalDayWindow(
        nowMs: Long,
        daysAgo: Int = 0,
        timeZone: TimeZone = TimeZone.getDefault(),
    ): DayWindow {
        val calStart = Calendar.getInstance(timeZone).apply {
            timeInMillis = nowMs
            // If current hour is before DAY_RESET_HOUR, logical day belongs to previous calendar date.
            if (get(Calendar.HOUR_OF_DAY) < DAY_RESET_HOUR) {
                add(Calendar.DAY_OF_YEAR, -1)
            }
            add(Calendar.DAY_OF_YEAR, -daysAgo.coerceAtLeast(0))
            set(Calendar.HOUR_OF_DAY, DAY_RESET_HOUR)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }
        val dayStartMs = calStart.timeInMillis
        val calEnd = (calStart.clone() as Calendar).apply {
            add(Calendar.DAY_OF_YEAR, 1)
        }
        val isToday = daysAgo == 0
        val dayEndMs = if (isToday) maxOf(nowMs, dayStartMs) else calEnd.timeInMillis
        val dateFormat = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
            this.timeZone = timeZone
        }
        return DayWindow(
            date = dateFormat.format(calStart.time),
            startMs = dayStartMs,
            endMs = dayEndMs,
            isToday = isToday,
        )
    }

    fun calculateDayUsage(
        events: List<SimpleUsageEvent>,
        dayStartMs: Long,
        dayEndMs: Long,
        dateKey: String = "",
        enabledPlatforms: Map<String, Boolean> = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { true },
        closeOpenAtEnd: Boolean = false,
        initialScreenInteractive: Boolean = true,
        collectDebugTrace: Boolean = false,
    ): DayUsageComputation {
        if (dayEndMs <= dayStartMs) {
            return DayUsageComputation(
                record = DailyUsageRecord.empty(dateKey),
                activeSession = null,
                hasAnySystemEventsInDay = false,
            )
        }

        // 1. Deterministic sort & exact duplicate removal
        val sorted = events
            .sortedWith(compareBy<SimpleUsageEvent>({ it.timestampMs }, { tieBreakPriority(it.kind) }))
            .let { list ->
                if (list.size <= 1) list
                else buildList(list.size) {
                    var prev: SimpleUsageEvent? = null
                    for (ev in list) {
                        if (prev != null &&
                            prev.timestampMs == ev.timestampMs &&
                            prev.kind == ev.kind &&
                            prev.packageName == ev.packageName &&
                            prev.className == ev.className
                        ) {
                            continue
                        }
                        add(ev)
                        prev = ev
                    }
                }
            }

        var screenInteractive = initialScreenInteractive
        var keyguardLocked = false
        var activePkg: String? = null
        var activeStartMs = 0L
        var hasAnySystemEventsInDay = false

        // Active resumed activity keys per package (handles overlapping activities in the same package)
        val resumedByPkg = LinkedHashMap<String, MutableSet<String>>()
        val rawIntervalsByPkg = LinkedHashMap<String, MutableList<Pair<Long, Long>>>()
        val debugTrace = if (collectDebugTrace) mutableListOf<String>() else null

        fun isDisplayUsable(): Boolean = screenInteractive && !keyguardLocked

        fun closeActive(endMs: Long, reason: String) {
            val pkg = activePkg ?: return
            if (endMs > activeStartMs) {
                rawIntervalsByPkg.getOrPut(pkg) { mutableListOf() }.add(activeStartMs to endMs)
                debugTrace?.add("interval pkg=$pkg [$activeStartMs..$endMs] dur=${endMs - activeStartMs}ms reason=$reason")
            }
            activePkg = null
            activeStartMs = 0L
        }

        fun reopenIfResumed(atMs: Long, reason: String) {
            if (!isDisplayUsable() || activePkg != null) return
            val candidate = resumedByPkg.entries.lastOrNull { it.value.isNotEmpty() }?.key ?: return
            activePkg = candidate
            activeStartMs = atMs
            debugTrace?.add("reopen pkg=$candidate at=$atMs reason=$reason")
        }

        fun removeActivity(pkg: String, cls: String): Boolean {
            val set = resumedByPkg[pkg] ?: return false
            val key = cls.ifEmpty { DEFAULT_ACTIVITY }
            if (cls.isEmpty()) {
                set.clear()
            } else {
                val removed = set.remove(key)
                if (!removed && set.size == 1 && set.contains(DEFAULT_ACTIVITY)) {
                    set.clear()
                }
            }
            if (set.isEmpty()) {
                resumedByPkg.remove(pkg)
                return true
            }
            return false
        }

        var postDayEventIndex = sorted.size
        for (idx in sorted.indices) {
            val ev = sorted[idx]
            if (ev.timestampMs > dayEndMs) {
                postDayEventIndex = idx
                break
            }
            if (ev.timestampMs >= dayStartMs) {
                hasAnySystemEventsInDay = true
            }

            when (ev.kind) {
                UsageEventKind.ACTIVITY_RESUMED -> {
                    val pkg = ev.packageName.trim()
                    if (pkg.isEmpty()) continue
                    if (activePkg != null && activePkg != pkg) {
                        val prevPkg = activePkg!!
                        closeActive(ev.timestampMs, "switched_to_$pkg")
                        resumedByPkg.remove(prevPkg)
                    } else if (activePkg == null && resumedByPkg.isNotEmpty() && !resumedByPkg.containsKey(pkg)) {
                        // A different package resumed while locked/screen-off; clear stale resumed packages
                        resumedByPkg.clear()
                    }

                    val actKey = ev.className.ifEmpty { DEFAULT_ACTIVITY }
                    resumedByPkg.getOrPut(pkg) { LinkedHashSet() }.add(actKey)

                    if (isDisplayUsable() && activePkg == null) {
                        activePkg = pkg
                        activeStartMs = ev.timestampMs
                    }
                }

                UsageEventKind.ACTIVITY_PAUSED -> {
                    val pkg = ev.packageName.trim()
                    if (pkg.isEmpty()) continue
                    val pkgNowEmpty = removeActivity(pkg, ev.className)
                    if (pkgNowEmpty && activePkg == pkg) {
                        closeActive(ev.timestampMs, "activity_paused")
                    }
                }

                UsageEventKind.ACTIVITY_STOPPED -> {
                    val pkg = ev.packageName.trim()
                    if (pkg.isEmpty()) continue
                    val pkgNowEmpty = removeActivity(pkg, ev.className)
                    if (pkgNowEmpty && activePkg == pkg) {
                        closeActive(ev.timestampMs, "activity_stopped")
                    }
                }

                UsageEventKind.SCREEN_NON_INTERACTIVE -> {
                    if (activePkg != null) {
                        closeActive(ev.timestampMs, "screen_off")
                    }
                    screenInteractive = false
                }

                UsageEventKind.KEYGUARD_SHOWN -> {
                    if (activePkg != null) {
                        closeActive(ev.timestampMs, "keyguard_shown")
                    }
                    keyguardLocked = true
                }

                UsageEventKind.SCREEN_INTERACTIVE -> {
                    screenInteractive = true
                    reopenIfResumed(ev.timestampMs, "screen_on")
                }

                UsageEventKind.KEYGUARD_HIDDEN -> {
                    keyguardLocked = false
                    reopenIfResumed(ev.timestampMs, "keyguard_hidden")
                }

                UsageEventKind.DEVICE_SHUTDOWN -> {
                    if (activePkg != null) {
                        closeActive(ev.timestampMs, "device_shutdown")
                    }
                    resumedByPkg.clear()
                    screenInteractive = false
                    keyguardLocked = false
                }

                UsageEventKind.DEVICE_STARTUP -> {
                    // If an interval was left open without DEVICE_SHUTDOWN (crash/battery pull),
                    // discard the unclosed reboot gap rather than counting offline hours.
                    if (activePkg != null) {
                        debugTrace?.add("discard_reboot_gap pkg=$activePkg start=$activeStartMs startup=${ev.timestampMs}")
                        activePkg = null
                        activeStartMs = 0L
                    }
                    resumedByPkg.clear()
                    screenInteractive = true
                    keyguardLocked = false
                }
            }
        }

        var liveOpenPkg: String? = null
        var liveSegmentStartWallMs = 0L

        if (activePkg != null && isDisplayUsable()) {
            val openPkg = activePkg!!
            val confirmedCrossMidnight = if (!closeOpenAtEnd && postDayEventIndex < sorted.size) {
                val nextEv = sorted[postDayEventIndex]
                nextEv.kind != UsageEventKind.DEVICE_STARTUP
            } else {
                false
            }
            if (closeOpenAtEnd) {
                liveOpenPkg = openPkg
                liveSegmentStartWallMs = maxOf(activeStartMs, dayStartMs)
                closeActive(dayEndMs, "live_now")
            } else if (confirmedCrossMidnight) {
                closeActive(dayEndMs, "midnight_split")
            }
        }

        // 2. Clip intervals to [dayStartMs, dayEndMs], drop 0-length, merge <= 15s session gaps per package
        val statsByPkg = LinkedHashMap<String, PackageComputedStats>()
        for ((pkg, intervals) in rawIntervalsByPkg) {
            val computed = buildMergedPackageStats(intervals, dayStartMs, dayEndMs)
            if (computed.totalTimeMs > 0L || computed.openCount > 0) {
                statsByPkg[pkg] = computed
            }
        }

        // 3. Aggregate canonical platforms & Other Social
        val platformStatsMap = SocialPlatformRegistry.ALL_PLATFORMS.associateWith {
            PlatformDailyStats()
        }.toMutableMap()
        val platformIntervalsByKey = SocialPlatformRegistry.ALL_PLATFORMS.associateWith {
            mutableListOf<Pair<Long, Long>>()
        }

        var otherSocialMs = 0L
        var otherSocialOpens = 0

        for ((pkg, pkgStats) in statsByPkg) {
            val canonical = SocialPlatformRegistry.platformForPackage(pkg)
            if (canonical != null) {
                if (enabledPlatforms[canonical] != false) {
                    // Collect raw clipped intervals for the canonical platform so variants
                    // (e.g., katana + lite, musically + trill) aggregate cleanly without overlap.
                    val rawForPkg = rawIntervalsByPkg[pkg].orEmpty()
                    platformIntervalsByKey[canonical]?.addAll(rawForPkg)
                }
            } else if (SocialPlatformRegistry.isOtherSocialPackage(pkg)) {
                otherSocialMs += pkgStats.totalTimeMs
                otherSocialOpens += pkgStats.openCount
            }
        }

        for (canonical in SocialPlatformRegistry.ALL_PLATFORMS) {
            if (enabledPlatforms[canonical] == false) {
                platformStatsMap[canonical] = PlatformDailyStats()
                continue
            }
            val rawAll = platformIntervalsByKey[canonical].orEmpty()
            if (rawAll.isEmpty()) {
                platformStatsMap[canonical] = PlatformDailyStats()
                continue
            }
            val merged = buildMergedPackageStats(rawAll, dayStartMs, dayEndMs)
            platformStatsMap[canonical] = PlatformDailyStats(
                totalTimeMs = merged.totalTimeMs,
                openCount = merged.openCount,
                longestSessionMs = merged.longestSessionMs,
                sessions = merged.sessions,
            )
        }

        // 3b. Compute exact total phone active usage (merging all foreground intervals so nothing
        // is double-counted, excluding systemui/lockscreen noise) and Other Apps list
        val allForegroundIntervals = mutableListOf<Pair<Long, Long>>()
        val otherAppsList = mutableListOf<OtherAppDailyStat>()

        for ((pkg, rawList) in rawIntervalsByPkg) {
            if (isExcludedFromPhoneUsage(pkg)) continue
            allForegroundIntervals.addAll(rawList)
        }
        val totalPhoneStats = buildMergedPackageStats(allForegroundIntervals, dayStartMs, dayEndMs)

        for ((pkg, pkgStats) in statsByPkg) {
            if (isExcludedFromPhoneUsage(pkg)) continue
            if (SocialPlatformRegistry.platformForPackage(pkg) != null) continue
            if (pkgStats.totalTimeMs <= 0L) continue
            otherAppsList.add(
                OtherAppDailyStat(
                    packageName = pkg,
                    label = pkg,
                    totalTimeMs = pkgStats.totalTimeMs,
                )
            )
        }
        val sortedOtherApps = otherAppsList
            .sortedByDescending { it.totalTimeMs }
            .take(MAX_OTHER_APPS_PER_DAY)

        // 4. Build live active session anchor if the currently foreground app is an enabled social platform
        val activeSession: ActiveSessionSnapshot? = run {
            val fgPkg = liveOpenPkg ?: return@run null
            val canonical = SocialPlatformRegistry.platformForPackage(fgPkg) ?: return@run null
            if (enabledPlatforms[canonical] == false) return@run null
            val platStats = platformStatsMap[canonical] ?: return@run null
            val lastSess = platStats.sessions.lastOrNull()
            val liveSegmentElapsed = (dayEndMs - liveSegmentStartWallMs).coerceAtLeast(0L)
            val priorActive = if (lastSess != null) {
                (lastSess.activeDurationMs - liveSegmentElapsed).coerceAtLeast(0L)
            } else {
                0L
            }
            ActiveSessionSnapshot(
                packageName = fgPkg,
                platform = canonical,
                sessionStartWallMs = lastSess?.startMs ?: liveSegmentStartWallMs,
                priorSessionActiveMs = priorActive,
                segmentStartWallMs = liveSegmentStartWallMs,
                openCountToday = platStats.openCount.coerceAtLeast(1),
            )
        }

        return DayUsageComputation(
            record = DailyUsageRecord(
                date = dateKey,
                platforms = platformStatsMap,
                otherSocialMediaTimeMs = otherSocialMs,
                otherSocialMediaOpenCount = otherSocialOpens,
                totalPhoneTimeMs = totalPhoneStats.totalTimeMs,
                otherApps = sortedOtherApps,
            ),
            activeSession = activeSession,
            hasAnySystemEventsInDay = hasAnySystemEventsInDay,
            debugTrace = debugTrace.orEmpty(),
        )
    }

    private data class PackageComputedStats(
        val totalTimeMs: Long,
        val openCount: Int,
        val longestSessionMs: Long,
        val sessions: List<UsageSessionInterval>,
    )

    private fun buildMergedPackageStats(
        rawIntervals: List<Pair<Long, Long>>,
        dayStartMs: Long,
        dayEndMs: Long,
    ): PackageComputedStats {
        // Clip to [dayStartMs, dayEndMs] and drop 0-length intervals
        val clipped = rawIntervals.mapNotNull { (s, e) ->
            val cs = maxOf(s, dayStartMs)
            val ce = minOf(e, dayEndMs)
            if (ce > cs) cs to ce else null
        }.sortedBy { it.first }

        if (clipped.isEmpty()) {
            return PackageComputedStats(0L, 0, 0L, emptyList())
        }

        // First collapse any overlapping intervals so time is NEVER double-counted
        val nonOverlapping = mutableListOf<Pair<Long, Long>>()
        for ((s, e) in clipped) {
            if (nonOverlapping.isEmpty()) {
                nonOverlapping.add(s to e)
            } else {
                val last = nonOverlapping.last()
                if (s <= last.second) {
                    nonOverlapping[nonOverlapping.lastIndex] = last.first to maxOf(last.second, e)
                } else {
                    nonOverlapping.add(s to e)
                }
            }
        }

        // Group intervals separated by <= SESSION_MERGE_GAP_MS (15s) into one open/session,
        // summing ONLY active foreground duration (gap time is NOT counted).
        val sessions = mutableListOf<UsageSessionInterval>()
        var sessStart = nonOverlapping[0].first
        var sessEnd = nonOverlapping[0].second
        var sessActiveMs = sessEnd - sessStart

        for (i in 1 until nonOverlapping.size) {
            val (nextS, nextE) = nonOverlapping[i]
            val gap = nextS - sessEnd
            if (gap <= SESSION_MERGE_GAP_MS) {
                sessEnd = maxOf(sessEnd, nextE)
                sessActiveMs += (nextE - nextS)
            } else {
                sessions.add(UsageSessionInterval(sessStart, sessEnd, sessActiveMs))
                sessStart = nextS
                sessEnd = nextE
                sessActiveMs = nextE - nextS
            }
        }
        sessions.add(UsageSessionInterval(sessStart, sessEnd, sessActiveMs))

        val totalMs = sessions.sumOf { it.activeDurationMs }
        val longestMs = sessions.maxOfOrNull { it.activeDurationMs } ?: 0L
        return PackageComputedStats(
            totalTimeMs = totalMs,
            openCount = sessions.size,
            longestSessionMs = longestMs,
            sessions = sessions,
        )
    }

    private const val MAX_OTHER_APPS_PER_DAY = 30

    private fun isExcludedFromPhoneUsage(packageName: String): Boolean {
        val pkg = packageName.trim().lowercase(Locale.US)
        if (pkg.isEmpty()) return true
        if (pkg == "com.focentia.app") return false
        return pkg == "com.android.systemui" ||
            pkg == "android" ||
            pkg == "com.android.permissioncontroller" ||
            pkg == "com.google.android.permissioncontroller" ||
            pkg == "com.android.packageinstaller" ||
            pkg == "com.google.android.packageinstaller" ||
            pkg.contains(".launcher") ||
            pkg.endsWith("launcher") ||
            pkg == "com.miui.home" ||
            pkg.contains("setupwizard")
    }

    private fun tieBreakPriority(kind: UsageEventKind): Int = when (kind) {
        UsageEventKind.DEVICE_SHUTDOWN -> 0
        UsageEventKind.DEVICE_STARTUP -> 1
        UsageEventKind.SCREEN_NON_INTERACTIVE -> 2
        UsageEventKind.KEYGUARD_SHOWN -> 3
        UsageEventKind.SCREEN_INTERACTIVE -> 4
        UsageEventKind.KEYGUARD_HIDDEN -> 5
        UsageEventKind.ACTIVITY_RESUMED -> 6
        UsageEventKind.ACTIVITY_PAUSED -> 7
        UsageEventKind.ACTIVITY_STOPPED -> 8
    }
}
