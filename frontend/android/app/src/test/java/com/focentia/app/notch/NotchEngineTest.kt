package com.focentia.app.notch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

class NotchEngineTest {

    private val tzDhaka = TimeZone.getTimeZone("Asia/Dhaka")

    private fun epoch(
        year: Int,
        month: Int, // 1..12
        day: Int,
        hour: Int,
        minute: Int,
        zone: TimeZone = tzDhaka,
    ): Long {
        val cal = Calendar.getInstance(zone)
        cal.clear()
        cal.set(year, month - 1, day, hour, minute, 0)
        cal.set(Calendar.MILLISECOND, 0)
        return cal.timeInMillis
    }

    // ------------------------------------------------------------------
    // 1. Timer & Focus Clock-Based Maths
    // ------------------------------------------------------------------

    @Test
    fun countdownComputesFromWallClockWithoutTicks() {
        val t0 = 1_000_000_000L
        val dur = 25L * 60_000L
        val started = NotchTimerMath.startNew(
            mode = NotchFocusState.MODE_FOCUS,
            durationMs = dur,
            taskTitle = "Deep work",
            sessionId = "s-1",
            nowWallMs = t0,
        )

        val mid = NotchTimerMath.compute(started, t0 + 10L * 60_000L)
        assertTrue(mid.active)
        assertTrue(mid.running)
        assertTrue(mid.isCountdown)
        assertEquals(15L * 60_000L, mid.remainingMs)
        assertEquals(10L * 60_000L, mid.elapsedMs)
        assertEquals(0.4f, mid.progressFraction, 0.0001f)
        assertFalse(mid.completedNow)

        val done = NotchTimerMath.compute(started, t0 + 26L * 60_000L)
        assertTrue(done.active)
        assertFalse(done.running)
        assertEquals(0L, done.remainingMs)
        assertEquals(dur, done.elapsedMs)
        assertEquals(1.0f, done.progressFraction, 0.0001f)
        assertTrue(done.completedNow)
    }

    @Test
    fun multiplePauseAndResumeCyclesAccumulateAccurately() {
        val t0 = 10_000_000L
        val dur = 10L * 60_000L // 10 min
        var state = NotchTimerMath.startNew(
            mode = NotchFocusState.MODE_TIMER_COUNTDOWN,
            durationMs = dur,
            taskTitle = "",
            sessionId = "",
            nowWallMs = t0,
        )

        // Run 2 min -> pause for 5 min -> resume
        state = NotchTimerMath.pause(state, t0 + 120_000L)
        val whilePaused = NotchTimerMath.compute(state, t0 + 300_000L)
        assertFalse(whilePaused.running)
        assertEquals(8L * 60_000L, whilePaused.remainingMs)

        state = NotchTimerMath.resume(state, t0 + 420_000L) // +5m paused
        assertEquals(300_000L, state.accumulatedPausedMs)
        assertEquals(t0 + dur + 300_000L, state.endsAtWallMs)

        // Run 3 more min (total 5 min active elapsed, at t0 + 600_000L)
        val afterSecondRun = NotchTimerMath.compute(state, t0 + 600_000L)
        assertEquals(5L * 60_000L, afterSecondRun.elapsedMs)
        assertEquals(5L * 60_000L, afterSecondRun.remainingMs)

        // Pause again for 1 min -> resume -> check completion
        state = NotchTimerMath.pause(state, t0 + 600_000L)
        state = NotchTimerMath.resume(state, t0 + 660_000L)
        assertEquals(360_000L, state.accumulatedPausedMs)

        val endSnap = NotchTimerMath.compute(state, t0 + dur + 360_000L)
        assertTrue(endSnap.completedNow)
        assertEquals(0L, endSnap.remainingMs)
    }

    @Test
    fun stopwatchCountsUpAndFreezesWhilePaused() {
        val t0 = 50_000_000L
        var sw = NotchTimerMath.startNew(
            mode = NotchFocusState.MODE_TIMER_STOPWATCH,
            durationMs = 0L,
            taskTitle = "",
            sessionId = "",
            nowWallMs = t0,
        )

        val snap1 = NotchTimerMath.compute(sw, t0 + 75_000L)
        assertTrue(snap1.active)
        assertFalse(snap1.isCountdown)
        assertEquals(75_000L, snap1.elapsedMs)
        assertFalse(snap1.completedNow)

        sw = NotchTimerMath.pause(sw, t0 + 75_000L)
        val snapPaused = NotchTimerMath.compute(sw, t0 + 200_000L)
        assertFalse(snapPaused.running)
        assertEquals(75_000L, snapPaused.elapsedMs)

        sw = NotchTimerMath.resume(sw, t0 + 200_000L)
        val snap2 = NotchTimerMath.compute(sw, t0 + 225_000L)
        assertTrue(snap2.running)
        assertEquals(100_000L, snap2.elapsedMs)
    }

