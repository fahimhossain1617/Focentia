package com.focentia.app.blocker

import java.util.Calendar
import java.util.TimeZone

/**
 * Pure, unit-testable evaluation logic for Focentia's Distraction Blocker.
 *
 * Uses `java.util.Calendar` + `java.util.TimeZone` instead of `java.time.ZonedDateTime`
 * because minSdkVersion is 24 (API < 26) and we avoid adding core library desugaring dependencies.
 */
object BlockEvaluator {

    const val DEFAULT_OWN_PACKAGE = "com.focentia.app"
    const val SYSTEM_UI_PACKAGE = "com.android.systemui"

    data class LocalClockPoint(
        val epochMs: Long,
        /** 0 = Sunday ... 6 = Saturday */
        val dayOfWeekSun0: Int,
        /** Minutes from local midnight (0..1439) */
        val minuteOfDay: Int,
    )

    fun clockPointFromEpoch(
        epochMs: Long,
        timeZone: TimeZone = TimeZone.getDefault(),
    ): LocalClockPoint {
        val cal = Calendar.getInstance(timeZone).apply {
            timeInMillis = epochMs
        }
        val dayOfWeekSun0 = cal.get(Calendar.DAY_OF_WEEK) - Calendar.SUNDAY
        val minuteOfDay = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
        return LocalClockPoint(
            epochMs = epochMs,
            dayOfWeekSun0 = dayOfWeekSun0,
            minuteOfDay = minuteOfDay,
        )
    }

    fun isScheduleActiveAt(schedule: BlockSchedule, now: LocalClockPoint): Boolean {
        if (!schedule.enabled || schedule.days.isEmpty()) return false

        return if (schedule.startMin < schedule.endMin) {
            (now.dayOfWeekSun0 in schedule.days) &&
                now.minuteOfDay >= schedule.startMin &&
                now.minuteOfDay < schedule.endMin
        } else {
            // Midnight-crossing window (endMin <= startMin):
            // Evening tail belongs to `today` in `days`; post-midnight tail belongs to `prevDay` in `days`.
            val prevDay = (now.dayOfWeekSun0 + 6) % 7
            val inTodayTail = (now.dayOfWeekSun0 in schedule.days) && (now.minuteOfDay >= schedule.startMin)
            val inPrevDayOverflow = (prevDay in schedule.days) && (now.minuteOfDay < schedule.endMin)
            inTodayTail || inPrevDayOverflow
        }
    }

    fun isSessionActive(cfg: BlockConfig, nowEpochMs: Long): Boolean {
        if (!cfg.blockDuringFocusSession || !cfg.session.active) return false
        val endsAt = cfg.session.endsAtEpochMs
        return endsAt == null || nowEpochMs < endsAt
    }

    fun isAnyScheduleActive(
        cfg: BlockConfig,
        nowEpochMs: Long,
        timeZone: TimeZone = TimeZone.getDefault(),
    ): Boolean {
        val now = clockPointFromEpoch(nowEpochMs, timeZone)
        return cfg.schedules.any { isScheduleActiveAt(it, now) }
    }

    /**
     * Returns true when blocking is armed (either active now or scheduled to become active).
     * Used to manage KeepAliveForegroundService lifecycle.
     */
    fun isAnyRuleArmed(cfg: BlockConfig, nowEpochMs: Long): Boolean {
        if (!cfg.enabled || cfg.blockedPackages.isEmpty()) return false
        if (cfg.alwaysOn) return true
        if (isSessionActive(cfg, nowEpochMs)) return true
        return cfg.schedules.any { it.enabled && it.days.isNotEmpty() }
    }

    fun shouldBlock(
        pkg: String,
        nowEpochMs: Long,
        cfg: BlockConfig,
        passes: Map<String, Long>,
        timeZone: TimeZone = TimeZone.getDefault(),
        ownPackage: String = DEFAULT_OWN_PACKAGE,
        systemSafePackages: Set<String> = emptySet(),
    ): BlockDecision {
        val now = clockPointFromEpoch(nowEpochMs, timeZone)
        return shouldBlock(
            pkg = pkg,
            now = now,
            cfg = cfg,
            passes = passes,
            ownPackage = ownPackage,
            systemSafePackages = systemSafePackages,
        )
    }

