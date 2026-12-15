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
    fun instagramRuleCountsFirstReelAndForwardSwipesWith700msDebounce() {
        val state = PlatformScrollState()
        var counted = 0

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
            ScrollMetaEvent("com.instagram.android", "androidx.viewpager.widget.ViewPager", 7, 7, 21, 310, 7400L),
            // Fast swipe to Reel 8 within 700ms debounce (500ms) -> ignored
            ScrollMetaEvent("com.instagram.android", "androidx.viewpager.widget.ViewPager", 8, 8, 21, 1510, 7900L),
            // Backward swipe to Reel 7 -> ignored (forward-only)
            ScrollMetaEvent("com.instagram.android", "androidx.viewpager.widget.ViewPager", 7, 7, 21, -1400, 9000L),
            // Forward swipe to Reel 9 after debounce (+1)
            ScrollMetaEvent("com.instagram.android", "androidx.viewpager.widget.ViewPager", 9, 9, 21, 1347, 10000L),
        )

        for (ev in events) {
            if (ReelsPlatformRules.evaluateInstagramScroll(ev, state)) counted++
        }

        assertEquals(4, counted)
    }

    @Test
    fun facebookRuleCountsFirstReelAndForwardSwipesAndIgnoresComments() {
        val state = PlatformScrollState()
        var counted = 0

        val events = listOf(
            // Entering Reels: transition 1->2 then settle at 2 -> counts first reel (+1)
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 1, 2, 4, 1781, 1000L),
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 2, 2, 4, 613, 1100L),
            // Swipe 2->3 (+1)
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 2, 3, 5, 910, 6000L),
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 2, 3, 5, 1420, 6100L),
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 3, 3, 5, 180, 6200L),
            // Comments drawer scroll (multi-item span) -> must NOT count
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 1, 7, 72, 0, 10000L),
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 2, 9, 72, 300, 10110L),
            // Back to Reels: swipe 3->4 (+1)
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 3, 4, 7, 1363, 20000L),
            ScrollMetaEvent("com.facebook.katana", "androidx.recyclerview.widget.RecyclerView", 4, 4, 7, 1030, 20120L),
            // Horizontal tab ViewPager (dy == 0) -> must NOT count
            ScrollMetaEvent("com.facebook.katana", "androidx.viewpager.widget.ViewPager", 0, 0, 6, 0, 22000L),
        )

        for (ev in events) {
            if (ReelsPlatformRules.evaluateFacebookScroll(ev, state)) counted++
        }

        assertEquals(3, counted)
    }

    @Test
    fun youtubeShortsHeuristicCountsSingleItemVerticalPagerAndIgnoresHomeFeed() {
        val state = PlatformScrollState()
        var counted = 0

        val events = listOf(
            // Home feed multi-item RecyclerView -> ignored
            ScrollMetaEvent("com.google.android.youtube", "androidx.recyclerview.widget.RecyclerView", 0, 4, 30, 500, 1000L),
            // Enter Shorts pager at 0 (+1 first reel)
            ScrollMetaEvent("com.google.android.youtube", "androidx.viewpager2.widget.ViewPager2", 0, 0, 10, 1200, 3000L),
            // Pull-to-refresh at 0 with negative dy -> ignored
            ScrollMetaEvent("com.google.android.youtube", "androidx.viewpager2.widget.ViewPager2", 0, 0, 10, -300, 4000L),
            // Forward swipe to 1 (+1)
            ScrollMetaEvent("com.google.android.youtube", "androidx.viewpager2.widget.ViewPager2", 1, 1, 10, 1400, 5000L),
            // Debounced fast swipe to 2 within 700ms -> ignored
            ScrollMetaEvent("com.google.android.youtube", "androidx.viewpager2.widget.ViewPager2", 2, 2, 10, 1400, 5400L),
            // Forward swipe to 3 after debounce (+1)
            ScrollMetaEvent("com.google.android.youtube", "androidx.viewpager2.widget.ViewPager2", 3, 3, 10, 1400, 7000L),
        )

        for (ev in events) {
            if (ReelsPlatformRules.evaluateYouTubeScroll(ev, state)) counted++
        }

        assertEquals(3, counted)
    }

    @Test
    fun tiktokRuleCountsFirstReelAndForwardSwipesAndRejectsCommentLists() {
        val state = PlatformScrollState()
        var counted = 0

        val events = listOf(
            // First reel at index 0 (+1)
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

        assertEquals(3, counted)
    }

    @Test
    fun watchSessionTrackerUsesElapsedRealtimeSplitsMidnightAndHandlesTimezoneChange() {
        var currentTz = TimeZone.getTimeZone("UTC")
        val recorded = mutableListOf<Triple<String, Int, Long>>() // (date, countDelta, timeDelta)
        val tracker = ReelsWatchSessionTracker(timeZoneProvider = { currentTz }) { date, _, countDelta, timeMsDelta ->
            recorded.add(Triple(date, countDelta, timeMsDelta))
        }

        // 2026-12-15 23:59:50 UTC
        val cal = Calendar.getInstance(currentTz).apply {
            set(2026, Calendar.DECEMBER, 15, 23, 59, 50)
            set(Calendar.MILLISECOND, 0)
        }
        val wall1 = cal.timeInMillis
        val elapsed1 = 50_000L

        val wall2 = wall1 + 25_000L // 2026-12-16 00:00:15 UTC (10s Dec 15, 15s Dec 16)
        val elapsed2 = elapsed1 + 25_000L

        // Idle gap > 45s -> must NOT add 60s
        val wall3 = wall2 + 60_000L
        val elapsed3 = elapsed2 + 60_000L

        tracker.onConfirmedSwipe(SocialPlatformRegistry.INSTAGRAM, wall1, elapsed1)
        assertTrue(tracker.isSessionActive())

        tracker.onConfirmedSwipe(SocialPlatformRegistry.INSTAGRAM, wall2, elapsed2)
        tracker.onConfirmedSwipe(SocialPlatformRegistry.INSTAGRAM, wall3, elapsed3)

        // End on screen off 10s later (even if timezone shifts to Asia/Dhaka UTC+6)
        currentTz = TimeZone.getTimeZone("Asia/Dhaka")
        tracker.endSessionOnExit(wall3 + 10_000L, elapsed3 + 10_000L)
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

        tracker.onConfirmedSwipe(SocialPlatformRegistry.FACEBOOK, 1_000_000L, 10_000L)
        tracker.endSessionOnIdleTimeout()

        assertFalse(tracker.isSessionActive())
        assertEquals(1, totalCount)
        assertEquals(0L, totalTime)
    }
}
