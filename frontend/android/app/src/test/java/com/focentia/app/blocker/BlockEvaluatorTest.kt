package com.focentia.app.blocker

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

class BlockEvaluatorTest {

    private val tzDhaka: TimeZone = TimeZone.getTimeZone("Asia/Dhaka")
    private val ig = "com.instagram.android"
    private val fb = "com.facebook.katana"

    private fun epochDhaka(
        year: Int,
        monthZeroBased: Int,
        dayOfMonth: Int,
        hour: Int,
        minute: Int,
    ): Long {
        val cal = Calendar.getInstance(tzDhaka).apply {
            set(year, monthZeroBased, dayOfMonth, hour, minute, 0)
            set(Calendar.MILLISECOND, 0)
        }
        return cal.timeInMillis
    }

    @Test
    fun disabledConfigAllowsBlockedPackage() {
        val now = epochDhaka(2026, Calendar.DECEMBER, 7, 10, 0)
        val cfg = BlockConfig(
            enabled = false,
            alwaysOn = true,
            blockedPackages = setOf(ig),
        )
        val decision = BlockEvaluator.shouldBlock(ig, now, cfg, emptyMap(), tzDhaka)
        assertEquals(BlockDecision.Allow, decision)
    }

    @Test
    fun ownPackageAndSafePackagesAreNeverBlocked() {
        val now = epochDhaka(2026, Calendar.DECEMBER, 7, 10, 0)
        val cfg = BlockConfig(
            enabled = true,
            alwaysOn = true,
            blockedPackages = setOf("com.focentia.app", "com.android.systemui", "com.android.dialer", ig),
        )
        assertEquals(
            BlockDecision.Allow,
            BlockEvaluator.shouldBlock("com.focentia.app", now, cfg, emptyMap(), tzDhaka)
        )
        assertEquals(
            BlockDecision.Allow,
            BlockEvaluator.shouldBlock("com.android.systemui", now, cfg, emptyMap(), tzDhaka)
        )
        assertEquals(
            BlockDecision.Allow,
            BlockEvaluator.shouldBlock(
                "com.android.dialer",
                now,
                cfg,
                emptyMap(),
                tzDhaka,
                systemSafePackages = setOf("com.android.dialer")
            )
        )
        assertTrue(
            BlockEvaluator.shouldBlock(ig, now, cfg, emptyMap(), tzDhaka) is BlockDecision.Block
        )
    }

    @Test
    fun normalWindowBlocksInsideAndAllowsOutside() {
        // 08:00 to 21:00 every day
        val schedule = BlockSchedule(
            id = "study",
            days = listOf(0, 1, 2, 3, 4, 5, 6),
            startMin = 8 * 60,
            endMin = 21 * 60,
            enabled = true,
        )
        val cfg = BlockConfig(
            enabled = true,
            blockedPackages = setOf(ig),
            schedules = listOf(schedule),
        )

        val beforeStart = epochDhaka(2026, Calendar.DECEMBER, 7, 7, 59)
        val atStart = epochDhaka(2026, Calendar.DECEMBER, 7, 8, 0)
        val beforeEnd = epochDhaka(2026, Calendar.DECEMBER, 7, 20, 59)
        val atEnd = epochDhaka(2026, Calendar.DECEMBER, 7, 21, 0)

        assertEquals(BlockDecision.Allow, BlockEvaluator.shouldBlock(ig, beforeStart, cfg, emptyMap(), tzDhaka))
        assertEquals(
            BlockDecision.Block(BlockReason.ALWAYS_OR_SCHEDULE, canUnlock = true),
            BlockEvaluator.shouldBlock(ig, atStart, cfg, emptyMap(), tzDhaka)
        )
        assertEquals(
            BlockDecision.Block(BlockReason.ALWAYS_OR_SCHEDULE, canUnlock = true),
            BlockEvaluator.shouldBlock(ig, beforeEnd, cfg, emptyMap(), tzDhaka)
        )
        assertEquals(BlockDecision.Allow, BlockEvaluator.shouldBlock(ig, atEnd, cfg, emptyMap(), tzDhaka))
    }

