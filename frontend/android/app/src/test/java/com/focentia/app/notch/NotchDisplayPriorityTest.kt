package com.focentia.app.notch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NotchDisplayPriorityTest {

    @Test
    fun socialMessageClearsImmediatelyWhenLeavingAppAndTimerReturns() {
        val queue = NotchMessageQueue()
        val t0 = 1_000_000L

        queue.enqueue(
            NotchMessageQueue.MessageItem(
                id = "reopen_facebook_13",
                text = "Facebook again, 13th time",
                mood = NotchGloryMood.WORRIED,
                priority = NotchMessageQueue.Priority.NORMAL,
                category = NotchMessageQueue.Category.USAGE_CHIP,
                requestedDurationMs = NotchBehaviorConfig.USAGE_CHIP_DISPLAY_MS,
                enqueuedAtMs = t0,
                requiredContextTag = "social:facebook",
            ),
            nowMs = t0,
            activeContextTag = "social:facebook",
        )

        val whileInFacebook = queue.tick(t0 + 1_000L, activeContextTag = "social:facebook")
        assertEquals("Facebook again, 13th time", whileInFacebook?.item?.text)
        assertEquals(
            "Facebook again, 13th time",
            NotchSocialMoodEngine.resolveCollapsedOverlayText(
                isDraggingSide = false,
                isCriticalAlert = false,
                activeMessageText = whileInFacebook?.item?.text,
                showTimer = true,
                timerText = "24:59",
            )
        )

        // User leaves Facebook to Home screen -> social message disappears immediately & timer returns
        val afterLeaving = queue.tick(t0 + 1_500L, activeContextTag = null)
        assertNull(afterLeaving)
        assertEquals(
            "24:59",
            NotchSocialMoodEngine.resolveCollapsedOverlayText(
                isDraggingSide = false,
                isCriticalAlert = false,
                activeMessageText = afterLeaving?.item?.text,
                showTimer = true,
                timerText = "24:59",
            )
        )
    }

    @Test
    fun temporaryMessageExpiresAfter4To5SecondsAndTimerRestores() {
        val queue = NotchMessageQueue()
        val t0 = 2_000_000L

        queue.enqueue(
            NotchMessageQueue.MessageItem(
                id = "motivation_1",
                text = "Stay focused!",
                mood = NotchGloryMood.HAPPY_AWAKE,
                priority = NotchMessageQueue.Priority.NORMAL,
                category = NotchMessageQueue.Category.TIP,
                requestedDurationMs = NotchBehaviorConfig.DEFAULT_MESSAGE_DISPLAY_MS,
                enqueuedAtMs = t0,
            ),
            nowMs = t0,
            activeContextTag = null,
        )

        val at3s = queue.tick(t0 + 3_000L, activeContextTag = null)
        assertEquals("Stay focused!", at3s?.item?.text)

        val at5_1s = queue.tick(t0 + 5_100L, activeContextTag = null)
        assertNull(at5_1s)
        assertEquals(
            "24:55",
            NotchSocialMoodEngine.resolveCollapsedOverlayText(
                isDraggingSide = false,
                isCriticalAlert = false,
                activeMessageText = at5_1s?.item?.text,
                showTimer = true,
                timerText = "24:55",
            )
        )
    }

    @Test
    fun socialTimeOffDropsActiveSocialMessages() {
        val queue = NotchMessageQueue()
        val t0 = 3_000_000L
        queue.enqueue(
            NotchMessageQueue.MessageItem(
                id = "chip_fb",
                text = "FB 10m",
                mood = NotchGloryMood.IDLE,
                priority = NotchMessageQueue.Priority.NORMAL,
                category = NotchMessageQueue.Category.USAGE_CHIP,
                requestedDurationMs = 4_500L,
                enqueuedAtMs = t0,
                requiredContextTag = "social:facebook",
            ),
            nowMs = t0,
            activeContextTag = "social:facebook",
        )
        queue.dropByContextPrefix("social:")
        assertNull(queue.activeDisplay())
    }
}
