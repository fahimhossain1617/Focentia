package com.focentia.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import android.view.Gravity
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
import com.focentia.app.notch.NotchGloryMood
import com.focentia.app.notch.NotchMessageQueue
import com.focentia.app.notch.NotchService
import com.focentia.app.usage.SocialUsageEngine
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
    private var lastTraceKey: String? = null

    private var overlayView: View? = null
    private var overlayHolder: BlockScreenViewHolder? = null
    private var overlayPkg: String? = null
    private var overlayDecision: BlockDecision? = null

    private var warningBannerView: View? = null
    private var warningBannerPkg: String? = null
    private var audioFocusRequestObj: Any? = null

    private var isScreenOn = true
    private var isPolling = false

    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    isScreenOn = false
                    stopPolling()
                    removeOverlay()
                    removeWarningBanner()
                }
                Intent.ACTION_SCREEN_ON, Intent.ACTION_USER_PRESENT -> {
                    isScreenOn = true
                    startPolling()
                }
            }
        }
    }

    private val warningBannerAutoHideRunnable = Runnable {
        removeWarningBanner()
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
        val nowWall = System.currentTimeMillis()
        val cfg = store.loadConfig()
        val passes = store.loadAllActiveTempPasses(nowElapsed, nowWall)
        val currentPkg = detectForegroundPackage(nowWall)
        val pass = (if (currentPkg != null) passes[currentPkg] else null) ?: passes.values.minByOrNull { it.endsAtElapsedMs } ?: return@Runnable
        if (cfg.strictMode && pass.packageName !in cfg.alwaysApps) return@Runnable
        val remMs = pass.endsAtElapsedMs - nowElapsed
        if (remMs <= BlockerStore.TEMP_PASS_WARNING_ONE_MIN_MS &&
            pass.warnedOneMinForEndsAtElapsedMs != pass.endsAtElapsedMs
        ) {
            triggerTempPassWarning(pass.packageName, pass.appLabel, pass.endsAtElapsedMs, cfg, nowElapsed, nowWall, minutesLeft = 1)
        } else if (remMs <= BlockerStore.TEMP_PASS_WARNING_BEFORE_MS &&
            pass.warningShownForEndsAtElapsedMs != pass.endsAtElapsedMs
        ) {
            triggerTempPassWarning(pass.packageName, pass.appLabel, pass.endsAtElapsedMs, cfg, nowElapsed, nowWall, minutesLeft = 2)
        }
        scheduleTempPassTimers(cfg)
    }

    private val tempPassExpiryRunnable = Runnable {
        if (!::store.isInitialized) return@Runnable
        val nowElapsed = SystemClock.elapsedRealtime()
        val nowWall = System.currentTimeMillis()
        Log.d(TAG, "temp pass expiry timer fired at elapsed=$nowElapsed")
        val beforePasses = store.loadAllActiveTempPasses(nowElapsed - 2_000L, nowWall - 2_000L)
        val cfg = store.loadConfig()
        removeWarningBanner()
        FocusNotificationHelper.cancelTempPassWarning(this)
        val afterPasses = store.loadAllActiveTempPasses(nowElapsed, nowWall) // prunes expired passes
        val expiredPass = beforePasses.values.firstOrNull { it.packageName !in afterPasses }
        if (expiredPass != null && expiredPass.packageName in cfg.alwaysApps) {
            showGoodbyeBanner(expiredPass.appLabel, cfg)
        }
        scheduleTempPassTimers(cfg)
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
                val nowElapsed = SystemClock.elapsedRealtime()
                val extended = store.extendTempPass(targetPkg, nowElapsed, now)
                Log.d(TAG, "temp pass extended via notification: pkg=$targetPkg newEndsAtElapsed=${extended?.endsAtElapsedMs}")
                removeWarningBanner()
                FocusNotificationHelper.cancelTempPassWarning(this)
            }
        } else if (intent?.action == ACTION_SCHEDULE_BOUNDARY) {
            Log.d(TAG, "schedule boundary alarm fired at $now")
        } else if (intent?.action == ACTION_TEMP_PASS_TICK) {
            Log.d(TAG, "temp pass alarm fired at elapsed=${SystemClock.elapsedRealtime()}")
        }

        val schedSummary = cfg.schedules.joinToString("; ") { s ->
            "id=${s.id},en=${s.enabled},days=${s.days},win=${s.startMin}..${s.endMin},useFocus=${s.useFocusApps},apps=${s.apps.size}"
        }
        Log.d(TAG, "onStartCommand: enabled=${cfg.enabled}, focusApps=${cfg.focusApps.size}, alwaysApps=${cfg.alwaysApps.size}, schedules=[$schedSummary]")

        refreshSafePackages(force = false)
        scheduleFocusExpiryCleanup(focus, now)
        scheduleTempPassTimers(cfg)
        scheduleNextBoundaryAlarm(cfg, now)
        if (isScreenOn) {
            startPolling()
            reevaluateOverlay()
        }
        return START_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        if (!::store.isInitialized) store = BlockerStore(this)
        val cfg = store.loadConfig()
        if (cfg.enabled && InstalledAppsProvider.hasBlockerPermissions(this)) {
            Log.d(TAG, "onTaskRemoved: scheduling service restart")
            scheduleServiceAlarm(this, System.currentTimeMillis() + 600L, ACTION_RESTART_SERVICE, REQ_RESTART_ALARM)
        }
    }

    override fun onDestroy() {
        stopPolling()
        removeOverlay()
        removeWarningBanner()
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
            scheduleNextBoundaryAlarm(cfg, now)
            val pkg = detectForegroundPackage(now) ?: overlayPkg ?: lastForegroundPkg ?: return@post
            val allActivePasses = store.loadAllActiveTempPasses(SystemClock.elapsedRealtime(), now)
            val activePassPkgs = if (cfg.strictMode) {
                allActivePasses.keys.filterTo(linkedSetOf()) { it in cfg.alwaysApps }
            } else {
                allActivePasses.keys
            }
            val decision = BlockEngine(cfg, focus, cachedSafePackages, packageName, activePassPkgs)
                .isBlocked(pkg, now, TimeZone.getDefault())

            if (decision.blocked) {
                if (overlayView == null || overlayPkg != pkg || overlayDecision?.reason != decision.reason) {
                    if (decision.reason == BlockReason.SCHEDULE) {
                        Log.d(TAG, "schedule match: pkg=$pkg schedule=${decision.schedule?.id} (${decision.schedule?.startMin}-${decision.schedule?.endMin})")
                    }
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
        val allPasses = store.loadAllActiveTempPasses(nowElapsed, now)
        val activePasses = if (cfg.strictMode) {
            allPasses.filterKeys { it in cfg.alwaysApps }
        } else {
            allPasses
        }

        val activeForPkg = activePasses[pkg]
        if (activeForPkg != null) {
            val remMs = activeForPkg.endsAtElapsedMs - nowElapsed
            if (remMs <= BlockerStore.TEMP_PASS_WARNING_ONE_MIN_MS &&
                activeForPkg.warnedOneMinForEndsAtElapsedMs != activeForPkg.endsAtElapsedMs
            ) {
                triggerTempPassWarning(
                    pkg = activeForPkg.packageName,
                    appLabel = activeForPkg.appLabel,
                    endsAtElapsedMs = activeForPkg.endsAtElapsedMs,
                    cfg = cfg,
                    nowElapsedMs = nowElapsed,
                    nowWallMs = now,
                    minutesLeft = 1
                )
            } else if (remMs <= BlockerStore.TEMP_PASS_WARNING_BEFORE_MS &&
                activeForPkg.warningShownForEndsAtElapsedMs != activeForPkg.endsAtElapsedMs
            ) {
                triggerTempPassWarning(
                    pkg = activeForPkg.packageName,
                    appLabel = activeForPkg.appLabel,
                    endsAtElapsedMs = activeForPkg.endsAtElapsedMs,
                    cfg = cfg,
                    nowElapsedMs = nowElapsed,
                    nowWallMs = now,
                    minutesLeft = 2
                )
            }
        }

        val decision = BlockEngine(cfg, focus, cachedSafePackages, packageName, activePasses.keys)
            .isBlocked(pkg, now, TimeZone.getDefault())

        val traceKey = "$pkg|${decision.blocked}|${decision.reason}|${decision.note}|${cfg.schedules.size}"
        if (traceKey != lastTraceKey) {
            lastTraceKey = traceKey
            val cal = java.util.Calendar.getInstance(TimeZone.getDefault()).apply { timeInMillis = now }
            val nowMin = cal.get(java.util.Calendar.HOUR_OF_DAY) * 60 + cal.get(java.util.Calendar.MINUTE)
            val isoDay = BlockEngine.isoWeekday(cal)
            Log.d(TAG, "eval pkg=$pkg nowMin=$nowMin isoDay=$isoDay blocked=${decision.blocked} reason=${decision.reason} note=${decision.note} schedCount=${cfg.schedules.size}")
        }

        if (decision.blocked) {
            if (overlayView != null && overlayPkg == pkg && overlayDecision?.reason == decision.reason) {
                if (decision.reason == BlockReason.FOCUS && decision.focusEndsAtMillis > 0L) {
                    overlayHolder?.updateRemaining(decision.focusEndsAtMillis, now)
                }
                return
            }
            if (decision.reason == BlockReason.SCHEDULE) {
                Log.d(TAG, "schedule match: pkg=$pkg schedule=${decision.schedule?.id} (${decision.schedule?.startMin}-${decision.schedule?.endMin})")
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
            null
        }

        var latestPkg: String? = null
        var latestTs = 0L

        if (events != null) {
            val event = UsageEvents.Event()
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
        }

        // Fallback when service just started/restarted and the user has been in the current app > lookbackMs
        if (latestPkg == null && lastForegroundPkg == null) {
            try {
                val stats = usm.queryUsageStats(
                    UsageStatsManager.INTERVAL_DAILY,
                    nowMs - 12L * 3600_000L,
                    nowMs
                )
                var bestPkg: String? = null
                var bestUsed = 0L
                if (stats != null) {
                    for (s in stats) {
                        val pkg = s.packageName?.trim().orEmpty()
                        if (pkg.isEmpty() || InstalledAppsProvider.isTransientSystemPackage(this, pkg)) continue
                        if (s.lastTimeUsed > bestUsed) {
                            bestUsed = s.lastTimeUsed
                            bestPkg = pkg
                        }
                    }
                }
                if (bestPkg != null) {
                    latestPkg = bestPkg
                }
            } catch (_: Throwable) {
            }
        }

        if (latestPkg != null && latestPkg != lastForegroundPkg) {
            Log.d(TAG, "detected app: $latestPkg (prev=$lastForegroundPkg)")
            lastForegroundPkg = latestPkg
            SocialUsageEngine.onForegroundPackageHint(this, latestPkg)
        } else if (latestPkg != null) {
            lastForegroundPkg = latestPkg
            SocialUsageEngine.onForegroundPackageHint(this, latestPkg)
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
                if (!cfg.strictMode || decision.reason == BlockReason.ALWAYS) {
                    val nowElapsed = SystemClock.elapsedRealtime()
                    val nowWall = System.currentTimeMillis()
                    val pass = store.grantTempPass(pkg, appLabel, nowElapsed, nowWall)
                    Log.d(TAG, "pass start: pkg=$pkg endsAtElapsed=${pass.endsAtElapsedMs} endsAtWall=${pass.endsAtWallMs}")
                    if (decision.reason == BlockReason.ALWAYS) {
                        val safeApp = appLabel.ifBlank { if (cfg.language == "bn") "অ্যাপ" else "app" }
                        val msg = if (cfg.language == "bn") {
                            "$safeApp — ৫ মিনিটের পাস শুরু হয়েছে।"
                        } else {
                            "5 min left for $safeApp."
                        }
                        NotchService.showTempPassNotice(
                            id = "temp_pass_start_$pkg",
                            message = msg,
                            mood = NotchGloryMood.CARING,
                            category = NotchMessageQueue.Category.WARNING,
                            durationMs = 5000L,
                        )
                    }
                    removeWarningBanner()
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
            requestAudioFocusForBlock()
            overlayView = holder.rootView
            overlayHolder = holder
            overlayPkg = pkg
            overlayDecision = decision
            Log.d(TAG, "overlay show: pkg=$pkg reason=${decision.reason}")
            true
        } catch (err: Throwable) {
            Log.w(TAG, "overlay add failed, using fallback activity: ${err.message}")
            false
        }
    }

    private val timeLeftAlertRouter = com.focentia.app.blocker.TimeLeftAlertRouter()

    private fun isCardDisplayAllowed(): Boolean {
        if (!InstalledAppsProvider.hasOverlayPermission(this)) return false
        val pm = getSystemService(POWER_SERVICE) as? android.os.PowerManager
        if (pm != null && !pm.isInteractive) return false
        val km = getSystemService(KEYGUARD_SERVICE) as? android.app.KeyguardManager
        if (km != null && km.isKeyguardLocked) return false
        return true
    }

    private fun triggerTempPassWarning(
        pkg: String,
        appLabel: String,
        endsAtElapsedMs: Long,
        cfg: BlockerConfig,
        nowElapsedMs: Long,
        nowWallMs: Long,
        minutesLeft: Int = 2,
    ) {
        val outcome = timeLeftAlertRouter.dispatch(
            packageName = pkg,
            endsAtElapsedMs = endsAtElapsedMs,
            minutesLeft = minutesLeft,
            canShowCard = isCardDisplayAllowed(),
            showCard = {
                showWarningBanner(pkg, appLabel, cfg, minutesLeft = minutesLeft, isGoodbye = false)
            },
            showNotification = {
                FocusNotificationHelper.showTempPassWarning(
                    context = this,
                    packageName = pkg,
                    appLabel = appLabel,
                    isBn = cfg.language == "bn"
                )
                true
            }
        )
        if (outcome != com.focentia.app.blocker.TimeLeftAlertRouter.Outcome.SUPPRESSED_DUPLICATE) {
            store.markTempPassWarningShown(pkg, endsAtElapsedMs, nowElapsedMs, nowWallMs, minutesLeft)
            Log.d(TAG, "pass warning ($outcome, ${minutesLeft}m left): pkg=$pkg endsAtElapsed=$endsAtElapsedMs")
        }
    }

    private fun showGoodbyeBanner(appLabel: String, cfg: BlockerConfig) {
        val safeApp = appLabel.ifBlank { if (cfg.language == "bn") "অ্যাপ" else "app" }
        val byeMsg = if (cfg.language == "bn") {
            "সময় শেষ — বিদায়! আবার ফোকাসে ফিরে যাও।"
        } else {
            "Time's up for $safeApp. Back to focus!"
        }
        NotchService.showTempPassNotice(
            id = "temp_pass_goodbye_${System.currentTimeMillis()}",
            message = byeMsg,
            mood = NotchGloryMood.ENCOURAGING,
            category = NotchMessageQueue.Category.WARNING,
            durationMs = 5000L,
        )
        showWarningBanner(
            pkg = "",
            appLabel = appLabel,
            cfg = cfg,
            minutesLeft = 0,
            isGoodbye = true
        )
    }

    private fun showWarningBanner(
        pkg: String,
        appLabel: String,
        cfg: BlockerConfig,
        minutesLeft: Int = 2,
        isGoodbye: Boolean = false,
    ): Boolean {
        if (!InstalledAppsProvider.hasOverlayPermission(this)) return false
        val wm = getSystemService(WINDOW_SERVICE) as? WindowManager ?: return false
        removeWarningBanner()

        val banner = BlockScreenViewFactory.createWarningBanner(
            context = this,
            appLabel = appLabel,
            config = cfg,
            onExtendFiveMinutes = {
                val nowElapsed = SystemClock.elapsedRealtime()
                val nowWall = System.currentTimeMillis()
                val extended = store.extendTempPass(pkg, nowElapsed, nowWall)
                timeLeftAlertRouter.resetForPackage(pkg)
                Log.d(TAG, "pass extended (+5m): pkg=$pkg newEndsAtElapsed=${extended?.endsAtElapsedMs}")
                removeWarningBanner()
                FocusNotificationHelper.cancelTempPassWarning(this)
                scheduleTempPassTimers(store.loadConfig())
            },
            onDismiss = {
                removeWarningBanner()
            },
            minutesLeft = minutesLeft,
            isGoodbye = isGoodbye
        )

        val windowType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            windowType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }

        return try {
            wm.addView(banner, params)
            warningBannerView = banner
            warningBannerPkg = pkg
            mainHandler.removeCallbacks(warningBannerAutoHideRunnable)
            mainHandler.postDelayed(warningBannerAutoHideRunnable, WARNING_BANNER_AUTO_HIDE_MS)
            true
        } catch (err: Throwable) {
            Log.w(TAG, "warning banner add failed: ${err.message}")
            false
        }
    }

    private fun removeWarningBanner() {
        mainHandler.removeCallbacks(warningBannerAutoHideRunnable)
        val view = warningBannerView
        warningBannerView = null
        warningBannerPkg = null
        if (view != null) {
            try {
                val wm = getSystemService(WINDOW_SERVICE) as? WindowManager
                wm?.removeViewImmediate(view)
            } catch (_: Throwable) {
            }
        }
    }

    private fun scheduleTempPassTimers(cfg: BlockerConfig) {
        mainHandler.removeCallbacks(tempPassWarningRunnable)
        mainHandler.removeCallbacks(tempPassExpiryRunnable)
        val nowElapsed = SystemClock.elapsedRealtime()
        val nowWall = System.currentTimeMillis()
        val rawPasses = store.loadAllActiveTempPasses(nowElapsed, nowWall)
        val passes = if (cfg.strictMode) {
            rawPasses.filterKeys { it in cfg.alwaysApps }
        } else {
            rawPasses
        }
        if (passes.isEmpty()) return

        val earliestExpiry = passes.values.minByOrNull { it.endsAtElapsedMs } ?: return
        val earliestRemainingMs = (earliestExpiry.endsAtElapsedMs - nowElapsed).coerceAtLeast(0L)
        if (earliestRemainingMs <= 0L) {
            mainHandler.post(tempPassExpiryRunnable)
            return
        }
        mainHandler.postDelayed(tempPassExpiryRunnable, earliestRemainingMs + 100L)

        // Find the earliest unwarned pass for either the 2-minute or 1-minute warning
        var nextWarnAtElapsedMs: Long? = null
        for (p in passes.values) {
            if (p.warningShownForEndsAtElapsedMs != p.endsAtElapsedMs) {
                val at2m = p.endsAtElapsedMs - BlockerStore.TEMP_PASS_WARNING_BEFORE_MS
                if (nextWarnAtElapsedMs == null || at2m < nextWarnAtElapsedMs) {
                    nextWarnAtElapsedMs = at2m
                }
            }
            if (p.warnedOneMinForEndsAtElapsedMs != p.endsAtElapsedMs) {
                val at1m = p.endsAtElapsedMs - BlockerStore.TEMP_PASS_WARNING_ONE_MIN_MS
                if (nextWarnAtElapsedMs == null || at1m < nextWarnAtElapsedMs) {
                    nextWarnAtElapsedMs = at1m
                }
            }
        }

        var nextAlarmAtElapsedMs = earliestExpiry.endsAtElapsedMs + 100L
        if (nextWarnAtElapsedMs != null) {
            val warnDelayMs = nextWarnAtElapsedMs - nowElapsed
            if (warnDelayMs <= 0L) {
                mainHandler.post(tempPassWarningRunnable)
            } else {
                mainHandler.postDelayed(tempPassWarningRunnable, warnDelayMs)
                if (nextWarnAtElapsedMs < nextAlarmAtElapsedMs) {
                    nextAlarmAtElapsedMs = nextWarnAtElapsedMs
                }
            }
        }
        scheduleServiceAlarm(
            context = this,
            triggerAtMs = nextAlarmAtElapsedMs,
            action = ACTION_TEMP_PASS_TICK,
            reqCode = REQ_TEMP_PASS_ALARM,
            alarmType = AlarmManager.ELAPSED_REALTIME_WAKEUP
        )
    }

    private fun scheduleNextBoundaryAlarm(cfg: BlockerConfig, nowMs: Long) {
        if (!cfg.enabled) return
        val zone = TimeZone.getDefault()
        var earliestBoundaryMs: Long? = null

        for (sched in cfg.schedules) {
            if (!sched.enabled || sched.days.isEmpty()) continue
            val times = listOf(sched.startMin, sched.endMin)
            for (dayOffset in 0..7) {
                val c = java.util.Calendar.getInstance(zone).apply {
                    timeInMillis = nowMs
                    add(java.util.Calendar.DAY_OF_YEAR, dayOffset)
                }
                val iso = BlockEngine.isoWeekday(c)
                if (iso !in sched.days && !(sched.endMin <= sched.startMin && ((if (iso == 1) 7 else iso - 1) in sched.days))) {
                    continue
                }
                for (m in times) {
                    val target = java.util.Calendar.getInstance(zone).apply {
                        timeInMillis = c.timeInMillis
                        set(java.util.Calendar.HOUR_OF_DAY, m / 60)
                        set(java.util.Calendar.MINUTE, m % 60)
                        set(java.util.Calendar.SECOND, 0)
                        set(java.util.Calendar.MILLISECOND, 0)
                    }.timeInMillis
                    if (target > nowMs + 1000L) {
                        if (earliestBoundaryMs == null || target < earliestBoundaryMs) {
                            earliestBoundaryMs = target
                        }
                    }
                }
                if (dayOffset > 0 && earliestBoundaryMs != null) break
            }
        }
        if (earliestBoundaryMs != null) {
            scheduleServiceAlarm(this, earliestBoundaryMs, ACTION_SCHEDULE_BOUNDARY, REQ_SCHEDULE_ALARM)
        }
    }

    private fun requestAudioFocusForBlock() {
        try {
            val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val attrs = AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
                val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(attrs)
                    .setAcceptsDelayedFocusGain(false)
                    .build()
                am.requestAudioFocus(req)
                audioFocusRequestObj = req
            } else {
                @Suppress("DEPRECATION")
                am.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            }
        } catch (_: Throwable) {
        }
    }

    private fun abandonAudioFocusForBlock() {
        try {
            val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val req = audioFocusRequestObj as? AudioFocusRequest
                if (req != null) {
                    am.abandonAudioFocusRequest(req)
                }
                audioFocusRequestObj = null
            } else {
                @Suppress("DEPRECATION")
                am.abandonAudioFocus(null)
            }
        } catch (_: Throwable) {
        }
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
        val prevPkg = overlayPkg
        val view = overlayView
        overlayView = null
        overlayHolder = null
        overlayPkg = null
        overlayDecision = null
        if (view != null) {
            Log.d(TAG, "overlay hide: pkg=$prevPkg")
            abandonAudioFocusForBlock()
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
        private const val WARNING_BANNER_AUTO_HIDE_MS = 8_000L
        private const val ACTION_SCHEDULE_BOUNDARY = "com.focentia.app.action.SCHEDULE_BOUNDARY"
        private const val ACTION_TEMP_PASS_TICK = "com.focentia.app.action.TEMP_PASS_TICK"
        private const val ACTION_RESTART_SERVICE = "com.focentia.app.action.RESTART_SERVICE"
        private const val REQ_SCHEDULE_ALARM = 4410
        private const val REQ_TEMP_PASS_ALARM = 4411
        private const val REQ_RESTART_ALARM = 4412

        @Volatile
        var instance: FocentiaBlockerService? = null
            private set

        fun isBlockOverlayVisible(): Boolean = instance?.overlayView != null

        private fun scheduleServiceAlarm(
            context: Context,
            triggerAtMs: Long,
            action: String,
            reqCode: Int,
            alarmType: Int = AlarmManager.RTC_WAKEUP,
        ) {
            try {
                val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
                val intent = Intent(context, FocentiaBlockerService::class.java).apply {
                    this.action = action
                }
                val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
                val pi = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    PendingIntent.getForegroundService(context, reqCode, intent, piFlags)
                } else {
                    PendingIntent.getService(context, reqCode, intent, piFlags)
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setAndAllowWhileIdle(alarmType, triggerAtMs, pi)
                } else {
                    am.set(alarmType, triggerAtMs, pi)
                }
            } catch (err: Throwable) {
                Log.w(TAG, "scheduleServiceAlarm failed ($action): ${err.message}")
            }
        }

        fun syncServiceState(context: Context) {
            val appCtx = context.applicationContext
            val cfg = BlockerStore(appCtx).loadConfig()
            val hasUsage = InstalledAppsProvider.hasUsageStatsPermission(appCtx)
            val hasOverlay = InstalledAppsProvider.hasOverlayPermission(appCtx)
            val shouldRun = cfg.enabled && hasUsage && hasOverlay
            Log.d(
                TAG,
                "syncServiceState: shouldRun=$shouldRun enabled=${cfg.enabled} usage=$hasUsage overlay=$hasOverlay schedules=${cfg.schedules.size} instance=${instance != null}"
            )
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
