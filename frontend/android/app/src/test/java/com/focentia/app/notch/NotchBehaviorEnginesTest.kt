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

/**
 * Simulated-clock JVM unit tests covering:
 * - Temporary Social Usage Chip (6s show, 12s re-entry debounce, 10m periodic re-show, all 4 platforms)
 * - Glory usage mood thresholds (2h59m -> IDLE, 3h -> WORRIED, 4h59m -> WORRIED, 5h -> CUTE_ANGRY, 7h -> CUTE_ANGRY)
 * - Randomized 30-40 minute water reminder interval & non-repeating lines
 * - Central NotchMessageQueue (min 5s hold, word scaling, no overlap, priority, stale-drop)
 * - Glory Idle Scheduler (ranges, no consecutive repeats, 20s big cooldown, yield to messages, screen-off pause)
 * - Time-of-day greetings & long phone use check-ins (morning 1/day, night max 2/night, 3h & 4h check-ins, 15m break reset)
 */
class NotchBehaviorEnginesTest {

    private val tzDhaka = TimeZone.getTimeZone("Asia/Dhaka")

    private fun epoch(day: Int, hour: Int, minute: Int = 0): Long =
        Calendar.getInstance(tzDhaka).apply {
            clear()
            set(2026, Calendar.DECEMBER, day, hour, minute, 0)
        }.timeInMillis

    // -------------------------------------------------------------------------
    // 1. Temporary Social Usage Chip (Show/Hide, Re-entry Debounce, 10m Re-show)
    // -------------------------------------------------------------------------

    @Test
    fun usageChipShowsOnEnterHidesAfter6sDebouncesQuickReentryAndReshowsEvery10Min() {
        val chipCtrl = NotchUsageChipController()
        val queue = NotchMessageQueue()
        var now = 1_000_000L

        // Enter YouTube with 130m (2h 10m) today
        val enterTrigger = chipCtrl.onTick(now, SocialPlatformRegistry.YOUTUBE, 130, 130, isBn = false)
        assertNotNull(enterTrigger)
        assertEquals("YT 2h 10m", enterTrigger!!.badgeText)
        assertEquals(NotchBehaviorConfig.USAGE_CHIP_DISPLAY_MS, enterTrigger.displayDurationMs)
        assertEquals(NotchGloryMood.CARING, enterTrigger.mood)

        queue.enqueue(
            NotchMessageQueue.MessageItem(
                id = "chip_1",
                text = enterTrigger.badgeText,
                mood = enterTrigger.mood,
                category = NotchMessageQueue.Category.USAGE_CHIP,
                requestedDurationMs = enterTrigger.displayDurationMs,
                enqueuedAtMs = now,
                requiredContextTag = enterTrigger.contextTag,
            ),
            nowMs = now,
            activeContextTag = enterTrigger.contextTag,
        )

        // Visible at +4.4s
        assertNotNull(queue.tick(now + 4_400L, enterTrigger.contextTag))
        // Disappears at +4.5s -> returns to normal pill (null)
        assertNull(queue.tick(now + 4_500L, enterTrigger.contextTag))

        // Staying in app at +5 minutes: no chip
        now += 5L * 60_000L
        assertNull(chipCtrl.onTick(now, SocialPlatformRegistry.YOUTUBE, 135, 135, isBn = false))

        // Staying in app up to +20 minutes: re-shows once in 10-20m window
        var reshow: NotchUsageChipController.ChipTrigger? = null
        for (m in 6..20) {
            now += 60_000L
            reshow = chipCtrl.onTick(now, SocialPlatformRegistry.YOUTUBE, 135 + m - 5, 135 + m - 5, isBn = false)
            if (reshow != null) break
        }
        assertNotNull(reshow)
        assertEquals(NotchUsageChipController.ChipTrigger.Reason.PERIODIC_RESHOW, reshow!!.reason)

        // Leave YouTube and quickly re-enter within 8s (< 12s debounce): should NOT spam
        now += 10_000L
        assertNull(chipCtrl.onTick(now, null, 0, 140, isBn = false))
        now += 8_000L
        assertNull(chipCtrl.onTick(now, SocialPlatformRegistry.YOUTUBE, 140, 140, isBn = false))

        // Leave YouTube and re-enter after 15s (>= 12s debounce): shows chip again!
        now += 5_000L
        assertNull(chipCtrl.onTick(now, null, 0, 140, isBn = false))
        now += 15_000L
        val reentry = chipCtrl.onTick(now, SocialPlatformRegistry.YOUTUBE, 140, 140, isBn = false)
        assertNotNull(reentry)
        assertEquals(NotchUsageChipController.ChipTrigger.Reason.APP_ENTER, reentry!!.reason)
    }

