package com.focentia.app.reels

import com.focentia.app.usage.SocialPlatformRegistry
import kotlin.math.abs

/**
 * Sanitized scroll event metadata. Contains NO screen text, captions, usernames,
 * or accessibility node content.
 */
data class ScrollMetaEvent(
    val packageName: String,
    val className: String,
    val fromIndex: Int,
    val toIndex: Int,
    val itemCount: Int,
    val scrollDeltaY: Int?, // API 28+; null on API 24-27
    val eventTimeMs: Long,
    val windowClassName: String = "",
)

/**
 * Structured decision for structured `FocentiaReels` debug logging.
 */
data class RuleDecision(
    val counted: Boolean,
    val inReelsContext: Boolean,
    val reason: String,
)

/**
 * Per-platform mutable scroll tracking state for index-settle and debounce checks.
 */
data class PlatformScrollState(
    var lastSettledIndex: Int = -1,
    var lastCountedTimeMs: Long = Long.MIN_VALUE / 2,
    var sawSwipeTransition: Boolean = false,
    var countedFirstInSession: Boolean = false,
) {
    fun reset() {
        lastSettledIndex = -1
        sawSwipeTransition = false
        countedFirstInSession = false
    }
}

/**
 * Layered per-platform Reels/Shorts detection rules for all 4 platforms:
 * Facebook, Instagram, YouTube Shorts, TikTok.
 *
 * Rules:
 * - Debounce: ignores rapid duplicate events within ~700ms (`ReelsContainerSignatures.SWIPE_DEBOUNCE_MS`).
 * - Ignores tiny scrolls (< MIN_SCROLL_DELTA_PX), pull-to-refresh (index 0 negative delta),
 *   horizontal tab switches (dy == 0), comment sheets & normal multi-item feeds (toIndex - fromIndex > 1).
 * - Counts the first reel when entering a verified vertical reel pager session.
 * - Forward-only swipes (`settledIndex > lastSettledIndex`) count +1; backward swipes update baseline
 *   without double-counting unless re-advancing forward.
 */
object ReelsPlatformRules {

    const val SWIPE_COOLDOWN_MS = ReelsContainerSignatures.SWIPE_DEBOUNCE_MS
    const val MIN_SCROLL_DELTA_PX = ReelsContainerSignatures.MIN_SCROLL_DELTA_PX

    fun evaluateDetailed(
        platform: String,
        event: ScrollMetaEvent,
        state: PlatformScrollState,
    ): RuleDecision {
        return when (platform) {
            SocialPlatformRegistry.INSTAGRAM -> evaluateInstagramDetailed(event, state)
            SocialPlatformRegistry.FACEBOOK -> evaluateFacebookDetailed(event, state)
            SocialPlatformRegistry.YOUTUBE -> evaluateYouTubeDetailed(event, state)
            SocialPlatformRegistry.TIKTOK -> evaluateTikTokDetailed(event, state)
            else -> RuleDecision(false, false, "unknown_platform")
        }
    }

    fun evaluate(platform: String, event: ScrollMetaEvent, state: PlatformScrollState): Boolean =
        evaluateDetailed(platform, event, state).counted

    fun evaluateInstagramScroll(event: ScrollMetaEvent, state: PlatformScrollState): Boolean =
        evaluateInstagramDetailed(event, state).counted

    fun evaluateFacebookScroll(event: ScrollMetaEvent, state: PlatformScrollState): Boolean =
        evaluateFacebookDetailed(event, state).counted

    fun evaluateYouTubeScroll(event: ScrollMetaEvent, state: PlatformScrollState): Boolean =
        evaluateYouTubeDetailed(event, state).counted

    fun evaluateTikTokScroll(event: ScrollMetaEvent, state: PlatformScrollState): Boolean =
        evaluateTikTokDetailed(event, state).counted

    private fun evaluateInstagramDetailed(event: ScrollMetaEvent, state: PlatformScrollState): RuleDecision {
        if (!matchesClass(event.className, setOf("ViewPager", "ViewPager2"))) {
            return RuleDecision(false, false, "ig_non_pager_class")
        }
        if (event.fromIndex < 0 || event.fromIndex != event.toIndex) {
            return RuleDecision(false, false, "ig_multi_item_or_invalid_index")
        }
        val dy = event.scrollDeltaY
        if (dy != null) {
            if (dy == 0) {
                state.lastSettledIndex = event.fromIndex
                return RuleDecision(false, false, "ig_horizontal_or_zero_dy")
            }
            if (event.fromIndex == 0 && dy < 0) {
                return RuleDecision(false, true, "ig_pull_to_refresh")
            }
            if (abs(dy) < MIN_SCROLL_DELTA_PX && state.lastSettledIndex == event.fromIndex) {
                return RuleDecision(false, true, "ig_tiny_scroll_same_index")
            }
        }
        return settleAndCheck(event.fromIndex, event.eventTimeMs, state, "ig")
    }

