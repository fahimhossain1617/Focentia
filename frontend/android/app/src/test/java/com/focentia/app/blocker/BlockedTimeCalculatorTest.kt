package com.focentia.app.blocker

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

class BlockedTimeCalculatorTest {

    @Test
    fun mergesOverlappingRulesAndSubtractsFiveMinuteTempPass() {
        val zone = TimeZone.getTimeZone("Asia/Dhaka")
        val cal = Calendar.getInstance(zone).apply {
            set(2026, Calendar.DECEMBER, 19, 0, 0, 0)
            set(Calendar.MILLISECOND, 0)
        }
        val dayStart = cal.timeInMillis
        val dayEnd = dayStart + 24L * 60L * 60L * 1000L
        val nowMs = dayStart + 12L * 60L * 60L * 1000L // 12:00 PM

        val schedule = BlockSchedule(
            id = "sched-1",
            name = "Morning",
            enabled = true,
            days = ALL_DAYS,
            startMin = 7 * 60, // 07:00
            endMin = 11 * 60,  // 11:00 -> 240 min
            apps = setOf("com.facebook.katana"),
            useFocusApps = false,
        )
        val config = BlockerConfig(
            enabled = true,
            focusModeEnabled = true,
            focusApps = setOf("com.facebook.katana"),
            alwaysApps = emptySet(),
            schedules = listOf(schedule),
        )

        // Focus window 10:00..12:00 overlaps 10:00..11:00 with schedule -> union is 07:00..12:00 = 300 min
        val focusWindows = listOf(
            BlockedTimeCalculator.FocusBlockWindow(
                startMs = dayStart + 10L * 60L * 60L * 1000L,
                endMs = dayStart + 12L * 60L * 60L * 1000L,
                apps = setOf("com.facebook.katana"),
            )
        )

        // Subtract one 5-minute pass from 08:00..08:05 -> net 295 min
        val tempPasses = listOf(
            BlockedTimeCalculator.TempPassWindow(
                packageName = "com.facebook.katana",
                startMs = dayStart + 8L * 60L * 60L * 1000L,
                endMs = dayStart + 8L * 60L * 60L * 1000L + 5L * 60L * 1000L,
            )
        )

        val result = BlockedTimeCalculator.computeDayBlockedApps(
            config = config,
            focusWindows = focusWindows,
            liveFocus = FocusState(),
            tempPassWindows = tempPasses,
            alwaysEnabledAtByPkg = emptyMap(),
            dayStartMs = dayStart,
            dayEndMs = dayEnd,
            nowMs = nowMs,
            zone = zone,
        )

        val fb = result["com.facebook.katana"]
        assertTrue(fb != null)
        assertEquals(295, fb!!.blockedMinutes)
        assertFalse(fb.isLive)
    }

    @Test
    fun alwaysBlockCountsFromEnabledTimeAndIsLive() {
        val zone = TimeZone.getTimeZone("Asia/Dhaka")
        val cal = Calendar.getInstance(zone).apply {
            set(2026, Calendar.DECEMBER, 19, 0, 0, 0)
            set(Calendar.MILLISECOND, 0)
        }
        val dayStart = cal.timeInMillis
        val dayEnd = dayStart + 24L * 60L * 60L * 1000L
        val enabledAt = dayStart + 9L * 60L * 60L * 1000L // 09:00
        val nowMs = dayStart + 11L * 60L * 60L * 1000L    // 11:00 -> 120 min

        val config = BlockerConfig(
            enabled = true,
            alwaysApps = setOf("com.instagram.android"),
        )

        val result = BlockedTimeCalculator.computeDayBlockedApps(
            config = config,
            focusWindows = emptyList(),
            liveFocus = FocusState(),
            tempPassWindows = emptyList(),
            alwaysEnabledAtByPkg = mapOf("com.instagram.android" to enabledAt),
            dayStartMs = dayStart,
            dayEndMs = dayEnd,
            nowMs = nowMs,
            zone = zone,
        )

        val ig = result["com.instagram.android"]
        assertTrue(ig != null)
        assertEquals(120, ig!!.blockedMinutes)
        assertTrue(ig.isLive)
    }
}
