package com.focentia.app.reels

import android.accessibilityservice.AccessibilityService
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.accessibility.AccessibilityEvent
import com.focentia.app.usage.ReelsLiveState
import com.focentia.app.usage.SocialPlatformRegistry
import com.focentia.app.usage.UsageStore

/**
 * Production Reels Counter Accessibility Service (`reels` flavor ONLY).
 *
 * STRICT PRIVACY, BATTERY & ARCHITECTURE CONTRACT:
 * - Completely separate from `FocentiaBlockerService` (Distraction Blocker untouched).
 * - Observe-only: `canPerformGestures="false"`, `canRetrieveWindowContent="false"`.
 * - Never accesses `event.text`, `event.contentDescription`, `event.source`, or `rootInActiveWindow`.
 * - `packageNames` strictly limited to the 6 social media packages in XML config.
 * - Zero polling loops, zero wake locks, zero extra foreground services.
 * - Structured debug logs under tag `FocentiaReels` (package, context, count/ignore reason only).
 */
class ReelsCounterService : AccessibilityService() {

    private lateinit var store: UsageStore
    private lateinit var sessionTracker: ReelsWatchSessionTracker

    private val mainHandler = Handler(Looper.getMainLooper())
    private val scrollStates = mutableMapOf<String, PlatformScrollState>()
    private var lastObservedPlatform: String? = null
    private var lastWindowClassName: String = ""
    private var screenReceiverRegistered = false

    private val idleTimeoutRunnable = Runnable {
        if (::sessionTracker.isInitialized) {
            sessionTracker.endSessionOnIdleTimeout()
        }
        resetAllScrollStates()
        ReelsLiveState.onReelsContextExited(SystemClock.elapsedRealtime())
        Log.d(TAG, "context=idle_timeout reason=session_ended_no_idle_added")
    }

    private val screenOffReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == Intent.ACTION_SCREEN_OFF) {
                val nowWall = System.currentTimeMillis()
                val nowElapsed = SystemClock.elapsedRealtime()
                if (::sessionTracker.isInitialized) {
                    sessionTracker.endSessionOnExit(nowWall, nowElapsed)
                }
                resetAllScrollStates()
                mainHandler.removeCallbacks(idleTimeoutRunnable)
                ReelsLiveState.onReelsContextExited(nowElapsed)
                Log.d(TAG, "context=screen_off reason=session_ended")
            }
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        store = UsageStore(applicationContext)
        store.syncAccessibilityObservedState(true)

        sessionTracker = ReelsWatchSessionTracker { date, platform, countDelta, timeMsDelta ->
            val updated = store.addReelsDelta(date, platform, countDelta, timeMsDelta)
            if (countDelta > 0) {
                ReelsLiveState.onReelCounted(date, platform, updated, SystemClock.elapsedRealtime())
            }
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
        Log.d(TAG, "context=service_connected reason=ready")
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null || !::store.isInitialized || !::sessionTracker.isInitialized) return

        val settings = store.loadSettings()
        if (!settings.reelsCounterEnabled) {
            if (sessionTracker.isSessionActive()) {
                val nowElapsed = SystemClock.elapsedRealtime()
                sessionTracker.endSessionOnExit(System.currentTimeMillis(), nowElapsed)
                mainHandler.removeCallbacks(idleTimeoutRunnable)
                ReelsLiveState.onReelsContextExited(nowElapsed)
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
            lastWindowClassName = event.className?.toString() ?: ""
            if (lastObservedPlatform != null && lastObservedPlatform != platform) {
                val nowElapsed = SystemClock.elapsedRealtime()
                sessionTracker.endSessionOnExit(System.currentTimeMillis(), nowElapsed)
                mainHandler.removeCallbacks(idleTimeoutRunnable)
                scrollStates[lastObservedPlatform]?.reset()
                ReelsLiveState.onReelsContextExited(nowElapsed)
                Log.d(TAG, "pkg=$pkg context=window_switch reason=left_$lastObservedPlatform")
            }
            lastObservedPlatform = platform
            return
        }

        // TYPE_VIEW_SCROLLED
        if (!settings.isPlatformEnabled(platform)) {
            if (sessionTracker.activePlatform == platform) {
                val nowElapsed = SystemClock.elapsedRealtime()
                sessionTracker.endSessionOnExit(System.currentTimeMillis(), nowElapsed)
                mainHandler.removeCallbacks(idleTimeoutRunnable)
                ReelsLiveState.onReelsContextExited(nowElapsed)
            }
            Log.d(TAG, "pkg=$pkg context=ignored reason=platform_toggle_off")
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
            windowClassName = lastWindowClassName,
        )

        val state = scrollStates.getOrPut(platform) { PlatformScrollState() }
        val decision = ReelsPlatformRules.evaluateDetailed(platform, meta, state)

        Log.d(
            TAG,
            "pkg=$pkg platform=$platform inReels=${decision.inReelsContext} counted=${decision.counted} reason=${decision.reason}"
        )

        if (decision.counted) {
            val nowWallMs = System.currentTimeMillis()
            val nowElapsedMs = SystemClock.elapsedRealtime()
            lastObservedPlatform = platform
            sessionTracker.onConfirmedSwipe(platform, nowWallMs, nowElapsedMs)
            rescheduleIdleTimeout()
        } else if (!decision.inReelsContext && sessionTracker.activePlatform == platform) {
            // Left reels pager into feed/comments/tabs inside same app
            val nowElapsedMs = SystemClock.elapsedRealtime()
            sessionTracker.endSessionOnExit(System.currentTimeMillis(), nowElapsedMs)
            mainHandler.removeCallbacks(idleTimeoutRunnable)
            ReelsLiveState.onReelsContextExited(nowElapsedMs)
        }
    }

    override fun onInterrupt() {
        val nowElapsed = SystemClock.elapsedRealtime()
        if (::sessionTracker.isInitialized) {
            sessionTracker.endSessionOnExit(System.currentTimeMillis(), nowElapsed)
        }
        mainHandler.removeCallbacks(idleTimeoutRunnable)
        ReelsLiveState.onReelsContextExited(nowElapsed)
    }

    override fun onDestroy() {
        val nowElapsed = SystemClock.elapsedRealtime()
        if (::sessionTracker.isInitialized) {
            sessionTracker.endSessionOnExit(System.currentTimeMillis(), nowElapsed)
        }
        mainHandler.removeCallbacks(idleTimeoutRunnable)
        ReelsLiveState.onReelsContextExited(nowElapsed)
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

    private fun resetAllScrollStates() {
        for (state in scrollStates.values) {
            state.reset()
        }
    }

    companion object {
        private const val TAG = "FocentiaReels"
    }
}
