package com.focentia.app.reels

import android.accessibilityservice.AccessibilityService
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import com.focentia.app.usage.AppUsageReader
import com.focentia.app.usage.SocialPlatformRegistry
import com.focentia.app.usage.UsageStore

/**
 * Production Reels Counter Accessibility Service (`reels` flavor ONLY).
 *
 * STRICT PRIVACY & ARCHITECTURE CONTRACT (docs/reels-counter.md):
 * - Completely separate from `FocentiaBlockerService`.
 * - Observe-only: never performs clicks, gestures, overlays, or settings changes.
 * - Never accesses `event.text`, `event.contentDescription`, `event.source`, or `rootInActiveWindow`.
 * - `packageNames` is strictly limited to the 6 target packages in XML config.
 * - Immediately stops recording if `reelsCounterEnabled` or the platform toggle is OFF in `UsageStore`.
 * - Ends watch sessions on app switch (assisted by UsageStats when active, without widening
 *   `packageNames`), screen off (`ACTION_SCREEN_OFF`), or 45s idle (without adding the idle gap).
 */
class ReelsCounterService : AccessibilityService() {

    private lateinit var store: UsageStore
    private lateinit var sessionTracker: ReelsWatchSessionTracker

    private val mainHandler = Handler(Looper.getMainLooper())
    private val scrollStates = mutableMapOf<String, PlatformScrollState>()
    private var lastObservedPlatform: String? = null
    private var screenReceiverRegistered = false

    private val idleTimeoutRunnable = Runnable {
        if (::sessionTracker.isInitialized) {
            sessionTracker.endSessionOnIdleTimeout()
        }
        resetAllScrollStates()
        stopForegroundExitWatcher()
    }

    /**
     * Lightweight app-exit watcher that runs ONLY while a Reels watch session is actively in
     * progress (stops immediately on idle, screen off, or app switch). Uses UsageStatsManager
     * so we never widen `packageNames` in the AccessibilityService XML config.
     */
    private val foregroundExitWatcher = object : Runnable {
        override fun run() {
            if (!::sessionTracker.isInitialized || !sessionTracker.isSessionActive()) return
            val activePlatform = sessionTracker.activePlatform ?: return
            if (hasLeftActivePlatformViaUsageStats(activePlatform)) {
                sessionTracker.endSessionOnExit(System.currentTimeMillis())
                resetAllScrollStates()
                mainHandler.removeCallbacks(idleTimeoutRunnable)
                return
            }
            mainHandler.postDelayed(this, EXIT_WATCH_INTERVAL_MS)
        }
    }

