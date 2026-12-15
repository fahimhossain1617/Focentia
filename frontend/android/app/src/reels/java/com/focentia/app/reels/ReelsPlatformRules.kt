package com.focentia.app.reels

import com.focentia.app.usage.SocialPlatformRegistry

/**
 * Sanitized scroll event metadata. Contains NO screen text, captions, usernames,
 * view IDs, or accessibility node references.
 */
data class ScrollMetaEvent(
    val packageName: String,
    val className: String,
    val fromIndex: Int,
    val toIndex: Int,
    val itemCount: Int,
    val scrollDeltaY: Int?, // API 28+; null on API 24-27
    val eventTimeMs: Long,
)

/**
 * Per-platform mutable scroll tracking state for index-settle and cooldown checks.
 */
data class PlatformScrollState(
    var lastSettledIndex: Int = -1,
    var lastCountedTimeMs: Long = Long.MIN_VALUE / 2,
    var sawSwipeTransition: Boolean = false,
) {
    fun reset() {
        lastSettledIndex = -1
        sawSwipeTransition = false
    }
}

/**
 * Per-platform Reels/Shorts detection rules.
 *
 * Each platform has its own small, separate, replaceable function so rules can be updated
 * independently whenever new real-device logs are collected.
 */
object ReelsPlatformRules {

    const val SWIPE_COOLDOWN_MS = 500L

    fun evaluate(platform: String, event: ScrollMetaEvent, state: PlatformScrollState): Boolean {
        return when (platform) {
            SocialPlatformRegistry.INSTAGRAM -> evaluateInstagramScroll(event, state)
            SocialPlatformRegistry.FACEBOOK -> evaluateFacebookScroll(event, state)
            SocialPlatformRegistry.YOUTUBE -> evaluateYouTubeScroll(event, state)
            SocialPlatformRegistry.TIKTOK -> evaluateTikTokScroll(event, state)
            else -> false
        }
    }

    /**
     * Instagram (`com.instagram.android`) — VERIFIED on real phone logs.
     *
     * Observed pattern:
     * - Reels use `ViewPager` with `from == to` and non-zero vertical `scrollDeltaY` (API 28+).
     * - Horizontal tab switches emit `ViewPager` with `dy == 0` -> ignored.
     * - Home feed & comments use `RecyclerView` with `to > from` -> ignored.
     * - Multiple duplicate events fire for the same index within ~100-250ms -> ignored.
     */
    fun evaluateInstagramScroll(event: ScrollMetaEvent, state: PlatformScrollState): Boolean {
        if (!event.className.contains("ViewPager", ignoreCase = true)) return false
        if (event.fromIndex < 0 || event.fromIndex != event.toIndex) return false
        if (event.scrollDeltaY != null && event.scrollDeltaY == 0) {
            // Horizontal tab switch or initial layout settle; update baseline without counting.
            state.lastSettledIndex = event.fromIndex
            return false
        }
        return checkSettledIndexTransition(event.fromIndex, event.eventTimeMs, state)
    }

    /**
     * Facebook (`com.facebook.katana`, `com.facebook.lite`) — VERIFIED on real phone logs.
     *
     * Observed pattern:
     * - Reels use `RecyclerView` with single-item snapping: mid-swipe emits `to == from + 1`
     *   with large `dy`, then settles on `from == to` with `dy != 0`.
     * - Comments & normal feed use `RecyclerView` with `to - from >= 2` (e.g., 6-7 items)
     *   and `dy == 0` -> ignored.
     */
    fun evaluateFacebookScroll(event: ScrollMetaEvent, state: PlatformScrollState): Boolean {
        if (!event.className.contains("RecyclerView", ignoreCase = true)) return false
        if (event.fromIndex < 0 || event.toIndex < event.fromIndex) return false

        val visibleSpan = event.toIndex - event.fromIndex
        if (visibleSpan > 1) {
            // Multi-item list (feed or comments), never a full-screen Reel pager.
            return false
        }
        if (event.scrollDeltaY != null && event.scrollDeltaY == 0) {
            return false
        }

        if (visibleSpan == 1) {
            // Mid-swipe transition between two full-screen Reels; wait for settle (`from == to`).
            state.sawSwipeTransition = true
            return false
        }

        // Settled (`fromIndex == toIndex`) with non-zero vertical scroll delta.
        val counted = checkSettledIndexTransition(event.fromIndex, event.eventTimeMs, state)
        state.sawSwipeTransition = false
        return counted
    }

    /**
     * YouTube Shorts (`com.google.android.youtube`) — NOT SUPPORTED.
     *
     * Verified on real phone logs: YouTube emits zero `TYPE_VIEW_SCROLLED` events during Shorts
     * when `canRetrieveWindowContent="false"`. Per `docs/reels-counter.md`, count nothing and
     * display "Not supported" in the UI instead of guessing.
     */
    @Suppress("UNUSED_PARAMETER")
    fun evaluateYouTubeScroll(event: ScrollMetaEvent, state: PlatformScrollState): Boolean {
        return false
    }

    /**
     * TikTok (`com.zhiliaoapp.musically`, `com.ss.android.ugc.trill`) — NOT VERIFIED on real phone.
     *
     * Best-effort single-item vertical pager rule (supports either `ViewPager` or single-item
     * `RecyclerView` with `dy != 0`, while rejecting multi-item feed/comment lists).
     * Labeled "Not verified" in the UI until verified with real-phone logs.
     */
    fun evaluateTikTokScroll(event: ScrollMetaEvent, state: PlatformScrollState): Boolean {
        val isPagerOrRecycler =
            event.className.contains("ViewPager", ignoreCase = true) ||
                event.className.contains("RecyclerView", ignoreCase = true)
        if (!isPagerOrRecycler) return false
        if (event.fromIndex < 0 || event.toIndex < event.fromIndex) return false

        val visibleSpan = event.toIndex - event.fromIndex
        if (visibleSpan > 1) return false
        if (event.scrollDeltaY != null && event.scrollDeltaY == 0) return false
        if (visibleSpan == 1) {
            state.sawSwipeTransition = true
            return false
        }

        val counted = checkSettledIndexTransition(event.fromIndex, event.eventTimeMs, state)
        state.sawSwipeTransition = false
        return counted
    }

    private fun checkSettledIndexTransition(
        settledIndex: Int,
        eventTimeMs: Long,
        state: PlatformScrollState,
    ): Boolean {
        if (state.lastSettledIndex == -1) {
            // First settled index establishes the baseline; count on the next index change.
            state.lastSettledIndex = settledIndex
            state.lastCountedTimeMs = eventTimeMs
            return false
        }
        if (settledIndex == state.lastSettledIndex) {
            // Duplicate scroll event for the same item.
            return false
        }
        val elapsed = eventTimeMs - state.lastCountedTimeMs
        state.lastSettledIndex = settledIndex
        if (elapsed in 0 until SWIPE_COOLDOWN_MS) {
            return false
        }
        state.lastCountedTimeMs = eventTimeMs
        return true
    }
}
