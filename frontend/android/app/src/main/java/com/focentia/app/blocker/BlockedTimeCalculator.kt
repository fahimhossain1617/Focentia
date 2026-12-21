package com.focentia.app.blocker

import java.util.Calendar
import java.util.TimeZone

/**
 * Pure-Kotlin blocked-time duration calculator (read-only analytics; never alters blocking behavior).
 *
 * Definition:
 * - Blocked time of an app in [dayStartMs, effectiveEndMs] = union of:
 *   1) Active/completed Focus-block windows (when focusModeEnabled && pkg in focusApps)
 *   2) Active user-made schedules (handling weekday and overnight windows)
 *   3) Always-block list (from max(dayStartMs, alwaysEnabledAtMs) up to effectiveEndMs)
 * - Subtracting any "Use app for 5 minutes" temporary pass intervals for that app.
 * - Overlapping rules for the same app are merged so no minute is ever counted twice.
 */
object BlockedTimeCalculator {

    data class TimeInterval(
        val startMs: Long,
        val endMs: Long,
    )

    data class FocusBlockWindow(
        val startMs: Long,
        val endMs: Long,
        val apps: Set<String>,
    )

    data class TempPassWindow(
        val packageName: String,
        val startMs: Long,
        val endMs: Long,
    )

    data class ClosedBlockWindow(
        val packageName: String,
        val startMs: Long,
        val endMs: Long,
    )

    data class AppBlockedSummary(
        val packageName: String,
        val blockedMinutes: Int,
        val isLive: Boolean,
    )

