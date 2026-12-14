package com.focentia.app.notch

import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

data class ComputedTimerSnapshot(
    val active: Boolean,
    val running: Boolean,
    val isCountdown: Boolean,
    val remainingMs: Long,
    val elapsedMs: Long,
    val durationMs: Long,
    val progressFraction: Float,
    val completedNow: Boolean,
)

/**
 * Pure Kotlin math and policy engines for Focentia Notch.
 * Zero Android dependencies so every clock, queue, and timeout invariant is JVM-unit-tested.
 */
object NotchTimerMath {

    private val BN_DIGITS = charArrayOf('০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯')

    fun toBanglaDigits(input: String): String {
        val sb = StringBuilder(input.length)
        for (ch in input) {
            if (ch in '0'..'9') sb.append(BN_DIGITS[ch - '0']) else sb.append(ch)
        }
        return sb.toString()
    }

    fun localizeDigits(input: String, isBn: Boolean): String =
        if (isBn) toBanglaDigits(input) else input

    /**
     * Computes live clock-based elapsed/remaining time without counting ticks.
     * Works identically for Focus countdown, Break countdown, Timer countdown, and Stopwatch.
     */
    fun compute(state: NotchFocusState, nowWallMs: Long): ComputedTimerSnapshot {
        if (state.mode == NotchFocusState.MODE_IDLE || state.startedAtWallMs <= 0L) {
            return ComputedTimerSnapshot(
                active = false,
                running = false,
                isCountdown = true,
                remainingMs = state.durationMs.coerceAtLeast(0L),
                elapsedMs = 0L,
                durationMs = state.durationMs.coerceAtLeast(0L),
                progressFraction = 0f,
                completedNow = false,
            )
        }

        val effectiveNow = if (state.running) {
            nowWallMs.coerceAtLeast(state.startedAtWallMs)
        } else {
            val pausedAt = if (state.pausedAtWallMs > 0L) state.pausedAtWallMs else nowWallMs
            pausedAt.coerceAtLeast(state.startedAtWallMs)
        }

        val elapsedRaw = (effectiveNow - state.startedAtWallMs - state.accumulatedPausedMs).coerceAtLeast(0L)
        val isStopwatch = state.mode == NotchFocusState.MODE_TIMER_STOPWATCH

        if (isStopwatch) {
            return ComputedTimerSnapshot(
                active = true,
                running = state.running,
                isCountdown = false,
                remainingMs = 0L,
                elapsedMs = elapsedRaw,
                durationMs = 0L,
                progressFraction = 0f,
                completedNow = false,
            )
        }

        val duration = state.durationMs.coerceAtLeast(1000L)
        val clampedElapsed = elapsedRaw.coerceAtMost(duration)
        val remaining = (duration - clampedElapsed).coerceAtLeast(0L)
        val progress = (clampedElapsed.toFloat() / duration.toFloat()).coerceIn(0f, 1f)
        val completedNow = state.running && remaining == 0L

        return ComputedTimerSnapshot(
            active = true,
            running = state.running && !completedNow,
            isCountdown = true,
            remainingMs = remaining,
            elapsedMs = clampedElapsed,
            durationMs = duration,
            progressFraction = progress,
            completedNow = completedNow,
        )
    }

    fun startNew(
        mode: String,
        durationMs: Long,
        taskTitle: String,
        sessionId: String,
        nowWallMs: Long,
    ): NotchFocusState {
        val safeDur = if (mode == NotchFocusState.MODE_TIMER_STOPWATCH) 0L else durationMs.coerceAtLeast(1000L)
        val endsAt = if (safeDur > 0L) nowWallMs + safeDur else 0L
        return NotchFocusState(
            mode = mode,
            running = true,
            durationMs = safeDur,
            startedAtWallMs = nowWallMs,
            accumulatedPausedMs = 0L,
            pausedAtWallMs = 0L,
            endsAtWallMs = endsAt,
            taskTitle = taskTitle.trim(),
            sessionId = sessionId.trim(),
            updatedAtWallMs = nowWallMs,
        )
    }

