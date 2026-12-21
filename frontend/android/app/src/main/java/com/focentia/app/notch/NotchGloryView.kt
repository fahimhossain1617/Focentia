package com.focentia.app.notch

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.AnimatorSet
import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.View
import android.view.animation.AccelerateDecelerateInterpolator
import android.view.animation.DecelerateInterpolator
import android.view.animation.LinearInterpolator
import android.view.animation.OvershootInterpolator
import android.view.animation.PathInterpolator
import com.focentia.app.BuildConfig
import java.util.Random
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/**
 * Native Canvas rendering of Glory for Focentia Notch:
 * - Full expressive mood set including HAPPY_AWAKE, SLEEPY, WORRIED, CUTE_ANGRY,
 *   DRINKING, DIZZY, JUGGLING, TYPING, YAWN, PEEKING, HUMMING, and all existing moods.
 * - Single unified [NotchGloryIdleScheduler] for calm, varied, non-repetitive idle life:
 *   small actions (3-8s), big actions (5-10m: side-to-side drift with holds, rare dizzy swirl),
 *   and special play actions (10-20m: juggling, typing, yawn, peek, hum).
 * - Smooth cubic ease-in-out motion with eyes-lead / head-follows delay (~55ms).
 * - Low-cost subtle breathing/floating loop paused immediately on screen-off or detach.
 * - Eased "looking at you" downward gaze for in-app scrolling/typing and tracked social apps.
 */
class NotchGloryView(context: Context) : View(context) {

    private var accentColor: Int = Color.parseColor("#5B8DEF")
    private var isDarkSurface: Boolean = false
    private var focusProgress: Float = 0f
    private var showProgressRing: Boolean = false
    private var mood: NotchGloryMood = NotchGloryMood.IDLE
    private var tempMoodStartedAtMs: Long = 0L
    private var activePlayMood: NotchGloryMood? = null
    private var movementEnabled: Boolean = true
    private var screenInteractive: Boolean = true
    private var restingMode: Boolean = false
    private var idlePlayAllowed: Boolean = true
    private var isBusyWithMessageOrTimer: Boolean = false
    private var maxHorizontalSlidePx: Float = 0f

    // External "looking at you" gaze hint (in-app typing/scrolling or social app passive gaze)
    private var baseGazeY: Float = 0f
    private var socialPassiveGaze: Boolean = false

    // Debug-only overrides (strictly disabled when !BuildConfig.DEBUG)
    private var debugMoodOverride: NotchGloryMood? = null
    private var debugMoodIndex: Int = -1
    private var debugOverrideUntilMs: Long = 0L

    // Animated pose state
    private var gazeX: Float = 0f
    private var gazeY: Float = 0f
    private var blinkProgress: Float = 0f
    private var bounceOffsetPx: Float = 0f
    private var breathScale: Float = 1f
    private var floatOffsetPx: Float = 0f
    private var headTiltDeg: Float = 0f
    private var facePopScale: Float = 1f
    private var playPhase: Float = 0f // 0..1 loop for dizzy / juggling / typing / yawn / peek / hum
    private var isTalking: Boolean = false
    private var talkingPhase: Float = 0f
    private var isPreMessageTyping: Boolean = false
    private var preTypingPhase: Float = 0f
    private var nightPeeking: Boolean = false
    private var wakeAlertUntilMs: Long = 0L

    private val animHandler = Handler(Looper.getMainLooper())
    private val rng = Random()
    private val idleScheduler = NotchGloryIdleScheduler(rng)
    private var isAttached = false

    private val easeInOut = PathInterpolator(0.42f, 0f, 0.58f, 1f)
    private val softEaseOut = PathInterpolator(0.22f, 1f, 0.36f, 1f)

    private var bounceAnimator: ValueAnimator? = null
    private var gazeAnimator: ValueAnimator? = null
    private var blinkAnimator: ValueAnimator? = null
    private var breathAnimator: ValueAnimator? = null
    private var tiltAnimator: ValueAnimator? = null
    private var facePopAnimator: ValueAnimator? = null
    private var driftAnimatorSet: AnimatorSet? = null
    private var playLoopAnimator: ValueAnimator? = null
    private var eyeRollAnimator: ValueAnimator? = null
    private var talkingAnimator: ValueAnimator? = null
    private var preTypingAnimator: ValueAnimator? = null

    private fun isPassiveIdleMood(m: NotchGloryMood): Boolean =
        m == NotchGloryMood.IDLE || m == NotchGloryMood.SLEEPY || m == NotchGloryMood.OVERDUE

    private val idleTickRunnable = object : Runnable {
        override fun run() {
            if (!canAnimate()) return
            val nowMs = System.currentTimeMillis()
            // Safety timeout: never leave any temporary non-focus expression stuck
            if (!isPassiveIdleMood(mood) &&
                mood != NotchGloryMood.FOCUS &&
                !isBusyWithMessageOrTimer &&
                tempMoodStartedAtMs > 0L &&
                (nowMs - tempMoodStartedAtMs) >= NotchBehaviorConfig.TEMP_FACE_SAFETY_TIMEOUT_MS
            ) {
                setMood(NotchGloryMood.IDLE)
            }
            if (nowMs > debugOverrideUntilMs) {
                if (restingMode) {
                    // Battery-friendly resting state: pause idle scheduler while faded/tucked
                    return
                }
                val busyForIdle = isBusyWithMessageOrTimer || !isPassiveIdleMood(mood)
                val action = idleScheduler.tick(
                    nowMs = nowMs,
                    isScreenOn = screenInteractive,
                    isVisible = visibility == VISIBLE && isAttached,
                    isBusyWithMessageOrTimer = busyForIdle,
                    canSlideHorizontally = idlePlayAllowed && maxHorizontalSlidePx >= 6f,
                )
                if (action != null) {
                    executeIdleAction(action)
                } else if (mood == NotchGloryMood.SLEEPY && nowMs > wakeAlertUntilMs && rng.nextInt(10) == 0) {
                    // Occasional gentle sleepy peek
                    nightPeeking = true
                    animateGazeTo(if (rng.nextBoolean()) -0.35f else 0.35f, 0.08f)
                    invalidate()
                    animHandler.removeCallbacks(resetMicroRunnable)
                    animHandler.postDelayed(resetMicroRunnable, 1_400L)
                } else if ((mood == NotchGloryMood.FOCUS || mood == NotchGloryMood.WORRIED || mood == NotchGloryMood.CUTE_ANGRY) &&
                    rng.nextInt(7) == 0
                ) {
                    // Calm natural blink during focus or social mood
                    triggerBlink()
                }
            }
            animHandler.postDelayed(this, IDLE_SCHEDULER_POLL_MS)
        }
    }

    private val clearPlayMoodRunnable = Runnable {
        stopPlayLoop()
        activePlayMood = null
        animateGazeTo(0f, baseGazeY)
        scheduleHeadFollowTilt(0f)
        settlePositionToOrigin()
        invalidate()
    }

    private val clearDebugMoodRunnable = Runnable {
        debugMoodOverride = null
        debugOverrideUntilMs = 0L
        stopPlayLoop()
        activePlayMood = null
        animateGazeTo(0f, baseGazeY)
        scheduleHeadFollowTilt(0f)
        settlePositionToOrigin()
        invalidate()
    }

    private val resetMicroRunnable = Runnable {
        nightPeeking = false
        animateGazeTo(0f, baseGazeY)
        scheduleHeadFollowTilt(0f)
        invalidate()
    }

