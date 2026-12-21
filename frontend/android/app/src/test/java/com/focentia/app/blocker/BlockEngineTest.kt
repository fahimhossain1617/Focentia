package com.focentia.app.blocker

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

class BlockEngineTest {

    private val tzDhaka = TimeZone.getTimeZone("Asia/Dhaka")
    private val ig = "com.instagram.android"
    private val yt = "com.google.android.youtube"
    private val fb = "com.facebook.katana"
    private val own = "com.focentia.app"
    private val safeList = setOf(
        own,
        "com.android.systemui",
        "com.android.settings",
        "com.google.android.dialer",
        "com.google.android.inputmethod.latin",
        "android",
    )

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

    @Test
    fun masterSwitchOffNeverBlocks() {
        val cfg = BlockerConfig(
            enabled = false,
            focusModeEnabled = true,
            focusApps = setOf(ig),
            alwaysApps = setOf(yt),
            schedules = listOf(BlockSchedule(id = "s1", days = ALL_DAYS, startMin = 0, endMin = 1439, apps = setOf(fb), useFocusApps = false)),
        )
        val focus = FocusState(active = true, phase = FocusState.PHASE_FOCUS, endsAtMillis = 0L, startedAtMillis = 1_000_000L)
        val engine = BlockEngine(cfg, focus, safeList, own)
        val now = 2_000_000L

        assertFalse(engine.isBlocked(ig, now, tzDhaka).blocked)
        assertFalse(engine.isBlocked(yt, now, tzDhaka).blocked)
        assertFalse(engine.isBlocked(fb, now, tzDhaka).blocked)
    }

    @Test
    fun safeListAndOwnPackageNeverBlocked() {
        val cfg = BlockerConfig(
            enabled = true,
            alwaysApps = safeList + ig,
            focusApps = safeList + ig,
        )
        val focus = FocusState(active = true, phase = FocusState.PHASE_FOCUS, endsAtMillis = 0L, startedAtMillis = 1_000_000L)
        val engine = BlockEngine(cfg, focus, safeList, own)
        val now = 2_000_000L

        for (pkg in safeList) {
            assertFalse("Safe package $pkg should never be blocked", engine.isBlocked(pkg, now, tzDhaka).blocked)
        }
        assertFalse(engine.isBlocked("", now, tzDhaka).blocked)
        assertTrue(engine.isBlocked(ig, now, tzDhaka).blocked)
    }

    @Test
    fun alwaysBlockWorksWithoutFocusOrSchedule() {
        val cfg = BlockerConfig(
            enabled = true,
            alwaysApps = setOf(yt),
            focusApps = setOf(ig),
        )
        val engine = BlockEngine(cfg, FocusState(active = false), safeList, own)
        val now = epoch(2026, 12, 7, 12, 0)

        val dYt = engine.isBlocked(yt, now, tzDhaka)
        assertTrue(dYt.blocked)
        assertEquals(BlockReason.ALWAYS, dYt.reason)

        assertFalse(engine.isBlocked(ig, now, tzDhaka).blocked)
    }

    @Test
    fun focusActiveCountdownAndAutoExpiry() {
        val start = epoch(2026, 12, 7, 10, 0)
        val endsAt = start + 25 * 60_000L
        val cfg = BlockerConfig(
            enabled = true,
            focusModeEnabled = true,
            focusApps = setOf(ig),
        )
        val focus = FocusState(
            active = true,
            phase = FocusState.PHASE_FOCUS,
            endsAtMillis = endsAt,
            startedAtMillis = start,
        )
        val engine = BlockEngine(cfg, focus, safeList, own)

        val during = engine.isBlocked(ig, start + 60_000L, tzDhaka)
        assertTrue(during.blocked)
        assertEquals(BlockReason.FOCUS, during.reason)
        assertEquals(endsAt, during.focusEndsAtMillis)

        // At exact expiry or after -> treated as ended automatically
        assertFalse(engine.isBlocked(ig, endsAt, tzDhaka).blocked)
        assertFalse(engine.isBlocked(ig, endsAt + 1_000L, tzDhaka).blocked)
    }