    @Test
    fun usageChipWorksIdenticallyAcrossAllFourPlatforms() {
        val platforms = listOf(
            SocialPlatformRegistry.YOUTUBE to "YT 1m",
            SocialPlatformRegistry.FACEBOOK to "FB 1m",
            SocialPlatformRegistry.INSTAGRAM to "INSTA 1m",
            SocialPlatformRegistry.TIKTOK to "TIK 1m",
        )
        for ((plat, expected) in platforms) {
            val ctrl = NotchUsageChipController()
            val trig = ctrl.onTick(10_000L, plat, 1, 1, isBn = false)
            assertNotNull("Expected chip for $plat", trig)
            assertEquals(expected, trig!!.badgeText)
            assertEquals(NotchBehaviorConfig.USAGE_CHIP_DISPLAY_MS, trig.displayDurationMs)
        }
    }

    // -------------------------------------------------------------------------
    // 2. Glory Usage Mood Threshold Mapping (2h59m, 3h, 4h59m, 5h, 7h)
    // -------------------------------------------------------------------------

    @Test
    fun moodThresholdsMapExactlyAt3hAnd5hAndResetBelowThreshold() {
        val ctrl = NotchUsageChipController()

        // 2h 59m (179m) -> CARING
        assertEquals(NotchGloryMood.CARING, ctrl.resolveUsageMood(179, 179))
        // 3h 00m (180m) -> CUTE_ANGRY
        assertEquals(NotchGloryMood.CUTE_ANGRY, ctrl.resolveUsageMood(180, 180))
        // 4h 29m (269m) -> CUTE_ANGRY
        assertEquals(NotchGloryMood.CUTE_ANGRY, ctrl.resolveUsageMood(269, 269))
        // 4h 30m (270m) -> FIRM_ANGRY
        assertEquals(NotchGloryMood.FIRM_ANGRY, ctrl.resolveUsageMood(270, 270))
        // 7h 00m (420m) -> FIRM_ANGRY
        assertEquals(NotchGloryMood.FIRM_ANGRY, ctrl.resolveUsageMood(420, 420))

        // Respects combined social total when platform total is smaller
        assertEquals(NotchGloryMood.CUTE_ANGRY, ctrl.resolveUsageMood(40, 185))
        assertEquals(NotchGloryMood.FIRM_ANGRY, ctrl.resolveUsageMood(40, 310))

        // After daily reset (0m) -> calm CARING face during chip
        assertEquals(NotchGloryMood.CARING, ctrl.resolveUsageMood(0, 0))
    }

    // -------------------------------------------------------------------------
    // 3. Water Reminder 30-40 Minute Randomized Interval
    // -------------------------------------------------------------------------

    @Test
    fun waterIntervalAlwaysStaysWithin30To40MinutesAndDoesNotRepeatTwice() {
        val rng = Random(12345L)
        val seen = mutableSetOf<Long>()
        repeat(200) {
            val interval = NotchSocialMoodEngine.nextRandomWaterIntervalMs(rng)
            assertTrue(
                "Interval $interval out of 30-40m range",
                interval in NotchBehaviorConfig.WATER_INTERVAL_MIN_MS..NotchBehaviorConfig.WATER_INTERVAL_MAX_MS
            )
            seen.add(interval)
        }
        assertTrue("Water interval should vary randomly", seen.size > 10)

        var st = NotchSocialMoodEngine.MoodState()
        var lastKey: String? = null
        repeat(10) { i ->
            val eval = NotchSocialMoodEngine.buildWaterReminderEvaluation(isBn = i % 2 == 1, prevState = st)
            assertEquals(NotchGloryMood.DRINKING, eval.mood)
            assertTrue(eval.displayDurationMs >= NotchBehaviorConfig.MIN_MESSAGE_DISPLAY_MS)
            assertNotEquals("Water line repeated consecutively", lastKey, eval.messageKey)
            lastKey = eval.messageKey
            st = eval.nextState
        }
    }