    @Test
    fun formatting12HourOverdueAndLateNightRules() {
        assertEquals("9:05 AM", NotchTimerMath.format12HourTime("09:05", isBn = false))
        assertEquals("12:30 PM", NotchTimerMath.format12HourTime("12:30", isBn = false))
        assertEquals("12:00 AM", NotchTimerMath.format12HourTime("00:00", isBn = false))
        assertEquals("সকাল ৯:০৫", NotchTimerMath.format12HourTime("09:05", isBn = true))
        assertEquals("দুপুর ১:১৫", NotchTimerMath.format12HourTime("13:15", isBn = true))

        val now = epoch(2026, 12, 15, 14, 0)
        assertTrue(
            NotchTimerMath.isTaskOverdue(
                NotchTaskItem(id = 1, title = "Past time", time = "13:30", date = "2026-12-15", completed = false),
                now,
                tzDhaka,
            )
        )
        assertFalse(
            NotchTimerMath.isTaskOverdue(
                NotchTaskItem(id = 2, title = "Done task", time = "09:00", date = "2026-12-15", completed = true),
                now,
                tzDhaka,
            )
        )
        assertFalse(
            NotchTimerMath.isTaskOverdue(
                NotchTaskItem(id = 3, title = "Later today", time = "16:00", date = "2026-12-15", completed = false),
                now,
                tzDhaka,
            )
        )

        assertTrue(NotchTimerMath.isLateNight(epoch(2026, 12, 15, 23, 15), tzDhaka))
        assertTrue(NotchTimerMath.isLateNight(epoch(2026, 12, 15, 3, 45), tzDhaka))
        assertFalse(NotchTimerMath.isLateNight(epoch(2026, 12, 15, 5, 0), tzDhaka))
        assertFalse(NotchTimerMath.isLateNight(epoch(2026, 12, 15, 22, 59), tzDhaka))
    }

    // ------------------------------------------------------------------
    // 2. Action Queue Deduplication & Last-Write-Wins Reconciliation
    // ------------------------------------------------------------------

    @Test
    fun actionQueueDeduplicatesActionIdAndCollapsesTaskTogglesLww() {
        val a1 = NotchActionItem(
            actionId = "act-1",
            type = "tick_task",
            taskId = 42L,
            completed = true,
            clientTsMs = 1_000L,
        )
        val a2 = NotchActionItem(
            actionId = "act-2",
            type = "tick_task",
            taskId = 42L,
            completed = false,
            clientTsMs = 2_000L,
        )
        val focusAct = NotchActionItem(
            actionId = "act-3",
            type = "focus_start",
            durationMinutes = 25,
            sessionId = "s-1",
            clientTsMs = 1_500L,
        )

        var queue = emptyList<NotchActionItem>()
        queue = NotchActionQueueEngine.enqueue(queue, a1)
        // Duplicate actionId ignored
        queue = NotchActionQueueEngine.enqueue(queue, a1.copy(completed = false))
        assertEquals(1, queue.size)
        assertTrue(queue[0].completed)

        // Interleave focus action + newer toggle on same taskId -> older tick replaced, sorted chronologically
        queue = NotchActionQueueEngine.enqueue(queue, focusAct)
        queue = NotchActionQueueEngine.enqueue(queue, a2)

        assertEquals(2, queue.size)
        assertEquals("act-3", queue[0].actionId)
        assertEquals("act-2", queue[1].actionId)
        assertFalse(queue[1].completed)

        // Out-of-order older tick must not overwrite newer tick
        val staleTick = NotchActionItem(
            actionId = "act-stale",
            type = "tick_task",
            taskId = 42L,
            completed = true,
            clientTsMs = 1_200L,
        )
        val afterStale = NotchActionQueueEngine.enqueue(queue, staleTick)
        // Only act-2 matches task 42 with clientTsMs > 1_200L, wait: verify enqueue keeps act-2 as newest
        val tasks = listOf(NotchTaskItem(id = 42L, title = "Task 42", completed = false, updatedAtMs = 500L))
        val reconciled = NotchActionQueueEngine.applySnapshotWithPendingActions(tasks, afterStale)
        assertFalse(reconciled[0].completed)
        assertEquals(2_000L, reconciled[0].updatedAtMs)
    }

