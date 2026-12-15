package com.focentia.app.notch

import com.focentia.app.usage.SocialPlatformRegistry
import java.util.Random

/**
 * Pure Kotlin state machine controlling:
 * 1. WHEN the temporary Social Usage Chip ("YT 1m", "YT 2h 10m") should appear:
 *    - Shows for 12s (`USAGE_CHIP_DISPLAY_MS`, in 10-20s range) when entering a tracked social app.
 *    - Does NOT stay permanently on screen after those seconds.
 *    - Re-shows on leaving & re-opening, with a 12s debounce (`USAGE_CHIP_REENTRY_DEBOUNCE_MS`)
 *      so quick app switches don't spam.
 *    - While continuously inside the same social app, re-shows every 10-20 minutes (randomized
 *      between `USAGE_CHIP_RESHOW_MIN_MS` and `USAGE_CHIP_RESHOW_MAX_MS`).
 * 2. HOW Glory's face reacts to daily social usage time (ONLY while chip/message is shown):
 *    - Uses `effectiveMinutes = maxOf(platformTodayMinutes, combinedSocialTodayMinutes)`
 *    - `< 180m` (<3h): calm, caring face (`NotchGloryMood.CARING`)
 *    - `180..269m` (3h to <4.5h): strong cute-angry face with wide stern eyes (`NotchGloryMood.CUTE_ANGRY`)
 *    - `>= 270m` (4.5-5h+): clearly stronger reaction, shown firmly (`NotchGloryMood.FIRM_ANGRY`)
 *
 * Pure Kotlin with explicit `nowMs` timestamps for deterministic simulated-clock JVM tests.
 */
class NotchUsageChipController(
    private val rng: Random = Random(),
) {

    data class ChipTrigger(
        val platform: String,
        val badgeText: String,
        val mood: NotchGloryMood,
        val displayDurationMs: Long,
        val contextTag: String,
        val reason: Reason,
    ) {
        enum class Reason {
            APP_ENTER,
            PERIODIC_RESHOW,
        }
    }

    private var currentPlatform: String? = null
    private var lastChipShownAtMs: Long = 0L
    private var nextReshowDelayMs: Long = NotchBehaviorConfig.USAGE_CHIP_RESHOW_MIN_MS
    private var lastExitedPlatform: String? = null
    private var lastExitedAtMs: Long = 0L

    private fun pickNextReshowDelayMs(): Long {
        val minMs = NotchBehaviorConfig.USAGE_CHIP_RESHOW_MIN_MS
        val maxMs = NotchBehaviorConfig.USAGE_CHIP_RESHOW_MAX_MS
        val span = (maxMs - minMs).toInt().coerceAtLeast(1)
        return minMs + rng.nextInt(span + 1).toLong()
    }

    /**
     * Resolves Glory's usage-based mood using the clear, unified rule:
     * `effectiveMinutes = maxOf(platformTodayMinutes, combinedSocialTodayMinutes)`.
     */
    fun resolveUsageMood(
        platformTodayMinutes: Int,
        combinedSocialTodayMinutes: Int,
    ): NotchGloryMood {
        val effective = maxOf(
            platformTodayMinutes.coerceAtLeast(0),
            combinedSocialTodayMinutes.coerceAtLeast(0),
        )
        return when {
            effective >= NotchBehaviorConfig.USAGE_MOOD_CUTE_ANGRY_MINUTES -> NotchGloryMood.FIRM_ANGRY
            effective >= NotchBehaviorConfig.USAGE_MOOD_WORRIED_MINUTES -> NotchGloryMood.CUTE_ANGRY
            else -> NotchGloryMood.CARING
        }
    }

    /**
     * Formats the usage chip badge using the platform short label and today's total minutes
     * for that platform (e.g. "YT 1m", "YT 2h 10m", "FB 0m", Bangla "YT ২ঘ ১০মি").
     */
    fun formatTodayUsageChip(platform: String, platformTodayMinutes: Int, isBn: Boolean): String {
        val prefix = SocialPlatformRegistry.platformShortLabel(platform)
        if (prefix.isEmpty()) return ""
        val formattedTime = NotchSocialMoodEngine.formatCompactMinutes(platformTodayMinutes.coerceAtLeast(0), isBn)
        return "$prefix $formattedTime"
    }

    /**
     * Called on each notch tick with the current foreground social platform (or null if outside social apps).
     * Returns a [ChipTrigger] only at the exact moments the temporary chip should be enqueued;
     * returns null otherwise so the notch stays quiet in normal pill mode.
     */
    fun onTick(
        nowMs: Long,
        activePlatform: String?,
        platformTodayMinutes: Int,
        combinedSocialTodayMinutes: Int,
        isBn: Boolean,
    ): ChipTrigger? {
        if (activePlatform.isNullOrBlank()) {
            val prev = currentPlatform
            if (prev != null) {
                lastExitedPlatform = prev
                lastExitedAtMs = nowMs
                currentPlatform = null
            }
            return null
        }

        val mood = resolveUsageMood(platformTodayMinutes, combinedSocialTodayMinutes)
        val contextTag = "social:$activePlatform"

        // Case 1: Newly entered this social app (or switched from another social app)
        if (activePlatform != currentPlatform) {
            val prev = currentPlatform
            if (prev != null) {
                lastExitedPlatform = prev
                lastExitedAtMs = nowMs
            }
            currentPlatform = activePlatform

            val isQuickReentry = lastExitedPlatform == activePlatform &&
                lastExitedAtMs > 0L &&
                (nowMs - lastExitedAtMs) < NotchBehaviorConfig.USAGE_CHIP_REENTRY_DEBOUNCE_MS

            if (isQuickReentry) {
                // Debounced: do not spam chip on quick app switch, but keep periodic timer anchored
                if (lastChipShownAtMs <= 0L) {
                    lastChipShownAtMs = nowMs
                }
                return null
            }

            lastChipShownAtMs = nowMs
            nextReshowDelayMs = pickNextReshowDelayMs()
            val badge = formatTodayUsageChip(activePlatform, platformTodayMinutes, isBn)
            if (badge.isEmpty()) return null
            return ChipTrigger(
                platform = activePlatform,
                badgeText = badge,
                mood = mood,
                displayDurationMs = NotchBehaviorConfig.USAGE_CHIP_DISPLAY_MS,
                contextTag = contextTag,
                reason = ChipTrigger.Reason.APP_ENTER,
            )
        }

        // Case 2: Continuously staying inside the same social app -> re-show every 10-20 minutes
        if (lastChipShownAtMs > 0L &&
            (nowMs - lastChipShownAtMs) >= nextReshowDelayMs
        ) {
            lastChipShownAtMs = nowMs
            nextReshowDelayMs = pickNextReshowDelayMs()
            val badge = formatTodayUsageChip(activePlatform, platformTodayMinutes, isBn)
            if (badge.isEmpty()) return null
            return ChipTrigger(
                platform = activePlatform,
                badgeText = badge,
                mood = mood,
                displayDurationMs = NotchBehaviorConfig.USAGE_CHIP_DISPLAY_MS,
                contextTag = contextTag,
                reason = ChipTrigger.Reason.PERIODIC_RESHOW,
            )
        }

        return null
    }

    fun reset() {
        currentPlatform = null
        lastChipShownAtMs = 0L
        nextReshowDelayMs = NotchBehaviorConfig.USAGE_CHIP_RESHOW_MIN_MS
        lastExitedPlatform = null
        lastExitedAtMs = 0L
    }
}
