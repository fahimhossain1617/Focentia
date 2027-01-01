package com.focentia.app.notch

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.InputType
import android.text.TextUtils
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowInsets
import android.view.WindowManager
import android.view.animation.AccelerateDecelerateInterpolator
import android.view.animation.DecelerateInterpolator
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.WebView
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.focentia.app.BuildConfig
import com.focentia.app.FocentiaBlockerService
import com.focentia.app.MainActivity
import com.focentia.app.usage.SocialPlatformRegistry
import com.focentia.app.usage.SocialUsageEngine
import com.focentia.app.usage.UsageStore
import java.util.Random
import java.util.UUID
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Focentia Notch Overlay Manager:
 * - Glassmorphic Light (default) & Dark surfaces using real app tokens (globals.css)
 * - Enlarged 4-preset pill (Low 32dp / Small 36dp / Medium 41dp / High 46dp)
 * - Message-free idle pill where Glory plays naturally inside pill bounds
 * - Social Time open/reopen banners, live minute-boundary badges (FB 12m), break milestones,
 *   daily total milestones, persisted screen-on water reminders, and random 5-10m idle tips.
 */
class NotchOverlayManager(
    private val context: Context,
    private val store: NotchStore,
) {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val wm = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
    private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    private val rng = Random()
    private val aiVoiceEngine by lazy { NotchVoiceEngine(context, store) }
    private var aiWaveWebView: WebView? = null
    private var aiDotMatrixView: NotchDotMatrixView? = null
    private var lastVoiceLevel: Float = 0f
    private var lastWaveThemeMode: String? = null
    private var isReadingMarkedScreen: Boolean = false
    private var readingMarkedClearTask: Runnable? = null
    private var aiDrawOverlay: NotchDrawOverlay? = null
    private var floatingPencilView: FrameLayout? = null
    private var aiInlineNotice: String? = null
    private var aiInlineNoticeClearTask: Runnable? = null
    private var aiComposerDraftText: String = ""
    private var aiHistoryOpen: Boolean = false

    private var rootFrame: FrameLayout? = null
    private var pillContainer: LinearLayout? = null
    private var gloryView: NotchGloryView? = null
    private var gloryLeftSpacer: View? = null
    private var cameraHoleSpacer: View? = null
    private var pillRightText: TextView? = null
    private var promptLineView: TextView? = null

    private var expandedPanel: FrameLayout? = null
    private var expandedInnerRow: LinearLayout? = null
    private var railContainer: LinearLayout? = null
    private var railHomeBtn: FrameLayout? = null
    private var railAiBtn: FrameLayout? = null
    private var railFocusBtn: FrameLayout? = null
    private var railTimerBtn: FrameLayout? = null
    private var railHomeIcon: NotchIconView? = null
    private var railAiIcon: NotchIconView? = null
    private var railFocusIcon: NotchIconView? = null
    private var railTimerIcon: NotchIconView? = null

    private var openAppBtn: FrameLayout? = null
    private var openAppIcon: NotchIconView? = null
    private var headerTitleView: TextView? = null
    private var expandedRightCol: LinearLayout? = null
    private var rightContentContainer: FrameLayout? = null
    private var addTaskPopupContainer: FrameLayout? = null
    private var isStandaloneAiActive: Boolean = false

    // Dynamic live views
    private var homeClockTv: TextView? = null
    private var homePeriodTv: TextView? = null
    private var homeDateTv: TextView? = null
    private var homeRunningTimeTv: TextView? = null
    private var focusRingView: NotchFocusRingView? = null
    private var timerDigitsView: NotchRollingDigitsView? = null
    private var pauseConfirmStatusTv: TextView? = null
    private var pauseConfirmMotivationIndex: Int = 0
    private var isPauseConfirmOpen: Boolean = false

    private var timerIsCountdownMode: Boolean = true
    private var timerPresetMinutes: Int = 10
    private var focusPresetMinutes: Int = 25
    private var lastRenderedTabKey: String = ""
    private var lastAppliedThemeSig: String = ""

    // Central Notch Message Queue, Temporary Usage Chip, Water Reminder, Greetings & Long-Use Tracker
    private val usageStore by lazy { UsageStore(context) }
    private val messageQueue = NotchMessageQueue()
    private val usageChipController = NotchUsageChipController(rng = rng)
    private val greetingTracker = NotchGreetingAndUsageTracker(rng = rng)
    private val sideTextEngine = NotchSideTextEngine(rng = rng)
    private var socialMoodState = NotchSocialMoodEngine.MoodState()
    private var lastFocusCompletedWallMs: Long = 0L
    private var lastActiveSocialSessionKey: String = ""
    private var lastSessionMilestoneFiredMin: Int = 0
    private var cachedTodayDateKey: String = ""
    private var lastActiveContextTag: String? = null

    private var waterScreenOnAccumMs: Long = 0L
    private var waterTargetIntervalMs: Long = NotchSocialMoodEngine.nextRandomWaterIntervalMs(rng)
    private var lastWaterTickElapsedMs: Long = 0L
    private var lastWaterPersistElapsedMs: Long = 0L
    private var lastGreetingPersistElapsedMs: Long = 0L
    private var lastPillHadText: Boolean = false
    private var pillMorphAnimator: ValueAnimator? = null
    private var inAppGazeDown: Boolean = false
    private var debugFakeUsageMinutes: Int? = null

    private var layoutParams: WindowManager.LayoutParams? = null
    private var morphAnimator: ValueAnimator? = null
    private var snapAnimator: ValueAnimator? = null

    private var isExpanded: Boolean = false
    private var isAddPopupOpen: Boolean = false
    private var activeTab: NotchTab = NotchTab.HOME
    private var isPreviewMode: Boolean = false
    private var isScreenInteractive: Boolean = true
    private var isLandscapeOrFullscreen: Boolean = false

    // Side Ball drag, 4-edge snap & fixed 10s idle fade state
    private var isDraggingSide: Boolean = false
    private var isSideFaded: Boolean = false
    private var lastSideInteractionMs: Long = System.currentTimeMillis()
    private var dragDownRawX: Float = 0f
    private var dragDownRawY: Float = 0f
    private var dragStartWinX: Int = 0
    private var dragStartWinY: Int = 0

    private var swipeStartY: Float = 0f

    private val tickerRunnable = object : Runnable {
        override fun run() {
            refreshContent()
            if (rootFrame != null && isScreenInteractive) {
                mainHandler.postDelayed(this, 250L)
            }
        }
    }

    fun showOrUpdate(previewMode: Boolean = false) {
        isPreviewMode = previewMode
        mainHandler.post {
            val cfg = store.loadConfig()
            val canShow = (cfg.enabled || isPreviewMode) &&
                NotchPermissionsHelper.hasOverlayPermission(context) &&
                !isLandscapeOrFullscreen

            if (!canShow) {
                hideInternal()
                return@post
            }

            if (rootFrame == null) {
                createAndAttachWindow(cfg)
            } else {
                updateWindowPosition(cfg)
                applyThemeAndPillSize(cfg)
            }
            wakeSideNotchFromFade(cfg)
            refreshContent()
            scheduleNextTicker()
        }
    }

    /**
     * Updates the existing overlay window in-place when settings change without
     * resetting an active preview session or recreating the overlay window.
     */
    fun refreshConfigInPlace() {
        mainHandler.post {
            val cfg = store.loadConfig()
            val canShow = (cfg.enabled || isPreviewMode) &&
                NotchPermissionsHelper.hasOverlayPermission(context) &&
                !isLandscapeOrFullscreen
            if (!canShow) {
                hideInternal()
                return@post
            }
            if (rootFrame == null) {
                createAndAttachWindow(cfg)
            } else {
                applyThemeAndPillSize(cfg)
                updateWindowPosition(cfg)
            }
            wakeSideNotchFromFade(cfg)
            refreshContent()
            scheduleNextTicker()
        }
    }

    fun hide() {
        isPreviewMode = false
        mainHandler.post { hideInternal() }
    }

    fun setScreenInteractive(interactive: Boolean) {
        val prev = isScreenInteractive
        isScreenInteractive = interactive
        gloryView?.setScreenInteractive(interactive)
        val nowWall = System.currentTimeMillis()
        if (!interactive) {
            greetingTracker.onScreenOff(nowWall)
            sideTextEngine.resetIdleCountdown()
            if (prev) {
                usageStore.saveWaterScreenOnAccumMs(waterScreenOnAccumMs)
                store.saveGreetingTrackerState(greetingTracker.exportState())
                store.saveSideTextState(sideTextEngine.exportState())
            }
            lastWaterTickElapsedMs = 0L
            mainHandler.removeCallbacks(tickerRunnable)
        } else {
            greetingTracker.onScreenOn(nowWall)
            lastWaterTickElapsedMs = SystemClock.elapsedRealtime()
            if (rootFrame != null) {
                startTicker()
            }
        }
    }

    fun onUserPresent() {
        mainHandler.post {
            val now = System.currentTimeMillis()
            val cfg = store.loadConfig()
            val isBn = cfg.language == "bn"
            val focusState = store.loadFocusState(now)
            val timerSnap = NotchTimerMath.compute(focusState, now)
            val showTimer = cfg.showFocusTimer && timerSnap.active
            val isBlockVisible = FocentiaBlockerService.isBlockOverlayVisible()
            val greeting = greetingTracker.onUserPresent(
                nowWallMs = now,
                isBn = isBn,
                isFocusOrTimerActive = showTimer,
                isBlockScreenVisible = isBlockVisible,
            )
            if (greeting != null) {
                store.saveGreetingTrackerState(greetingTracker.exportState())
                messageQueue.enqueue(
                    NotchMessageQueue.MessageItem(
                        id = greeting.id,
                        text = greeting.text,
                        mood = greeting.mood,
                        priority = greeting.priority,
                        category = greeting.category,
                        requestedDurationMs = NotchBehaviorConfig.DEFAULT_MESSAGE_DISPLAY_MS,
                        enqueuedAtMs = now,
                    ),
                    nowMs = now,
                    activeContextTag = lastActiveContextTag,
                )
                refreshContent()
            }
        }
    }

    fun setInAppGazeHint(gazeDown: Boolean) {
        inAppGazeDown = gazeDown
        mainHandler.post {
            val g = gloryView ?: return@post
            if (lastActiveContextTag == null) {
                g.setExternalGazeHint(
                    targetDownY = if (gazeDown) NotchBehaviorConfig.GAZE_DOWN_IN_APP_Y else 0f,
                    isSocialPassive = false,
                )
            }
        }
    }

    /**
     * Hidden debug trigger for previewing animations, greetings, and fake usage minutes.
     * Strictly disabled (no-op) in release builds (`!BuildConfig.DEBUG`).
     */
    fun triggerDebugPreview(action: String?, fakeUsageMinutes: Int?): Boolean {
        if (!BuildConfig.DEBUG) return false
        mainHandler.post {
            if (fakeUsageMinutes != null) {
                debugFakeUsageMinutes = if (fakeUsageMinutes < 0) null else fakeUsageMinutes
            }
            val act = action?.trim()?.lowercase().orEmpty()
            val now = System.currentTimeMillis()
            val isBn = store.loadConfig().language == "bn"
            when (act) {
                "morning" -> {
                    val line = NotchGreetingAndUsageTracker.POOL_MORNING.first()
                    messageQueue.enqueue(
                        NotchMessageQueue.MessageItem(
                            id = "dbg_morning_$now",
                            text = if (isBn) line.bn else line.en,
                            mood = NotchGloryMood.HAPPY_AWAKE,
                            priority = NotchMessageQueue.Priority.HIGH,
                            category = NotchMessageQueue.Category.GREETING,
                            requestedDurationMs = NotchBehaviorConfig.DEFAULT_MESSAGE_DISPLAY_MS,
                            enqueuedAtMs = now,
                        ),
                        nowMs = now,
                        activeContextTag = lastActiveContextTag,
                    )
                }
                "night" -> {
                    val line = NotchGreetingAndUsageTracker.POOL_NIGHT.first()
                    messageQueue.enqueue(
                        NotchMessageQueue.MessageItem(
                            id = "dbg_night_$now",
                            text = if (isBn) line.bn else line.en,
                            mood = NotchGloryMood.SLEEPY,
                            priority = NotchMessageQueue.Priority.HIGH,
                            category = NotchMessageQueue.Category.GREETING,
                            requestedDurationMs = NotchBehaviorConfig.DEFAULT_MESSAGE_DISPLAY_MS,
                            enqueuedAtMs = now,
                        ),
                        nowMs = now,
                        activeContextTag = lastActiveContextTag,
                    )
                }
                "long_use" -> {
                    val line = NotchGreetingAndUsageTracker.POOL_LONG_USE_3H.first()
                    messageQueue.enqueue(
                        NotchMessageQueue.MessageItem(
                            id = "dbg_long_use_$now",
                            text = if (isBn) line.bn else line.en,
                            mood = NotchGloryMood.CARING,
                            priority = NotchMessageQueue.Priority.HIGH,
                            category = NotchMessageQueue.Category.LONG_USE,
                            requestedDurationMs = NotchBehaviorConfig.DEFAULT_MESSAGE_DISPLAY_MS,
                            enqueuedAtMs = now,
                        ),
                        nowMs = now,
                        activeContextTag = lastActiveContextTag,
                    )
                }
                "water" -> {
                    val eval = NotchSocialMoodEngine.buildWaterReminderEvaluation(isBn = isBn, prevState = socialMoodState)
                    socialMoodState = eval.nextState
                    messageQueue.enqueue(
                        NotchMessageQueue.MessageItem(
                            id = "dbg_water_$now",
                            text = eval.message ?: "Drink water.",
                            mood = eval.mood,
                            priority = NotchMessageQueue.Priority.HIGH,
                            category = NotchMessageQueue.Category.WATER,
                            requestedDurationMs = eval.displayDurationMs,
                            enqueuedAtMs = now,
                            isWater = true,
                        ),
                        nowMs = now,
                        activeContextTag = lastActiveContextTag,
                    )
                }
                "side_text" -> {
                    val tasks = store.loadTasksSnapshot(now)
                    val picked = sideTextEngine.pickLine(now, tasks, isBn)
                    store.saveSideTextState(sideTextEngine.exportState())
                    messageQueue.enqueue(
                        NotchMessageQueue.MessageItem(
                            id = "dbg_side_${picked.key}_$now",
                            text = picked.text,
                            mood = picked.mood,
                            priority = NotchMessageQueue.Priority.HIGH,
                            category = NotchMessageQueue.Category.TIP,
                            requestedDurationMs = NotchBehaviorConfig.DEFAULT_MESSAGE_DISPLAY_MS,
                            enqueuedAtMs = now,
                        ),
                        nowMs = now,
                        activeContextTag = lastActiveContextTag,
                    )
                }
                "chip_3h" -> {
                    debugFakeUsageMinutes = 195
                    messageQueue.enqueue(
                        NotchMessageQueue.MessageItem(
                            id = "dbg_chip_3h_$now",
                            text = "YT 3h 15m",
                            mood = NotchGloryMood.CUTE_ANGRY,
                            priority = NotchMessageQueue.Priority.HIGH,
                            category = NotchMessageQueue.Category.USAGE_CHIP,
                            requestedDurationMs = NotchBehaviorConfig.USAGE_CHIP_DISPLAY_MS,
                            enqueuedAtMs = now,
                        ),
                        nowMs = now,
                        activeContextTag = lastActiveContextTag,
                    )
                }
                "chip_5h" -> {
                    debugFakeUsageMinutes = 305
                    messageQueue.enqueue(
                        NotchMessageQueue.MessageItem(
                            id = "dbg_chip_5h_$now",
                            text = "YT 5h 5m",
                            mood = NotchGloryMood.FIRM_ANGRY,
                            priority = NotchMessageQueue.Priority.HIGH,
                            category = NotchMessageQueue.Category.USAGE_CHIP,
                            requestedDurationMs = NotchBehaviorConfig.USAGE_CHIP_DISPLAY_MS,
                            enqueuedAtMs = now,
                        ),
                        nowMs = now,
                        activeContextTag = lastActiveContextTag,
                    )
                }
                "chip_reset" -> {
                    debugFakeUsageMinutes = null
                    messageQueue.clearAll()
                    gloryView?.setMood(NotchGloryMood.IDLE)
                }
                "" -> {}
                else -> {
                    gloryView?.triggerDebugPreview(act)
                }
            }
            refreshContent()
        }
        return true
    }

    fun onConfigurationChanged(newConfig: Configuration) {
        isLandscapeOrFullscreen = newConfig.orientation == Configuration.ORIENTATION_LANDSCAPE
        NotchScreenShareManager.recreateOnRotation(context)
        if (isLandscapeOrFullscreen) {
            closeAddTaskPopup()
            isExpanded = false
            NotchBackgroundStatusController.setOverlayExpanded(false)
        }
        showOrUpdate(isPreviewMode)
    }

    fun destroy() {
        morphAnimator?.cancel()
        morphAnimator = null
        mainHandler.removeCallbacksAndMessages(null)
        hideInternal()
    }

    private fun startTicker() {
        mainHandler.removeCallbacks(tickerRunnable)
        if (isScreenInteractive && rootFrame != null) {
            mainHandler.post(tickerRunnable)
        }
    }

    private fun scheduleNextTicker() {
        mainHandler.removeCallbacks(tickerRunnable)
        if (isScreenInteractive && rootFrame != null) {
            mainHandler.postDelayed(tickerRunnable, 250L)
        }
    }

    private fun hideInternal() {
        morphAnimator?.cancel()
        morphAnimator = null
        NotchEventBridge.setOverlayAiListener(null)
        NotchScreenShareManager.setStateListener(null)
        removeFloatingPencilButton()
        readingMarkedClearTask?.let { mainHandler.removeCallbacks(it) }
        readingMarkedClearTask = null
        isReadingMarkedScreen = false
        lastVoiceLevel = 0f
        lastWaveThemeMode = null
        aiDotMatrixView = null
        aiVoiceEngine.stopVoice()
        NotchBackgroundStatusController.setOverlayExpanded(false)
        aiDrawOverlay?.dismiss()
        aiDrawOverlay = null
        destroyWaveWebView()
        pillMorphAnimator?.cancel()
        pillMorphAnimator = null
        snapAnimator?.cancel()
        snapAnimator = null
        usageStore.saveWaterScreenOnAccumMs(waterScreenOnAccumMs)
        store.saveGreetingTrackerState(greetingTracker.exportState())
        store.saveSideTextState(sideTextEngine.exportState())
        sideTextEngine.resetIdleCountdown()
        mainHandler.removeCallbacks(tickerRunnable)
        isAddPopupOpen = false
        isExpanded = false
        isDraggingSide = false
        isSideFaded = false
        lastRenderedTabKey = ""
        lastAppliedThemeSig = ""
        val view = rootFrame
        rootFrame = null
        pillContainer = null
        gloryView = null
        gloryLeftSpacer = null
        cameraHoleSpacer = null
        pillRightText = null
        promptLineView = null
        expandedPanel = null
        expandedInnerRow = null
        railContainer = null
        railHomeBtn = null
        railAiBtn = null
        railFocusBtn = null
        railTimerBtn = null
        railHomeIcon = null
        railAiIcon = null
        railFocusIcon = null
        railTimerIcon = null
        openAppBtn = null
        openAppIcon = null
        headerTitleView = null
        expandedRightCol = null
        rightContentContainer = null
        addTaskPopupContainer = null
        isStandaloneAiActive = false
        homeClockTv = null
        homePeriodTv = null
        homeDateTv = null
        homeRunningTimeTv = null
        focusRingView = null
        timerDigitsView = null
        layoutParams = null
        if (view != null) {
            try {
                wm?.removeViewImmediate(view)
            } catch (_: Throwable) {
            }
        }
    }

    private fun buildGlassDrawable(
        surfaceColor: Int,
        borderColor: Int,
        glowColor: Int,
        cornerRadiusPx: Float,
        isDark: Boolean,
    ): LayerDrawable {
        val base = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = cornerRadiusPx
            setColor(surfaceColor)
            setStroke(dp(1), borderColor)
        }
        return LayerDrawable(arrayOf(base))
    }

    private var currentImeHeightPx: Int = 0
    private var panelMaxHeightPx: Int = Int.MAX_VALUE

    private fun hasActiveInputText(root: View?): Boolean {
        if (root == null) return false
        if (root is EditText) return !root.text.isNullOrBlank()
        if (root is android.view.ViewGroup) {
            for (i in 0 until root.childCount) {
                if (hasActiveInputText(root.getChildAt(i))) return true
            }
        }
        return false
    }

    private fun shouldBlockOutsideClose(): Boolean {
        if (currentImeHeightPx > 0) return true
        if (aiDrawOverlay != null) return true
        if (aiVoiceEngine.voiceState == NotchVoiceEngine.VoiceState.LISTENING ||
            aiVoiceEngine.voiceState == NotchVoiceEngine.VoiceState.STARTING
        ) return true
        if (NotchJobManager.hasActiveJob()) return true
        if (hasActiveInputText(expandedPanel)) return true
        return false
    }

    private fun applyImePanelConstraint() {
        val panel = expandedPanel ?: return
        val lp = panel.layoutParams as? FrameLayout.LayoutParams ?: return
        val dm = context.resources.displayMetrics
        val topPx = computeExpandedTopPanelY()
        val maxH = (dm.heightPixels - currentImeHeightPx - topPx - dp(8)).coerceAtLeast(dp(180))
        val newMax = if (currentImeHeightPx > 0) maxH else Int.MAX_VALUE
        if (lp.height != FrameLayout.LayoutParams.WRAP_CONTENT) {
            lp.height = FrameLayout.LayoutParams.WRAP_CONTENT
            panel.layoutParams = lp
        }
        if (panelMaxHeightPx != newMax) {
            panelMaxHeightPx = newMax
            panel.requestLayout()
        }
    }

    private fun hideSoftKeyboard() {
        try {
            val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
            val token = rootFrame?.windowToken
            if (token != null) {
                imm?.hideSoftInputFromWindow(token, 0)
            }
        } catch (_: Throwable) {
        }
    }

    private fun createAndAttachWindow(cfg: NotchConfig) {
        val windowManager = wm ?: return
        val palette = NotchTheme.resolveForConfig(cfg)

        val root = object : FrameLayout(context) {
            override fun dispatchKeyEvent(event: KeyEvent?): Boolean {
                // G2: Back closes keyboard first, then panel. Closing panel never cancels a job.
                if (event?.keyCode == KeyEvent.KEYCODE_BACK && event.action == KeyEvent.ACTION_UP && isExpanded) {
                    if (currentImeHeightPx > 0) {
                        hideSoftKeyboard()
                        setOverlayFocusable(false)
                        return true
                    }
                    collapsePanel()
                    return true
                }
                return super.dispatchKeyEvent(event)
            }

            override fun onTouchEvent(event: MotionEvent?): Boolean {
                if (event?.action == MotionEvent.ACTION_OUTSIDE && isExpanded) {
                    if (NotchScreenShareManager.isSharing) {
                        return false
                    }
                    if (isAddPopupOpen) {
                        closeAddTaskPopup()
                        return true
                    }
                    if (!shouldBlockOutsideClose()) {
                        collapsePanel()
                    }
                    return true
                }
                return super.onTouchEvent(event)
            }

            override fun dispatchTouchEvent(ev: MotionEvent?): Boolean {
                // During active Screen Share, rootFrame is tightly bounded to expandedPanel and must
                // never intercept outside touches or block scrolling/tapping in other apps.
                if (NotchScreenShareManager.isSharing) {
                    return super.dispatchTouchEvent(ev)
                }
                // G2: Outside touch does NOT close while keyboard open, input has text,
                // recording, reply streaming, or pencil mode is on.
                if (ev != null && isExpanded && !isAddPopupOpen && ev.actionMasked == MotionEvent.ACTION_DOWN) {
                    val panelView = expandedPanel
                    if (panelView != null && panelView.visibility == View.VISIBLE) {
                        val hit = android.graphics.Rect()
                        panelView.getHitRect(hit)
                        if (!hit.contains(ev.x.toInt(), ev.y.toInt())) {
                            val blocked = shouldBlockOutsideClose()
                            android.util.Log.i(
                                "FocentiaJob",
                                "outside_tap blocked=$blocked ime=$currentImeHeightPx job=${NotchJobManager.hasActiveJob()} text=${hasActiveInputText(expandedPanel)}"
                            )
                            if (!blocked) {
                                collapsePanel()
                            }
                            return true
                        }
                    }
                }
                val blockSwipe = aiDrawOverlay != null ||
                    aiVoiceEngine.voiceState == NotchVoiceEngine.VoiceState.LISTENING ||
                    aiVoiceEngine.voiceState == NotchVoiceEngine.VoiceState.STARTING
                if (ev != null && isExpanded && !isAddPopupOpen && !blockSwipe) {
                    when (ev.actionMasked) {
                        MotionEvent.ACTION_DOWN -> swipeStartY = ev.rawY
                        MotionEvent.ACTION_UP -> {
                            val dy = ev.rawY - swipeStartY
                            if (dy < -dp(44).toFloat()) {
                                collapsePanel()
                                return true
                            }
                        }
                    }
                }
                return super.dispatchTouchEvent(ev)
            }
        }.apply {
            clipChildren = false
            clipToPadding = false
        }

        // 1. Collapsed Pill
        val pill = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            elevation = dp(8).toFloat()
            isClickable = true
            isFocusable = false
            clipChildren = true
            clipToPadding = false
            setOnClickListener {
                val nowTap = System.currentTimeMillis()
                val activeDisplay = messageQueue.activeDisplay()
                if (activeDisplay != null && activeDisplay.item.isWater && nowTap < activeDisplay.holdUntilMs) {
                    // Dismiss water reminder & schedule next randomized 30-40 min interval
                    messageQueue.dismissActive(nowTap, lastActiveContextTag)
                    waterScreenOnAccumMs = 0L
                    waterTargetIntervalMs = NotchSocialMoodEngine.nextRandomWaterIntervalMs(rng)
                    usageStore.saveWaterScreenOnAccumMs(0L)
                    usageStore.saveLastWaterShownWallMs(nowTap)
                    refreshContent()
                    return@setOnClickListener
                }
                val snapAi = store.loadAiSnapshot()
                if (snapAi.doneReady) {
                    store.saveAiSnapshot(snapAi.copy(doneReady = false))
                    expandPanel()
                    selectTab(NotchTab.GLORY_AI)
                    return@setOnClickListener
                }
                if (snapAi.isThinking || snapAi.isTyping || snapAi.errorText.isNotBlank()) {
                    expandPanel()
                    selectTab(NotchTab.GLORY_AI)
                    return@setOnClickListener
                }
                expandPanel()
            }
            setOnLongClickListener {
                if (!BuildConfig.DEBUG) return@setOnLongClickListener false
                val shownMood = gloryView?.cycleDebugMood()
                if (!shownMood.isNullOrBlank()) {
                    try {
                        android.widget.Toast.makeText(
                            context.applicationContext,
                            "Glory mood: $shownMood",
                            android.widget.Toast.LENGTH_SHORT
                        ).show()
                    } catch (_: Throwable) {
                    }
                }
                true
            }
        }

        val glory = NotchGloryView(context).apply {
            setAccentColor(GLORY_FACE_ACCENT)
            setDarkSurface(palette.isDark)
            setMovementEnabled(cfg.gloryMovement)
            setScreenInteractive(isScreenInteractive)
        }

        val cameraSpacer = View(context).apply {
            visibility = View.GONE
            layoutParams = LinearLayout.LayoutParams(0, 1)
        }
        val glorySpacer = View(context).apply {
            visibility = View.GONE
            layoutParams = LinearLayout.LayoutParams(0, 1)
        }

        val rightText = TextView(context).apply {
            setTextColor(palette.textPrimary)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            includeFontPadding = false
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }

        pill.addView(glorySpacer)
        pill.addView(glory)
        pill.addView(cameraSpacer)
        pill.addView(rightText)

        // Side Ball drag anywhere + 4-edge snap + tap handler (active when placementMode == "side")
        val touchSlop = ViewConfiguration.get(context).scaledTouchSlop
        pill.setOnTouchListener { v, ev ->
            val currentCfg = store.loadConfig()
            if (currentCfg.placementMode != NotchConfig.PLACEMENT_SIDE || isExpanded) {
                return@setOnTouchListener false
            }
            val p = layoutParams ?: return@setOnTouchListener false
            val rootView = rootFrame ?: return@setOnTouchListener false
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    wakeSideNotchFromFade(currentCfg)
                    snapAnimator?.cancel()
                    dragDownRawX = ev.rawX
                    dragDownRawY = ev.rawY
                    val loc = IntArray(2)
                    rootView.getLocationOnScreen(loc)
                    dragStartWinX = loc[0]
                    dragStartWinY = loc[1]
                    isDraggingSide = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = ev.rawX - dragDownRawX
                    val dy = ev.rawY - dragDownRawY
                    if (!isDraggingSide && (abs(dx) > touchSlop || abs(dy) > touchSlop)) {
                        isDraggingSide = true
                        p.gravity = Gravity.TOP or Gravity.START
                    }
                    if (isDraggingSide) {
                        val ballPx = dp(NotchSideGeometry.ballDiameterDp(currentCfg.sizeScale))
                        val safe = computeSafeBallRect(ballPx)
                        p.x = (dragStartWinX + dx.roundToInt()).coerceIn(safe.left, safe.right)
                        p.y = (dragStartWinY + dy.roundToInt()).coerceIn(safe.top, safe.bottom)
                        try {
                            wm?.updateViewLayout(rootView, p)
                        } catch (_: Throwable) {
                        }
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    if (isDraggingSide) {
                        isDraggingSide = false
                        snapSideBallToEdge(currentCfg)
                    } else if (ev.actionMasked == MotionEvent.ACTION_UP) {
                        v.performClick()
                    }
                    true
                }
                else -> false
            }
        }

        // 2. Missing Permission 1-line prompt
        val missingPermPrompt = TextView(context).apply {
            setTextColor(palette.warning)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPadding(dp(12), dp(5), dp(12), dp(5))
            minimumHeight = dp(30)
            visibility = View.GONE
            setOnClickListener { openRouteInApp("settings_notch") }
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER_HORIZONTAL or Gravity.TOP
            ).apply {
                topMargin = dp(38)
            }
        }

        // 3. Expanded Glass Panel (~92% width, max ~45% height, NO dividers)
        val dm = context.resources.displayMetrics
        val expandedWidth = min((dm.widthPixels * 0.92f).roundToInt(), dp(440))
        val maxExpandedHeight = (dm.heightPixels * 0.45f).roundToInt().coerceAtLeast(dp(260))
        val maxAiHeight = (dm.heightPixels * 0.60f).roundToInt().coerceAtLeast(dp(300))

        val panel = object : FrameLayout(context) {
            override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
                val cappedSpec = if (panelMaxHeightPx < Int.MAX_VALUE) {
                    val mode = MeasureSpec.getMode(heightMeasureSpec)
                    val size = MeasureSpec.getSize(heightMeasureSpec)
                    val cappedSize = if (mode == MeasureSpec.UNSPECIFIED) panelMaxHeightPx else min(size, panelMaxHeightPx)
                    MeasureSpec.makeMeasureSpec(cappedSize, MeasureSpec.AT_MOST)
                } else {
                    heightMeasureSpec
                }
                super.onMeasure(widthMeasureSpec, cappedSpec)
            }
        }.apply {
            visibility = View.GONE
            elevation = dp(14).toFloat()
            minimumHeight = dp(176)
            isClickable = true
            clipChildren = true
            clipToPadding = true
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                clipToOutline = true
            }
            layoutParams = FrameLayout.LayoutParams(
                expandedWidth,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER_HORIZONTAL or Gravity.TOP
            )
        }

        val innerRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            minimumHeight = dp(176)
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            )
        }

        // Slim Left Rail (46dp wide, icon-only Home / Glory AI / Focus / Timer)
        val rail = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL or Gravity.TOP
            minimumHeight = dp(176)
            setPadding(dp(4), dp(10), dp(4), dp(10))
            layoutParams = LinearLayout.LayoutParams(dp(46), LinearLayout.LayoutParams.MATCH_PARENT)
        }

        val (hBtn, hIcon) = createRailButton(NotchIconKind.HOME) { selectTab(NotchTab.HOME) }
        val (aiBtn, aiIcon) = createRailButton(NotchIconKind.GLORY) { selectTab(NotchTab.GLORY_AI) }
        val (fBtn, fIcon) = createRailButton(NotchIconKind.FOCUS) { selectTab(NotchTab.FOCUS) }
        val (tmBtn, tmIcon) = createRailButton(NotchIconKind.TIMER) { selectTab(NotchTab.TIMER) }
        rail.addView(hBtn)
        rail.addView(aiBtn)
        rail.addView(fBtn)
        rail.addView(tmBtn)

        val rightCol = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(10), dp(10), dp(12), dp(12))
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        // Compact header row (title left, small 30dp visual / 40dp touch Open App icon right)
        val headerRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(6)
            }
        }

        val titleTv = TextView(context).apply {
            setTextColor(palette.textSecondary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        val openBtn = FrameLayout(context).apply {
            val touchSize = dp(40)
            layoutParams = LinearLayout.LayoutParams(touchSize, touchSize)
            isClickable = true
            setOnClickListener {
                val targetRoute = when (activeTab) {
                    NotchTab.HOME -> "today"
                    NotchTab.GLORY_AI -> "ai-agent"
                    NotchTab.FOCUS -> "focus"
                    NotchTab.TIMER -> "focus_timer"
                }
                collapsePanel()
                openRouteInApp(targetRoute)
            }
        }
        val openVisualPill = FrameLayout(context).apply {
            val vis = dp(30)
            layoutParams = FrameLayout.LayoutParams(vis, vis, Gravity.CENTER)
        }
        val openIcon = NotchIconView(context, NotchIconKind.OPEN_APP).apply {
            setTint(palette.textSecondary)
            layoutParams = FrameLayout.LayoutParams(dp(16), dp(16), Gravity.CENTER)
        }
        openVisualPill.addView(openIcon)
        openBtn.addView(openVisualPill)
        openBtn.tag = openVisualPill

        headerRow.addView(titleTv)
        headerRow.addView(openBtn)

        val contentHolder = FrameLayout(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }

        val maxContentHeight = (maxExpandedHeight - dp(66)).coerceAtLeast(dp(180))
        val maxAiContentHeight = (maxAiHeight - dp(56)).coerceAtLeast(dp(240))
        val maxStandaloneAiHeight = (dm.heightPixels * 0.66f).roundToInt().coerceAtLeast(dp(340))
        val scrollWrapper = object : ScrollView(context) {
            override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
                val cap = when {
                    activeTab == NotchTab.GLORY_AI && isStandaloneAiActive -> maxStandaloneAiHeight
                    activeTab == NotchTab.GLORY_AI -> maxAiContentHeight
                    else -> maxContentHeight
                }
                val capped = MeasureSpec.makeMeasureSpec(cap, MeasureSpec.AT_MOST)
                super.onMeasure(widthMeasureSpec, capped)
            }
        }.apply {
            isVerticalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }
        scrollWrapper.addView(contentHolder)

        rightCol.addView(headerRow)
        rightCol.addView(scrollWrapper)

        innerRow.addView(rail)
        innerRow.addView(rightCol)

        // Inline Add-Task Glass Popup Overlay inside expanded panel
        val popupContainer = FrameLayout(context).apply {
            visibility = View.GONE
            isClickable = true
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }

        panel.addView(innerRow)
        panel.addView(popupContainer)

        val pillParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.CENTER_HORIZONTAL or Gravity.TOP
        )

        root.addView(pill, pillParams)
        root.addView(missingPermPrompt)
        root.addView(panel)

        val windowType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val isSideInit = cfg.placementMode == NotchConfig.PLACEMENT_SIDE
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            windowType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        ).apply {
            if (isSideInit) {
                val ballPx = dp(NotchSideGeometry.ballDiameterDp(cfg.sizeScale))
                width = ballPx
                height = ballPx
                val safe = computeSafeBallRect(ballPx)
                val (bx, by) = NotchSideGeometry.positionForEdgeAndPercent(cfg.ballEdge, cfg.ballOffsetPercent, safe)
                gravity = Gravity.TOP or Gravity.START
                x = bx
                y = by
            } else {
                val topPlace = computeTopPlacement(cfg)
                gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
                x = 0
                y = topPlace.yPx
            }
            softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }

        try {
            windowManager.addView(root, params)
            rootFrame = root
            pillContainer = pill
            gloryView = glory
            gloryLeftSpacer = glorySpacer
            cameraHoleSpacer = cameraSpacer
            pillRightText = rightText
            promptLineView = missingPermPrompt
            expandedPanel = panel
            expandedInnerRow = innerRow
            railContainer = rail
            railHomeBtn = hBtn
            railAiBtn = aiBtn
            railFocusBtn = fBtn
            railTimerBtn = tmBtn
            railHomeIcon = hIcon
            railAiIcon = aiIcon
            railFocusIcon = fIcon
            railTimerIcon = tmIcon
            openAppBtn = openBtn
            openAppIcon = openIcon
            headerTitleView = titleTv
            expandedRightCol = rightCol
            rightContentContainer = contentHolder
            addTaskPopupContainer = popupContainer
            layoutParams = params
            lastSideInteractionMs = System.currentTimeMillis()

            applyThemeAndPillSize(cfg, force = true)
            greetingTracker.importState(store.loadGreetingTrackerState())
            sideTextEngine.importState(store.loadSideTextState())
            if (isScreenInteractive) {
                greetingTracker.onScreenOn(System.currentTimeMillis())
            }
            waterScreenOnAccumMs = usageStore.loadWaterScreenOnAccumMs()
            waterTargetIntervalMs = NotchSocialMoodEngine.nextRandomWaterIntervalMs(rng)
            lastWaterTickElapsedMs = SystemClock.elapsedRealtime()
            lastWaterPersistElapsedMs = lastWaterTickElapsedMs
            lastGreetingPersistElapsedMs = lastWaterTickElapsedMs
            renderExpandedTabContent(forceRebuild = true)
            NotchWeatherService.refreshIfNeeded(context, store) {
                mainHandler.post {
                    if (isExpanded && activeTab == NotchTab.HOME) {
                        renderExpandedTabContent(forceRebuild = true)
                    }
                }
            }
            NotchEventBridge.setOverlayAiListener {
                mainHandler.post {
                    val snap = store.loadAiSnapshot()
                    aiVoiceEngine.onAiBusyStateChanged(snap.isThinking || snap.isTyping)
                    if (isExpanded && activeTab == NotchTab.GLORY_AI) {
                        renderExpandedTabContent(forceRebuild = false)
                    } else if (!isExpanded) {
                        refreshContent()
                    }
                }
            }
            aiVoiceEngine.listener = object : NotchVoiceEngine.Listener {
                override fun onLevel(level: Float) {
                    val safeLevel = level.coerceIn(0f, 1f)
                    lastVoiceLevel = safeLevel
                    aiWaveWebView?.evaluateJavascript(
                        "window.SilkWaveAPI&&window.SilkWaveAPI.setVoiceLevel($safeLevel);",
                        null,
                    )
                    aiDotMatrixView?.setRms(safeLevel)
                }

                override fun onStateChanged() {
                    if (isExpanded && activeTab == NotchTab.GLORY_AI) {
                        renderExpandedTabContent(forceRebuild = false)
                    }
                }

                override fun onIdleShutOff() {
                    // 15s idle auto-off keeps card open with mic off so tapping mic resumes same chat
                    if (isExpanded && activeTab == NotchTab.GLORY_AI) {
                        renderExpandedTabContent(forceRebuild = false)
                    }
                }

                override fun onResumeCancelledAi() {
                    NotchEventBridge.notifyAiStopRequested()
                    val cur = store.loadAiSnapshot()
                    store.saveAiSnapshot(
                        cur.copy(
                            isThinking = false,
                            isTyping = false,
                            streamingText = "",
                            statusText = "",
                        )
                    )
                    if (isExpanded && activeTab == NotchTab.GLORY_AI) {
                        renderExpandedTabContent(forceRebuild = false)
                    }
                }

                override fun onFinalTranscript(text: String) {
                    sendAiPromptWithOptionalScreen(text)
                }

                override fun onDictationTranscript(text: String) {
                    val trimmed = text.trim()
                    if (trimmed.isEmpty()) return
                    aiComposerDraftText = if (aiComposerDraftText.isBlank()) {
                        trimmed
                    } else {
                        "${aiComposerDraftText.trimEnd()} $trimmed"
                    }
                    if (isExpanded && activeTab == NotchTab.GLORY_AI) {
                        renderExpandedTabContent(forceRebuild = true)
                    }
                }
            }
            NotchScreenShareManager.setStateListener {
                mainHandler.post {
                    rootFrame?.visibility = View.VISIBLE
                    syncFloatingPencilButton()
                    NotchBackgroundStatusController.refreshActive()
                    if (NotchScreenShareManager.isSharing) {
                        destroyWaveWebView()
                        if (!aiVoiceEngine.isVoiceOpen) {
                            val prev = store.loadAiSnapshot()
                            store.saveAiSnapshot(
                                prev.copy(
                                    sessionId = java.util.UUID.randomUUID().toString(),
                                    messages = emptyList(),
                                    streamingText = "",
                                    isThinking = false,
                                    isTyping = false,
                                    statusText = "",
                                    errorText = "",
                                    doneReady = false,
                                )
                            )
                            NotchService.instance?.updateForegroundForVoice()
                            aiVoiceEngine.startVoice(isNewConversation = true, continuousAutoMic = true)
                        } else if (!aiVoiceEngine.isContinuousAutoMicMode && !aiVoiceEngine.isManuallyPaused) {
                            aiVoiceEngine.startVoice(isNewConversation = false, continuousAutoMic = true)
                        }
                        if (!isExpanded) {
                            expandPanel(NotchTab.GLORY_AI)
                        } else {
                            activeTab = NotchTab.GLORY_AI
                            layoutParams?.let { p ->
                                applyExpandedWindowBounds(p)
                                rootFrame?.let { r ->
                                    try { wm?.updateViewLayout(r, p) } catch (_: Throwable) {}
                                }
                            }
                            renderExpandedTabContent(forceRebuild = true)
                        }
                    } else {
                        if (aiVoiceEngine.isContinuousAutoMicMode) {
                            aiVoiceEngine.stopVoice()
                        }
                        aiDotMatrixView = null
                        lastVoiceLevel = 0f
                        isReadingMarkedScreen = false
                        readingMarkedClearTask?.let { mainHandler.removeCallbacks(it) }
                        readingMarkedClearTask = null
                        if (isExpanded) {
                            layoutParams?.let { p ->
                                applyExpandedWindowBounds(p)
                                rootFrame?.let { r ->
                                    try { wm?.updateViewLayout(r, p) } catch (_: Throwable) {}
                                }
                            }
                            if (activeTab == NotchTab.GLORY_AI) {
                                renderExpandedTabContent(forceRebuild = true)
                            }
                        }
                    }
                }
            }
        } catch (_: Throwable) {
            rootFrame = null
        }
    }

    private fun applyThemeAndPillSize(cfg: NotchConfig, force: Boolean = false) {
        val effectiveTheme = NotchTheme.resolveEffectiveThemeMode(cfg.appearanceMode, cfg.themeMode)
        val isSide = cfg.placementMode == NotchConfig.PLACEMENT_SIDE
        val hasText = pillRightText?.visibility == View.VISIBLE && !pillRightText?.text.isNullOrBlank()
        val stretchDir = NotchSideGeometry.resolveStretchDirection(cfg.ballEdge, cfg.ballOffsetPercent)
        val topPlace = computeTopPlacement(cfg)
        val sig = "$effectiveTheme:${cfg.accentHex}:${cfg.sizeScale}:$isSide:$stretchDir:${topPlace.usesCutout}:$hasText"
        if (!force && sig == lastAppliedThemeSig) return
        lastAppliedThemeSig = sig

        val palette = NotchTheme.resolve(effectiveTheme, cfg.accentHex)
        val dm = context.resources.displayMetrics
        val factor = NotchSideGeometry.scaleFactor(cfg.sizeScale)
        val pill = pillContainer
        val glory = gloryView
        val leftSpacer = gloryLeftSpacer
        val spacer = cameraHoleSpacer
        val rightText = pillRightText

        if (pill != null && glory != null && leftSpacer != null && spacer != null && rightText != null) {
            pill.removeAllViews()
            if (isSide) {
                val ballPx = dp(NotchSideGeometry.ballDiameterDp(cfg.sizeScale))
                val gPx = dp(NotchSideGeometry.ballGlorySizeDp(cfg.sizeScale))
                val growLeft = stretchDir == NotchSideGeometry.StretchDirection.GROW_LEFT

                leftSpacer.visibility = View.GONE
                spacer.visibility = View.GONE
                pill.minimumWidth = ballPx
                pill.minimumHeight = ballPx
                pill.background = buildGlassDrawable(
                    surfaceColor = palette.pillSurface,
                    borderColor = palette.borderStroke,
                    glowColor = if (hasText) palette.accentGlow else Color.TRANSPARENT,
                    cornerRadiusPx = dp(999).toFloat(),
                    isDark = palette.isDark,
                )

                glory.setAccentColor(GLORY_FACE_ACCENT)
                glory.setDarkSurface(palette.isDark)

                if (hasText) {
                    // Stretch lengthwise away from the docked edge into a rounded capsule carrying the message.
                    val textPadDp = (12f * factor).roundToInt().coerceAtLeast(10)
                    val ballMarginPx = ((ballPx - gPx) / 2).coerceAtLeast(dp(4))
                    if (growLeft) {
                        pill.addView(rightText)
                        pill.addView(glory)
                        pill.setPadding(dp(textPadDp), 0, ballMarginPx, 0)
                        glory.layoutParams = LinearLayout.LayoutParams(gPx, gPx).apply {
                            marginStart = dp(8)
                            marginEnd = 0
                        }
                    } else {
                        pill.addView(glory)
                        pill.addView(rightText)
                        pill.setPadding(ballMarginPx, 0, dp(textPadDp), 0)
                        glory.layoutParams = LinearLayout.LayoutParams(gPx, gPx).apply {
                            marginStart = 0
                            marginEnd = dp(8)
                        }
                    }
                    pill.layoutParams = FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.WRAP_CONTENT,
                        ballPx,
                        Gravity.CENTER_VERTICAL or if (growLeft) Gravity.END else Gravity.START,
                    )
                    rightText.setTextColor(palette.textPrimary)
                    rightText.setTextSize(TypedValue.COMPLEX_UNIT_SP, (12.8f * (0.95f + 0.05f * factor)).coerceIn(12f, 14f))
                    rightText.fontFeatureSettings = "tnum"
                    rightText.maxLines = 1
                    rightText.maxWidth = (dm.widthPixels * 0.62f).roundToInt().coerceAtLeast(dp(120))
                    rightText.layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                    )
                    rightText.visibility = View.VISIBLE
                    glory.setIdlePlayConfig(allowed = false, maxSlidePx = 0f)
                } else {
                    // Collapsed circular ball anchored at the docked edge with Glory alive inside.
                    pill.addView(glory)
                    pill.layoutParams = FrameLayout.LayoutParams(ballPx, ballPx, Gravity.CENTER)
                    pill.setPadding(0, 0, 0, 0)
                    glory.layoutParams = LinearLayout.LayoutParams(gPx, gPx)
                    glory.setIdlePlayConfig(allowed = true, maxSlidePx = dp(4).toFloat())
                    rightText.visibility = View.GONE
                }
            } else {
                // Camera-hugging Top Notch (Image 6): Glory on LEFT of camera, spacer over camera, text on RIGHT
                pill.alpha = 1f
                pill.scaleX = 1f
                pill.scaleY = 1f
                pill.translationX = 0f
                pill.addView(leftSpacer)
                pill.addView(glory)
                pill.addView(spacer)
                pill.addView(rightText)

                val padH = dp((11f * factor).roundToInt().coerceAtLeast(8))
                val seamlessDarkSurface = palette.pillSurface
                val seamlessBorder = palette.borderStroke
                val seamlessTextColor = palette.textPrimary

                pill.minimumHeight = topPlace.pillHeightPx
                // Always rebuild the pill params: after a Side -> Top switch the old ball-sized
                // (fixed width, CENTER gravity) params would otherwise leak into the Top notch.
                pill.layoutParams = FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                    topPlace.pillHeightPx,
                    Gravity.CENTER_HORIZONTAL or Gravity.TOP,
                )
                pill.minimumWidth = topPlace.pillWidthPx
                pill.setPadding(padH, dp(2), padH, dp(2))
                pill.background = buildGlassDrawable(
                    surfaceColor = seamlessDarkSurface,
                    borderColor = seamlessBorder,
                    glowColor = if (topPlace.usesCutout) Color.TRANSPARENT else palette.accentGlow,
                    cornerRadiusPx = dp(999).toFloat(),
                    isDark = topPlace.usesCutout || palette.isDark,
                )

                spacer.visibility = if (topPlace.usesCutout) View.VISIBLE else View.GONE
                spacer.layoutParams = LinearLayout.LayoutParams(topPlace.cameraSpacerWidthPx, 1)

                // Fixed left/right slots keep the camera cutout at the exact pill midpoint.
                val leftSlotPx = topPlace.pillWidthPx / 2 - topPlace.cameraSpacerWidthPx / 2 - padH
                leftSpacer.visibility = if (topPlace.usesCutout) View.VISIBLE else View.GONE
                leftSpacer.layoutParams = LinearLayout.LayoutParams(
                    (leftSlotPx - topPlace.glorySizePx - dp(7)).coerceAtLeast(0),
                    1,
                )

                glory.setRestingMode(false)
                glory.setAccentColor(GLORY_FACE_ACCENT)
                glory.setDarkSurface(topPlace.usesCutout || palette.isDark)
                glory.layoutParams = LinearLayout.LayoutParams(topPlace.glorySizePx, topPlace.glorySizePx).apply {
                    // Resting Glory is 7dp further left; roaming animation remains unchanged.
                    marginStart = 0
                    marginEnd = if (topPlace.usesCutout) dp(7) else 0
                }
                glory.setIdlePlayConfig(allowed = !hasText && !topPlace.usesCutout, maxSlidePx = if (topPlace.usesCutout) 0f else dp(12).toFloat())

                rightText.setTextColor(seamlessTextColor)
                rightText.setTextSize(TypedValue.COMPLEX_UNIT_SP, topPlace.textSp)
                rightText.fontFeatureSettings = "tnum"
                rightText.maxLines = 1
                rightText.maxWidth = leftSlotPx
                    .coerceAtLeast(dp(36))
                rightText.layoutParams = LinearLayout.LayoutParams(
                    if (topPlace.usesCutout) leftSlotPx.coerceAtLeast(dp(36)) else LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                )
            }
        }

        promptLineView?.background = buildGlassDrawable(
            surfaceColor = palette.pillSurface,
            borderColor = palette.warning,
            glowColor = Color.TRANSPARENT,
            cornerRadiusPx = dp(999).toFloat(),
            isDark = palette.isDark,
        )

        // ONE unified Image 7 glass panel for both Top Notch and Side Ball
        val expandedWidth = min((dm.widthPixels * 0.92f).roundToInt(), dp(440))
        val panelCornerPx = if (NotchScreenShareManager.isSharing) dp(30).toFloat() else dp(24).toFloat()
            expandedPanel?.apply {
            layoutParams = FrameLayout.LayoutParams(
                expandedWidth,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER_HORIZONTAL or Gravity.TOP,
            )
            background = buildGlassDrawable(
                surfaceColor = palette.panelSurface,
                borderColor = palette.borderStroke,
                glowColor = palette.accentGlow,
                cornerRadiusPx = panelCornerPx,
                isDark = palette.isDark,
            )
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                clipToOutline = true
            }
            elevation = dp(14).toFloat()
        }

        railContainer?.background = GradientDrawable().apply {
            cornerRadii = floatArrayOf(
                dp(24).toFloat(), dp(24).toFloat(),
                0f, 0f,
                0f, 0f,
                dp(24).toFloat(), dp(24).toFloat(),
            )
            setColor(palette.softTint)
        }

        headerTitleView?.setTextColor(palette.textSecondary)
        openAppIcon?.setTint(palette.textSecondary)
        (openAppBtn?.tag as? FrameLayout)?.background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(palette.softTint)
        }

        if (isExpanded) {
            renderExpandedTabContent(forceRebuild = true)
        }
    }

    private fun createRailButton(
        kind: NotchIconKind,
        onClick: () -> Unit,
    ): Pair<FrameLayout, NotchIconView> {
        // 40dp touch target wrapping a 30dp visible pill
        val btn = FrameLayout(context).apply {
            val touch = dp(40)
            layoutParams = LinearLayout.LayoutParams(touch, touch).apply {
                bottomMargin = dp(4)
            }
            isClickable = true
            setOnClickListener { onClick() }
        }
        val visual = FrameLayout(context).apply {
            val vis = dp(30)
            layoutParams = FrameLayout.LayoutParams(vis, vis, Gravity.CENTER)
        }
        val icon = NotchIconView(context, kind).apply {
            val iconSize = dp(17)
            layoutParams = FrameLayout.LayoutParams(iconSize, iconSize, Gravity.CENTER)
        }
        visual.addView(icon)
        btn.addView(visual)
        btn.tag = visual
        return btn to icon
    }

    private fun applyExpandedWindowBounds(params: WindowManager.LayoutParams) {
        val dm = context.resources.displayMetrics
        if (NotchScreenShareManager.isSharing) {
            params.width = min((dm.widthPixels * 0.92f).roundToInt(), dp(440))
            params.height = WindowManager.LayoutParams.WRAP_CONTENT
            params.gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            params.x = 0
            params.y = computeExpandedTopPanelY()
            params.flags = WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
        } else {
            params.width = WindowManager.LayoutParams.MATCH_PARENT
            params.height = WindowManager.LayoutParams.MATCH_PARENT
            params.gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            params.x = 0
            params.y = computeExpandedTopPanelY()
            params.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
        }
    }

    private fun expandPanel(initialTab: NotchTab = NotchTab.HOME) {
        if (isExpanded) return
        val pill = pillContainer ?: return
        val panel = expandedPanel ?: return
        val root = rootFrame ?: return
        val params = layoutParams ?: return
        val cfg = store.loadConfig()
        val isSide = cfg.placementMode == NotchConfig.PLACEMENT_SIDE

        activeTab = if (NotchScreenShareManager.isSharing) NotchTab.GLORY_AI else initialTab
        isExpanded = true
        NotchBackgroundStatusController.setOverlayExpanded(true)
        wakeSideNotchFromFade(cfg)
        promptLineView?.visibility = View.GONE
        gloryView?.wakeUpForUser()

        // Trigger hourly weather refresh only on panel open if city is configured
        NotchWeatherService.refreshIfNeeded(context, store) {
            mainHandler.post {
                if (isExpanded && activeTab == NotchTab.HOME) {
                    renderExpandedTabContent(forceRebuild = true)
                }
            }
        }

        // G1: Always open panel at the top (status inset + 8dp, 12dp sides) using IME insets;
        // during active Screen Share, tightly bound to expandedPanel so underlying apps pass touches 100%.
        applyExpandedWindowBounds(params)
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val imeBottom = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            if (imeBottom != currentImeHeightPx) {
                currentImeHeightPx = imeBottom
                applyImePanelConstraint()
            }
            insets
        }
        applyImePanelConstraint()
        try {
            wm?.updateViewLayout(root, params)
        } catch (_: Throwable) {
        }

        renderExpandedTabContent(forceRebuild = true)

        if (NotchGloryView.areSystemAnimationsDisabled(context)) {
            pill.visibility = View.GONE
            panel.visibility = View.VISIBLE
            panel.alpha = 1f
            panel.scaleX = 1f
            panel.scaleY = 1f
            return
        }

        morphAnimator?.cancel()
        panel.visibility = View.VISIBLE
        panel.alpha = 0f
        panel.scaleX = 0.90f
        panel.scaleY = 0.90f
        panel.pivotX = when {
            isSide && cfg.ballEdge == NotchConfig.EDGE_LEFT -> 0f
            isSide && cfg.ballEdge == NotchConfig.EDGE_RIGHT -> panel.layoutParams.width.toFloat()
            else -> panel.layoutParams.width / 2f
        }
        panel.pivotY = if (isSide && cfg.ballEdge == NotchConfig.EDGE_BOTTOM) dp(200).toFloat() else 0f
        pill.visibility = View.GONE

        morphAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = NotchSideGeometry.ANIM_DURATION_MS
            interpolator = AccelerateDecelerateInterpolator()
            addUpdateListener { anim ->
                val f = anim.animatedValue as Float
                panel.alpha = f.coerceIn(0f, 1f)
                panel.scaleX = 0.90f + 0.10f * f
                panel.scaleY = 0.90f + 0.10f * f
            }
            start()
        }
    }

    private fun collapsePanelImmediateForConsent() {
        closeAddTaskPopup()
        aiVoiceEngine.stopVoice(cancelActiveJob = false)
        destroyWaveWebView()
        setOverlayFocusable(false)
        morphAnimator?.cancel()
        isExpanded = false
        NotchBackgroundStatusController.setOverlayExpanded(false)
        expandedPanel?.visibility = View.GONE
        pillContainer?.visibility = View.VISIBLE
        layoutParams?.let { params ->
            applyCollapsedWindowPosition(store.loadConfig(), params)
            rootFrame?.let { root ->
                try {
                    wm?.updateViewLayout(root, params)
                } catch (_: Throwable) {
                }
            }
        }
        rootFrame?.visibility = View.GONE
    }

    private fun collapsePanel(stopScreenShare: Boolean = false) {
        if (!isExpanded) return
        closeAddTaskPopup()
        // G2: Closing the panel never cancels an active job
        aiVoiceEngine.stopVoice(cancelActiveJob = false)
        destroyWaveWebView()
        if (stopScreenShare) {
            NotchScreenShareManager.stopProjection(context)
            removeFloatingPencilButton()
        }
        setOverlayFocusable(false)
        val pill = pillContainer ?: return
        val panel = expandedPanel ?: return
        val root = rootFrame ?: return
        val params = layoutParams ?: return
        val cfg = store.loadConfig()

        isExpanded = false
        NotchBackgroundStatusController.setOverlayExpanded(false)
        lastSideInteractionMs = System.currentTimeMillis()
        morphAnimator?.cancel()

        var finished = false
        val finishCollapse = {
            if (!finished) {
                finished = true
                panel.visibility = View.GONE
                pill.visibility = View.VISIBLE
                applyCollapsedWindowPosition(cfg, params)
                try {
                    wm?.updateViewLayout(root, params)
                } catch (_: Throwable) {
                }
                refreshContent()
            }
        }

        if (NotchGloryView.areSystemAnimationsDisabled(context)) {
            finishCollapse()
            return
        }

        morphAnimator = ValueAnimator.ofFloat(1f, 0f).apply {
            duration = 250L
            interpolator = AccelerateDecelerateInterpolator()
            addUpdateListener { anim ->
                val f = anim.animatedValue as Float
                panel.alpha = f.coerceIn(0f, 1f)
                panel.scaleX = 0.90f + 0.10f * f
                panel.scaleY = 0.90f + 0.10f * f
            }
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    finishCollapse()
                }
            })
            start()
        }
    }

    private fun selectTab(tab: NotchTab) {
        if (activeTab == tab) return
        closeAddTaskPopup()
        if (tab != NotchTab.GLORY_AI) {
            setOverlayFocusable(false)
        }
        activeTab = tab
        renderExpandedTabContent(forceRebuild = true, animateContent = true)
    }

    private fun setOverlayFocusable(focusable: Boolean) {
        val params = layoutParams ?: return
        val root = rootFrame ?: return
        val currentlyFocusable = (params.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE) == 0
        if (currentlyFocusable == focusable) return
        params.flags = if (focusable) {
            params.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE.inv()
        } else {
            params.flags or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
        }
        try {
            wm?.updateViewLayout(root, params)
        } catch (_: Throwable) {
        }
    }

    private fun renderExpandedTabContent(forceRebuild: Boolean = false, animateContent: Boolean = false) {
        val cfg = store.loadConfig()
        val now = System.currentTimeMillis()
        val focusState = store.loadFocusState(now)
        val isBn = cfg.language == "bn"
        val palette = NotchTheme.resolveForConfig(cfg)
        val holder = rightContentContainer ?: return

        val isStandaloneAiSurface =
            activeTab == NotchTab.GLORY_AI && (aiVoiceEngine.isVoiceOpen || NotchScreenShareManager.isSharing)
        isStandaloneAiActive = isStandaloneAiSurface

        railContainer?.visibility = if (isStandaloneAiSurface) View.GONE else View.VISIBLE
        (headerTitleView?.parent as? View)?.visibility = if (isStandaloneAiSurface) View.GONE else View.VISIBLE
        expandedRightCol?.let { rc ->
            if (isStandaloneAiSurface) {
                rc.setPadding(0, 0, 0, 0)
            } else {
                rc.setPadding(dp(10), dp(10), dp(12), dp(12))
            }
        }
        val sharingNow = NotchScreenShareManager.isSharing
        expandedPanel?.minimumHeight = if (sharingNow) 0 else dp(176)
        expandedInnerRow?.minimumHeight = if (sharingNow) 0 else dp(176)
        expandedPanel?.background = buildGlassDrawable(
            surfaceColor = palette.panelSurface,
            borderColor = palette.borderStroke,
            glowColor = palette.accentGlow,
            cornerRadiusPx = if (sharingNow) dp(30).toFloat() else dp(24).toFloat(),
            isDark = palette.isDark,
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            expandedPanel?.clipToOutline = true
        }

        railHomeBtn?.visibility = View.VISIBLE
        railAiBtn?.visibility = View.VISIBLE
        railFocusBtn?.visibility = if (cfg.showFocusTimer) View.VISIBLE else View.GONE
        railTimerBtn?.visibility = if (cfg.showFocusTimer) View.VISIBLE else View.GONE

        styleRailButton(railHomeBtn, railHomeIcon, activeTab == NotchTab.HOME, palette)
        styleRailButton(railAiBtn, railAiIcon, activeTab == NotchTab.GLORY_AI, palette)
        styleRailButton(railFocusBtn, railFocusIcon, activeTab == NotchTab.FOCUS, palette)
        styleRailButton(railTimerBtn, railTimerIcon, activeTab == NotchTab.TIMER, palette)

        headerTitleView?.text = when (activeTab) {
            NotchTab.HOME -> if (isBn) "হোম" else "Home"
            NotchTab.GLORY_AI -> if (isBn) "গ্লোরি AI" else "Glory AI"
            NotchTab.FOCUS -> if (isBn) "ফোকাস" else "Focus"
            NotchTab.TIMER -> if (isBn) "টাইমার" else "Timer"
        }

        val isFocusSession = focusState.mode == NotchFocusState.MODE_FOCUS ||
            focusState.mode == NotchFocusState.MODE_BREAK
        val isTimerSession = focusState.mode == NotchFocusState.MODE_TIMER_COUNTDOWN ||
            focusState.mode == NotchFocusState.MODE_TIMER_STOPWATCH
        val isAudioActive = try {
            audioManager?.isMusicActive == true
        } catch (_: Throwable) {
            false
        }

        val tasks = store.loadTasksSnapshot(now)
        val tasksSig = tasks.joinToString(",") { "${it.id}:${it.completed}:${it.time}:${it.title.hashCode()}" }
        val history = store.loadHistorySnapshot(now)
        val historySig = history.take(10).joinToString(",") { "${it.id}:${it.sessionType}:${it.durationMinutes}" }
        val weatherCache = store.loadWeatherCache()
        val weatherSig = if (NotchWeatherService.isCacheUsable(weatherCache, cfg, now)) {
            "${weatherCache?.city}:${weatherCache?.tempC}:${weatherCache?.symbolCode}"
        } else {
            "none:${NotchWeatherService.lastFetchFailed}"
        }

        val aiSnap = if (activeTab == NotchTab.GLORY_AI) store.loadAiSnapshot() else null
        val aiSig = if (aiSnap != null) {
            "${aiSnap.sessionId}:${aiSnap.messages.size}:${aiSnap.recentChats.size}:${aiSnap.assistantName}:${aiHistoryOpen}:${aiSnap.isThinking}:${aiSnap.isTyping}:${aiSnap.streamingText.hashCode()}:${aiSnap.statusText.hashCode()}:${aiSnap.errorText.hashCode()}:${aiSnap.isLimitExhausted}:${aiVoiceEngine.isVoiceOpen}:${aiVoiceEngine.isDictationActive}:${aiVoiceEngine.voiceState}:${aiVoiceEngine.isMicPaused}:${aiVoiceEngine.isManuallyPaused}:${aiVoiceEngine.isTranscribing}:${aiVoiceEngine.liveTranscript.hashCode()}:${aiVoiceEngine.followUpPrompt.hashCode()}:${aiVoiceEngine.errorMessage.hashCode()}:${NotchScreenShareManager.isSharing}:${NotchScreenShareManager.pendingMarkedBase64 != null}:$isReadingMarkedScreen:${aiInlineNotice.hashCode()}"
        } else ""

        val tabKey = when (activeTab) {
            NotchTab.HOME -> "HOME:${cfg.themeMode}:${cfg.language}:${cfg.accentHex}:$weatherSig:${focusState.mode}:${focusState.running}:$isAudioActive:$tasksSig"
            NotchTab.GLORY_AI -> "GLORY_AI:${cfg.themeMode}:${cfg.language}:${cfg.accentHex}:$aiSig"
            NotchTab.FOCUS -> "FOCUS:${cfg.themeMode}:${isFocusSession}:${focusState.running}:$focusPresetMinutes:${cfg.customFocusMinutes}:${cfg.language}:${cfg.accentHex}:$historySig"
            NotchTab.TIMER -> "TIMER:${cfg.themeMode}:${isTimerSession}:${focusState.mode}:${focusState.running}:$timerIsCountdownMode:$timerPresetMinutes:${cfg.language}:${cfg.accentHex}:$historySig"
        }

        if (!forceRebuild && tabKey == lastRenderedTabKey) {
            updateLiveViews(focusState, now, isBn)
            return
        }
        lastRenderedTabKey = tabKey

        if (activeTab == NotchTab.GLORY_AI && aiVoiceEngine.isVoiceOpen && !NotchScreenShareManager.isSharing) {
            val waveState = when {
                aiVoiceEngine.isTranscribing || (aiSnap?.isThinking == true) -> "thinking"
                aiSnap?.isTyping == true -> "replying"
                aiVoiceEngine.voiceState == NotchVoiceEngine.VoiceState.LISTENING ||
                    aiVoiceEngine.voiceState == NotchVoiceEngine.VoiceState.STARTING -> "listening"
                else -> "mic_off"
            }
            aiWaveWebView?.evaluateJavascript(
                "window.SilkWaveAPI&&window.SilkWaveAPI.setState('$waveState');",
                null,
            )
        }

        if (!NotchScreenShareManager.isSharing) {
            aiDotMatrixView = null
        }
        holder.removeAllViews()
        homeClockTv = null
        homePeriodTv = null
        homeDateTv = null
        homeRunningTimeTv = null
        focusRingView = null
        timerDigitsView = null

        when (activeTab) {
            NotchTab.HOME -> buildHomeTabView(holder, cfg, focusState, tasks, weatherCache, isAudioActive, now, palette, isBn)
            NotchTab.GLORY_AI -> NotchGloryAiPanelBuilder.build(
                context = context,
                holder = holder,
                store = store,
                palette = palette,
                isBn = isBn,
                voiceEngine = aiVoiceEngine,
                waveWebView = if (aiVoiceEngine.isVoiceOpen && !NotchScreenShareManager.isSharing) ensureWaveWebView(palette.isDark) else null,
                existingDotMatrixView = if (NotchScreenShareManager.isSharing) aiDotMatrixView else null,
                isReadingMarked = isReadingMarkedScreen,
                onDotMatrixCreated = { view ->
                    aiDotMatrixView = view
                    view?.setRms(lastVoiceLevel)
                },
                inlineNotice = aiInlineNotice,
                onDismissNotice = {
                    aiInlineNoticeClearTask?.let { mainHandler.removeCallbacks(it) }
                    aiInlineNotice = null
                    renderExpandedTabContent(forceRebuild = true)
                },
                onRequestFocusable = { setOverlayFocusable(it) },
                onOpenRouteInApp = { route -> openRouteInApp(route) },
                onCollapsePanel = { stopShare -> collapsePanel(stopScreenShare = stopShare) },
                onSendPromptWithScreen = { prompt -> sendAiPromptWithOptionalScreen(prompt) },
                onOpenVoice = {
                    val sharingNow = NotchScreenShareManager.isSharing
                    if (sharingNow && aiVoiceEngine.isVoiceOpen) {
                        // Unmuting / re-arming during active Screen Share keeps current conversation
                        NotchService.instance?.updateForegroundForVoice()
                        aiVoiceEngine.startVoice(isNewConversation = false, continuousAutoMic = true)
                    } else {
                        // Always open a NEW empty chat when opening voice card from Notch
                        val prev = store.loadAiSnapshot()
                        store.saveAiSnapshot(
                            prev.copy(
                                sessionId = java.util.UUID.randomUUID().toString(),
                                messages = emptyList(),
                                streamingText = "",
                                isThinking = false,
                                isTyping = false,
                                statusText = "",
                                errorText = "",
                                doneReady = false,
                            )
                        )
                        NotchService.instance?.updateForegroundForVoice()
                        if (!sharingNow) {
                            ensureWaveWebView(palette.isDark)
                        }
                        aiVoiceEngine.startVoice(isNewConversation = true, continuousAutoMic = sharingNow)
                    }
                    renderExpandedTabContent(forceRebuild = true)
                },
                onStopVoice = {
                    lastVoiceLevel = 0f
                    isReadingMarkedScreen = false
                    readingMarkedClearTask?.let { mainHandler.removeCallbacks(it) }
                    readingMarkedClearTask = null
                    aiDotMatrixView = null
                    aiVoiceEngine.stopVoice()
                    destroyWaveWebView()
                    renderExpandedTabContent(forceRebuild = true)
                },
                onToggleScreenShare = {
                    if (NotchScreenShareManager.isSharing) {
                        NotchScreenShareManager.stopProjection(context)
                        aiVoiceEngine.stopVoice()
                        collapsePanel(stopScreenShare = true)
                    } else {
                        collapsePanelImmediateForConsent()
                        ScreenShareConsentActivity.launch(context)
                    }
                },
                onTapPencil = {
                    handleNotchPencilTap(palette, isBn)
                },
                initialDraftText = aiComposerDraftText,
                onDraftChanged = { draft -> aiComposerDraftText = draft },
                onToggleDictation = {
                    if (aiVoiceEngine.isDictationActive) {
                        aiVoiceEngine.stopDictationAndTranscribe()
                    } else {
                        aiVoiceEngine.startDictation()
                    }
                },
                isHistoryOpen = aiHistoryOpen,
                onToggleHistory = {
                    aiHistoryOpen = !aiHistoryOpen
                    renderExpandedTabContent(forceRebuild = true)
                },
                onNewChat = {
                    aiHistoryOpen = false
                    aiComposerDraftText = ""
                    val prev = store.loadAiSnapshot()
                    store.saveAiSnapshot(
                        prev.copy(
                            sessionId = UUID.randomUUID().toString(),
                            messages = emptyList(),
                            streamingText = "",
                            isThinking = false,
                            isTyping = false,
                            statusText = "",
                            errorText = "",
                            doneReady = false,
                        )
                    )
                    renderExpandedTabContent(forceRebuild = true)
                },
                onSelectChat = { chat ->
                    aiHistoryOpen = false
                    aiComposerDraftText = ""
                    val prev = store.loadAiSnapshot()
                    store.saveAiSnapshot(
                        prev.copy(
                            sessionId = chat.id,
                            messages = chat.messages,
                            streamingText = "",
                            isThinking = false,
                            isTyping = false,
                            statusText = "",
                            errorText = "",
                            doneReady = false,
                        )
                    )
                    renderExpandedTabContent(forceRebuild = true)
                },
            )
            NotchTab.FOCUS -> buildFocusTabView(holder, cfg, focusState, now, palette, isBn)
            NotchTab.TIMER -> buildTimerTabView(holder, focusState, now, palette, isBn)
        }

        if (animateContent && !NotchGloryView.areSystemAnimationsDisabled(context)) {
            holder.alpha = 0f
            holder.translationY = dp(6).toFloat()
            holder.animate()
                .alpha(1f)
                .translationY(0f)
                .setDuration(180L)
                .setInterpolator(DecelerateInterpolator())
                .start()
        }
    }

    // -------------------------------------------------------------------------
    // HOME TAB
    // -------------------------------------------------------------------------

    private fun buildHomeTabView(
        holder: FrameLayout,
        cfg: NotchConfig,
        focusState: NotchFocusState,
        tasks: List<NotchTaskItem>,
        weatherCache: NotchWeatherSnapshot?,
        isAudioActive: Boolean,
        now: Long,
        palette: NotchPalette,
        isBn: Boolean,
    ) {
        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            )
        }

        // 1. Large Eye-Catching Time (left) + Weather on the right side of the time row
        val (clockDigits, clockPeriod) = NotchTimerMath.formatHomeClock(now, isBn)
        val topTimeWeatherRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }

        val clockGroup = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.BOTTOM
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val clockTv = TextView(context).apply {
            text = clockDigits
            setTextColor(palette.textPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 32f)
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            includeFontPadding = false
        }
        val periodTv = TextView(context).apply {
            text = " $clockPeriod"
            setTextColor(palette.textSecondary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            includeFontPadding = false
            setPadding(0, 0, 0, dp(4))
        }
        clockGroup.addView(clockTv)
        clockGroup.addView(periodTv)
        homeClockTv = clockTv
        homePeriodTv = periodTv
        topTimeWeatherRow.addView(clockGroup)

        if (NotchWeatherService.isCacheUsable(weatherCache, cfg, now) && weatherCache != null) {
            val weatherCol = LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.END
                setPadding(dp(8), 0, 0, 0)
            }
            val weatherTop = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            weatherTop.addView(
                NotchIconView(context, NotchIconKind.WEATHER).apply {
                    setTint(palette.accent)
                    layoutParams = LinearLayout.LayoutParams(dp(14), dp(14)).apply { marginEnd = dp(4) }
                }
            )
            val tempStr = NotchTimerMath.localizeDigits("${weatherCache.tempC}°", isBn)
            val condStr = NotchWeatherService.formatCondition(weatherCache.symbolCode, weatherCache.tempC, isBn)
            weatherTop.addView(
                TextView(context).apply {
                    text = "$tempStr $condStr"
                    setTextColor(palette.textPrimary)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
                    typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                    maxLines = 1
                }
            )
            val cityTv = TextView(context).apply {
                text = weatherCache.city
                setTextColor(palette.textSecondary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f)
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
            }
            weatherCol.addView(weatherTop)
            weatherCol.addView(cityTv)
            topTimeWeatherRow.addView(weatherCol)
        } else {
            val fallbackTv = TextView(context).apply {
                text = if (NotchWeatherService.lastFetchFailed) {
                    if (isBn) "আবহাওয়া পাওয়া যায়নি" else "Weather unavailable"
                } else {
                    NotchWeatherService.effectiveCity(cfg)
                }
                setTextColor(palette.textMuted)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f)
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
                setPadding(dp(8), 0, 0, 0)
            }
            topTimeWeatherRow.addView(fallbackTv)
        }
        root.addView(topTimeWeatherRow)

        val dateTv = TextView(context).apply {
            text = "${NotchTimerMath.formatDayPeriod(now, isBn)} · ${NotchTimerMath.formatHomeDate(now, isBn)}"
            setTextColor(palette.textSecondary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(2)
                bottomMargin = dp(10)
            }
        }
        homeDateTv = dateTv
        root.addView(dateTv)

        // 2. Daily Deep Work Motivation (larger calm type, 1/day)
        val motivationTv = TextView(context).apply {
            text = NotchMotivation.getDailyMessage(now, isBn)
            setTextColor(palette.textPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            setLineSpacing(dp(2).toFloat(), 1f)
            setPadding(dp(10), dp(9), dp(10), dp(9))
            background = GradientDrawable().apply {
                cornerRadius = dp(14).toFloat()
                setColor(palette.softTint)
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(10)
            }
        }
        root.addView(motivationTv)

        // 3. Now Running (active focus/timer/stopwatch OR other audio playing with media keys)
        val snap = NotchTimerMath.compute(focusState, now)
        if (snap.active) {
            val runningRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(10), dp(7), dp(8), dp(7))
                background = GradientDrawable().apply {
                    cornerRadius = dp(14).toFloat()
                    setColor(palette.accentSoftBg)
                }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = dp(10)
                }
            }
            val labelCol = LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            }
            val modeLabel = when (focusState.mode) {
                NotchFocusState.MODE_FOCUS -> if (isBn) "ফোকাস চলছে" else "Focus running"
                NotchFocusState.MODE_BREAK -> if (isBn) "বিরতি চলছে" else "Break"
                NotchFocusState.MODE_TIMER_STOPWATCH -> if (isBn) "স্টপওয়াচ" else "Stopwatch"
                else -> if (isBn) "টাইমার চলছে" else "Timer"
            }
            val modeTv = TextView(context).apply {
                text = modeLabel
                setTextColor(palette.accent)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f)
                typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            }
            val timeMs = if (snap.isCountdown) snap.remainingMs else snap.elapsedMs
            val timeTv = TextView(context).apply {
                text = NotchTimerMath.formatCompactTime(timeMs, roundUpSeconds = snap.isCountdown, isBn = isBn)
                setTextColor(palette.textPrimary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f)
                typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            }
            homeRunningTimeTv = timeTv
            labelCol.addView(modeTv)
            labelCol.addView(timeTv)

            val toggleBtn = createCompactIconButton(
                kind = if (focusState.running) NotchIconKind.PAUSE else NotchIconKind.PLAY,
                tint = palette.onAccent,
                bgColor = palette.accent,
            ) {
                toggleActiveFocusOrTimerPause()
            }
            runningRow.addView(labelCol)
            runningRow.addView(toggleBtn)
            root.addView(runningRow)
        } else if (isAudioActive) {
            val audioRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(10), dp(4), dp(4), dp(4))
                background = GradientDrawable().apply {
                    cornerRadius = dp(14).toFloat()
                    setColor(palette.softTint)
                }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = dp(10)
                }
            }
            val audioIcon = NotchIconView(context, NotchIconKind.AUDIO).apply {
                setTint(palette.accent)
                layoutParams = LinearLayout.LayoutParams(dp(16), dp(16)).apply { marginEnd = dp(8) }
            }
            val audioTv = TextView(context).apply {
                text = if (isBn) "অডিও চলছে" else "Audio playing"
                setTextColor(palette.textPrimary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            }
            val prevBtn = createCompactIconButton(NotchIconKind.PREV, palette.textPrimary, Color.TRANSPARENT) {
                dispatchMediaKey(KeyEvent.KEYCODE_MEDIA_PREVIOUS)
            }
            val playPauseBtn = createCompactIconButton(NotchIconKind.PAUSE, palette.textPrimary, palette.softTintStrong) {
                dispatchMediaKey(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE)
            }
            val nextBtn = createCompactIconButton(NotchIconKind.NEXT, palette.textPrimary, Color.TRANSPARENT) {
                dispatchMediaKey(KeyEvent.KEYCODE_MEDIA_NEXT)
            }
            audioRow.addView(audioIcon)
            audioRow.addView(audioTv)
            audioRow.addView(prevBtn)
            audioRow.addView(playPauseBtn)
            audioRow.addView(nextBtn)
            root.addView(audioRow)
        }

        // 4. Today's tasks (full list with checkbox + 12h time + "+" popup; when empty, real Glory face + friendly line + "+")
        if (cfg.showTasks) {
            val tasksHeader = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = dp(4)
                }
            }
            val secLabel = TextView(context).apply {
                text = if (isBn) "আজকের কাজ" else "Today's tasks"
                setTextColor(palette.textMuted)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            }
            val addSmallBtn = createCompactIconButton(
                kind = NotchIconKind.PLUS,
                tint = palette.accent,
                bgColor = palette.accentSoftBg,
            ) {
                openAddTaskPopup()
            }
            tasksHeader.addView(secLabel)
            tasksHeader.addView(addSmallBtn)
            root.addView(tasksHeader)

            if (tasks.isEmpty()) {
                val emptyRow = LinearLayout(context).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(dp(8), dp(6), dp(8), dp(6))
                    background = GradientDrawable().apply {
                        cornerRadius = dp(12).toFloat()
                        setColor(palette.softTint)
                    }
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                    ).apply {
                        bottomMargin = dp(4)
                    }
                }
                val emptyGlory = NotchGloryView(context).apply {
                    setAccentColor(GLORY_FACE_ACCENT)
                    setDarkSurface(palette.isDark)
                    setMovementEnabled(cfg.gloryMovement)
                    setScreenInteractive(isScreenInteractive)
                    setMood(if (NotchTimerMath.isLateNight(now)) NotchGloryMood.SLEEPY else NotchGloryMood.IDLE)
                    isClickable = BuildConfig.DEBUG
                    if (BuildConfig.DEBUG) {
                        setOnClickListener {
                            val m = cycleDebugMood()
                            if (!m.isNullOrBlank()) {
                                try {
                                    android.widget.Toast.makeText(
                                        context.applicationContext,
                                        "Glory mood: $m",
                                        android.widget.Toast.LENGTH_SHORT
                                    ).show()
                                } catch (_: Throwable) {
                                }
                            }
                        }
                    }
                    layoutParams = LinearLayout.LayoutParams(dp(26), dp(26)).apply {
                        marginEnd = dp(8)
                    }
                }
                val emptyLine = TextView(context).apply {
                    text = if (isBn) "সব কাজ শেষ — শান্ত মন" else "All clear — enjoy the calm"
                    setTextColor(palette.textSecondary)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    maxLines = 1
                    ellipsize = TextUtils.TruncateAt.END
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                }
                emptyRow.addView(emptyGlory)
                emptyRow.addView(emptyLine)
                root.addView(emptyRow)
            } else {
                for (task in tasks) {
                    root.addView(buildTaskRowView(task, palette, isBn, compact = true))
                }
            }
        }

        // 5. Glory AI item under Home (Glory removed from Quick access)
        val homeGloryBtn = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(10), dp(8), dp(10), dp(8))
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(palette.softTint)
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply {
                topMargin = dp(6)
                bottomMargin = dp(2)
            }
            isClickable = true
            setOnClickListener { selectTab(NotchTab.GLORY_AI) }
        }
        homeGloryBtn.addView(
            NotchIconView(context, NotchIconKind.GLORY).apply {
                setTint(palette.accent)
                layoutParams = LinearLayout.LayoutParams(dp(15), dp(15)).apply { marginEnd = dp(8) }
            }
        )
        homeGloryBtn.addView(
            TextView(context).apply {
                text = if (isBn) "গ্লোরি AI" else "Glory AI"
                setTextColor(palette.textPrimary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            }
        )
        homeGloryBtn.addView(
            TextView(context).apply {
                text = if (isBn) "জিজ্ঞাসা করো" else "Ask"
                setTextColor(palette.textSecondary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            }
        )
        root.addView(homeGloryBtn)

        // 6. Compact 4-column Quick Access tray (4 + 3 left-aligned in the exact same 4 columns)
        val qaLabel = TextView(context).apply {
            text = if (isBn) "দ্রুত প্রবেশ" else "Quick access"
            setTextColor(palette.textMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f)
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(6)
                bottomMargin = dp(4)
            }
        }
        root.addView(qaLabel)

        val quickItems = listOf(
            Triple(NotchIconKind.PLANNER, if (isBn) "প্ল্যানার" else "Planner", "planner"),
            Triple(NotchIconKind.NOTES, if (isBn) "নোটস" else "Notes", "tasks"),
            Triple(NotchIconKind.MIND, if (isBn) "মাইন্ড" else "Mind", "mind"),
            Triple(NotchIconKind.DIARY, if (isBn) "ডায়েরি" else "Diary", "diary"),
            Triple(NotchIconKind.LEARNING, if (isBn) "লার্নিং" else "Learn", "learning"),
            Triple(NotchIconKind.BLOCKER, if (isBn) "ব্লকার" else "Block", "blocker"),
        )

        val rowsData = listOf(quickItems.subList(0, 4), quickItems.subList(4, 6))
        rowsData.forEachIndexed { rowIdx, itemsInRow ->
            val row = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.START
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    if (rowIdx == 0) bottomMargin = dp(2)
                }
            }
            for ((iconKind, label, route) in itemsInRow) {
                val cell = LinearLayout(context).apply {
                    orientation = LinearLayout.VERTICAL
                    gravity = Gravity.CENTER_HORIZONTAL
                    minimumHeight = dp(40)
                    setPadding(dp(2), dp(3), dp(2), dp(3))
                    isClickable = true
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    setOnClickListener {
                        collapsePanel()
                        openRouteInApp(route)
                    }
                }
                val iconWell = FrameLayout(context).apply {
                    val vis = dp(26)
                    layoutParams = LinearLayout.LayoutParams(vis, vis)
                    background = GradientDrawable().apply {
                        cornerRadius = dp(8).toFloat()
                        setColor(palette.softTint)
                    }
                }
                iconWell.addView(
                    NotchIconView(context, iconKind).apply {
                        setTint(palette.textPrimary)
                        layoutParams = FrameLayout.LayoutParams(dp(14), dp(14), Gravity.CENTER)
                    }
                )
                val lbl = TextView(context).apply {
                    text = label
                    setTextColor(palette.textSecondary)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 9.2f)
                    maxLines = 1
                    ellipsize = TextUtils.TruncateAt.END
                    gravity = Gravity.CENTER
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                    ).apply {
                        topMargin = dp(2)
                    }
                }
                cell.addView(iconWell)
                cell.addView(lbl)
                row.addView(cell)
            }
            // Pad remaining column(s) with invisible spacer so row 2 aligns left in the exact same 4 columns
            repeat(4 - itemsInRow.size) {
                row.addView(
                    View(context).apply {
                        layoutParams = LinearLayout.LayoutParams(0, dp(1), 1f)
                    }
                )
            }
            root.addView(row)
        }

        holder.addView(root)
    }

    // -------------------------------------------------------------------------
    // TODAY'S TASKS ROW & INLINE ADD-TASK GLASS POPUP
    // -------------------------------------------------------------------------

    private fun buildTaskRowView(
        task: NotchTaskItem,
        palette: NotchPalette,
        isBn: Boolean,
        compact: Boolean,
    ): LinearLayout {
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(if (compact) 38 else 42)
            setPadding(dp(4), dp(4), dp(4), dp(4))
            isClickable = true
            setOnClickListener { toggleTaskFromNotch(task) }
        }

        // Expressive Glory Check Icon matching GloryCheckIcon.tsx (sad when unchecked, happy + badge when checked)
        val gloryCheck = NotchGloryCheckView(context).apply {
            val boxSize = dp(24)
            setState(task.completed, GLORY_CHECK_ACCENT, animate = false)
            layoutParams = LinearLayout.LayoutParams(boxSize, boxSize).apply {
                marginEnd = dp(8)
            }
        }
        row.setOnClickListener {
            gloryCheck.setState(!task.completed, GLORY_CHECK_ACCENT, animate = true)
            toggleTaskFromNotch(task)
        }

        val titleTv = TextView(context).apply {
            text = task.title
            setTextSize(TypedValue.COMPLEX_UNIT_SP, if (compact) 12.5f else 13f)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            if (task.completed) {
                setTextColor(palette.textMuted)
                paintFlags = paintFlags or Paint.STRIKE_THRU_TEXT_FLAG
            } else {
                setTextColor(palette.textPrimary)
            }
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = dp(8)
            }
        }

        row.addView(gloryCheck)
        row.addView(titleTv)

        if (task.time.isNotBlank()) {
            val timeTv = TextView(context).apply {
                text = NotchTimerMath.format12HourTime(task.time, isBn)
                setTextColor(palette.textMuted)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                maxLines = 1
            }
            row.addView(timeTv)
        }
        return row
    }

    private fun openAddTaskPopup() {
        val popup = addTaskPopupContainer ?: return
        val cfg = store.loadConfig()
        val isBn = cfg.language == "bn"
        val palette = NotchTheme.resolveForConfig(cfg)

        isAddPopupOpen = true
        setOverlayFocusable(true)

        popup.removeAllViews()
        popup.setBackgroundColor(if (palette.isDark) Color.argb(140, 4, 8, 18) else Color.argb(95, 15, 23, 42))
        popup.setOnClickListener { closeAddTaskPopup() }

        val card = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(12), dp(14), dp(12))
            isClickable = true
            background = buildGlassDrawable(
                surfaceColor = palette.popupSurface,
                borderColor = palette.borderStroke,
                glowColor = palette.accentGlow,
                cornerRadiusPx = dp(18).toFloat(),
                isDark = palette.isDark,
            )
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
            ).apply {
                setMargins(dp(14), dp(10), dp(14), dp(10))
            }
        }

        val header = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(8)
            }
        }
        val titleLbl = TextView(context).apply {
            text = if (isBn) "নতুন কাজ" else "New task"
            setTextColor(palette.textPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val closeBtn = createCompactIconButton(NotchIconKind.CLOSE, palette.textSecondary, palette.softTint) {
            closeAddTaskPopup()
        }
        header.addView(titleLbl)
        header.addView(closeBtn)

        val titleInput = EditText(context).apply {
            hint = if (isBn) "কাজের নাম লিখুন..." else "Task title..."
            setTextColor(palette.textPrimary)
            setHintTextColor(palette.textMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
            setPadding(dp(10), dp(9), dp(10), dp(9))
            isSingleLine = true
            imeOptions = EditorInfo.IME_ACTION_DONE
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(palette.softTint)
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(8)
            }
        }

        val timeInput = EditText(context).apply {
            hint = if (isBn) "সময় (ঐচ্ছিক, যেমন 18:30)" else "Time (optional, e.g. 18:30)"
            setTextColor(palette.textPrimary)
            setHintTextColor(palette.textMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            setPadding(dp(10), dp(8), dp(10), dp(8))
            isSingleLine = true
            imeOptions = EditorInfo.IME_ACTION_DONE
            inputType = InputType.TYPE_CLASS_DATETIME or InputType.TYPE_DATETIME_VARIATION_TIME
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(palette.softTint)
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(10)
            }
        }

        val submitTask = {
            val rawTitle = titleInput.text?.toString()?.trim().orEmpty()
            if (rawTitle.isNotEmpty()) {
                val cleanTime = sanitizeOptionalTime(timeInput.text?.toString().orEmpty())
                saveNewTaskFromNotch(rawTitle, cleanTime)
                closeAddTaskPopup()
            }
        }

        titleInput.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                submitTask()
                true
            } else false
        }
        timeInput.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                submitTask()
                true
            } else false
        }

        val actionsRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }
        val cancelBtn = TextView(context).apply {
            text = if (isBn) "বাতিল" else "Cancel"
            gravity = Gravity.CENTER
            minimumHeight = dp(40)
            setPadding(dp(12), dp(6), dp(12), dp(6))
            setTextColor(palette.textSecondary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            isClickable = true
            setOnClickListener { closeAddTaskPopup() }
        }
        val saveBtn = TextView(context).apply {
            text = if (isBn) "সেভ করুন" else "Save"
            gravity = Gravity.CENTER
            minimumHeight = dp(40)
            setPadding(dp(16), dp(6), dp(16), dp(6))
            setTextColor(palette.onAccent)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            background = GradientDrawable().apply {
                cornerRadius = dp(11).toFloat()
                setColor(palette.accent)
            }
            isClickable = true
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                marginStart = dp(6)
            }
            setOnClickListener { submitTask() }
        }
        actionsRow.addView(cancelBtn)
        actionsRow.addView(saveBtn)

        card.addView(header)
        card.addView(titleInput)
        card.addView(timeInput)
        card.addView(actionsRow)
        popup.addView(card)
        popup.visibility = View.VISIBLE

        titleInput.post {
            titleInput.requestFocus()
            try {
                val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                imm?.showSoftInput(titleInput, InputMethodManager.SHOW_IMPLICIT)
            } catch (_: Throwable) {
            }
        }
    }

    private fun closeAddTaskPopup() {
        isPauseConfirmOpen = false
        pauseConfirmStatusTv = null
        val popup = addTaskPopupContainer
        if (popup != null && popup.visibility == View.VISIBLE) {
            try {
                val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                imm?.hideSoftInputFromWindow(popup.windowToken, 0)
            } catch (_: Throwable) {
            }
            popup.visibility = View.GONE
            popup.removeAllViews()
        }
        isAddPopupOpen = false
        setOverlayFocusable(false)
    }

    private fun openFocusPauseConfirmPopup(isStop: Boolean) {
        val popup = addTaskPopupContainer ?: return
        val cfg = store.loadConfig()
        val isBn = cfg.language == "bn"
        val palette = NotchTheme.resolveForConfig(cfg)
        val now = System.currentTimeMillis()
        val focusState = store.loadFocusState(now)
        if (focusState.mode != NotchFocusState.MODE_FOCUS) return

        val snap = NotchTimerMath.compute(focusState, now)
        val timeStr = NotchTimerMath.formatCompactTime(snap.remainingMs, roundUpSeconds = true, isBn = isBn)
        pauseConfirmMotivationIndex += 1
        val motivationLine = NotchMotivation.getFocusPauseMotivation(isBn, pauseConfirmMotivationIndex)

        isAddPopupOpen = true
        isPauseConfirmOpen = true

        popup.removeAllViews()
        popup.setBackgroundColor(if (palette.isDark) Color.argb(150, 4, 8, 18) else Color.argb(95, 15, 23, 42))
        // Tapping outside means Resume (keeps session running)
        popup.setOnClickListener { closeAddTaskPopup() }

        val card = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(16), dp(14), dp(16), dp(14))
            isClickable = true
            background = buildGlassDrawable(
                surfaceColor = palette.popupSurface,
                borderColor = palette.borderStroke,
                glowColor = palette.accentGlow,
                cornerRadiusPx = dp(20).toFloat(),
                isDark = palette.isDark,
            )
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or Gravity.CENTER_HORIZONTAL
            ).apply {
                setMargins(dp(12), dp(10), dp(12), dp(10))
            }
            alpha = 0f
            translationY = -dp(18).toFloat()
        }

        val statusTv = TextView(context).apply {
            text = if (isBn) "ফোকাস · $timeStr · এখনো চলছে" else "Focus · $timeStr · still running"
            gravity = Gravity.CENTER
            setTextColor(palette.textMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(6)
            }
        }
        pauseConfirmStatusTv = statusTv
        card.addView(statusTv)

        card.addView(
            TextView(context).apply {
                text = if (isBn) {
                    "সত্যিই থামবে?"
                } else if (isStop) {
                    "Stop your focus?"
                } else {
                    "Pause your focus?"
                }
                gravity = Gravity.CENTER
                setTextColor(palette.textPrimary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = dp(4)
                }
            }
        )

        card.addView(
            TextView(context).apply {
                text = motivationLine
                gravity = Gravity.CENTER
                setTextColor(palette.textSecondary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setLineSpacing(dp(2).toFloat(), 1.05f)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = dp(12)
                }
            }
        )

        val resumeBtn = createActionButton(
            label = if (isBn) "চালিয়ে যাই" else "Resume",
            bgColor = palette.accent,
            textColor = palette.onAccent,
        ) {
            closeAddTaskPopup()
        }
        (resumeBtn.layoutParams as? LinearLayout.LayoutParams)?.bottomMargin = dp(6)
        card.addView(resumeBtn)

        val quietActionBtn = TextView(context).apply {
            text = if (isBn) "থামাও" else if (isStop) "Stop" else "Pause"
            gravity = Gravity.CENTER
            minimumHeight = dp(38)
            setPadding(dp(12), dp(6), dp(12), dp(6))
            setTextColor(palette.textSecondary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            setOnClickListener {
                closeAddTaskPopup()
                val actNow = System.currentTimeMillis()
                val cur = store.loadFocusState(actNow)
                if (isStop) {
                    val s = NotchTimerMath.compute(cur, actNow)
                    val idle = NotchFocusState(mode = NotchFocusState.MODE_IDLE, updatedAtWallMs = actNow)
                    store.saveFocusState(idle, syncToBlocker = true)
                    store.enqueueAction(
                        NotchActionItem(
                            actionId = UUID.randomUUID().toString(),
                            type = "focus_done",
                            sessionId = cur.sessionId,
                            elapsedSeconds = (s.elapsedMs / 1000L).coerceAtLeast(1L),
                            durationMinutes = ((s.elapsedMs / 60_000L).toInt()).coerceAtLeast(0),
                            clientTsMs = actNow,
                        )
                    )
                    NotchEventBridge.notifyFocusStateChanged(idle)
                } else {
                    val paused = NotchTimerMath.pause(cur, actNow)
                    store.saveFocusState(paused, syncToBlocker = true)
                    store.enqueueAction(
                        NotchActionItem(
                            actionId = UUID.randomUUID().toString(),
                            type = "focus_pause",
                            sessionId = cur.sessionId,
                            clientTsMs = actNow,
                        )
                    )
                    NotchEventBridge.notifyFocusStateChanged(paused)
                }
                renderExpandedTabContent(forceRebuild = true)
            }
        }
        card.addView(quietActionBtn)

        popup.addView(card)
        popup.visibility = View.VISIBLE
        card.animate()
            .alpha(1f)
            .translationY(0f)
            .setDuration(270L)
            .setInterpolator(DecelerateInterpolator())
            .start()
    }

    private fun openCustomFocusPopup() {
        val popup = addTaskPopupContainer ?: return
        val cfg = store.loadConfig()
        val isBn = cfg.language == "bn"
        val palette = NotchTheme.resolveForConfig(cfg)

        isAddPopupOpen = true
        setOverlayFocusable(true)

        popup.removeAllViews()
        popup.setBackgroundColor(if (palette.isDark) Color.argb(145, 4, 8, 18) else Color.argb(95, 15, 23, 42))
        popup.setOnClickListener { closeAddTaskPopup() }

        val card = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(12), dp(14), dp(12))
            isClickable = true
            background = buildGlassDrawable(
                surfaceColor = palette.popupSurface,
                borderColor = palette.borderStroke,
                glowColor = palette.accentGlow,
                cornerRadiusPx = dp(18).toFloat(),
                isDark = palette.isDark,
            )
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
            ).apply {
                setMargins(dp(14), dp(10), dp(14), dp(10))
            }
        }

        val header = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(8)
            }
        }
        header.addView(
            TextView(context).apply {
                text = if (isBn) "কাস্টম ফোকাস সময়" else "Custom focus time"
                setTextColor(palette.textPrimary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            }
        )
        header.addView(
            createCompactIconButton(NotchIconKind.CLOSE, palette.textSecondary, palette.softTint) {
                closeAddTaskPopup()
            }
        )

        val initTotal = if (cfg.customFocusMinutes > 0) cfg.customFocusMinutes else 45
        val initH = initTotal / 60
        val initM = initTotal % 60

        val fieldsRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(10)
            }
        }

        val hoursInput = EditText(context).apply {
            setText(initH.toString())
            hint = if (isBn) "ঘণ্টা" else "Hours"
            setTextColor(palette.textPrimary)
            setHintTextColor(palette.textMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            gravity = Gravity.CENTER
            setPadding(dp(8), dp(9), dp(8), dp(9))
            isSingleLine = true
            inputType = InputType.TYPE_CLASS_NUMBER
            imeOptions = EditorInfo.IME_ACTION_NEXT
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(palette.softTint)
            }
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = dp(8)
            }
        }

        val minsInput = EditText(context).apply {
            setText(initM.toString())
            hint = if (isBn) "মিনিট" else "Minutes"
            setTextColor(palette.textPrimary)
            setHintTextColor(palette.textMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            gravity = Gravity.CENTER
            setPadding(dp(8), dp(9), dp(8), dp(9))
            isSingleLine = true
            inputType = InputType.TYPE_CLASS_NUMBER
            imeOptions = EditorInfo.IME_ACTION_DONE
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(palette.softTint)
            }
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        val labelsRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(4)
            }
        }
        labelsRow.addView(
            TextView(context).apply {
                text = if (isBn) "ঘণ্টা (০–১২)" else "Hours (0–12)"
                setTextColor(palette.textSecondary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                    marginEnd = dp(8)
                }
            }
        )
        labelsRow.addView(
            TextView(context).apply {
                text = if (isBn) "মিনিট (০–৫৯)" else "Minutes (0–59)"
                setTextColor(palette.textSecondary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            }
        )
        fieldsRow.addView(hoursInput)
        fieldsRow.addView(minsInput)

        val saveCustom = {
            val h = (hoursInput.text?.toString()?.trim()?.toIntOrNull() ?: 0).coerceIn(0, 12)
            val m = (minsInput.text?.toString()?.trim()?.toIntOrNull() ?: 0).coerceIn(0, 59)
            val total = (h * 60 + m).coerceIn(1, 720)
            val now = System.currentTimeMillis()
            val updatedCfg = store.loadConfig().copy(customFocusMinutes = total)
            store.saveConfig(updatedCfg)
            focusPresetMinutes = total
            store.enqueueAction(
                NotchActionItem(
                    actionId = UUID.randomUUID().toString(),
                    type = "set_custom_focus",
                    durationMinutes = total,
                    clientTsMs = now,
                )
            )
            closeAddTaskPopup()
            renderExpandedTabContent(forceRebuild = true)
        }

        minsInput.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                saveCustom()
                true
            } else false
        }

        val actionsRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }
        actionsRow.addView(
            TextView(context).apply {
                text = if (isBn) "বাতিল" else "Cancel"
                gravity = Gravity.CENTER
                minimumHeight = dp(40)
                setPadding(dp(12), dp(6), dp(12), dp(6))
                setTextColor(palette.textSecondary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
                isClickable = true
                setOnClickListener { closeAddTaskPopup() }
            }
        )
        actionsRow.addView(
            TextView(context).apply {
                text = if (isBn) "সেভ করুন" else "Save"
                gravity = Gravity.CENTER
                minimumHeight = dp(40)
                setPadding(dp(16), dp(6), dp(16), dp(6))
                setTextColor(palette.onAccent)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
                typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                background = GradientDrawable().apply {
                    cornerRadius = dp(11).toFloat()
                    setColor(palette.accent)
                }
                isClickable = true
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    marginStart = dp(6)
                }
                setOnClickListener { saveCustom() }
            }
        )

        card.addView(header)
        card.addView(labelsRow)
        card.addView(fieldsRow)
        card.addView(actionsRow)
        popup.addView(card)
        popup.visibility = View.VISIBLE

        minsInput.post {
            minsInput.requestFocus()
            minsInput.selectAll()
            try {
                val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                imm?.showSoftInput(minsInput, InputMethodManager.SHOW_IMPLICIT)
            } catch (_: Throwable) {
            }
        }
    }

    private fun sanitizeOptionalTime(raw: String): String {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return ""
        val parts = trimmed.split(":")
        if (parts.size < 2) return ""
        val h = parts[0].toIntOrNull() ?: return ""
        val m = parts[1].take(2).toIntOrNull() ?: return ""
        if (h !in 0..23 || m !in 0..59) return ""
        return String.format(java.util.Locale.US, "%02d:%02d", h, m)
    }

    private fun saveNewTaskFromNotch(title: String, time: String) {
        val now = System.currentTimeMillis()
        val taskId = now + rng.nextInt(9000)
        val today = NotchTimerMath.todayDateString(now)
        store.enqueueAction(
            NotchActionItem(
                actionId = UUID.randomUUID().toString(),
                type = "add_task",
                taskId = taskId,
                taskTitle = title,
                taskTime = time,
                taskDate = today,
                clientTsMs = now,
            )
        )
        renderExpandedTabContent(forceRebuild = true)
        refreshContent()
    }

    private fun toggleTaskFromNotch(task: NotchTaskItem) {
        val now = System.currentTimeMillis()
        val nextDone = !task.completed
        store.enqueueAction(
            NotchActionItem(
                actionId = UUID.randomUUID().toString(),
                type = "tick_task",
                taskId = task.id,
                completed = nextDone,
                clientTsMs = now,
            )
        )
        if (nextDone) {
            store.markTaskCompletionBounce(now)
            gloryView?.setMood(NotchGloryMood.TASK_COMPLETED)
        }
        renderExpandedTabContent(forceRebuild = true)
        refreshContent()
    }

    // -------------------------------------------------------------------------
    // FOCUS TAB
    // -------------------------------------------------------------------------

    private fun buildFocusTabView(
        holder: FrameLayout,
        cfg: NotchConfig,
        focusState: NotchFocusState,
        now: Long,
        palette: NotchPalette,
        isBn: Boolean,
    ) {
        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            )
        }

        val isFocusActive = focusState.mode == NotchFocusState.MODE_FOCUS ||
            focusState.mode == NotchFocusState.MODE_BREAK

        if (!isFocusActive) {
            val presets = mutableListOf(
                25 to NotchTimerMath.formatDurationChip(25, isBn),
                50 to NotchTimerMath.formatDurationChip(50, isBn),
                90 to NotchTimerMath.formatDurationChip(90, isBn),
            )
            if (cfg.customFocusMinutes > 0 && cfg.customFocusMinutes !in listOf(25, 50, 90)) {
                presets.add(cfg.customFocusMinutes to NotchTimerMath.formatDurationChip(cfg.customFocusMinutes, isBn))
            }

            val chipsRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = dp(8)
                }
            }

            for ((mins, label) in presets) {
                val selected = focusPresetMinutes == mins
                val chip = TextView(context).apply {
                    text = label
                    gravity = Gravity.CENTER
                    minimumHeight = dp(40)
                    setPadding(dp(6), dp(6), dp(6), dp(6))
                    setTextColor(if (selected) palette.accent else palette.textSecondary)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    typeface = Typeface.create("sans-serif-medium", if (selected) Typeface.BOLD else Typeface.NORMAL)
                    background = GradientDrawable().apply {
                        cornerRadius = dp(11).toFloat()
                        setColor(if (selected) palette.accentSoftBg else palette.softTint)
                    }
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                        marginEnd = dp(6)
                    }
                    setOnClickListener {
                        focusPresetMinutes = mins
                        renderExpandedTabContent(forceRebuild = true)
                    }
                }
                chipsRow.addView(chip)
            }

            // Small "Custom" chip opens inline glass popup INSIDE the notch (just like Add Task)
            val customChip = TextView(context).apply {
                text = if (isBn) "কাস্টম" else "Custom"
                gravity = Gravity.CENTER
                minimumHeight = dp(40)
                setPadding(dp(8), dp(6), dp(8), dp(6))
                setTextColor(palette.textSecondary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                background = GradientDrawable().apply {
                    cornerRadius = dp(11).toFloat()
                    setColor(palette.softTint)
                }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
                setOnClickListener {
                    openCustomFocusPopup()
                }
            }
            chipsRow.addView(customChip)

            val startBtn = createActionButton(
                label = if (isBn) "ফোকাস শুরু করুন" else "Start Focus",
                bgColor = palette.accent,
                textColor = palette.onAccent,
            ) {
                val startNow = System.currentTimeMillis()
                val sessionId = "notch_" + UUID.randomUUID().toString().take(8)
                val taskTitle = if (isBn) "ফোকাস সেশন" else "Focus Session"
                val nextState = NotchTimerMath.startNew(
                    mode = NotchFocusState.MODE_FOCUS,
                    durationMs = focusPresetMinutes * 60_000L,
                    taskTitle = taskTitle,
                    sessionId = sessionId,
                    nowWallMs = startNow,
                )
                store.saveFocusState(nextState, syncToBlocker = true)
                store.enqueueAction(
                    NotchActionItem(
                        actionId = UUID.randomUUID().toString(),
                        type = "focus_start",
                        durationMinutes = focusPresetMinutes,
                        taskTitle = taskTitle,
                        sessionId = sessionId,
                        startedAtWallMs = startNow,
                        endsAtWallMs = nextState.endsAtWallMs,
                        clientTsMs = startNow,
                    )
                )
                NotchEventBridge.notifyFocusStateChanged(nextState)
                renderExpandedTabContent(forceRebuild = true)
            }

            root.addView(chipsRow)
            root.addView(startBtn)
        } else {
            val snap = NotchTimerMath.compute(focusState, now)
            val ring = NotchFocusRingView(context).apply {
                applyPalette(palette)
                update(
                    progressFraction = snap.progressFraction,
                    formattedTime = NotchTimerMath.formatCompactTime(snap.remainingMs, roundUpSeconds = true, isBn = isBn),
                    subtitle = focusState.taskTitle.ifBlank { if (isBn) "ফোকাস" else "Deep Focus" },
                )
                layoutParams = LinearLayout.LayoutParams(dp(116), dp(116)).apply {
                    bottomMargin = dp(10)
                }
            }
            focusRingView = ring
            root.addView(ring)

            val btnRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
            }
            val pauseResumeBtn = createActionButton(
                label = if (focusState.running) (if (isBn) "বিরতি" else "Pause") else (if (isBn) "চালিয়ে যান" else "Resume"),
                bgColor = palette.softTintStrong,
                textColor = palette.textPrimary,
                weight = 1f,
                marginEndDp = 8,
            ) {
                if (focusState.mode == NotchFocusState.MODE_FOCUS && focusState.running) {
                    openFocusPauseConfirmPopup(isStop = false)
                } else {
                    toggleActiveFocusOrTimerPause()
                }
            }
            val doneBtn = createActionButton(
                label = if (isBn) "সম্পন্ন" else "Done",
                bgColor = palette.accent,
                textColor = palette.onAccent,
                weight = 1f,
            ) {
                if (focusState.mode == NotchFocusState.MODE_FOCUS && focusState.running) {
                    openFocusPauseConfirmPopup(isStop = true)
                    return@createActionButton
                }
                val doneNow = System.currentTimeMillis()
                val cur = store.loadFocusState(doneNow)
                val s = NotchTimerMath.compute(cur, doneNow)
                val idle = NotchFocusState(mode = NotchFocusState.MODE_IDLE, updatedAtWallMs = doneNow)
                store.saveFocusState(idle, syncToBlocker = true)
                store.enqueueAction(
                    NotchActionItem(
                        actionId = UUID.randomUUID().toString(),
                        type = "focus_done",
                        sessionId = cur.sessionId,
                        elapsedSeconds = (s.elapsedMs / 1000L).coerceAtLeast(1L),
                        durationMinutes = ((s.elapsedMs / 60_000L).toInt()).coerceAtLeast(0),
                        clientTsMs = doneNow,
                    )
                )
                NotchEventBridge.notifyFocusStateChanged(idle)
                renderExpandedTabContent(forceRebuild = true)
            }
            btnRow.addView(pauseResumeBtn)
            btnRow.addView(doneBtn)
            root.addView(btnRow)
        }

        val focusHistory = store.loadHistorySnapshot(now).filter { it.sessionType != "timer" }
        root.addView(
            buildHistorySectionView(
                items = focusHistory,
                title = if (isBn) "আজকের ফোকাস হিস্ট্রি" else "Today's focus history",
                emptyText = if (isBn) "আজ এখনো কোনো ফোকাস সেশন নেই" else "No focus sessions yet today",
                palette = palette,
                isBn = isBn,
            )
        )

        holder.addView(root)
    }

    // -------------------------------------------------------------------------
    // TIMER TAB
    // -------------------------------------------------------------------------

    private fun buildTimerTabView(
        holder: FrameLayout,
        focusState: NotchFocusState,
        now: Long,
        palette: NotchPalette,
        isBn: Boolean,
    ) {
        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            )
        }

        val isTimerActive = focusState.mode == NotchFocusState.MODE_TIMER_COUNTDOWN ||
            focusState.mode == NotchFocusState.MODE_TIMER_STOPWATCH
        val effectiveCountdown = if (isTimerActive) {
            focusState.mode == NotchFocusState.MODE_TIMER_COUNTDOWN
        } else {
            timerIsCountdownMode
        }

        // Compact segmented switch
        val modeRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            background = GradientDrawable().apply {
                cornerRadius = dp(11).toFloat()
                setColor(palette.softTint)
            }
            setPadding(dp(3), dp(3), dp(3), dp(3))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(8)
            }
        }

        val cdBtn = TextView(context).apply {
            text = if (isBn) "কাউন্টডাউন" else "Countdown"
            gravity = Gravity.CENTER
            minimumHeight = dp(34)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.8f)
            typeface = Typeface.create("sans-serif-medium", if (effectiveCountdown) Typeface.BOLD else Typeface.NORMAL)
            setTextColor(if (effectiveCountdown) palette.onAccent else palette.textSecondary)
            background = if (effectiveCountdown) GradientDrawable().apply {
                cornerRadius = dp(9).toFloat()
                setColor(palette.accent)
            } else null
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            setOnClickListener {
                if (!isTimerActive) {
                    timerIsCountdownMode = true
                    renderExpandedTabContent(forceRebuild = true)
                }
            }
        }

        val swBtn = TextView(context).apply {
            text = if (isBn) "স্টপওয়াচ" else "Stopwatch"
            gravity = Gravity.CENTER
            minimumHeight = dp(34)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.8f)
            typeface = Typeface.create("sans-serif-medium", if (!effectiveCountdown) Typeface.BOLD else Typeface.NORMAL)
            setTextColor(if (!effectiveCountdown) palette.onAccent else palette.textSecondary)
            background = if (!effectiveCountdown) GradientDrawable().apply {
                cornerRadius = dp(9).toFloat()
                setColor(palette.accent)
            } else null
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            setOnClickListener {
                if (!isTimerActive) {
                    timerIsCountdownMode = false
                    renderExpandedTabContent(forceRebuild = true)
                }
            }
        }
        modeRow.addView(cdBtn)
        modeRow.addView(swBtn)
        root.addView(modeRow)

        if (!isTimerActive && effectiveCountdown) {
            val presetRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = dp(8)
                }
            }
            for (mins in listOf(5, 10, 15, 25, 45)) {
                val sel = timerPresetMinutes == mins
                val chip = TextView(context).apply {
                    text = if (isBn) "${NotchTimerMath.toBanglaDigits(mins.toString())}মি" else "${mins}m"
                    gravity = Gravity.CENTER
                    minimumHeight = dp(34)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
                    setTextColor(if (sel) palette.accent else palette.textSecondary)
                    typeface = Typeface.create("sans-serif-medium", if (sel) Typeface.BOLD else Typeface.NORMAL)
                    background = GradientDrawable().apply {
                        cornerRadius = dp(9).toFloat()
                        setColor(if (sel) palette.accentSoftBg else palette.softTint)
                    }
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                        marginEnd = dp(4)
                    }
                    setOnClickListener {
                        timerPresetMinutes = mins
                        renderExpandedTabContent(forceRebuild = true)
                    }
                }
                presetRow.addView(chip)
            }
            root.addView(presetRow)
        }

        val digits = NotchRollingDigitsView(context).apply {
            applyPalette(palette)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(44)
            ).apply {
                bottomMargin = dp(10)
            }
        }
        val initialDisplayMs = when {
            isTimerActive -> {
                val s = NotchTimerMath.compute(focusState, now)
                if (s.isCountdown) s.remainingMs else s.elapsedMs
            }
            effectiveCountdown -> timerPresetMinutes * 60_000L
            else -> 0L
        }
        digits.setDisplay(
            NotchTimerMath.formatHhMmSs(initialDisplayMs, roundUpSeconds = isTimerActive && effectiveCountdown),
            isBn
        )
        root.addView(digits)
        timerDigitsView = digits

        val controlsRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }

        val primaryLabel = when {
            !isTimerActive -> if (isBn) "শুরু" else "Start"
            focusState.running -> if (isBn) "বিরতি" else "Pause"
            else -> if (isBn) "চালিয়ে যান" else "Resume"
        }

        val startPauseBtn = createActionButton(
            label = primaryLabel,
            bgColor = palette.accent,
            textColor = palette.onAccent,
            weight = 1f,
            marginEndDp = if (isTimerActive) 8 else 0,
        ) {
            val clickNow = System.currentTimeMillis()
            val cur = store.loadFocusState(clickNow)
            val activeNow = cur.mode == NotchFocusState.MODE_TIMER_COUNTDOWN ||
                cur.mode == NotchFocusState.MODE_TIMER_STOPWATCH
            val next = if (!activeNow) {
                val mode = if (timerIsCountdownMode) {
                    NotchFocusState.MODE_TIMER_COUNTDOWN
                } else {
                    NotchFocusState.MODE_TIMER_STOPWATCH
                }
                NotchTimerMath.startNew(
                    mode = mode,
                    durationMs = if (timerIsCountdownMode) timerPresetMinutes * 60_000L else 0L,
                    taskTitle = "",
                    sessionId = "timer_" + UUID.randomUUID().toString().take(8),
                    nowWallMs = clickNow,
                )
            } else if (cur.running) {
                NotchTimerMath.pause(cur, clickNow)
            } else {
                NotchTimerMath.resume(cur, clickNow)
            }
            store.saveFocusState(next, syncToBlocker = true)
            NotchEventBridge.notifyFocusStateChanged(next)
            renderExpandedTabContent(forceRebuild = true)
        }
        controlsRow.addView(startPauseBtn)

        if (isTimerActive) {
            val resetBtn = createActionButton(
                label = if (isBn) "রিসেট" else "Reset",
                bgColor = palette.softTintStrong,
                textColor = palette.textPrimary,
                weight = 1f,
            ) {
                // Reset truly clears everything to idle 00:00:00 — NEVER saves a phantom timer_done session!
                val resetNow = System.currentTimeMillis()
                val idle = NotchFocusState(mode = NotchFocusState.MODE_IDLE, updatedAtWallMs = resetNow)
                store.saveFocusState(idle, syncToBlocker = true)
                NotchEventBridge.notifyFocusStateChanged(idle)
                renderExpandedTabContent(forceRebuild = true)
            }
            controlsRow.addView(resetBtn)
        }

        root.addView(controlsRow)

        val timerHistory = store.loadHistorySnapshot(now).filter { it.sessionType == "timer" }
        root.addView(
            buildHistorySectionView(
                items = timerHistory,
                title = if (isBn) "আজকের টাইমার হিস্ট্রি" else "Today's timer history",
                emptyText = if (isBn) "আজ এখনো কোনো টাইমার সেশন নেই" else "No timer sessions yet today",
                palette = palette,
                isBn = isBn,
            )
        )

        holder.addView(root)
    }

    private fun buildHistorySectionView(
        items: List<NotchHistoryItem>,
        title: String,
        emptyText: String,
        palette: NotchPalette,
        isBn: Boolean,
    ): LinearLayout {
        val section = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(10)
            }
        }
        section.addView(
            TextView(context).apply {
                text = title
                setTextColor(palette.textMuted)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f)
                typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = dp(4)
                }
            }
        )
        if (items.isEmpty()) {
            section.addView(
                TextView(context).apply {
                    text = emptyText
                    setTextColor(palette.textMuted)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
                    setPadding(dp(2), dp(4), dp(2), dp(2))
                }
            )
            return section
        }

        // About 3 visible rows, then scroll inside
        val maxListHeight = dp(96)
        val scroll = object : ScrollView(context) {
            override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
                super.onMeasure(widthMeasureSpec, MeasureSpec.makeMeasureSpec(maxListHeight, MeasureSpec.AT_MOST))
            }
        }.apply {
            isVerticalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }
        val listCol = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            )
        }
        for (item in items) {
            val row = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(8), dp(5), dp(8), dp(5))
                background = GradientDrawable().apply {
                    cornerRadius = dp(10).toFloat()
                    setColor(palette.softTint)
                }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = dp(4)
                }
            }
            val durStr = if (item.durationMinutes > 0) {
                if (isBn) "${NotchTimerMath.toBanglaDigits(item.durationMinutes.toString())} মি" else "${item.durationMinutes} min"
            } else {
                val secs = item.elapsedSeconds.coerceAtLeast(1L)
                if (isBn) "${NotchTimerMath.toBanglaDigits(secs.toString())} সে" else "${secs}s"
            }
            val leftText = if (item.taskName.isNotBlank()) "$durStr · ${item.taskName}" else durStr
            val nameTv = TextView(context).apply {
                text = leftText
                setTextColor(palette.textPrimary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                    marginEnd = dp(8)
                }
            }
            val (clockStr, periodStr) = NotchTimerMath.formatHomeClock(item.completedAtMs, isBn)
            val timeTv = TextView(context).apply {
                text = if (isBn) "$periodStr $clockStr" else "$clockStr $periodStr"
                setTextColor(palette.textMuted)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f)
                maxLines = 1
            }
            row.addView(nameTv)
            row.addView(timeTv)
            listCol.addView(row)
        }
        scroll.addView(listCol)
        section.addView(scroll)
        return section
    }

    // -------------------------------------------------------------------------
    // SHARED HELPERS & LIVE UPDATES
    // -------------------------------------------------------------------------

    private fun toggleActiveFocusOrTimerPause() {
        val clickNow = System.currentTimeMillis()
        val cur = store.loadFocusState(clickNow)
        if (cur.mode == NotchFocusState.MODE_IDLE) return
        val isFocus = cur.mode == NotchFocusState.MODE_FOCUS || cur.mode == NotchFocusState.MODE_BREAK
        val next = if (cur.running) {
            val paused = NotchTimerMath.pause(cur, clickNow)
            if (isFocus) {
                store.enqueueAction(
                    NotchActionItem(
                        actionId = UUID.randomUUID().toString(),
                        type = "focus_pause",
                        sessionId = cur.sessionId,
                        clientTsMs = clickNow,
                    )
                )
            }
            paused
        } else {
            val resumed = NotchTimerMath.resume(cur, clickNow)
            if (isFocus) {
                store.enqueueAction(
                    NotchActionItem(
                        actionId = UUID.randomUUID().toString(),
                        type = "focus_resume",
                        sessionId = cur.sessionId,
                        startedAtWallMs = resumed.startedAtWallMs,
                        endsAtWallMs = resumed.endsAtWallMs,
                        clientTsMs = clickNow,
                    )
                )
            }
            resumed
        }
        store.saveFocusState(next, syncToBlocker = true)
        NotchEventBridge.notifyFocusStateChanged(next)
        renderExpandedTabContent(forceRebuild = true)
    }

    private fun dispatchMediaKey(keyCode: Int) {
        try {
            val now = SystemClock.uptimeMillis()
            audioManager?.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, keyCode, 0))
            audioManager?.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_UP, keyCode, 0))
        } catch (_: Throwable) {
        }
    }

    private fun createCompactIconButton(
        kind: NotchIconKind,
        tint: Int,
        bgColor: Int,
        onClick: () -> Unit,
    ): FrameLayout {
        val touch = FrameLayout(context).apply {
            val s = dp(40)
            layoutParams = LinearLayout.LayoutParams(s, s)
            isClickable = true
            setOnClickListener { onClick() }
        }
        val vis = FrameLayout(context).apply {
            val v = dp(30)
            layoutParams = FrameLayout.LayoutParams(v, v, Gravity.CENTER)
            if (bgColor != Color.TRANSPARENT) {
                background = GradientDrawable().apply {
                    shape = GradientDrawable.OVAL
                    setColor(bgColor)
                }
            }
        }
        vis.addView(
            NotchIconView(context, kind).apply {
                setTint(tint)
                layoutParams = FrameLayout.LayoutParams(dp(15), dp(15), Gravity.CENTER)
            }
        )
        touch.addView(vis)
        return touch
    }

    private fun createActionButton(
        label: String,
        bgColor: Int,
        textColor: Int,
        weight: Float = 0f,
        marginEndDp: Int = 0,
        onClick: () -> Unit,
    ): TextView = TextView(context).apply {
        text = label
        gravity = Gravity.CENTER
        minimumHeight = dp(40)
        setPadding(dp(12), dp(7), dp(12), dp(7))
        setTextColor(textColor)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
        typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
        background = GradientDrawable().apply {
            cornerRadius = dp(12).toFloat()
            setColor(bgColor)
        }
        layoutParams = if (weight > 0f) {
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, weight).apply {
                marginEnd = dp(marginEndDp)
            }
        } else {
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                marginEnd = dp(marginEndDp)
            }
        }
        isClickable = true
        setOnClickListener { onClick() }
    }

    private fun updateLiveViews(
        focusState: NotchFocusState,
        now: Long,
        isBn: Boolean,
    ) {
        val snap = NotchTimerMath.compute(focusState, now)
        if (activeTab == NotchTab.HOME) {
            val (digits, period) = NotchTimerMath.formatHomeClock(now, isBn)
            homeClockTv?.text = digits
            homePeriodTv?.text = " $period"
            homeDateTv?.text = "${NotchTimerMath.formatDayPeriod(now, isBn)} · ${NotchTimerMath.formatHomeDate(now, isBn)}"
            if (snap.active && homeRunningTimeTv != null) {
                val ms = if (snap.isCountdown) snap.remainingMs else snap.elapsedMs
                homeRunningTimeTv?.text = NotchTimerMath.formatCompactTime(ms, roundUpSeconds = snap.isCountdown, isBn = isBn)
            }
        }
        if (isPauseConfirmOpen && pauseConfirmStatusTv != null && focusState.mode == NotchFocusState.MODE_FOCUS) {
            val timeStr = NotchTimerMath.formatCompactTime(snap.remainingMs, roundUpSeconds = true, isBn = isBn)
            pauseConfirmStatusTv?.text = if (isBn) "ফোকাস · $timeStr · এখনো চলছে" else "Focus · $timeStr · still running"
        }
        if (activeTab == NotchTab.FOCUS && focusRingView != null) {
            focusRingView?.update(
                progressFraction = snap.progressFraction,
                formattedTime = NotchTimerMath.formatCompactTime(snap.remainingMs, roundUpSeconds = true, isBn = isBn),
                subtitle = focusState.taskTitle.ifBlank { if (isBn) "ফোকাস" else "Deep Focus" },
            )
        }
        if (activeTab == NotchTab.TIMER && timerDigitsView != null) {
            val isTimerActive = focusState.mode == NotchFocusState.MODE_TIMER_COUNTDOWN ||
                focusState.mode == NotchFocusState.MODE_TIMER_STOPWATCH
            val ms = when {
                isTimerActive -> if (snap.isCountdown) snap.remainingMs else snap.elapsedMs
                timerIsCountdownMode -> timerPresetMinutes * 60_000L
                else -> 0L
            }
            timerDigitsView?.setDisplay(
                NotchTimerMath.formatHhMmSs(ms, roundUpSeconds = isTimerActive && snap.isCountdown),
                isBn
            )
        }
    }

    private fun styleRailButton(
        btn: FrameLayout?,
        icon: NotchIconView?,
        selected: Boolean,
        palette: NotchPalette,
    ) {
        if (btn == null || icon == null) return
        val visual = btn.tag as? FrameLayout
        if (selected) {
            visual?.background = GradientDrawable().apply {
                cornerRadius = dp(10).toFloat()
                setColor(palette.accentSoftBg)
            }
            icon.setTint(palette.accent)
        } else {
            visual?.background = null
            icon.setTint(palette.iconInactive)
        }
    }

    private fun updateWindowPosition(cfg: NotchConfig) {
        if (isDraggingSide || isExpanded) return
        val params = layoutParams ?: return
        val root = rootFrame ?: return
        val prevG = params.gravity
        val prevX = params.x
        val prevY = params.y
        val prevW = params.width
        val prevH = params.height
        applyCollapsedWindowPosition(cfg, params)
        if (params.gravity != prevG || params.x != prevX || params.y != prevY || params.width != prevW || params.height != prevH) {
            try {
                wm?.updateViewLayout(root, params)
            } catch (_: Throwable) {
            }
        }
    }

    private fun applyCollapsedWindowPosition(cfg: NotchConfig, params: WindowManager.LayoutParams) {
        params.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
            WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH or
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
            WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
        val isSide = cfg.placementMode == NotchConfig.PLACEMENT_SIDE
        if (isSide) {
            val ballPx = dp(NotchSideGeometry.ballDiameterDp(cfg.sizeScale))
            val hasText = pillRightText?.visibility == View.VISIBLE && !pillRightText?.text.isNullOrBlank()
            params.width = if (hasText) WindowManager.LayoutParams.WRAP_CONTENT else ballPx
            params.height = ballPx
            val safe = computeSafeBallRect(ballPx)
            val (bx, by) = NotchSideGeometry.positionForEdgeAndPercent(cfg.ballEdge, cfg.ballOffsetPercent, safe)
            val stretchDir = NotchSideGeometry.resolveStretchDirection(cfg.ballEdge, cfg.ballOffsetPercent)
            val growLeft = stretchDir == NotchSideGeometry.StretchDirection.GROW_LEFT
            if (growLeft && cfg.ballEdge == NotchConfig.EDGE_RIGHT) {
                params.gravity = Gravity.TOP or Gravity.END
                params.x = dp(NotchSideGeometry.EDGE_MARGIN_DP)
                params.y = by
            } else if (growLeft) {
                // Top/bottom edge on the right half: anchor right corner at ball's right edge so capsule grows leftward
                val dm = context.resources.displayMetrics
                params.gravity = Gravity.TOP or Gravity.END
                params.x = (dm.widthPixels - bx - ballPx).coerceAtLeast(dp(NotchSideGeometry.EDGE_MARGIN_DP))
                params.y = by
            } else {
                params.gravity = Gravity.TOP or Gravity.START
                params.x = bx
                params.y = by
            }
        } else {
            params.width = WindowManager.LayoutParams.WRAP_CONTENT
            params.height = WindowManager.LayoutParams.WRAP_CONTENT
            val topPlace = computeTopPlacement(cfg)
            params.gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            params.x = 0
            params.y = topPlace.yPx
        }
    }

    private fun refreshContent() {
        val glory = gloryView ?: return
        val rightText = pillRightText ?: return
        val promptLine = promptLineView ?: return

        val cfg = store.loadConfig()
        applyThemeAndPillSize(cfg)

        val now = System.currentTimeMillis()
        val isBn = cfg.language == "bn"
        val palette = NotchTheme.resolveForConfig(cfg)

        glory.setAccentColor(GLORY_FACE_ACCENT)
        glory.setDarkSurface(palette.isDark)
        glory.setMovementEnabled(cfg.gloryMovement)

        var focusState = store.loadFocusState(now)
        var timerSnap = NotchTimerMath.compute(focusState, now)

        if (timerSnap.completedNow) {
            val completedSession = focusState.sessionId
            val completedMode = focusState.mode
            val elapsedSec = (timerSnap.durationMs / 1000L).coerceAtLeast(1L)
            val idle = NotchFocusState(mode = NotchFocusState.MODE_IDLE, updatedAtWallMs = now)
            store.saveFocusState(idle, syncToBlocker = true)
            if (completedMode == NotchFocusState.MODE_FOCUS) {
                store.enqueueAction(
                    NotchActionItem(
                        actionId = UUID.randomUUID().toString(),
                        type = "focus_done",
                        taskTitle = focusState.taskTitle,
                        sessionId = completedSession,
                        elapsedSeconds = elapsedSec,
                        durationMinutes = (elapsedSec / 60L).toInt().coerceAtLeast(1),
                        clientTsMs = now,
                    )
                )
            } else if (completedMode == NotchFocusState.MODE_TIMER_COUNTDOWN) {
                store.enqueueAction(
                    NotchActionItem(
                        actionId = UUID.randomUUID().toString(),
                        type = "timer_done",
                        taskTitle = focusState.taskTitle.ifBlank { if (isBn) "টাইমার" else "Countdown" },
                        sessionId = completedSession.ifBlank { "timer_$now" },
                        elapsedSeconds = elapsedSec,
                        durationMinutes = (elapsedSec / 60L).toInt().coerceAtLeast(1),
                        clientTsMs = now,
                    )
                )
            }
            val alertText = if (completedMode == NotchFocusState.MODE_FOCUS) {
                lastFocusCompletedWallMs = now
                if (isBn) "ফোকাস সম্পন্ন!" else "Focus done!"
            } else {
                if (isBn) "টাইমার শেষ!" else "Time's up!"
            }
            messageQueue.enqueue(
                NotchMessageQueue.MessageItem(
                    id = "focus_complete_$now",
                    text = alertText,
                    mood = NotchGloryMood.TASK_COMPLETED,
                    priority = NotchMessageQueue.Priority.CRITICAL,
                    category = NotchMessageQueue.Category.ALERT,
                    requestedDurationMs = NotchBehaviorConfig.DEFAULT_MESSAGE_DISPLAY_MS,
                    enqueuedAtMs = now,
                ),
                nowMs = now,
                activeContextTag = lastActiveContextTag,
            )
            NotchEventBridge.notifyFocusStateChanged(idle)
            focusState = idle
            timerSnap = NotchTimerMath.compute(idle, now)
        }

        val tasks = store.loadTasksSnapshot(now)
        val pendingTasks = tasks.filter { !it.completed }
        val showTimer = cfg.showFocusTimer && timerSnap.active
        val isFocusMode = focusState.mode == NotchFocusState.MODE_FOCUS ||
            focusState.mode == NotchFocusState.MODE_BREAK
        val isBlockVisible = FocentiaBlockerService.isBlockOverlayVisible()
        val nowElapsed = SystemClock.elapsedRealtime()

        // 1. Accumulate screen-on time for persisted Water Reminder (30-40 min randomized) & Long Phone Use
        if (isScreenInteractive) {
            if (lastWaterTickElapsedMs > 0L) {
                val delta = (nowElapsed - lastWaterTickElapsedMs).coerceIn(0L, 2_000L)
                waterScreenOnAccumMs += delta
            }
            lastWaterTickElapsedMs = nowElapsed
            if (nowElapsed - lastWaterPersistElapsedMs >= 15_000L) {
                usageStore.saveWaterScreenOnAccumMs(waterScreenOnAccumMs)
                lastWaterPersistElapsedMs = nowElapsed
            }
            if (nowElapsed - lastGreetingPersistElapsedMs >= 30_000L) {
                store.saveGreetingTrackerState(greetingTracker.exportState())
                lastGreetingPersistElapsedMs = nowElapsed
            }
        }

        // 2. Evaluate Social Time live state from the single shared `SocialUsageEngine` (unchanged logic)
        val socialSettings = usageStore.loadSettings()
        val liveSocial = SocialUsageEngine.tickFromNotch(context, isScreenInteractive)
        if (cachedTodayDateKey != liveSocial.date) {
            cachedTodayDateKey = liveSocial.date
            lastActiveSocialSessionKey = ""
            lastSessionMilestoneFiredMin = 0
            socialMoodState = NotchSocialMoodEngine.MoodState()
            usageChipController.reset()
        }

        val inSocialApp = socialSettings.enabled && liveSocial.isTrackingActive && liveSocial.activePlatform != null
        val activePlat = if (inSocialApp) liveSocial.activePlatform else null
        val activeSessionMin = if (inSocialApp) (liveSocial.activeSessionElapsedMs / 60_000L).toInt() else 0
        val platTodayMinRaw = if (inSocialApp) (liveSocial.activePlatformTodayMs / 60_000L).toInt() else 0
        val todayTotalSocialMinRaw = (liveSocial.totalSocialTimeTodayMs / 60_000L).toInt()
        val fakeMin = if (BuildConfig.DEBUG) debugFakeUsageMinutes else null
        val platTodayMin = fakeMin ?: platTodayMinRaw
        val todayTotalSocialMin = fakeMin ?: todayTotalSocialMinRaw

        val activeContextTag = if (inSocialApp && activePlat != null) "social:$activePlat" else null
        lastActiveContextTag = activeContextTag

        if (!socialSettings.enabled) {
            messageQueue.dropByContextPrefix("social:")
        }

        // Reset session tracker cleanly when leaving social apps
        if (!inSocialApp && lastActiveSocialSessionKey.isNotEmpty()) {
            lastActiveSocialSessionKey = ""
            lastSessionMilestoneFiredMin = 0
        }

        // 3. Enqueue Temporary Usage Chip, Reopen Banner, Break Milestones, Daily Total, Long Use, Water, or Idle Tips
        if (!isBlockVisible && isScreenInteractive) {
            // 3a. Temporary Usage Chip (5-12s on enter, 12s re-entry debounce, periodic re-show)
            val chipTrigger = usageChipController.onTick(
                nowMs = now,
                activePlatform = activePlat,
                platformTodayMinutes = platTodayMin,
                combinedSocialTodayMinutes = todayTotalSocialMin,
                isBn = isBn,
            )
            if (chipTrigger != null) {
                if (chipTrigger.reason == NotchUsageChipController.ChipTrigger.Reason.APP_ENTER &&
                    liveSocial.activePlatformOpensToday >= 2
                ) {
                    val reopenEval = NotchSocialMoodEngine.formatOpenBanner(
                        platform = chipTrigger.platform,
                        openCountToday = liveSocial.activePlatformOpensToday,
                        platformTodayMinutes = platTodayMin,
                        todayTotalOpens = liveSocial.totalOpensToday,
                        isBn = isBn,
                        prevState = socialMoodState,
                    )
                    socialMoodState = reopenEval.nextState
                    val alertText = reopenEval.message ?: chipTrigger.badgeText
                    NotchService.instance?.notifySocialAlertForStatusNotch(alertText)
                    enqueueCentralMessage(
                        id = "reopen_${chipTrigger.platform}_${liveSocial.activePlatformOpensToday}",
                        message = alertText,
                        mood = chipTrigger.mood,
                        durationMs = chipTrigger.displayDurationMs,
                        nowWallMs = now,
                        priority = NotchMessageQueue.Priority.NORMAL,
                        category = NotchMessageQueue.Category.USAGE_CHIP,
                        requiredContextTag = chipTrigger.contextTag,
                        isWater = false,
                    )
                } else {
                    NotchService.instance?.notifySocialAlertForStatusNotch(chipTrigger.badgeText)
                    enqueueCentralMessage(
                        id = "usage_chip_${chipTrigger.platform}_${chipTrigger.reason.name}_$now",
                        message = chipTrigger.badgeText,
                        mood = chipTrigger.mood,
                        durationMs = chipTrigger.displayDurationMs,
                        nowWallMs = now,
                        priority = NotchMessageQueue.Priority.NORMAL,
                        category = NotchMessageQueue.Category.USAGE_CHIP,
                        requiredContextTag = chipTrigger.contextTag,
                        isWater = false,
                    )
                }
            }

            // 3b. Continuous session break milestones & daily total social milestones
            if (inSocialApp && activePlat != null) {
                val sessionKey = "${liveSocial.date}:$activePlat:${liveSocial.activeSessionStartWallMs}:${liveSocial.activePlatformOpensToday}"
                if (sessionKey != lastActiveSocialSessionKey) {
                    lastActiveSocialSessionKey = sessionKey
                    lastSessionMilestoneFiredMin = NotchSocialMoodEngine.nextCrossedSessionMilestone(activeSessionMin, 0)
                } else {
                    val crossedSessionMin = NotchSocialMoodEngine.nextCrossedSessionMilestone(
                        sessionMinutes = activeSessionMin,
                        lastFiredMilestone = lastSessionMilestoneFiredMin,
                    )
                    if (crossedSessionMin > 0) {
                        lastSessionMilestoneFiredMin = crossedSessionMin
                        val breakEval = NotchSocialMoodEngine.buildSessionBreakEvaluation(
                            platform = activePlat,
                            milestoneMinutes = crossedSessionMin,
                            platformTodayMinutes = platTodayMin,
                            todayTotalSocialMinutes = todayTotalSocialMin,
                            todayTotalOpens = liveSocial.totalOpensToday,
                            isBn = isBn,
                            prevState = socialMoodState,
                        )
                        socialMoodState = breakEval.nextState
                        val usageMood = usageChipController.resolveUsageMood(platTodayMin, todayTotalSocialMin)
                        enqueueCentralMessage(
                            id = "session_break_${activePlat}_$crossedSessionMin",
                            message = breakEval.message,
                            mood = if (usageMood != NotchGloryMood.IDLE) usageMood else breakEval.mood,
                            durationMs = breakEval.displayDurationMs,
                            nowWallMs = now,
                            priority = NotchMessageQueue.Priority.HIGH,
                            category = NotchMessageQueue.Category.WARNING,
                            requiredContextTag = activeContextTag,
                            isWater = false,
                        )
                    } else {
                        val crossedDaily = NotchSocialMoodEngine.DAILY_TOTAL_MILESTONES_MIN.lastOrNull { m ->
                            todayTotalSocialMin >= m && !usageStore.hasNotifiedDailyTotalMilestone(liveSocial.date, m)
                        }
                        if (crossedDaily != null) {
                            usageStore.markDailyTotalMilestoneNotified(liveSocial.date, crossedDaily)
                            val dailyEval = NotchSocialMoodEngine.buildDailyTotalEvaluation(
                                milestoneMinutes = crossedDaily,
                                todayTotalOpens = liveSocial.totalOpensToday,
                                isBn = isBn,
                                prevState = socialMoodState,
                            )
                            socialMoodState = dailyEval.nextState
                            val usageMood = usageChipController.resolveUsageMood(platTodayMin, todayTotalSocialMin)
                            enqueueCentralMessage(
                                id = "daily_total_${liveSocial.date}_$crossedDaily",
                                message = dailyEval.message,
                                mood = if (usageMood != NotchGloryMood.IDLE) usageMood else dailyEval.mood,
                                durationMs = dailyEval.displayDurationMs,
                                nowWallMs = now,
                                priority = NotchMessageQueue.Priority.HIGH,
                                category = NotchMessageQueue.Category.WARNING,
                                requiredContextTag = null,
                                isWater = false,
                            )
                        }
                    }
                }
            }

            // 3c. Caring Long Phone Use & Per-App Social check-in (30-45m first, growing jitter gaps, 1/hr cap)
            val longUseMsg = greetingTracker.onScreenOnTick(
                nowWallMs = now,
                isBn = isBn,
                isFocusOrTimerActive = showTimer && isFocusMode,
                isBlockScreenVisible = isBlockVisible,
                activeSocialPlatform = activePlat,
            )
            if (longUseMsg != null) {
                store.saveGreetingTrackerState(greetingTracker.exportState())
                enqueueCentralMessage(
                    id = longUseMsg.id,
                    message = longUseMsg.text,
                    mood = longUseMsg.mood,
                    durationMs = NotchBehaviorConfig.DEFAULT_MESSAGE_DISPLAY_MS,
                    nowWallMs = now,
                    priority = longUseMsg.priority,
                    category = longUseMsg.category,
                    requiredContextTag = if (activePlat != null) activeContextTag else null,
                    isWater = false,
                )
            }

            // 3d. Water Reminder (randomized 30-40 min screen-on interval, persisted across restarts)
            if (NotchSocialMoodEngine.shouldShowWaterReminder(
                    screenOnAccumMs = waterScreenOnAccumMs,
                    nowWallMs = now,
                    lastAnyMessageWallMs = messageQueue.lastMessageShownAtMs(),
                    isFocusOrTimerActive = showTimer && isFocusMode,
                    isBlockScreenVisible = isBlockVisible,
                    isScreenOn = isScreenInteractive,
                    waterEnabled = socialSettings.waterReminderEnabled,
                    targetIntervalMs = waterTargetIntervalMs,
                )
            ) {
                waterScreenOnAccumMs = 0L
                waterTargetIntervalMs = NotchSocialMoodEngine.nextRandomWaterIntervalMs(rng)
                usageStore.saveWaterScreenOnAccumMs(0L)
                usageStore.saveLastWaterShownWallMs(now)
                val waterEval = NotchSocialMoodEngine.buildWaterReminderEvaluation(isBn = isBn, prevState = socialMoodState)
                socialMoodState = waterEval.nextState
                enqueueCentralMessage(
                    id = "water_$now",
                    message = waterEval.message,
                    mood = waterEval.mood,
                    durationMs = waterEval.displayDurationMs,
                    nowWallMs = now,
                    priority = NotchMessageQueue.Priority.NORMAL,
                    category = NotchMessageQueue.Category.WATER,
                    requiredContextTag = null,
                    isWater = true,
                )
            }

            // 3e. Glory Side-Text Conversation (1m first after idle, then 2-3m, per-day non-repeating)
            val sideText = sideTextEngine.tick(
                nowWallMs = now,
                isScreenOn = isScreenInteractive,
                isInSocialApp = inSocialApp,
                isFocusOrTimerActive = showTimer || isFocusMode,
                isBlockScreenVisible = isBlockVisible,
                hasActiveOrPendingMessage = messageQueue.hasActiveOrPending(),
                notchTipsEnabled = socialSettings.notchTipsEnabled,
                tasksToday = tasks,
                isBn = isBn,
            )
            if (sideText != null) {
                store.saveSideTextState(sideTextEngine.exportState())
                enqueueCentralMessage(
                    id = "side_${sideText.key}_$now",
                    message = sideText.text,
                    mood = sideText.mood,
                    durationMs = NotchBehaviorConfig.DEFAULT_MESSAGE_DISPLAY_MS,
                    nowWallMs = now,
                    priority = NotchMessageQueue.Priority.LOW,
                    category = NotchMessageQueue.Category.TIP,
                    requiredContextTag = null,
                    isWater = false,
                )
            }
        }

        // 4. Advance Central Message Queue (enforces min 5s hold, no overlap, stale-drop, priority)
        val activeDisplay = if (isBlockVisible) {
            null
        } else {
            messageQueue.tick(now, activeContextTag)
        }
        val hasActiveMessage = activeDisplay != null
        val isCriticalAlert = activeDisplay?.item?.category == NotchMessageQueue.Category.ALERT

        glory.visibility = if (cfg.showGlory) View.VISIBLE else View.GONE
        glory.setFocusRing(
            show = cfg.showGlory && showTimer && isFocusMode && timerSnap.isCountdown,
            progressFraction = timerSnap.progressFraction
        )

        // Smooth "looking at you" downward gaze: tracked social app OR in-app scrolling/typing
        when {
            inSocialApp -> glory.setExternalGazeHint(NotchBehaviorConfig.GAZE_DOWN_SOCIAL_Y, isSocialPassive = true)
            inAppGazeDown -> glory.setExternalGazeHint(NotchBehaviorConfig.GAZE_DOWN_IN_APP_Y, isSocialPassive = false)
            else -> glory.setExternalGazeHint(0f, isSocialPassive = false)
        }

        val isSideMode = cfg.placementMode == NotchConfig.PLACEMENT_SIDE

        // Collapsed text: critical alert -> queued message/chip -> running focus/timer -> EMPTY
        // IMPORTANT: assign rightText.text BEFORE calling updatePillTextPresence() so
        // applyThemeAndPillSize() sees non-empty text and expands the Side Pill instead of
        // locking it to a collapsed circular ball.
        val formattedTimer = if (showTimer) {
            val timeMs = if (timerSnap.isCountdown) timerSnap.remainingMs else timerSnap.elapsedMs
            NotchTimerMath.formatCompactTime(timeMs, roundUpSeconds = timerSnap.isCountdown, isBn = isBn)
        } else {
            ""
        }
        val aiSnap = store.loadAiSnapshot()
        val aiBgText = if (!isExpanded && !isCriticalAlert && !isBlockVisible) {
            when {
                aiSnap.isThinking || aiSnap.isTyping ->
                    aiSnap.statusText.ifBlank { if (isBn) "ভাবছি…" else "Thinking…" }
                aiSnap.doneReady ->
                    if (isBn) "তোমার উত্তর তৈরি" else "Your answer is ready"
                aiSnap.errorText.isNotBlank() && !showTimer ->
                    if (isBn) "ব্যর্থ • আবার চেষ্টা করো" else "Failed • Retry"
                else -> ""
            }
        } else ""

        val baseRightText = NotchSocialMoodEngine.resolveCollapsedOverlayText(
            isDraggingSide = isDraggingSide,
            isCriticalAlert = isCriticalAlert,
            activeMessageText = activeDisplay?.item?.text,
            showTimer = showTimer,
            timerText = formattedTimer,
        )
        val nextRightText = if (aiBgText.isNotEmpty() && !isDraggingSide && !isCriticalAlert) {
            aiBgText
        } else {
            baseRightText
        }

        val textChanged = rightText.text?.toString() != nextRightText
        if (textChanged) {
            rightText.text = nextRightText
            if (nextRightText.isNotEmpty() && hasActiveMessage && !NotchGloryView.areSystemAnimationsDisabled(context)) {
                rightText.animate().cancel()
                rightText.alpha = 0f
                rightText.animate()
                    .alpha(1f)
                    .setDuration(250L)
                    .setInterpolator(AccelerateDecelerateInterpolator())
                    .start()
            }
        }

        val hasTextNow = nextRightText.isNotEmpty()
        if (hasTextNow != lastPillHadText) {
            lastPillHadText = hasTextNow
            updatePillTextPresence(cfg, hasTextNow)
        }

        // Centralized Glory face reaction mapping (reverts softly to Focus/Sleepy/Idle when message ends)
        val hasOverdue = tasks.any { NotchTimerMath.isTaskOverdue(it, now) }
        val isRecentComplete = (now - store.getLastTaskCompletionBounceMs()) in 0L..3500L
        val nextMood = NotchSocialMoodEngine.resolveDisplayMood(
            isCriticalAlert = isCriticalAlert,
            isRecentComplete = isRecentComplete,
            activeCategory = activeDisplay?.item?.category,
            activeMessageMood = activeDisplay?.item?.mood,
            showTimer = showTimer,
            isFocusMode = isFocusMode,
            isLateNight = NotchTimerMath.isLateNight(now),
            hasOverdue = hasOverdue,
        )
        glory.setMood(nextMood)

        val hasAiWake = !isExpanded && (aiBgText.isNotEmpty())
        if (isSideMode) {
            if (hasActiveMessage || isCriticalAlert || hasTextNow || hasAiWake) {
                wakeSideNotchFromFade(cfg)
            } else {
                val shouldFade = NotchSideGeometry.shouldEnterIdleFade(
                    placementMode = cfg.placementMode,
                    isExpanded = isExpanded,
                    isDragging = isDraggingSide,
                    hasActiveMessage = hasActiveMessage || isCriticalAlert,
                    isScreenInteractive = isScreenInteractive,
                    nowMs = now,
                    lastInteractionMs = lastSideInteractionMs,
                )
                if (shouldFade && !isSideFaded) {
                    enterSideIdleFade()
                }
            }
        } else if (isSideFaded) {
            wakeSideNotchFromFade(cfg)
        }

        if (!isExpanded) {
            val missingNotifications = !NotchPermissionsHelper.hasNotificationsPermission(context)
            if (missingNotifications) {
                promptLine.text = if (isBn) {
                    "অনুমতি বাকি — সেটিংস খুলতে ট্যাপ করো"
                } else {
                    "Permission needed — tap for settings"
                }
                promptLine.visibility = View.VISIBLE
            } else {
                promptLine.visibility = View.GONE
            }
        } else {
            promptLine.visibility = View.GONE
            if (!isAddPopupOpen) {
                renderExpandedTabContent(forceRebuild = false)
            }
        }
    }

    /**
     * Enqueues a short, friendly Glory notch message for an Always Block 5-minute pass
     * (pass start countdown, 2m/1m warnings, and polite goodbye) using the existing queue.
     * Does not modify Side Notch layout or notch settings.
     */
    fun showTempPassNotice(
        id: String,
        message: String,
        mood: NotchGloryMood = NotchGloryMood.CARING,
        category: NotchMessageQueue.Category = NotchMessageQueue.Category.WARNING,
        durationMs: Long = 5000L,
    ) {
        val nowWallMs = System.currentTimeMillis()
        enqueueCentralMessage(
            id = id,
            message = message,
            mood = mood,
            durationMs = durationMs,
            nowWallMs = nowWallMs,
            priority = NotchMessageQueue.Priority.HIGH,
            category = category,
            requiredContextTag = null,
            isWater = false,
        )
    }

    private fun enqueueCentralMessage(
        id: String,
        message: String?,
        mood: NotchGloryMood,
        durationMs: Long,
        nowWallMs: Long,
        priority: NotchMessageQueue.Priority,
        category: NotchMessageQueue.Category,
        requiredContextTag: String?,
        isWater: Boolean,
    ) {
        if (message.isNullOrBlank()) return
        messageQueue.enqueue(
            NotchMessageQueue.MessageItem(
                id = id,
                text = message,
                mood = mood,
                priority = priority,
                category = category,
                requestedDurationMs = durationMs,
                enqueuedAtMs = nowWallMs,
                requiredContextTag = requiredContextTag,
                isWater = isWater,
            ),
            nowMs = nowWallMs,
            activeContextTag = lastActiveContextTag,
        )
    }

    private fun updatePillTextPresence(cfg: NotchConfig, hasText: Boolean) {
        val rightText = pillRightText ?: return
        rightText.visibility = if (hasText) View.VISIBLE else View.GONE
        applyThemeAndPillSize(cfg, force = true)
        updateWindowPosition(cfg)
        if (!hasText && cfg.placementMode == NotchConfig.PLACEMENT_SIDE) {
            lastSideInteractionMs = System.currentTimeMillis()
        }
    }

    private fun enterSideIdleFade() {
        val pill = pillContainer ?: return
        isSideFaded = true
        gloryView?.setRestingMode(true)
        if (NotchGloryView.areSystemAnimationsDisabled(context)) {
            pill.alpha = NotchSideGeometry.RESTING_ALPHA
            return
        }
        pill.animate().cancel()
        pill.animate()
            .alpha(NotchSideGeometry.RESTING_ALPHA)
            .setDuration(NotchSideGeometry.ANIM_DURATION_MS)
            .setInterpolator(AccelerateDecelerateInterpolator())
            .start()
    }

    private fun wakeSideNotchFromFade(cfg: NotchConfig) {
        lastSideInteractionMs = System.currentTimeMillis()
        val pill = pillContainer ?: return
        val wasFaded = isSideFaded
        isSideFaded = false
        gloryView?.setRestingMode(false)
        if (!wasFaded && pill.alpha >= 0.99f) return
        if (NotchGloryView.areSystemAnimationsDisabled(context)) {
            pill.alpha = 1f
            return
        }
        pill.animate().cancel()
        pill.animate()
            .alpha(1f)
            .setDuration(250L)
            .setInterpolator(AccelerateDecelerateInterpolator())
            .start()
    }

    private fun readCameraCutoutSpec(): NotchSideGeometry.CameraCutoutSpec {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && wm != null) {
            try {
                val rect = wm.currentWindowMetrics.windowInsets.displayCutout?.boundingRectTop
                if (rect != null && !rect.isEmpty) {
                    return NotchSideGeometry.CameraCutoutSpec(
                        hasCutout = true,
                        leftPx = rect.left,
                        topPx = rect.top,
                        rightPx = rect.right,
                        bottomPx = rect.bottom,
                    )
                }
            } catch (_: Throwable) {
            }
        }
        return NotchSideGeometry.CameraCutoutSpec(false, 0, 0, 0, 0)
    }

    private fun computeStatusBarTopPx(): Int {
        var statusTop = 0
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && wm != null) {
            try {
                statusTop = wm.currentWindowMetrics.windowInsets
                    .getInsetsIgnoringVisibility(WindowInsets.Type.statusBars()).top
            } catch (_: Throwable) {
            }
        }
        if (statusTop <= 0) {
            val resId = context.resources.getIdentifier("status_bar_height", "dimen", "android")
            statusTop = if (resId > 0) context.resources.getDimensionPixelSize(resId) else dp(28)
        }
        return statusTop
    }

    private fun computeTopPlacement(cfg: NotchConfig): NotchSideGeometry.TopNotchPlacement {
        val dm = context.resources.displayMetrics
        return NotchSideGeometry.computeTopNotchPlacement(
            sizeDp = cfg.sizeScale,
            density = dm.density,
            statusBarTopPx = computeStatusBarTopPx(),
            cutout = readCameraCutoutSpec(),
            screenWidthPx = dm.widthPixels,
        )
    }

    private fun computeExpandedTopPanelY(): Int {
        val cutout = readCameraCutoutSpec()
        val safeTop = maxOf(computeStatusBarTopPx(), if (cutout.hasCutout) cutout.bottomPx else 0)
        return safeTop + dp(8)
    }

    private fun computeSafeBallRect(ballSizePx: Int): NotchSideGeometry.SafeRect {
        val dm = context.resources.displayMetrics
        val statusTop = computeStatusBarTopPx()
        val cutout = readCameraCutoutSpec()
        val cutoutTop = if (cutout.hasCutout) cutout.bottomPx else 0
        var navBottom = 0
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && wm != null) {
            try {
                navBottom = wm.currentWindowMetrics.windowInsets
                    .getInsetsIgnoringVisibility(WindowInsets.Type.navigationBars()).bottom
            } catch (_: Throwable) {
            }
        }
        if (navBottom <= 0) {
            val resId = context.resources.getIdentifier("navigation_bar_height", "dimen", "android")
            navBottom = if (resId > 0) context.resources.getDimensionPixelSize(resId) else dp(24)
        }
        return NotchSideGeometry.computeSafeBallRect(
            screenWidthPx = dm.widthPixels,
            screenHeightPx = dm.heightPixels,
            statusBarTopPx = statusTop,
            cutoutTopPx = cutoutTop,
            navBarBottomPx = navBottom,
            ballSizePx = ballSizePx,
            edgeMarginPx = dp(NotchSideGeometry.EDGE_MARGIN_DP),
        )
    }

    private fun snapSideBallToEdge(cfg: NotchConfig) {
        val p = layoutParams ?: return
        val root = rootFrame ?: return
        val ballPx = dp(NotchSideGeometry.ballDiameterDp(cfg.sizeScale))
        val safe = computeSafeBallRect(ballPx)
        val snap = NotchSideGeometry.resolveSnapEdge(p.x, p.y, safe)

        var finished = false
        val finishSnap = {
            if (!finished) {
                finished = true
                val updatedCfg = cfg.copy(
                    ballEdge = snap.edge,
                    ballOffsetPercent = snap.offsetPercent,
                )
                store.saveConfig(updatedCfg)
                applyCollapsedWindowPosition(updatedCfg, p)
                try {
                    wm?.updateViewLayout(root, p)
                } catch (_: Throwable) {
                }
                applyThemeAndPillSize(updatedCfg, force = true)
                lastSideInteractionMs = System.currentTimeMillis()
            }
        }

        if (NotchGloryView.areSystemAnimationsDisabled(context)) {
            finishSnap()
            return
        }

        val startX = p.x
        val startY = p.y
        snapAnimator?.cancel()
        snapAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = NotchSideGeometry.ANIM_DURATION_MS
            interpolator = AccelerateDecelerateInterpolator()
            addUpdateListener { anim ->
                val f = anim.animatedValue as Float
                p.x = (startX + (snap.targetX - startX) * f).roundToInt()
                p.y = (startY + (snap.targetY - startY) * f).roundToInt()
                try {
                    wm?.updateViewLayout(root, p)
                } catch (_: Throwable) {
                }
            }
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    finishSnap()
                }
            })
            start()
        }
    }

    private fun openFocentiaApp() {
        try {
            val intent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
            context.startActivity(intent)
        } catch (_: Throwable) {
        }
    }

    private fun openRouteInApp(route: String) {
        store.setPendingRoute(route)
        NotchEventBridge.notifyRouteRequested(route)
        try {
            val intent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                putExtra("notch_route", route)
            }
            context.startActivity(intent)
        } catch (_: Throwable) {
        }
    }

    private fun ensureWaveWebView(isDark: Boolean): WebView {
        val mode = if (isDark) "dark" else "light"
        aiWaveWebView?.let { existing ->
            if (lastWaveThemeMode != mode) {
                lastWaveThemeMode = mode
                existing.evaluateJavascript(
                    "window.SilkWaveAPI&&window.SilkWaveAPI.setTheme('$mode');",
                    null,
                )
            }
            existing.evaluateJavascript(
                "window.SilkWaveAPI&&window.SilkWaveAPI.resume();",
                null,
            )
            return existing
        }
        lastWaveThemeMode = mode
        val wv = WebView(context).apply {
            setBackgroundColor(Color.TRANSPARENT)
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            isClickable = false
            isFocusable = false
            setOnTouchListener { _, _ -> false }
            settings.javaScriptEnabled = true
            settings.allowFileAccess = true
            settings.domStorageEnabled = false
            settings.mediaPlaybackRequiresUserGesture = true
            loadUrl("file:///android_asset/notch_wave.html?theme=$mode")
        }
        aiWaveWebView = wv
        return wv
    }

    private fun pauseWaveWebView() {
        try {
            aiWaveWebView?.evaluateJavascript(
                "window.SilkWaveAPI&&window.SilkWaveAPI.setVoiceLevel(0);window.SilkWaveAPI&&window.SilkWaveAPI.pause();",
                null,
            )
        } catch (_: Throwable) {
        }
    }

    private fun destroyWaveWebView() {
        val wv = aiWaveWebView ?: return
        aiWaveWebView = null
        lastWaveThemeMode = null
        try {
            wv.evaluateJavascript("window.SilkWaveAPI&&window.SilkWaveAPI.pause();", null)
            (wv.parent as? android.view.ViewGroup)?.removeView(wv)
            wv.destroy()
        } catch (_: Throwable) {
        }
    }

    private fun showNotchInlineNotice(msg: String, durationMs: Long = 3000L) {
        aiInlineNoticeClearTask?.let { mainHandler.removeCallbacks(it) }
        aiInlineNotice = msg
        val task = Runnable {
            aiInlineNotice = null
            if (isExpanded && activeTab == NotchTab.GLORY_AI) {
                renderExpandedTabContent(forceRebuild = true)
            }
        }
        aiInlineNoticeClearTask = task
        mainHandler.postDelayed(task, durationMs)
        if (isExpanded && activeTab == NotchTab.GLORY_AI) {
            renderExpandedTabContent(forceRebuild = true)
        }
    }

    fun openGloryAiPanelFromStatusNotch() {
        mainHandler.post {
            try {
                if (!isExpanded) {
                    showOrUpdate(previewMode = false)
                    expandPanel(NotchTab.GLORY_AI)
                } else {
                    activeTab = NotchTab.GLORY_AI
                    renderExpandedTabContent(forceRebuild = true)
                }
            } catch (_: Throwable) {
            }
        }
    }

    fun stopVoiceForOwnerSwitch() {
        try {
            aiVoiceEngine.stopVoice()
        } catch (_: Throwable) {
        }
        try {
            aiWaveWebView?.evaluateJavascript("window.SilkWaveAPI&&window.SilkWaveAPI.setVoiceLevel(0);window.SilkWaveAPI&&window.SilkWaveAPI.pause();", null)
        } catch (_: Throwable) {
        }
    }

    private fun sendAiPromptWithOptionalScreen(
        prompt: String,
        source: String = "notch",
        clientMessageId: String = java.util.UUID.randomUUID().toString(),
    ) {
        val isBn = store.loadConfig().language == "bn"
        val convId = store.loadAiSnapshot().sessionId
        val marked = NotchScreenShareManager.consumePendingMarkedBase64()
        if (!marked.isNullOrBlank()) {
            readingMarkedClearTask?.let { mainHandler.removeCallbacks(it) }
            readingMarkedClearTask = null
            isReadingMarkedScreen = false
            aiInlineNoticeClearTask?.let { mainHandler.removeCallbacks(it) }
            aiInlineNoticeClearTask = null
            aiInlineNotice = null
            Log.i("FocentiaVision", "Attached screen frame bytes=${marked.length} source=pencil")
            NotchJobManager.sendMessage(
                context = context,
                store = store,
                conversationId = convId,
                clientMessageId = clientMessageId,
                text = prompt,
                source = "pencil",
                imageBase64 = marked,
                imageMime = "image/jpeg",
            )
            return
        }
        if (!NotchScreenShareManager.isSharing) {
            NotchJobManager.sendMessage(
                context = context,
                store = store,
                conversationId = convId,
                clientMessageId = clientMessageId,
                text = prompt,
                source = source,
            )
            return
        }
        NotchScreenShareManager.captureSingleFrameAsync(
            beforeCaptureHideNotch = { rootFrame?.visibility = View.INVISIBLE },
            afterCaptureShowNotch = { rootFrame?.visibility = View.VISIBLE },
        ) { res ->
            when (res) {
                is NotchScreenShareManager.CaptureResult.Ok -> {
                    val b64 = NotchScreenShareManager.encodeBitmapToBase64Jpeg(
                        res.bitmap,
                        maxSide = 1600,
                        quality = 84,
                    )
                    res.bitmap.recycle()
                    if (b64.isNotBlank()) {
                        Log.i("FocentiaVision", "Attached screen frame bytes=${b64.length} source=$source")
                        NotchJobManager.sendMessage(
                            context = context,
                            store = store,
                            conversationId = convId,
                            clientMessageId = clientMessageId,
                            text = prompt,
                            source = source,
                            imageBase64 = b64,
                            imageMime = "image/jpeg",
                        )
                    } else {
                        aiVoiceEngine.onAiBusyStateChanged(false)
                        showNotchInlineNotice(
                            if (isBn) "স্ক্রিন ফ্রেম পড়া যায়নি — আরেকবার স্ক্রিন শেয়ার চালু করে প্রশ্ন করো"
                            else "Could not read screen frame — please tap screen share again."
                        )
                    }
                }
                NotchScreenShareManager.CaptureResult.DiaryBlocked -> {
                    aiVoiceEngine.onAiBusyStateChanged(false)
                    showNotchInlineNotice(
                        if (isBn) "ডায়েরি ব্যক্তিগত — এটি স্ক্রিন শেয়ারে পাঠানো যাবে না।" else "Diary is private and cannot be shared."
                    )
                }
                NotchScreenShareManager.CaptureResult.BlackDrmScreen -> {
                    aiVoiceEngine.onAiBusyStateChanged(false)
                    showNotchInlineNotice(
                        if (isBn) "এই অ্যাপটি স্ক্রিন সুরক্ষিত রেখেছে, তাই দেখা যাচ্ছে না।" else "This app protects its screen, so it cannot be shared."
                    )
                }
                NotchScreenShareManager.CaptureResult.NotSharing -> {
                    NotchJobManager.sendMessage(
                        context = context,
                        store = store,
                        conversationId = convId,
                        clientMessageId = clientMessageId,
                        text = prompt,
                        source = source,
                    )
                }
                NotchScreenShareManager.CaptureResult.Failed -> {
                    aiVoiceEngine.onAiBusyStateChanged(false)
                    showNotchInlineNotice(
                        if (isBn) "স্ক্রিন ফ্রেম পড়া যায়নি — আরেকবার স্ক্রিন শেয়ার চালু করে প্রশ্ন করো"
                        else "Could not read screen frame — please tap screen share again."
                    )
                }
            }
        }
    }

    private fun syncFloatingPencilButton() {
        if (!NotchScreenShareManager.isSharing) {
            removeFloatingPencilButton()
            return
        }
        if (floatingPencilView != null) return
        val cfg = store.loadConfig()
        val effectiveTheme = NotchTheme.resolveEffectiveThemeMode(cfg.appearanceMode, cfg.themeMode)
        val palette = NotchTheme.resolve(effectiveTheme, cfg.accentHex)
        val isBn = cfg.language == "bn"
        val primaryClr = if (palette.isDark) Color.parseColor("#3A67B0") else Color.parseColor("#223A5E")
        // E3: 44dp, radius 14dp, primary fill, 22dp white icon, 12dp from right edge, draggable vertically
        val sz = dp(44)
        val lp = WindowManager.LayoutParams(
            sz,
            sz,
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            } else {
                @Suppress("DEPRECATION")
                WindowManager.LayoutParams.TYPE_PHONE
            },
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.END or Gravity.TOP
            x = dp(12)
            y = (context.resources.displayMetrics.heightPixels * 0.45f).roundToInt()
        }

        val btn = FrameLayout(context).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = dp(14).toFloat()
                setColor(primaryClr)
            }
            elevation = dp(8).toFloat()
            isClickable = true
            addView(NotchIconView(context, NotchIconKind.PENCIL).apply {
                setTint(Color.WHITE)
                layoutParams = FrameLayout.LayoutParams(dp(22), dp(22), Gravity.CENTER)
            })
            var downRawY = 0f
            var startY = 0
            var moved = false
            setOnTouchListener { v, ev ->
                when (ev.actionMasked) {
                    MotionEvent.ACTION_DOWN -> {
                        downRawY = ev.rawY
                        startY = lp.y
                        moved = false
                        v.animate().scaleX(0.96f).scaleY(0.96f).setDuration(120L).start()
                        true
                    }
                    MotionEvent.ACTION_MOVE -> {
                        val dy = (ev.rawY - downRawY).roundToInt()
                        if (kotlin.math.abs(dy) > dp(6)) {
                            moved = true
                            val maxH = (context.resources.displayMetrics.heightPixels - sz - dp(24)).coerceAtLeast(dp(100))
                            lp.y = (startY + dy).coerceIn(dp(64), maxH)
                            try {
                                wm?.updateViewLayout(v, lp)
                            } catch (_: Throwable) {
                            }
                        }
                        true
                    }
                    MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                        v.animate().scaleX(1f).scaleY(1f).setDuration(120L).start()
                        if (!moved && ev.actionMasked == MotionEvent.ACTION_UP) {
                            handleNotchPencilTap(palette, isBn)
                        }
                        true
                    }
                    else -> false
                }
            }
        }
        try {
            wm?.addView(btn, lp)
            floatingPencilView = btn
        } catch (_: Throwable) {
            floatingPencilView = null
        }
    }

    private fun removeFloatingPencilButton() {
        val v = floatingPencilView ?: return
        floatingPencilView = null
        try {
            wm?.removeView(v)
        } catch (_: Throwable) {
        }
    }

    private fun handleNotchPencilTap(palette: NotchPalette, isBn: Boolean) {
        if (!NotchScreenShareManager.isSharing) {
            showNotchInlineNotice(
                if (isBn) "আগে স্ক্রিন শেয়ার চালু করো" else "Turn on screen share first"
            )
            return
        }
        // E2/E3: Transparent drawing overlay over live screen — zero double status bar or shift!
        rootFrame?.visibility = View.GONE
        floatingPencilView?.visibility = View.GONE
        val drawOverlay = NotchDrawOverlay(
            context = context,
            palette = palette,
            isBn = isBn,
            onRequestCaptureFrame = { hideForCapture, onCaptured ->
                hideForCapture()
                NotchScreenShareManager.captureSingleFrameAsync(
                    beforeCaptureHideNotch = {
                        rootFrame?.visibility = View.INVISIBLE
                        floatingPencilView?.visibility = View.INVISIBLE
                    },
                    afterCaptureShowNotch = {},
                ) { res ->
                    when (res) {
                        is NotchScreenShareManager.CaptureResult.Ok -> onCaptured(res.bitmap)
                        is NotchScreenShareManager.CaptureResult.DiaryBlocked -> {
                            onCaptured(null)
                            showNotchInlineNotice(
                                if (isBn) "ডায়েরি ব্যক্তিগত — এটি আঁকার জন্য নেওয়া যাবে না।" else "Diary is private and cannot be captured."
                            )
                        }
                        is NotchScreenShareManager.CaptureResult.BlackDrmScreen -> {
                            onCaptured(null)
                            showNotchInlineNotice(
                                if (isBn) "এই অ্যাপটি স্ক্রিন সুরক্ষিত রেখেছে।" else "This app protects its screen."
                            )
                        }
                        else -> {
                            onCaptured(null)
                            showNotchInlineNotice(
                                if (isBn) "স্ক্রিন পড়া যায়নি, আবার চেষ্টা করো।" else "Could not capture screen frame."
                            )
                        }
                    }
                }
            },
            onDoneMarked = { markedBmp ->
                val b64 = NotchScreenShareManager.encodeBitmapToBase64Jpeg(markedBmp)
                markedBmp.recycle()
                NotchScreenShareManager.pendingMarkedBase64 = b64
                aiDrawOverlay = null
                rootFrame?.visibility = View.VISIBLE
                floatingPencilView?.visibility = View.VISIBLE

                val spoken = aiVoiceEngine.liveTranscript.trim()
                val snap = store.loadAiSnapshot()
                val spokenAlreadySubmitted = spoken.isNotBlank() &&
                    snap.messages.lastOrNull { it.role == "user" }?.content?.trim() == spoken
                if (spoken.isNotBlank() && !spokenAlreadySubmitted &&
                    aiVoiceEngine.voiceState != NotchVoiceEngine.VoiceState.LISTENING
                ) {
                    sendAiPromptWithOptionalScreen(spoken, source = "pencil")
                } else {
                    readingMarkedClearTask?.let { mainHandler.removeCallbacks(it) }
                    isReadingMarkedScreen = true
                    showNotchInlineNotice(
                        if (isBn) "তোমার ছবি যুক্ত হয়েছে" else "Your picture was submitted",
                        durationMs = 6000L,
                    )
                    if (!aiVoiceEngine.isManuallyPaused &&
                        (aiVoiceEngine.isMicPaused || aiVoiceEngine.voiceState != NotchVoiceEngine.VoiceState.LISTENING)
                    ) {
                        aiVoiceEngine.startVoice(
                            isNewConversation = true,
                            continuousAutoMic = NotchScreenShareManager.isSharing,
                        )
                    }
                    val transitionTask = Runnable {
                        readingMarkedClearTask = null
                        if (isReadingMarkedScreen) {
                            isReadingMarkedScreen = false
                            if (isExpanded && activeTab == NotchTab.GLORY_AI) {
                                renderExpandedTabContent(forceRebuild = false)
                            }
                        }
                    }
                    readingMarkedClearTask = transitionTask
                    mainHandler.postDelayed(transitionTask, 450L)
                }
                renderExpandedTabContent(forceRebuild = true)
            },
            onCancel = {
                aiDrawOverlay = null
                rootFrame?.visibility = View.VISIBLE
                floatingPencilView?.visibility = View.VISIBLE
            },
        )
        aiDrawOverlay = drawOverlay
        drawOverlay.show()
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            context.resources.displayMetrics
        ).roundToInt()

    companion object {
        // Fixed original Glory character accents so Light/Dark UI theme changes never alter Glory's ring, badge, or props.
        private val GLORY_FACE_ACCENT = Color.parseColor("#5B8DEF")
        private val GLORY_CHECK_ACCENT = Color.parseColor("#3B82F6")
    }
}
