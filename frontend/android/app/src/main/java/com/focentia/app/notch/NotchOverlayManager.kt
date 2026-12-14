package com.focentia.app.notch

import android.animation.ValueAnimator
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewOutlineProvider
import android.view.WindowInsets
import android.view.WindowManager
import android.view.animation.OvershootInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import com.focentia.app.MainActivity
import java.util.UUID
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Manages the WindowManager floating Dynamic Island overlay for Focentia Notch.
 *
 * Window bounds match only the visible notch size so underlying apps remain touchable.
 * Positioned centered horizontally, just BELOW the status bar / display cutout top inset.
 */
class NotchOverlayManager(
    private val context: Context,
    private val store: NotchStore,
) {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val wm = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager

    private var rootFrame: FrameLayout? = null
    private var pillContainer: LinearLayout? = null
    private var gloryView: NotchGloryView? = null
    private var pillArtView: ImageView? = null
    private var pillRightText: TextView? = null
    private var pillMiniWave: NotchWaveView? = null
    private var promptLineView: TextView? = null

    private var expandedPanel: LinearLayout? = null
    private var railContainer: LinearLayout? = null
    private var railDividerView: View? = null
    private var railTasksBtn: FrameLayout? = null
    private var railFocusBtn: FrameLayout? = null
    private var railTimerBtn: FrameLayout? = null
    private var railTasksIcon: NotchIconView? = null
    private var railFocusIcon: NotchIconView? = null
    private var railTimerIcon: NotchIconView? = null
    private var openAppBtn: LinearLayout? = null
    private var openAppLabel: TextView? = null
    private var headerRowView: LinearLayout? = null
    private var headerDividerView: View? = null
    private var headerTitleView: TextView? = null
    private var rightContentContainer: FrameLayout? = null

    // Dynamic Focus/Timer live view refs
    private var focusRemainingTv: TextView? = null
    private var focusProgressBar: View? = null
    private var focusProgressFill: View? = null
    private var timerDigitsView: NotchRollingDigitsView? = null
    private var musicWaveView: NotchWaveView? = null

    private var timerIsCountdownMode: Boolean = true
    private var timerPresetMinutes: Int = 10
    private var focusPresetMinutes: Int = 25
    private var lastRenderedTabKey: String = ""

    private var currentMedia: LiveNotchMedia? = null
    private var onMediaPrev: (() -> Unit)? = null
    private var onMediaPlayPause: (() -> Unit)? = null
    private var onMediaNext: (() -> Unit)? = null

    private var priorityAlertText: String? = null
    private var priorityAlertUntilMs: Long = 0L

    private var layoutParams: WindowManager.LayoutParams? = null
    private var morphAnimator: ValueAnimator? = null

    private var isExpanded: Boolean = false
    private var activeTab: NotchTab = NotchTab.TASKS
    private var isPreviewMode: Boolean = false
    private var isScreenInteractive: Boolean = true
    private var isLandscapeOrFullscreen: Boolean = false

    private var swipeStartY: Float = 0f

    private val tickerRunnable = object : Runnable {
        override fun run() {
            refreshContent()
            if (rootFrame != null && isScreenInteractive) {
                mainHandler.postDelayed(this, 250L)
            }
        }
    }

    fun setMediaActions(
        onPrev: () -> Unit,
        onPlayPause: () -> Unit,
        onNext: () -> Unit,
    ) {
        onMediaPrev = onPrev
        onMediaPlayPause = onPlayPause
        onMediaNext = onNext
    }

    fun updateMedia(media: LiveNotchMedia?) {
        mainHandler.post {
            currentMedia = media
            if (rootFrame != null) {
                refreshContent()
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
            }
            refreshContent()
            startTicker()
        }
    }

    fun hide() {
        isPreviewMode = false
        mainHandler.post { hideInternal() }
    }

    fun setScreenInteractive(interactive: Boolean) {
        isScreenInteractive = interactive
        gloryView?.setScreenInteractive(interactive)
        pillMiniWave?.setScreenInteractive(interactive)
        musicWaveView?.setScreenInteractive(interactive)
        if (!interactive) {
            mainHandler.removeCallbacks(tickerRunnable)
        } else if (rootFrame != null) {
            startTicker()
        }
    }

    fun onConfigurationChanged(newConfig: Configuration) {
        isLandscapeOrFullscreen = newConfig.orientation == Configuration.ORIENTATION_LANDSCAPE
        if (isLandscapeOrFullscreen) {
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

    private fun hideInternal() {
        morphAnimator?.cancel()
        morphAnimator = null
        mainHandler.removeCallbacks(tickerRunnable)
        isExpanded = false
        lastRenderedTabKey = ""
        val view = rootFrame
        rootFrame = null
        pillContainer = null
        gloryView = null
        pillArtView = null
        pillRightText = null
        pillMiniWave = null
        promptLineView = null
        expandedPanel = null
        railContainer = null
        railDividerView = null
        railTasksBtn = null
        railFocusBtn = null
        railTimerBtn = null
        railTasksIcon = null
        railFocusIcon = null
        railTimerIcon = null
        openAppBtn = null
        openAppLabel = null
        headerRowView = null
        headerDividerView = null
        headerTitleView = null
        rightContentContainer = null
        focusRemainingTv = null
        focusProgressBar = null
        focusProgressFill = null
        timerDigitsView = null
        musicWaveView = null
        layoutParams = null
        if (view != null) {
            try {
                wm?.removeViewImmediate(view)
            } catch (_: Throwable) {
            }
        }
    }

    private fun createAndAttachWindow(cfg: NotchConfig) {
        val windowManager = wm ?: return
        val accent = parseAccentColor(cfg.accentHex)

        val root = object : FrameLayout(context) {
            override fun onTouchEvent(event: MotionEvent?): Boolean {
                if (event?.action == MotionEvent.ACTION_OUTSIDE && isExpanded) {
                    collapsePanel()
                    return true
                }
                return super.onTouchEvent(event)
            }

            override fun dispatchTouchEvent(ev: MotionEvent?): Boolean {
                if (ev != null && isExpanded) {
                    when (ev.actionMasked) {
                        MotionEvent.ACTION_DOWN -> swipeStartY = ev.rawY
                        MotionEvent.ACTION_UP -> {
                            val dy = ev.rawY - swipeStartY
                            if (dy < -dp(42).toFloat()) {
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
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(8), dp(4), dp(12), dp(4))
            minimumHeight = dp(34)
            background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = dp(999).toFloat()
                setColor(Color.parseColor("#18191C"))
                setStroke(dp(1), Color.argb(38, 255, 255, 255))
            }
            elevation = dp(6).toFloat()
            isClickable = true
            isFocusable = false
            setOnClickListener {
                expandPanel()
            }
        }

        val glory = NotchGloryView(context).apply {
            setAccentColor(accent)
            setMovementEnabled(cfg.gloryMovement)
            setScreenInteractive(isScreenInteractive)
            val size = dp(24)
            layoutParams = LinearLayout.LayoutParams(size, size).apply {
                marginEnd = dp(8)
            }
        }

        val artThumb = ImageView(context).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            visibility = View.GONE
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) {
                    outline.setRoundRect(0, 0, view.width, view.height, dp(12).toFloat())
                }
            }
            clipToOutline = true
            val size = dp(24)
            layoutParams = LinearLayout.LayoutParams(size, size).apply {
                marginEnd = dp(8)
            }
        }

        val rightText = TextView(context).apply {
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            includeFontPadding = false
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }

        val miniWave = NotchWaveView(context, compact = true).apply {
            visibility = View.GONE
            setAccentColor(accent)
            setScreenInteractive(isScreenInteractive)
            layoutParams = LinearLayout.LayoutParams(dp(20), dp(16)).apply {
                marginStart = dp(8)
            }
        }

        pill.addView(glory)
        pill.addView(artThumb)
        pill.addView(rightText)
        pill.addView(miniWave)

        // 2. Missing Permission 1-line prompt
        val missingPermPrompt = TextView(context).apply {
            setTextColor(Color.parseColor("#FBBF24"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPadding(dp(12), dp(6), dp(12), dp(6))
            minimumHeight = dp(32)
            background = GradientDrawable().apply {
                cornerRadius = dp(999).toFloat()
                setColor(Color.parseColor("#18191C"))
                setStroke(dp(1), Color.argb(70, 251, 191, 36))
            }
            visibility = View.GONE
            setOnClickListener { openNotchSettingsInApp() }
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER_HORIZONTAL or Gravity.TOP
            ).apply {
                topMargin = dp(40)
            }
        }

        // 3. Expanded Panel (~92% width, max ~40% height, near-black #18191C)
        val dm = context.resources.displayMetrics
        val expandedWidth = min((dm.widthPixels * 0.92f).roundToInt(), dp(460))
        val maxExpandedHeight = (dm.heightPixels * 0.40f).roundToInt().coerceAtLeast(dp(240))

        val panel = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            visibility = View.GONE
            background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = dp(24).toFloat()
                setColor(Color.parseColor("#18191C"))
                setStroke(dp(1), Color.argb(38, 255, 255, 255))
            }
            elevation = dp(12).toFloat()
            isClickable = true
            layoutParams = FrameLayout.LayoutParams(
                expandedWidth,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER_HORIZONTAL or Gravity.TOP
            )
        }

        val rail = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(6), dp(10), dp(6), dp(10))
            layoutParams = LinearLayout.LayoutParams(dp(56), LinearLayout.LayoutParams.WRAP_CONTENT)
        }

        val (tBtn, tIcon) = createRailButton(NotchIconKind.TASKS) { selectTab(NotchTab.TASKS) }
        val (fBtn, fIcon) = createRailButton(NotchIconKind.FOCUS) { selectTab(NotchTab.FOCUS) }
        val (tmBtn, tmIcon) = createRailButton(NotchIconKind.TIMER) { selectTab(NotchTab.TIMER) }
        rail.addView(tBtn)
        rail.addView(fBtn)
        rail.addView(tmBtn)

        val railDivider = View(context).apply {
            setBackgroundColor(Color.argb(24, 255, 255, 255))
            layoutParams = LinearLayout.LayoutParams(dp(1), LinearLayout.LayoutParams.MATCH_PARENT).apply {
                topMargin = dp(12)
                bottomMargin = dp(12)
            }
        }

        val rightCol = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(10), dp(14), dp(14))
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        val headerRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(8)
            }
        }

        val titleTv = TextView(context).apply {
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        val openBtn = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(48)
            setPadding(dp(12), dp(6), dp(12), dp(6))
            background = GradientDrawable().apply {
                cornerRadius = dp(999).toFloat()
                setColor(Color.argb(20, 255, 255, 255))
            }
            isClickable = true
            setOnClickListener {
                collapsePanel()
                openFocentiaApp()
            }
        }
        val openIcon = NotchIconView(context, NotchIconKind.OPEN_APP).apply {
            setTint(Color.WHITE)
            layoutParams = LinearLayout.LayoutParams(dp(14), dp(14)).apply {
                marginEnd = dp(6)
            }
        }
        val openTv = TextView(context).apply {
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            maxLines = 1
        }
        openBtn.addView(openIcon)
        openBtn.addView(openTv)

        headerRow.addView(titleTv)
        headerRow.addView(openBtn)

        val headerDivider = View(context).apply {
            setBackgroundColor(Color.argb(20, 255, 255, 255))
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1)).apply {
                bottomMargin = dp(10)
            }
        }

        val contentHolder = FrameLayout(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }

        val maxContentViewHeight = (maxExpandedHeight - dp(84)).coerceAtLeast(dp(150))
        contentHolder.addOnLayoutChangeListener { v, _, _, _, _, _, _, _, _ ->
            if (v.height > maxContentViewHeight) {
                v.layoutParams = (v.layoutParams as LinearLayout.LayoutParams).apply {
                    height = maxContentViewHeight
                }
            }
        }

        rightCol.addView(headerRow)
        rightCol.addView(headerDivider)
        rightCol.addView(contentHolder)

        panel.addView(rail)
        panel.addView(railDivider)
        panel.addView(rightCol)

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

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            windowType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            y = computeTopInsetPx(cfg)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }

        try {
            windowManager.addView(root, params)
            rootFrame = root
            pillContainer = pill
            gloryView = glory
            pillArtView = artThumb
            pillRightText = rightText
            pillMiniWave = miniWave
            promptLineView = missingPermPrompt
            expandedPanel = panel
            railContainer = rail
            railDividerView = railDivider
            railTasksBtn = tBtn
            railFocusBtn = fBtn
            railTimerBtn = tmBtn
            railTasksIcon = tIcon
            railFocusIcon = fIcon
            railTimerIcon = tmIcon
            openAppBtn = openBtn
            openAppLabel = openTv
            headerRowView = headerRow
            headerDividerView = headerDivider
            headerTitleView = titleTv
            rightContentContainer = contentHolder
            layoutParams = params

            renderExpandedTabContent(forceRebuild = true)
        } catch (_: Throwable) {
            rootFrame = null
        }
    }

    private fun createRailButton(
        kind: NotchIconKind,
        onClick: () -> Unit,
    ): Pair<FrameLayout, NotchIconView> {
        val btn = FrameLayout(context).apply {
            val size = dp(48)
            layoutParams = LinearLayout.LayoutParams(size, size).apply {
                bottomMargin = dp(6)
            }
            isClickable = true
            setOnClickListener { onClick() }
        }
        val icon = NotchIconView(context, kind).apply {
            val iconSize = dp(20)
            layoutParams = FrameLayout.LayoutParams(iconSize, iconSize, Gravity.CENTER)
        }
        btn.addView(icon)
        return btn to icon
    }

    private fun expandPanel() {
        if (isExpanded) return
        val pill = pillContainer ?: return
        val panel = expandedPanel ?: return
        val root = rootFrame ?: return
        val params = layoutParams ?: return

        val cfg = store.loadConfig()
        val now = System.currentTimeMillis()
        val focusState = store.loadFocusState(now)
        activeTab = when {
            !cfg.showTasks && cfg.showFocusTimer -> NotchTab.FOCUS
            focusState.mode == NotchFocusState.MODE_TIMER_COUNTDOWN ||
                focusState.mode == NotchFocusState.MODE_TIMER_STOPWATCH -> NotchTab.TIMER
            focusState.mode == NotchFocusState.MODE_FOCUS ||
                focusState.mode == NotchFocusState.MODE_BREAK -> NotchTab.FOCUS
            cfg.showTasks -> NotchTab.TASKS
            else -> NotchTab.FOCUS
        }

        isExpanded = true
        promptLineView?.visibility = View.GONE
        params.width = WindowManager.LayoutParams.MATCH_PARENT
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
        panel.scaleX = 0.72f
        panel.scaleY = 0.65f
        panel.pivotX = panel.layoutParams.width / 2f
        panel.pivotY = 0f
        pill.visibility = View.GONE

        morphAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 280L
            interpolator = OvershootInterpolator(0.75f)
            addUpdateListener { anim ->
                val f = anim.animatedValue as Float
                panel.alpha = f.coerceIn(0f, 1f)
                panel.scaleX = 0.72f + (1f - 0.72f) * f
                panel.scaleY = 0.65f + (1f - 0.65f) * f
            }
            start()
        }
    }

    private fun collapsePanel() {
        if (!isExpanded) return
        val pill = pillContainer ?: return
        val panel = expandedPanel ?: return
        val root = rootFrame ?: return
        val params = layoutParams ?: return

        isExpanded = false
        morphAnimator?.cancel()

        val finishCollapse = {
            panel.visibility = View.GONE
            pill.visibility = View.VISIBLE
            params.width = WindowManager.LayoutParams.WRAP_CONTENT
            try {
                wm?.updateViewLayout(root, params)
            } catch (_: Throwable) {
            }
            refreshContent()
        }

        if (NotchGloryView.areSystemAnimationsDisabled(context)) {
            finishCollapse()
            return
        }

        morphAnimator = ValueAnimator.ofFloat(1f, 0f).apply {
            duration = 250L
            addUpdateListener { anim ->
                val f = anim.animatedValue as Float
                panel.alpha = f.coerceIn(0f, 1f)
                panel.scaleX = 0.75f + 0.25f * f
                panel.scaleY = 0.65f + 0.35f * f
                if (f <= 0.02f) {
                    finishCollapse()
                }
            }
            start()
        }
    }

    private fun selectTab(tab: NotchTab) {
        if (activeTab == tab) return
        activeTab = tab
        renderExpandedTabContent(forceRebuild = true)
    }

    private fun isMusicModeActive(cfg: NotchConfig, now: Long): Boolean {
        if (!cfg.musicInNotch) return false
        if (now < priorityAlertUntilMs) return false
        val media = currentMedia ?: return false
        return NotchMusicTimeoutPolicy.shouldDisplayMusic(media.state, now)
    }

    private fun renderExpandedTabContent(forceRebuild: Boolean = false) {
        val cfg = store.loadConfig()
        val now = System.currentTimeMillis()
        val focusState = store.loadFocusState(now)
        val isBn = cfg.language == "bn"
        val accent = parseAccentColor(cfg.accentHex)
        val holder = rightContentContainer ?: return

        val musicActive = isMusicModeActive(cfg, now)
        if (musicActive) {
            railContainer?.visibility = View.GONE
            railDividerView?.visibility = View.GONE
            headerRowView?.visibility = View.GONE
            headerDividerView?.visibility = View.GONE

            val m = currentMedia!!
            val musicKey = "MUSIC:${m.state.packageName}:${m.state.title}:${m.state.artist}:${m.state.isPlaying}:${m.state.canPrev}:${m.state.canPlayPause}:${m.state.canNext}:${cfg.accentHex}"
            if (!forceRebuild && musicKey == lastRenderedTabKey) {
                musicWaveView?.setPlaying(m.state.isPlaying)
                return
            }
            lastRenderedTabKey = musicKey
            holder.removeAllViews()
            focusRemainingTv = null
            focusProgressBar = null
            focusProgressFill = null
            timerDigitsView = null
            musicWaveView = null
            buildMusicExpandedView(holder, m, accent)
            return
        }

        railContainer?.visibility = View.VISIBLE
        railDividerView?.visibility = View.VISIBLE
        headerRowView?.visibility = View.VISIBLE
        headerDividerView?.visibility = View.VISIBLE

        railTasksBtn?.visibility = if (cfg.showTasks) View.VISIBLE else View.GONE
        railFocusBtn?.visibility = if (cfg.showFocusTimer) View.VISIBLE else View.GONE
        railTimerBtn?.visibility = if (cfg.showFocusTimer) View.VISIBLE else View.GONE
        openAppLabel?.text = if (isBn) "অ্যাপ খুলুন" else "Open app"

        styleRailButton(railTasksBtn, railTasksIcon, activeTab == NotchTab.TASKS, accent)
        styleRailButton(railFocusBtn, railFocusIcon, activeTab == NotchTab.FOCUS, accent)
        styleRailButton(railTimerBtn, railTimerIcon, activeTab == NotchTab.TIMER, accent)

        headerTitleView?.text = when (activeTab) {
            NotchTab.TASKS -> if (isBn) "আজকের কাজ" else "Today's Tasks"
            NotchTab.FOCUS -> if (isBn) "ফোকাস" else "Focus"
            NotchTab.TIMER -> if (isBn) "টাইমার" else "Timer"
        }

        val isFocusSession = focusState.mode == NotchFocusState.MODE_FOCUS ||
            focusState.mode == NotchFocusState.MODE_BREAK
        val isTimerSession = focusState.mode == NotchFocusState.MODE_TIMER_COUNTDOWN ||
            focusState.mode == NotchFocusState.MODE_TIMER_STOPWATCH

        val tabKey = when (activeTab) {
            NotchTab.TASKS -> {
                val tasks = store.loadTasksSnapshot(now)
                val sig = tasks.joinToString(",") { "${it.id}:${it.completed}:${it.time}:${it.title.hashCode()}" }
                "TASKS:${cfg.language}:${cfg.accentHex}:$sig"
            }
            NotchTab.FOCUS -> "FOCUS:${isFocusSession}:${focusState.running}:$focusPresetMinutes:${cfg.language}:${cfg.accentHex}"
            NotchTab.TIMER -> "TIMER:${isTimerSession}:${focusState.mode}:${focusState.running}:$timerIsCountdownMode:$timerPresetMinutes:${cfg.language}:${cfg.accentHex}"
        }

        if (!forceRebuild && tabKey == lastRenderedTabKey) {
            updateLiveFocusOrTimerViews(focusState, now, isBn)
            return
        }
        lastRenderedTabKey = tabKey

        holder.removeAllViews()
        focusRemainingTv = null
        focusProgressBar = null
        focusProgressFill = null
        timerDigitsView = null
        musicWaveView = null

        when (activeTab) {
            NotchTab.TASKS -> buildTasksTabView(holder, now, accent, isBn)
            NotchTab.FOCUS -> buildFocusTabView(holder, focusState, now, accent, isBn)
            NotchTab.TIMER -> buildTimerTabView(holder, focusState, now, accent, isBn)
        }
    }

    private fun buildMusicExpandedView(
        holder: FrameLayout,
        media: LiveNotchMedia,
        accent: Int,
    ) {
        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            )
        }

        val topRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(10)
            }
        }

        val artView = ImageView(context).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            if (media.artwork != null) {
                setImageBitmap(media.artwork)
            } else if (media.appIcon != null) {
                setImageDrawable(media.appIcon)
            }
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) {
                    outline.setRoundRect(0, 0, view.width, view.height, dp(14).toFloat())
                }
            }
            clipToOutline = true
            isClickable = true
            setOnClickListener {
                collapsePanel()
                openSourceApp(media.state.packageName)
            }
            layoutParams = LinearLayout.LayoutParams(dp(58), dp(58)).apply {
                marginEnd = dp(12)
            }
        }

        val metaCol = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        val titleTv = TextView(context).apply {
            text = media.state.title
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        }

        val artistTv = TextView(context).apply {
            text = media.state.artist.ifBlank { media.state.appName }
            setTextColor(Color.parseColor("#9CA3AF"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(2)
            }
        }

        val sourceRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(4)
            }
        }
        if (media.appIcon != null) {
            sourceRow.addView(
                ImageView(context).apply {
                    setImageDrawable(media.appIcon)
                    layoutParams = LinearLayout.LayoutParams(dp(14), dp(14)).apply {
                        marginEnd = dp(5)
                    }
                }
            )
        }
        sourceRow.addView(
            TextView(context).apply {
                text = media.state.appName
                setTextColor(Color.parseColor("#6B7280"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                maxLines = 1
            }
        )

        metaCol.addView(titleTv)
        metaCol.addView(artistTv)
        metaCol.addView(sourceRow)

        topRow.addView(artView)
        topRow.addView(metaCol)

        val wave = NotchWaveView(context, compact = false).apply {
            setAccentColor(accent)
            setPlaying(media.state.isPlaying)
            setScreenInteractive(isScreenInteractive)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(26)
            ).apply {
                bottomMargin = dp(10)
            }
        }
        musicWaveView = wave

        val controlsRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }

        val prevBtn = createMediaIconBtn(
            kind = NotchIconKind.PREV,
            sizeDp = 48,
            bgColor = Color.argb(18, 255, 255, 255),
            enabled = media.state.canPrev
        ) {
            onMediaPrev?.invoke()
        }

        val playPauseBtn = createMediaIconBtn(
            kind = if (media.state.isPlaying) NotchIconKind.PAUSE else NotchIconKind.PLAY,
            sizeDp = 56,
            bgColor = accent,
            enabled = media.state.canPlayPause,
            marginHorizontalDp = 18
        ) {
            onMediaPlayPause?.invoke()
        }

        val nextBtn = createMediaIconBtn(
            kind = NotchIconKind.NEXT,
            sizeDp = 48,
            bgColor = Color.argb(18, 255, 255, 255),
            enabled = media.state.canNext
        ) {
            onMediaNext?.invoke()
        }

        controlsRow.addView(prevBtn)
        controlsRow.addView(playPauseBtn)
        controlsRow.addView(nextBtn)

        root.addView(topRow)
        root.addView(wave)
        root.addView(controlsRow)
        holder.addView(root)
    }

    private fun createMediaIconBtn(
        kind: NotchIconKind,
        sizeDp: Int,
        bgColor: Int,
        enabled: Boolean,
        marginHorizontalDp: Int = 0,
        onClick: () -> Unit,
    ): FrameLayout = FrameLayout(context).apply {
        val px = dp(sizeDp)
        layoutParams = LinearLayout.LayoutParams(px, px).apply {
            marginStart = dp(marginHorizontalDp)
            marginEnd = dp(marginHorizontalDp)
        }
        background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(bgColor)
        }
        alpha = if (enabled) 1f else 0.35f
        isEnabled = enabled
        isClickable = enabled
        setOnClickListener {
            if (enabled) onClick()
        }
        addView(
            NotchIconView(context, kind).apply {
                setTint(Color.WHITE)
                val iconPx = dp((sizeDp * 0.44f).roundToInt())
                layoutParams = FrameLayout.LayoutParams(iconPx, iconPx, Gravity.CENTER)
            }
        )
    }

    private fun openSourceApp(pkg: String) {
        if (pkg.isBlank()) return
        try {
            val launchIntent = context.packageManager.getLaunchIntentForPackage(pkg)?.apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (launchIntent != null) {
                context.startActivity(launchIntent)
            }
        } catch (_: Throwable) {
        }
    }

    private fun buildTasksTabView(
        holder: FrameLayout,
        now: Long,
        accent: Int,
        isBn: Boolean,
    ) {
        val tasks = store.loadTasksSnapshot(now)
        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            )
        }

        if (tasks.isEmpty()) {
            val emptyTv = TextView(context).apply {
                setTextColor(Color.parseColor("#9CA3AF"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                setPadding(dp(4), dp(14), dp(4), dp(14))
                text = if (isBn) {
                    "আজ আর কোনো কাজ নেই — শান্ত মনে এগিয়ে যাও!"
                } else {
                    "No tasks left today — enjoy the calm."
                }
            }
            root.addView(emptyTv)
        } else {
            val rowMaxHeight = dp(176)
            val scroll = object : ScrollView(context) {
                override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
                    val cappedSpec = MeasureSpec.makeMeasureSpec(rowMaxHeight, MeasureSpec.AT_MOST)
                    super.onMeasure(widthMeasureSpec, cappedSpec)
                }
            }.apply {
                isVerticalScrollBarEnabled = false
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

            tasks.forEachIndexed { idx, task ->
                if (idx > 0) {
                    listCol.addView(
                        View(context).apply {
                            setBackgroundColor(Color.argb(18, 255, 255, 255))
                            layoutParams = LinearLayout.LayoutParams(
                                LinearLayout.LayoutParams.MATCH_PARENT,
                                dp(1)
                            )
                        }
                    )
                }

                val row = LinearLayout(context).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    minimumHeight = dp(48)
                    setPadding(dp(2), dp(6), dp(2), dp(6))
                    isClickable = true
                    setOnClickListener {
                        toggleTaskFromNotch(task)
                    }
                }

                val checkbox = FrameLayout(context).apply {
                    val boxSize = dp(22)
                    background = GradientDrawable().apply {
                        cornerRadius = dp(7).toFloat()
                        if (task.completed) {
                            setColor(accent)
                            setStroke(dp(1), accent)
                        } else {
                            setColor(Color.TRANSPARENT)
                            setStroke(dp(2), Color.parseColor("#6B7280"))
                        }
                    }
                    layoutParams = LinearLayout.LayoutParams(boxSize, boxSize).apply {
                        marginEnd = dp(12)
                    }
                }
                if (task.completed) {
                    checkbox.addView(
                        NotchIconView(context, NotchIconKind.CHECK).apply {
                            setTint(Color.WHITE)
                            layoutParams = FrameLayout.LayoutParams(dp(14), dp(14), Gravity.CENTER)
                        }
                    )
                }

                val titleTv = TextView(context).apply {
                    text = task.title
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                    maxLines = 1
                    ellipsize = TextUtils.TruncateAt.END
                    if (task.completed) {
                        setTextColor(Color.parseColor("#6B7280"))
                        paintFlags = paintFlags or Paint.STRIKE_THRU_TEXT_FLAG
                    } else {
                        setTextColor(Color.WHITE)
                    }
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                        marginEnd = dp(8)
                    }
                }

                row.addView(checkbox)
                row.addView(titleTv)

                if (task.time.isNotBlank()) {
                    val timeTv = TextView(context).apply {
                        text = NotchTimerMath.format12HourTime(task.time, isBn)
                        setTextColor(Color.parseColor("#9CA3AF"))
                        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                        maxLines = 1
                    }
                    row.addView(timeTv)
                }

                listCol.addView(row)
            }

            scroll.addView(listCol)
            root.addView(scroll)
        }

        root.addView(
            View(context).apply {
                setBackgroundColor(Color.argb(20, 255, 255, 255))
                layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1)).apply {
                    topMargin = dp(4)
                }
            }
        )

        val addRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(48)
            setPadding(dp(2), dp(6), dp(2), dp(2))
            isClickable = true
            setOnClickListener {
                collapsePanel()
                openPlannerAddInApp()
            }
        }
        val plusIcon = NotchIconView(context, NotchIconKind.PLUS).apply {
            setTint(accent)
            layoutParams = LinearLayout.LayoutParams(dp(18), dp(18)).apply {
                marginEnd = dp(8)
            }
        }
        val addTv = TextView(context).apply {
            text = if (isBn) "+ কাজ যোগ করুন" else "+ Add task"
            setTextColor(accent)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
        }
        addRow.addView(plusIcon)
        addRow.addView(addTv)
        root.addView(addRow)

        holder.addView(root)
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

    private fun openPlannerAddInApp() {
        store.setPendingRoute("planner_add")
        NotchEventBridge.notifyRouteRequested("planner_add")
        try {
            val intent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                putExtra("notch_route", "planner_add")
            }
            context.startActivity(intent)
        } catch (_: Throwable) {
        }
    }

    private fun buildFocusTabView(
        holder: FrameLayout,
        focusState: NotchFocusState,
        now: Long,
        accent: Int,
        isBn: Boolean,
    ) {
        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            )
        }

        val isFocusActive = focusState.mode == NotchFocusState.MODE_FOCUS ||
            focusState.mode == NotchFocusState.MODE_BREAK

        if (!isFocusActive) {
            val chipsRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = dp(12)
                }
            }

            val presets = listOf(
                25 to (if (isBn) "২৫ মি" else "25m"),
                50 to (if (isBn) "৫০ মি" else "50m"),
                90 to (if (isBn) "১ঘ ৩০মি" else "1h 30m"),
            )

            for ((mins, label) in presets) {
                val selected = focusPresetMinutes == mins
                val chip = TextView(context).apply {
                    text = label
                    gravity = Gravity.CENTER
                    minimumHeight = dp(48)
                    setTextColor(if (selected) Color.WHITE else Color.parseColor("#9CA3AF"))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                    typeface = Typeface.create("sans-serif-medium", if (selected) Typeface.BOLD else Typeface.NORMAL)
                    background = GradientDrawable().apply {
                        cornerRadius = dp(12).toFloat()
                        setColor(
                            if (selected) Color.argb(48, Color.red(accent), Color.green(accent), Color.blue(accent))
                            else Color.argb(14, 255, 255, 255)
                        )
                        setStroke(dp(1), if (selected) accent else Color.argb(26, 255, 255, 255))
                    }
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                        marginEnd = dp(8)
                    }
                    setOnClickListener {
                        focusPresetMinutes = mins
                        renderExpandedTabContent(forceRebuild = true)
                    }
                }
                chipsRow.addView(chip)
            }

            val startBtn = createActionButton(
                label = if (isBn) "ফোকাস শুরু করুন" else "Start Focus",
                bgColor = accent,
                textColor = Color.WHITE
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
            val timeTv = TextView(context).apply {
                text = NotchTimerMath.formatCompactTime(snap.remainingMs, roundUpSeconds = true, isBn = isBn)
                setTextColor(Color.WHITE)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 28f)
                typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
            }
            val titleTv = TextView(context).apply {
                text = focusState.taskTitle.ifBlank { if (isBn) "ফোকাস সেশন" else "Focus Session" }
                setTextColor(Color.parseColor("#9CA3AF"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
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

            val barBg = FrameLayout(context).apply {
                background = GradientDrawable().apply {
                    cornerRadius = dp(999).toFloat()
                    setColor(Color.argb(26, 255, 255, 255))
                }
                layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(6)).apply {
                    bottomMargin = dp(12)
                }
            }
            val barFill = View(context).apply {
                background = GradientDrawable().apply {
                    cornerRadius = dp(999).toFloat()
                    setColor(accent)
                }
                layoutParams = FrameLayout.LayoutParams(0, FrameLayout.LayoutParams.MATCH_PARENT)
            }
            barBg.addView(barFill)

            val btnRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
            }

            val pauseResumeBtn = createActionButton(
                label = if (focusState.running) {
                    if (isBn) "বিরতি" else "Pause"
                } else {
                    if (isBn) "চালিয়ে যান" else "Resume"
                },
                bgColor = Color.argb(22, 255, 255, 255),
                textColor = Color.WHITE,
                weight = 1f,
                marginEndDp = 8
            ) {
                val clickNow = System.currentTimeMillis()
                val cur = store.loadFocusState(clickNow)
                val next = if (cur.running) {
                    val paused = NotchTimerMath.pause(cur, clickNow)
                    store.enqueueAction(
                        NotchActionItem(
                            actionId = UUID.randomUUID().toString(),
                            type = "focus_pause",
                            sessionId = cur.sessionId,
                            clientTsMs = clickNow,
                        )
                    )
                    paused
                } else {
                    val resumed = NotchTimerMath.resume(cur, clickNow)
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
                    resumed
                }
                store.saveFocusState(next, syncToBlocker = true)
                NotchEventBridge.notifyFocusStateChanged(next)
                renderExpandedTabContent(forceRebuild = true)
            }

            val doneBtn = createActionButton(
                label = if (isBn) "সম্পন্ন" else "Done",
                bgColor = accent,
                textColor = Color.WHITE,
                weight = 1f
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

            root.addView(timeTv)
            root.addView(titleTv)
            root.addView(barBg)
            root.addView(btnRow)

            focusRemainingTv = timeTv
            focusProgressBar = barBg
            focusProgressFill = barFill
            updateFocusProgressFill(snap.progressFraction)
        }

        holder.addView(root)
    }

    private fun buildTimerTabView(
        holder: FrameLayout,
        focusState: NotchFocusState,
        now: Long,
        accent: Int,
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

        val modeRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(Color.argb(14, 255, 255, 255))
            }
            setPadding(dp(3), dp(3), dp(3), dp(3))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(10)
            }
        }

        val cdBtn = TextView(context).apply {
            text = if (isBn) "কাউন্টডাউন" else "Countdown"
            gravity = Gravity.CENTER
            minimumHeight = dp(38)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.create("sans-serif-medium", if (effectiveCountdown) Typeface.BOLD else Typeface.NORMAL)
            setTextColor(if (effectiveCountdown) Color.WHITE else Color.parseColor("#9CA3AF"))
            background = if (effectiveCountdown) GradientDrawable().apply {
                cornerRadius = dp(10).toFloat()
                setColor(accent)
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
            minimumHeight = dp(38)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.create("sans-serif-medium", if (!effectiveCountdown) Typeface.BOLD else Typeface.NORMAL)
            setTextColor(if (!effectiveCountdown) Color.WHITE else Color.parseColor("#9CA3AF"))
            background = if (!effectiveCountdown) GradientDrawable().apply {
                cornerRadius = dp(10).toFloat()
                setColor(accent)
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
                    bottomMargin = dp(10)
                }
            }
            for (mins in listOf(5, 10, 15, 25, 45)) {
                val sel = timerPresetMinutes == mins
                val chip = TextView(context).apply {
                    text = if (isBn) "${NotchTimerMath.toBanglaDigits(mins.toString())}মি" else "${mins}m"
                    gravity = Gravity.CENTER
                    minimumHeight = dp(38)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    setTextColor(if (sel) Color.WHITE else Color.parseColor("#9CA3AF"))
                    background = GradientDrawable().apply {
                        cornerRadius = dp(10).toFloat()
                        setColor(if (sel) Color.argb(46, Color.red(accent), Color.green(accent), Color.blue(accent)) else Color.argb(12, 255, 255, 255))
                        setStroke(dp(1), if (sel) accent else Color.argb(24, 255, 255, 255))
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
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(46)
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
            bgColor = accent,
            textColor = Color.WHITE,
            weight = 1f,
            marginEndDp = if (isTimerActive) 8 else 0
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
                bgColor = Color.argb(22, 255, 255, 255),
                textColor = Color.WHITE,
                weight = 1f
            ) {
                val resetNow = System.currentTimeMillis()
                val idle = NotchFocusState(mode = NotchFocusState.MODE_IDLE, updatedAtWallMs = resetNow)
                store.saveFocusState(idle, syncToBlocker = true)
                NotchEventBridge.notifyFocusStateChanged(idle)
                renderExpandedTabContent(forceRebuild = true)
            }
            controlsRow.addView(resetBtn)
        }

        root.addView(controlsRow)
        holder.addView(root)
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
        minimumHeight = dp(48)
        setPadding(dp(12), dp(8), dp(12), dp(8))
        setTextColor(textColor)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
        typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
        background = GradientDrawable().apply {
            cornerRadius = dp(14).toFloat()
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

    private fun updateLiveFocusOrTimerViews(
        focusState: NotchFocusState,
        now: Long,
        isBn: Boolean,
    ) {
        val snap = NotchTimerMath.compute(focusState, now)
        if (activeTab == NotchTab.FOCUS && focusRemainingTv != null) {
            focusRemainingTv?.text = NotchTimerMath.formatCompactTime(snap.remainingMs, roundUpSeconds = true, isBn = isBn)
            updateFocusProgressFill(snap.progressFraction)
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

    private fun updateFocusProgressFill(fraction: Float) {
        val bar = focusProgressBar ?: return
        val fill = focusProgressFill ?: return
        bar.post {
            val totalW = bar.width
            if (totalW > 0) {
                val targetW = (totalW * fraction.coerceIn(0f, 1f)).roundToInt()
                if (fill.layoutParams.width != targetW) {
                    fill.layoutParams = (fill.layoutParams as FrameLayout.LayoutParams).apply {
                        width = targetW
                    }
                }
            }
        }
    }

    private fun styleRailButton(
        btn: FrameLayout?,
        icon: NotchIconView?,
        selected: Boolean,
        accent: Int,
    ) {
        if (btn == null || icon == null) return
        if (selected) {
            btn.background = GradientDrawable().apply {
                cornerRadius = dp(14).toFloat()
                setColor(Color.argb(42, Color.red(accent), Color.green(accent), Color.blue(accent)))
            }
            icon.setTint(accent)
        } else {
            btn.background = null
            icon.setTint(Color.parseColor("#9CA3AF"))
        }
    }

    private fun updateWindowPosition(cfg: NotchConfig) {
        val params = layoutParams ?: return
        val root = rootFrame ?: return
        val nextY = computeTopInsetPx(cfg)
        if (params.y != nextY) {
            params.y = nextY
            try {
                wm?.updateViewLayout(root, params)
            } catch (_: Throwable) {
            }
        }
    }

    private fun refreshContent() {
        val pill = pillContainer ?: return
        val glory = gloryView ?: return
        val artView = pillArtView ?: return
        val rightText = pillRightText ?: return
        val miniWave = pillMiniWave ?: return
        val promptLine = promptLineView ?: return

        val cfg = store.loadConfig()
        val now = System.currentTimeMillis()
        val isBn = cfg.language == "bn"
        val accent = parseAccentColor(cfg.accentHex)

        glory.setAccentColor(accent)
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
                        sessionId = completedSession,
                        elapsedSeconds = elapsedSec,
                        durationMinutes = (elapsedSec / 60L).toInt(),
                        clientTsMs = now,
                    )
                )
            }
            priorityAlertText = if (completedMode == NotchFocusState.MODE_FOCUS) {
                if (isBn) "ফোকাস সম্পন্ন!" else "Focus complete!"
            } else {
                if (isBn) "টাইমার শেষ!" else "Timer finished!"
            }
            priorityAlertUntilMs = now + 4500L
            NotchEventBridge.notifyFocusStateChanged(idle)
            focusState = idle
            timerSnap = NotchTimerMath.compute(idle, now)
        }

        val tasks = store.loadTasksSnapshot(now)
        val pendingCount = tasks.count { !it.completed }
        val showTimer = cfg.showFocusTimer && timerSnap.active
        val isFocusMode = focusState.mode == NotchFocusState.MODE_FOCUS ||
            focusState.mode == NotchFocusState.MODE_BREAK

        val hasAlert = now < priorityAlertUntilMs && !priorityAlertText.isNullOrBlank()
        val musicActive = !hasAlert && isMusicModeActive(cfg, now)

        if (musicActive) {
            val m = currentMedia!!
            glory.visibility = View.GONE
            artView.visibility = View.VISIBLE
            if (m.artwork != null) {
                artView.setImageBitmap(m.artwork)
            } else if (m.appIcon != null) {
                artView.setImageDrawable(m.appIcon)
            }
            rightText.text = m.state.title
            rightText.maxWidth = dp(130)
            rightText.ellipsize = TextUtils.TruncateAt.MARQUEE
            rightText.marqueeRepeatLimit = -1
            rightText.isSingleLine = true
            rightText.isSelected = true

            miniWave.visibility = View.VISIBLE
            miniWave.setAccentColor(accent)
            miniWave.setPlaying(m.state.isPlaying)
            pill.setPadding(dp(8), dp(4), dp(10), dp(4))
        } else {
            artView.visibility = View.GONE
            miniWave.visibility = View.GONE
            rightText.maxWidth = Integer.MAX_VALUE
            rightText.ellipsize = TextUtils.TruncateAt.END
            rightText.isSelected = false

            glory.visibility = if (cfg.showGlory) View.VISIBLE else View.GONE
            glory.setFocusRing(
                show = cfg.showGlory && showTimer && isFocusMode && timerSnap.isCountdown,
                progressFraction = timerSnap.progressFraction
            )

            if (hasAlert) {
                rightText.text = priorityAlertText
            } else if (showTimer) {
                val timeMs = if (timerSnap.isCountdown) timerSnap.remainingMs else timerSnap.elapsedMs
                rightText.text = NotchTimerMath.formatCompactTime(timeMs, roundUpSeconds = timerSnap.isCountdown, isBn = isBn)
            } else if (cfg.showTasks) {
                rightText.text = if (isBn) {
                    "${NotchTimerMath.toBanglaDigits(pendingCount.toString())} কাজ"
                } else {
                    if (pendingCount == 1) "1 task" else "$pendingCount tasks"
                }
            } else {
                rightText.text = "Focentia"
            }

            if (cfg.showGlory) {
                pill.setPadding(dp(8), dp(4), dp(12), dp(4))
            } else {
                pill.setPadding(dp(12), dp(4), dp(12), dp(4))
            }

            val hasOverdue = tasks.any { NotchTimerMath.isTaskOverdue(it, now) }
            val isRecentComplete = (now - store.getLastTaskCompletionBounceMs()) in 0L..3500L
            val nextMood = when {
                hasAlert || isRecentComplete -> NotchGloryMood.TASK_COMPLETED
                showTimer && isFocusMode -> NotchGloryMood.FOCUS
                NotchTimerMath.isLateNight(now) -> NotchGloryMood.SLEEPY
                hasOverdue -> NotchGloryMood.OVERDUE
                else -> NotchGloryMood.IDLE
            }
            glory.setMood(nextMood)
        }

        if (!isExpanded) {
            val missingNotifications = !NotchPermissionsHelper.hasNotificationsPermission(context)
            val missingMusicAccess = cfg.musicInNotch && !NotchPermissionsHelper.hasNotificationListenerPermission(context)
            if (missingNotifications || missingMusicAccess) {
                promptLine.text = if (isBn) {
                    "অনুমতি বাকি — সেটিংস খুলতে ট্যাপ করো"
                } else {
                    "Permission needed — tap to open settings"
                }
                promptLine.visibility = View.VISIBLE
            } else {
                promptLine.visibility = View.GONE
            }
        } else {
            promptLine.visibility = View.GONE
            renderExpandedTabContent(forceRebuild = false)
        }
    }

    private fun computeTopInsetPx(cfg: NotchConfig): Int {
        var topInset = 0
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && wm != null) {
            try {
                val metrics = wm.currentWindowMetrics
                val insets = metrics.windowInsets.getInsetsIgnoringVisibility(
                    WindowInsets.Type.statusBars() or WindowInsets.Type.displayCutout()
                )
                topInset = insets.top
            } catch (_: Throwable) {
            }
        }
        if (topInset <= 0) {
            val resId = context.resources.getIdentifier("status_bar_height", "dimen", "android")
            if (resId > 0) {
                topInset = context.resources.getDimensionPixelSize(resId)
            }
        }
        if (topInset <= 0) {
            topInset = dp(28)
        }
        return (topInset + dp(cfg.verticalOffsetDp)).coerceAtLeast(topInset)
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

    private fun openNotchSettingsInApp() {
        store.setPendingRoute("settings_notch")
        NotchEventBridge.notifyRouteRequested("settings_notch")
        try {
            val intent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                putExtra("notch_route", "settings_notch")
            }
            context.startActivity(intent)
        } catch (_: Throwable) {
        }
    }

    private fun parseAccentColor(hex: String): Int {
        return try {
            Color.parseColor(hex)
        } catch (_: Throwable) {
            Color.parseColor("#5B8DEF")
        }
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            context.resources.displayMetrics
        ).roundToInt()
}
