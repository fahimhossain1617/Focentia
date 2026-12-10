package com.focentia.app

import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import android.view.View
import android.view.WindowManager
import androidx.core.content.ContextCompat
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
 * Core Distraction Blocker Foreground Service.
 *
 * Uses UsageStatsManager (PACKAGE_USAGE_STATS) to identify the current foreground package
 * and displays a full-screen overlay (SYSTEM_ALERT_WINDOW) when a blocked app is opened.
 * Never reads screen text, passwords, or notifications.
 */
class FocentiaBlockerService : Service() {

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

    private var isScreenOn = true
    private var isPolling = false

    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    isScreenOn = false
                    stopPolling()
                    removeOverlay()
                }
                Intent.ACTION_SCREEN_ON, Intent.ACTION_USER_PRESENT -> {
                    isScreenOn = true
                    startPolling()
                }
            }
        }
    }

    private val focusExpiryRunnable = Runnable {
        if (!::store.isInitialized) return@Runnable
        val now = System.currentTimeMillis()
        val cfg = store.loadConfig()
        val focus = store.loadFocusState(now)
        updateForegroundNotification(cfg, focus)
        reevaluateOverlay()
        BlockerEventBridge.notifyBlockerStateChanged()
    }

    private val tempPassWarningRunnable = Runnable {
        if (!::store.isInitialized) return@Runnable
        val nowElapsed = SystemClock.elapsedRealtime()
        val cfg = store.loadConfig()
        if (cfg.strictMode) return@Runnable
        val pass = store.loadTempPass(nowElapsed) ?: return@Runnable
        if (pass.warningShownForExpiryElapsedMs == pass.expiresAtElapsedMs) return@Runnable
        store.markTempPassWarningShown(pass.expiresAtElapsedMs, nowElapsed)
        FocusNotificationHelper.showTempPassWarning(
            context = this,
            packageName = pass.packageName,
            appLabel = pass.appLabel,
            isBn = cfg.language == "bn"
        )
    }

    private val tempPassExpiryRunnable = Runnable {
        if (!::store.isInitialized) return@Runnable
        FocusNotificationHelper.cancelTempPassWarning(this)
        store.clearTempPass()
        reevaluateOverlay()
    }

    private val pollRunnable = object : Runnable {
        override fun run() {
            if (!isPolling || !isScreenOn) return
            try {
                checkForegroundAndEnforce()
            } catch (err: Throwable) {
                Log.w(TAG, "poll error: ${err.message}")
            }
            if (isPolling && isScreenOn) {
                mainHandler.postDelayed(this, POLL_INTERVAL_MS)
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        store = BlockerStore(this)
        refreshSafePackages(force = true)

        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        isScreenOn = pm?.isInteractive ?: true

        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_USER_PRESENT)
        }
        ContextCompat.registerReceiver(this, screenReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)

        val now = System.currentTimeMillis()
        val cfg = store.loadConfig()
        val focus = store.loadFocusState(now)
        startForegroundWithNotification(cfg, focus)
        scheduleFocusExpiryCleanup(focus, now)
        BlockerEventBridge.notifyPermissionChanged()
        BlockerEventBridge.notifyBlockerStateChanged()
        Log.d(TAG, "foreground service created")
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!::store.isInitialized) {
            store = BlockerStore(this)
        }
        val now = System.currentTimeMillis()
        val cfg = store.loadConfig()
        val focus = store.loadFocusState(now)

        startForegroundWithNotification(cfg, focus)

        if (!cfg.enabled || !InstalledAppsProvider.hasBlockerPermissions(this)) {
            Log.d(TAG, "stopping service: enabled=${cfg.enabled} perms=${InstalledAppsProvider.hasBlockerPermissions(this)}")
            stopPolling()
            removeOverlay()
            stopSelf()
            return START_NOT_STICKY
        }

        if (intent?.action == FocusNotificationHelper.ACTION_EXTEND_TEMP_PASS && !cfg.strictMode) {
            val targetPkg = intent.getStringExtra(FocusNotificationHelper.EXTRA_PACKAGE).orEmpty()
            if (targetPkg.isNotEmpty()) {
                store.extendTempPass(targetPkg, SystemClock.elapsedRealtime())
                FocusNotificationHelper.cancelTempPassWarning(this)
            }
        }

        refreshSafePackages(force = false)
        scheduleFocusExpiryCleanup(focus, now)
        scheduleTempPassTimers(cfg)
        if (isScreenOn) {
            startPolling()
        }
        return START_STICKY
    }

    override fun onDestroy() {
        stopPolling()
        removeOverlay()
        mainHandler.removeCallbacksAndMessages(null)
        try {
            unregisterReceiver(screenReceiver)
        } catch (_: Throwable) {
        }
        instance = null
        BlockerEventBridge.notifyPermissionChanged()
        BlockerEventBridge.notifyBlockerStateChanged()
        super.onDestroy()
    }

    /**
     * Re-evaluates the current foreground app when config or focus state changes.
     */
    fun reevaluateOverlay() {
        mainHandler.post {
            if (!::store.isInitialized) {
                store = BlockerStore(this)
            }
            val now = System.currentTimeMillis()
            val cfg = store.loadConfig()
            val focus = store.loadFocusState(now)
            updateForegroundNotification(cfg, focus)
            scheduleFocusExpiryCleanup(focus, now)

            if (!cfg.enabled || !InstalledAppsProvider.hasBlockerPermissions(this)) {
                stopPolling()
                removeOverlay()
                stopSelf()
                return@post
            }

            if (InstalledAppsProvider.isCellularCallActive(this)) {
                removeOverlay()
                return@post
            }

            refreshSafePackages(force = false)
            scheduleTempPassTimers(cfg)
            val pkg = detectForegroundPackage(now) ?: overlayPkg ?: lastForegroundPkg ?: return@post
            val activePassPkg = if (cfg.strictMode) {
                store.clearTempPass()
                FocusNotificationHelper.cancelTempPassWarning(this)
                emptySet()
            } else {
                val pass = store.loadTempPass(SystemClock.elapsedRealtime())
                if (pass != null) setOf(pass.packageName) else emptySet()
            }
            val decision = BlockEngine(cfg, focus, cachedSafePackages, packageName, activePassPkg)
                .isBlocked(pkg, now, TimeZone.getDefault())

            if (decision.blocked) {
                if (overlayView == null || overlayPkg != pkg || overlayDecision?.reason != decision.reason) {
                    showBlockForPackage(pkg, decision, cfg, bypassDebounce = true)
                }
            } else {
                removeOverlay()
            }
        }
    }

    private fun startPolling() {
        if (isPolling) return
        isPolling = true
        mainHandler.removeCallbacks(pollRunnable)
        mainHandler.post(pollRunnable)
    }

    private fun stopPolling() {
        isPolling = false
        mainHandler.removeCallbacks(pollRunnable)
    }

    private fun checkForegroundAndEnforce() {
        if (InstalledAppsProvider.isCellularCallActive(this)) {
            removeOverlay()
            return
        }

        val now = System.currentTimeMillis()
        val cfg = store.loadConfig()
        val focus = store.loadFocusState(now)

        if (!cfg.enabled || !InstalledAppsProvider.hasBlockerPermissions(this)) {
            stopPolling()
            removeOverlay()
            stopSelf()
            return
        }

        val pkg = detectForegroundPackage(now) ?: return
        refreshSafePackages(force = false)

        val nowElapsed = SystemClock.elapsedRealtime()
        val activePassPkg = if (cfg.strictMode) {
            emptySet()
        } else {
            val pass = store.loadTempPass(nowElapsed)
            if (pass != null) {
                val remMs = pass.expiresAtElapsedMs - nowElapsed
                if (remMs <= BlockerStore.TEMP_PASS_WARNING_BEFORE_MS &&
                    pass.warningShownForExpiryElapsedMs != pass.expiresAtElapsedMs
                ) {
                    store.markTempPassWarningShown(pass.expiresAtElapsedMs, nowElapsed)
                    FocusNotificationHelper.showTempPassWarning(
                        context = this,
                        packageName = pass.packageName,
                        appLabel = pass.appLabel,
                        isBn = cfg.language == "bn"
                    )
                }
                setOf(pass.packageName)
            } else {
                emptySet()
            }
        }

        val decision = BlockEngine(cfg, focus, cachedSafePackages, packageName, activePassPkg)
            .isBlocked(pkg, now, TimeZone.getDefault())

        if (decision.blocked) {
            if (overlayView != null && overlayPkg == pkg && overlayDecision?.reason == decision.reason) {
                if (decision.reason == BlockReason.FOCUS && decision.focusEndsAtMillis > 0L) {
                    overlayHolder?.updateRemaining(decision.focusEndsAtMillis, now)
                }
                return
            }
            Log.d(TAG, "blocking pkg=$pkg reason=${decision.reason ?: decision.note}")
            showBlockForPackage(pkg, decision, cfg, bypassDebounce = false)
        } else {
            removeOverlay()
        }
    }

    private fun detectForegroundPackage(nowMs: Long): String? {
        val usm = getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager
            ?: return lastForegroundPkg

        val lookbackMs = if (lastForegroundPkg == null) INITIAL_LOOKBACK_MS else POLL_LOOKBACK_MS
        val events = try {
            usm.queryEvents(nowMs - lookbackMs, nowMs)
        } catch (_: Throwable) {
            return lastForegroundPkg
        } ?: return lastForegroundPkg

        val event = UsageEvents.Event()
        var latestPkg: String? = null
        var latestTs = 0L

        while (events.hasNextEvent()) {
            events.getNextEvent(event)
            @Suppress("DEPRECATION")
            val isResumed = event.eventType == UsageEvents.Event.ACTIVITY_RESUMED ||
                event.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND
            if (!isResumed) continue

            val pkg = event.packageName?.trim().orEmpty()
            if (pkg.isEmpty()) continue
            if (InstalledAppsProvider.isTransientSystemPackage(this, pkg)) continue

            if (event.timeStamp >= latestTs) {
                latestTs = event.timeStamp
                latestPkg = pkg
            }
        }

        if (latestPkg != null) {
            lastForegroundPkg = latestPkg
        }
        return lastForegroundPkg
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
            mainHandler.postDelayed({ navigateHome() }, STRICT_HOME_DELAY_MS)
            return
        }

        if (cfg.strictMode) {
            mainHandler.postDelayed({
                if (overlayPkg == pkg) {
                    navigateHome()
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
        if (!InstalledAppsProvider.hasOverlayPermission(this)) {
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
                navigateHome()
                removeOverlay()
            },
            onConfirmEndFocus = {
                store.endFocusFromBlockScreen()
                removeOverlay()
            },
            onUseFiveMinutes = {
                if (!cfg.strictMode) {
                    store.grantTempPass(pkg, appLabel, SystemClock.elapsedRealtime())
                    FocusNotificationHelper.cancelTempPassWarning(this)
                    scheduleTempPassTimers(cfg)
                    removeOverlay()
                }
            }
        )

        val windowType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            windowType,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.OPAQUE
        ).apply {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                fitInsetsTypes = 0
            }
        }

        return try {
            wm.addView(holder.rootView, params)
            holder.rootView.requestFocus()
            overlayView = holder.rootView
            overlayHolder = holder
            overlayPkg = pkg
            overlayDecision = decision
            true
        } catch (err: Throwable) {
            Log.w(TAG, "overlay add failed, using fallback activity: ${err.message}")
            false
        }
    }

    private fun scheduleTempPassTimers(cfg: BlockerConfig) {
        mainHandler.removeCallbacks(tempPassWarningRunnable)
        mainHandler.removeCallbacks(tempPassExpiryRunnable)
        if (cfg.strictMode) return
        val nowElapsed = SystemClock.elapsedRealtime()
        val pass = store.loadTempPass(nowElapsed) ?: return
        val remainingMs = (pass.expiresAtElapsedMs - nowElapsed).coerceAtLeast(0L)
        if (remainingMs <= 0L) {
            mainHandler.post(tempPassExpiryRunnable)
            return
        }
        val warningDelayMs = remainingMs - BlockerStore.TEMP_PASS_WARNING_BEFORE_MS
        if (pass.warningShownForExpiryElapsedMs != pass.expiresAtElapsedMs) {
            if (warningDelayMs <= 0L) {
                mainHandler.post(tempPassWarningRunnable)
            } else {
                mainHandler.postDelayed(tempPassWarningRunnable, warningDelayMs)
            }
        }
        mainHandler.postDelayed(tempPassExpiryRunnable, remainingMs + 100L)
    }

    private fun navigateHome() {
        try {
            val home = Intent(Intent.ACTION_MAIN).apply {
                addCategory(Intent.CATEGORY_HOME)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            }
            startActivity(home)
        } catch (err: Throwable) {
            Log.w(TAG, "navigateHome failed: ${err.message}")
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

    private fun startForegroundWithNotification(cfg: BlockerConfig, focus: FocusState) {
        val notification = FocusNotificationHelper.buildForegroundNotification(this, cfg, focus)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                FocusNotificationHelper.NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(FocusNotificationHelper.NOTIFICATION_ID, notification)
        }
    }

    private fun updateForegroundNotification(cfg: BlockerConfig, focus: FocusState) {
        try {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? android.app.NotificationManager
            nm?.notify(
                FocusNotificationHelper.NOTIFICATION_ID,
                FocusNotificationHelper.buildForegroundNotification(this, cfg, focus)
            )
        } catch (_: Throwable) {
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
        private const val POLL_INTERVAL_MS = 500L
        private const val POLL_LOOKBACK_MS = 15_000L
        private const val INITIAL_LOOKBACK_MS = 600_000L
        private const val DEBOUNCE_MS = 300L
        private const val STRICT_HOME_DELAY_MS = 150L

        @Volatile
        var instance: FocentiaBlockerService? = null
            private set

        fun syncServiceState(context: Context) {
            val appCtx = context.applicationContext
            val cfg = BlockerStore(appCtx).loadConfig()
            val shouldRun = cfg.enabled && InstalledAppsProvider.hasBlockerPermissions(appCtx)
            val svcIntent = Intent(appCtx, FocentiaBlockerService::class.java)
            if (shouldRun) {
                try {
                    ContextCompat.startForegroundService(appCtx, svcIntent)
                    instance?.reevaluateOverlay()
                } catch (err: Throwable) {
                    Log.w(TAG, "failed to start foreground blocker service: ${err.message}")
                }
            } else {
                try {
                    appCtx.stopService(svcIntent)
                } catch (_: Throwable) {
                }
            }
        }
    }
}
