package com.focentia.app.usage

import android.os.SystemClock
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Lightweight, lock-free in-memory live state shared between `ReelsCounterService` (in `reels` flavor),
 * `ReelsUsagePlugin`, `FocentiaNativePlugin`, and `NotchOverlayManager`.
 *
 * Holds ONLY aggregate counts and platform keys — zero screen text or raw swipe history.
 */
object ReelsLiveState {

    data class Snapshot(
        val inReelsContext: Boolean = false,
        val activePlatform: String? = null,
        val activePlatformCountToday: Int = 0,
        val totalReelsToday: Int = 0,
        val perPlatformReelsToday: Map<String, Int> = emptyMap(),
        val totalSocialTimeTodayMs: Long = 0L,
        val lastReelElapsedMs: Long = 0L,
        val leftReelsElapsedMs: Long = 0L,
        val dateKey: String = "",
    )

    interface Listener {
        fun onCounterUpdate(
            date: String,
            platform: String?,
            reelsCount: Int,
            totalReelsToday: Int,
            reason: String,
        )
    }

    private val listeners = CopyOnWriteArrayList<Listener>()

    @Volatile
    private var snapshot = Snapshot()

    fun getSnapshot(): Snapshot = snapshot

    fun addListener(listener: Listener) {
        listeners.addIfAbsent(listener)
    }

    fun removeListener(listener: Listener) {
        listeners.remove(listener)
    }

    fun onReelCounted(
        date: String,
        platform: String,
        record: DailyUsageRecord,
        elapsedNowMs: Long = SystemClock.elapsedRealtime(),
    ) {
        val perPlatform = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { key ->
            record.platforms[key]?.reelsCount ?: 0
        }
        val totalReels = perPlatform.values.sum()
        val platformCount = perPlatform[platform] ?: 0
        val totalSocialMs = record.platforms.values.sumOf { it.totalAppTimeMs } + record.otherSocialMediaTimeMs

        snapshot = Snapshot(
            inReelsContext = true,
            activePlatform = platform,
            activePlatformCountToday = platformCount,
            totalReelsToday = totalReels,
            perPlatformReelsToday = perPlatform,
            totalSocialTimeTodayMs = totalSocialMs,
            lastReelElapsedMs = elapsedNowMs,
            leftReelsElapsedMs = 0L,
            dateKey = date,
        )

        notifyAll(date, platform, platformCount, totalReels, "reel_counted")
    }

    fun onReelsContextExited(elapsedNowMs: Long = SystemClock.elapsedRealtime()) {
        val prev = snapshot
        if (!prev.inReelsContext) return
        snapshot = prev.copy(
            inReelsContext = false,
            leftReelsElapsedMs = elapsedNowMs,
        )
    }

    fun onStatsRefreshed(record: DailyUsageRecord, reason: String = "stats_refreshed") {
        val perPlatform = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { key ->
            record.platforms[key]?.reelsCount ?: 0
        }
        val totalReels = perPlatform.values.sum()
        val totalSocialMs = record.platforms.values.sumOf { it.totalAppTimeMs } + record.otherSocialMediaTimeMs
        val prev = snapshot
        val activePlat = prev.activePlatform
        snapshot = prev.copy(
            activePlatformCountToday = if (activePlat != null) perPlatform[activePlat] ?: 0 else 0,
            totalReelsToday = totalReels,
            perPlatformReelsToday = perPlatform,
            totalSocialTimeTodayMs = totalSocialMs,
            dateKey = record.date,
        )
        notifyAll(record.date, activePlat, snapshot.activePlatformCountToday, totalReels, reason)
    }

    fun onDataCleared() {
        snapshot = Snapshot()
        notifyAll("", null, 0, 0, "data_cleared")
    }

    private fun notifyAll(
        date: String,
        platform: String?,
        reelsCount: Int,
        totalReelsToday: Int,
        reason: String,
    ) {
        for (l in listeners) {
            try {
                l.onCounterUpdate(date, platform, reelsCount, totalReelsToday, reason)
            } catch (_: Throwable) {
            }
        }
    }
}
