package com.focentia.app.notch

import com.focentia.app.usage.SocialPlatformRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.Random
import java.util.TimeZone

class NotchSocialMoodEngineTest {

    private val tzDhaka = TimeZone.getTimeZone("Asia/Dhaka")

    private fun epoch(hour: Int, minute: Int = 0): Long =
        Calendar.getInstance(tzDhaka).apply {
            clear()
            set(2026, Calendar.DECEMBER, 15, hour, minute, 0)
        }.timeInMillis

    @Test
    fun mapsSessionDurationAndDailyOpensToExpectedGloryMoods() {
        var st = NotchSocialMoodEngine.MoodState()

        // 0-4m: normal/curious
        val (m0, s0) = NotchSocialMoodEngine.evaluateMood(2, 2, 1, NotchSocialMoodEngine.MessageType.OPEN, st)
        assertTrue(m0 == NotchGloryMood.IDLE || m0 == NotchGloryMood.CURIOUS)
        st = s0

        // 5-14m: slightly worried / caring
        val (m5, s5) = NotchSocialMoodEngine.evaluateMood(8, 8, 2, NotchSocialMoodEngine.MessageType.SESSION_BREAK, st)
        assertTrue(m5 == NotchGloryMood.WORRIED || m5 == NotchGloryMood.CARING)
        st = s5

        // 15-29m: sad / worried
        val (m15, s15) = NotchSocialMoodEngine.evaluateMood(18, 20, 3, NotchSocialMoodEngine.MessageType.SESSION_BREAK, st)
        assertTrue(m15 == NotchGloryMood.SAD || m15 == NotchGloryMood.WORRIED)
        st = s15

        // 30-59m: stern / side-eye
        val (m30, s30) = NotchSocialMoodEngine.evaluateMood(35, 35, 4, NotchSocialMoodEngine.MessageType.SESSION_BREAK, st)
        assertTrue(m30 == NotchGloryMood.STERN || m30 == NotchGloryMood.SIDE_EYE)
        st = s30

        // 60+m: cute angry
        val (m60, _) = NotchSocialMoodEngine.evaluateMood(62, 62, 5, NotchSocialMoodEngine.MessageType.SESSION_BREAK, st)
        assertEquals(NotchGloryMood.CUTE_ANGRY, m60)

        // High opens override
        val (o15, _) = NotchSocialMoodEngine.evaluateMood(1, 20, 15, NotchSocialMoodEngine.MessageType.REOPEN)
        assertTrue(o15 == NotchGloryMood.SIDE_EYE || o15 == NotchGloryMood.WORRIED)

        val (o25, _) = NotchSocialMoodEngine.evaluateMood(1, 30, 25, NotchSocialMoodEngine.MessageType.REOPEN)
        assertTrue(o25 == NotchGloryMood.ANNOYED || o25 == NotchGloryMood.STERN)

        val (o40, _) = NotchSocialMoodEngine.evaluateMood(1, 45, 40, NotchSocialMoodEngine.MessageType.REOPEN)
        assertEquals(NotchGloryMood.CUTE_ANGRY, o40)

        // Water -> DRINKING, Praise -> PROUD/HAPPY
        val water = NotchSocialMoodEngine.buildWaterReminderEvaluation(isBn = false)
        assertEquals(NotchGloryMood.DRINKING, water.mood)
        assertNotNull(water.message)
    }

    @Test
    fun continuousSessionBreakMilestonesCrossInOrderAndRepeatEvery30After120() {
        assertEquals(0, NotchSocialMoodEngine.nextCrossedSessionMilestone(4, 0))
        assertEquals(5, NotchSocialMoodEngine.nextCrossedSessionMilestone(5, 0))
        assertEquals(0, NotchSocialMoodEngine.nextCrossedSessionMilestone(14, 5))
        assertEquals(15, NotchSocialMoodEngine.nextCrossedSessionMilestone(15, 5))
        assertEquals(30, NotchSocialMoodEngine.nextCrossedSessionMilestone(32, 15))
        assertEquals(45, NotchSocialMoodEngine.nextCrossedSessionMilestone(45, 30))
        assertEquals(60, NotchSocialMoodEngine.nextCrossedSessionMilestone(60, 45))
        assertEquals(90, NotchSocialMoodEngine.nextCrossedSessionMilestone(90, 60))
        assertEquals(120, NotchSocialMoodEngine.nextCrossedSessionMilestone(120, 90))
        assertEquals(0, NotchSocialMoodEngine.nextCrossedSessionMilestone(149, 120))
        assertEquals(150, NotchSocialMoodEngine.nextCrossedSessionMilestone(150, 120))
        assertEquals(180, NotchSocialMoodEngine.nextCrossedSessionMilestone(181, 150))
    }