    fun pause(state: NotchFocusState, nowWallMs: Long): NotchFocusState {
        if (!state.running || state.mode == NotchFocusState.MODE_IDLE) return state
        return state.copy(
            running = false,
            pausedAtWallMs = nowWallMs.coerceAtLeast(state.startedAtWallMs),
            endsAtWallMs = 0L,
            updatedAtWallMs = nowWallMs,
        )
    }

    fun resume(state: NotchFocusState, nowWallMs: Long): NotchFocusState {
        if (state.running || state.mode == NotchFocusState.MODE_IDLE) return state
        val pausedDelta = if (state.pausedAtWallMs > 0L) {
            (nowWallMs - state.pausedAtWallMs).coerceAtLeast(0L)
        } else {
            0L
        }
        val newAccPaused = state.accumulatedPausedMs + pausedDelta
        val newEndsAt = if (state.mode == NotchFocusState.MODE_TIMER_STOPWATCH || state.durationMs <= 0L) {
            0L
        } else {
            state.startedAtWallMs + state.durationMs + newAccPaused
        }
        return state.copy(
            running = true,
            accumulatedPausedMs = newAccPaused,
            pausedAtWallMs = 0L,
            endsAtWallMs = newEndsAt,
            updatedAtWallMs = nowWallMs,
        )
    }

    fun formatCompactTime(ms: Long, roundUpSeconds: Boolean, isBn: Boolean = false): String {
        val totalSec = if (roundUpSeconds) {
            ((ms + 999L) / 1000L).coerceAtLeast(0L)
        } else {
            (ms / 1000L).coerceAtLeast(0L)
        }
        val hours = totalSec / 3600L
        val mins = (totalSec % 3600L) / 60L
        val secs = totalSec % 60L
        val raw = if (hours > 0L) {
            String.format(Locale.US, "%d:%02d:%02d", hours, mins, secs)
        } else {
            String.format(Locale.US, "%02d:%02d", mins, secs)
        }
        return localizeDigits(raw, isBn)
    }

    fun formatHhMmSs(ms: Long, roundUpSeconds: Boolean): String {
        val totalSec = if (roundUpSeconds) {
            ((ms + 999L) / 1000L).coerceAtLeast(0L)
        } else {
            (ms / 1000L).coerceAtLeast(0L)
        }
        val hours = (totalSec / 3600L).coerceAtMost(99L)
        val mins = (totalSec % 3600L) / 60L
        val secs = totalSec % 60L
        return String.format(Locale.US, "%02d:%02d:%02d", hours, mins, secs)
    }

    fun format12HourTime(hhmm: String, isBn: Boolean): String {
        val trimmed = hhmm.trim()
        if (trimmed.isEmpty()) return ""
        val parts = trimmed.split(":")
        if (parts.size < 2) return trimmed
        val h24 = parts[0].toIntOrNull() ?: return trimmed
        val min = parts[1].toIntOrNull() ?: return trimmed
        if (h24 !in 0..23 || min !in 0..59) return trimmed
        val h12 = if (h24 % 12 == 0) 12 else h24 % 12
        val mStr = String.format(Locale.US, "%02d", min)
        return if (isBn) {
            val period = when {
                h24 in 4..11 -> "সকাল"
                h24 in 12..15 -> "দুপুর"
                h24 in 16..18 -> "বিকাল"
                else -> "রাত"
            }
            "$period ${toBanglaDigits("$h12:$mStr")}"
        } else {
            val period = if (h24 >= 12) "PM" else "AM"
            "$h12:$mStr $period"
        }
    }

