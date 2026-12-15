package com.focentia.app.reels

import com.focentia.app.usage.SocialPlatformRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

class ReelsCounterEngineTest {

    @Test
    fun instagramRuleCountsVerifiedViewPagerReelsAndIgnoresFeedAndDuplicates() {
        val state = PlatformScrollState()
        var counted = 0

        // Sample metadata modeled directly after real phone logs (no screen content)
        val events = listOf(
            // Feed RecyclerView -> must NOT count
            ScrollMetaEvent("com.instagram.android", "androidx.recyclerview.widget.RecyclerView", 0, 2, 22, 0, 1000L),
            ScrollMetaEvent("com.instagram.android", "androidx.recyclerview.widget.RecyclerView", 1, 3, 22, 300, 1500L),
            // Horizontal tab ViewPager (dy == 0) -> baseline only, must NOT count
            ScrollMetaEvent("com.instagram.android", "androidx.viewpager.widget.ViewPager", 4, 4, 19, 0, 2000L),
            // Swipe to Reel 5 (+1)
            ScrollMetaEvent("com.instagram.android", "androidx.viewpager.widget.ViewPager", 5, 5, 20, 1637, 3600L),
            // Duplicate events for Reel 5 -> must NOT count
            ScrollMetaEvent("com.instagram.android", "androidx.viewpager.widget.ViewPager", 5, 5, 20, 756, 3750L),
            ScrollMetaEvent("com.instagram.android", "androidx.viewpager.widget.ViewPager", 5, 5, 20, 424, 6100L),
            // Swipe to Reel 6 (+1)
            ScrollMetaEvent("com.instagram.android", "androidx.viewpager.widget.ViewPager", 6, 6, 20, 1763, 6200L),
            // Duplicate for Reel 6
            ScrollMetaEvent("com.instagram.android", "androidx.viewpager.widget.ViewPager", 6, 6, 20, 206, 6300L),
            // Swipe to Reel 7 (+1)
            ScrollMetaEvent("com.instagram.android", "androidx.viewpager.widget.ViewPager", 7, 7, 21, 31, 7400L),
            // Fast swipe to Reel 8 within 500ms cooldown (300ms) -> ignored by cooldown
            ScrollMetaEvent("com.instagram.android", "androidx.viewpager.widget.ViewPager", 8, 8, 21, 1510, 7700L),
            // Swipe to Reel 9 after cooldown (+1)
            ScrollMetaEvent("com.instagram.android", "androidx.viewpager.widget.ViewPager", 9, 9, 21, 1347, 9000L),
        )

        for (ev in events) {
            if (ReelsPlatformRules.evaluateInstagramScroll(ev, state)) counted++
        }

        assertEquals(4, counted)
    }

