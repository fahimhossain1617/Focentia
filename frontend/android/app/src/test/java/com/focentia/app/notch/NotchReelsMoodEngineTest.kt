package com.focentia.app.notch

import com.focentia.app.usage.SocialPlatformRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotchReelsMoodEngineTest {

    @Test
    fun tiersAndRotationAndCooldownWorkDeterministically() {
        var state = NotchReelsMoodEngine.MoodState()

        // 0-9 -> IDLE, no message
        val r0 = NotchReelsMoodEngine.evaluate(4, 300_000L, 1_000_000L, isBn = false, prevState = state)
        assertEquals(NotchGloryMood.IDLE, r0.mood)
        assertNull(r0.message)
        state = r0.nextState

        // 10-19 -> CURIOUS, no message
        val r10 = NotchReelsMoodEngine.evaluate(12, 600_000L, 1_050_000L, isBn = false, prevState = state)
        assertEquals(NotchGloryMood.CURIOUS, r10.mood)
        assertNull(r10.message)
        state = r10.nextState

        // 20-29 -> SAD + message
        val r20 = NotchReelsMoodEngine.evaluate(20, 900_000L, 1_100_000L, isBn = false, prevState = state)
        assertEquals(NotchGloryMood.SAD, r20.mood)
        assertNotNull(r20.message)
        state = r20.nextState

        // Cooldown: within 2 minutes -> no message
        val r30Cooldown = NotchReelsMoodEngine.evaluate(30, 1_200_000L, 1_150_000L, isBn = false, prevState = state)
        assertNull(r30Cooldown.message)
        state = r30Cooldown.nextState

        // 30-39 rotation: never same mood twice in a row
        var prevMood = r30Cooldown.mood
        val seen = mutableSetOf(prevMood)
        for (i in 1..5) {
            val r = NotchReelsMoodEngine.evaluate(30 + i, 1_200_000L, 1_300_000L + i * 1000L, isBn = true, prevState = state)
            assertNotEquals(prevMood, r.mood)
            seen.add(r.mood)
            prevMood = r.mood
            state = r.nextState
        }
        assertTrue(seen.containsAll(listOf(NotchGloryMood.SAD, NotchGloryMood.WORRIED, NotchGloryMood.SIDE_EYE)))

        // 40-59 -> STERN + message after cooldown
        val r40 = NotchReelsMoodEngine.evaluate(41, 1_800_000L, 1_600_000L, isBn = true, prevState = state)
        assertEquals(NotchGloryMood.STERN, r40.mood)
        assertNotNull(r40.message)
        state = r40.nextState

        // 60+ -> CUTE_ANGRY + message after cooldown
        val r60 = NotchReelsMoodEngine.evaluate(60, 2_400_000L, 1_900_000L, isBn = false, prevState = state)
        assertEquals(NotchGloryMood.CUTE_ANGRY, r60.mood)
        assertNotNull(r60.message)
    }

    @Test
    fun socialTimeThresholdsAndLiveBadgesAndUsageToastsFormatCorrectly() {
        val t60 = NotchReelsMoodEngine.evaluate(0, 65L * 60_000L, 2_000_000L, isBn = false)
        assertEquals(NotchGloryMood.WORRIED, t60.mood)
        assertNotNull(t60.message)

        val t120 = NotchReelsMoodEngine.evaluate(0, 125L * 60_000L, 2_200_000L, isBn = true, prevState = t60.nextState)
        assertEquals(NotchGloryMood.CUTE_ANGRY, t120.mood)
        assertNotNull(t120.message)

        assertEquals("FB 1", NotchReelsMoodEngine.formatLiveReelBadge(SocialPlatformRegistry.FACEBOOK, 1))
        assertEquals("INSTA 3", NotchReelsMoodEngine.formatLiveReelBadge(SocialPlatformRegistry.INSTAGRAM, 3))
        assertEquals("YT 5", NotchReelsMoodEngine.formatLiveReelBadge(SocialPlatformRegistry.YOUTUBE, 5))
        assertEquals("TIK 7", NotchReelsMoodEngine.formatLiveReelBadge(SocialPlatformRegistry.TIKTOK, 7))

        assertEquals(0, NotchReelsMoodEngine.computeUsageMilestoneMinutes(19L * 60_000L))
        assertEquals(20, NotchReelsMoodEngine.computeUsageMilestoneMinutes(25L * 60_000L))
        assertEquals(40, NotchReelsMoodEngine.computeUsageMilestoneMinutes(42L * 60_000L))

        assertEquals("Facebook: 20m today", NotchReelsMoodEngine.formatUsageMilestoneToast(SocialPlatformRegistry.FACEBOOK, 20, isBn = false))
        assertEquals("Facebook: আজ ২০ মি.", NotchReelsMoodEngine.formatUsageMilestoneToast(SocialPlatformRegistry.FACEBOOK, 20, isBn = true))
    }
}