    fun todayDateString(nowWallMs: Long, zone: TimeZone = TimeZone.getDefault()): String {
        val cal = Calendar.getInstance(zone).apply { timeInMillis = nowWallMs }
        return String.format(
            Locale.US,
            "%04d-%02d-%02d",
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH)
        )
    }

    fun isTaskOverdue(task: NotchTaskItem, nowWallMs: Long, zone: TimeZone = TimeZone.getDefault()): Boolean {
        if (task.completed) return false
        val today = todayDateString(nowWallMs, zone)
        if (task.date.isNotEmpty() && task.date < today) return true
        if (task.date.isNotEmpty() && task.date > today) return false
        val t = task.time.trim()
        if (t.isEmpty()) return false
        val parts = t.split(":")
        val h = parts.getOrNull(0)?.toIntOrNull() ?: return false
        val m = parts.getOrNull(1)?.toIntOrNull() ?: return false
        val cal = Calendar.getInstance(zone).apply { timeInMillis = nowWallMs }
        val nowMin = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
        return nowMin > (h * 60 + m)
    }

    fun isLateNight(nowWallMs: Long, zone: TimeZone = TimeZone.getDefault()): Boolean {
        val cal = Calendar.getInstance(zone).apply { timeInMillis = nowWallMs }
        val hour = cal.get(Calendar.HOUR_OF_DAY)
        return hour >= 23 || hour < 5
    }

    fun formatHomeClock(nowWallMs: Long, isBn: Boolean, zone: TimeZone = TimeZone.getDefault()): Pair<String, String> {
        val cal = Calendar.getInstance(zone).apply { timeInMillis = nowWallMs }
        val h24 = cal.get(Calendar.HOUR_OF_DAY)
        val min = cal.get(Calendar.MINUTE)
        val h12 = if (h24 % 12 == 0) 12 else h24 % 12
        val digits = String.format(Locale.US, "%d:%02d", h12, min)
        val period = if (isBn) {
            when {
                h24 in 4..11 -> "সকাল"
                h24 in 12..15 -> "দুপুর"
                h24 in 16..18 -> "বিকাল"
                else -> "রাত"
            }
        } else {
            if (h24 >= 12) "PM" else "AM"
        }
        return localizeDigits(digits, isBn) to period
    }

    fun formatHomeDate(nowWallMs: Long, isBn: Boolean, zone: TimeZone = TimeZone.getDefault()): String {
        val cal = Calendar.getInstance(zone).apply { timeInMillis = nowWallMs }
        val dow = cal.get(Calendar.DAY_OF_WEEK)
        val dom = cal.get(Calendar.DAY_OF_MONTH)
        val month = cal.get(Calendar.MONTH)
        return if (isBn) {
            val days = arrayOf("", "রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার", "শুক্রবার", "শনিবার")
            val months = arrayOf(
                "জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন",
                "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"
            )
            "${days[dow]}, ${toBanglaDigits(dom.toString())} ${months[month]}"
        } else {
            val days = arrayOf("", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")
            val months = arrayOf(
                "Jan", "Feb", "Mar", "Apr", "May", "Jun",
                "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
            )
            "${days[dow]}, ${months[month]} $dom"
        }
    }

    fun formatDayPeriod(nowWallMs: Long, isBn: Boolean, zone: TimeZone = TimeZone.getDefault()): String {
        val cal = Calendar.getInstance(zone).apply { timeInMillis = nowWallMs }
        val h = cal.get(Calendar.HOUR_OF_DAY)
        return if (isBn) {
            when (h) {
                in 5..11 -> "সকাল"
                in 12..15 -> "দুপুর"
                in 16..18 -> "বিকাল"
                in 19..20 -> "সন্ধ্যা"
                else -> "রাত"
            }
        } else {
            when (h) {
                in 5..11 -> "Morning"
                in 12..16 -> "Afternoon"
                in 17..20 -> "Evening"
                else -> "Night"
            }
        }
    }

    fun formatDurationChip(minutes: Int, isBn: Boolean): String {
        val safe = minutes.coerceAtLeast(1)
        val h = safe / 60
        val m = safe % 60
        return if (isBn) {
            when {
                h > 0 && m > 0 -> "${toBanglaDigits(h.toString())}ঘ ${toBanglaDigits(m.toString())}মি"
                h > 0 -> "${toBanglaDigits(h.toString())}ঘ"
                else -> "${toBanglaDigits(m.toString())} মি"
            }
        } else {
            when {
                h > 0 && m > 0 -> "${h}h ${m}m"
                h > 0 -> "${h}h"
                else -> "${m}m"
            }
        }
    }
}