    @Test
    fun focusStopwatchSafetyCap8Hours() {
        val start = epoch(2026, 12, 7, 8, 0)
        val cfg = BlockerConfig(enabled = true, focusModeEnabled = true, focusApps = setOf(ig))
        val focus = FocusState(active = true, phase = FocusState.PHASE_FOCUS, endsAtMillis = 0L, startedAtMillis = start)
        val engine = BlockEngine(cfg, focus, safeList, own)

        assertTrue(engine.isBlocked(ig, start + 7 * 3600_000L, tzDhaka).blocked)
        assertFalse(engine.isBlocked(ig, start + BlockEngine.STOPWATCH_CAP_MS, tzDhaka).blocked)
        assertFalse(engine.isBlocked(ig, start + BlockEngine.STOPWATCH_CAP_MS + 1000L, tzDhaka).blocked)
    }

    @Test
    fun focusModeDisabledAllowsFocusApps() {
        val start = epoch(2026, 12, 7, 10, 0)
        val cfg = BlockerConfig(enabled = true, focusModeEnabled = false, focusApps = setOf(ig))
        val focus = FocusState(active = true, phase = FocusState.PHASE_FOCUS, endsAtMillis = start + 600_000L, startedAtMillis = start)
        val engine = BlockEngine(cfg, focus, safeList, own)

        assertFalse(engine.isBlocked(ig, start + 60_000L, tzDhaka).blocked)
    }

    @Test
    fun breakPhaseRespectsUnblockDuringBreaks() {
        val start = epoch(2026, 12, 7, 10, 0)
        val focus = FocusState(
            active = true,
            phase = FocusState.PHASE_BREAK,
            endsAtMillis = start + 5 * 60_000L,
            startedAtMillis = start,
        )

        val keepBlocked = BlockEngine(
            BlockerConfig(enabled = true, focusApps = setOf(ig), unblockDuringBreaks = false),
            focus,
            safeList,
            own
        )
        assertTrue(keepBlocked.isBlocked(ig, start + 60_000L, tzDhaka).blocked)

        val allowBreak = BlockEngine(
            BlockerConfig(enabled = true, focusApps = setOf(ig), unblockDuringBreaks = true),
            focus,
            safeList,
            own
        )
        assertFalse(allowBreak.isBlocked(ig, start + 60_000L, tzDhaka).blocked)
    }

    @Test
    fun normalScheduleWindowAndBoundaries() {
        // 2026-12-07 is Monday (ISO = 1)
        val schedule = BlockSchedule(
            id = "morning",
            name = "Morning Study",
            enabled = true,
            days = setOf(1), // Monday only
            startMin = 7 * 60, // 07:00
            endMin = 21 * 60, // 21:00
            apps = setOf(fb),
            useFocusApps = false,
        )
        val cfg = BlockerConfig(enabled = true, schedules = listOf(schedule), focusApps = setOf(ig))
        val engine = BlockEngine(cfg, FocusState(), safeList, own)

        assertFalse(engine.isBlocked(fb, epoch(2026, 12, 7, 6, 59), tzDhaka).blocked)
        val atStart = engine.isBlocked(fb, epoch(2026, 12, 7, 7, 0), tzDhaka)
        assertTrue(atStart.blocked)
        assertEquals(BlockReason.SCHEDULE, atStart.reason)
        assertTrue(engine.isBlocked(fb, epoch(2026, 12, 7, 20, 59), tzDhaka).blocked)
        assertFalse(engine.isBlocked(fb, epoch(2026, 12, 7, 21, 0), tzDhaka).blocked)
        // Tuesday 12:00 (not in days)
        assertFalse(engine.isBlocked(fb, epoch(2026, 12, 8, 12, 0), tzDhaka).blocked)
        // Custom apps schedule does not block ig
        assertFalse(engine.isBlocked(ig, epoch(2026, 12, 7, 12, 0), tzDhaka).blocked)
    }

    @Test
    fun overnightScheduleChecksYesterdayWeekdayAfterMidnight() {
        // 22:00 -> 06:00 on Sunday (ISO = 7). 2026-12-06 is Sunday, 2026-12-07 is Monday.
        val schedule = BlockSchedule(
            id = "night",
            name = "Night Sleep",
            enabled = true,
            days = setOf(7), // Sunday only
            startMin = 22 * 60,
            endMin = 6 * 60,
            useFocusApps = true,
        )
        val cfg = BlockerConfig(enabled = true, focusApps = setOf(ig), schedules = listOf(schedule))
        val engine = BlockEngine(cfg, FocusState(), safeList, own)

        // Sunday 21:59 -> allow
        assertFalse(engine.isBlocked(ig, epoch(2026, 12, 6, 21, 59), tzDhaka).blocked)
        // Sunday 22:00 -> blocked
        assertTrue(engine.isBlocked(ig, epoch(2026, 12, 6, 22, 0), tzDhaka).blocked)
        // Monday 03:30 (yesterday was Sunday!) -> blocked
        assertTrue(engine.isBlocked(ig, epoch(2026, 12, 7, 3, 30), tzDhaka).blocked)
        // Monday 05:59 -> blocked
        assertTrue(engine.isBlocked(ig, epoch(2026, 12, 7, 5, 59), tzDhaka).blocked)
        // Monday 06:00 -> allow
        assertFalse(engine.isBlocked(ig, epoch(2026, 12, 7, 6, 0), tzDhaka).blocked)
        // Monday 23:00 (Monday is NOT in days) -> allow
        assertFalse(engine.isBlocked(ig, epoch(2026, 12, 7, 23, 0), tzDhaka).blocked)
    }