    @Test
    fun applySnapshotRespectsNewerSnapshotTimestampOverStaleQueuedTick() {
        val snapshot = listOf(
            NotchTaskItem(id = 10L, title = "App edited later", completed = true, updatedAtMs = 5_000L),
            NotchTaskItem(id = 11L, title = "Notch edited later", completed = false, updatedAtMs = 1_000L),
        )
        val pending = listOf(
            NotchActionItem(actionId = "q1", type = "tick_task", taskId = 10L, completed = false, clientTsMs = 3_000L),
            NotchActionItem(actionId = "q2", type = "tick_task", taskId = 11L, completed = true, clientTsMs = 4_000L),
        )

        val result = NotchActionQueueEngine.applySnapshotWithPendingActions(snapshot, pending)
        assertTrue(result[0].completed)
        assertEquals(5_000L, result[0].updatedAtMs)
        assertTrue(result[1].completed)
        assertEquals(4_000L, result[1].updatedAtMs)
    }

    @Test
    fun addTaskActionMergesOptimisticallyWithoutDuplicatesAndSupportsTicks() {
        val snapshot = listOf(
            NotchTaskItem(id = 1L, title = "Existing task", time = "09:00", date = "2026-12-15", completed = false, updatedAtMs = 1_000L)
        )
        val addAct = NotchActionItem(
            actionId = "add-1",
            type = "add_task",
            taskId = 99L,
            taskTitle = "Read Deep Work",
            taskTime = "18:30",
            taskDate = "2026-12-15",
            clientTsMs = 2_000L,
        )
        val tickNewAct = NotchActionItem(
            actionId = "tick-99",
            type = "tick_task",
            taskId = 99L,
            completed = true,
            clientTsMs = 3_000L,
        )

        var queue = emptyList<NotchActionItem>()
        queue = NotchActionQueueEngine.enqueue(queue, addAct)
        queue = NotchActionQueueEngine.enqueue(queue, addAct.copy(actionId = "add-dup"))
        queue = NotchActionQueueEngine.enqueue(queue, tickNewAct)

        val merged = NotchActionQueueEngine.applySnapshotWithPendingActions(snapshot, queue)
        assertEquals(2, merged.size)
        val added = merged.first { it.id == 99L }
        assertEquals("Read Deep Work", added.title)
        assertEquals("18:30", added.time)
        assertTrue(added.completed)

        // Once the app round-trips task 99 in snapshot, pending add_task does not duplicate it
        val roundTripped = NotchActionQueueEngine.applySnapshotWithPendingActions(merged, queue)
        assertEquals(2, roundTripped.size)
    }

    @Test
    fun motivationHas30MessagesRotatesDailyAndIdlePromptNeverSaysZeroTasks() {
        assertEquals(30, NotchMotivation.DEEP_WORK_MESSAGES.size)
        val day1 = epoch(2026, 12, 15, 10, 0)
        val day1Later = epoch(2026, 12, 15, 21, 0)
        val day2 = epoch(2026, 12, 16, 10, 0)

        assertEquals(
            NotchMotivation.getDailyMessage(day1, isBn = false, zone = tzDhaka),
            NotchMotivation.getDailyMessage(day1Later, isBn = false, zone = tzDhaka),
        )
        assertTrue(
            NotchMotivation.getDailyMessage(day1, isBn = false, zone = tzDhaka) !=
                NotchMotivation.getDailyMessage(day2, isBn = false, zone = tzDhaka)
        )
        assertTrue(NotchMotivation.getDailyMessage(day1, isBn = true, zone = tzDhaka).isNotBlank())

        for (slot in 0 until 12) {
            val t = day1 + slot * 20L * 60_000L
            val en = NotchMotivation.getIdlePillPrompt(t, isBn = false)
            val bn = NotchMotivation.getIdlePillPrompt(t, isBn = true)
            assertFalse(en.contains("0 task", ignoreCase = true))
            assertFalse(bn.contains("০ কাজ"))
        }
    }

