package com.focentia.app.usage

import org.junit.Assert.assertEquals
import org.junit.Test

class AppUsageCalculatorTest {

    private val dayStart = 1_000_000L
    private val dayEnd = 2_000_000L

    @Test
    fun pairsForegroundAndBackgroundEventsAndMergesPackageVariants() {
        val events = listOf(
            // Facebook main app: 30s
            SimpleUsageEvent("com.facebook.katana", dayStart + 10_000L, UsageEventKind.FOREGROUND),
            SimpleUsageEvent("com.facebook.katana", dayStart + 40_000L, UsageEventKind.BACKGROUND),
            // Facebook Lite: 20s -> should merge into "facebook" = 50s
            SimpleUsageEvent("com.facebook.lite", dayStart + 50_000L, UsageEventKind.FOREGROUND),
            SimpleUsageEvent("com.facebook.lite", dayStart + 70_000L, UsageEventKind.BACKGROUND),
            // TikTok global: 15s + TikTok Trill: 25s -> should merge into "tiktok" = 40s
            SimpleUsageEvent("com.zhiliaoapp.musically", dayStart + 100_000L, UsageEventKind.FOREGROUND),
            SimpleUsageEvent("com.zhiliaoapp.musically", dayStart + 115_000L, UsageEventKind.BACKGROUND),
            SimpleUsageEvent("com.ss.android.ugc.trill", dayStart + 120_000L, UsageEventKind.FOREGROUND),
            SimpleUsageEvent("com.ss.android.ugc.trill", dayStart + 145_000L, UsageEventKind.BACKGROUND),
            // Instagram: 60s
            SimpleUsageEvent("com.instagram.android", dayStart + 200_000L, UsageEventKind.FOREGROUND),
            SimpleUsageEvent("com.instagram.android", dayStart + 260_000L, UsageEventKind.BACKGROUND),
            // YouTube: 45s
            SimpleUsageEvent("com.google.android.youtube", dayStart + 300_000L, UsageEventKind.FOREGROUND),
            SimpleUsageEvent("com.google.android.youtube", dayStart + 345_000L, UsageEventKind.BACKGROUND),
            // Other social (WhatsApp 10s + Reddit 20s = 30s)
            SimpleUsageEvent("com.whatsapp", dayStart + 400_000L, UsageEventKind.FOREGROUND),
            SimpleUsageEvent("com.whatsapp", dayStart + 410_000L, UsageEventKind.BACKGROUND),
            SimpleUsageEvent("com.reddit.frontpage", dayStart + 420_000L, UsageEventKind.FOREGROUND),
            SimpleUsageEvent("com.reddit.frontpage", dayStart + 440_000L, UsageEventKind.BACKGROUND),
            // Non-social app (ignored)
            SimpleUsageEvent("com.android.calculator2", dayStart + 500_000L, UsageEventKind.FOREGROUND),
            SimpleUsageEvent("com.android.calculator2", dayStart + 590_000L, UsageEventKind.BACKGROUND),
        )

        val result = AppUsageCalculator.calculateDayUsage(events, dayStart, dayEnd)

        assertEquals(50_000L, result.platformTimeMs[SocialPlatformRegistry.FACEBOOK])
        assertEquals(60_000L, result.platformTimeMs[SocialPlatformRegistry.INSTAGRAM])
        assertEquals(45_000L, result.platformTimeMs[SocialPlatformRegistry.YOUTUBE])
        assertEquals(40_000L, result.platformTimeMs[SocialPlatformRegistry.TIKTOK])
        assertEquals(30_000L, result.otherSocialMediaTimeMs)
    }

    @Test
    fun clampsCrossMidnightSessionToLocalDayWindow() {
        val events = listOf(
            // Started 5 minutes before midnight, ended 2 minutes after midnight
            SimpleUsageEvent("com.instagram.android", dayStart - 300_000L, UsageEventKind.FOREGROUND),
            SimpleUsageEvent("com.instagram.android", dayStart + 120_000L, UsageEventKind.BACKGROUND),
        )

        val result = AppUsageCalculator.calculateDayUsage(events, dayStart, dayEnd)

        assertEquals(120_000L, result.platformTimeMs[SocialPlatformRegistry.INSTAGRAM])
    }