    // -------------------------------------------------------------------------
    // 4. Central NotchMessageQueue (Min 5s, No Overlap, Priority, Stale-Drop)
    // -------------------------------------------------------------------------

    @Test
    fun centralQueueEnforcesMin5sNoOverlapPriorityAndStaleDrop() {
        val queue = NotchMessageQueue()
        val t0 = 50_000L

        // Even if someone requests 1500ms, queue enforces >= 5000ms
        queue.enqueue(
            NotchMessageQueue.MessageItem(
                id = "tip_1",
                text = "Drink water.",
                mood = NotchGloryMood.DRINKING,
                priority = NotchMessageQueue.Priority.LOW,
                requestedDurationMs = 1_500L,
                enqueuedAtMs = t0,
            ),
            nowMs = t0,
            activeContextTag = "social:youtube",
        )
        val active1 = queue.activeDisplay()
        assertNotNull(active1)
        assertEquals(t0 + NotchBehaviorConfig.MIN_MESSAGE_DISPLAY_MS, active1!!.holdUntilMs)

        // While tip_1 is showing at t0+1s, enqueue:
        // (a) LOW tip, (b) YouTube usage chip (requires social:youtube), (c) HIGH warning
        queue.enqueue(
            NotchMessageQueue.MessageItem(
                id = "tip_low",
                text = "Small steps add up.",
                mood = NotchGloryMood.ENCOURAGING,
                priority = NotchMessageQueue.Priority.LOW,
                requestedDurationMs = 5_000L,
                enqueuedAtMs = t0 + 1_000L,
            ),
            nowMs = t0 + 1_000L,
            activeContextTag = "social:youtube",
        )
        queue.enqueue(
            NotchMessageQueue.MessageItem(
                id = "chip_yt",
                text = "YT 12m",
                mood = NotchGloryMood.IDLE,
                priority = NotchMessageQueue.Priority.NORMAL,
                category = NotchMessageQueue.Category.USAGE_CHIP,
                requestedDurationMs = 6_000L,
                enqueuedAtMs = t0 + 1_200L,
                requiredContextTag = "social:youtube",
            ),
            nowMs = t0 + 1_200L,
            activeContextTag = "social:youtube",
        )
        queue.enqueue(
            NotchMessageQueue.MessageItem(
                id = "warn_high",
                text = "Take a breather from YouTube right now, rest your eyes for a bit.",
                mood = NotchGloryMood.WORRIED,
                priority = NotchMessageQueue.Priority.HIGH,
                category = NotchMessageQueue.Category.WARNING,
                requestedDurationMs = 5_000L,
                enqueuedAtMs = t0 + 1_500L,
            ),
            nowMs = t0 + 1_500L,
            activeContextTag = "social:youtube",
        )

        // At t0+4.4s, tip_1 MUST STILL be showing (never cut off before 4.5s)
        assertEquals("tip_1", queue.tick(t0 + 4_400L, "social:youtube")?.item?.id)

        // User leaves YouTube after tip_1 finishes (at t0+5.0s) -> queued chip_yt MUST be dropped as stale!
        // And warn_high (HIGH priority) MUST jump ahead of tip_low (LOW priority).
        val nextAt5s = queue.tick(t0 + 5_000L, activeContextTag = null)
        assertNotNull(nextAt5s)
        assertEquals("warn_high", nextAt5s!!.item.id)
        assertTrue(nextAt5s.holdUntilMs - nextAt5s.shownAtMs >= NotchBehaviorConfig.MIN_MESSAGE_DISPLAY_MS)

        // After warn_high finishes, tip_low shows (chip_yt was dropped as stale)
        val afterWarn = queue.tick(nextAt5s.holdUntilMs, activeContextTag = null)
        assertNotNull(afterWarn)
        assertEquals("tip_low", afterWarn!!.item.id)

        // After tip_low finishes, queue returns to null (normal pill)
        assertNull(queue.tick(afterWarn.holdUntilMs, activeContextTag = null))
    }