    @Test
    fun midnightCrossingWindowTreatsPostMidnightTailAsPreviousDay() {
        // 2026-12-05 is Saturday (dayOfWeekSun0 = 6); 2026-12-06 is Sunday (dayOfWeekSun0 = 0).
        // Schedule only on Saturday (6), from 22:00 to 06:00.
        val overnight = BlockSchedule(
            id = "night",
            days = listOf(6),
            startMin = 22 * 60,
            endMin = 6 * 60,
            enabled = true,
        )
        val cfg = BlockConfig(
            enabled = true,
            blockedPackages = setOf(fb),
            schedules = listOf(overnight),
        )

        val satBefore = epochDhaka(2026, Calendar.DECEMBER, 5, 21, 59)
        val satInside = epochDhaka(2026, Calendar.DECEMBER, 5, 22, 0)
        val sunEarlyMorning = epochDhaka(2026, Calendar.DECEMBER, 6, 2, 30)
        val sunJustBeforeEnd = epochDhaka(2026, Calendar.DECEMBER, 6, 5, 59)
        val sunAtEnd = epochDhaka(2026, Calendar.DECEMBER, 6, 6, 0)
        val sunNight = epochDhaka(2026, Calendar.DECEMBER, 6, 23, 0)

        assertEquals(BlockDecision.Allow, BlockEvaluator.shouldBlock(fb, satBefore, cfg, emptyMap(), tzDhaka))
        assertTrue(BlockEvaluator.shouldBlock(fb, satInside, cfg, emptyMap(), tzDhaka) is BlockDecision.Block)
        assertTrue(BlockEvaluator.shouldBlock(fb, sunEarlyMorning, cfg, emptyMap(), tzDhaka) is BlockDecision.Block)
        assertTrue(BlockEvaluator.shouldBlock(fb, sunJustBeforeEnd, cfg, emptyMap(), tzDhaka) is BlockDecision.Block)
        assertEquals(BlockDecision.Allow, BlockEvaluator.shouldBlock(fb, sunAtEnd, cfg, emptyMap(), tzDhaka))
        assertEquals(BlockDecision.Allow, BlockEvaluator.shouldBlock(fb, sunNight, cfg, emptyMap(), tzDhaka))
    }

    @Test
    fun dayFilterRespectsSelectedWeekdaysOnly() {
        // Sat-Thu only (excludes Friday = 5). 2026-12-11 is Friday, 2026-12-10 is Thursday.
        val schedule = BlockSchedule(
            id = "sat-thu",
            days = listOf(0, 1, 2, 3, 4, 6),
            startMin = 9 * 60,
            endMin = 17 * 60,
            enabled = true,
        )
        val cfg = BlockConfig(
            enabled = true,
            blockedPackages = setOf(ig),
            schedules = listOf(schedule),
        )

        val thursdayNoon = epochDhaka(2026, Calendar.DECEMBER, 10, 12, 0)
        val fridayNoon = epochDhaka(2026, Calendar.DECEMBER, 11, 12, 0)

        assertTrue(BlockEvaluator.shouldBlock(ig, thursdayNoon, cfg, emptyMap(), tzDhaka) is BlockDecision.Block)
        assertEquals(BlockDecision.Allow, BlockEvaluator.shouldBlock(ig, fridayNoon, cfg, emptyMap(), tzDhaka))
    }

    @Test
    fun expiredCountdownSessionAllowsApp() {
        val now = epochDhaka(2026, Calendar.DECEMBER, 7, 14, 0)
        val endsAt = now + 60_000L
        val cfg = BlockConfig(
            enabled = true,
            blockDuringFocusSession = true,
            blockedPackages = setOf(ig),
            session = BlockSessionConfig(
                active = true,
                endsAtEpochMs = endsAt,
                mode = BlockSessionConfig.MODE_COUNTDOWN,
                startedAtEpochMs = now,
            ),
        )

        val during = BlockEvaluator.shouldBlock(ig, now + 30_000L, cfg, emptyMap(), tzDhaka)
        val atExpiry = BlockEvaluator.shouldBlock(ig, endsAt, cfg, emptyMap(), tzDhaka)
        val afterExpiry = BlockEvaluator.shouldBlock(ig, endsAt + 1_000L, cfg, emptyMap(), tzDhaka)

        assertEquals(BlockDecision.Block(BlockReason.SESSION, canUnlock = false), during)
        assertEquals(BlockDecision.Allow, atExpiry)
        assertEquals(BlockDecision.Allow, afterExpiry)
    }