    // Paints
    private val ringTrackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = Color.argb(40, 34, 58, 94)
    }
    private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        color = accentColor
    }
    private val lightContrastShadowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = Color.argb(44, 30, 41, 59)
    }
    private val orbPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val orbStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = Color.argb(140, 100, 116, 139)
    }
    private val specularPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(195, 255, 255, 255)
    }
    private val blushPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val eyePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#080D1A")
    }
    private val irisPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(115, 2, 132, 199)
    }
    private val glintPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
    }
    private val browPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        color = Color.parseColor("#334155")
    }
    private val mouthPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        color = Color.parseColor("#0F172A")
    }
    private val mouthFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = Color.parseColor("#FF4D79")
    }
    private val mouthDarkFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = Color.parseColor("#0B1328")
    }
    private val waterDropPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = Color.parseColor("#38BDF8")
    }
    private val waterDropHighlightPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = Color.argb(210, 224, 242, 254)
    }
    private val waterDropStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = Color.parseColor("#0284C7")
    }
    private val propAccentPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private val propStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }

    private val ringRect = RectF()
    private val mouthPath = Path()
    private val browPath = Path()
    private val dropPath = Path()
    private var lastRadius = -1f
    private var lastCx = -1f
    private var lastCy = -1f

    fun setAccentColor(color: Int) {
        if (accentColor != color) {
            accentColor = color
            ringPaint.color = color
            invalidate()
        }
    }

    fun setDarkSurface(dark: Boolean) {
        if (isDarkSurface != dark) {
            isDarkSurface = dark
            ringTrackPaint.color = if (dark) Color.argb(45, 255, 255, 255) else Color.argb(42, 34, 58, 94)
            orbStrokePaint.color = if (dark) Color.argb(95, 148, 163, 184) else Color.argb(150, 71, 85, 105)
            invalidate()
        }
    }

    fun setFocusRing(show: Boolean, progressFraction: Float) {
        val clamped = progressFraction.coerceIn(0f, 1f)
        if (showProgressRing != show || abs(focusProgress - clamped) > 0.004f) {
            showProgressRing = show
            focusProgress = clamped
            invalidate()
        }
    }

    /**
     * Tells Glory whether a notch message, timer, or warning is currently visible.
     * Messages ALWAYS win: any active idle action yields smoothly and resumes afterwards.
     */
    fun setIdlePlayConfig(allowed: Boolean, maxSlidePx: Float) {
        val safeRange = maxSlidePx.coerceAtLeast(0f)
        val nowBusy = !allowed
        val changed = idlePlayAllowed != allowed ||
            isBusyWithMessageOrTimer != nowBusy ||
            abs(maxHorizontalSlidePx - safeRange) > 1f
        idlePlayAllowed = allowed
        isBusyWithMessageOrTimer = nowBusy
        maxHorizontalSlidePx = safeRange
        if (nowBusy) {
            idleScheduler.yieldToMessage(System.currentTimeMillis())
            if (activePlayMood != null) {
                stopPlayLoop()
                activePlayMood = null
            }
            settlePositionToOrigin()
        }
        if (changed && canAnimate()) {
            ensureLoopsRunning()
        }
    }

    /**
     * Sets an eased "looking at you" downward gaze hint (e.g. while scrolling/typing in Focentia
     * or while a tracked social app is in the foreground). Never snaps.
     */
    fun setExternalGazeHint(targetDownY: Float, isSocialPassive: Boolean) {
        val clamped = targetDownY.coerceIn(-0.4f, 0.7f)
        val changed = abs(baseGazeY - clamped) > 0.03f || socialPassiveGaze != isSocialPassive
        baseGazeY = clamped
        socialPassiveGaze = isSocialPassive
        if (changed && activePlayMood == null) {
            animateGazeTo(0f, baseGazeY)
        }
    }

    fun setMood(nextMood: NotchGloryMood) {
        if (mood != nextMood) {
            mood = nextMood
            if (!isPassiveIdleMood(nextMood)) {
                tempMoodStartedAtMs = if (nextMood != NotchGloryMood.FOCUS) System.currentTimeMillis() else 0L
                idleScheduler.yieldToMessage(System.currentTimeMillis())
                stopPlayLoop()
                activePlayMood = null
                settlePositionToOrigin()
                applyMoodPose(nextMood)
            } else {
                tempMoodStartedAtMs = 0L
                animateGazeTo(0f, baseGazeY)
                scheduleHeadFollowTilt(0f)
            }
            if (nextMood != NotchGloryMood.SLEEPY) {
                nightPeeking = false
            }
            if (nextMood == NotchGloryMood.TASK_COMPLETED ||
                nextMood == NotchGloryMood.PROUD ||
                nextMood == NotchGloryMood.HAPPY_AWAKE ||
                nextMood == NotchGloryMood.FIRM_ANGRY
            ) {
                triggerBounce()
            }
            triggerFaceTransitionPop()
            ensureLoopsRunning()
            invalidate()
        }
    }

    /**
     * Smooth eased pop (~240ms with subtle settle) whenever Glory's expression changes.
     */
    private fun triggerFaceTransitionPop() {
        facePopAnimator?.cancel()
        if (!canAnimate()) {
            facePopScale = 1f
            return
        }
        facePopScale = 0.90f
        facePopAnimator = ValueAnimator.ofFloat(0.90f, 1.03f, 1f).apply {
            duration = FACE_TRANSITION_MS
            interpolator = softEaseOut
            addUpdateListener {
                facePopScale = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    /**
     * Debug-only mood cycler. Strictly disabled in release builds (`!BuildConfig.DEBUG`).
     */
    fun cycleDebugMood(): String? {
        if (!BuildConfig.DEBUG) return null
        val allDebug = listOf(
            NotchGloryMood.HAPPY_AWAKE,
            NotchGloryMood.HAPPY,
            NotchGloryMood.ENCOURAGING,
            NotchGloryMood.DRINKING,
            NotchGloryMood.WINK,
            NotchGloryMood.CURIOUS,
            NotchGloryMood.WORRIED,
            NotchGloryMood.SAD,
            NotchGloryMood.SIDE_EYE,
            NotchGloryMood.STERN,
            NotchGloryMood.CUTE_ANGRY,
            NotchGloryMood.FIRM_ANGRY,
            NotchGloryMood.PROUD,
            NotchGloryMood.SLEEPY,
            NotchGloryMood.DIZZY,
            NotchGloryMood.JUGGLING,
            NotchGloryMood.TYPING,
            NotchGloryMood.YAWN,
            NotchGloryMood.PEEKING,
            NotchGloryMood.HUMMING,
        )
        debugMoodIndex = (debugMoodIndex + 1) % allDebug.size
        val next = allDebug[debugMoodIndex]
        debugMoodOverride = next
        debugOverrideUntilMs = System.currentTimeMillis() + 7_000L
        if (next in setOf(
                NotchGloryMood.DIZZY,
                NotchGloryMood.JUGGLING,
                NotchGloryMood.TYPING,
                NotchGloryMood.YAWN,
                NotchGloryMood.PEEKING,
                NotchGloryMood.HUMMING,
            )
        ) {
            startPlayLoop(7_000L)
        } else {
            stopPlayLoop()
        }
        applyMoodPose(next)
        triggerFaceTransitionPop()
        invalidate()
        animHandler.removeCallbacks(clearDebugMoodRunnable)
        animHandler.postDelayed(clearDebugMoodRunnable, 7_000L)
        return next.name.lowercase()
    }

    /**
     * Debug-only preview trigger for any idle action or mood. No-op in release builds.
     */
    fun triggerDebugPreview(name: String): Boolean {
        if (!BuildConfig.DEBUG) return false
        val key = name.trim().lowercase()
        val action = when (key) {
            "drift", "side_drift" -> NotchGloryIdleScheduler.IdleAction.SIDE_DRIFT
            "dizzy", "dizzy_swirl" -> NotchGloryIdleScheduler.IdleAction.DIZZY_SWIRL
            "juggling", "juggle" -> NotchGloryIdleScheduler.IdleAction.JUGGLING
            "typing", "type" -> NotchGloryIdleScheduler.IdleAction.TYPING
            "yawn" -> NotchGloryIdleScheduler.IdleAction.YAWN
            "peek", "peek_edge" -> NotchGloryIdleScheduler.IdleAction.PEEK_EDGE
            "hum", "hum_note" -> NotchGloryIdleScheduler.IdleAction.HUM_NOTE
            "eye_roll" -> NotchGloryIdleScheduler.IdleAction.EYE_ROLL
            "double_blink" -> NotchGloryIdleScheduler.IdleAction.DOUBLE_BLINK
            else -> null
        }
        if (action != null) {
            debugOverrideUntilMs = System.currentTimeMillis() + action.durationMs + 500L
            executeIdleAction(action)
            return true
        }
        val matchedMood = NotchGloryMood.values().firstOrNull { it.name.equals(key, ignoreCase = true) }
        if (matchedMood != null) {
            debugMoodOverride = matchedMood
            debugOverrideUntilMs = System.currentTimeMillis() + 6_500L
            applyMoodPose(matchedMood)
            triggerFaceTransitionPop()
            invalidate()
            animHandler.removeCallbacks(clearDebugMoodRunnable)
            animHandler.postDelayed(clearDebugMoodRunnable, 6_500L)
            return true
        }
        return false
    }

    fun wakeUpForUser() {
        wakeAlertUntilMs = System.currentTimeMillis() + 6_500L
        nightPeeking = false
        activePlayMood = NotchGloryMood.HAPPY
        settlePositionToOrigin()
        animateGazeTo(0f, 0.05f)
        scheduleHeadFollowTilt(0f)
        triggerFaceTransitionPop()
        if (canAnimate()) {
            animHandler.postDelayed({ triggerBlink() }, 220L)
            animHandler.removeCallbacks(clearPlayMoodRunnable)
            animHandler.postDelayed(clearPlayMoodRunnable, 2_800L)
        }
        invalidate()
    }

    fun setMovementEnabled(enabled: Boolean) {
        if (movementEnabled == enabled) return
        movementEnabled = enabled
        if (!enabled) {
            stopAllAnimations()
            resetToNeutralPose()
        } else {
            ensureLoopsRunning()
        }
        invalidate()
    }

    fun setScreenInteractive(interactive: Boolean) {
        if (screenInteractive == interactive) return
        screenInteractive = interactive
        idleScheduler.setPaused(!interactive, System.currentTimeMillis())
        if (!interactive) {
            stopAllAnimations()
            resetToNeutralPose()
        } else {
            ensureLoopsRunning()
        }
        invalidate()
    }

    fun triggerBounce() {
        if (!canAnimate()) return
        bounceAnimator?.cancel()
        val amp = (height.takeIf { it > 0 } ?: 64) * 0.085f
        bounceAnimator = ValueAnimator.ofFloat(0f, -amp, 0f, -amp * 0.38f, 0f).apply {
            duration = 460L
            interpolator = OvershootInterpolator(1.05f)
            addUpdateListener {
                bounceOffsetPx = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        isAttached = true
        ensureLoopsRunning()
    }

    override fun onDetachedFromWindow() {
        isAttached = false
        idleScheduler.setPaused(true, System.currentTimeMillis())
        stopAllAnimations()
        super.onDetachedFromWindow()
    }

    private fun canAnimate(): Boolean =
        isAttached &&
            visibility == VISIBLE &&
            movementEnabled &&
            screenInteractive &&
            !areSystemAnimationsDisabled(context)

    private fun resetToNeutralPose() {
        gazeX = 0f
        gazeY = 0f
        blinkProgress = 0f
        bounceOffsetPx = 0f
        breathScale = 1f
        floatOffsetPx = 0f
        headTiltDeg = 0f
        facePopScale = 1f
        playPhase = 0f
        activePlayMood = null
        nightPeeking = false
        translationX = 0f
        translationY = 0f
    }

    private fun settlePositionToOrigin() {
        driftAnimatorSet?.cancel()
        driftAnimatorSet = null
        if (abs(translationX) > 0.5f || abs(translationY) > 0.5f) {
            if (canAnimate()) {
                animate().translationX(0f).translationY(0f).setDuration(320L)
                    .setInterpolator(easeInOut).start()
            } else {
                translationX = 0f
                translationY = 0f
            }
        }
    }

    private fun stopPlayLoop() {
        playLoopAnimator?.cancel()
        playLoopAnimator = null
        playPhase = 0f
    }

    private fun stopAllAnimations() {
        animHandler.removeCallbacksAndMessages(null)
        animate().cancel()
        bounceAnimator?.cancel(); bounceAnimator = null
        gazeAnimator?.cancel(); gazeAnimator = null
        blinkAnimator?.cancel(); blinkAnimator = null
        breathAnimator?.cancel(); breathAnimator = null
        tiltAnimator?.cancel(); tiltAnimator = null
        facePopAnimator?.cancel(); facePopAnimator = null
        driftAnimatorSet?.cancel(); driftAnimatorSet = null
        playLoopAnimator?.cancel(); playLoopAnimator = null
        eyeRollAnimator?.cancel(); eyeRollAnimator = null
        talkingAnimator?.cancel(); talkingAnimator = null
        preTypingAnimator?.cancel(); preTypingAnimator = null
        talkingPhase = 0f
        preTypingPhase = 0f
        facePopScale = 1f
        playPhase = 0f
    }

    fun setTalkingActive(talking: Boolean) {
        if (isTalking == talking) return
        isTalking = talking
        if (!talking || !canAnimate() || restingMode) {
            talkingAnimator?.cancel()
            talkingAnimator = null
            talkingPhase = 0f
            invalidate()
            return
        }
        if (talkingAnimator?.isRunning == true) return
        talkingAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 320L
            repeatCount = ValueAnimator.INFINITE
            repeatMode = ValueAnimator.REVERSE
            interpolator = easeInOut
            addUpdateListener {
                talkingPhase = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    fun setPreMessageTyping(typing: Boolean) {
        if (isPreMessageTyping == typing) return
        isPreMessageTyping = typing
        if (!typing || !canAnimate() || restingMode) {
            preTypingAnimator?.cancel()
            preTypingAnimator = null
            preTypingPhase = 0f
            invalidate()
            return
        }
        if (preTypingAnimator?.isRunning == true) return
        preTypingAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 520L
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            addUpdateListener {
                preTypingPhase = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    fun setRestingMode(resting: Boolean) {
        if (restingMode == resting) return
        restingMode = resting
        if (resting) {
            animHandler.removeCallbacks(idleTickRunnable)
            breathAnimator?.cancel(); breathAnimator = null
            talkingAnimator?.cancel(); talkingAnimator = null
            preTypingAnimator?.cancel(); preTypingAnimator = null
            breathScale = 1f
            floatOffsetPx = 0f
            talkingPhase = 0f
            preTypingPhase = 0f
            invalidate()
        } else if (canAnimate()) {
            ensureLoopsRunning()
            if (isTalking) {
                isTalking = false
                setTalkingActive(true)
            }
            if (isPreMessageTyping) {
                isPreMessageTyping = false
                setPreMessageTyping(true)
            }
        }
    }

    private fun ensureLoopsRunning() {
        animHandler.removeCallbacks(idleTickRunnable)
        if (!canAnimate()) {
            breathAnimator?.cancel()
            breathAnimator = null
            return
        }
        if (!restingMode) {
            startSubtleBreathingLoop()
        }
        animHandler.postDelayed(idleTickRunnable, IDLE_SCHEDULER_POLL_MS)
    }

    /**
     * Very low-cost subtle breathing scale + micro-float so Glory never looks frozen.
     * Paused immediately when screen is off or view is detached.
     */
    private fun startSubtleBreathingLoop() {
        if (breathAnimator?.isRunning == true) return
        val maxFloatPx = (height.takeIf { it > 0 } ?: 72) * 0.018f
        breathAnimator = ValueAnimator.ofFloat(0f, (Math.PI * 2.0).toFloat()).apply {
            duration = 3_800L
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            addUpdateListener { anim ->
                val phase = anim.animatedValue as Float
                val s = sin(phase.toDouble()).toFloat()
                breathScale = 1f + s * 0.022f
                floatOffsetPx = s * maxFloatPx
                invalidate()
            }
            start()
        }
    }

    // -------------------------------------------------------------------------
    // Idle Action Execution (Smooth Ease-In-Out + Eyes Lead / Head Follows)
    // -------------------------------------------------------------------------

    private fun executeIdleAction(action: NotchGloryIdleScheduler.IdleAction) {
        if (!canAnimate()) return
        when (action) {
            NotchGloryIdleScheduler.IdleAction.BLINK -> {
                triggerBlink()
            }
            NotchGloryIdleScheduler.IdleAction.DOUBLE_BLINK -> {
                triggerBlink()
                animHandler.postDelayed({ triggerBlink() }, 240L)
            }
            NotchGloryIdleScheduler.IdleAction.GLANCE_LEFT -> {
                val y = if (socialPassiveGaze) baseGazeY else (rng.nextFloat() - 0.5f) * 0.25f
                animateGazeTo(-0.72f, y)
                scheduleHeadFollowTilt(-4.2f)
                animHandler.removeCallbacks(resetMicroRunnable)
                animHandler.postDelayed(resetMicroRunnable, action.durationMs)
            }
            NotchGloryIdleScheduler.IdleAction.GLANCE_RIGHT -> {
                val y = if (socialPassiveGaze) baseGazeY else (rng.nextFloat() - 0.5f) * 0.25f
                animateGazeTo(0.72f, y)
                scheduleHeadFollowTilt(4.2f)
                animHandler.removeCallbacks(resetMicroRunnable)
                animHandler.postDelayed(resetMicroRunnable, action.durationMs)
            }
            NotchGloryIdleScheduler.IdleAction.GLANCE_DOWN -> {
                animateGazeTo((rng.nextFloat() - 0.5f) * 0.25f, 0.58f)
                scheduleHeadFollowTilt(2.5f)
                animHandler.removeCallbacks(resetMicroRunnable)
                animHandler.postDelayed(resetMicroRunnable, action.durationMs)
            }
            NotchGloryIdleScheduler.IdleAction.GLANCE_UP -> {
                // Occasional gentle upward glance even when in social app passive gaze
                animateGazeTo((rng.nextFloat() - 0.5f) * 0.30f, -0.52f)
                scheduleHeadFollowTilt(-3.0f)
                animHandler.removeCallbacks(resetMicroRunnable)
                animHandler.postDelayed(resetMicroRunnable, action.durationMs)
            }
            NotchGloryIdleScheduler.IdleAction.EYE_ROLL -> {
                triggerSlowEyeRoll(action.durationMs)
            }
            NotchGloryIdleScheduler.IdleAction.HEAD_TILT -> {
                val dir = if (rng.nextBoolean()) 1f else -1f
                animateGazeTo(dir * 0.28f, baseGazeY - 0.12f)
                scheduleHeadFollowTilt(dir * (5.5f + rng.nextFloat() * 3.0f))
                animHandler.removeCallbacks(resetMicroRunnable)
                animHandler.postDelayed(resetMicroRunnable, action.durationMs)
            }
            NotchGloryIdleScheduler.IdleAction.SIDE_DRIFT -> {
                triggerSmoothSideToSideDrift()
            }
            NotchGloryIdleScheduler.IdleAction.DIZZY_SWIRL -> {
                triggerPlayAction(NotchGloryMood.DIZZY, action.durationMs, recoverWithBlink = true)
            }
            NotchGloryIdleScheduler.IdleAction.JUGGLING -> {
                triggerPlayAction(NotchGloryMood.JUGGLING, action.durationMs, recoverWithBlink = false)
            }
            NotchGloryIdleScheduler.IdleAction.TYPING -> {
                animateGazeTo(0f, 0.52f)
                triggerPlayAction(NotchGloryMood.TYPING, action.durationMs, recoverWithBlink = false)
            }
            NotchGloryIdleScheduler.IdleAction.YAWN -> {
                triggerPlayAction(NotchGloryMood.YAWN, action.durationMs, recoverWithBlink = true)
            }
            NotchGloryIdleScheduler.IdleAction.PEEK_EDGE -> {
                triggerPeekOverEdge(action.durationMs)
            }
            NotchGloryIdleScheduler.IdleAction.HUM_NOTE -> {
                triggerPlayAction(NotchGloryMood.HUMMING, action.durationMs, recoverWithBlink = false)
            }
        }
    }

    /**
     * Smooth side-to-side drift with natural anticipation, holds (1.2-1.9s), and gentle settle:
     * center -> slowly glide left -> HOLD -> glide through center to right -> HOLD -> return center.
     */
    private fun triggerSmoothSideToSideDrift() {
        if (!canAnimate() || !idlePlayAllowed || maxHorizontalSlidePx < 6f) return
        driftAnimatorSet?.cancel()
        val ampLeft = (maxHorizontalSlidePx * (0.70f + rng.nextFloat() * 0.22f)).coerceAtMost(maxHorizontalSlidePx)
        val ampRight = (maxHorizontalSlidePx * (0.58f + rng.nextFloat() * 0.24f)).coerceAtMost(maxHorizontalSlidePx)
        val holdSpan = (NotchBehaviorConfig.DRIFT_SIDE_HOLD_MAX_MS - NotchBehaviorConfig.DRIFT_SIDE_HOLD_MIN_MS).toInt().coerceAtLeast(1)
        val holdLeftMs = NotchBehaviorConfig.DRIFT_SIDE_HOLD_MIN_MS + rng.nextInt(holdSpan + 1).toLong()
        val holdRightMs = NotchBehaviorConfig.DRIFT_SIDE_HOLD_MIN_MS + rng.nextInt(holdSpan + 1).toLong()

        // Eyes look left first, head follows subtly
        animateGazeTo(-0.55f, baseGazeY)
        scheduleHeadFollowTilt(-3.5f)

        val toLeft = ValueAnimator.ofFloat(translationX, -ampLeft).apply {
            duration = 1_150L
            interpolator = easeInOut
            addUpdateListener { translationX = (it.animatedValue as Float).coerceIn(-maxHorizontalSlidePx, maxHorizontalSlidePx) }
        }
        val holdLeft = ValueAnimator.ofFloat(-ampLeft, -ampLeft).apply {
            duration = holdLeftMs
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    if (canAnimate()) {
                        animateGazeTo(0.55f, baseGazeY)
                        scheduleHeadFollowTilt(3.5f)
                    }
                }
            })
        }
        val toRight = ValueAnimator.ofFloat(-ampLeft, ampRight).apply {
            duration = 1_450L
            interpolator = easeInOut
            addUpdateListener { translationX = (it.animatedValue as Float).coerceIn(-maxHorizontalSlidePx, maxHorizontalSlidePx) }
        }
        val holdRight = ValueAnimator.ofFloat(ampRight, ampRight).apply {
            duration = holdRightMs
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    if (canAnimate()) {
                        animateGazeTo(0f, baseGazeY)
                        scheduleHeadFollowTilt(0f)
                    }
                }
            })
        }
        val backCenter = ValueAnimator.ofFloat(ampRight, 0f).apply {
            duration = 1_050L
            interpolator = easeInOut
            addUpdateListener { translationX = (it.animatedValue as Float).coerceIn(-maxHorizontalSlidePx, maxHorizontalSlidePx) }
        }

        driftAnimatorSet = AnimatorSet().apply {
            playSequentially(toLeft, holdLeft, toRight, holdRight, backCenter)
            start()
        }
    }

    private fun triggerSlowEyeRoll(durationMs: Long) {
        if (!canAnimate()) return
        eyeRollAnimator?.cancel()
        val dir = if (rng.nextBoolean()) 1f else -1f
        scheduleHeadFollowTilt(dir * 3.5f)
        eyeRollAnimator = ValueAnimator.ofFloat(0f, (Math.PI * 2.0).toFloat()).apply {
            duration = durationMs
            interpolator = easeInOut
            addUpdateListener { anim ->
                val theta = anim.animatedValue as Float
                val env = sin((theta / 2f).toDouble()).toFloat()
                gazeX = cos((theta * dir).toDouble()).toFloat() * 0.65f * env
                gazeY = sin((theta * dir).toDouble()).toFloat() * 0.55f * env
                invalidate()
            }
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    if (canAnimate()) {
                        animateGazeTo(0f, baseGazeY)
                        scheduleHeadFollowTilt(0f)
                    }
                }
            })
            start()
        }
    }

    private fun triggerPlayAction(
        playMood: NotchGloryMood,
        durationMs: Long,
        recoverWithBlink: Boolean,
    ) {
        if (!canAnimate()) return
        activePlayMood = playMood
        triggerFaceTransitionPop()
        startPlayLoop(durationMs)
        animHandler.removeCallbacks(clearPlayMoodRunnable)
        animHandler.postDelayed({
            clearPlayMoodRunnable.run()
            if (recoverWithBlink && canAnimate()) {
                animHandler.postDelayed({ triggerBlink() }, 120L)
            }
        }, durationMs)
    }

    private fun triggerPeekOverEdge(durationMs: Long) {
        if (!canAnimate()) return
        activePlayMood = NotchGloryMood.PEEKING
        animateGazeTo(if (rng.nextBoolean()) -0.35f else 0.35f, -0.45f)
        scheduleHeadFollowTilt(4.5f)
        // Only shift vertically when Glory has horizontal/vertical pill room; inside the round ball, keep centered.
        if (maxHorizontalSlidePx >= 6f) {
            val dropPx = (height.takeIf { it > 0 } ?: 72) * 0.16f
            animate().translationY(dropPx).setDuration(420L).setInterpolator(easeInOut).start()
        }
        startPlayLoop(durationMs)
        animHandler.removeCallbacks(clearPlayMoodRunnable)
        animHandler.postDelayed(clearPlayMoodRunnable, durationMs)
    }

    private fun startPlayLoop(durationMs: Long) {
        playLoopAnimator?.cancel()
        playLoopAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = durationMs
            interpolator = LinearInterpolator()
            addUpdateListener {
                playPhase = it.animatedValue as Float
                if (activePlayMood == NotchGloryMood.DIZZY || debugMoodOverride == NotchGloryMood.DIZZY) {
                    headTiltDeg = sin(playPhase * Math.PI * 6.0).toFloat() * 7.5f
                } else if (activePlayMood == NotchGloryMood.HUMMING || debugMoodOverride == NotchGloryMood.HUMMING) {
                    headTiltDeg = sin(playPhase * Math.PI * 4.0).toFloat() * 5.0f
                }
                invalidate()
            }
            start()
        }
    }

    private fun applyMoodPose(target: NotchGloryMood) {
        when (target) {
            NotchGloryMood.THINKING -> {
                animateGazeTo(0.45f, -0.50f)
                scheduleHeadFollowTilt(5.5f)
            }
            NotchGloryMood.CURIOUS -> {
                animateGazeTo(-0.32f, -0.35f)
                scheduleHeadFollowTilt(-4.5f)
            }
            NotchGloryMood.PROUD, NotchGloryMood.ENCOURAGING, NotchGloryMood.HAPPY_AWAKE -> {
                animateGazeTo(0.12f, -0.18f)
                scheduleHeadFollowTilt(3.0f)
            }
            NotchGloryMood.PLAYFUL, NotchGloryMood.WINK -> {
                animateGazeTo(0.18f, -0.15f)
                scheduleHeadFollowTilt(-4.0f)
            }
            NotchGloryMood.DRINKING -> {
                animateGazeTo(0f, 0.12f)
                scheduleHeadFollowTilt(4.5f)
            }
            NotchGloryMood.SAD -> {
                animateGazeTo(0f, 0.35f)
                scheduleHeadFollowTilt(-3.5f)
            }
            NotchGloryMood.WORRIED -> {
                animateGazeTo(-0.14f, maxOf(0.24f, baseGazeY))
                scheduleHeadFollowTilt(-4.0f)
            }
            NotchGloryMood.SIDE_EYE -> {
                animateGazeTo(0.82f, -0.05f)
                scheduleHeadFollowTilt(5.0f)
            }
            NotchGloryMood.ANNOYED -> {
                animateGazeTo(0.32f, 0.08f)
                scheduleHeadFollowTilt(-2.8f)
            }
            NotchGloryMood.STERN -> {
                animateGazeTo(0f, 0.05f)
                scheduleHeadFollowTilt(0f)
            }
            NotchGloryMood.CUTE_ANGRY -> {
                // Strong cute-angry pose with wide stern eyes
                animateGazeTo(0f, baseGazeY * 0.4f)
                scheduleHeadFollowTilt(-2.5f)
            }
            NotchGloryMood.FIRM_ANGRY -> {
                // Clearly stronger firm reaction (4.5-5h+ usage)
                animateGazeTo(0f, 0.06f)
                scheduleHeadFollowTilt(-4.0f)
            }
            else -> {
                animateGazeTo(0f, baseGazeY)
                scheduleHeadFollowTilt(0f)
            }
        }
    }

    private fun triggerBlink() {
        if (!canAnimate()) return
        blinkAnimator?.cancel()
        blinkAnimator = ValueAnimator.ofFloat(0f, 1f, 0f).apply {
            duration = 165L
            interpolator = AccelerateDecelerateInterpolator()
            addUpdateListener {
                blinkProgress = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    /**
     * Eyes lead, head follows ~55ms later (`EYE_HEAD_FOLLOW_DELAY_MS`) for lifelike motion.
     */
    private fun scheduleHeadFollowTilt(targetDeg: Float) {
        if (!canAnimate()) {
            headTiltDeg = 0f
            return
        }
        animHandler.postDelayed({
            if (canAnimate()) animateHeadTiltTo(targetDeg)
        }, NotchBehaviorConfig.EYE_HEAD_FOLLOW_DELAY_MS)
    }

    private fun animateHeadTiltTo(targetDeg: Float) {
        if (!canAnimate()) {
            headTiltDeg = 0f
            return
        }
        val startDeg = headTiltDeg
        tiltAnimator?.cancel()
        tiltAnimator = ValueAnimator.ofFloat(startDeg, targetDeg).apply {
            duration = 320L
            interpolator = easeInOut
            addUpdateListener {
                headTiltDeg = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    private fun animateGazeTo(targetX: Float, targetY: Float) {
        if (!canAnimate()) {
            gazeX = 0f
            gazeY = 0f
            return
        }
        val startX = gazeX
        val startY = gazeY
        gazeAnimator?.cancel()
        gazeAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = NotchBehaviorConfig.GAZE_EASE_DURATION_MS
            interpolator = easeInOut
            addUpdateListener {
                val f = it.animatedValue as Float
                gazeX = startX + (targetX - startX) * f
                gazeY = startY + (targetY - startY) * f
                invalidate()
            }
            start()
        }
    }

    // -------------------------------------------------------------------------
    // Vector Canvas Rendering (Zero Large Media Assets)
    // -------------------------------------------------------------------------

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 2f || h <= 2f) return

        val cx = w / 2f
        val cy = h / 2f + bounceOffsetPx + (if (movementEnabled) floatOffsetPx else 0f)
        val minDim = min(w, h)
        val ringStroke = (minDim * 0.085f).coerceIn(2f, 5f)
        val orbRadius = if (showProgressRing) {
            (minDim / 2f) - ringStroke * 1.45f
        } else {
            (minDim / 2f) * 0.90f
        }.coerceAtLeast(4f)

        if (showProgressRing) {
            val ringPad = ringStroke * 0.65f
            ringRect.set(ringPad, ringPad, w - ringPad, h - ringPad)
            ringTrackPaint.strokeWidth = ringStroke
            ringPaint.strokeWidth = ringStroke
            canvas.drawOval(ringRect, ringTrackPaint)
            canvas.drawArc(ringRect, -90f, 360f * focusProgress, false, ringPaint)
        }

        if (orbRadius != lastRadius || abs(cx - lastCx) > 0.25f || abs(cy - lastCy) > 0.25f) {
            lastRadius = orbRadius
            lastCx = cx
            lastCy = cy
            orbPaint.shader = RadialGradient(
                cx - orbRadius * 0.28f,
                cy - orbRadius * 0.36f,
                orbRadius * 1.45f,
                intArrayOf(
                    Color.parseColor("#FFFFFF"),
                    Color.parseColor("#F8FAFC"),
                    Color.parseColor("#E2E8F0"),
                    Color.parseColor("#CBD5E1"),
                ),
                floatArrayOf(0f, 0.42f, 0.82f, 1f),
                Shader.TileMode.CLAMP
            )
            orbStrokePaint.strokeWidth = (orbRadius * 0.055f).coerceAtLeast(1.2f)
            lightContrastShadowPaint.strokeWidth = (orbRadius * 0.11f).coerceAtLeast(1.6f)
        }

        val now = System.currentTimeMillis()
        val effectiveMood = when {
            BuildConfig.DEBUG && debugMoodOverride != null && now <= debugOverrideUntilMs -> debugMoodOverride!!
            mood == NotchGloryMood.SLEEPY && now <= wakeAlertUntilMs -> NotchGloryMood.HAPPY
            isPassiveIdleMood(mood) && activePlayMood != null -> activePlayMood!!
            else -> mood
        }

        canvas.save()
        val yawnStretch = if (effectiveMood == NotchGloryMood.YAWN) {
            1f + sin(playPhase * Math.PI).toFloat() * 0.05f
        } else {
            1f
        }
        val totalScale = if (movementEnabled) breathScale * facePopScale * yawnStretch else 1f
        if (movementEnabled) {
            canvas.scale(totalScale, totalScale, cx, cy)
            canvas.rotate(headTiltDeg, cx, cy)
        }

        if (!isDarkSurface && !showProgressRing) {
            canvas.drawCircle(cx, cy + 0.8f, orbRadius + 0.8f, lightContrastShadowPaint)
        }

        canvas.drawCircle(cx, cy, orbRadius, orbPaint)
        canvas.drawCircle(cx, cy, orbRadius, orbStrokePaint)

        // Top-left glossy specular highlight
        canvas.save()
        canvas.rotate(-28f, cx - orbRadius * 0.38f, cy - orbRadius * 0.48f)
        canvas.drawOval(
            cx - orbRadius * 0.56f,
            cy - orbRadius * 0.58f,
            cx - orbRadius * 0.20f,
            cy - orbRadius * 0.38f,
            specularPaint
        )
        canvas.restore()

        val gx = if (movementEnabled) gazeX * orbRadius * 0.095f else 0f
        val gy = if (movementEnabled) gazeY * orbRadius * 0.080f else 0f

        // Soft cheek blush
        val blushRx = orbRadius * 0.15f
        val blushRy = orbRadius * 0.09f
        val blushY = cy + orbRadius * 0.07f
        val blushLx = cx - orbRadius * 0.57f + gx * 0.4f
        val blushRxPos = cx + orbRadius * 0.57f + gx * 0.4f
        val blushAlpha = when (effectiveMood) {
            NotchGloryMood.FIRM_ANGRY -> 212
            NotchGloryMood.CUTE_ANGRY -> 178 // Warm subtle blush (cute-angry, not over-the-top)
            NotchGloryMood.TASK_COMPLETED, NotchGloryMood.HAPPY, NotchGloryMood.HAPPY_AWAKE,
            NotchGloryMood.PLAYFUL, NotchGloryMood.CARING, NotchGloryMood.ENCOURAGING,
            NotchGloryMood.PROUD, NotchGloryMood.WINK, NotchGloryMood.DRINKING,
            NotchGloryMood.JUGGLING, NotchGloryMood.HUMMING, NotchGloryMood.YAWN -> 160
            else -> 112
        }
        blushPaint.shader = RadialGradient(
            blushLx, blushY, blushRx,
            Color.argb(blushAlpha, 255, 51, 102), Color.TRANSPARENT, Shader.TileMode.CLAMP
        )
        canvas.drawOval(blushLx - blushRx, blushY - blushRy, blushLx + blushRx, blushY + blushRy, blushPaint)
        blushPaint.shader = RadialGradient(
            blushRxPos, blushY, blushRx,
            Color.argb(blushAlpha, 255, 51, 102), Color.TRANSPARENT, Shader.TileMode.CLAMP
        )
        canvas.drawOval(blushRxPos - blushRx, blushY - blushRy, blushRxPos + blushRx, blushY + blushRy, blushPaint)

        val eyeLx = cx - orbRadius * 0.33f + gx
        val eyeRx = cx + orbRadius * 0.33f + gx
        val eyeY = cy - orbRadius * 0.13f + gy
        val eyeW = orbRadius * 0.165f
        val eyeH = orbRadius * 0.195f

        val effectiveSleepy = effectiveMood == NotchGloryMood.SLEEPY && !nightPeeking

        browPaint.strokeWidth = (orbRadius * 0.048f).coerceAtLeast(1.1f)
        drawBrows(canvas, eyeLx, eyeRx, eyeY, orbRadius, effectiveMood, effectiveSleepy)

        mouthPaint.strokeWidth = (orbRadius * 0.052f).coerceAtLeast(1.3f)
        when {
            effectiveMood == NotchGloryMood.DIZZY -> {
                drawDizzySpiralEye(canvas, eyeLx, eyeY, eyeW * 0.92f, playPhase)
                drawDizzySpiralEye(canvas, eyeRx, eyeY, eyeW * 0.92f, -playPhase)
            }
            effectiveSleepy -> {
                drawClosedSleepingEye(canvas, eyeLx, eyeY, eyeW)
                drawClosedSleepingEye(canvas, eyeRx, eyeY, eyeW)
            }
            effectiveMood == NotchGloryMood.YAWN -> {
                drawClosedSleepingEye(canvas, eyeLx, eyeY, eyeW * 0.92f)
                drawClosedSleepingEye(canvas, eyeRx, eyeY, eyeW * 0.92f)
            }
            effectiveMood == NotchGloryMood.TASK_COMPLETED ||
                effectiveMood == NotchGloryMood.HAPPY ||
                effectiveMood == NotchGloryMood.DRINKING ||
                effectiveMood == NotchGloryMood.HUMMING -> {
                drawHappyArchEye(canvas, eyeLx, eyeY, eyeW)
                drawHappyArchEye(canvas, eyeRx, eyeY, eyeW)
            }
            effectiveMood == NotchGloryMood.HAPPY_AWAKE -> {
                // Bright wide awake eyes with extra morning sparkle
                drawAnimeEye(canvas, eyeLx, eyeY, eyeW * 1.06f, eyeH * 1.08f, gx, gy, teary = false, extraSparkle = true)
                drawAnimeEye(canvas, eyeRx, eyeY, eyeW * 1.06f, eyeH * 1.08f, gx, gy, teary = false, extraSparkle = true)
            }
            effectiveMood == NotchGloryMood.PLAYFUL || effectiveMood == NotchGloryMood.WINK -> {
                drawAnimeEye(canvas, eyeLx, eyeY, eyeW, eyeH, gx, gy, teary = false)
                drawWinkEye(canvas, eyeRx, eyeY, eyeW)
            }
            blinkProgress > 0.72f -> {
                drawBlinkLine(canvas, eyeLx, eyeY, eyeW)
                drawBlinkLine(canvas, eyeRx, eyeY, eyeW)
            }
            else -> {
                val baseOpen = when {
                    nightPeeking -> 0.58f
                    effectiveMood == NotchGloryMood.ANNOYED -> 0.66f
                    effectiveMood == NotchGloryMood.SIDE_EYE -> 0.76f
                    effectiveMood == NotchGloryMood.STERN -> 0.82f
                    effectiveMood == NotchGloryMood.WORRIED -> 0.88f
                    effectiveMood == NotchGloryMood.CUTE_ANGRY -> 0.96f
                    effectiveMood == NotchGloryMood.FIRM_ANGRY -> 1.03f
                    effectiveMood == NotchGloryMood.TYPING -> 0.84f
                    else -> 1f
                }
                val scaleY = ((1f - blinkProgress * 0.85f) * baseOpen).coerceAtLeast(0.15f)
                val isTeary = effectiveMood == NotchGloryMood.SAD || effectiveMood == NotchGloryMood.WORRIED
                val eyeShiftX = if (effectiveMood == NotchGloryMood.SIDE_EYE) orbRadius * 0.14f else 0f
                val juggleGazeX = if (effectiveMood == NotchGloryMood.JUGGLING) {
                    sin(playPhase * Math.PI * 6.0).toFloat() * orbRadius * 0.08f
                } else 0f
                val juggleGazeY = if (effectiveMood == NotchGloryMood.JUGGLING) -orbRadius * 0.06f else 0f
                drawAnimeEye(
                    canvas,
                    eyeLx + eyeShiftX + juggleGazeX,
                    eyeY + juggleGazeY,
                    eyeW,
                    eyeH * scaleY,
                    gx,
                    gy,
                    teary = isTeary,
                )
                drawAnimeEye(
                    canvas,
                    eyeRx + eyeShiftX + juggleGazeX,
                    eyeY + juggleGazeY,
                    eyeW,
                    eyeH * scaleY,
                    gx,
                    gy,
                    teary = isTeary,
                )
            }
        }

        val mouthCx = cx + gx * 0.5f
        val mouthCy = cy + orbRadius * 0.10f + gy * 0.4f
        mouthPaint.strokeWidth = (orbRadius * 0.048f).coerceAtLeast(1.2f)
        drawMouth(canvas, mouthCx, mouthCy, orbRadius, effectiveMood, effectiveSleepy)

        // Expressive micro-props for special states
        when (effectiveMood) {
            NotchGloryMood.DRINKING -> {
                drawWaterDroplet(canvas, cx + orbRadius * 0.48f, cy + orbRadius * 0.24f, orbRadius * 0.26f)
            }
            NotchGloryMood.DIZZY -> {
                drawDizzyStars(canvas, cx, cy - orbRadius * 0.68f, orbRadius, playPhase)
            }
            NotchGloryMood.JUGGLING -> {
                drawJugglingBalls(canvas, cx, cy, orbRadius, playPhase)
            }
            NotchGloryMood.TYPING -> {
                drawMiniTypingKeyboard(canvas, cx, cy + orbRadius * 0.58f, orbRadius, playPhase)
            }
            NotchGloryMood.HUMMING -> {
                drawFloatingMusicNote(canvas, cx + orbRadius * 0.58f, cy - orbRadius * 0.42f, orbRadius, playPhase)
            }
            else -> {}
        }

        if (isPreMessageTyping) {
            drawPreMessageTypingDots(canvas, cx, cy + orbRadius * 0.58f, orbRadius, preTypingPhase)
        }

        canvas.restore()
    }

    private fun drawPreMessageTypingDots(canvas: Canvas, cx: Float, dy: Float, r: Float, phase: Float) {
        val dotR = (r * 0.085f).coerceAtLeast(1.4f)
        val spacing = r * 0.24f
        for (i in -1..1) {
            val offset = ((phase * 3f - (i + 1) * 0.33f) % 1f + 1f) % 1f
            val lift = if (offset < 0.5f) -sin(offset * Math.PI * 2.0).toFloat() * r * 0.08f else 0f
            val alpha = if (offset < 0.5f) 235 else 135
            propAccentPaint.color = Color.argb(alpha, Color.red(accentColor), Color.green(accentColor), Color.blue(accentColor))
            canvas.drawCircle(cx + i * spacing, dy + lift, dotR, propAccentPaint)
        }
    }

    private fun drawDizzySpiralEye(canvas: Canvas, ex: Float, ey: Float, r: Float, phase: Float) {
        propStrokePaint.color = Color.parseColor("#0F172A")
        propStrokePaint.strokeWidth = (r * 0.26f).coerceAtLeast(1.1f)
        val angleOffset = phase * 18f
        mouthPath.reset()
        val steps = 16
        for (i in 0..steps) {
            val t = i.toFloat() / steps
            val ang = angleOffset + t * 10.5f
            val rad = r * 0.15f + r * 0.85f * t
            val px = ex + cos(ang.toDouble()).toFloat() * rad
            val py = ey + sin(ang.toDouble()).toFloat() * rad
            if (i == 0) mouthPath.moveTo(px, py) else mouthPath.lineTo(px, py)
        }
        canvas.drawPath(mouthPath, propStrokePaint)
    }

    private fun drawDizzyStars(canvas: Canvas, cx: Float, topY: Float, r: Float, phase: Float) {
        val starColors = intArrayOf(Color.parseColor("#FBBF24"), Color.parseColor("#38BDF8"))
        for (i in 0..1) {
            val ang = phase * (Math.PI * 4.0) + i * Math.PI
            val sx = cx + cos(ang).toFloat() * r * 0.48f
            val sy = topY + sin(ang).toFloat() * r * 0.14f
            propAccentPaint.color = starColors[i]
            canvas.drawCircle(sx, sy, (r * 0.11f).coerceAtLeast(1.6f), propAccentPaint)
        }
    }

    private fun drawJugglingBalls(canvas: Canvas, cx: Float, cy: Float, r: Float, phase: Float) {
        val colors = intArrayOf(
            Color.parseColor("#38BDF8"),
            Color.parseColor("#F472B6"),
            Color.parseColor("#FBBF24"),
        )
        val ballR = (r * 0.145f).coerceAtLeast(2.0f)
        for (i in 0..2) {
            val t = ((phase * 3.0f + i / 3.0f) % 1.0f)
            val ang = t * Math.PI * 2.0
            val bx = cx + cos(ang).toFloat() * r * 0.56f
            val by = cy - r * 0.62f - abs(sin(ang)).toFloat() * r * 0.30f
            propAccentPaint.color = colors[i]
            canvas.drawCircle(bx, by, ballR, propAccentPaint)
        }
    }

    private fun drawMiniTypingKeyboard(canvas: Canvas, cx: Float, ky: Float, r: Float, phase: Float) {
        val kw = r * 0.62f
        val kh = r * 0.22f
        propAccentPaint.color = Color.parseColor("#334155")
        canvas.drawRoundRect(cx - kw, ky - kh * 0.5f, cx + kw, ky + kh * 0.5f, kh * 0.4f, kh * 0.4f, propAccentPaint)

        // Two tiny animated tapping paws/hands
        val leftTap = if (sin(phase * Math.PI * 16.0) > 0) -kh * 0.45f else kh * 0.05f
        val rightTap = if (sin(phase * Math.PI * 16.0 + Math.PI) > 0) -kh * 0.45f else kh * 0.05f
        val handR = (r * 0.13f).coerceAtLeast(1.8f)
        propAccentPaint.color = Color.parseColor("#E2E8F0")
        canvas.drawCircle(cx - kw * 0.45f, ky + leftTap, handR, propAccentPaint)
        canvas.drawCircle(cx + kw * 0.45f, ky + rightTap, handR, propAccentPaint)
    }

    private fun drawFloatingMusicNote(canvas: Canvas, nx: Float, ny: Float, r: Float, phase: Float) {
        val driftY = -sin(phase * Math.PI * 3.0).toFloat() * r * 0.18f
        val y = ny + driftY
        val noteR = (r * 0.12f).coerceAtLeast(1.8f)
        propAccentPaint.color = accentColor
        propStrokePaint.color = accentColor
        propStrokePaint.strokeWidth = (r * 0.065f).coerceAtLeast(1.2f)
        canvas.drawCircle(nx, y, noteR, propAccentPaint)
        canvas.drawLine(nx + noteR * 0.8f, y, nx + noteR * 0.8f, y - r * 0.34f, propStrokePaint)
        canvas.drawLine(nx + noteR * 0.8f, y - r * 0.34f, nx + noteR * 2.1f, y - r * 0.24f, propStrokePaint)
    }

    private fun drawWaterDroplet(canvas: Canvas, dx: Float, dy: Float, size: Float) {
        dropPath.reset()
        dropPath.moveTo(dx, dy - size)
        dropPath.cubicTo(
            dx + size * 0.78f, dy - size * 0.15f,
            dx + size * 0.78f, dy + size * 0.75f,
            dx, dy + size * 0.78f,
        )
        dropPath.cubicTo(
            dx - size * 0.78f, dy + size * 0.75f,
            dx - size * 0.78f, dy - size * 0.15f,
            dx, dy - size,
        )
        dropPath.close()
        waterDropStrokePaint.strokeWidth = (size * 0.16f).coerceAtLeast(1f)
        canvas.drawPath(dropPath, waterDropPaint)
        canvas.drawPath(dropPath, waterDropStrokePaint)
        canvas.drawCircle(dx - size * 0.2f, dy + size * 0.08f, size * 0.18f, waterDropHighlightPaint)
    }

    private fun drawBrows(
        canvas: Canvas,
        eyeLx: Float,
        eyeRx: Float,
        eyeY: Float,
        r: Float,
        effectiveMood: NotchGloryMood,
        effectiveSleepy: Boolean,
    ) {
        val browY = eyeY - r * 0.25f
        val bw = r * 0.15f
        browPath.reset()
        when {
            effectiveSleepy || effectiveMood == NotchGloryMood.YAWN -> {
                browPath.moveTo(eyeLx - bw, browY + r * 0.05f)
                browPath.quadTo(eyeLx, browY + r * 0.09f, eyeLx + bw, browY + r * 0.06f)
                browPath.moveTo(eyeRx - bw, browY + r * 0.06f)
                browPath.quadTo(eyeRx, browY + r * 0.09f, eyeRx + bw, browY + r * 0.05f)
            }
            effectiveMood == NotchGloryMood.SAD ||
                effectiveMood == NotchGloryMood.WORRIED ||
                effectiveMood == NotchGloryMood.OVERDUE -> {
                // Mild worried/tired drooping outer brows
                browPath.moveTo(eyeLx - bw, browY + r * 0.06f)
                browPath.quadTo(eyeLx, browY - r * 0.03f, eyeLx + bw, browY + r * 0.02f)
                browPath.moveTo(eyeRx - bw, browY + r * 0.02f)
                browPath.quadTo(eyeRx, browY - r * 0.03f, eyeRx + bw, browY + r * 0.06f)
            }
            effectiveMood == NotchGloryMood.SIDE_EYE -> {
                browPath.moveTo(eyeLx - bw, browY + r * 0.03f)
                browPath.lineTo(eyeLx + bw, browY + r * 0.01f)
                browPath.moveTo(eyeRx - bw, browY - r * 0.04f)
                browPath.quadTo(eyeRx, browY - r * 0.14f, eyeRx + bw, browY - r * 0.03f)
            }
            effectiveMood == NotchGloryMood.ANNOYED -> {
                browPath.moveTo(eyeLx - bw, browY + r * 0.04f)
                browPath.lineTo(eyeLx + bw, browY + r * 0.06f)
                browPath.moveTo(eyeRx - bw, browY + r * 0.06f)
                browPath.lineTo(eyeRx + bw, browY + r * 0.04f)
            }
            effectiveMood == NotchGloryMood.STERN -> {
                browPath.moveTo(eyeLx - bw, browY - r * 0.02f)
                browPath.lineTo(eyeLx + bw, browY + r * 0.05f)
                browPath.moveTo(eyeRx + bw, browY - r * 0.02f)
                browPath.lineTo(eyeRx - bw, browY + r * 0.05f)
            }
            effectiveMood == NotchGloryMood.CUTE_ANGRY -> {
                // Wide stern cute-angry brows (3-4+ hours)
                browPath.moveTo(eyeLx - bw, browY - r * 0.045f)
                browPath.lineTo(eyeLx + bw, browY + r * 0.065f)
                browPath.moveTo(eyeRx + bw, browY - r * 0.045f)
                browPath.lineTo(eyeRx - bw, browY + r * 0.065f)
            }
            effectiveMood == NotchGloryMood.FIRM_ANGRY -> {
                // Clearly stronger firm V-brows (4.5-5h+ usage)
                browPaint.strokeWidth = (r * 0.064f).coerceAtLeast(1.4f)
                browPath.moveTo(eyeLx - bw * 1.08f, browY - r * 0.075f)
                browPath.lineTo(eyeLx + bw * 0.95f, browY + r * 0.085f)
                browPath.moveTo(eyeRx + bw * 1.08f, browY - r * 0.075f)
                browPath.lineTo(eyeRx - bw * 0.95f, browY + r * 0.085f)
            }
            effectiveMood == NotchGloryMood.CARING -> {
                browPath.moveTo(eyeLx - bw, browY + r * 0.04f)
                browPath.quadTo(eyeLx, browY - r * 0.05f, eyeLx + bw, browY + r * 0.02f)
                browPath.moveTo(eyeRx - bw, browY + r * 0.02f)
                browPath.quadTo(eyeRx, browY - r * 0.05f, eyeRx + bw, browY + r * 0.04f)
            }
            effectiveMood == NotchGloryMood.CURIOUS || effectiveMood == NotchGloryMood.PEEKING -> {
                browPath.moveTo(eyeLx - bw, browY - r * 0.06f)
                browPath.quadTo(eyeLx, browY - r * 0.15f, eyeLx + bw, browY - r * 0.05f)
                browPath.moveTo(eyeRx - bw, browY + r * 0.01f)
                browPath.quadTo(eyeRx, browY - r * 0.02f, eyeRx + bw, browY + r * 0.02f)
            }
            effectiveMood == NotchGloryMood.THINKING -> {
                browPath.moveTo(eyeLx - bw, browY + r * 0.03f)
                browPath.quadTo(eyeLx, browY - r * 0.01f, eyeLx + bw, browY + r * 0.04f)
                browPath.moveTo(eyeRx - bw, browY - r * 0.05f)
                browPath.quadTo(eyeRx, browY - r * 0.16f, eyeRx + bw, browY - r * 0.04f)
            }
            effectiveMood == NotchGloryMood.PROUD ||
                effectiveMood == NotchGloryMood.ENCOURAGING ||
                effectiveMood == NotchGloryMood.DRINKING ||
                effectiveMood == NotchGloryMood.HAPPY_AWAKE -> {
                browPath.moveTo(eyeLx - bw, browY - r * 0.04f)
                browPath.quadTo(eyeLx, browY - r * 0.13f, eyeLx + bw, browY - r * 0.04f)
                browPath.moveTo(eyeRx - bw, browY - r * 0.04f)
                browPath.quadTo(eyeRx, browY - r * 0.13f, eyeRx + bw, browY - r * 0.04f)
            }
            effectiveMood == NotchGloryMood.FOCUS || effectiveMood == NotchGloryMood.TYPING -> {
                browPath.moveTo(eyeLx - bw, browY - r * 0.01f)
                browPath.lineTo(eyeLx + bw, browY + r * 0.03f)
                browPath.moveTo(eyeRx + bw, browY - r * 0.01f)
                browPath.lineTo(eyeRx - bw, browY + r * 0.03f)
            }
            else -> {
                browPath.moveTo(eyeLx - bw, browY)
                browPath.quadTo(eyeLx, browY - r * 0.08f, eyeLx + bw, browY)
                browPath.moveTo(eyeRx - bw, browY)
                browPath.quadTo(eyeRx, browY - r * 0.08f, eyeRx + bw, browY)
            }
        }
        canvas.drawPath(browPath, browPaint)
    }

    private fun drawAnimeEye(
        canvas: Canvas,
        ex: Float,
        ey: Float,
        rx: Float,
        ry: Float,
        gx: Float,
        gy: Float,
        teary: Boolean,
        extraSparkle: Boolean = false,
    ) {
        canvas.drawOval(ex - rx, ey - ry, ex + rx, ey + ry, eyePaint)
        canvas.drawOval(ex - rx * 0.68f, ey + ry * 0.12f, ex + rx * 0.68f, ey + ry * 0.72f, irisPaint)
        val glintR = (rx * 0.35f).coerceAtLeast(1.2f)
        canvas.drawCircle(ex + rx * 0.24f + gx * 0.3f, ey - ry * 0.28f + gy * 0.3f, glintR, glintPaint)
        canvas.drawCircle(ex - rx * 0.24f + gx * 0.2f, ey + ry * 0.22f + gy * 0.2f, glintR * 0.46f, glintPaint)
        if (teary || extraSparkle) {
            canvas.drawCircle(ex + rx * 0.10f, ey + ry * 0.42f, glintR * 0.36f, glintPaint)
        }
        if (extraSparkle || abs(gazeX) > 0.15f || abs(gazeY) > 0.15f) {
            drawStarGlint(
                canvas,
                ex + rx * 0.24f + gx * 0.3f,
                ey - ry * 0.28f + gy * 0.3f,
                glintR * 1.35f,
            )
        }
    }

    private fun drawStarGlint(canvas: Canvas, sx: Float, sy: Float, arm: Float) {
        propStrokePaint.color = Color.WHITE
        propStrokePaint.strokeWidth = (arm * 0.28f).coerceAtLeast(0.8f)
        canvas.drawLine(sx - arm, sy, sx + arm, sy, propStrokePaint)
        canvas.drawLine(sx, sy - arm, sx, sy + arm, propStrokePaint)
    }

    private fun drawHappyArchEye(canvas: Canvas, ex: Float, ey: Float, w: Float) {
        mouthPath.reset()
        mouthPath.moveTo(ex - w, ey + w * 0.16f)
        mouthPath.quadTo(ex, ey - w * 0.90f, ex + w, ey + w * 0.16f)
        canvas.drawPath(mouthPath, mouthPaint)
    }

    private fun drawWinkEye(canvas: Canvas, ex: Float, ey: Float, w: Float) {
        mouthPath.reset()
        mouthPath.moveTo(ex - w, ey)
        mouthPath.quadTo(ex, ey + w * 0.68f, ex + w, ey)
        canvas.drawPath(mouthPath, mouthPaint)
        canvas.drawLine(ex + w, ey, ex + w * 1.25f, ey - w * 0.35f, mouthPaint)
    }

    private fun drawClosedSleepingEye(canvas: Canvas, ex: Float, ey: Float, w: Float) {
        mouthPath.reset()
        mouthPath.moveTo(ex - w, ey)
        mouthPath.quadTo(ex, ey + w * 0.62f, ex + w, ey)
        canvas.drawPath(mouthPath, mouthPaint)
    }

    private fun drawBlinkLine(canvas: Canvas, ex: Float, ey: Float, w: Float) {
        canvas.drawLine(ex - w, ey + 1f, ex + w, ey + 1f, mouthPaint)
    }

    private fun drawMouth(
        canvas: Canvas,
        mx: Float,
        my: Float,
        r: Float,
        effectiveMood: NotchGloryMood,
        effectiveSleepy: Boolean,
    ) {
        val mw = r * 0.135f
        mouthPath.reset()
        if (isTalking && !effectiveSleepy &&
            effectiveMood != NotchGloryMood.YAWN &&
            effectiveMood != NotchGloryMood.DIZZY &&
            effectiveMood != NotchGloryMood.DRINKING
        ) {
            val openH = r * (0.045f + talkingPhase * 0.085f)
            val openW = mw * (0.55f + talkingPhase * 0.22f)
            canvas.drawOval(mx - openW, my - openH * 0.35f, mx + openW, my + openH, mouthDarkFillPaint)
            canvas.drawOval(mx - openW * 0.6f, my + openH * 0.2f, mx + openW * 0.6f, my + openH * 0.8f, mouthFillPaint)
            return
        }
        when {
            effectiveMood == NotchGloryMood.YAWN -> {
                val yawnOpen = (0.4f + sin(playPhase * Math.PI).toFloat() * 0.6f).coerceIn(0.35f, 1f)
                val rx = mw * 0.72f * yawnOpen
                val ry = r * 0.13f * yawnOpen
                canvas.drawOval(mx - rx, my - ry * 0.35f, mx + rx, my + ry, mouthDarkFillPaint)
                canvas.drawOval(mx - rx * 0.6f, my + ry * 0.25f, mx + rx * 0.6f, my + ry * 0.85f, mouthFillPaint)
            }
            effectiveMood == NotchGloryMood.DIZZY -> {
                // Wavy cute dizzy mouth
                mouthPath.moveTo(mx - mw * 0.8f, my + r * 0.03f)
                mouthPath.quadTo(mx - mw * 0.35f, my - r * 0.04f, mx, my + r * 0.03f)
                mouthPath.quadTo(mx + mw * 0.35f, my + r * 0.09f, mx + mw * 0.8f, my + r * 0.02f)
                canvas.drawPath(mouthPath, mouthPaint)
            }
            effectiveMood == NotchGloryMood.DRINKING -> {
                canvas.drawOval(mx - r * 0.055f, my - r * 0.02f, mx + r * 0.055f, my + r * 0.095f, mouthDarkFillPaint)
                canvas.drawOval(mx - r * 0.032f, my + r * 0.025f, mx + r * 0.032f, my + r * 0.075f, mouthFillPaint)
            }
            effectiveMood == NotchGloryMood.TASK_COMPLETED ||
                effectiveMood == NotchGloryMood.HAPPY ||
                effectiveMood == NotchGloryMood.HAPPY_AWAKE ||
                effectiveMood == NotchGloryMood.PLAYFUL ||
                effectiveMood == NotchGloryMood.ENCOURAGING ||
                effectiveMood == NotchGloryMood.JUGGLING -> {
                mouthPath.moveTo(mx - mw, my - r * 0.02f)
                mouthPath.quadTo(mx, my + r * 0.19f, mx + mw, my - r * 0.02f)
                mouthPath.close()
                canvas.drawPath(mouthPath, mouthFillPaint)
                canvas.drawPath(mouthPath, mouthPaint)
            }
            effectiveSleepy -> {
                canvas.drawOval(mx - mw * 0.56f, my - r * 0.03f, mx + mw * 0.56f, my + r * 0.10f, mouthDarkFillPaint)
                canvas.drawOval(mx - mw * 0.34f, my + r * 0.03f, mx + mw * 0.34f, my + r * 0.08f, mouthFillPaint)
            }
            effectiveMood == NotchGloryMood.SAD ||
                effectiveMood == NotchGloryMood.WORRIED ||
                effectiveMood == NotchGloryMood.OVERDUE -> {
                mouthPath.moveTo(mx - mw * 0.82f, my + r * 0.045f)
                mouthPath.quadTo(mx, my - r * 0.035f, mx + mw * 0.82f, my + r * 0.045f)
                canvas.drawPath(mouthPath, mouthPaint)
            }
            effectiveMood == NotchGloryMood.SIDE_EYE ||
                effectiveMood == NotchGloryMood.STERN ||
                effectiveMood == NotchGloryMood.ANNOYED ||
                effectiveMood == NotchGloryMood.TYPING -> {
                canvas.drawLine(mx - mw * 0.72f, my + r * 0.02f, mx + mw * 0.72f, my + r * 0.02f, mouthPaint)
            }
            effectiveMood == NotchGloryMood.CUTE_ANGRY -> {
                // Small cute pouty frown (3-4+ hours)
                mouthPath.moveTo(mx - mw * 0.72f, my + r * 0.055f)
                mouthPath.quadTo(mx, my - r * 0.05f, mx + mw * 0.72f, my + r * 0.055f)
                canvas.drawPath(mouthPath, mouthPaint)
            }
            effectiveMood == NotchGloryMood.FIRM_ANGRY -> {
                // Deeper firm frown (4.5-5h+ usage)
                mouthPath.moveTo(mx - mw * 0.88f, my + r * 0.075f)
                mouthPath.quadTo(mx, my - r * 0.085f, mx + mw * 0.88f, my + r * 0.075f)
                canvas.drawPath(mouthPath, mouthPaint)
            }
            effectiveMood == NotchGloryMood.CURIOUS ||
                effectiveMood == NotchGloryMood.THINKING ||
                effectiveMood == NotchGloryMood.PEEKING -> {
                canvas.drawOval(mx - r * 0.045f, my - r * 0.02f, mx + r * 0.045f, my + r * 0.075f, mouthDarkFillPaint)
            }
            effectiveMood == NotchGloryMood.PROUD ||
                effectiveMood == NotchGloryMood.WINK ||
                effectiveMood == NotchGloryMood.HUMMING -> {
                mouthPath.moveTo(mx - mw * 1.1f, my - r * 0.02f)
                mouthPath.quadTo(mx, my + r * 0.14f, mx + mw * 1.1f, my - r * 0.02f)
                canvas.drawPath(mouthPath, mouthPaint)
            }
            effectiveMood == NotchGloryMood.CARING -> {
                mouthPath.moveTo(mx - mw * 0.95f, my - r * 0.01f)
                mouthPath.quadTo(mx, my + r * 0.11f, mx + mw * 0.95f, my - r * 0.01f)
                canvas.drawPath(mouthPath, mouthPaint)
            }
            else -> {
                mouthPath.moveTo(mx - mw * 0.9f, my - r * 0.01f)
                mouthPath.quadTo(mx, my + r * 0.085f, mx + mw * 0.9f, my - r * 0.01f)
                canvas.drawPath(mouthPath, mouthPaint)
            }
        }
    }

    companion object {
        const val MOOD_ROTATE_INTERVAL_MS = 24_000L
        const val MOOD_HOLD_DURATION_MS = NotchBehaviorConfig.MIN_MESSAGE_DISPLAY_MS
        const val FACE_TRANSITION_MS = 240L
        private const val IDLE_SCHEDULER_POLL_MS = 1_000L

        val CUTE_ROTATION_MOODS: List<NotchGloryMood> = listOf(
            NotchGloryMood.HAPPY,
            NotchGloryMood.PLAYFUL,
            NotchGloryMood.CARING,
            NotchGloryMood.THINKING,
            NotchGloryMood.CURIOUS,
            NotchGloryMood.PROUD,
        )

        fun areSystemAnimationsDisabled(context: Context): Boolean {
            return try {
                val scale = Settings.Global.getFloat(
                    context.contentResolver,
                    Settings.Global.ANIMATOR_DURATION_SCALE,
                    1f
                )
                scale == 0f
            } catch (_: Throwable) {
                false
            }
        }
    }
}