    @Test
    fun formatsBadgesAndOpenReopenBannersInEnglishAndBangla() {
        assertEquals("FB 12m", NotchSocialMoodEngine.formatLiveUsageBadge(SocialPlatformRegistry.FACEBOOK, 12, isBn = false))
        assertEquals("INSTA 5m", NotchSocialMoodEngine.formatLiveUsageBadge(SocialPlatformRegistry.INSTAGRAM, 5, isBn = false))
        assertEquals("YT 0m", NotchSocialMoodEngine.formatLiveUsageBadge(SocialPlatformRegistry.YOUTUBE, 0, isBn = false))
        assertEquals("TIK ৯মি", NotchSocialMoodEngine.formatLiveUsageBadge(SocialPlatformRegistry.TIKTOK, 9, isBn = true))

        val reopenEn = NotchSocialMoodEngine.formatOpenBanner(
            platform = SocialPlatformRegistry.FACEBOOK,
            openCountToday = 3,
            platformTodayMinutes = 42,
            todayTotalOpens = 5,
            isBn = false,
        )
        assertTrue(reopenEn.message!!.contains("Facebook again"))
        assertTrue(reopenEn.message!!.contains("3rd"))
        assertTrue(reopenEn.message!!.contains("42m"))

        val reopenBn = NotchSocialMoodEngine.formatOpenBanner(
            platform = SocialPlatformRegistry.FACEBOOK,
            openCountToday = 2,
            platformTodayMinutes = 0,
            todayTotalOpens = 2,
            isBn = true,
        )
        assertTrue(reopenBn.message!!.contains("আবার ফেসবুক"))
        assertTrue(reopenBn.message!!.contains("২য়"))
    }

    @Test
    fun waterReminderRespectsCooldownFocusBlockScreenOffAndToggle() {
        val now = 10_000_000L
        val target35m = 35L * 60_000L
        // Eligible when randomized 30-40m screen-on elapsed and >2m after last message
        assertTrue(
            NotchSocialMoodEngine.shouldShowWaterReminder(
                screenOnAccumMs = target35m,
                nowWallMs = now,
                lastAnyMessageWallMs = now - 3L * 60_000L,
                isFocusOrTimerActive = false,
                isBlockScreenVisible = false,
                isScreenOn = true,
                waterEnabled = true,
                targetIntervalMs = target35m,
            )
        )
        // Not eligible before target interval
        assertFalse(
            NotchSocialMoodEngine.shouldShowWaterReminder(
                screenOnAccumMs = 20L * 60_000L,
                nowWallMs = now,
                lastAnyMessageWallMs = now - 3L * 60_000L,
                isFocusOrTimerActive = false,
                isBlockScreenVisible = false,
                isScreenOn = true,
                waterEnabled = true,
                targetIntervalMs = target35m,
            )
        )
        // Blocked within 2 minutes of another message
        assertFalse(
            NotchSocialMoodEngine.shouldShowWaterReminder(
                screenOnAccumMs = target35m,
                nowWallMs = now,
                lastAnyMessageWallMs = now - 90_000L,
                isFocusOrTimerActive = false,
                isBlockScreenVisible = false,
                isScreenOn = true,
                waterEnabled = true,
                targetIntervalMs = target35m,
            )
        )
        // Blocked during focus, block screen, screen off, or setting off
        assertFalse(NotchSocialMoodEngine.shouldShowWaterReminder(target35m, now, 0L, true, false, true, true, target35m))
        assertFalse(NotchSocialMoodEngine.shouldShowWaterReminder(target35m, now, 0L, false, true, true, true, target35m))
        assertFalse(NotchSocialMoodEngine.shouldShowWaterReminder(target35m, now, 0L, false, false, false, true, target35m))
        assertFalse(NotchSocialMoodEngine.shouldShowWaterReminder(target35m, now, 0L, false, false, true, false, target35m))
    }