    private val screenOffReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == Intent.ACTION_SCREEN_OFF) {
                if (::sessionTracker.isInitialized) {
                    sessionTracker.endSessionOnExit(System.currentTimeMillis())
                }
                resetAllScrollStates()
                mainHandler.removeCallbacks(idleTimeoutRunnable)
                stopForegroundExitWatcher()
            }
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        store = UsageStore(applicationContext)
        sessionTracker = ReelsWatchSessionTracker { date, platform, countDelta, timeMsDelta ->
            store.addReelsDelta(date, platform, countDelta, timeMsDelta)
        }
        if (!screenReceiverRegistered) {
            val filter = IntentFilter(Intent.ACTION_SCREEN_OFF)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(screenOffReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                registerReceiver(screenOffReceiver, filter)
            }
            screenReceiverRegistered = true
        }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null || !::store.isInitialized || !::sessionTracker.isInitialized) return

        val settings = store.loadSettings()
        if (!settings.reelsCounterEnabled) {
            if (sessionTracker.isSessionActive()) {
                sessionTracker.endSessionOnExit(System.currentTimeMillis())
                mainHandler.removeCallbacks(idleTimeoutRunnable)
                stopForegroundExitWatcher()
            }
            return
        }

        val eventType = event.eventType
        if (eventType != AccessibilityEvent.TYPE_VIEW_SCROLLED &&
            eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED
        ) {
            return
        }

        val pkg = event.packageName?.toString() ?: return
        val platform = SocialPlatformRegistry.platformForPackage(pkg) ?: return

        if (eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            if (lastObservedPlatform != null && lastObservedPlatform != platform) {
                sessionTracker.endSessionOnExit(System.currentTimeMillis())
                mainHandler.removeCallbacks(idleTimeoutRunnable)
                stopForegroundExitWatcher()
                scrollStates[lastObservedPlatform]?.reset()
            }
            lastObservedPlatform = platform
            return
        }

        // TYPE_VIEW_SCROLLED
        if (!settings.isPlatformEnabled(platform)) {
            if (sessionTracker.activePlatform == platform) {
                sessionTracker.endSessionOnExit(System.currentTimeMillis())
                mainHandler.removeCallbacks(idleTimeoutRunnable)
                stopForegroundExitWatcher()
            }
            return
        }

        val meta = ScrollMetaEvent(
            packageName = pkg,
            className = event.className?.toString() ?: "",
            fromIndex = event.fromIndex,
            toIndex = event.toIndex,
            itemCount = event.itemCount,
            scrollDeltaY = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) event.scrollDeltaY else null,
            eventTimeMs = event.eventTime,
        )

        val state = scrollStates.getOrPut(platform) { PlatformScrollState() }
        val confirmedSwipe = ReelsPlatformRules.evaluate(platform, meta, state)
        if (confirmedSwipe) {
            val nowWallMs = System.currentTimeMillis()
            lastObservedPlatform = platform
            sessionTracker.onConfirmedSwipe(platform, nowWallMs)
            rescheduleIdleTimeout()
            startForegroundExitWatcher()
        }
    }

    override fun onInterrupt() {
        if (::sessionTracker.isInitialized) {
            sessionTracker.endSessionOnExit(System.currentTimeMillis())
        }
        mainHandler.removeCallbacks(idleTimeoutRunnable)
        stopForegroundExitWatcher()
    }

    override fun onDestroy() {
        if (::sessionTracker.isInitialized) {
            sessionTracker.endSessionOnExit(System.currentTimeMillis())
        }
        mainHandler.removeCallbacks(idleTimeoutRunnable)
        stopForegroundExitWatcher()
        if (screenReceiverRegistered) {
            try {
                unregisterReceiver(screenOffReceiver)
            } catch (_: Throwable) {
            }
            screenReceiverRegistered = false
        }
        super.onDestroy()
    }

    private fun rescheduleIdleTimeout() {
        mainHandler.removeCallbacks(idleTimeoutRunnable)
        mainHandler.postDelayed(idleTimeoutRunnable, ReelsWatchSessionTracker.IDLE_TIMEOUT_MS)
    }

    private fun startForegroundExitWatcher() {
        mainHandler.removeCallbacks(foregroundExitWatcher)
        mainHandler.postDelayed(foregroundExitWatcher, EXIT_WATCH_INTERVAL_MS)
    }

    private fun stopForegroundExitWatcher() {
        mainHandler.removeCallbacks(foregroundExitWatcher)
    }

    private fun resetAllScrollStates() {
        for (state in scrollStates.values) {
            state.reset()
        }
    }

    private fun hasLeftActivePlatformViaUsageStats(activePlatform: String): Boolean {
        if (!AppUsageReader.hasUsageAccessPermission(applicationContext)) return false
        val usm = getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager ?: return false
        val now = System.currentTimeMillis()
        val events = try {
            usm.queryEvents(now - 10_000L, now)
        } catch (_: Throwable) {
            return false
        } ?: return false

        var latestForegroundPkg: String? = null
        val ev = UsageEvents.Event()
        while (events.hasNextEvent()) {
            events.getNextEvent(ev)
            val isFg = ev.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND ||
                (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && ev.eventType == UsageEvents.Event.ACTIVITY_RESUMED)
            if (isFg && !ev.packageName.isNullOrEmpty()) {
                latestForegroundPkg = ev.packageName
            }
        }
        if (latestForegroundPkg == null) return false
        return SocialPlatformRegistry.platformForPackage(latestForegroundPkg) != activePlatform
    }

    companion object {
        private const val EXIT_WATCH_INTERVAL_MS = 5_000L
    }
}
