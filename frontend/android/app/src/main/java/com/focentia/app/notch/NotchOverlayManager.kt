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
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowInsets
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.view.animation.OvershootInterpolator
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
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

    private var rootFrame: FrameLayout? = null
    private var sideCollapsedRow: LinearLayout? = null
    private var pillContainer: LinearLayout? = null
    private var gloryView: NotchGloryView? = null
    private var pillRightText: TextView? = null
    private var sideBubbleView: TextView? = null
    private var promptLineView: TextView? = null

    private var expandedPanel: FrameLayout? = null
    private var expandedInnerRow: LinearLayout? = null
    private var railContainer: LinearLayout? = null
    private var rightColContainer: LinearLayout? = null
    private var sideRailGloryBtn: FrameLayout? = null
    private var sideRailGloryView: NotchGloryView? = null
    private var railHomeBtn: FrameLayout? = null
    private var railFocusBtn: FrameLayout? = null
    private var railTimerBtn: FrameLayout? = null
    private var railHomeIcon: NotchIconView? = null
    private var railFocusIcon: NotchIconView? = null
    private var railTimerIcon: NotchIconView? = null

    private var openAppBtn: FrameLayout? = null
    private var openAppIcon: NotchIconView? = null
    private var headerTitleView: TextView? = null
    private var rightContentContainer: FrameLayout? = null
    private var addTaskPopupContainer: FrameLayout? = null

    // Dynamic live views
    private var homeClockTv: TextView? = null
    private var homePeriodTv: TextView? = null
    private var homeDateTv: TextView? = null
    private var homeRunningTimeTv: TextView? = null
    private var focusRingView: NotchFocusRingView? = null
    private var timerDigitsView: NotchRollingDigitsView? = null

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

    // Side Notch drag, snap & auto-fade state
    private var isDraggingSide: Boolean = false
    private var isSideFaded: Boolean = false
    private var lastSideInteractionMs: Long = System.currentTimeMillis()
    private var lastBubbleText: String = ""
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
        if (isLandscapeOrFullscreen) {
            closeAddTaskPopup()
            isExpanded = false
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
        lastBubbleText = ""
        lastRenderedTabKey = ""
        lastAppliedThemeSig = ""
        val view = rootFrame
        rootFrame = null
        sideCollapsedRow = null
        pillContainer = null
        gloryView = null
        pillRightText = null
        sideBubbleView = null
        promptLineView = null
        expandedPanel = null
        expandedInnerRow = null
        railContainer = null
        rightColContainer = null
        sideRailGloryBtn = null
        sideRailGloryView = null
        railHomeBtn = null
        railFocusBtn = null
        railTimerBtn = null
        railHomeIcon = null
        railFocusIcon = null
        railTimerIcon = null
        openAppBtn = null
        openAppIcon = null
        headerTitleView = null
        rightContentContainer = null
        addTaskPopupContainer = null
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
        val topHighlight = GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(
                if (isDark) Color.argb(26, 255, 255, 255) else Color.argb(120, 255, 255, 255),
                Color.TRANSPARENT,
                glowColor and 0x22FFFFFF
            )
        ).apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = cornerRadiusPx
        }
        return LayerDrawable(arrayOf(base, topHighlight))
    }

    private fun createAndAttachWindow(cfg: NotchConfig) {
        val windowManager = wm ?: return
        val palette = NotchTheme.resolveForConfig(cfg)

        val root = object : FrameLayout(context) {
            override fun onTouchEvent(event: MotionEvent?): Boolean {
                if (event?.action == MotionEvent.ACTION_OUTSIDE && isExpanded) {
                    if (isAddPopupOpen) {
                        closeAddTaskPopup()
                    }
                    collapsePanel()
                    return true
                }
                return super.onTouchEvent(event)
            }

            override fun dispatchTouchEvent(ev: MotionEvent?): Boolean {
                if (ev != null && isExpanded && !isAddPopupOpen) {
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
            setAccentColor(palette.accent)
            setDarkSurface(palette.isDark)
            setMovementEnabled(cfg.gloryMovement)
            setScreenInteractive(isScreenInteractive)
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

        pill.addView(glory)
        pill.addView(rightText)

        // Side Notch drag + snap + tap handler (active only when placementMode == "side")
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
                    dragStartWinY = p.y
                    isDraggingSide = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = ev.rawX - dragDownRawX
                    val dy = ev.rawY - dragDownRawY
                    if (!isDraggingSide && (abs(dx) > touchSlop || abs(dy) > touchSlop)) {
                        isDraggingSide = true
                        sideBubbleView?.visibility = View.GONE
                        p.gravity = Gravity.TOP or Gravity.START
                    }
                    if (isDraggingSide) {
                        val dmLocal = context.resources.displayMetrics
                        val btnW = v.width.takeIf { it > 0 } ?: dp(NotchSideGeometry.buttonSizeDp(currentCfg.pillSize))
                        val btnH = v.height.takeIf { it > 0 } ?: btnW
                        val bounds = computeSideSafeBounds(btnH)
                        p.x = (dragStartWinX + dx.roundToInt()).coerceIn(0, (dmLocal.widthPixels - btnW).coerceAtLeast(0))
                        p.y = NotchSideGeometry.clampY(dragStartWinY + dy.roundToInt(), bounds)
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
                        snapSideNotchToEdge(currentCfg, v.width, v.height)
                    } else if (ev.actionMasked == MotionEvent.ACTION_UP) {
                        v.performClick()
                    }
                    true
                }
                else -> false
            }
        }

        // Speech-bubble popup for Glory messages in Side Notch & Button-only collapsed mode (Image 2 style)
        val dmBubble = context.resources.displayMetrics
        val sideBubble = TextView(context).apply {
            setTextColor(palette.textPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            maxLines = 3
            ellipsize = TextUtils.TruncateAt.END
            maxWidth = (dmBubble.widthPixels * 0.72f).roundToInt()
            elevation = dp(10).toFloat()
            visibility = View.GONE
            isClickable = true
            setOnClickListener {
                val nowTap = System.currentTimeMillis()
                val activeDisplay = messageQueue.activeDisplay()
                if (activeDisplay != null && activeDisplay.item.isWater && nowTap < activeDisplay.holdUntilMs) {
                    messageQueue.dismissActive(nowTap, lastActiveContextTag)
                    waterScreenOnAccumMs = 0L
                    waterTargetIntervalMs = NotchSocialMoodEngine.nextRandomWaterIntervalMs(rng)
                    usageStore.saveWaterScreenOnAccumMs(0L)
                    usageStore.saveLastWaterShownWallMs(nowTap)
                    refreshContent()
                } else {
                    expandPanel()
                }
            }
        }

        val collapsedRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            clipChildren = false
            clipToPadding = false
        }
        collapsedRow.addView(pill)
        collapsedRow.addView(sideBubble)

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

        val panel = FrameLayout(context).apply {
            visibility = View.GONE
            elevation = dp(14).toFloat()
            minimumHeight = dp(176)
            isClickable = true
            clipChildren = true
            clipToPadding = true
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

        // Slim Left/Side Rail (46dp wide, pinned to TOP with fixed margin, identical in every section)
        val rail = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL or Gravity.TOP
            minimumHeight = dp(176)
            setPadding(dp(4), dp(10), dp(4), dp(10))
            layoutParams = LinearLayout.LayoutParams(dp(46), LinearLayout.LayoutParams.MATCH_PARENT)
        }

        // Glory face badge at the top of the vertical rail in Side Notch expanded mode (tap to collapse)
        val railGloryBtn = FrameLayout(context).apply {
            val touch = dp(40)
            layoutParams = LinearLayout.LayoutParams(touch, touch).apply {
                bottomMargin = dp(6)
            }
            visibility = View.GONE
            isClickable = true
            setOnClickListener { collapsePanel() }
        }
        val railGlory = NotchGloryView(context).apply {
            setAccentColor(palette.accent)
            setDarkSurface(palette.isDark)
            setMovementEnabled(cfg.gloryMovement)
            setScreenInteractive(isScreenInteractive)
            val gSz = dp(28)
            layoutParams = FrameLayout.LayoutParams(gSz, gSz, Gravity.CENTER)
        }
        railGloryBtn.addView(railGlory)
        rail.addView(railGloryBtn)

        val (hBtn, hIcon) = createRailButton(NotchIconKind.HOME) { selectTab(NotchTab.HOME) }
        val (fBtn, fIcon) = createRailButton(NotchIconKind.FOCUS) { selectTab(NotchTab.FOCUS) }
        val (tmBtn, tmIcon) = createRailButton(NotchIconKind.TIMER) { selectTab(NotchTab.TIMER) }
        rail.addView(hBtn)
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
        val scrollWrapper = object : ScrollView(context) {
            override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
                val capped = MeasureSpec.makeMeasureSpec(maxContentHeight, MeasureSpec.AT_MOST)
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

        val collapsedRowParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.CENTER_HORIZONTAL or Gravity.TOP
        )

        root.addView(collapsedRow, collapsedRowParams)
        root.addView(missingPermPrompt)
        root.addView(panel)

        val windowType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val isSideInit = cfg.placementMode == NotchConfig.PLACEMENT_SIDE
        val dockLeftInit = cfg.sideDock == NotchConfig.DOCK_LEFT
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            windowType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = if (isSideInit) {
                Gravity.TOP or (if (dockLeftInit) Gravity.START else Gravity.END)
            } else {
                Gravity.TOP or Gravity.CENTER_HORIZONTAL
            }
            x = 0
            y = if (isSideInit) computeSideYPx(cfg) else computeTopInsetPx(cfg)
            softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }

        try {
            windowManager.addView(root, params)
            rootFrame = root
            sideCollapsedRow = collapsedRow
            pillContainer = pill
            gloryView = glory
            pillRightText = rightText
            sideBubbleView = sideBubble
            promptLineView = missingPermPrompt
            expandedPanel = panel
            expandedInnerRow = innerRow
            railContainer = rail
            rightColContainer = rightCol
            sideRailGloryBtn = railGloryBtn
            sideRailGloryView = railGlory
            railHomeBtn = hBtn
            railFocusBtn = fBtn
            railTimerBtn = tmBtn
            railHomeIcon = hIcon
            railFocusIcon = fIcon
            railTimerIcon = tmIcon
            openAppBtn = openBtn
            openAppIcon = openIcon
            headerTitleView = titleTv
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
        } catch (_: Throwable) {
            rootFrame = null
        }
    }

    private fun applyThemeAndPillSize(cfg: NotchConfig, force: Boolean = false) {
        val effectiveTheme = NotchTheme.resolveEffectiveThemeMode(cfg.appearanceMode, cfg.themeMode)
        val isSide = cfg.placementMode == NotchConfig.PLACEMENT_SIDE
        val isButtonOnly = cfg.displayStyle == NotchConfig.STYLE_BUTTON_ONLY
        val dockLeft = cfg.sideDock == NotchConfig.DOCK_LEFT
        val sig = "$effectiveTheme:${cfg.accentHex}:${cfg.pillSize}:${cfg.showGlory}:$isSide:$isButtonOnly:$dockLeft"
        if (!force && sig == lastAppliedThemeSig) return
        lastAppliedThemeSig = sig

        val palette = NotchTheme.resolve(effectiveTheme, cfg.accentHex)
        val spec = NotchPillDimensions.forPreset(cfg.pillSize)
        val hasText = pillRightText?.visibility == View.VISIBLE && !pillRightText?.text.isNullOrBlank()
        val dm = context.resources.displayMetrics

        // Reorder collapsed row (button + speech bubble) for left vs right side dock
        val collapsedRow = sideCollapsedRow
        val pill = pillContainer
        val bubble = sideBubbleView
        if (collapsedRow != null && pill != null && bubble != null) {
            collapsedRow.removeAllViews()
            if (isSide) {
                collapsedRow.orientation = LinearLayout.HORIZONTAL
                if (dockLeft) {
                    collapsedRow.addView(pill)
                    collapsedRow.addView(bubble)
                } else {
                    collapsedRow.addView(bubble)
                    collapsedRow.addView(pill)
                }
            } else {
                collapsedRow.orientation = LinearLayout.VERTICAL
                collapsedRow.gravity = Gravity.CENTER_HORIZONTAL
                collapsedRow.addView(pill)
                collapsedRow.addView(bubble)
            }
            val rowLp = (collapsedRow.layoutParams as? FrameLayout.LayoutParams)
                ?: FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                )
            rowLp.gravity = if (isSide) {
                Gravity.TOP or (if (dockLeft) Gravity.START else Gravity.END)
            } else {
                Gravity.TOP or Gravity.CENTER_HORIZONTAL
            }
            collapsedRow.layoutParams = rowLp
        }

        if (isSide) {
            // Side Notch collapsed button: edge-attached concave capsule with Glory face only
            val btnSizePx = dp(NotchSideGeometry.buttonSizeDp(cfg.pillSize))
            val filletPx = dp(10)
            val gPx = dp(NotchSideGeometry.sideGlorySizeDp(cfg.pillSize))
            pillContainer?.apply {
                minimumWidth = btnSizePx + dp(4)
                minimumHeight = btnSizePx + filletPx * 2
                val padEdge = dp(6)
                val padOuter = dp(8)
                setPadding(
                    if (dockLeft) padEdge else padOuter,
                    filletPx + dp(4),
                    if (dockLeft) padOuter else padEdge,
                    filletPx + dp(4),
                )
                background = SideNotchEdgeDrawable(
                    dockLeft = dockLeft,
                    surfaceColor = palette.pillSurface,
                    borderColor = palette.borderStroke,
                    isDark = palette.isDark,
                    cornerRadiusPx = (btnSizePx / 2f),
                    filletSizePx = filletPx.toFloat(),
                    strokeWidthPx = dp(1).toFloat(),
                )
            }
            pillRightText?.visibility = View.GONE
            gloryView?.apply {
                setAccentColor(palette.accent)
                setDarkSurface(palette.isDark)
                layoutParams = LinearLayout.LayoutParams(gPx, gPx).apply { marginEnd = 0 }
                setIdlePlayConfig(allowed = false, maxSlidePx = 0f)
            }
            // Speech bubble pointer points toward the docked edge button
            val ptrW = dp(8)
            sideBubbleView?.apply {
                setTextColor(palette.textPrimary)
                maxWidth = (dm.widthPixels * 0.72f).roundToInt()
                setPadding(
                    if (dockLeft) ptrW + dp(12) else dp(12),
                    dp(8),
                    if (dockLeft) dp(12) else ptrW + dp(12),
                    dp(8),
                )
                background = SideSpeechBubbleDrawable(
                    pointerOnLeft = dockLeft,
                    surfaceColor = palette.pillSurface,
                    borderColor = palette.borderStroke,
                    isDark = palette.isDark,
                    cornerRadiusPx = dp(16).toFloat(),
                    pointerWidthPx = ptrW.toFloat(),
                    pointerHeightPx = dp(12).toFloat(),
                    strokeWidthPx = dp(1).toFloat(),
                )
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    marginStart = if (dockLeft) dp(4) else dp(10)
                    marginEnd = if (dockLeft) dp(10) else dp(4)
                }
            }
        } else if (isButtonOnly) {
            // Top Notch + Button-only: compact circular Glory button
            val btnSizePx = dp(NotchSideGeometry.buttonSizeDp(cfg.pillSize))
            val gPx = dp(NotchSideGeometry.sideGlorySizeDp(cfg.pillSize))
            pillContainer?.apply {
                minimumWidth = btnSizePx
                minimumHeight = btnSizePx
                val pad = dp(5)
                setPadding(pad, pad, pad, pad)
                background = buildGlassDrawable(
                    surfaceColor = palette.pillSurface,
                    borderColor = palette.borderStroke,
                    glowColor = palette.accentGlow,
                    cornerRadiusPx = dp(999).toFloat(),
                    isDark = palette.isDark,
                )
            }
            pillRightText?.visibility = View.GONE
            gloryView?.apply {
                setAccentColor(palette.accent)
                setDarkSurface(palette.isDark)
                layoutParams = LinearLayout.LayoutParams(gPx, gPx).apply { marginEnd = 0 }
                setIdlePlayConfig(allowed = false, maxSlidePx = 0f)
            }
            sideBubbleView?.apply {
                setTextColor(palette.textPrimary)
                maxWidth = (dm.widthPixels * 0.74f).roundToInt()
                setPadding(dp(12), dp(7), dp(12), dp(7))
                background = buildGlassDrawable(
                    surfaceColor = palette.pillSurface,
                    borderColor = palette.borderStroke,
                    glowColor = palette.accentGlow,
                    cornerRadiusPx = dp(16).toFloat(),
                    isDark = palette.isDark,
                )
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    topMargin = dp(6)
                }
            }
        } else {
            // Top Notch Full (exact existing floating pill)
            sideBubbleView?.visibility = View.GONE
            pillContainer?.apply {
                alpha = 1f
                scaleX = 1f
                scaleY = 1f
                translationX = 0f
                minimumHeight = dp(spec.heightDp)
                minimumWidth = dp(if (hasText) spec.activeMinWidthDp else spec.idleMinWidthDp)
                val startP = if (cfg.showGlory) dp(spec.padStartDp) else dp(spec.padEndDp)
                setPadding(startP, dp(3), dp(spec.padEndDp), dp(3))
                background = buildGlassDrawable(
                    surfaceColor = palette.pillSurface,
                    borderColor = palette.borderStroke,
                    glowColor = palette.accentGlow,
                    cornerRadiusPx = dp(999).toFloat(),
                    isDark = palette.isDark,
                )
            }
            gloryView?.apply {
                setRestingMode(false)
                setAccentColor(palette.accent)
                setDarkSurface(palette.isDark)
                val gPx = dp(spec.glorySizeDp)
                layoutParams = LinearLayout.LayoutParams(gPx, gPx).apply {
                    marginEnd = if (hasText) dp(8) else 0
                }
                val slideTrack = ((dp(spec.idleMinWidthDp) - gPx - dp(spec.padStartDp + spec.padEndDp)) / 2f)
                    .coerceAtLeast(0f)
                setIdlePlayConfig(allowed = !hasText, maxSlidePx = slideTrack)
            }
        }

        pillRightText?.apply {
            setTextColor(palette.textPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, spec.textSp)
        }

        promptLineView?.background = buildGlassDrawable(
            surfaceColor = palette.pillSurface,
            borderColor = palette.warning,
            glowColor = Color.TRANSPARENT,
            cornerRadiusPx = dp(999).toFloat(),
            isDark = palette.isDark,
        )

        // Expanded panel layout: Side Notch vertical edge rail + floating glass card vs Top unified glass card
        val innerRow = expandedInnerRow
        val rail = railContainer
        val rightCol = rightColContainer
        val panel = expandedPanel
        sideRailGloryView?.apply {
            setAccentColor(palette.accent)
            setDarkSurface(palette.isDark)
            setMovementEnabled(cfg.gloryMovement)
        }

        if (isSide && innerRow != null && rail != null && rightCol != null && panel != null) {
            val sideExpandedW = min((dm.widthPixels * 0.94f).roundToInt(), dp(420))
            panel.layoutParams = FrameLayout.LayoutParams(
                sideExpandedW,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or (if (dockLeft) Gravity.START else Gravity.END),
            )
            panel.background = null
            panel.elevation = 0f

            sideRailGloryBtn?.visibility = if (cfg.showGlory) View.VISIBLE else View.GONE
            val railFillet = dp(12)
            rail.setPadding(
                if (dockLeft) dp(4) else dp(6),
                railFillet + dp(10),
                if (dockLeft) dp(6) else dp(4),
                railFillet + dp(10),
            )
            rail.layoutParams = LinearLayout.LayoutParams(dp(54), LinearLayout.LayoutParams.WRAP_CONTENT)
            rail.background = SideNotchEdgeDrawable(
                dockLeft = dockLeft,
                surfaceColor = palette.panelSurface,
                borderColor = palette.borderStroke,
                isDark = palette.isDark,
                cornerRadiusPx = dp(24).toFloat(),
                filletSizePx = railFillet.toFloat(),
                strokeWidthPx = dp(1).toFloat(),
            )
            rail.elevation = dp(12).toFloat()

            rightCol.background = buildGlassDrawable(
                surfaceColor = palette.panelSurface,
                borderColor = palette.borderStroke,
                glowColor = palette.accentGlow,
                cornerRadiusPx = dp(22).toFloat(),
                isDark = palette.isDark,
            )
            rightCol.elevation = dp(12).toFloat()
            rightCol.layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginStart = if (dockLeft) dp(8) else dp(10)
                marginEnd = if (dockLeft) dp(10) else dp(8)
            }

            innerRow.removeAllViews()
            innerRow.gravity = Gravity.TOP
            if (dockLeft) {
                innerRow.addView(rail)
                innerRow.addView(rightCol)
            } else {
                innerRow.addView(rightCol)
                innerRow.addView(rail)
            }
        } else if (innerRow != null && rail != null && rightCol != null && panel != null) {
            val expandedWidth = min((dm.widthPixels * 0.92f).roundToInt(), dp(440))
            panel.layoutParams = FrameLayout.LayoutParams(
                expandedWidth,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER_HORIZONTAL or Gravity.TOP,
            )
            panel.background = buildGlassDrawable(
                surfaceColor = palette.panelSurface,
                borderColor = palette.borderStroke,
                glowColor = palette.accentGlow,
                cornerRadiusPx = dp(24).toFloat(),
                isDark = palette.isDark,
            )
            panel.elevation = dp(14).toFloat()

            sideRailGloryBtn?.visibility = View.GONE
            rail.setPadding(dp(4), dp(10), dp(4), dp(10))
            rail.layoutParams = LinearLayout.LayoutParams(dp(46), LinearLayout.LayoutParams.MATCH_PARENT)
            rail.elevation = 0f
            rail.background = GradientDrawable().apply {
                cornerRadii = floatArrayOf(
                    dp(24).toFloat(), dp(24).toFloat(),
                    0f, 0f,
                    0f, 0f,
                    dp(24).toFloat(), dp(24).toFloat(),
                )
                setColor(palette.softTint)
            }

            rightCol.background = null
            rightCol.elevation = 0f
            rightCol.layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)

            innerRow.removeAllViews()
            innerRow.addView(rail)
            innerRow.addView(rightCol)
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

    private fun expandPanel() {
        if (isExpanded) return
        val collapsedRow = sideCollapsedRow ?: return
        val panel = expandedPanel ?: return
        val root = rootFrame ?: return
        val params = layoutParams ?: return
        val cfg = store.loadConfig()
        val isSide = cfg.placementMode == NotchConfig.PLACEMENT_SIDE
        val dockLeft = cfg.sideDock == NotchConfig.DOCK_LEFT

        // Always open on Home per V2 spec
        activeTab = NotchTab.HOME
        isExpanded = true
        wakeSideNotchFromFade(cfg)
        promptLineView?.visibility = View.GONE
        sideBubbleView?.visibility = View.GONE
        gloryView?.wakeUpForUser()
        sideRailGloryView?.wakeUpForUser()

        // Trigger hourly weather refresh only on panel open if city is configured
        NotchWeatherService.refreshIfNeeded(context, store) {
            mainHandler.post {
                if (isExpanded && activeTab == NotchTab.HOME) {
                    renderExpandedTabContent(forceRebuild = true)
                }
            }
        }

        if (isSide) {
            val dm = context.resources.displayMetrics
            params.width = min((dm.widthPixels * 0.96f).roundToInt(), dp(430))
            params.gravity = Gravity.TOP or (if (dockLeft) Gravity.START else Gravity.END)
            params.x = 0
            val estPanelH = (dm.heightPixels * 0.45f).roundToInt().coerceAtLeast(dp(260))
            val panelBounds = computeSideSafeBounds(estPanelH)
            params.y = NotchSideGeometry.clampY(computeSideYPx(cfg) - dp(28), panelBounds)
        } else {
            params.width = WindowManager.LayoutParams.MATCH_PARENT
            params.gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            params.x = 0
            params.y = computeTopInsetPx(cfg)
        }
        try {
            wm?.updateViewLayout(root, params)
        } catch (_: Throwable) {
        }

        renderExpandedTabContent(forceRebuild = true)

        if (NotchGloryView.areSystemAnimationsDisabled(context)) {
            collapsedRow.visibility = View.GONE
            panel.visibility = View.VISIBLE
            panel.alpha = 1f
            panel.scaleX = 1f
            panel.scaleY = 1f
            return
        }

        morphAnimator?.cancel()
        panel.visibility = View.VISIBLE
        panel.alpha = 0f
        panel.scaleX = 0.82f
        panel.scaleY = 0.78f
        panel.pivotX = when {
            isSide && dockLeft -> 0f
            isSide && !dockLeft -> panel.layoutParams.width.toFloat()
            else -> panel.layoutParams.width / 2f
        }
        panel.pivotY = if (isSide) dp(48).toFloat() else 0f
        collapsedRow.visibility = View.GONE

        morphAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 290L
            interpolator = OvershootInterpolator(0.85f)
            addUpdateListener { anim ->
                val f = anim.animatedValue as Float
                panel.alpha = f.coerceIn(0f, 1f)
                panel.scaleX = 0.82f + (1f - 0.82f) * f
                panel.scaleY = 0.78f + (1f - 0.78f) * f
            }
            start()
        }
    }

    private fun collapsePanel() {
        if (!isExpanded) return
        closeAddTaskPopup()
        val collapsedRow = sideCollapsedRow ?: return
        val panel = expandedPanel ?: return
        val root = rootFrame ?: return
        val params = layoutParams ?: return
        val cfg = store.loadConfig()

        isExpanded = false
        lastSideInteractionMs = System.currentTimeMillis()
        morphAnimator?.cancel()

        var finished = false
        val finishCollapse = {
            if (!finished) {
                finished = true
                panel.visibility = View.GONE
                collapsedRow.visibility = View.VISIBLE
                val isSide = cfg.placementMode == NotchConfig.PLACEMENT_SIDE
                val dockLeft = cfg.sideDock == NotchConfig.DOCK_LEFT
                params.width = WindowManager.LayoutParams.WRAP_CONTENT
                params.gravity = if (isSide) {
                    Gravity.TOP or (if (dockLeft) Gravity.START else Gravity.END)
                } else {
                    Gravity.TOP or Gravity.CENTER_HORIZONTAL
                }
                params.x = 0
                params.y = if (isSide) computeSideYPx(cfg) else computeTopInsetPx(cfg)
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
            duration = 210L
            interpolator = DecelerateInterpolator()
            addUpdateListener { anim ->
                val f = anim.animatedValue as Float
                panel.alpha = f.coerceIn(0f, 1f)
                panel.scaleX = 0.82f + 0.18f * f
                panel.scaleY = 0.78f + 0.22f * f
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

        railHomeBtn?.visibility = View.VISIBLE
        railFocusBtn?.visibility = if (cfg.showFocusTimer) View.VISIBLE else View.GONE
        railTimerBtn?.visibility = if (cfg.showFocusTimer) View.VISIBLE else View.GONE

        styleRailButton(railHomeBtn, railHomeIcon, activeTab == NotchTab.HOME, palette)
        styleRailButton(railFocusBtn, railFocusIcon, activeTab == NotchTab.FOCUS, palette)
        styleRailButton(railTimerBtn, railTimerIcon, activeTab == NotchTab.TIMER, palette)

        headerTitleView?.text = when (activeTab) {
            NotchTab.HOME -> if (isBn) "হোম" else "Home"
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

        val tabKey = when (activeTab) {
            NotchTab.HOME -> "HOME:${cfg.themeMode}:${cfg.language}:${cfg.accentHex}:$weatherSig:${focusState.mode}:${focusState.running}:$isAudioActive:$tasksSig"
            NotchTab.FOCUS -> "FOCUS:${cfg.themeMode}:${isFocusSession}:${focusState.running}:$focusPresetMinutes:${cfg.customFocusMinutes}:${cfg.language}:${cfg.accentHex}:$historySig"
            NotchTab.TIMER -> "TIMER:${cfg.themeMode}:${isTimerSession}:${focusState.mode}:${focusState.running}:$timerIsCountdownMode:$timerPresetMinutes:${cfg.language}:${cfg.accentHex}:$historySig"
        }

        if (!forceRebuild && tabKey == lastRenderedTabKey) {
            updateLiveViews(focusState, now, isBn)
            return
        }
        lastRenderedTabKey = tabKey

        holder.removeAllViews()
        homeClockTv = null
        homePeriodTv = null
        homeDateTv = null
        homeRunningTimeTv = null
        focusRingView = null
        timerDigitsView = null

        when (activeTab) {
            NotchTab.HOME -> buildHomeTabView(holder, cfg, focusState, tasks, weatherCache, isAudioActive, now, palette, isBn)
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
                    setAccentColor(palette.accent)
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

        // 5. Compact 4-column Quick Access tray (4 + 3 left-aligned in the exact same 4 columns)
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
            Triple(NotchIconKind.GLORY, if (isBn) "গ্লোরি" else "Glory", "ai-agent"),
            Triple(NotchIconKind.BLOCKER, if (isBn) "ব্লকার" else "Block", "blocker"),
        )

        val rowsData = listOf(quickItems.subList(0, 4), quickItems.subList(4, 7))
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
            setState(task.completed, palette.accent, animate = false)
            layoutParams = LinearLayout.LayoutParams(boxSize, boxSize).apply {
                marginEnd = dp(8)
            }
        }
        row.setOnClickListener {
            gloryCheck.setState(!task.completed, palette.accent, animate = true)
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
                label = if (focusState.running) (if (isBn) "বিরতি" else "Pause") else (if (isBn) "চালিয়ে যান" else "Resume"),
                bgColor = palette.softTintStrong,
                textColor = palette.textPrimary,
                weight = 1f,
                marginEndDp = 8,
            ) {
                toggleActiveFocusOrTimerPause()
            }
            val doneBtn = createActionButton(
                label = if (isBn) "সম্পন্ন" else "Done",
                bgColor = palette.accent,
                textColor = palette.onAccent,
                weight = 1f,
            ) {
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
                val resetNow = System.currentTimeMillis()
                val cur = store.loadFocusState(resetNow)
                val snap = NotchTimerMath.compute(cur, resetNow)
                val elapsedSec = snap.elapsedMs / 1000L
                val idle = NotchFocusState(mode = NotchFocusState.MODE_IDLE, updatedAtWallMs = resetNow)
                store.saveFocusState(idle, syncToBlocker = true)
                if (elapsedSec >= 5L) {
                    val label = if (cur.mode == NotchFocusState.MODE_TIMER_STOPWATCH) {
                        if (isBn) "স্টপওয়াচ" else "Stopwatch"
                    } else {
                        if (isBn) "টাইমার" else "Countdown"
                    }
                    store.enqueueAction(
                        NotchActionItem(
                            actionId = UUID.randomUUID().toString(),
                            type = "timer_done",
                            taskTitle = cur.taskTitle.ifBlank { label },
                            sessionId = cur.sessionId.ifBlank { "timer_${resetNow}" },
                            elapsedSeconds = elapsedSec,
                            durationMinutes = ((elapsedSec + 30L) / 60L).toInt().coerceAtLeast(1),
                            clientTsMs = resetNow,
                        )
                    )
                }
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
        val isSide = cfg.placementMode == NotchConfig.PLACEMENT_SIDE
        val dockLeft = cfg.sideDock == NotchConfig.DOCK_LEFT
        val nextGravity = if (isSide) {
            Gravity.TOP or (if (dockLeft) Gravity.START else Gravity.END)
        } else {
            Gravity.TOP or Gravity.CENTER_HORIZONTAL
        }
        val nextX = 0
        val nextY = if (isSide) computeSideYPx(cfg) else computeTopInsetPx(cfg)
        if (params.gravity != nextGravity || params.x != nextX || params.y != nextY) {
            params.gravity = nextGravity
            params.x = nextX
            params.y = nextY
            try {
                wm?.updateViewLayout(root, params)
            } catch (_: Throwable) {
            }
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

        glory.setAccentColor(palette.accent)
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

        // Reset session tracker cleanly when leaving social apps
        if (!inSocialApp && lastActiveSocialSessionKey.isNotEmpty()) {
            lastActiveSocialSessionKey = ""
            lastSessionMilestoneFiredMin = 0
        }

        // 3. Enqueue Temporary Usage Chip, Break Milestones, Daily Total, Long Use, Water, or Idle Tips
        if (!showTimer && !isBlockVisible && isScreenInteractive) {
            // 3a. Temporary Usage Chip (6s on enter, 12s re-entry debounce, 10m periodic re-show)
            val chipTrigger = usageChipController.onTick(
                nowMs = now,
                activePlatform = activePlat,
                platformTodayMinutes = platTodayMin,
                combinedSocialTodayMinutes = todayTotalSocialMin,
                isBn = isBn,
            )
            if (chipTrigger != null) {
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
                isFocusOrTimerActive = showTimer,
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
                    isFocusOrTimerActive = showTimer,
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
        val isButtonOnly = cfg.displayStyle == NotchConfig.STYLE_BUTTON_ONLY
        val useBubbleForMessages = isSideMode || isButtonOnly

        // Pill right text: critical alert -> running focus/timer -> queued message/chip -> EMPTY (normal Glory pill!)
        val nextRightText = when {
            isCriticalAlert -> activeDisplay?.item?.text
            showTimer -> {
                val timeMs = if (timerSnap.isCountdown) timerSnap.remainingMs else timerSnap.elapsedMs
                NotchTimerMath.formatCompactTime(timeMs, roundUpSeconds = timerSnap.isCountdown, isBn = isBn)
            }
            hasActiveMessage -> activeDisplay?.item?.text
            else -> ""
        } ?: ""

        if (useBubbleForMessages) {
            // In Side Notch or Button-only mode, collapsed button shows Glory only;
            // messages/alerts pop out in the animated speech-bubble (Image 2 style).
            rightText.visibility = View.GONE
            if (lastPillHadText) {
                lastPillHadText = false
            }
            val bubbleText = when {
                isExpanded || isDraggingSide -> ""
                isCriticalAlert -> activeDisplay?.item?.text.orEmpty()
                hasActiveMessage -> activeDisplay?.item?.text.orEmpty()
                else -> ""
            }
            updateSideBubbleMessage(cfg, bubbleText)
        } else {
            sideBubbleView?.visibility = View.GONE
            lastBubbleText = ""
            val hasTextNow = nextRightText.isNotEmpty()
            if (hasTextNow != lastPillHadText) {
                lastPillHadText = hasTextNow
                updatePillTextPresence(cfg, hasTextNow)
            }

            if (rightText.text?.toString() != nextRightText) {
                rightText.text = nextRightText
                if (hasTextNow && hasActiveMessage && !NotchGloryView.areSystemAnimationsDisabled(context)) {
                    rightText.animate().cancel()
                    rightText.alpha = 0.25f
                    rightText.scaleX = 0.94f
                    rightText.scaleY = 0.94f
                    rightText.animate()
                        .alpha(1f)
                        .scaleX(1f)
                        .scaleY(1f)
                        .setDuration(220L)
                        .setInterpolator(DecelerateInterpolator())
                        .start()
                }
            }
        }

        // Resolve Glory mood:
        // Social usage mood (CARING / CUTE_ANGRY / FIRM_ANGRY) ONLY lasts while the usage chip or
        // message is shown (`hasActiveMessage`), then smoothly reverts to normal idle/sleepy face!
        val hasOverdue = tasks.any { NotchTimerMath.isTaskOverdue(it, now) }
        val isRecentComplete = (now - store.getLastTaskCompletionBounceMs()) in 0L..3500L
        val nextMood = when {
            isCriticalAlert || isRecentComplete -> NotchGloryMood.TASK_COMPLETED
            showTimer && isFocusMode -> NotchGloryMood.FOCUS
            hasActiveMessage && activeDisplay != null -> activeDisplay.item.mood
            NotchTimerMath.isLateNight(now) -> NotchGloryMood.SLEEPY
            hasOverdue -> NotchGloryMood.OVERDUE
            else -> NotchGloryMood.IDLE
        }
        glory.setMood(nextMood)
        sideRailGloryView?.apply {
            setFocusRing(
                show = cfg.showGlory && showTimer && isFocusMode && timerSnap.isCountdown,
                progressFraction = timerSnap.progressFraction,
            )
            setMood(nextMood)
        }

        // Side Notch idle auto-fade (10-15s configurable, default 12s)
        if (isSideMode) {
            if (hasActiveMessage || isCriticalAlert) {
                wakeSideNotchFromFade(cfg)
            } else {
                val shouldFade = NotchSideGeometry.shouldEnterIdleFade(
                    cfg = cfg,
                    isExpanded = isExpanded,
                    isDragging = isDraggingSide,
                    hasActiveMessage = hasActiveMessage || isCriticalAlert,
                    isScreenInteractive = isScreenInteractive,
                    nowMs = now,
                    lastInteractionMs = lastSideInteractionMs,
                )
                if (shouldFade && !isSideFaded) {
                    enterSideIdleFade(cfg)
                } else if (!cfg.idleFadeEnabled && isSideFaded) {
                    wakeSideNotchFromFade(cfg)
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
        val spec = NotchPillDimensions.forPreset(cfg.pillSize)
        val pill = pillContainer ?: return
        val glory = gloryView ?: return
        val rightText = pillRightText ?: return

        rightText.visibility = if (hasText) View.VISIBLE else View.GONE
        pill.minimumWidth = dp(if (hasText) spec.activeMinWidthDp else spec.idleMinWidthDp)

        val gPx = dp(spec.glorySizeDp)
        val lp = (glory.layoutParams as? LinearLayout.LayoutParams) ?: LinearLayout.LayoutParams(gPx, gPx)
        lp.marginEnd = if (hasText) dp(8) else 0
        glory.layoutParams = lp

        val slideTrack = ((dp(spec.idleMinWidthDp) - gPx - dp(spec.padStartDp + spec.padEndDp)) / 2f)
            .coerceAtLeast(0f)
        glory.setIdlePlayConfig(allowed = !hasText, maxSlidePx = slideTrack)

        // Smooth center-origin pill scale settle when expanding/collapsing for messages
        if (!NotchGloryView.areSystemAnimationsDisabled(context)) {
            pillMorphAnimator?.cancel()
            pill.pivotX = (pill.width.takeIf { it > 0 } ?: dp(spec.idleMinWidthDp)) / 2f
            pill.pivotY = (pill.height.takeIf { it > 0 } ?: dp(spec.heightDp)) / 2f
            val fromScale = if (hasText) 0.94f else 1.03f
            pillMorphAnimator = ValueAnimator.ofFloat(fromScale, 1f).apply {
                duration = 210L
                interpolator = OvershootInterpolator(0.8f)
                addUpdateListener { anim ->
                    val s = anim.animatedValue as Float
                    pill.scaleX = s
                    pill.scaleY = 0.96f + 0.04f * s
                }
                start()
            }
        }
    }

    private fun updateSideBubbleMessage(cfg: NotchConfig, text: String) {
        val bubble = sideBubbleView ?: return
        if (text.isBlank()) {
            if (bubble.visibility == View.VISIBLE) {
                lastBubbleText = ""
                if (NotchGloryView.areSystemAnimationsDisabled(context)) {
                    bubble.visibility = View.GONE
                } else {
                    val dockLeft = cfg.sideDock == NotchConfig.DOCK_LEFT
                    val slideOutX = if (cfg.placementMode == NotchConfig.PLACEMENT_SIDE) {
                        if (dockLeft) -dp(10).toFloat() else dp(10).toFloat()
                    } else 0f
                    bubble.animate().cancel()
                    bubble.animate()
                        .alpha(0f)
                        .translationX(slideOutX)
                        .scaleX(0.92f)
                        .scaleY(0.92f)
                        .setDuration(190L)
                        .setInterpolator(DecelerateInterpolator())
                        .withEndAction {
                            if (lastBubbleText.isBlank()) {
                                bubble.visibility = View.GONE
                            }
                        }
                        .start()
                }
            }
            return
        }

        if (text != lastBubbleText || bubble.visibility != View.VISIBLE) {
            lastBubbleText = text
            bubble.text = text
            bubble.visibility = View.VISIBLE
            if (!NotchGloryView.areSystemAnimationsDisabled(context)) {
                val dockLeft = cfg.sideDock == NotchConfig.DOCK_LEFT
                val startX = if (cfg.placementMode == NotchConfig.PLACEMENT_SIDE) {
                    if (dockLeft) -dp(14).toFloat() else dp(14).toFloat()
                } else 0f
                bubble.animate().cancel()
                bubble.alpha = 0f
                bubble.translationX = startX
                bubble.scaleX = 0.90f
                bubble.scaleY = 0.90f
                bubble.animate()
                    .alpha(1f)
                    .translationX(0f)
                    .scaleX(1f)
                    .scaleY(1f)
                    .setDuration(260L)
                    .setInterpolator(OvershootInterpolator(0.85f))
                    .start()
            } else {
                bubble.alpha = 1f
                bubble.translationX = 0f
                bubble.scaleX = 1f
                bubble.scaleY = 1f
            }
        }
    }

    private fun enterSideIdleFade(cfg: NotchConfig) {
        val pill = pillContainer ?: return
        isSideFaded = true
        gloryView?.setRestingMode(true)
        val dockLeft = cfg.sideDock == NotchConfig.DOCK_LEFT
        val tuckPx = dp(NotchSideGeometry.RESTING_TUCK_DP).toFloat() * (if (dockLeft) -1f else 1f)
        if (NotchGloryView.areSystemAnimationsDisabled(context)) {
            pill.alpha = NotchSideGeometry.RESTING_ALPHA
            pill.scaleX = NotchSideGeometry.RESTING_SCALE
            pill.scaleY = NotchSideGeometry.RESTING_SCALE
            pill.translationX = tuckPx
            return
        }
        pill.animate().cancel()
        pill.animate()
            .alpha(NotchSideGeometry.RESTING_ALPHA)
            .scaleX(NotchSideGeometry.RESTING_SCALE)
            .scaleY(NotchSideGeometry.RESTING_SCALE)
            .translationX(tuckPx)
            .setDuration(NotchSideGeometry.FADE_ANIM_DURATION_MS)
            .setInterpolator(DecelerateInterpolator())
            .start()
    }

    private fun wakeSideNotchFromFade(cfg: NotchConfig) {
        lastSideInteractionMs = System.currentTimeMillis()
        val pill = pillContainer ?: return
        val wasFaded = isSideFaded
        isSideFaded = false
        gloryView?.setRestingMode(false)
        if (!wasFaded && pill.alpha >= 0.99f && pill.translationX == 0f) return
        if (NotchGloryView.areSystemAnimationsDisabled(context)) {
            pill.alpha = 1f
            pill.scaleX = 1f
            pill.scaleY = 1f
            pill.translationX = 0f
            return
        }
        pill.animate().cancel()
        pill.animate()
            .alpha(1f)
            .scaleX(1f)
            .scaleY(1f)
            .translationX(0f)
            .setDuration(NotchSideGeometry.RESTORE_ANIM_DURATION_MS)
            .setInterpolator(DecelerateInterpolator())
            .start()
    }

    private fun computeSideSafeBounds(buttonHeightPx: Int): NotchSideGeometry.SafeVerticalBounds {
        val dm = context.resources.displayMetrics
        var statusTop = 0
        var cutoutTop = 0
        var navBottom = 0
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && wm != null) {
            try {
                val metrics = wm.currentWindowMetrics
                val insets = metrics.windowInsets
                statusTop = insets.getInsetsIgnoringVisibility(WindowInsets.Type.statusBars()).top
                navBottom = insets.getInsetsIgnoringVisibility(WindowInsets.Type.navigationBars()).bottom
                cutoutTop = insets.displayCutout?.safeInsetTop ?: 0
            } catch (_: Throwable) {
            }
        }
        if (statusTop <= 0) {
            val resId = context.resources.getIdentifier("status_bar_height", "dimen", "android")
            statusTop = if (resId > 0) context.resources.getDimensionPixelSize(resId) else dp(28)
        }
        if (navBottom <= 0) {
            val resId = context.resources.getIdentifier("navigation_bar_height", "dimen", "android")
            navBottom = if (resId > 0) context.resources.getDimensionPixelSize(resId) else dp(24)
        }
        return NotchSideGeometry.computeSafeVerticalBounds(
            screenHeightPx = dm.heightPixels,
            statusBarTopPx = statusTop,
            cutoutTopPx = cutoutTop,
            navBarBottomPx = navBottom,
            buttonHeightPx = buttonHeightPx,
            topExtraPx = dp(NotchSideGeometry.TOP_SAFE_EXTRA_DP),
            bottomExtraPx = dp(NotchSideGeometry.BOTTOM_SAFE_EXTRA_DP),
        )
    }

    private fun computeSideYPx(cfg: NotchConfig): Int {
        val btnH = dp(NotchSideGeometry.buttonSizeDp(cfg.pillSize) + 20)
        val bounds = computeSideSafeBounds(btnH)
        return NotchSideGeometry.percentToY(cfg.sideVerticalPercent, bounds)
    }

    private fun snapSideNotchToEdge(cfg: NotchConfig, viewW: Int, viewH: Int) {
        val p = layoutParams ?: return
        val root = rootFrame ?: return
        val dm = context.resources.displayMetrics
        val btnW = viewW.takeIf { it > 0 } ?: dp(NotchSideGeometry.buttonSizeDp(cfg.pillSize))
        val btnH = viewH.takeIf { it > 0 } ?: dp(NotchSideGeometry.buttonSizeDp(cfg.pillSize) + 20)
        val centerX = p.x + btnW / 2f
        val nextDock = NotchSideGeometry.resolveSnapSide(centerX, dm.widthPixels)
        val bounds = computeSideSafeBounds(btnH)
        val clampedY = NotchSideGeometry.clampY(p.y, bounds)
        val nextPercent = NotchSideGeometry.yToPercent(clampedY, bounds)
        val targetX = if (nextDock == NotchConfig.DOCK_LEFT) 0 else (dm.widthPixels - btnW).coerceAtLeast(0)

        val finishSnap = {
            val updatedCfg = cfg.copy(
                sideDock = nextDock,
                sideVerticalPercent = nextPercent,
            )
            store.saveConfig(updatedCfg)
            p.gravity = Gravity.TOP or (if (nextDock == NotchConfig.DOCK_LEFT) Gravity.START else Gravity.END)
            p.x = 0
            p.y = clampedY
            try {
                wm?.updateViewLayout(root, p)
            } catch (_: Throwable) {
            }
            applyThemeAndPillSize(updatedCfg, force = true)
            lastSideInteractionMs = System.currentTimeMillis()
        }

        if (NotchGloryView.areSystemAnimationsDisabled(context)) {
            finishSnap()
            return
        }

        val startX = p.x
        val startY = p.y
        snapAnimator?.cancel()
        snapAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = NotchSideGeometry.SNAP_ANIM_DURATION_MS
            interpolator = OvershootInterpolator(0.7f)
            addUpdateListener { anim ->
                val f = anim.animatedValue as Float
                p.x = (startX + (targetX - startX) * f).roundToInt()
                p.y = (startY + (clampedY - startY) * f).roundToInt()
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

    private fun computeTopInsetPx(cfg: NotchConfig): Int {
        val spec = NotchPillDimensions.forPreset(cfg.pillSize)
        var statusTop = 0
        var cutoutSafeTop = 0
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && wm != null) {
            try {
                val metrics = wm.currentWindowMetrics
                val statusInsets = metrics.windowInsets.getInsetsIgnoringVisibility(WindowInsets.Type.statusBars())
                statusTop = statusInsets.top
                val cutout = metrics.windowInsets.displayCutout
                if (cutout != null) {
                    cutoutSafeTop = cutout.safeInsetTop
                }
            } catch (_: Throwable) {
            }
        }
        if (statusTop <= 0) {
            val resId = context.resources.getIdentifier("status_bar_height", "dimen", "android")
            if (resId > 0) {
                statusTop = context.resources.getDimensionPixelSize(resId)
            }
        }
        if (statusTop <= 0) {
            statusTop = dp(28)
        }
        val baseTop = maxOf(statusTop, cutoutSafeTop)
        // Grow slightly upward toward top edge as preset increases while strictly staying clear of camera cutout
        val minSafeTop = maxOf(cutoutSafeTop, dp(6))
        val desired = baseTop - dp(spec.topGrowOffsetDp) + dp(cfg.verticalOffsetDp)
        return desired.coerceAtLeast(minSafeTop)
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

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            context.resources.displayMetrics
        ).roundToInt()
}
