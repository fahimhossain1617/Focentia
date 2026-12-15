package com.focentia.app.reels

import com.focentia.app.usage.SocialPlatformRegistry

/**
 * Single configurable table for per-platform Reels/Shorts vertical pager signatures.
 *
 * NOTE ON VERIFICATION:
 * - Class/scroll patterns for Instagram and Facebook were previously observed in real-device logs.
 * - View ID resource signatures and YouTube Shorts / TikTok container hints are UNVERIFIED because
 *   no physical Android device with the 4 apps was connected for `uiautomator dump` during this build.
 * - All detection falls back cleanly to single-item vertical pager scroll heuristics without ever
 *   reading screen text or contentDescription.
 */
object ReelsContainerSignatures {

    const val SWIPE_DEBOUNCE_MS = 700L
    const val MIN_SCROLL_DELTA_PX = 80

    data class PlatformSignature(
        val platform: String,
        val allowedPagerClasses: Set<String>,
        val windowClassHints: Set<String>,
        val requireNonZeroDeltaY: Boolean,
        val allowSingleItemRecyclerView: Boolean,
        val verifiedOnDevice: Boolean,
    )

    val SIGNATURES: Map<String, PlatformSignature> = mapOf(
        SocialPlatformRegistry.FACEBOOK to PlatformSignature(
            platform = SocialPlatformRegistry.FACEBOOK,
            allowedPagerClasses = setOf("RecyclerView", "ViewPager2", "ViewPager"),
            windowClassHints = setOf("Reels", "FbShorts", "Shorts"),
            requireNonZeroDeltaY = true,
            allowSingleItemRecyclerView = true,
            verifiedOnDevice = true,
        ),
        SocialPlatformRegistry.INSTAGRAM to PlatformSignature(
            platform = SocialPlatformRegistry.INSTAGRAM,
            allowedPagerClasses = setOf("ViewPager", "ViewPager2"),
            windowClassHints = setOf("Clips", "Reels"),
            requireNonZeroDeltaY = true,
            allowSingleItemRecyclerView = false,
            verifiedOnDevice = true,
        ),
        SocialPlatformRegistry.YOUTUBE to PlatformSignature(
            platform = SocialPlatformRegistry.YOUTUBE,
            allowedPagerClasses = setOf("ViewPager", "ViewPager2", "RecyclerView"),
            windowClassHints = setOf("ReelWatch", "Shorts"),
            requireNonZeroDeltaY = true,
            allowSingleItemRecyclerView = true,
            verifiedOnDevice = false,
        ),
        SocialPlatformRegistry.TIKTOK to PlatformSignature(
            platform = SocialPlatformRegistry.TIKTOK,
            allowedPagerClasses = setOf("ViewPager", "ViewPager2", "RecyclerView", "VerticalViewPager"),
            windowClassHints = setOf("MainActivity", "DetailActivity", "Feed"),
            requireNonZeroDeltaY = true,
            allowSingleItemRecyclerView = true,
            verifiedOnDevice = false,
        ),
    )

    fun forPlatform(platform: String): PlatformSignature? = SIGNATURES[platform]
}
