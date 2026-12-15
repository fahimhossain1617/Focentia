package com.focentia.app.reels

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Pure watch-time session tracker for Reels/Shorts (docs/reels-counter.md Section 6).
 *
 * Rules:
 * - Start a session on a confirmed Reels swipe.
 * - Continue while subsequent swipes arrive within `IDLE_TIMEOUT_MS` (45 seconds).
 * - End on app switch, screen off (`ACTION_SCREEN_OFF`), or 45 seconds idle.
 * - Never add the 45-second idle gap after the last swipe.
 * - Split watch duration across local midnight (`YYYY-MM-DD`) when a session crosses 00:00.
 * - Emit deltas immediately on every swipe / session end so OS kills lose minimal data.
 */
class ReelsWatchSessionTracker(
    private val timeZone: TimeZone = TimeZone.getDefault(),
    private val onPersistDelta: (date: String, platform: String, countDelta: Int, timeMsDelta: Long) -> Unit,
) {

    var activePlatform: String? = null
        private set
    var lastSwipeWallMs: Long = 0L
        private set

    fun isSessionActive(): Boolean = activePlatform != null

    /**
     * Records a confirmed Reels swipe for `platform` at `nowWallMs`.
     */
    fun onConfirmedSwipe(platform: String, nowWallMs: Long) {
        val currentPlatform = activePlatform
        if (currentPlatform != null && currentPlatform != platform) {
            // Switched directly to another platform's Reels; close previous session cleanly.
            endSessionOnExit(nowWallMs)
        }

        val todayStr = formatLocalDate(nowWallMs, timeZone)
        if (activePlatform == platform) {
            val gapMs = nowWallMs - lastSwipeWallMs
            if (gapMs in 1..IDLE_TIMEOUT_MS) {
                val splits = splitDurationAcrossMidnight(lastSwipeWallMs, nowWallMs, timeZone)
                for ((date, ms) in splits) {
                    val countForDay = if (date == todayStr) 1 else 0
                    onPersistDelta(date, platform, countForDay, ms)
                }
                if (splits.none { it.first == todayStr }) {
                    onPersistDelta(todayStr, platform, 1, 0L)
                }
            } else {
                // Gap exceeded 45s idle (or clock jumped backwards): do NOT add idle gap.
                onPersistDelta(todayStr, platform, 1, 0L)
            }
            lastSwipeWallMs = nowWallMs
        } else {
            // Start a new session on this confirmed swipe.
            activePlatform = platform
            lastSwipeWallMs = nowWallMs
            onPersistDelta(todayStr, platform, 1, 0L)
        }
    }

    /**
     * Ends an active session due to app switch or screen off (`ACTION_SCREEN_OFF`).
     * If exit happens within 45s of the last swipe, attributes the viewing tail up to `exitWallMs`
     * (split across midnight if needed). Never adds an idle gap > 45s.
     */
    fun endSessionOnExit(exitWallMs: Long) {
        val platform = activePlatform ?: return
        val gapMs = exitWallMs - lastSwipeWallMs
        activePlatform = null
        lastSwipeWallMs = 0L

        if (gapMs in 1..IDLE_TIMEOUT_MS) {
            val splits = splitDurationAcrossMidnight(exitWallMs - gapMs, exitWallMs, timeZone)
            for ((date, ms) in splits) {
                onPersistDelta(date, platform, 0, ms)
            }
        }
    }

    /**
     * Ends an active session due to 45s idle timeout.
     * Explicitly does NOT add the idle gap after the last swipe.
     */
    fun endSessionOnIdleTimeout() {
        activePlatform = null
        lastSwipeWallMs = 0L
    }

    companion object {
        const val IDLE_TIMEOUT_MS = 45_000L

        fun formatLocalDate(wallMs: Long, tz: TimeZone = TimeZone.getDefault()): String {
            val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
            fmt.timeZone = tz
            return fmt.format(Date(wallMs))
        }

        /**
         * Splits `[startWallMs, endWallMs]` across local midnight boundaries into
         * `(YYYY-MM-DD, durationMs)` pairs.
         */
        fun splitDurationAcrossMidnight(
            startWallMs: Long,
            endWallMs: Long,
            tz: TimeZone = TimeZone.getDefault(),
        ): List<Pair<String, Long>> {
            if (endWallMs <= startWallMs) return emptyList()

            val result = mutableListOf<Pair<String, Long>>()
            var cursor = startWallMs
            val cal = Calendar.getInstance(tz)

            while (cursor < endWallMs) {
                cal.timeInMillis = cursor
                val dateStr = formatLocalDate(cursor, tz)
                cal.set(Calendar.HOUR_OF_DAY, 0)
                cal.set(Calendar.MINUTE, 0)
                cal.set(Calendar.SECOND, 0)
                cal.set(Calendar.MILLISECOND, 0)
                cal.add(Calendar.DAY_OF_YEAR, 1)
                val nextMidnight = cal.timeInMillis

                val segmentEnd = minOf(endWallMs, nextMidnight)
                val duration = segmentEnd - cursor
                if (duration > 0L) {
                    result.add(dateStr to duration)
                }
                cursor = segmentEnd
            }

            return result
        }
    }
}
