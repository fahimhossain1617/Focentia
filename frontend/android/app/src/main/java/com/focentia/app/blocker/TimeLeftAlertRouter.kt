package com.focentia.app.blocker

/**
 * Single decision-point router for temporary-pass "time left" warnings.
 *
 * Guarantees at most ONE alert channel is used for a given (packageName, endsAtElapsedMs, minutesLeft):
 * - Primary: the light in-app overlay card with Glory face, OK, and +5 minutes.
 * - Fallback: the system notification with +5 minutes, ONLY when the card cannot be shown
 *   (overlay permission missing, screen off/locked, or overlay attach failed).
 * - Never posts the system notification and never triggers a Notch bubble while the card is shown.
 * - Deduplicates repeated triggers for the same (packageName, endsAtElapsedMs, minutesLeft).
 */
class TimeLeftAlertRouter {

    enum class Outcome {
        CARD,
        NOTIFICATION_FALLBACK,
        SUPPRESSED_DUPLICATE,
        NONE,
    }

    private var lastAlertKey: String? = null

    fun dispatch(
        packageName: String,
        endsAtElapsedMs: Long,
        minutesLeft: Int,
        canShowCard: Boolean,
        showCard: () -> Boolean,
        showNotification: () -> Boolean,
    ): Outcome {
        val key = "$packageName|$endsAtElapsedMs|$minutesLeft"
        if (lastAlertKey == key) {
            return Outcome.SUPPRESSED_DUPLICATE
        }

        if (canShowCard && showCard()) {
            lastAlertKey = key
            return Outcome.CARD
        }

        if (showNotification()) {
            lastAlertKey = key
            return Outcome.NOTIFICATION_FALLBACK
        }

        return Outcome.NONE
    }

    fun resetForPackage(packageName: String) {
        val current = lastAlertKey ?: return
        if (current.startsWith("$packageName|")) {
            lastAlertKey = null
        }
    }

    companion object {
        const val FIVE_MINUTES_MS: Long = 5L * 60_000L

        /**
         * Pure helper for +5 minutes extension math: adds exactly 5 minutes to the
         * current remaining expiry (never resets from "now", so 2m left -> 7m left).
         */
        fun computeExtendedEndsAtMs(currentEndsAtMs: Long, nowMs: Long): Long {
            val base = maxOf(currentEndsAtMs, nowMs)
            return base + FIVE_MINUTES_MS
        }
    }
}