    @Test
    fun idleTipsRespectSuppressionAndAvoidRepeatingLastFiveMessages() {
        val morning = epoch(10, 0)
        val tasks = listOf(
            NotchTaskItem(id = 1L, title = "Solve Physics Chapter 4 Problems", completed = false),
            NotchTaskItem(id = 2L, title = "Read English Essay", completed = false),
        )

        // Suppressed within 3 minutes of another message
        assertNull(
            NotchSocialMoodEngine.pickIdleTip(
                nowWallMs = morning,
                lastAnyMessageWallMs = morning - 2L * 60_000L,
                isFocusOrTimerActive = false,
                isBlockScreenVisible = false,
                isInSocialApp = false,
                isScreenOn = true,
                notchTipsEnabled = true,
                waterReminderEnabled = true,
                pendingTasksToday = tasks,
                totalSocialMinutesToday = 60,
                topSocialPlatformToday = SocialPlatformRegistry.FACEBOOK,
                lastFocusCompletedWallMs = 0L,
                isBn = false,
                zone = tzDhaka,
            )
        )

        // Generates non-repeating keys across 6 consecutive tips and never repeats last 5
        var state = NotchSocialMoodEngine.MoodState()
        val keys = mutableListOf<String>()
        val rng = Random(42L)
        for (i in 0 until 6) {
            val eval = NotchSocialMoodEngine.pickIdleTip(
                nowWallMs = morning + i * 10L * 60_000L,
                lastAnyMessageWallMs = 0L,
                isFocusOrTimerActive = false,
                isBlockScreenVisible = false,
                isInSocialApp = false,
                isScreenOn = true,
                notchTipsEnabled = true,
                waterReminderEnabled = true,
                pendingTasksToday = tasks,
                totalSocialMinutesToday = 60,
                topSocialPlatformToday = SocialPlatformRegistry.FACEBOOK,
                lastFocusCompletedWallMs = 0L,
                isBn = i % 2 == 1,
                prevState = state,
                zone = tzDhaka,
                rng = rng,
            )
            assertNotNull(eval)
            val key = eval!!.messageKey!!
            assertFalse("Key $key repeated within last 5", keys.takeLast(5).contains(key))
            keys.add(key)
            state = eval.nextState
        }

        // Random idle delay always stays in 5-10 minute window
        val rng2 = Random(7L)
        repeat(50) {
            val d = NotchSocialMoodEngine.nextRandomIdleTipDelayMs(rng2)
            assertTrue(d in NotchSocialMoodEngine.IDLE_TIP_MIN_INTERVAL_MS..NotchSocialMoodEngine.IDLE_TIP_MAX_INTERVAL_MS)
        }
    }

    @Test
    fun allFourNotchPillPresetsAreVisiblyLargerAndDistinct() {
        val low = NotchPillDimensions.forPreset(NotchConfig.PILL_SIZE_LOW)
        val small = NotchPillDimensions.forPreset(NotchConfig.PILL_SIZE_SMALL)
        val medium = NotchPillDimensions.forPreset(NotchConfig.PILL_SIZE_MEDIUM)
        val high = NotchPillDimensions.forPreset(NotchConfig.PILL_SIZE_HIGH)
        val legacyLarge = NotchPillDimensions.forPreset("large")

        assertEquals(high, legacyLarge)
        assertTrue(low.heightDp < small.heightDp)
        assertTrue(small.heightDp < medium.heightDp)
        assertTrue(medium.heightDp < high.heightDp)

        assertTrue(low.idleMinWidthDp < small.idleMinWidthDp)
        assertTrue(small.idleMinWidthDp < medium.idleMinWidthDp)
        assertTrue(medium.idleMinWidthDp < high.idleMinWidthDp)

        assertTrue(low.glorySizeDp < small.glorySizeDp)
        assertTrue(small.glorySizeDp < medium.glorySizeDp)
        assertTrue(medium.glorySizeDp < high.glorySizeDp)
        assertNotEquals(low.textSp, high.textSp)
    }
}