    fun shouldBlock(
        pkg: String,
        now: LocalClockPoint,
        cfg: BlockConfig,
        passes: Map<String, Long>,
        ownPackage: String = DEFAULT_OWN_PACKAGE,
        systemSafePackages: Set<String> = emptySet(),
    ): BlockDecision {
        // 1. Disabled or package not in blocked set -> ALLOW
        if (!cfg.enabled || pkg.isBlank() || pkg !in cfg.blockedPackages) {
            return BlockDecision.Allow
        }

        // 2. Never block Focentia, system UI, or safe system apps (launcher/phone/dialer/SMS/IME)
        if (pkg == ownPackage || pkg == SYSTEM_UI_PACKAGE || pkg in systemSafePackages) {
            return BlockDecision.Allow
        }

        // 3. Determine active blocking reasons
        val sessionActive = isSessionActive(cfg, now.epochMs)
        val alwaysOn = cfg.alwaysOn
        val scheduleActive = cfg.schedules.any { isScheduleActiveAt(it, now) }

        // 4. If no rule is active right now -> ALLOW
        if (!sessionActive && !alwaysOn && !scheduleActive) {
            return BlockDecision.Allow
        }

        // 5. Focus session takes priority and never honors temporary passes or unlock delay
        if (sessionActive) {
            return BlockDecision.Block(reason = BlockReason.SESSION, canUnlock = false)
        }

        // 6. Always-on / Scheduled block: honor active temporary pass unless expired
        val passExpiry = passes[pkg] ?: 0L
        if (passExpiry > now.epochMs) {
            return BlockDecision.Allow
        }

        return BlockDecision.Block(
            reason = BlockReason.ALWAYS_OR_SCHEDULE,
            canUnlock = !cfg.unlock.strict,
        )
    }

    /**
     * Computes the earliest future timestamp (> nowEpochMs) at which either:
     * - the active countdown session ends, or
     * - any enabled schedule starts or ends.
     * Returns null if no boundary exists.
     */
    fun computeNextBoundaryEpochMs(
        nowEpochMs: Long,
        timeZone: TimeZone,
        cfg: BlockConfig,
    ): Long? {
        if (!cfg.enabled || cfg.blockedPackages.isEmpty()) return null

        val candidates = mutableListOf<Long>()

        if (isSessionActive(cfg, nowEpochMs)) {
            val endsAt = cfg.session.endsAtEpochMs
            if (endsAt != null && endsAt > nowEpochMs) {
                candidates.add(endsAt)
            }
        }

        val enabledSchedules = cfg.schedules.filter { it.enabled && it.days.isNotEmpty() }
        if (enabledSchedules.isNotEmpty()) {
            val midnightToday = Calendar.getInstance(timeZone).apply {
                timeInMillis = nowEpochMs
                set(Calendar.HOUR_OF_DAY, 0)
                set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }

            // Iterate dayOffset -1..7 so yesterday's midnight-crossing window end today is captured,
            // plus up to a full 7-day cycle ahead.
            for (dayOffset in -1..7) {
                val dayStartCal = (midnightToday.clone() as Calendar).apply {
                    add(Calendar.DAY_OF_YEAR, dayOffset)
                }
                val daySun0 = dayStartCal.get(Calendar.DAY_OF_WEEK) - Calendar.SUNDAY

                for (schedule in enabledSchedules) {
                    if (daySun0 !in schedule.days) continue

                    val startEpoch = epochAtMinute(dayStartCal, schedule.startMin)
                    if (startEpoch > nowEpochMs) {
                        candidates.add(startEpoch)
                    }

                    val endEpoch = if (schedule.startMin < schedule.endMin) {
                        epochAtMinute(dayStartCal, schedule.endMin)
                    } else {
                        val nextDayCal = (dayStartCal.clone() as Calendar).apply {
                            add(Calendar.DAY_OF_YEAR, 1)
                        }
                        epochAtMinute(nextDayCal, schedule.endMin)
                    }
                    if (endEpoch > nowEpochMs) {
                        candidates.add(endEpoch)
                    }
                }
            }
        }

        return candidates.minOrNull()
    }

    private fun epochAtMinute(dayMidnight: Calendar, minuteOfDay: Int): Long {
        val cal = dayMidnight.clone() as Calendar
        cal.set(Calendar.HOUR_OF_DAY, minuteOfDay / 60)
        cal.set(Calendar.MINUTE, minuteOfDay % 60)
        cal.set(Calendar.SECOND, 0)
        cal.set(Calendar.MILLISECOND, 0)
        return cal.timeInMillis
    }
}