    @Test
    fun disabledScheduleIsIgnoredAndPriorityAlwaysOverScheduleOverFocus() {
        val disabledSched = BlockSchedule(id = "off", enabled = false, days = ALL_DAYS, startMin = 0, endMin = 1439, useFocusApps = true)
        val activeSched = BlockSchedule(id = "on", enabled = true, days = ALL_DAYS, startMin = 8 * 60, endMin = 20 * 60, useFocusApps = true)
        val start = epoch(2026, 12, 7, 10, 0)
        val cfg = BlockerConfig(
            enabled = true,
            focusModeEnabled = true,
            focusApps = setOf(ig, yt),
            alwaysApps = setOf(yt),
            schedules = listOf(disabledSched, activeSched),
        )
        val focus = FocusState(active = true, phase = FocusState.PHASE_FOCUS, endsAtMillis = start + 600_000L, startedAtMillis = start)
        val engine = BlockEngine(cfg, focus, safeList, own)

        // yt is in alwaysApps, schedule, and focusApps -> ALWAYS wins
        assertEquals(BlockReason.ALWAYS, engine.isBlocked(yt, start + 60_000L, tzDhaka).reason)
        // ig is in schedule + focusApps -> SCHEDULE wins (so "end focus" won't falsely promise unblock)
        assertEquals(BlockReason.SCHEDULE, engine.isBlocked(ig, start + 60_000L, tzDhaka).reason)
    }

    @Test
    fun dstSpringForwardTimeZoneMathIsSafe() {
        val nyZone = TimeZone.getTimeZone("America/New_York")
        // 2026-03-08 is US DST spring forward (02:00 jumps to 03:00)
        val sched = BlockSchedule(
            id = "dst",
            enabled = true,
            days = setOf(7), // Sunday
            startMin = 1 * 60 + 30, // 01:30
            endMin = 4 * 60, // 04:00
            useFocusApps = true,
        )
        val cfg = BlockerConfig(enabled = true, focusApps = setOf(ig), schedules = listOf(sched))
        val engine = BlockEngine(cfg, FocusState(), safeList, own)

        assertTrue(engine.isBlocked(ig, epoch(2026, 3, 8, 1, 45, nyZone), nyZone).blocked)
        assertTrue(engine.isBlocked(ig, epoch(2026, 3, 8, 3, 15, nyZone), nyZone).blocked)
        assertFalse(engine.isBlocked(ig, epoch(2026, 3, 8, 4, 0, nyZone), nyZone).blocked)
    }

    @Test
    fun pauseStopsFocusBlockingAndResumeUpdatesEndsAtMillis() {
        val start = epoch(2026, 12, 7, 10, 0)
        val cfg = BlockerConfig(enabled = true, focusModeEnabled = true, focusApps = setOf(ig))

        // Active before pause
        val running = FocusState(active = true, phase = FocusState.PHASE_FOCUS, endsAtMillis = start + 600_000L, startedAtMillis = start)
        assertTrue(BlockEngine(cfg, running, safeList, own).isBlocked(ig, start + 60_000L, tzDhaka).blocked)

        // Paused -> active=false -> unblocked immediately
        val paused = FocusState(active = false, phase = FocusState.PHASE_FOCUS, endsAtMillis = 0L, startedAtMillis = 0L)
        assertFalse(BlockEngine(cfg, paused, safeList, own).isBlocked(ig, start + 65_000L, tzDhaka).blocked)

        // Resumed 5 minutes later with remaining 9m -> new endsAtMillis preserves full remaining duration
        val resumedAt = start + 360_000L
        val resumedEndsAt = resumedAt + 540_000L
        val resumed = FocusState(active = true, phase = FocusState.PHASE_FOCUS, endsAtMillis = resumedEndsAt, startedAtMillis = resumedAt)
        val afterOriginalEnd = start + 610_000L
        val decision = BlockEngine(cfg, resumed, safeList, own).isBlocked(ig, afterOriginalEnd, tzDhaka)
        assertTrue(decision.blocked)
        assertEquals(resumedEndsAt, decision.focusEndsAtMillis)
    }