    private fun evaluateFacebookDetailed(event: ScrollMetaEvent, state: PlatformScrollState): RuleDecision {
        if (!matchesClass(event.className, setOf("RecyclerView", "ViewPager2", "ViewPager"))) {
            return RuleDecision(false, false, "fb_non_pager_class")
        }
        // Horizontal tab ViewPager on Facebook has dy == 0 and should be ignored
        if (event.className.contains("ViewPager", ignoreCase = true) &&
            !event.className.contains("ViewPager2", ignoreCase = true) &&
            (event.scrollDeltaY == null || event.scrollDeltaY == 0)
        ) {
            return RuleDecision(false, false, "fb_horizontal_tab_pager")
        }
        return evaluateSingleItemVerticalPager(event, state, "fb")
    }

    private fun evaluateYouTubeDetailed(event: ScrollMetaEvent, state: PlatformScrollState): RuleDecision {
        if (!matchesClass(event.className, setOf("ViewPager", "ViewPager2", "RecyclerView"))) {
            return RuleDecision(false, false, "yt_non_pager_class")
        }
        // Reject normal YouTube home/search feed & comments (multi-item RecyclerView)
        if (event.fromIndex < 0 || event.toIndex < event.fromIndex) {
            return RuleDecision(false, false, "yt_invalid_index")
        }
        if (event.toIndex - event.fromIndex > 1) {
            return RuleDecision(false, false, "yt_multi_item_feed_or_comments")
        }
        return evaluateSingleItemVerticalPager(event, state, "yt")
    }

    private fun evaluateTikTokDetailed(event: ScrollMetaEvent, state: PlatformScrollState): RuleDecision {
        if (!matchesClass(event.className, setOf("ViewPager", "ViewPager2", "RecyclerView", "VerticalViewPager"))) {
            return RuleDecision(false, false, "tik_non_pager_class")
        }
        return evaluateSingleItemVerticalPager(event, state, "tik")
    }

    private fun evaluateSingleItemVerticalPager(
        event: ScrollMetaEvent,
        state: PlatformScrollState,
        prefix: String,
    ): RuleDecision {
        if (event.fromIndex < 0 || event.toIndex < event.fromIndex) {
            return RuleDecision(false, false, "${prefix}_invalid_index")
        }
        val visibleSpan = event.toIndex - event.fromIndex
        if (visibleSpan > 1) {
            return RuleDecision(false, false, "${prefix}_multi_item_list")
        }
        val dy = event.scrollDeltaY
        if (dy != null) {
            if (dy == 0) {
                return RuleDecision(false, false, "${prefix}_zero_dy")
            }
            if (event.fromIndex == 0 && dy < 0) {
                return RuleDecision(false, true, "${prefix}_pull_to_refresh")
            }
            if (abs(dy) < MIN_SCROLL_DELTA_PX && visibleSpan == 0 && state.lastSettledIndex == event.fromIndex) {
                return RuleDecision(false, true, "${prefix}_tiny_scroll")
            }
        }
        if (visibleSpan == 1) {
            state.sawSwipeTransition = true
            return RuleDecision(false, true, "${prefix}_mid_swipe_transition")
        }
        val decision = settleAndCheck(event.fromIndex, event.eventTimeMs, state, prefix)
        state.sawSwipeTransition = false
        return decision
    }

    private fun settleAndCheck(
        settledIndex: Int,
        eventTimeMs: Long,
        state: PlatformScrollState,
        prefix: String,
    ): RuleDecision {
        if (state.lastSettledIndex == -1) {
            // Entering a vertical reels pager: count the first reel cleanly if not within debounce window
            state.lastSettledIndex = settledIndex
            val elapsed = eventTimeMs - state.lastCountedTimeMs
            if (elapsed in 0 until SWIPE_COOLDOWN_MS) {
                return RuleDecision(false, true, "${prefix}_first_reel_debounced")
            }
            state.lastCountedTimeMs = eventTimeMs
            state.countedFirstInSession = true
            return RuleDecision(true, true, "${prefix}_first_reel_entered")
        }

        if (settledIndex == state.lastSettledIndex) {
            return RuleDecision(false, true, "${prefix}_duplicate_same_index")
        }

        if (settledIndex < state.lastSettledIndex) {
            // Backward swipe to a previous reel: update baseline without counting (forward-only rule)
            state.lastSettledIndex = settledIndex
            return RuleDecision(false, true, "${prefix}_backward_swipe_ignored")
        }

        val elapsed = eventTimeMs - state.lastCountedTimeMs
        state.lastSettledIndex = settledIndex
        if (elapsed in 0 until SWIPE_COOLDOWN_MS) {
            return RuleDecision(false, true, "${prefix}_debounced_within_${SWIPE_COOLDOWN_MS}ms")
        }

        state.lastCountedTimeMs = eventTimeMs
        return RuleDecision(true, true, "${prefix}_forward_swipe_counted")
    }

    private fun matchesClass(className: String, allowed: Set<String>): Boolean {
        if (className.isBlank()) return false
        return allowed.any { className.contains(it, ignoreCase = true) }
    }
}
