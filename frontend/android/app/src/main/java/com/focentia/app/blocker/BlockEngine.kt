package com.focentia.app.blocker

import java.util.Calendar
import java.util.TimeZone

/*
 * Pure-Kotlin Distraction Blocker decision engine.
 *
 * NO Android dependencies on purpose: everything here is covered by JVM unit tests
 * (see BlockEngineTest). Time math uses java.util.Calendar + TimeZone (DST-safe, works on
 * minSdk 24 without core-library desugaring). "now" is always passed in by the caller and
 * never cached, so clock / time-zone changes are picked up on the very next event.
 */

/** Weekdays use ISO numbering: 1 = Monday ... 7 = Sunday. */
val ALL_DAYS: Set<Int> = setOf(1, 2, 3, 4, 5, 6, 7)

data class BlockSchedule(
    val id: String,
    val name: String = "",
    val enabled: Boolean = true,
    val days: Set<Int> = ALL_DAYS,
    /** Minutes from local midnight, 0..1439. */
    val startMin: Int,
    /** Minutes from local midnight, 0..1439. endMin <= startMin means the window crosses midnight. */
    val endMin: Int,
    val apps: Set<String> = emptySet(),
    /** When true the schedule blocks the Focus app list (kept in sync automatically). */
    val useFocusApps: Boolean = true,
)

/** Optional colour tokens synced from the web app theme so native screens match it. */
data class BlockTheme(
    val background: String? = null,
    val foreground: String? = null,
    val muted: String? = null,
    val primary: String? = null,
    val onPrimary: String? = null,
)

data class BlockerConfig(
    /** Master switch. */
    val enabled: Boolean = false,
    /** Mode A toggle ("Start Focus চাপলে ব্লক হবে"). */
    val focusModeEnabled: Boolean = true,
    /** Mode A app list. */
    val focusApps: Set<String> = emptySet(),
    /** Mode C app list. */
    val alwaysApps: Set<String> = emptySet(),
    /** Mode B. */
    val schedules: List<BlockSchedule> = emptyList(),
    val unblockDuringBreaks: Boolean = false,
    val strictMode: Boolean = false,
    val language: String = "en",
    val theme: BlockTheme? = null,
)

data class FocusState(
    val active: Boolean = false,
    /** "focus" | "break" */
    val phase: String = PHASE_FOCUS,
    /** 0 = stopwatch (no planned end). */
    val endsAtMillis: Long = 0L,
    val startedAtMillis: Long = 0L,
) {
    companion object {
        const val PHASE_FOCUS = "focus"
        const val PHASE_BREAK = "break"
    }
}

enum class BlockReason { ALWAYS, SCHEDULE, FOCUS }

data class BlockDecision(
    val blocked: Boolean,
    val reason: BlockReason? = null,
    /** Set when reason == SCHEDULE. */
    val schedule: BlockSchedule? = null,
    /** Set when reason == FOCUS and the session has a planned end. */
    val focusEndsAtMillis: Long = 0L,
    /** Short machine-readable note for logcat (never contains personal data). */
    val note: String = "",
) {
    companion object {
        fun allow(note: String) = BlockDecision(blocked = false, note = note)
    }
}

class BlockEngine(
    private val config: BlockerConfig,
    private val focus: FocusState,
    private val safePackages: Set<String> = emptySet(),
    private val ownPackage: String = "",
    private val tempPassPackages: Set<String> = emptySet(),
) {

    fun isBlocked(pkg: String, nowMillis: Long, zone: TimeZone): BlockDecision {
        if (pkg.isBlank()) return BlockDecision.allow("blank")
        if (!config.enabled) return BlockDecision.allow("master_off")
        if (pkg == ownPackage) return BlockDecision.allow("own_package")
        if (pkg in safePackages) return BlockDecision.allow("safe_list")
        if (!config.strictMode && pkg in tempPassPackages) return BlockDecision.allow("temp_pass")

        // Priority: ALWAYS > SCHEDULE > FOCUS, so that "end focus" on the block screen is only
        // offered when ending focus would actually unblock the app.
        if (pkg in config.alwaysApps) {
            // Deliberate, counted 5-minute pass is allowed for Always Block even when Strict Mode is on.
            if (pkg in tempPassPackages) {
                return BlockDecision.allow("always_temp_pass")
            }
            return BlockDecision(blocked = true, reason = BlockReason.ALWAYS, note = "always")
        }

        for (schedule in config.schedules) {
            if (!schedule.enabled) continue
            val apps = if (schedule.useFocusApps) config.focusApps else schedule.apps
            if (pkg !in apps) continue
            if (isScheduleActive(schedule, nowMillis, zone)) {
                return BlockDecision(
                    blocked = true,
                    reason = BlockReason.SCHEDULE,
                    schedule = schedule,
                    note = "schedule",
                )
            }
        }

        if (config.focusModeEnabled && pkg in config.focusApps && isFocusLive(focus, nowMillis)) {
            val onBreak = focus.phase == FocusState.PHASE_BREAK
            if (!onBreak || !config.unblockDuringBreaks) {
                return BlockDecision(
                    blocked = true,
                    reason = BlockReason.FOCUS,
                    focusEndsAtMillis = focus.endsAtMillis,
                    note = if (onBreak) "focus_break" else "focus",
                )
            }
            return BlockDecision.allow("break_unblocked")
        }

        return BlockDecision.allow("no_rule")
    }

    /** True when pkg appears in any list — used to decide whether periodic re-checks are useful. */
    fun isCandidate(pkg: String): Boolean {
        if (!config.enabled) return false
        if (pkg in config.alwaysApps || pkg in config.focusApps) return true
        return config.schedules.any { it.enabled && !it.useFocusApps && pkg in it.apps }
    }

    companion object {
        /** A stopwatch session that is never stopped explicitly expires after 8 hours. */
        const val STOPWATCH_CAP_MS: Long = 8L * 60L * 60L * 1000L

        fun isFocusLive(focus: FocusState, nowMillis: Long): Boolean {
            if (!focus.active) return false
            if (focus.endsAtMillis > 0L) return nowMillis < focus.endsAtMillis
            // Stopwatch: safety cap so a user can never get stuck.
            val started = focus.startedAtMillis
            if (started <= 0L) return false
            return nowMillis - started < STOPWATCH_CAP_MS
        }

        /** ISO weekday (1 = Mon .. 7 = Sun) of the given Calendar. */
        fun isoWeekday(cal: Calendar): Int {
            val dow = cal.get(Calendar.DAY_OF_WEEK) // SUNDAY = 1 .. SATURDAY = 7
            return ((dow + 5) % 7) + 1
        }

        fun isScheduleActive(schedule: BlockSchedule, nowMillis: Long, zone: TimeZone): Boolean {
            if (schedule.days.isEmpty()) return false
            val start = schedule.startMin.coerceIn(0, 1439)
            val end = schedule.endMin.coerceIn(0, 1439)

            val cal = Calendar.getInstance(zone).apply { timeInMillis = nowMillis }
            val nowMin = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
            val today = isoWeekday(cal)
            val yesterday = if (today == 1) 7 else today - 1

            return if (end > start) {
                today in schedule.days && nowMin >= start && nowMin < end
            } else {
                // Overnight (or full-day when start == end): evening part belongs to the
                // start day, the early-morning part belongs to the previous day.
                (today in schedule.days && nowMin >= start) ||
                    (yesterday in schedule.days && nowMin < end)
            }
        }
    }
}