    @Test
    fun stopwatchSessionBlocksUntilEnded() {
        val now = epochDhaka(2026, Calendar.DECEMBER, 7, 14, 0)
        val cfg = BlockConfig(
            enabled = true,
            blockDuringFocusSession = true,
            blockedPackages = setOf(ig),
            session = BlockSessionConfig(
                active = true,
                endsAtEpochMs = null,
                mode = BlockSessionConfig.MODE_STOPWATCH,
                startedAtEpochMs = now,
            ),
        )

        assertEquals(
            BlockDecision.Block(BlockReason.SESSION, canUnlock = false),
            BlockEvaluator.shouldBlock(ig, now + 3_600_000L, cfg, emptyMap(), tzDhaka)
        )
    }

    @Test
    fun passHonoredOutsideSessionAndIgnoredInsideSession() {
        val now = epochDhaka(2026, Calendar.DECEMBER, 7, 15, 0)
        val passes = mapOf(ig to now + 300_000L)

        // Always-on without active session -> pass allows IG, blocks FB
        val alwaysOnCfg = BlockConfig(
            enabled = true,
            blockedPackages = setOf(ig, fb),
            alwaysOn = true,
        )
        assertEquals(BlockDecision.Allow, BlockEvaluator.shouldBlock(ig, now, alwaysOnCfg, passes, tzDhaka))
        assertEquals(
            BlockDecision.Block(BlockReason.ALWAYS_OR_SCHEDULE, canUnlock = true),
            BlockEvaluator.shouldBlock(fb, now, alwaysOnCfg, passes, tzDhaka)
        )
        // Once pass expires, IG is blocked again
        assertEquals(
            BlockDecision.Block(BlockReason.ALWAYS_OR_SCHEDULE, canUnlock = true),
            BlockEvaluator.shouldBlock(ig, now + 300_001L, alwaysOnCfg, passes, tzDhaka)
        )

        // With active focus session -> pass is NOT honored, and canUnlock is false
        val sessionAndAlwaysOn = alwaysOnCfg.copy(
            blockDuringFocusSession = true,
            session = BlockSessionConfig(
                active = true,
                endsAtEpochMs = now + 1_500_000L,
                mode = BlockSessionConfig.MODE_COUNTDOWN,
                startedAtEpochMs = now,
            ),
        )
        assertEquals(
            BlockDecision.Block(BlockReason.SESSION, canUnlock = false),
            BlockEvaluator.shouldBlock(ig, now, sessionAndAlwaysOn, passes, tzDhaka)
        )
    }

    @Test
    fun strictModeDisablesUnlockInAlwaysOnAndSchedule() {
        val now = epochDhaka(2026, Calendar.DECEMBER, 7, 15, 0)
        val strictCfg = BlockConfig(
            enabled = true,
            blockedPackages = setOf(ig),
            alwaysOn = true,
            unlock = BlockUnlockConfig(delaySeconds = 30, passMinutes = 5, strict = true),
        )

        assertEquals(
            BlockDecision.Block(BlockReason.ALWAYS_OR_SCHEDULE, canUnlock = false),
            BlockEvaluator.shouldBlock(ig, now, strictCfg, emptyMap(), tzDhaka)
        )
    }

    @Test
    fun computeNextBoundaryFindsSessionEndAndOvernightEnd() {
        // Sunday 2026-12-06 at 01:00 AM, Saturday overnight 22:00..06:00 is running (ends Sunday 06:00)
        val now = epochDhaka(2026, Calendar.DECEMBER, 6, 1, 0)
        val expectedOvernightEnd = epochDhaka(2026, Calendar.DECEMBER, 6, 6, 0)
        val sessionEnd = now + 20 * 60_000L

        val overnightOnlyCfg = BlockConfig(
            enabled = true,
            blockedPackages = setOf(ig),
            schedules = listOf(
                BlockSchedule(
                    id = "night",
                    days = listOf(6), // Saturday
                    startMin = 22 * 60,
                    endMin = 6 * 60,
                    enabled = true,
                )
            ),
        )
        assertEquals(
            expectedOvernightEnd,
            BlockEvaluator.computeNextBoundaryEpochMs(now, tzDhaka, overnightOnlyCfg)
        )

        val withSessionCfg = overnightOnlyCfg.copy(
            session = BlockSessionConfig(
                active = true,
                endsAtEpochMs = sessionEnd,
                mode = BlockSessionConfig.MODE_COUNTDOWN,
                startedAtEpochMs = now,
            )
        )
        assertEquals(
            sessionEnd,
            BlockEvaluator.computeNextBoundaryEpochMs(now, tzDhaka, withSessionCfg)
        )

        val disabledCfg = withSessionCfg.copy(enabled = false)
        assertNull(BlockEvaluator.computeNextBoundaryEpochMs(now, tzDhaka, disabledCfg))
    }
}