    @Test
    fun facebookRuleCountsVerifiedSingleItemRecyclerViewReelsAndIgnoresComments() {
        val state = PlatformScrollState()
        var counted = 0

        val events = listOf(
            // Initial swipe transition 1->2 then settle at 2 (establishes baseline)
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 1, 2, 4, 1781, 1000L),
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 2, 2, 4, 613, 1100L),
            // Swipe 2->3 (+1)
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 2, 3, 5, 910, 6000L),
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 2, 3, 5, 1420, 6100L),
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 3, 3, 5, 63, 6200L),
            // Comments drawer scroll (multi-item span, dy == 0) -> must NOT count
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 1, 7, 72, 0, 10000L),
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 2, 9, 72, 0, 10110L),
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 10, 16, 72, 0, 10500L),
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 34, 40, 72, 0, 12000L),
            // Back to Reels: swipe 3->4 (+1)
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 3, 4, 7, 1363, 20000L),
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 4, 4, 7, 1030, 20120L),
            // Horizontal tab ViewPager -> must NOT count for Facebook
            ScrollMetaEvent("com.facebook.katana", "androidx.viewpager.widget.ViewPager", 0, 0, 6, 0, 22000L),
        )

        for (ev in events) {
            if (ReelsPlatformRules.evaluateFacebookScroll(ev, state)) counted++
        }

        assertEquals(2, counted)
    }

    @Test
    fun youtubeRuleIsNotSupportedAndCountsNothing() {
        val state = PlatformScrollState()
        val ev1 = ScrollMetaEvent("com.google.android.youtube", "androidx.viewpager.widget.ViewPager", 0, 0, 10, 1200, 1000L)
        val ev2 = ScrollMetaEvent("com.google.android.youtube", "androidx.viewpager.widget.ViewPager", 1, 1, 10, 1200, 3000L)
        val ev3 = ScrollMetaEvent("com.google.android.youtube", "androidx.recyclerview.widget.RecyclerView", 2, 2, 10, 1200, 5000L)

        assertFalse(ReelsPlatformRules.evaluateYouTubeScroll(ev1, state))
        assertFalse(ReelsPlatformRules.evaluateYouTubeScroll(ev2, state))
        assertFalse(ReelsPlatformRules.evaluateYouTubeScroll(ev3, state))
    }

    @Test
    fun tiktokRuleCountsSingleItemPagerSwipesAndRejectsCommentLists() {
        val state = PlatformScrollState()
        var counted = 0

        val events = listOf(
            // Baseline at index 0
            ScrollMetaEvent("com.zhiliaoapp.musically", "androidx.viewpager.widget.ViewPager", 0, 0, 10, 1000, 1000L),
            // Swipe to 1 (+1)
            ScrollMetaEvent("com.zhiliaoapp.musically", "androidx.viewpager.widget.ViewPager", 1, 1, 10, 1500, 3000L),
            // Duplicate 1 -> ignored
            ScrollMetaEvent("com.zhiliaoapp.musically", "androidx.viewpager.widget.ViewPager", 1, 1, 10, 500, 3150L),
            // Comment list RecyclerView (multi-item span) -> ignored
            ScrollMetaEvent("com.zhiliaoapp.musically", "androidx.recyclerview.widget.RecyclerView", 0, 5, 40, 400, 4000L),
            ScrollMetaEvent("com.zhiliaoapp.musically", "androidx.recyclerview.widget.RecyclerView", 2, 8, 40, 400, 4600L),
            // Swipe to 2 (+1)
            ScrollMetaEvent("com.zhiliaoapp.musically", "androidx.viewpager.widget.ViewPager", 2, 2, 10, 1600, 6000L),
        )

        for (ev in events) {
            if (ReelsPlatformRules.evaluateTikTokScroll(ev, state)) counted++
        }

        assertEquals(2, counted)
    }

    @Test
    fun watchSessionTrackerExcludesIdleGapAndSplitsAcrossMidnight() {
        val utc = TimeZone.getTimeZone("UTC")
        val recorded = mutableListOf<Triple<String, Int, Long>>() // (date, countDelta, timeDelta)
        val tracker = ReelsWatchSessionTracker(timeZone = utc) { date, _, countDelta, timeMsDelta ->
            recorded.add(Triple(date, countDelta, timeMsDelta))
        }

        // 2026-12-15 23:59:50 UTC
        val cal = Calendar.getInstance(utc).apply {
            set(2026, Calendar.DECEMBER, 15, 23, 59, 50)
            set(Calendar.MILLISECOND, 0)
        }
        val t1 = cal.timeInMillis
        val t2 = t1 + 25_000L // 2026-12-16 00:00:15 UTC (10s on Dec 15, 15s on Dec 16)
        val t3 = t2 + 60_000L // > 45s idle gap -> must NOT add 60s idle gap

        tracker.onConfirmedSwipe(SocialPlatformRegistry.INSTAGRAM, t1)
        assertTrue(tracker.isSessionActive())

        tracker.onConfirmedSwipe(SocialPlatformRegistry.INSTAGRAM, t2)
        tracker.onConfirmedSwipe(SocialPlatformRegistry.INSTAGRAM, t3)

        // End on screen off 10s after t3 -> should add 10s viewing tail
        tracker.endSessionOnExit(t3 + 10_000L)
        assertFalse(tracker.isSessionActive())

        val dec15Time = recorded.filter { it.first == "2026-12-15" }.sumOf { it.third }
        val dec16Time = recorded.filter { it.first == "2026-12-16" }.sumOf { it.third }
        val dec15Count = recorded.filter { it.first == "2026-12-15" }.sumOf { it.second }
        val dec16Count = recorded.filter { it.first == "2026-12-16" }.sumOf { it.second }

        assertEquals(10_000L, dec15Time)
        assertEquals(25_000L, dec16Time) // 15s (midnight split) + 10s (exit tail), 60s idle excluded
        assertEquals(1, dec15Count)
        assertEquals(2, dec16Count)
    }

    @Test
    fun watchSessionIdleTimeoutAddsZeroExtraTime() {
        val utc = TimeZone.getTimeZone("UTC")
        var totalTime = 0L
        var totalCount = 0
        val tracker = ReelsWatchSessionTracker(timeZone = utc) { _, _, c, ms ->
            totalCount += c
            totalTime += ms
        }

        tracker.onConfirmedSwipe(SocialPlatformRegistry.FACEBOOK, 1_000_000L)
        tracker.endSessionOnIdleTimeout()

        assertFalse(tracker.isSessionActive())
        assertEquals(1, totalCount)
        assertEquals(0L, totalTime)
    }
}