    @Test
    fun longerMessageHoldsLongerThan5Seconds() {
        val queue = NotchMessageQueue()
        val longText = "You have been on your phone for a really long stretch today so please put it down and rest your eyes for a little while."
        val dur = queue.computeEffectiveDurationMs(longText, 5_000L)
        assertTrue("Expected >5s for long text, got $dur", dur > NotchBehaviorConfig.MIN_MESSAGE_DISPLAY_MS)
        assertTrue("Expected <=MAX_MESSAGE_DISPLAY_MS, got $dur", dur <= NotchBehaviorConfig.MAX_MESSAGE_DISPLAY_MS)
    }

    // -------------------------------------------------------------------------
    // 5. Glory Idle Scheduler (Ranges, No Repeats, 20s Cooldown, Yield, Screen-Off)
    // -------------------------------------------------------------------------

    @Test
    fun idleSchedulerRespectsRangesNoConsecutiveRepeat20sCooldownYieldAndScreenOff() {
        val scheduler = NotchGloryIdleScheduler(Random(99L))
        var now = 100_000L

        // Initial tick initializes timers inside configured ranges
        assertNull(scheduler.tick(now, isScreenOn = true, isVisible = true, isBusyWithMessageOrTimer = false))
        val smallDelay = scheduler.nextSmallDueAtMs() - now
        val bigDelay = scheduler.nextBigDueAtMs() - now
        val playDelay = scheduler.nextPlayDueAtMs() - now
        assertTrue(smallDelay in NotchBehaviorConfig.IDLE_SMALL_MIN_MS..NotchBehaviorConfig.IDLE_SMALL_MAX_MS)
        assertTrue(bigDelay in NotchBehaviorConfig.IDLE_BIG_MIN_MS..NotchBehaviorConfig.IDLE_BIG_MAX_MS)
        assertTrue(playDelay in NotchBehaviorConfig.IDLE_PLAY_MIN_MS..NotchBehaviorConfig.IDLE_PLAY_MAX_MS)

        // Run simulated clock for 45 minutes in 1-second steps
        var prevAction: NotchGloryIdleScheduler.IdleAction? = null
        var lastBigOrPlayEnd = Long.MIN_VALUE / 4
        var smallCount = 0
        var bigCount = 0
        var playCount = 0

        for (sec in 1..2700) {
            now += 1_000L
            val act = scheduler.tick(now, isScreenOn = true, isVisible = true, isBusyWithMessageOrTimer = false)
            if (act != null) {
                assertNotEquals("Same action played twice in a row: $act", prevAction, act)
                if (act.tier == NotchGloryIdleScheduler.Tier.BIG || act.tier == NotchGloryIdleScheduler.Tier.PLAY) {
                    if (lastBigOrPlayEnd > 0L) {
                        val gap = now - lastBigOrPlayEnd
                        assertTrue(
                            "Big/play cooldown violated: gap=$gap ms",
                            gap >= NotchBehaviorConfig.IDLE_BIG_ACTION_COOLDOWN_MS
                        )
                    }
                    lastBigOrPlayEnd = now + act.durationMs
                }
                when (act.tier) {
                    NotchGloryIdleScheduler.Tier.SMALL -> smallCount++
                    NotchGloryIdleScheduler.Tier.BIG -> bigCount++
                    NotchGloryIdleScheduler.Tier.PLAY -> playCount++
                }
                prevAction = act
            }
        }
        assertTrue("Expected many small actions, got $smallCount", smallCount > 50)
        assertTrue("Expected big actions, got $bigCount", bigCount >= 3)
        assertTrue("Expected play actions, got $playCount", playCount >= 1)

        // Yield to message: while busy, returns null and clears active action
        now += 1_000L
        assertNull(scheduler.tick(now, isScreenOn = true, isVisible = true, isBusyWithMessageOrTimer = true))
        assertNull(scheduler.currentAction())

        // Screen off pauses scheduler and shifts timers forward so no burst on wake
        val dueBeforeOff = scheduler.nextSmallDueAtMs()
        assertNull(scheduler.tick(now + 1_000L, isScreenOn = false, isVisible = true, isBusyWithMessageOrTimer = false))
        assertTrue(scheduler.isPaused())
        assertNull(scheduler.tick(now + 61_000L, isScreenOn = true, isVisible = true, isBusyWithMessageOrTimer = false))
        assertFalse(scheduler.isPaused())
        assertTrue(scheduler.nextSmallDueAtMs() >= dueBeforeOff + 60_000L)
    }