    @Test
    fun incomingCallPackagesAndOwnAppNeverBlockedEvenInStrictAlwaysMode() {
        val callSafePackages = safeList + setOf(
            "com.android.incallui",
            "com.samsung.android.incallui",
            "com.android.phone",
            "com.android.server.telecom",
        )
        val cfg = BlockerConfig(
            enabled = true,
            strictMode = true,
            alwaysApps = callSafePackages + ig,
            focusApps = callSafePackages + ig,
        )
        val focus = FocusState(active = true, phase = FocusState.PHASE_FOCUS, endsAtMillis = 0L, startedAtMillis = 1_000_000L)
        val engine = BlockEngine(cfg, focus, callSafePackages, own)
        val now = 2_000_000L

        assertFalse(engine.isBlocked(own, now, tzDhaka).blocked)
        assertFalse(engine.isBlocked("com.android.incallui", now, tzDhaka).blocked)
        assertFalse(engine.isBlocked("com.samsung.android.incallui", now, tzDhaka).blocked)
        assertFalse(engine.isBlocked("com.google.android.dialer", now, tzDhaka).blocked)
        assertTrue(engine.isBlocked(ig, now, tzDhaka).blocked)
    }

    @Test
    fun outsideFocusModeFocusAppsAreNeverBlocked() {
        val cfg = BlockerConfig(
            enabled = true,
            focusModeEnabled = true,
            focusApps = setOf(ig, yt),
            alwaysApps = emptySet(),
            schedules = emptyList(),
        )
        val engine = BlockEngine(cfg, FocusState(active = false), safeList, own)
        val now = epoch(2026, 12, 7, 15, 0)

        assertFalse(engine.isBlocked(ig, now, tzDhaka).blocked)
        assertFalse(engine.isBlocked(yt, now, tzDhaka).blocked)
    }

    @Test
    fun gloryMotivationBagRotatesWithoutConsecutiveDuplicates() {
        val bag = GloryMotivationBag(java.util.Random(42L))
        var prev = ""
        val seen = mutableSetOf<String>()
        for (i in 0 until 40) {
            val line = bag.nextLine(BlockReason.FOCUS)
            assertTrue("Line should not be blank", line.isNotBlank())
            if (prev.isNotEmpty()) {
                assertTrue("Consecutive duplicate line at index $i: $line", line != prev)
            }
            prev = line
            seen.add(line)
        }
        assertEquals(GloryMotivationBag.FOCUS_LINES.size, seen.size)
        assertTrue(bag.nextLine(BlockReason.SCHEDULE).isNotBlank())
        assertTrue(bag.nextLine(BlockReason.ALWAYS).isNotBlank())
    }

