package com.focentia.app.usage

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

class AppUsageCalculatorTest {

    private val dayStart = 1_700_000_000_000L
    private val dayEnd = dayStart + 24L * 3600_000L

    private fun sec(s: Long): Long = dayStart + s * 1_000L

    @Test
    fun golden01_simpleSessionAndPlatformVariantsAndOtherSocial() {
        val events = listOf(
            // Facebook main: 30s
            SimpleUsageEvent("com.facebook.katana", sec(10), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.facebook.katana", sec(40), UsageEventKind.ACTIVITY_PAUSED),
            // Facebook Lite 20s later (>15s gap -> 2nd open): 20s -> total 50s, 2 opens, longest 30s
            SimpleUsageEvent("com.facebook.lite", sec(60), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.facebook.lite", sec(80), UsageEventKind.ACTIVITY_PAUSED),
            // Instagram: 60s, 1 open
            SimpleUsageEvent("com.instagram.android", sec(200), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.instagram.android", sec(260), UsageEventKind.ACTIVITY_PAUSED),
            // YouTube: 45s, 1 open
            SimpleUsageEvent("com.google.android.youtube", sec(300), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.google.android.youtube", sec(345), UsageEventKind.ACTIVITY_PAUSED),
            // TikTok global (15s) + Trill (25s) separated by 20s -> 40s, 2 opens, longest 25s
            SimpleUsageEvent("com.zhiliaoapp.musically", sec(400), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.zhiliaoapp.musically", sec(415), UsageEventKind.ACTIVITY_PAUSED),
            SimpleUsageEvent("com.ss.android.ugc.trill", sec(435), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.ss.android.ugc.trill", sec(460), UsageEventKind.ACTIVITY_PAUSED),
            // Other social: WhatsApp 10s (1 open) + Reddit 20s (1 open) = 30s, 2 opens
            SimpleUsageEvent("com.whatsapp", sec(500), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.whatsapp", sec(510), UsageEventKind.ACTIVITY_PAUSED),
            SimpleUsageEvent("com.reddit.frontpage", sec(530), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.reddit.frontpage", sec(550), UsageEventKind.ACTIVITY_PAUSED),
            // Non-social ignored
            SimpleUsageEvent("com.android.calculator2", sec(600), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.android.calculator2", sec(690), UsageEventKind.ACTIVITY_PAUSED),
        )

        val comp = AppUsageCalculator.calculateDayUsage(events, dayStart, dayEnd, dateKey = "2026-12-15")
        val fb = comp.record.platforms[SocialPlatformRegistry.FACEBOOK]!!
        val ig = comp.record.platforms[SocialPlatformRegistry.INSTAGRAM]!!
        val yt = comp.record.platforms[SocialPlatformRegistry.YOUTUBE]!!
        val tk = comp.record.platforms[SocialPlatformRegistry.TIKTOK]!!

        assertEquals(50_000L, fb.totalTimeMs)
        assertEquals(2, fb.openCount)
        assertEquals(30_000L, fb.longestSessionMs)

        assertEquals(60_000L, ig.totalTimeMs)
        assertEquals(1, ig.openCount)

        assertEquals(45_000L, yt.totalTimeMs)
        assertEquals(1, yt.openCount)

        assertEquals(40_000L, tk.totalTimeMs)
        assertEquals(2, tk.openCount)
        assertEquals(25_000L, tk.longestSessionMs)

        assertEquals(30_000L, comp.record.otherSocialMediaTimeMs)
        assertEquals(2, comp.record.otherSocialMediaOpenCount)
    }

    @Test
    fun golden02_multiActivitySamePackageNoDoubleCountNoExtraOpen() {
        val events = listOf(
            // Activity A opens at t=10s
            SimpleUsageEvent("com.facebook.katana", sec(10), UsageEventKind.ACTIVITY_RESUMED, "MainActivity"),
            // Activity B (share sheet / in-app browser) opens at t=25s while A is still resumed
            SimpleUsageEvent("com.facebook.katana", sec(25), UsageEventKind.ACTIVITY_RESUMED, "InAppBrowserActivity"),
            // Activity A pauses at t=26s while B stays resumed
            SimpleUsageEvent("com.facebook.katana", sec(26), UsageEventKind.ACTIVITY_PAUSED, "MainActivity"),
            // Activity A resumes again at t=45s before B pauses at t=46s
            SimpleUsageEvent("com.facebook.katana", sec(45), UsageEventKind.ACTIVITY_RESUMED, "MainActivity"),
            SimpleUsageEvent("com.facebook.katana", sec(46), UsageEventKind.ACTIVITY_PAUSED, "InAppBrowserActivity"),
            // Finally A pauses at t=70s -> exact continuous 60s, 1 open
            SimpleUsageEvent("com.facebook.katana", sec(70), UsageEventKind.ACTIVITY_PAUSED, "MainActivity"),
        )

        val comp = AppUsageCalculator.calculateDayUsage(events, dayStart, dayEnd)
        val fb = comp.record.platforms[SocialPlatformRegistry.FACEBOOK]!!
        assertEquals(60_000L, fb.totalTimeMs)
        assertEquals(1, fb.openCount)
        assertEquals(60_000L, fb.longestSessionMs)
        assertEquals(1, fb.sessions.size)
    }

    @Test
    fun golden03_quickReturnWithin15sCountsAsOneOpenAndExcludesGapDuration() {
        val events = listOf(
            // 30s in Instagram
            SimpleUsageEvent("com.instagram.android", sec(10), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.instagram.android", sec(40), UsageEventKind.ACTIVITY_PAUSED),
            // 15s gap (exact boundary: notification shade / quick switch)
            SimpleUsageEvent("com.instagram.android", sec(55), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.instagram.android", sec(95), UsageEventKind.ACTIVITY_PAUSED),
        )

        val comp = AppUsageCalculator.calculateDayUsage(events, dayStart, dayEnd)
        val ig = comp.record.platforms[SocialPlatformRegistry.INSTAGRAM]!!
        assertEquals(70_000L, ig.totalTimeMs) // 30s + 40s (15s gap is NOT counted)
        assertEquals(1, ig.openCount)         // Merged into 1 open
        assertEquals(70_000L, ig.longestSessionMs)
    }

    @Test
    fun golden04_returnAfter16sCountsAsTwoOpens() {
        val events = listOf(
            SimpleUsageEvent("com.instagram.android", sec(10), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.instagram.android", sec(40), UsageEventKind.ACTIVITY_PAUSED),
            // 16s gap (> 15s SESSION_MERGE_GAP_MS)
            SimpleUsageEvent("com.instagram.android", sec(56), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.instagram.android", sec(106), UsageEventKind.ACTIVITY_PAUSED),
        )

        val comp = AppUsageCalculator.calculateDayUsage(events, dayStart, dayEnd)
        val ig = comp.record.platforms[SocialPlatformRegistry.INSTAGRAM]!!
        assertEquals(80_000L, ig.totalTimeMs)
        assertEquals(2, ig.openCount)
        assertEquals(50_000L, ig.longestSessionMs)
        assertEquals(2, ig.sessions.size)
    }

    @Test
    fun golden05_screenOffMidSessionClosesIntervalAtExactMoment() {
        val events = listOf(
            SimpleUsageEvent("com.google.android.youtube", sec(100), UsageEventKind.ACTIVITY_RESUMED),
            // Screen turns off after 45s without an explicit ACTIVITY_PAUSED
            SimpleUsageEvent("", sec(145), UsageEventKind.SCREEN_NON_INTERACTIVE),
        )

        val comp = AppUsageCalculator.calculateDayUsage(events, dayStart, dayEnd, closeOpenAtEnd = true)
        val yt = comp.record.platforms[SocialPlatformRegistry.YOUTUBE]!!
        assertEquals(45_000L, yt.totalTimeMs)
        assertEquals(1, yt.openCount)
        assertNull(comp.activeSession)
    }

    @Test
    fun golden06_lockUnlockReopensOnlyIfStillResumed() {
        // Case A: App stays resumed across lock/unlock (no PAUSED sent) -> reopens on KEYGUARD_HIDDEN
        val eventsStillResumed = listOf(
            SimpleUsageEvent("com.facebook.katana", sec(10), UsageEventKind.ACTIVITY_RESUMED, "Main"),
            SimpleUsageEvent("", sec(40), UsageEventKind.KEYGUARD_SHOWN),  // +30s
            // Locked for 100s (>15s gap)
            SimpleUsageEvent("", sec(140), UsageEventKind.KEYGUARD_HIDDEN), // reopens because still resumed
            SimpleUsageEvent("com.facebook.katana", sec(170), UsageEventKind.ACTIVITY_PAUSED, "Main"), // +30s
        )
        val compA = AppUsageCalculator.calculateDayUsage(eventsStillResumed, dayStart, dayEnd)
        val fbA = compA.record.platforms[SocialPlatformRegistry.FACEBOOK]!!
        assertEquals(60_000L, fbA.totalTimeMs)
        assertEquals(2, fbA.openCount)

        // Case B: App IS paused when locked -> KEYGUARD_HIDDEN must NOT reopen it
        val eventsPausedOnLock = listOf(
            SimpleUsageEvent("com.facebook.katana", sec(10), UsageEventKind.ACTIVITY_RESUMED, "Main"),
            SimpleUsageEvent("com.facebook.katana", sec(40), UsageEventKind.ACTIVITY_PAUSED, "Main"),
            SimpleUsageEvent("", sec(41), UsageEventKind.KEYGUARD_SHOWN),
            SimpleUsageEvent("", sec(140), UsageEventKind.KEYGUARD_HIDDEN),
        )
        val compB = AppUsageCalculator.calculateDayUsage(eventsPausedOnLock, dayStart, dayEnd, closeOpenAtEnd = true)
        val fbB = compB.record.platforms[SocialPlatformRegistry.FACEBOOK]!!
        assertEquals(30_000L, fbB.totalTimeMs)
        assertEquals(1, fbB.openCount)
        assertNull(compB.activeSession)
    }

    @Test
    fun golden07_midnightCrossingSplitsAccuratelyBetweenBothDays() {
        val tz = TimeZone.getTimeZone("Asia/Dhaka")
        val cal = Calendar.getInstance(tz).apply {
            clear()
            set(2026, Calendar.DECEMBER, 15, 0, 0, 0)
        }
        val day1Start = cal.timeInMillis
        cal.add(Calendar.DAY_OF_YEAR, 1)
        val midnight = cal.timeInMillis
        cal.add(Calendar.DAY_OF_YEAR, 1)
        val day2End = cal.timeInMillis

        // Session from 23:55:00 on Dec 15 to 00:08:00 on Dec 16 (5 min day1 + 8 min day2)
        val events = listOf(
            SimpleUsageEvent("com.instagram.android", midnight - 5L * 60_000L, UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.instagram.android", midnight + 8L * 60_000L, UsageEventKind.ACTIVITY_PAUSED),
        )

        val day1 = AppUsageCalculator.calculateDayUsage(events, day1Start, midnight, dateKey = "2026-12-15")
        val day2 = AppUsageCalculator.calculateDayUsage(events, midnight, day2End, dateKey = "2026-12-16")

        assertEquals(5L * 60_000L, day1.record.platforms[SocialPlatformRegistry.INSTAGRAM]!!.totalTimeMs)
        assertEquals(1, day1.record.platforms[SocialPlatformRegistry.INSTAGRAM]!!.openCount)

        assertEquals(8L * 60_000L, day2.record.platforms[SocialPlatformRegistry.INSTAGRAM]!!.totalTimeMs)
        assertEquals(1, day2.record.platforms[SocialPlatformRegistry.INSTAGRAM]!!.openCount)
    }

    @Test
    fun golden08_timezoneChangeAndDstWindowRebucketCleanly() {
        // 2026-12-15 20:00 UTC is 2026-12-16 02:00 in Asia/Dhaka (+06:00)
        val utc = TimeZone.getTimeZone("UTC")
        val dhaka = TimeZone.getTimeZone("Asia/Dhaka")

        val evTime = Calendar.getInstance(utc).apply {
            clear()
            set(2026, Calendar.DECEMBER, 15, 20, 0, 0)
        }.timeInMillis

        val events = listOf(
            SimpleUsageEvent("com.google.android.youtube", evTime, UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.google.android.youtube", evTime + 120_000L, UsageEventKind.ACTIVITY_PAUSED),
        )

        val utcWindow = AppUsageCalculator.computeLocalDayWindow(evTime + 300_000L, 0, utc)
        assertEquals("2026-12-15", utcWindow.date)
        val inUtc = AppUsageCalculator.calculateDayUsage(events, utcWindow.startMs, utcWindow.endMs, utcWindow.date)
        assertEquals(120_000L, inUtc.record.platforms[SocialPlatformRegistry.YOUTUBE]!!.totalTimeMs)

        val dhakaWindow = AppUsageCalculator.computeLocalDayWindow(evTime + 300_000L, 0, dhaka)
        assertEquals("2026-12-16", dhakaWindow.date)
        val inDhaka = AppUsageCalculator.calculateDayUsage(events, dhakaWindow.startMs, dhakaWindow.endMs, dhakaWindow.date)
        assertEquals(120_000L, inDhaka.record.platforms[SocialPlatformRegistry.YOUTUBE]!!.totalTimeMs)
    }

    @Test
    fun golden09_rebootGapWithAndWithoutShutdownNeverCountsOfflineTime() {
        // Reboot WITH shutdown: 30s before shutdown, 1h offline, 25s after startup -> 55s, 2 opens
        val cleanReboot = listOf(
            SimpleUsageEvent("com.facebook.katana", sec(10), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("", sec(40), UsageEventKind.DEVICE_SHUTDOWN),
            SimpleUsageEvent("", sec(3640), UsageEventKind.DEVICE_STARTUP),
            SimpleUsageEvent("com.facebook.katana", sec(3650), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.facebook.katana", sec(3675), UsageEventKind.ACTIVITY_PAUSED),
        )
        val compClean = AppUsageCalculator.calculateDayUsage(cleanReboot, dayStart, dayEnd)
        assertEquals(55_000L, compClean.record.platforms[SocialPlatformRegistry.FACEBOOK]!!.totalTimeMs)
        assertEquals(2, compClean.record.platforms[SocialPlatformRegistry.FACEBOOK]!!.openCount)

        // Sudden power-loss reboot WITHOUT shutdown: must NOT count the 1-hour offline gap
        val crashReboot = listOf(
            SimpleUsageEvent("com.facebook.katana", sec(10), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("", sec(3640), UsageEventKind.DEVICE_STARTUP),
            SimpleUsageEvent("com.facebook.katana", sec(3650), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.facebook.katana", sec(3670), UsageEventKind.ACTIVITY_PAUSED),
        )
        val compCrash = AppUsageCalculator.calculateDayUsage(crashReboot, dayStart, dayEnd)
        assertEquals(20_000L, compCrash.record.platforms[SocialPlatformRegistry.FACEBOOK]!!.totalTimeMs)
        assertEquals(1, compCrash.record.platforms[SocialPlatformRegistry.FACEBOOK]!!.openCount)
    }

    @Test
    fun golden10_missingPauseHandledByAppSwitchAndActivityStopped() {
        val events = listOf(
            // YouTube opened, killed (no PAUSED), Launcher resumes 25s later -> YouTube gets 25s
            SimpleUsageEvent("com.google.android.youtube", sec(10), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.android.launcher3", sec(35), UsageEventKind.ACTIVITY_RESUMED),
            // TikTok opened, missing PAUSED, only ACTIVITY_STOPPED arrives 40s later -> TikTok gets 40s
            SimpleUsageEvent("com.zhiliaoapp.musically", sec(100), UsageEventKind.ACTIVITY_RESUMED, "Main"),
            SimpleUsageEvent("com.zhiliaoapp.musically", sec(140), UsageEventKind.ACTIVITY_STOPPED, "Main"),
        )

        val comp = AppUsageCalculator.calculateDayUsage(events, dayStart, dayEnd)
        assertEquals(25_000L, comp.record.platforms[SocialPlatformRegistry.YOUTUBE]!!.totalTimeMs)
        assertEquals(1, comp.record.platforms[SocialPlatformRegistry.YOUTUBE]!!.openCount)
        assertEquals(40_000L, comp.record.platforms[SocialPlatformRegistry.TIKTOK]!!.totalTimeMs)
        assertEquals(1, comp.record.platforms[SocialPlatformRegistry.TIKTOK]!!.openCount)
    }

    @Test
    fun golden11_duplicateAndOutOfOrderEventsHandledIdempotently() {
        val events = listOf(
            // Deliberately out of order + exact duplicates
            SimpleUsageEvent("com.instagram.android", sec(50), UsageEventKind.ACTIVITY_PAUSED, "Feed"),
            SimpleUsageEvent("com.instagram.android", sec(10), UsageEventKind.ACTIVITY_RESUMED, "Feed"),
            SimpleUsageEvent("com.instagram.android", sec(10), UsageEventKind.ACTIVITY_RESUMED, "Feed"),
            SimpleUsageEvent("com.instagram.android", sec(20), UsageEventKind.ACTIVITY_RESUMED, "Feed"),
            SimpleUsageEvent("com.instagram.android", sec(50), UsageEventKind.ACTIVITY_PAUSED, "Feed"),
        )

        val comp = AppUsageCalculator.calculateDayUsage(events, dayStart, dayEnd)
        val ig = comp.record.platforms[SocialPlatformRegistry.INSTAGRAM]!!
        assertEquals(40_000L, ig.totalTimeMs)
        assertEquals(1, ig.openCount)
    }

    @Test
    fun golden12_switchingBetweenTwoSocialAppsTracksBothAccurately() {
        val events = listOf(
            SimpleUsageEvent("com.facebook.katana", sec(0), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.instagram.android", sec(60), UsageEventKind.ACTIVITY_RESUMED), // FB=60s
            SimpleUsageEvent("com.facebook.katana", sec(120), UsageEventKind.ACTIVITY_RESUMED), // IG=60s; FB gap=60s > 15s -> 2nd open
            SimpleUsageEvent("com.facebook.katana", sec(150), UsageEventKind.ACTIVITY_PAUSED),  // FB=+30s
        )

        val comp = AppUsageCalculator.calculateDayUsage(events, dayStart, dayEnd)
        val fb = comp.record.platforms[SocialPlatformRegistry.FACEBOOK]!!
        val ig = comp.record.platforms[SocialPlatformRegistry.INSTAGRAM]!!
        assertEquals(90_000L, fb.totalTimeMs)
        assertEquals(2, fb.openCount)
        assertEquals(60_000L, fb.longestSessionMs)

        assertEquals(60_000L, ig.totalTimeMs)
        assertEquals(1, ig.openCount)
    }

    @Test
    fun golden13_zeroLengthSessionsAreDroppedAndNeverCountAsOpens() {
        val events = listOf(
            // Exact same timestamp resume & pause -> 0ms -> dropped
            SimpleUsageEvent("com.facebook.katana", sec(10), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.facebook.katana", sec(10), UsageEventKind.ACTIVITY_PAUSED),
        )

        val comp = AppUsageCalculator.calculateDayUsage(events, dayStart, dayEnd)
        val fb = comp.record.platforms[SocialPlatformRegistry.FACEBOOK]!!
        assertEquals(0L, fb.totalTimeMs)
        assertEquals(0, fb.openCount)
        assertTrue(fb.sessions.isEmpty())
    }

    @Test
    fun golden14_liveOpenSessionReturnsActiveAnchorAndRespectsDisabledPlatform() {
        val nowMs = sec(120)
        val events = listOf(
            SimpleUsageEvent("com.facebook.katana", sec(10), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.facebook.katana", sec(50), UsageEventKind.ACTIVITY_PAUSED), // 40s
            // Quick return 10s later (merged into same session)
            SimpleUsageEvent("com.facebook.katana", sec(60), UsageEventKind.ACTIVITY_RESUMED),
            // Still open at nowMs (120s) -> live segment 60s, prior session active 40s -> 100s total, 1 open
        )

        val comp = AppUsageCalculator.calculateDayUsage(
            events = events,
            dayStartMs = dayStart,
            dayEndMs = nowMs,
            dateKey = "2026-12-15",
            closeOpenAtEnd = true,
        )
        val fb = comp.record.platforms[SocialPlatformRegistry.FACEBOOK]!!
        assertEquals(100_000L, fb.totalTimeMs)
        assertEquals(1, fb.openCount)
        assertNotNull(comp.activeSession)
        assertEquals(SocialPlatformRegistry.FACEBOOK, comp.activeSession!!.platform)
        assertEquals(40_000L, comp.activeSession!!.priorSessionActiveMs)
        assertEquals(sec(60), comp.activeSession!!.segmentStartWallMs)
        assertEquals(1, comp.activeSession!!.openCountToday)

        // Disabled platform reports 0 and no activeSession
        val disabledComp = AppUsageCalculator.calculateDayUsage(
            events = events,
            dayStartMs = dayStart,
            dayEndMs = nowMs,
            enabledPlatforms = mapOf(
                SocialPlatformRegistry.FACEBOOK to false,
                SocialPlatformRegistry.INSTAGRAM to true,
                SocialPlatformRegistry.YOUTUBE to true,
                SocialPlatformRegistry.TIKTOK to true,
            ),
            closeOpenAtEnd = true,
        )
        assertEquals(0L, disabledComp.record.platforms[SocialPlatformRegistry.FACEBOOK]!!.totalTimeMs)
        assertNull(disabledComp.activeSession)
    }

    @Test
    fun golden15_decodesLegacyReelsJsonWithoutCrashingAndKeepsAppTimeHistory() {
        val legacyJson = JSONObject(
            """
            {
              "date": "2026-12-14",
              "otherSocialMediaTimeMs": 9000,
              "platforms": {
                "facebook": { "totalAppTimeMs": 120000, "reelsTimeMs": 45000, "reelsCount": 14 },
                "instagram": { "totalAppTimeMs": 300000, "reelsTimeMs": 180000, "reelsCount": 42 },
                "youtube": { "totalAppTimeMs": 60000, "reelsTimeMs": 0, "reelsCount": 0 },
                "tiktok": { "totalAppTimeMs": 0, "reelsTimeMs": 0, "reelsCount": 0 }
              }
            }
            """.trimIndent()
        )

        val decoded = DailyUsageRecord.fromJson(legacyJson)
        assertEquals("2026-12-14", decoded.date)
        assertEquals(120_000L, decoded.platforms[SocialPlatformRegistry.FACEBOOK]!!.totalTimeMs)
        assertEquals(0, decoded.platforms[SocialPlatformRegistry.FACEBOOK]!!.openCount)
        assertEquals(300_000L, decoded.platforms[SocialPlatformRegistry.INSTAGRAM]!!.totalTimeMs)
        assertEquals(9_000L, decoded.otherSocialMediaTimeMs)

        // Re-encoding emits only Social Time fields (no reelsCount / reelsTimeMs)
        val reEncoded = decoded.toJson()
        val fbObj = reEncoded.getJSONObject("platforms").getJSONObject("facebook")
        assertEquals(120_000L, fbObj.getLong("totalTimeMs"))
        assertEquals(0, fbObj.getInt("openCount"))
        assertEquals(false, fbObj.has("reelsCount"))
        assertEquals(false, fbObj.has("reelsTimeMs"))
    }

    @Test
    fun golden16_phoneTimeExcludesLaunchersWhileKeepingSocialCirclesAndOtherAppsExact() {
        val events = listOf(
            // System launcher idle on home screen: 120s (MUST NOT count toward totalPhoneTimeMs or otherApps)
            SimpleUsageEvent("com.google.android.apps.nexuslauncher", sec(10), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.google.android.apps.nexuslauncher", sec(130), UsageEventKind.ACTIVITY_PAUSED),
            // Facebook Messenger: 90s -> Messenger canonical social circle, NOT in otherApps
            SimpleUsageEvent("com.facebook.orca", sec(130), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.facebook.orca", sec(220), UsageEventKind.ACTIVITY_PAUSED),
            // Chrome: 60s -> in otherApps + totalPhoneTimeMs
            SimpleUsageEvent("com.android.chrome", sec(220), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.android.chrome", sec(280), UsageEventKind.ACTIVITY_PAUSED),
            // SystemUI shade: 20s -> excluded from phone time and otherApps
            SimpleUsageEvent("com.android.systemui", sec(280), UsageEventKind.ACTIVITY_RESUMED),
            SimpleUsageEvent("com.android.systemui", sec(300), UsageEventKind.ACTIVITY_PAUSED),
        )

        val comp = AppUsageCalculator.calculateDayUsage(events, dayStart, dayEnd)
        val rec = comp.record
        assertEquals(90_000L, rec.platforms[SocialPlatformRegistry.MESSENGER]!!.totalTimeMs)
        assertEquals(150_000L, rec.totalPhoneTimeMs)
        assertEquals(1, rec.otherApps.size)
        assertEquals("com.android.chrome", rec.otherApps[0].packageName)
        assertEquals(60_000L, rec.otherApps[0].totalTimeMs)
    }
}