/**
 * Pure Kotlin queue engine ensuring:
 * 1) No duplicate actionIds.
 * 2) Last-write-wins collapse for repeated toggles on the same taskId.
 * 3) Optimistic inclusion of pending `add_task` items without duplicates.
 * 4) Stable chronological ordering by clientTsMs.
 */
object NotchActionQueueEngine {

    fun enqueue(existing: List<NotchActionItem>, incoming: NotchActionItem): List<NotchActionItem> {
        if (existing.any { it.actionId == incoming.actionId }) {
            return existing
        }
        val filtered = if (incoming.type == "tick_task" && incoming.taskId != 0L) {
            existing.filterNot {
                it.type == "tick_task" &&
                    it.taskId == incoming.taskId &&
                    it.clientTsMs <= incoming.clientTsMs
            }
        } else if (incoming.type == "add_task" && incoming.taskId != 0L) {
            existing.filterNot { it.type == "add_task" && it.taskId == incoming.taskId }
        } else {
            existing
        }
        return (filtered + incoming).sortedBy { it.clientTsMs }
    }

    fun applySnapshotWithPendingActions(
        snapshotTasks: List<NotchTaskItem>,
        pendingActions: List<NotchActionItem>,
    ): List<NotchTaskItem> {
        if (pendingActions.isEmpty()) return snapshotTasks

        val merged = snapshotTasks.toMutableList()
        val existingIds = HashSet<Long>(snapshotTasks.size)
        for (t in snapshotTasks) existingIds.add(t.id)

        // Append pending add_task items that have not yet round-tripped from the app
        for (action in pendingActions) {
            if (action.type == "add_task" && action.taskId != 0L && action.taskTitle.isNotBlank()) {
                if (existingIds.add(action.taskId)) {
                    merged.add(
                        NotchTaskItem(
                            id = action.taskId,
                            title = action.taskTitle.trim(),
                            time = action.taskTime.trim(),
                            date = action.taskDate.trim(),
                            completed = false,
                            updatedAtMs = action.clientTsMs,
                        )
                    )
                }
            }
        }

        val latestTickByTask = HashMap<Long, NotchActionItem>()
        for (action in pendingActions) {
            if (action.type == "tick_task" && action.taskId != 0L) {
                val prev = latestTickByTask[action.taskId]
                if (prev == null || action.clientTsMs >= prev.clientTsMs) {
                    latestTickByTask[action.taskId] = action
                }
            }
        }
        return merged.map { task ->
            val pending = latestTickByTask[task.id]
            if (pending != null && pending.clientTsMs >= task.updatedAtMs) {
                task.copy(completed = pending.completed, updatedAtMs = pending.clientTsMs)
            } else {
                task
            }
        }
    }

    /**
     * Merges today's focus/timer history snapshot with queued focus_done / timer_done actions,
     * deduplicated by sessionId, sorted latest-first.
     */
    fun mergeHistoryWithPendingActions(
        snapshotItems: List<NotchHistoryItem>,
        pendingActions: List<NotchActionItem>,
        todayStr: String,
    ): List<NotchHistoryItem> {
        val merged = snapshotItems.toMutableList()
        val seenIds = HashSet<String>(snapshotItems.size)
        for (item in snapshotItems) seenIds.add(item.id)

        for (action in pendingActions) {
            if (action.type == "focus_done" || action.type == "timer_done") {
                val sid = action.sessionId.ifBlank { action.actionId }
                if (seenIds.add(sid)) {
                    merged.add(
                        NotchHistoryItem(
                            id = sid,
                            sessionType = if (action.type == "timer_done") "timer" else "focus",
                            taskName = action.taskTitle.trim(),
                            durationMinutes = action.durationMinutes.coerceAtLeast(
                                ((action.elapsedSeconds + 30L) / 60L).toInt()
                            ),
                            elapsedSeconds = action.elapsedSeconds,
                            completedAtMs = action.clientTsMs,
                            date = todayStr,
                        )
                    )
                }
            }
        }
        return merged.sortedByDescending { it.completedAtMs }
    }
}