    fun computeDayBlockedApps(
        config: BlockerConfig,
        focusWindows: List<FocusBlockWindow>,
        liveFocus: FocusState,
        tempPassWindows: List<TempPassWindow>,
        alwaysEnabledAtByPkg: Map<String, Long>,
        dayStartMs: Long,
        dayEndMs: Long,
        nowMs: Long,
        zone: TimeZone = TimeZone.getDefault(),
        scheduleEnabledAtById: Map<String, Long> = emptyMap(),
        closedBlockWindows: List<ClosedBlockWindow> = emptyList(),
    ): Map<String, AppBlockedSummary> {
        if (dayEndMs <= dayStartMs) return emptyMap()
        val effectiveEndMs = minOf(dayEndMs, nowMs)
        if (effectiveEndMs <= dayStartMs) return emptyMap()

        val intervalsByPkg = LinkedHashMap<String, MutableList<TimeInterval>>()
        val livePkgs = LinkedHashSet<String>()

        fun addInterval(pkg: String, startMs: Long, endMs: Long) {
            val s = maxOf(startMs, dayStartMs)
            val e = minOf(endMs, effectiveEndMs)
            if (e > s) {
                intervalsByPkg.getOrPut(pkg) { mutableListOf() }.add(TimeInterval(s, e))
            }
        }

        // 0. Closed historical windows preserved across earlier config/schedule edits
        for (cw in closedBlockWindows) {
            addInterval(cw.packageName, cw.startMs, cw.endMs)
        }

        if (!config.enabled && intervalsByPkg.isEmpty()) return emptyMap()

        if (config.enabled) {
            // 1. Always-block list
            for (pkg in config.alwaysApps) {
                val enabledAt = alwaysEnabledAtByPkg[pkg] ?: dayStartMs
                addInterval(pkg, maxOf(dayStartMs, enabledAt), effectiveEndMs)
                if (nowMs in dayStartMs..dayEndMs) {
                    livePkgs.add(pkg)
                }
            }

            // 2. Schedules (including overnight windows)
            val calDay = Calendar.getInstance(zone).apply { timeInMillis = dayStartMs }
            val todayIso = BlockEngine.isoWeekday(calDay)
            val yesterdayIso = if (todayIso == 1) 7 else todayIso - 1

            for (schedule in config.schedules) {
                if (!schedule.enabled || schedule.days.isEmpty()) continue
                val apps = if (schedule.useFocusApps) config.focusApps else schedule.apps
                if (apps.isEmpty()) continue
                val schedEnabledAt = scheduleEnabledAtById[schedule.id] ?: 0L

                val startMin = schedule.startMin.coerceIn(0, 1439)
                val endMin = schedule.endMin.coerceIn(0, 1439)
                val schedIntervals = mutableListOf<TimeInterval>()

                if (endMin > startMin) {
                    if (todayIso in schedule.days) {
                        schedIntervals.add(
                            TimeInterval(
                                dayStartMs + startMin * 60_000L,
                                dayStartMs + endMin * 60_000L,
                            )
                        )
                    }
                } else {
                    // Overnight (or full day when start == end)
                    if (yesterdayIso in schedule.days && endMin > 0) {
                        schedIntervals.add(
                            TimeInterval(dayStartMs, dayStartMs + endMin * 60_000L)
                        )
                    }
                    if (todayIso in schedule.days) {
                        schedIntervals.add(
                            TimeInterval(dayStartMs + startMin * 60_000L, dayEndMs)
                        )
                    }
                }

                val scheduleLiveNow = nowMs in dayStartMs..dayEndMs &&
                    BlockEngine.isScheduleActive(schedule, nowMs, zone)

                for (pkg in apps) {
                    for (iv in schedIntervals) {
                        addInterval(pkg, maxOf(iv.startMs, schedEnabledAt), iv.endMs)
                    }
                    if (scheduleLiveNow) {
                        livePkgs.add(pkg)
                    }
                }
            }

            // 3. Focus-block windows (historical + currently live)
            if (config.focusModeEnabled) {
                for (fw in focusWindows) {
                    for (pkg in fw.apps) {
                        addInterval(pkg, fw.startMs, fw.endMs)
                    }
                }
                if (BlockEngine.isFocusLive(liveFocus, nowMs)) {
                    val onBreak = liveFocus.phase == FocusState.PHASE_BREAK
                    if (!onBreak || !config.unblockDuringBreaks) {
                        val liveStart = liveFocus.startedAtMillis
                        val liveEnd = if (liveFocus.endsAtMillis > 0L) {
                            minOf(nowMs, liveFocus.endsAtMillis)
                        } else {
                            minOf(nowMs, liveStart + BlockEngine.STOPWATCH_CAP_MS)
                        }
                        if (liveStart > 0L && liveEnd > liveStart) {
                            for (pkg in config.focusApps) {
                                addInterval(pkg, liveStart, liveEnd)
                                if (nowMs in dayStartMs..dayEndMs) {
                                    livePkgs.add(pkg)
                                }
                            }
                        }
                    }
                }
            }
        }

        // 4. Subtract 5-minute temp passes per package and merge overlaps
        val passesByPkg = tempPassWindows.groupBy { it.packageName }
        val result = LinkedHashMap<String, AppBlockedSummary>()

        for ((pkg, rawIntervals) in intervalsByPkg) {
            val merged = mergeIntervals(rawIntervals)
            val passIntervals = passesByPkg[pkg]
                ?.map { TimeInterval(maxOf(it.startMs, dayStartMs), minOf(it.endMs, effectiveEndMs)) }
                ?.filter { it.endMs > it.startMs }
                .orEmpty()
            val netIntervals = subtractIntervals(merged, passIntervals)
            val totalMs = netIntervals.sumOf { (it.endMs - it.startMs).coerceAtLeast(0L) }
            val mins = (totalMs / 60_000L).toInt()
            if (mins > 0 || pkg in livePkgs) {
                result[pkg] = AppBlockedSummary(
                    packageName = pkg,
                    blockedMinutes = mins,
                    isLive = pkg in livePkgs && passIntervals.none { nowMs in it.startMs..it.endMs },
                )
            }
        }

        return result
    }

    fun mergeIntervals(intervals: List<TimeInterval>): List<TimeInterval> {
        val valid = intervals.filter { it.endMs > it.startMs }.sortedBy { it.startMs }
        if (valid.isEmpty()) return emptyList()
        val out = mutableListOf(valid[0])
        for (i in 1 until valid.size) {
            val cur = valid[i]
            val last = out.last()
            if (cur.startMs <= last.endMs) {
                out[out.lastIndex] = TimeInterval(last.startMs, maxOf(last.endMs, cur.endMs))
            } else {
                out.add(cur)
            }
        }
        return out
    }

    fun subtractIntervals(
        base: List<TimeInterval>,
        subtractions: List<TimeInterval>,
    ): List<TimeInterval> {
        var current = mergeIntervals(base)
        val subs = mergeIntervals(subtractions)
        if (current.isEmpty() || subs.isEmpty()) return current
        for (sub in subs) {
            val next = mutableListOf<TimeInterval>()
            for (iv in current) {
                if (sub.endMs <= iv.startMs || sub.startMs >= iv.endMs) {
                    next.add(iv)
                } else {
                    if (sub.startMs > iv.startMs) next.add(TimeInterval(iv.startMs, sub.startMs))
                    if (sub.endMs < iv.endMs) next.add(TimeInterval(sub.endMs, iv.endMs))
                }
            }
            current = next
        }
        return current
    }
}
