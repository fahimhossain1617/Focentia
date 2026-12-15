package com.focentia.app.reels

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Pure watch-time session tracker for Reels/Shorts.
 *
 * Rules:
 * - Uses monotonic `elapsedRealtimeMs` for interval durations so wall-clock edits / DST / timezone
 *   changes never corrupt watch-time math.
 * - Uses `wallMs` + current `TimeZone` (supplied via `timeZoneProvider`) to attribute counts and
 *   durations to the exact local calendar day (`YYYY-MM-DD`), splitting across local midnight.
 * - Caps single-reel viewing tail at `IDLE_TIMEOUT_MS` (45 seconds); never adds idle gap after timeout.
 * - Emits deltas immediately on every reel / exit so process death or reboot loses minimal data.
 */
class ReelsWatchSessionTracker(
    private val timeZoneProvider: () -> TimeZone = { TimeZone.getDefault() },
    private val onPersistDelta: (date: String, platform: String, countDelta: Int, timeMsDelta: Long) -> Unit,
) {
    constructor(
        timeZone: TimeZone,
        onPersistDelta: (date: String, platform: String, countDelta: Int, timeMsDelta: Long) -> Unit,
    ) : this({ timeZone }, onPersistDelta)

    var activePlatform: String? = null
        private set
    var lastSwipeWallMs: Long = 0L
        private set
    var lastSwipeElapsedMs: Long = 0L
        private set

    fun isSessionActive(): Boolean = activePlatform != null

    /**
     * Records a confirmed Reel for `platform` at `nowWallMs` and monotonic `nowElapsedMs`.
     */
    fun onConfirmedSwipe(
        platform: String,
        nowWallMs: Long,
        nowElapsedMs: Long = nowWallMs,
    ) {
        val currentPlatform = activePlatform
        if (currentPlatform != null && currentPlatform != platform) {
            endSessionOnExit(nowWallMs, nowElapsedMs)
        }

        val tz = timeZoneProvider()
        val todayStr = formatLocalDate(nowWallMs, tz)

        if (activePlatform == platform) {
            val gapMs = nowElapsedMs - lastSwipeElapsedMs
            if (gapMs in 1..IDLE_TIMEOUT_MS) {
                val segStartWall = nowWallMs - gapMs
                val splits = splitDurationAcrossMidnight(segStartWall, nowWallMs, tz)
                for ((date, ms) in splits) {
                    val countForDay = if (date == todayStr) 1 else 0
                    onPersistDelta(date, platform, countForDay, ms)
                }
                if (splits.none { it.first == todayStr }) {
                    onPersistDelta(todayStr, platform, 1, 0L)
                }
            } else {
                // Gap exceeded 45s idle (or reboot reset elapsedRealtime): do NOT add idle gap.
                onPersistDelta(todayStr, platform, 1, 0L)
            }
            lastSwipeWallMs = nowWallMs
            lastSwipeElapsedMs = nowElapsedMs
        } else {
            activePlatform = platform
            lastSwipeWallMs = nowWallMs
            lastSwipeElapsedMs = nowElapsedMs
            onPersistDelta(todayStr, platform, 1, 0L)
        }
    }

    /**
     * Ends an active session due to app switch or screen off (`ACTION_SCREEN_OFF`).
     * Attributes the viewing tail using monotonic `exitElapsedMs` up to 45s max.
     */
    fun endSessionOnExit(
        exitWallMs: Long,
        exitElapsedMs: Long = exitWallMs,
    ) {
        val platform = activePlatform ?: return
        val gapMs = exitElapsedMs - lastSwipeElapsedMs
        activePlatform = null
        lastSwipeWallMs = 0L
        lastSwipeElapsedMs = 0L

        if (gapMs in 1..IDLE_TIMEOUT_MS) {
            val tz = timeZoneProvider()
            val splits = splitDurationAcrossMidnight(exitWallMs - gapMs, exitWallMs, tz)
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
        lastSwipeElapsedMs = 0L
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
