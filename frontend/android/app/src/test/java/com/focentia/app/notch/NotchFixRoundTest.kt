package com.focentia.app.notch

import org.json.JSONObject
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

class NotchFixRoundTest {

    private val utc = TimeZone.getTimeZone("UTC")

    private fun wallTime(year: Int, month: Int, day: Int, hour: Int, minute: Int): Long {
        return Calendar.getInstance(utc).apply {
            set(year, month - 1, day, hour, minute, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
    }

    // -------------------------------------------------------------------------
    // 1. Side-Text Scheduler & 80+ Bilingual Pool
    // -------------------------------------------------------------------------

    @Test
    fun sideTextPool_hasAtLeast80LinesInEnAndBn() {
        assertTrue(
            "Expected >= 80 EN/BN lines, got ${NotchSideTextEngine.ALL_LINES.size}",
            NotchSideTextEngine.ALL_LINES.size >= 80,
        )
        for (line in NotchSideTextEngine.ALL_LINES) {
            assertTrue("Blank EN line: ${line.key}", line.en.isNotBlank())
            assertTrue("Blank BN line: ${line.key}", line.bn.isNotBlank())
        }
    }

    @Test
    fun sideTextScheduler_firstAt1Min_then2To3Min_blockedDuringSocialOrFocus() {
        val engine = NotchSideTextEngine(zone = utc, rng = Random(42L))
        val t0 = wallTime(2026, 12, 16, 10, 0)

        // First tick initializes idle start -> no immediate message
        assertNull(
            engine.tick(
                nowWallMs = t0,
                isScreenOn = true,
                isInSocialApp = false,
                isFocusOrTimerActive = false,
                isBlockScreenVisible = false,
                hasActiveOrPendingMessage = false,
                notchTipsEnabled = true,
                tasksToday = emptyList(),
                isBn = false,
            )
        )

        // At 59s -> still waiting
        assertNull(
            engine.tick(
                nowWallMs = t0 + 59_000L,
                isScreenOn = true,
                isInSocialApp = false,
                isFocusOrTimerActive = false,
                isBlockScreenVisible = false,
                hasActiveOrPendingMessage = false,
                notchTipsEnabled = true,
                tasksToday = emptyList(),
                isBn = false,
            )
        )

        // At 60s (~1 min) -> first side text fires!
        val first = engine.tick(
            nowWallMs = t0 + 60_000L,
            isScreenOn = true,
            isInSocialApp = false,
            isFocusOrTimerActive = false,
            isBlockScreenVisible = false,
            hasActiveOrPendingMessage = false,
            notchTipsEnabled = true,
            tasksToday = emptyList(),
            isBn = false,
        )
        assertNotNull("Expected first side text at ~1m", first)

        // Next due must be within 2-3 minutes (never > 3 minutes)
        val nextDue = engine.nextDueAtWallMs()
        val gap = nextDue - (t0 + 60_000L)
        assertTrue("Gap $gap must be in 2..3 min", gap in 120_000L..180_000L)

        // Inside social app -> resets countdown and returns null
        assertNull(
            engine.tick(
                nowWallMs = nextDue,
                isScreenOn = true,
                isInSocialApp = true,
                isFocusOrTimerActive = false,
                isBlockScreenVisible = false,
                hasActiveOrPendingMessage = false,
                notchTipsEnabled = true,
                tasksToday = emptyList(),
                isBn = false,
            )
        )
        assertEquals(0L, engine.nextDueAtWallMs())
    }

    @Test
    fun sideTextScheduler_noRepeatsWithinSameDay_andReshufflesNextDay() {
        val engine = NotchSideTextEngine(zone = utc, rng = Random(99L))
        val day1 = wallTime(2026, 12, 16, 14, 0)
        val seenDay1 = mutableSetOf<String>()

        repeat(45) { i ->
            val res = engine.pickLine(day1 + i * 150_000L, emptyList(), isBn = true)
            assertFalse("Repeated key ${res.key} on same day!", res.key in seenDay1)
            seenDay1.add(res.key)
        }

        // Next day -> usedKeysToday resets cleanly
        val day2 = wallTime(2026, 12, 17, 9, 0)
        engine.pickLine(day2, emptyList(), isBn = false)
        assertEquals(1, engine.exportState().usedKeysToday.size)
    }

    // -------------------------------------------------------------------------
    // 2. Hold Times & Central Queue (>= 10s min, 10-20s usage chip)
    // -------------------------------------------------------------------------

    @Test
    fun messageQueue_enforces10sMinimumHold_andUsageChip10To20s() {
        assertTrue(NotchBehaviorConfig.MIN_MESSAGE_DISPLAY_MS >= 10_000L)
        assertTrue(NotchBehaviorConfig.USAGE_CHIP_DISPLAY_MS in 10_000L..20_000L)
        assertTrue(NotchBehaviorConfig.TEMP_FACE_SAFETY_TIMEOUT_MS > NotchBehaviorConfig.MIN_MESSAGE_DISPLAY_MS)

        val q = NotchMessageQueue()
        val t0 = 1_000_000L
        q.enqueue(
            NotchMessageQueue.MessageItem(
                id = "short",
                text = "Hi",
                mood = NotchGloryMood.HAPPY,
                requestedDurationMs = 2_000L, // attempt short duration
                enqueuedAtMs = t0,
            ),
            nowMs = t0,
        )
        val active = q.tick(t0 + 9_500L)
        assertNotNull("Message must still hold at 9.5s", active)
        assertTrue(active!!.holdUntilMs - active.shownAtMs >= 10_000L)
        assertNull("Message should finish after holdUntilMs", q.tick(active.holdUntilMs))
    }

    // -------------------------------------------------------------------------
    // 3. Usage Mood Thresholds (3h Cute-Angry, 4.5h+ Firm-Angry)
    // -------------------------------------------------------------------------

    @Test
    fun usageMood_resolvesCalmUnder3h_cuteAngryAt3h_firmAngryAt4h30Plus() {
        val ctrl = NotchUsageChipController(Random(7L))
        assertEquals(NotchGloryMood.CARING, ctrl.resolveUsageMood(20, 45))
        assertEquals(NotchGloryMood.CUTE_ANGRY, ctrl.resolveUsageMood(180, 180))
        assertEquals(NotchGloryMood.CUTE_ANGRY, ctrl.resolveUsageMood(60, 210))
        assertEquals(NotchGloryMood.FIRM_ANGRY, ctrl.resolveUsageMood(270, 270))
        assertEquals(NotchGloryMood.FIRM_ANGRY, ctrl.resolveUsageMood(120, 310))
    }

    // -------------------------------------------------------------------------
    // 4. Long-Use Caring Messages (30-45m first, growing gaps, 3h+ stronger, 1/hr cap)
    // -------------------------------------------------------------------------

    @Test
    fun longUseTracker_firesFirstAt30To45m_andRespectsHourlyCapAnd15mBreakReset() {
        val tracker = NotchGreetingAndUsageTracker(zone = utc, rng = Random(123L))
        val t0 = wallTime(2026, 12, 16, 10, 0)
        tracker.onScreenOn(t0)

        var firstAlertMin = -1
        var t = t0
        for (min in 1..60) {
            t += 60_000L
            val msg = tracker.onScreenOnTick(t, isBn = false, activeSocialPlatform = "youtube")
            if (msg != null) {
                firstAlertMin = min
                break
            }
        }
        assertTrue("First long-use alert should fire in 30..45m, fired at $firstAlertMin", firstAlertMin in 30..45)

        // Hourly cap: no second alert within next 59 minutes
        for (min in 1..55) {
            t += 60_000L
            val msg = tracker.onScreenOnTick(t, isBn = false, activeSocialPlatform = "youtube")
            assertNull("Should not nag within 1 hour of prior alert", msg)
        }

        // 15+ minute screen-off break resets continuous counter
        tracker.onScreenOff(t)
        tracker.onScreenOn(t + 16L * 60_000L)
        assertEquals(0L, tracker.continuousScreenOnMs())
        assertEquals(0L, tracker.activeSocialContinuousMs())
    }

    // -------------------------------------------------------------------------
    // 5. Glory Play Actions (6-8s duration, 10-20m cadence, no consecutive repeat)
    // -------------------------------------------------------------------------

    @Test
    fun playActions_interval10To20Min_andNoConsecutiveRepeat() {
        assertTrue(NotchBehaviorConfig.PLAY_ACTION_DURATION_MS in 6_000L..8_000L)
        assertEquals(10L * 60_000L, NotchBehaviorConfig.IDLE_PLAY_MIN_MS)
        assertEquals(20L * 60_000L, NotchBehaviorConfig.IDLE_PLAY_MAX_MS)

        val scheduler = NotchGloryIdleScheduler(Random(55L))
        var t = 1_000_000L
        scheduler.tick(t, isScreenOn = true, isVisible = true, isBusyWithMessageOrTimer = false)

        val played = mutableListOf<NotchGloryIdleScheduler.IdleAction>()
        repeat(6) {
            t = scheduler.nextPlayDueAtMs() + 25_000L
            val act = scheduler.tick(
                nowMs = t,
                isScreenOn = true,
                isVisible = true,
                isBusyWithMessageOrTimer = false,
            )
            if (act != null && act.tier == NotchGloryIdleScheduler.Tier.PLAY) {
                if (played.isNotEmpty()) {
                    assertNotEquals("Play action repeated back-to-back!", played.last(), act)
                }
                played.add(act)
                // Let the play action complete on the next tick so cooldown starts cleanly
                t += act.durationMs + 1_000L
                scheduler.tick(
                    nowMs = t,
                    isScreenOn = true,
                    isVisible = true,
                    isBusyWithMessageOrTimer = false,
                )
            }
        }
        assertTrue("Expected multiple play actions to trigger", played.size >= 3)
    }

    // -------------------------------------------------------------------------
    // 6. Notch Appearance Setting & Dimension Parity
    // -------------------------------------------------------------------------

    @Test
    fun appearanceMode_resolvesThemeCorrectly_andRoundTripsJson() {
        assertEquals("dark", NotchTheme.resolveEffectiveThemeMode("follow", "dark"))
        assertEquals("light", NotchTheme.resolveEffectiveThemeMode("follow", "light"))
        assertEquals("light", NotchTheme.resolveEffectiveThemeMode("light", "dark"))
        assertEquals("dark", NotchTheme.resolveEffectiveThemeMode("dark", "light"))

        val cfg = NotchConfig(appearanceMode = NotchConfig.APPEARANCE_DARK, pillSize = NotchConfig.PILL_SIZE_HIGH)
        val decoded = NotchJsonCodec.configFromJson(JSONObject(NotchJsonCodec.configToJson(cfg).toString()))
        assertEquals(NotchConfig.APPEARANCE_DARK, decoded.appearanceMode)
        assertEquals(NotchConfig.PILL_SIZE_HIGH, decoded.pillSize)
    }

    @Test
    fun pillDimensions_allFourPresetsDistinctAndStrictlyOrdered() {
        val low = NotchPillDimensions.forPreset("low")
        val small = NotchPillDimensions.forPreset("small")
        val med = NotchPillDimensions.forPreset("medium")
        val high = NotchPillDimensions.forPreset("high")

        assertTrue(low.heightDp < small.heightDp)
        assertTrue(small.heightDp < med.heightDp)
        assertTrue(med.heightDp < high.heightDp)
        assertTrue(low.glorySizeDp < small.glorySizeDp)
        assertTrue(small.glorySizeDp < med.glorySizeDp)
        assertTrue(med.glorySizeDp < high.glorySizeDp)
    }
}
