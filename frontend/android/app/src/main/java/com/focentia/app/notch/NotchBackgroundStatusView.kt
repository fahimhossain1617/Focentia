package com.focentia.app.notch

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.roundToInt

/**
 * Pure priority policy for the background status notch (Section F7), unit-tested cleanly.
 */
object NotchBackgroundStatusPolicy {
    enum class Kind {
        HIDDEN,
        ERROR,
        SOCIAL_ALERT,
        ANSWER_READY,
        JOB_RUNNING,
    }

    data class Snapshot(
        val kind: Kind,
        val previousLine: String = "",
        val currentLine: String = "",
        val jobState: NotchJobState = NotchJobState.QUEUED,
    )

    const val ERROR_AUTO_HIDE_MS = 8_000L
    const val SOCIAL_ALERT_MS = 4_000L
    const val ANSWER_READY_MS = 6_000L

    fun resolve(
        focentiaInFront: Boolean,
        errorText: String?,
        errorVisible: Boolean,
        socialAlertText: String?,
        socialAlertVisible: Boolean,
        answerReadyVisible: Boolean,
        answerReadyLabel: String,
        activeJob: NotchJob?,
        isScreenSharing: Boolean = false,
        isOverlayExpanded: Boolean = false,
        jobSource: String = "app",
    ): Snapshot {
        // F8 & Issue 7B: Hide when Focentia is in front, during Screen Share / open Notch panel,
        // or when the job did not originate inside the Focentia app ("notch", "voice", "pencil").
        if (focentiaInFront || isScreenSharing || isOverlayExpanded || jobSource != "app") {
            return Snapshot(Kind.HIDDEN)
        }

        // F7 Priority 1: error (stays until tapped or 8s)
        if (errorVisible && !errorText.isNullOrBlank()) {
            return Snapshot(
                kind = Kind.ERROR,
                previousLine = "Glory AI",
                currentLine = errorText.trim(),
                jobState = NotchJobState.ERROR,
            )
        }

        // F7 Priority 2: social alert (4s while a job runs, then return to job status)
        if (socialAlertVisible && !socialAlertText.isNullOrBlank() && activeJob != null && !activeJob.state.isTerminal) {
            return Snapshot(
                kind = Kind.SOCIAL_ALERT,
                previousLine = "Social Time",
                currentLine = socialAlertText.trim(),
                jobState = activeJob.state,
            )
        }

        // F7 Priority 3: answer ready (6s, tap opens panel with that answer)
        if (answerReadyVisible) {
            return Snapshot(
                kind = Kind.ANSWER_READY,
                previousLine = activeJob?.previousLabel?.ifBlank { "Glory AI" } ?: "Glory AI",
                currentLine = answerReadyLabel.ifBlank { "Reply ready" },
                jobState = NotchJobState.DONE,
            )
        }

        // F7 Priority 4: job running and Focentia not in front
        if (activeJob != null && !activeJob.state.isTerminal) {
            return Snapshot(
                kind = Kind.JOB_RUNNING,
                previousLine = activeJob.previousLabel,
                currentLine = activeJob.label.ifBlank { "Thinking" },
                jobState = activeJob.state,
            )
        }

        // F7 Priority 5: nothing -> hidden, window removed
        return Snapshot(Kind.HIDDEN)
    }
}

/**
 * Pure black (#000000) top-edge concave-shoulder background status notch (Section F1–F9).
 * Completely independent from the Side Notch. Appears only while there is something to show
 * and removes its WindowManager view completely when hidden.
 */
