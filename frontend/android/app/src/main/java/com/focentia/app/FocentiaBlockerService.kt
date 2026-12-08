package com.focentia.app

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import com.focentia.app.blocker.BlockActivity
import com.focentia.app.blocker.BlockDecision
import com.focentia.app.blocker.BlockEngine
import com.focentia.app.blocker.BlockReason
import com.focentia.app.blocker.BlockScreenViewFactory
import com.focentia.app.blocker.BlockScreenViewHolder
import com.focentia.app.blocker.BlockerConfig
import com.focentia.app.blocker.BlockerEventBridge
import com.focentia.app.blocker.BlockerStore
import com.focentia.app.blocker.FocusNotificationHelper
import com.focentia.app.blocker.FocusState
import com.focentia.app.blocker.InstalledAppsProvider
import java.util.TimeZone

/**
 * Core Distraction Blocker service.
 *
 * Privacy: `canRetrieveWindowContent="false"` in `accessibility_service_config.xml`.
 * Only reads `event.packageName` to identify the foreground app. Never reads screen text,
 * passwords, or keystrokes.
 */
class FocentiaBlockerService : AccessibilityService() {

    private lateinit var store: BlockerStore
    private val mainHandler = Handler(Looper.getMainLooper())

    private var cachedSafePackages: Set<String> = emptySet()
    private var lastSafeRefreshElapsedMs: Long = 0L

    private var lastForegroundPkg: String? = null
    private var lastBlockedPkg: String? = null
    private var lastBlockedElapsedMs: Long = 0L

    private var overlayView: View? = null
    private var overlayHolder: BlockScreenViewHolder? = null
    private var overlayPkg: String? = null
    private var overlayDecision: BlockDecision? = null

    private val focusExpiryRunnable = Runnable {
        if (!::store.isInitialized) return@Runnable
        val now = System.currentTimeMillis()
        val cfg = store.loadConfig()
        val focus = store.loadFocusState(now)
        FocusNotificationHelper.sync(this@FocentiaBlockerService, cfg, focus)
        reevaluateOverlay()
        BlockerEventBridge.notifyBlockerStateChanged()
    }

    private val watchdogRunnable = object : Runnable {
        override fun run() {
            val shownPkg = overlayPkg ?: return
            if (InstalledAppsProvider.isCellularCallActive(this@FocentiaBlockerService)) {
                Log.d(TAG, "watchdog clear for active cellular call")
                removeOverlay()
                return
            }
            val now = System.currentTimeMillis()
            val cfg = store.loadConfig()
            val focus = store.loadFocusState(now)
            refreshSafePackages(force = false)

            val engine = BlockEngine(cfg, focus, cachedSafePackages, packageName)
            val currentFg = lastForegroundPkg ?: shownPkg
            val decision = engine.isBlocked(currentFg, now, TimeZone.getDefault())

            if (!decision.blocked || currentFg != shownPkg) {
                Log.d(TAG, "watchdog clear pkg=$shownPkg fg=$currentFg note=${decision.note}")
                removeOverlay()
                return
            }

            if (decision.reason == BlockReason.FOCUS && decision.focusEndsAtMillis > 0L) {
                overlayHolder?.updateRemaining(decision.focusEndsAtMillis, now)
            }
            mainHandler.postDelayed(this, WATCHDOG_INTERVAL_MS)
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        store = BlockerStore(this)
        refreshSafePackages(force = true)
        val now = System.currentTimeMillis()
        val cfg = store.loadConfig()
        val focus = store.loadFocusState(now)
        FocusNotificationHelper.sync(this, cfg, focus)
        scheduleFocusExpiryCleanup(focus, now)
        Log.d(TAG, "service connected")
        BlockerEventBridge.notifyPermissionChanged()

        // Bring Focentia back to front automatically when user just came from our Setup sheet
        if (store.consumeRecentAccessibilitySettingsOpen()) {
            try {
                val returnIntent = Intent(this, MainActivity::class.java).apply {
                    addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK or
                            Intent.FLAG_ACTIVITY_SINGLE_TOP or
                            Intent.FLAG_ACTIVITY_CLEAR_TOP
                    )
                }
                startActivity(returnIntent)
            } catch (err: Throwable) {
                Log.w(TAG, "auto-return MainActivity failed: ${err.message}")
            }
        }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null || event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            return
        }
        val pkg = event.packageName?.toString()?.trim().orEmpty()
        if (pkg.isEmpty()) return

