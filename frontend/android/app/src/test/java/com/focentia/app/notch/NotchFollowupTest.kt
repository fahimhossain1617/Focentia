package com.focentia.app.notch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Random

class NotchFollowupTest {

    @Test
    fun ordinaryMessageGap_isAtLeastOneMinute() {
        assertTrue(
            "Expected >= 60s gap between ordinary side messages",
            NotchBehaviorConfig.SIDE_TEXT_MIN_GAP_FROM_OTHER_MS >= 60_000L,
        )
    }

    @Test
    fun timerAndMessagePriority_messageCoversTimer_thenReturnsToTimer() {
        val duringMessage = NotchSocialMoodEngine.resolveCollapsedOverlayText(
            isDraggingSide = false,
            isCriticalAlert = false,
            activeMessageText = "YT 12m",
            showTimer = true,
            timerText = "24:15",
        )
        assertEquals("YT 12m", duringMessage)

        val afterMessage = NotchSocialMoodEngine.resolveCollapsedOverlayText(
            isDraggingSide = false,
            isCriticalAlert = false,
            activeMessageText = null,
            showTimer = true,
            timerText = "24:10",
        )
        assertEquals("24:10", afterMessage)

        val criticalFirst = NotchSocialMoodEngine.resolveCollapsedOverlayText(
            isDraggingSide = false,
            isCriticalAlert = true,
            activeMessageText = "Focus done!",
            showTimer = true,
            timerText = "00:00",
        )
        assertEquals("Focus done!", criticalFirst)
    }

    @Test
    fun usageTimeFormatting_matchesExpectedCompactStrings() {
        assertEquals("YT 12m", NotchSocialMoodEngine.formatLiveUsageBadge("youtube", 12, isBn = false))
        assertEquals("FB 1h 5m", NotchSocialMoodEngine.formatLiveUsageBadge("facebook", 65, isBn = false))
        assertEquals("INSTA 0m", NotchSocialMoodEngine.formatLiveUsageBadge("instagram", 0, isBn = false))
        assertEquals("YT ১২মি", NotchSocialMoodEngine.formatLiveUsageBadge("youtube", 12, isBn = true))
    }

    @Test
    fun faceMapping_resolvesMatchingMoodForEveryState() {
        // Motivation tip -> encouraging
        assertEquals(
            NotchGloryMood.ENCOURAGING,
            NotchSocialMoodEngine.resolveDisplayMood(
                isCriticalAlert = false,
                isRecentComplete = false,
                activeCategory = NotchMessageQueue.Category.TIP,
                activeMessageMood = NotchGloryMood.ENCOURAGING,
                showTimer = false,
                isFocusMode = false,
                isLateNight = false,
                hasOverdue = false,
            ),
        )

        // Water -> drinking/calm
        assertEquals(
            NotchGloryMood.DRINKING,
            NotchSocialMoodEngine.resolveDisplayMood(
                isCriticalAlert = false,
                isRecentComplete = false,
                activeCategory = NotchMessageQueue.Category.WATER,
                activeMessageMood = NotchGloryMood.DRINKING,
                showTimer = false,
                isFocusMode = false,
                isLateNight = false,
                hasOverdue = false,
            ),
        )

        // Running focus timer -> focus
        assertEquals(
            NotchGloryMood.FOCUS,
            NotchSocialMoodEngine.resolveDisplayMood(
                isCriticalAlert = false,
                isRecentComplete = false,
                activeCategory = null,
                activeMessageMood = null,
                showTimer = true,
                isFocusMode = true,
                isLateNight = false,
                hasOverdue = false,
            ),
        )

        // Completed -> proud (TASK_COMPLETED)
        assertEquals(
            NotchGloryMood.TASK_COMPLETED,
            NotchSocialMoodEngine.resolveDisplayMood(
                isCriticalAlert = true,
                isRecentComplete = true,
                activeCategory = NotchMessageQueue.Category.ALERT,
                activeMessageMood = NotchGloryMood.TASK_COMPLETED,
                showTimer = false,
                isFocusMode = false,
                isLateNight = false,
                hasOverdue = false,
            ),
        )

        // Long social usage -> cute angry from controller
        val chipCtrl = NotchUsageChipController(Random(1L))
        val angryMood = chipCtrl.resolveUsageMood(platformTodayMinutes = 200, combinedSocialTodayMinutes = 200)
        assertEquals(NotchGloryMood.CUTE_ANGRY, angryMood)
        assertEquals(
            NotchGloryMood.CUTE_ANGRY,
            NotchSocialMoodEngine.resolveDisplayMood(
                isCriticalAlert = false,
                isRecentComplete = false,
                activeCategory = NotchMessageQueue.Category.USAGE_CHIP,
                activeMessageMood = angryMood,
                showTimer = false,
                isFocusMode = false,
                isLateNight = false,
                hasOverdue = false,
            ),
        )

        // Late night idle -> sleepy
        assertEquals(
            NotchGloryMood.SLEEPY,
            NotchSocialMoodEngine.resolveDisplayMood(
                isCriticalAlert = false,
                isRecentComplete = false,
                activeCategory = null,
                activeMessageMood = null,
                showTimer = false,
                isFocusMode = false,
                isLateNight = true,
                hasOverdue = false,
            ),
        )
    }
}