    @Test
    fun weatherCachePolicyAndMetNorwayParsing() {
        val cfg = NotchConfig(weatherCity = "Dhaka", weatherLat = 23.81, weatherLon = 90.41)
        val t0 = 1_700_000_000_000L
        assertEquals("Dhaka", NotchWeatherService.effectiveCity(NotchConfig(weatherCity = "")))
        assertTrue(NotchWeatherService.shouldRefresh(null, cfg, t0))
        assertTrue(NotchWeatherService.shouldRefresh(null, NotchConfig(weatherCity = ""), t0))

        val sampleJson = """
            {"properties":{"timeseries":[{"data":{"instant":{"details":{"air_temperature":27.6}},"next_1_hours":{"summary":{"symbol_code":"partlycloudy_day"}}}}]}}
        """.trimIndent()
        val parsed = NotchWeatherService.parseMetNorwayCompactJson("Dhaka", sampleJson, t0)
        assertTrue(parsed != null && parsed.valid)
        assertEquals(28, parsed!!.tempC)
        assertEquals("Cloudy", NotchWeatherService.formatCondition(parsed.symbolCode, parsed.tempC, isBn = false))
        assertEquals("গরম", NotchWeatherService.formatCondition("clearsky_day", 34, isBn = true))
        assertEquals("Cold", NotchWeatherService.formatCondition("clearsky_day", 12, isBn = false))
        assertEquals("Rain", NotchWeatherService.formatCondition("lightrain_day", 24, isBn = false))

        assertFalse(NotchWeatherService.shouldRefresh(parsed, cfg, t0 + 30L * 60_000L))
        assertTrue(NotchWeatherService.shouldRefresh(parsed, cfg, t0 + 61L * 60_000L))
        // Offline fallback keeps last known value usable
        assertTrue(NotchWeatherService.isCacheUsable(parsed, cfg, t0 + 10L * 60L * 60_000L))

        val headerExpiry = NotchWeatherService.parseExpiryMs("max-age=7200", null, t0)
        assertEquals(t0 + 7_200_000L, headerExpiry)
    }

    @Test
    fun gloryMoodRotationListAndIntervalAreValid() {
        assertEquals(6, NotchGloryView.CUTE_ROTATION_MOODS.size)
        assertTrue(NotchGloryView.CUTE_ROTATION_MOODS.contains(NotchGloryMood.HAPPY))
        assertTrue(NotchGloryView.CUTE_ROTATION_MOODS.contains(NotchGloryMood.PLAYFUL))
        assertTrue(NotchGloryView.CUTE_ROTATION_MOODS.contains(NotchGloryMood.CARING))
        assertTrue(NotchGloryView.CUTE_ROTATION_MOODS.contains(NotchGloryMood.THINKING))
        assertTrue(NotchGloryView.CUTE_ROTATION_MOODS.contains(NotchGloryMood.CURIOUS))
        assertTrue(NotchGloryView.CUTE_ROTATION_MOODS.contains(NotchGloryMood.PROUD))
        assertTrue(NotchGloryView.MOOD_ROTATE_INTERVAL_MS in 20_000L..30_000L)
        assertEquals(4, NotchTab.values().size)
        assertTrue(NotchTab.values().contains(NotchTab.GLORY_AI))
    }

    @Test
    fun historyMergesFocusAndTimerDoneActionsWithoutDuplicates() {
        val snap = listOf(
            NotchHistoryItem(
                id = "s-1",
                sessionType = "focus",
                taskName = "Deep Work",
                durationMinutes = 25,
                elapsedSeconds = 1500L,
                completedAtMs = 1_000L,
                date = "2026-12-15",
            )
        )
        val pending = listOf(
            NotchActionItem(
                actionId = "a-dup",
                type = "focus_done",
                sessionId = "s-1",
                taskTitle = "Deep Work",
                durationMinutes = 25,
                elapsedSeconds = 1500L,
                clientTsMs = 1_000L,
            ),
            NotchActionItem(
                actionId = "a-timer",
                type = "timer_done",
                sessionId = "timer-1",
                taskTitle = "Countdown",
                durationMinutes = 10,
                elapsedSeconds = 600L,
                clientTsMs = 2_000L,
            )
        )
        val merged = NotchActionQueueEngine.mergeHistoryWithPendingActions(snap, pending, "2026-12-15")
        assertEquals(2, merged.size)
        assertEquals("timer-1", merged[0].id)
        assertEquals("timer", merged[0].sessionType)
        assertEquals("s-1", merged[1].id)
    }

    @Test
    fun configCodecRoundTripsV2Fields() {
        val orig = NotchConfig(
            enabled = true,
            themeMode = "dark",
            pillSize = NotchConfig.PILL_SIZE_MEDIUM,
            weatherCity = "Dhaka",
            weatherLat = 23.8103,
            weatherLon = 90.4125,
            customFocusMinutes = 40,
            language = "bn",
            accentHex = "#3B82F6",
        )
        val roundTrip = NotchJsonCodec.configFromJson(NotchJsonCodec.configToJson(orig))
        assertEquals(orig.themeMode, roundTrip.themeMode)
        assertEquals(orig.pillSize, roundTrip.pillSize)
        assertEquals(orig.weatherCity, roundTrip.weatherCity)
        assertEquals(orig.customFocusMinutes, roundTrip.customFocusMinutes)
        assertEquals(orig.language, roundTrip.language)
    }
}