        // Ignore transient overlays (notification shade, volume bar, keyboard, permission dialog)
        if (InstalledAppsProvider.isTransientSystemPackage(this, pkg)) {
            return
        }

        if (!::store.isInitialized) {
            store = BlockerStore(this)
        }
        if (InstalledAppsProvider.isCellularCallActive(this)) {
            removeOverlay()
            return
        }
        refreshSafePackages(force = false)

        lastForegroundPkg = pkg

        val now = System.currentTimeMillis()
        val cfg = store.loadConfig()
        val focus = store.loadFocusState(now)
        scheduleFocusExpiryCleanup(focus, now)
        val decision = BlockEngine(cfg, focus, cachedSafePackages, packageName)
            .isBlocked(pkg, now, TimeZone.getDefault())

        Log.d(TAG, "pkg=$pkg blocked=${decision.blocked} reason=${decision.reason ?: decision.note}")

        if (decision.blocked) {
            showBlockForPackage(pkg, decision, cfg, bypassDebounce = false)
        } else {
            removeOverlay()
        }
    }

    override fun onInterrupt() {
        removeOverlay()
    }

    override fun onUnbind(intent: Intent?): Boolean {
        removeOverlay()
        instance = null
        BlockerEventBridge.notifyPermissionChanged()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        removeOverlay()
        mainHandler.removeCallbacksAndMessages(null)
        instance = null
        BlockerEventBridge.notifyPermissionChanged()
        super.onDestroy()
    }

    /**
     * Re-evaluates the last known foreground app when config or focus state changes.
     */
    fun reevaluateOverlay() {
        mainHandler.post {
            if (!::store.isInitialized) {
                store = BlockerStore(this)
            }
            refreshSafePackages(force = false)
            val now = System.currentTimeMillis()
            val cfg = store.loadConfig()
            val focus = store.loadFocusState(now)
            scheduleFocusExpiryCleanup(focus, now)
            if (InstalledAppsProvider.isCellularCallActive(this)) {
                removeOverlay()
                return@post
            }
            val pkg = overlayPkg ?: lastForegroundPkg ?: return@post
            val decision = BlockEngine(cfg, focus, cachedSafePackages, packageName)
                .isBlocked(pkg, now, TimeZone.getDefault())

            if (decision.blocked) {
                if (overlayView == null || overlayDecision?.reason != decision.reason) {
                    showBlockForPackage(pkg, decision, cfg, bypassDebounce = true)
                }
            } else {
                removeOverlay()
            }
        }
    }

    private fun showBlockForPackage(
        pkg: String,
        decision: BlockDecision,
        cfg: BlockerConfig,
        bypassDebounce: Boolean,
    ) {
        val elapsed = SystemClock.elapsedRealtime()
        if (!bypassDebounce &&
            overlayView != null &&
            overlayPkg == pkg &&
            overlayDecision?.reason == decision.reason
        ) {
            return
        }
        if (!bypassDebounce &&
            overlayView != null &&
            pkg == lastBlockedPkg &&
            (elapsed - lastBlockedElapsedMs) < DEBOUNCE_MS
        ) {
            return
        }
        lastBlockedPkg = pkg
        lastBlockedElapsedMs = elapsed

        val appLabel = InstalledAppsProvider.getAppLabel(packageManager, pkg)

        val shownOverlay = tryShowOverlay(pkg, appLabel, decision, cfg)
        if (!shownOverlay) {
            launchFallbackActivity(pkg, appLabel, decision)
            mainHandler.postDelayed({ performGlobalAction(GLOBAL_ACTION_HOME) }, STRICT_HOME_DELAY_MS)
            return
        }

        if (cfg.strictMode) {
            mainHandler.postDelayed({
                if (overlayPkg == pkg) {
                    performGlobalAction(GLOBAL_ACTION_HOME)
                }
            }, STRICT_HOME_DELAY_MS)
        }
    }

    private fun tryShowOverlay(
        pkg: String,
        appLabel: String,
        decision: BlockDecision,
        cfg: BlockerConfig,
    ): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP_MR1) {
            return false
        }
        val wm = getSystemService(WINDOW_SERVICE) as? WindowManager ?: return false
        removeOverlay()

        val holder = BlockScreenViewFactory.create(
            context = this,
            appLabel = appLabel,
            decision = decision,
            config = cfg,
            onGoHome = {
                mainHandler.postDelayed({ performGlobalAction(GLOBAL_ACTION_HOME) }, 40L)
                removeOverlay()
            },
            onConfirmEndFocus = {
                store.endFocusFromBlockScreen()
                removeOverlay()
            }
        )

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.OPAQUE
        )

        return try {
            wm.addView(holder.rootView, params)
            overlayView = holder.rootView
            overlayHolder = holder
            overlayPkg = pkg
            overlayDecision = decision
            mainHandler.removeCallbacks(watchdogRunnable)
            mainHandler.postDelayed(watchdogRunnable, WATCHDOG_INTERVAL_MS)
            true
        } catch (err: Throwable) {
            Log.w(TAG, "overlay add failed, using fallback activity: ${err.message}")
            false
        }
    }

    private fun launchFallbackActivity(pkg: String, appLabel: String, decision: BlockDecision) {
        try {
            val intent = Intent(this, BlockActivity::class.java).apply {
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_CLEAR_TOP or
                        Intent.FLAG_ACTIVITY_NO_ANIMATION
                )
                putExtra(BlockActivity.EXTRA_PACKAGE, pkg)
                putExtra(BlockActivity.EXTRA_APP_LABEL, appLabel)
                putExtra(BlockActivity.EXTRA_REASON, (decision.reason ?: BlockReason.ALWAYS).name)
                putExtra(BlockActivity.EXTRA_FOCUS_ENDS_AT, decision.focusEndsAtMillis)
            }
            startActivity(intent)
        } catch (err: Throwable) {
            Log.w(TAG, "fallback BlockActivity failed: ${err.message}")
        }
    }

    private fun scheduleFocusExpiryCleanup(focus: FocusState, nowMs: Long = System.currentTimeMillis()) {
        mainHandler.removeCallbacks(focusExpiryRunnable)
        if (focus.active && focus.endsAtMillis > nowMs) {
            val delay = (focus.endsAtMillis - nowMs).coerceAtMost(8L * 3600_000L) + 120L
            mainHandler.postDelayed(focusExpiryRunnable, delay)
        }
    }

    private fun removeOverlay() {
        mainHandler.removeCallbacks(watchdogRunnable)
        lastBlockedPkg = null
        lastBlockedElapsedMs = 0L
        val view = overlayView
        overlayView = null
        overlayHolder = null
        overlayPkg = null
        overlayDecision = null
        if (view != null) {
            try {
                val wm = getSystemService(WINDOW_SERVICE) as? WindowManager
                wm?.removeViewImmediate(view)
            } catch (_: Throwable) {
            }
        }
    }

    private fun refreshSafePackages(force: Boolean) {
        val elapsed = SystemClock.elapsedRealtime()
        if (force || cachedSafePackages.isEmpty() || (elapsed - lastSafeRefreshElapsedMs) > 60_000L) {
            cachedSafePackages = InstalledAppsProvider.getSafePackages(this)
            lastSafeRefreshElapsedMs = elapsed
        }
    }

    companion object {
        private const val TAG = "FocentiaBlock"
        private const val DEBOUNCE_MS = 300L
        private const val STRICT_HOME_DELAY_MS = 150L
        private const val WATCHDOG_INTERVAL_MS = 1000L

        @Volatile
        var instance: FocentiaBlockerService? = null
            private set
    }
}