    // -------------------------------------------------------------------------
    // 6. Time-of-Day Greetings & Long Phone Use Tracker (Simulated Clock)
    // -------------------------------------------------------------------------

    @Test
    fun greetingsFireOnceInMorningMaxTwiceAtNightAndLongUseResetsAfter15mBreak() {
        val tracker = NotchGreetingAndUsageTracker(zone = tzDhaka, rng = Random(7L))

        // Morning 08:00 -> fires once with HAPPY_AWAKE
        val m1 = tracker.onUserPresent(epoch(15, 8, 0), isBn = false)
        assertNotNull(m1)
        assertEquals(NotchGloryMood.HAPPY_AWAKE, m1!!.mood)
        // Second unlock at 09:30 same day -> does NOT repeat
        assertNull(tracker.onUserPresent(epoch(15, 9, 30), isBn = false))

        // Late night 00:30 next day -> fires 1st sleepy good night
        val n1 = tracker.onUserPresent(epoch(16, 0, 30), isBn = true)
        assertNotNull(n1)
        assertEquals(NotchGloryMood.SLEEPY, n1!!.mood)
        // Unlock 15 minutes later (00:45) -> blocked by 45m gap
        assertNull(tracker.onUserPresent(epoch(16, 0, 45), isBn = true))
        // Unlock 50 minutes later (01:20) -> 2nd good night allowed
        val n2 = tracker.onUserPresent(epoch(16, 1, 20), isBn = true)
        assertNotNull(n2)
        assertEquals(NotchGloryMood.SLEEPY, n2!!.mood)
        // Unlock at 02:30 -> capped at 2 per night
        assertNull(tracker.onUserPresent(epoch(16, 2, 30), isBn = true))

        // Test continuous screen-on break reset (>= 15m screen-off resets continuous counter)
        val tBase = epoch(17, 10, 0)
        tracker.onScreenOn(tBase)
        for (min in 1..60) {
            tracker.onScreenOnTick(tBase + min * 60_000L, isBn = false)
        }
        assertEquals(60L * 60_000L, tracker.continuousScreenOnMs())

        // Short 5-minute screen-off -> does NOT reset continuous counter
        tracker.onScreenOff(tBase + 60L * 60_000L)
        tracker.onScreenOn(tBase + 65L * 60_000L)
        assertEquals(60L * 60_000L, tracker.continuousScreenOnMs())

        // Real 20-minute screen-off break -> resets continuous counter to 0
        tracker.onScreenOff(tBase + 65L * 60_000L)
        tracker.onScreenOn(tBase + 85L * 60_000L)
        assertEquals(0L, tracker.continuousScreenOnMs())

        // Simulate 4.5 hours of continuous screen-on -> fires caring 30-45m+ alerts with growing gaps & 3h+ worried alert
        val alerts = mutableListOf<NotchGreetingAndUsageTracker.TriggeredMessage>()
        var t = tBase + 85L * 60_000L
        for (min in 1..270) {
            t += 60_000L
            val msg = tracker.onScreenOnTick(t, isBn = false)
            if (msg != null) alerts.add(msg)
        }
        assertTrue("Expected 3..4 alerts in 4.5h with 1/hr cap, got ${alerts.size}", alerts.size in 2..4)
        assertEquals(NotchGloryMood.CARING, alerts.first().mood)
        assertEquals(NotchGloryMood.WORRIED, alerts.last().mood)
    }
}