    @Test
    fun endsActiveSessionOnScreenOffAndAppSwitch() {
        val events = listOf(
            // Instagram opened, then screen turned off 30s later (no explicit background event)
            SimpleUsageEvent("com.instagram.android", dayStart + 10_000L, UsageEventKind.FOREGROUND),
            SimpleUsageEvent("", dayStart + 40_000L, UsageEventKind.SCREEN_OFF),
            // YouTube opened, then switched directly to Facebook 25s later
            SimpleUsageEvent("com.google.android.youtube", dayStart + 100_000L, UsageEventKind.FOREGROUND),
            SimpleUsageEvent("com.facebook.katana", dayStart + 125_000L, UsageEventKind.FOREGROUND),
            SimpleUsageEvent("com.facebook.katana", dayStart + 140_000L, UsageEventKind.BACKGROUND),
        )

        val result = AppUsageCalculator.calculateDayUsage(events, dayStart, dayEnd)

        assertEquals(30_000L, result.platformTimeMs[SocialPlatformRegistry.INSTAGRAM])
        assertEquals(25_000L, result.platformTimeMs[SocialPlatformRegistry.YOUTUBE])
        assertEquals(15_000L, result.platformTimeMs[SocialPlatformRegistry.FACEBOOK])
    }

    @Test
    fun respectsDisabledPlatformToggleAndDuplicateForegroundEvents() {
        val events = listOf(
            SimpleUsageEvent("com.instagram.android", dayStart + 10_000L, UsageEventKind.FOREGROUND),
            SimpleUsageEvent("com.instagram.android", dayStart + 15_000L, UsageEventKind.FOREGROUND), // duplicate
            SimpleUsageEvent("com.instagram.android", dayStart + 40_000L, UsageEventKind.BACKGROUND),
            SimpleUsageEvent("com.google.android.youtube", dayStart + 50_000L, UsageEventKind.FOREGROUND),
            SimpleUsageEvent("com.google.android.youtube", dayStart + 80_000L, UsageEventKind.BACKGROUND),
        )

        val result = AppUsageCalculator.calculateDayUsage(
            events = events,
            dayStartMs = dayStart,
            dayEndMs = dayEnd,
            enabledPlatforms = mapOf(
                SocialPlatformRegistry.FACEBOOK to true,
                SocialPlatformRegistry.INSTAGRAM to false,
                SocialPlatformRegistry.YOUTUBE to true,
                SocialPlatformRegistry.TIKTOK to true,
            ),
        )

        assertEquals(0L, result.platformTimeMs[SocialPlatformRegistry.INSTAGRAM])
        assertEquals(30_000L, result.platformTimeMs[SocialPlatformRegistry.YOUTUBE])
    }

    @Test
    fun closesOpenSessionAtEndOnlyWhenRequested() {
        val events = listOf(
            SimpleUsageEvent("com.facebook.katana", dayEnd - 25_000L, UsageEventKind.FOREGROUND),
        )

        val closed = AppUsageCalculator.calculateDayUsage(events, dayStart, dayEnd, closeOpenAtEnd = true)
        val notClosed = AppUsageCalculator.calculateDayUsage(events, dayStart, dayEnd, closeOpenAtEnd = false)

        assertEquals(25_000L, closed.platformTimeMs[SocialPlatformRegistry.FACEBOOK])
        assertEquals(0L, notClosed.platformTimeMs[SocialPlatformRegistry.FACEBOOK])
    }

    @Test
    fun serializesDailyUsageRecordToExpectedJsonSchema() {
        val rec = DailyUsageRecord(
            date = "2026-12-15",
            platforms = mapOf(
                SocialPlatformRegistry.FACEBOOK to PlatformDailyStats(totalAppTimeMs = 12000, reelsTimeMs = 3000, reelsCount = 4),
                SocialPlatformRegistry.INSTAGRAM to PlatformDailyStats(totalAppTimeMs = 45000, reelsTimeMs = 20000, reelsCount = 12),
                SocialPlatformRegistry.YOUTUBE to PlatformDailyStats(),
                SocialPlatformRegistry.TIKTOK to PlatformDailyStats(),
            ),
            otherSocialMediaTimeMs = 9000,
        )

        val json = rec.toJson()
        assertEquals("2026-12-15", json.getString("date"))
        assertEquals(9000L, json.getLong("otherSocialMediaTimeMs"))
        val ig = json.getJSONObject("platforms").getJSONObject("instagram")
        assertEquals(45000L, ig.getLong("totalAppTimeMs"))
        assertEquals(20000L, ig.getLong("reelsTimeMs"))
        assertEquals(12, ig.getInt("reelsCount"))

        val roundTrip = DailyUsageRecord.fromJson(json)
        assertEquals(rec, roundTrip)
    }
}