class NotchBackgroundStatusController(
    private val context: Context,
    private val onTapOpenPanel: () -> Unit,
) {
    private val wm = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
    private val mainHandler = Handler(Looper.getMainLooper())

    private var windowRoot: NotchConcaveContainer? = null
    private var prevLineTv: TextView? = null
    private var currentLineTv: TextView? = null
    private var loaderView: NotchLatticeLoaderView? = null
    private var currentParams: WindowManager.LayoutParams? = null
    private var currentKind: NotchBackgroundStatusPolicy.Kind = NotchBackgroundStatusPolicy.Kind.HIDDEN
    private var isShowing = false

    private var errorText: String? = null
    private var errorVisible = false
    private var errorClearTask: Runnable? = null

    private var socialAlertText: String? = null
    private var socialAlertVisible = false
    private var socialClearTask: Runnable? = null

    private var answerReadyVisible = false
    private var answerReadyLabel = "Reply ready"
    private var answerClearTask: Runnable? = null

    private var focentiaInFront = false
    private var latestJob: NotchJob? = null
    private var widthAnimator: ValueAnimator? = null

    private val jobSubscriber = object : NotchJobManager.Subscriber {
        override fun onSnapshot(job: NotchJob?) {
            mainHandler.post {
                latestJob = job
                if (job != null && job.source == "app") {
                    if (job.state == NotchJobState.DONE) {
                        showAnswerReady(job.label.ifBlank { "Reply ready" })
                    } else if (job.state == NotchJobState.ERROR) {
                        showError(job.error.ifBlank { "Failed • Tap to retry" })
                    }
                }
                render()
            }
        }

        override fun onEvent(event: NotchJobEvent, job: NotchJob) {
            mainHandler.post {
                latestJob = job
                if (job.source != "app") {
                    render()
                    return@post
                }
                when (event.state) {
                    NotchJobState.DONE -> showAnswerReady(event.label.ifBlank { "Reply ready" })
                    NotchJobState.ERROR -> showError(event.error ?: event.label.ifBlank { "Failed • Tap to retry" })
                    else -> {
                        if (errorVisible) clearError()
                        render()
                    }
                }
            }
        }
    }

    fun start() {
        activeControllers.add(this)
        NotchJobManager.subscribe(jobSubscriber)
    }

    fun stop() {
        activeControllers.remove(this)
        NotchJobManager.unsubscribe(jobSubscriber)
        clearAllTimers()
        removeWindowImmediate()
    }

    fun setFocentiaInFront(inFront: Boolean) {
        if (focentiaInFront == inFront) return
        focentiaInFront = inFront
        mainHandler.post { render() }
    }

    fun showSocialAlert(text: String) {
        if (latestJob == null || latestJob?.state?.isTerminal == true) return
        socialAlertText = text
        socialAlertVisible = true
        socialClearTask?.let { mainHandler.removeCallbacks(it) }
        val task = Runnable {
            socialAlertVisible = false
            socialAlertText = null
            render()
        }
        socialClearTask = task
        mainHandler.postDelayed(task, NotchBackgroundStatusPolicy.SOCIAL_ALERT_MS)
        mainHandler.post { render() }
    }

    private fun showError(msg: String) {
        errorText = msg
        errorVisible = true
        errorClearTask?.let { mainHandler.removeCallbacks(it) }
        val task = Runnable {
            errorVisible = false
            errorText = null
            render()
        }
        errorClearTask = task
        mainHandler.postDelayed(task, NotchBackgroundStatusPolicy.ERROR_AUTO_HIDE_MS)
        render()
    }

    private fun clearError() {
        errorVisible = false
        errorText = null
        errorClearTask?.let { mainHandler.removeCallbacks(it) }
        errorClearTask = null
    }

    private fun showAnswerReady(label: String) {
        answerReadyLabel = label
        answerReadyVisible = true
        answerClearTask?.let { mainHandler.removeCallbacks(it) }
        val task = Runnable {
            answerReadyVisible = false
            render()
        }
        answerClearTask = task
        mainHandler.postDelayed(task, NotchBackgroundStatusPolicy.ANSWER_READY_MS)
        render()
    }

    private fun clearAllTimers() {
        errorClearTask?.let { mainHandler.removeCallbacks(it) }
        socialClearTask?.let { mainHandler.removeCallbacks(it) }
        answerClearTask?.let { mainHandler.removeCallbacks(it) }
        errorClearTask = null
        socialClearTask = null
        answerClearTask = null
        widthAnimator?.cancel()
        widthAnimator = null
    }

    private fun render() {
        val isSharingNow = NotchScreenShareManager.isSharing
        val isPanelOpen = isOverlayPanelExpanded
        val snap = NotchBackgroundStatusPolicy.resolve(
            focentiaInFront = focentiaInFront,
            errorText = errorText,
            errorVisible = errorVisible,
            socialAlertText = socialAlertText,
            socialAlertVisible = socialAlertVisible,
            answerReadyVisible = answerReadyVisible,
            answerReadyLabel = answerReadyLabel,
            activeJob = latestJob,
            isScreenSharing = isSharingNow,
            isOverlayExpanded = isPanelOpen,
            jobSource = latestJob?.source ?: "app",
        )

        if (snap.kind == NotchBackgroundStatusPolicy.Kind.HIDDEN) {
            if (isSharingNow || isPanelOpen) {
                removeWindowImmediate()
            } else if (isShowing) {
                animateOutAndRemove()
            }
            return
        }

        // F9: Without overlay permission, fall back strictly to foreground-service notification label
        if (!NotchPermissionsHelper.hasOverlayPermission(context)) {
            NotchService.updateJobNotificationLabel(context, snap.currentLine)
            removeWindowImmediate()
            return
        }

        currentKind = snap.kind
        ensureWindow()
        updateContent(snap)
    }

    private fun cutoutTopInsetPx(): Int {
        val manager = wm ?: return dp(28)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                val insets = manager.currentWindowMetrics.windowInsets
                val statusTop = insets.getInsetsIgnoringVisibility(WindowInsets.Type.statusBars()).top
                val cutoutTop = insets.displayCutout?.safeInsetTop ?: 0
                return maxOf(statusTop, cutoutTop, dp(24))
            } catch (_: Throwable) {
            }
        }
        val resId = context.resources.getIdentifier("status_bar_height", "dimen", "android")
        return if (resId > 0) context.resources.getDimensionPixelSize(resId) else dp(28)
    }

    private fun ensureWindow() {
        if (windowRoot != null) return
        val manager = wm ?: return
        val insetTop = cutoutTopInsetPx()
        val bodyH = dp(56)
        val totalH = insetTop + bodyH
        val initW = dp(220)

        val container = NotchConcaveContainer(context, dp(16).toFloat(), dp(22).toFloat()).apply {
            pivotY = 0f
            scaleY = 0.05f
            alpha = 0f
            setOnClickListener {
                if (currentKind == NotchBackgroundStatusPolicy.Kind.ERROR) {
                    clearError()
                }
                if (currentKind == NotchBackgroundStatusPolicy.Kind.ANSWER_READY) {
                    answerReadyVisible = false
                    answerClearTask?.let { mainHandler.removeCallbacks(it) }
                }
                render()
                onTapOpenPanel()
            }
        }

        val contentCol = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(24), insetTop, dp(24), dp(8))
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            )
        }

        val prevTv = TextView(context).apply {
            setTextColor(Color.parseColor("#8A8A8E"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            gravity = Gravity.CENTER
        }
        val row2 = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { topMargin = dp(2) }
        }
        val loader = NotchLatticeLoaderView(
            context = context,
            dotColor = NotchLatticeLoaderView.COLOR_IN_APP_DARK,
            cellSizeDp = 4f,
            gapDp = 1f,
        ).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { marginEnd = dp(8) }
        }
        val curTv = TextView(context).apply {
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        }
        row2.addView(loader)
        row2.addView(curTv)
        contentCol.addView(prevTv)
        contentCol.addView(row2)
        container.addView(contentCol)

        val windowType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }
        val lp = WindowManager.LayoutParams(
            initW,
            totalH,
            0,
            0,
            windowType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                } else {
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                }
            }
        }

        try {
            manager.addView(container, lp)
            windowRoot = container
            currentParams = lp
            prevLineTv = prevTv
            currentLineTv = curTv
            loaderView = loader
            isShowing = true

            // F6: Enter growing down from top edge (220ms ease-out)
            container.animate()
                .scaleY(1f)
                .alpha(1f)
                .setDuration(220L)
                .setInterpolator(DecelerateInterpolator())
                .start()
        } catch (_: Throwable) {
            windowRoot = null
            isShowing = false
        }
    }

    private fun updateContent(snap: NotchBackgroundStatusPolicy.Snapshot) {
        val prevTv = prevLineTv ?: return
        val curTv = currentLineTv ?: return
        val loader = loaderView ?: return
        val root = windowRoot ?: return
        val lp = currentParams ?: return

        loader.setStateForJob(snap.jobState, snap.currentLine, isDark = true)

        val prevText = snap.previousLine
        val curText = snap.currentLine
        if (prevTv.text?.toString() != prevText || curTv.text?.toString() != curText) {
            // F6: Label crossfade 150ms
            prevTv.animate().alpha(0f).setDuration(75L).withEndAction {
                prevTv.text = prevText
                prevTv.visibility = if (prevText.isBlank()) View.GONE else View.VISIBLE
                prevTv.animate().alpha(1f).setDuration(75L).start()
            }.start()
            curTv.animate().alpha(0f).setDuration(75L).withEndAction {
                curTv.text = curText
                curTv.animate().alpha(1f).setDuration(75L).start()
            }.start()
        }

        // Fit content width between 200dp and 300dp with 200ms animation
        val paintW = maxOf(
            prevTv.paint.measureText(prevText),
            curTv.paint.measureText(curText) + dp(24),
        )
        val targetW = (paintW + dp(64)).roundToInt().coerceIn(dp(200), dp(300))
        if (lp.width != targetW) {
            widthAnimator?.cancel()
            widthAnimator = ValueAnimator.ofInt(lp.width, targetW).apply {
                duration = 200L
                addUpdateListener { anim ->
                    lp.width = anim.animatedValue as Int
                    try {
                        wm?.updateViewLayout(root, lp)
                    } catch (_: Throwable) {
                    }
                }
                start()
            }
        }
    }

    private fun animateOutAndRemove() {
        val root = windowRoot ?: return
        isShowing = false
        widthAnimator?.cancel()
        // F6: Exit shrinks up (180ms) and removes window completely
        root.animate()
            .scaleY(0.05f)
            .alpha(0f)
            .setDuration(180L)
            .withEndAction { removeWindowImmediate() }
            .start()
    }

    private fun removeWindowImmediate() {
        val v = windowRoot ?: return
        windowRoot = null
        prevLineTv = null
        currentLineTv = null
        loaderView = null
        currentParams = null
        isShowing = false
        try {
            wm?.removeViewImmediate(v)
        } catch (_: Throwable) {
        }
    }

    private fun dp(v: Int): Int = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        v.toFloat(),
        context.resources.displayMetrics,
    ).roundToInt()

    /**
     * Exact Section F2 concave-shoulder black notch path:
     * M0,0 C s*0.55,0 s,s*0.45 s,s L s,H-r Q s,H s+r,H L W-s-r,H Q W-s,H W-s,H-r
     * L W-s,s C W-s,s*0.45 W-s*0.55,0 W,0 Z
     */
    private class NotchConcaveContainer(
        context: Context,
        private val s: Float,
        private val r: Float,
    ) : FrameLayout(context) {
        private val path = Path()
        private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.BLACK
            style = Paint.Style.FILL
        }

        init {
            setWillNotDraw(false)
        }

        override fun onDraw(canvas: Canvas) {
            val w = width.toFloat()
            val h = height.toFloat()
            if (w <= 0f || h <= 0f) return
            val sClamped = s.coerceAtMost(w * 0.25f)
            val rClamped = r.coerceAtMost((h - sClamped).coerceAtLeast(0f))
            path.reset()
            path.moveTo(0f, 0f)
            path.cubicTo(sClamped * 0.55f, 0f, sClamped, sClamped * 0.45f, sClamped, sClamped)
            path.lineTo(sClamped, h - rClamped)
            path.quadTo(sClamped, h, sClamped + rClamped, h)
            path.lineTo(w - sClamped - rClamped, h)
            path.quadTo(w - sClamped, h, w - sClamped, h - rClamped)
            path.lineTo(w - sClamped, sClamped)
            path.cubicTo(w - sClamped, sClamped * 0.45f, w - sClamped * 0.55f, 0f, w, 0f)
            path.close()
            canvas.drawPath(path, fillPaint)
            super.onDraw(canvas)
        }
    }

    companion object {
        @Volatile
        private var isOverlayPanelExpanded: Boolean = false
        private val activeControllers = java.util.concurrent.CopyOnWriteArraySet<NotchBackgroundStatusController>()

        fun setOverlayExpanded(expanded: Boolean) {
            if (isOverlayPanelExpanded == expanded) return
            isOverlayPanelExpanded = expanded
            refreshActive()
        }

        fun refreshActive() {
            for (ctrl in activeControllers) {
                ctrl.mainHandler.post { ctrl.render() }
            }
        }
    }
}