    @Test
    fun uiScheduleJsonEndToEndMatchesScheduleWithoutFocus() {
        // Exact JSON structure produced by ScheduleSheet.tsx + useBlocker.ts -> FocentiaNative.setBlockerConfig
        val uiJson = """
            {
              "enabled": true,
              "focusModeEnabled": true,
              "focusApps": ["$ig"],
              "alwaysApps": [],
              "schedules": [
                {
                  "id": "sched_ui_1",
                  "name": "Morning Study",
                  "enabled": true,
                  "days": [1, 2, 3, 4, 5, 6, 7],
                  "startMin": 420,
                  "endMin": 1260,
                  "useFocusApps": false,
                  "apps": ["$yt"]
                },
                {
                  "id": "sched_ui_2",
                  "name": "Focus Apps Schedule",
                  "enabled": true,
                  "days": [5],
                  "startMin": 1320,
                  "endMin": 360,
                  "useFocusApps": true,
                  "apps": []
                }
              ],
              "unblockDuringBreaks": false,
              "strictMode": false,
              "language": "en"
            }
        """.trimIndent()

        val cfg = BlockerJsonCodec.configFromJson(org.json.JSONObject(uiJson))
        val engine = BlockEngine(cfg, FocusState(active = false), safeList, own)

        // Friday 2026-12-11: 10:30 AM (inside 7:00 AM - 9:00 PM) -> yt blocked by sched_ui_1, ig not blocked yet
        val friMorning = epoch(2026, 12, 11, 10, 30)
        val dYt = engine.isBlocked(yt, friMorning, tzDhaka)
        assertTrue(dYt.blocked)
        assertEquals(BlockReason.SCHEDULE, dYt.reason)
        assertFalse(engine.isBlocked(ig, friMorning, tzDhaka).blocked)

        // Friday 2026-12-11: 9:00 PM (exact endMin = 1260) -> yt unblocked
        val friEnd = epoch(2026, 12, 11, 21, 0)
        assertFalse(engine.isBlocked(yt, friEnd, tzDhaka).blocked)

        // Friday 2026-12-11: 11:15 PM (inside overnight 10:00 PM - 6:00 AM on ISO day 5) -> ig blocked via useFocusApps
        val friNight = epoch(2026, 12, 11, 23, 15)
        val dIgNight = engine.isBlocked(ig, friNight, tzDhaka)
        assertTrue(dIgNight.blocked)
        assertEquals(BlockReason.SCHEDULE, dIgNight.reason)

        // Saturday 2026-12-12: 5:30 AM (early morning spillover from Friday overnight) -> ig still blocked
        val satEarly = epoch(2026, 12, 12, 5, 30)
        assertTrue(engine.isBlocked(ig, satEarly, tzDhaka).blocked)
    }

    @Test
    fun blockedTimeCalculatorRespectsEnabledTimestampsOverlapsPassesAndClosedWindows() {
        val dayStart = epoch(2026, 12, 11, 0, 0)
        val dayEnd = epoch(2026, 12, 12, 0, 0)
        val nineAm = epoch(2026, 12, 11, 9, 0)
        val twelvePm = epoch(2026, 12, 11, 12, 0)

        val cfg = BlockerConfig(
            enabled = true,
            focusModeEnabled = true,
            focusApps = setOf(ig),
            alwaysApps = setOf(yt),
            schedules = listOf(
                BlockSchedule(
                    id = "s1",
                    name = "Study",
                    enabled = true,
                    days = setOf(5), // Friday 2026-12-11
                    startMin = 8 * 60,
                    endMin = 11 * 60,
                    apps = setOf(yt, ig),
                    useFocusApps = false,
                )
            ),
        )

        val summary = BlockedTimeCalculator.computeDayBlockedApps(
            config = cfg,
            focusWindows = listOf(
                // Focus 10:00..11:00 overlaps schedule s1 for ig -> must not double count
                BlockedTimeCalculator.FocusBlockWindow(
                    startMs = epoch(2026, 12, 11, 10, 0),
                    endMs = epoch(2026, 12, 11, 11, 0),
                    apps = setOf(ig),
                )
            ),
            liveFocus = FocusState(active = false),
            tempPassWindows = listOf(
                // 5-min temp pass inside 10:30..10:35 for yt
                BlockedTimeCalculator.TempPassWindow(
                    packageName = yt,
                    startMs = epoch(2026, 12, 11, 10, 30),
                    endMs = epoch(2026, 12, 11, 10, 35),
                )
            ),
            alwaysEnabledAtByPkg = mapOf(yt to nineAm),
            dayStartMs = dayStart,
            dayEndMs = dayEnd,
            nowMs = twelvePm,
            zone = tzDhaka,
            scheduleEnabledAtById = mapOf("s1" to nineAm), // Schedule created at 9 AM, not midnight/8 AM
            closedBlockWindows = listOf(
                // Earlier closed always-block window for fb: 7:00..8:30 (90m)
                BlockedTimeCalculator.ClosedBlockWindow(
                    packageName = fb,
                    startMs = epoch(2026, 12, 11, 7, 0),
                    endMs = epoch(2026, 12, 11, 8, 30),
                )
            ),
        )

        // yt: schedule [9:00..11:00] union always [9:00..12:00] = [9:00..12:00] (180m) minus 5m pass = 175m
        assertEquals(175, summary[yt]?.blockedMinutes)
        // ig: schedule [9:00..11:00] union focus [10:00..11:00] = [9:00..11:00] = 120m (no double counting)
        assertEquals(120, summary[ig]?.blockedMinutes)
        // fb: preserved 90m from ClosedBlockWindow even though fb is no longer in alwaysApps/schedules
        assertEquals(90, summary[fb]?.blockedMinutes)
    }
}
