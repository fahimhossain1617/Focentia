package com.focentia.app.blocker

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TimeLeftAlertRouterTest {

    @Test
    fun `card path shows only in-app card and never posts notification`() {
        val router = TimeLeftAlertRouter()
        var cardCount = 0
        var notifCount = 0

        val outcome = router.dispatch(
            packageName = "com.facebook.orca",
            endsAtElapsedMs = 300_000L,
            minutesLeft = 2,
            canShowCard = true,
            showCard = {
                cardCount++
                true
            },
            showNotification = {
                notifCount++
                true
            },
        )

        assertEquals(TimeLeftAlertRouter.Outcome.CARD, outcome)
        assertEquals(1, cardCount)
        assertEquals(0, notifCount)
    }

    @Test
    fun `fallback path posts notification only when card cannot be shown`() {
        val router = TimeLeftAlertRouter()
        var cardCount = 0
        var notifCount = 0

        val outcome = router.dispatch(
            packageName = "com.facebook.orca",
            endsAtElapsedMs = 300_000L,
            minutesLeft = 2,
            canShowCard = false,
            showCard = {
                cardCount++
                true
            },
            showNotification = {
                notifCount++
                true
            },
        )

        assertEquals(TimeLeftAlertRouter.Outcome.NOTIFICATION_FALLBACK, outcome)
        assertEquals(0, cardCount)
        assertEquals(1, notifCount)
    }

    @Test
    fun `fallback path posts notification if card attach fails`() {
        val router = TimeLeftAlertRouter()
        var cardAttempted = false
        var notifCount = 0

        val outcome = router.dispatch(
            packageName = "com.facebook.orca",
            endsAtElapsedMs = 300_000L,
            minutesLeft = 2,
            canShowCard = true,
            showCard = {
                cardAttempted = true
                false
            },
            showNotification = {
                notifCount++
                true
            },
        )

        assertTrue(cardAttempted)
        assertEquals(TimeLeftAlertRouter.Outcome.NOTIFICATION_FALLBACK, outcome)
        assertEquals(1, notifCount)
    }

    @Test
    fun `plus 5 minutes with 2 minutes left gives 7 minutes remaining`() {
        val nowMs = 1_000_000L
        val twoMinutesLeftEndsAt = nowMs + 2L * 60_000L
        val newEndsAt = TimeLeftAlertRouter.computeExtendedEndsAtMs(twoMinutesLeftEndsAt, nowMs)
        val remainingMinutes = (newEndsAt - nowMs) / 60_000L
        assertEquals(7L, remainingMinutes)
    }

    @Test
    fun `repeated trigger for same expiry shows only one alert`() {
        val router = TimeLeftAlertRouter()
        var cardCount = 0
        var notifCount = 0

        val first = router.dispatch(
            packageName = "com.facebook.orca",
            endsAtElapsedMs = 300_000L,
            minutesLeft = 2,
            canShowCard = true,
            showCard = {
                cardCount++
                true
            },
            showNotification = {
                notifCount++
                true
            },
        )

        val second = router.dispatch(
            packageName = "com.facebook.orca",
            endsAtElapsedMs = 300_000L,
            minutesLeft = 2,
            canShowCard = true,
            showCard = {
                cardCount++
                true
            },
            showNotification = {
                notifCount++
                true
            },
        )

        assertEquals(TimeLeftAlertRouter.Outcome.CARD, first)
        assertEquals(TimeLeftAlertRouter.Outcome.SUPPRESSED_DUPLICATE, second)
        assertEquals(1, cardCount)
        assertEquals(0, notifCount)

        // After +5 extension, a new expiry allows the next warning to fire once
        router.resetForPackage("com.facebook.orca")
        val afterExtend = router.dispatch(
            packageName = "com.facebook.orca",
            endsAtElapsedMs = 600_000L,
            minutesLeft = 2,
            canShowCard = true,
            showCard = {
                cardCount++
                true
            },
            showNotification = {
                notifCount++
                true
            },
        )
        assertEquals(TimeLeftAlertRouter.Outcome.CARD, afterExtend)
        assertEquals(2, cardCount)
        assertFalse(notifCount > 0)
    }
}
