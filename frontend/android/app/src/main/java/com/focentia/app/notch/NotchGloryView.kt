package com.focentia.app.notch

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
import android.view.animation.DecelerateInterpolator
import android.view.animation.OvershootInterpolator
import java.util.Random
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/**
 * Native Canvas rendering of Glory for Focentia Notch:
 * - Full expressive mood set matching AIOrbFace.tsx + Social Time moods:
 *   IDLE, HAPPY, PLAYFUL, CARING, ENCOURAGING, THINKING, CURIOUS, PROUD, WINK,
 *   DRINKING (water cup/droplet + sipping face), SAD, WORRIED, SIDE_EYE,
 *   ANNOYED, STERN, CUTE_ANGRY, FOCUS, TASK_COMPLETED, SLEEPY, OVERDUE.
 * - Quick eased pop transition (~210ms with subtle overshoot) on every mood/message change.
 * - Natural weighted random idle play (2-6s pauses, never repeating same behavior twice in a row,
 *   never a fixed loop, bounded strictly inside pill width): sit & smile, blink, eye-only glance,
 *   gentle horizontal slide, rare small circle loop, tilt, wink, mouth chatter, small bounce.
 * - Respects reduce-motion (`ANIMATOR_DURATION_SCALE == 0`), movement toggle, and screen-off pause.
 */
class NotchGloryView(context: Context) : View(context) {

    enum class IdleBehavior(val weight: Int) {
        SIT_SMILE(24),
        BLINK(16),
        EYE_GLANCE(14),
        SLIDE_HORIZONTAL(12),
        TILT(10),
        WINK(9),
        CHATTER(7),
        BOUNCE(5),
        CIRCLE_LOOP(3),
    }

    private var accentColor: Int = Color.parseColor("#5B8DEF")
    private var isDarkSurface: Boolean = false
    private var focusProgress: Float = 0f
    private var showProgressRing: Boolean = false
    private var mood: NotchGloryMood = NotchGloryMood.IDLE
    private var activeTempExpression: NotchGloryMood? = null
    private var lastIdleBehavior: IdleBehavior? = null
    private var movementEnabled: Boolean = true
    private var screenInteractive: Boolean = true
    private var idlePlayAllowed: Boolean = true
    private var maxHorizontalSlidePx: Float = 0f

    private var debugMoodOverride: NotchGloryMood? = null
    private var debugMoodIndex: Int = -1
    private var debugOverrideUntilMs: Long = 0L

    private var gazeX: Float = 0f
    private var gazeY: Float = 0f
    private var blinkProgress: Float = 0f
    private var bounceOffsetPx: Float = 0f
    private var breathScale: Float = 1f
    private var headTiltDeg: Float = 0f
    private var facePopScale: Float = 1f
    private var chatterOpen: Float = 0f
    private var nightPeeking: Boolean = false
    private var wakeAlertUntilMs: Long = 0L

    private val animHandler = Handler(Looper.getMainLooper())
    private val rng = Random()
    private var isAttached = false

    private var bounceAnimator: ValueAnimator? = null
    private var gazeAnimator: ValueAnimator? = null
    private var blinkAnimator: ValueAnimator? = null
    private var breathAnimator: ValueAnimator? = null
    private var tiltAnimator: ValueAnimator? = null
    private var facePopAnimator: ValueAnimator? = null
    private var slideAnimator: ValueAnimator? = null
    private var circleAnimator: ValueAnimator? = null
    private var chatterAnimator: ValueAnimator? = null

    private val idlePlayRunnable = object : Runnable {
        override fun run() {
            if (!canAnimate()) return
            runIdlePlayTick()
            scheduleNextIdleTick()
        }
    }

    private val clearTempExpressionRunnable = Runnable {
        activeTempExpression = null
        animateGazeTo(0f, 0f)
        animateHeadTiltTo(0f)
        invalidate()
    }

    private val clearDebugMoodRunnable = Runnable {
        debugMoodOverride = null
        debugOverrideUntilMs = 0L
        animateGazeTo(0f, 0f)
        animateHeadTiltTo(0f)
        invalidate()
    }

    private val resetMicroRunnable = Runnable {
        nightPeeking = false
        animateGazeTo(0f, 0f)
        animateHeadTiltTo(0f)
        invalidate()
    }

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
        if (showProgressRing != show || kotlin.math.abs(focusProgress - clamped) > 0.004f) {
            showProgressRing = show
            focusProgress = clamped
            invalidate()
        }
    }

    /**
     * Configures whether full idle play (including horizontal gliding inside pill bounds)
     * is allowed. When text/badge/timer is shown beside Glory, pass `allowed = false` so
     * Glory settles smoothly back to `translationX = 0`.
     */
    fun setIdlePlayConfig(allowed: Boolean, maxSlidePx: Float) {
        val safeRange = maxSlidePx.coerceAtLeast(0f)
        val changed = idlePlayAllowed != allowed || kotlin.math.abs(maxHorizontalSlidePx - safeRange) > 1f
        idlePlayAllowed = allowed
        maxHorizontalSlidePx = safeRange
        if (!allowed) {
            settlePositionToOrigin()
        }
        if (changed && canAnimate()) {
            rescheduleAnimations()
        }
    }

    fun setMood(nextMood: NotchGloryMood) {
        if (mood != nextMood) {
            mood = nextMood
            if (nextMood != NotchGloryMood.IDLE) {
                activeTempExpression = null
                settlePositionToOrigin()
                applyMoodPose(nextMood)
            } else {
                animateGazeTo(0f, 0f)
                animateHeadTiltTo(0f)
            }
            if (nextMood != NotchGloryMood.SLEEPY) {
                nightPeeking = false
            }
            if (nextMood == NotchGloryMood.TASK_COMPLETED || nextMood == NotchGloryMood.PROUD) {
                triggerBounce()
            }
            triggerFaceTransitionPop()
            rescheduleAnimations()
            invalidate()
        }
    }

    /**
     * Quick eased pop (~210ms with subtle overshoot) whenever Glory's expression changes,
     * then settles smoothly with zero flicker or hard jump.
     */
    private fun triggerFaceTransitionPop() {
        facePopAnimator?.cancel()
        if (!canAnimate()) {
            facePopScale = 1f
            return
        }
        facePopScale = 0.88f
        facePopAnimator = ValueAnimator.ofFloat(0.88f, 1f).apply {
            duration = FACE_TRANSITION_MS
            interpolator = OvershootInterpolator(1.35f)
            addUpdateListener {
                facePopScale = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    fun cycleDebugMood(): String {
        val allDebug = listOf(
            NotchGloryMood.HAPPY,
            NotchGloryMood.ENCOURAGING,
            NotchGloryMood.DRINKING,
            NotchGloryMood.WINK,
            NotchGloryMood.CURIOUS,
            NotchGloryMood.WORRIED,
            NotchGloryMood.SAD,
            NotchGloryMood.SIDE_EYE,
            NotchGloryMood.ANNOYED,
            NotchGloryMood.STERN,
            NotchGloryMood.CUTE_ANGRY,
            NotchGloryMood.PROUD,
            NotchGloryMood.SLEEPY,
        )
        debugMoodIndex = (debugMoodIndex + 1) % allDebug.size
        val next = allDebug[debugMoodIndex]
        debugMoodOverride = next
        debugOverrideUntilMs = System.currentTimeMillis() + 8_000L
        applyMoodPose(next)
        triggerFaceTransitionPop()
        invalidate()
        animHandler.removeCallbacks(clearDebugMoodRunnable)
        animHandler.postDelayed(clearDebugMoodRunnable, 8_000L)
        return next.name.lowercase()
    }

    fun wakeUpForUser() {
        wakeAlertUntilMs = System.currentTimeMillis() + 6500L
        nightPeeking = false
        activeTempExpression = NotchGloryMood.HAPPY
        settlePositionToOrigin()
        animateGazeTo(0f, 0.05f)
        animateHeadTiltTo(0f)
        triggerFaceTransitionPop()
        if (canAnimate()) {
            animHandler.postDelayed({ triggerBlink() }, 220L)
            animHandler.removeCallbacks(clearTempExpressionRunnable)
            animHandler.postDelayed(clearTempExpressionRunnable, 2800L)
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
            rescheduleAnimations()
        }
        invalidate()
    }

    fun setScreenInteractive(interactive: Boolean) {
        if (screenInteractive == interactive) return
        screenInteractive = interactive
        if (!interactive) {
            stopAllAnimations()
            resetToNeutralPose()
        } else {
            rescheduleAnimations()
        }
        invalidate()
    }

    fun triggerBounce() {
        if (!canAnimate()) return
        bounceAnimator?.cancel()
        val amp = (height.takeIf { it > 0 } ?: 64) * 0.09f
        bounceAnimator = ValueAnimator.ofFloat(0f, -amp, 0f, -amp * 0.42f, 0f).apply {
            duration = 440L
            interpolator = OvershootInterpolator(1.1f)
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
        rescheduleAnimations()
    }

    override fun onDetachedFromWindow() {
        isAttached = false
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
        headTiltDeg = 0f
        facePopScale = 1f
        chatterOpen = 0f
        activeTempExpression = null
        nightPeeking = false
        translationX = 0f
        translationY = 0f
    }

    private fun settlePositionToOrigin() {
        slideAnimator?.cancel()
        slideAnimator = null
        circleAnimator?.cancel()
        circleAnimator = null
        if (kotlin.math.abs(translationX) > 0.5f || kotlin.math.abs(translationY) > 0.5f) {
            if (canAnimate()) {
                animate().translationX(0f).translationY(0f).setDuration(220L)
                    .setInterpolator(DecelerateInterpolator()).start()
            } else {
                translationX = 0f
                translationY = 0f
            }
        }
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
        slideAnimator?.cancel(); slideAnimator = null
        circleAnimator?.cancel(); circleAnimator = null
        chatterAnimator?.cancel(); chatterAnimator = null
        facePopScale = 1f
        chatterOpen = 0f
    }

    private fun rescheduleAnimations() {
        animHandler.removeCallbacks(idlePlayRunnable)
        if (canAnimate()) {
            scheduleNextIdleTick(initialShortDelay = true)
        }
    }

    private fun scheduleNextIdleTick(initialShortDelay: Boolean = false) {
        animHandler.removeCallbacks(idlePlayRunnable)
        if (!canAnimate()) return
        val delayMs = when (mood) {
            NotchGloryMood.IDLE -> if (initialShortDelay) {
                1800L + rng.nextInt(1400).toLong()
            } else {
                // Random 2-6 second pauses between natural behaviors
                IDLE_PAUSE_MIN_MS + rng.nextInt((IDLE_PAUSE_MAX_MS - IDLE_PAUSE_MIN_MS).toInt() + 1).toLong()
            }
            NotchGloryMood.SLEEPY -> 6500L + rng.nextInt(4500).toLong()
            NotchGloryMood.FOCUS, NotchGloryMood.OVERDUE -> 5000L + rng.nextInt(3500).toLong()
            else -> 3600L + rng.nextInt(2400).toLong()
        }
        animHandler.postDelayed(idlePlayRunnable, delayMs)
    }

    private fun applyMoodPose(target: NotchGloryMood) {
        when (target) {
            NotchGloryMood.THINKING -> {
                animateGazeTo(0.45f, -0.52f)
                animateHeadTiltTo(6f)
            }
            NotchGloryMood.CURIOUS -> {
                animateGazeTo(-0.32f, -0.35f)
                animateHeadTiltTo(-5f)
            }
            NotchGloryMood.PROUD, NotchGloryMood.ENCOURAGING -> {
                animateGazeTo(0.18f, -0.22f)
                animateHeadTiltTo(3.5f)
            }
            NotchGloryMood.PLAYFUL, NotchGloryMood.WINK -> {
                animateGazeTo(0.18f, -0.15f)
                animateHeadTiltTo(-4.5f)
            }
            NotchGloryMood.DRINKING -> {
                animateGazeTo(0f, 0.12f)
                animateHeadTiltTo(5f)
            }
            NotchGloryMood.SAD -> {
                animateGazeTo(0f, 0.35f)
                animateHeadTiltTo(-4f)
            }
            NotchGloryMood.WORRIED -> {
                animateGazeTo(-0.18f, 0.26f)
                animateHeadTiltTo(-4.5f)
            }
            NotchGloryMood.SIDE_EYE -> {
                animateGazeTo(0.88f, -0.05f)
                animateHeadTiltTo(5.5f)
            }
            NotchGloryMood.ANNOYED -> {
                animateGazeTo(0.35f, 0.08f)
                animateHeadTiltTo(-3f)
            }
            NotchGloryMood.STERN -> {
                animateGazeTo(0f, 0.05f)
                animateHeadTiltTo(0f)
            }
            NotchGloryMood.CUTE_ANGRY -> {
                animateGazeTo(0f, -0.10f)
                animateHeadTiltTo(-3f)
            }
            else -> {
                animateGazeTo(0f, 0f)
                animateHeadTiltTo(0f)
            }
        }
    }

    private fun pickNextIdleBehavior(): IdleBehavior {
        val candidates = IdleBehavior.values().filter { behavior ->
            if (behavior == lastIdleBehavior) return@filter false
            if ((behavior == IdleBehavior.SLIDE_HORIZONTAL || behavior == IdleBehavior.CIRCLE_LOOP) &&
                (!idlePlayAllowed || maxHorizontalSlidePx < 6f)
            ) {
                return@filter false
            }
            true
        }.ifEmpty { listOf(IdleBehavior.SIT_SMILE) }

        val totalWeight = candidates.sumOf { it.weight }.coerceAtLeast(1)
        var roll = rng.nextInt(totalWeight)
        for (b in candidates) {
            roll -= b.weight
            if (roll < 0) return b
        }
        return candidates.first()
    }

    private fun runIdlePlayTick() {
        if (!canAnimate()) return
        if (System.currentTimeMillis() <= debugOverrideUntilMs) return

        if (mood == NotchGloryMood.SLEEPY && System.currentTimeMillis() > wakeAlertUntilMs) {
            if (rng.nextInt(4) == 0) {
                nightPeeking = true
                animateGazeTo(if (rng.nextBoolean()) -0.45f else 0.45f, 0.08f)
                invalidate()
                animHandler.removeCallbacks(resetMicroRunnable)
                animHandler.postDelayed(resetMicroRunnable, 1300L)
            } else {
                triggerBreathPulse()
            }
            return
        }

        if (mood == NotchGloryMood.FOCUS) {
            if (rng.nextBoolean()) triggerBlink() else triggerBreathPulse()
            return
        }

        if (mood != NotchGloryMood.IDLE) {
            if (rng.nextInt(3) == 0) triggerBlink() else triggerBreathPulse()
            return
        }

        val behavior = pickNextIdleBehavior()
        lastIdleBehavior = behavior

        when (behavior) {
            IdleBehavior.SIT_SMILE -> {
                settlePositionToOrigin()
                activeTempExpression = if (rng.nextBoolean()) NotchGloryMood.CARING else null
                animateGazeTo(0f, 0f)
                animateHeadTiltTo(0f)
                triggerBreathPulse()
                animHandler.removeCallbacks(clearTempExpressionRunnable)
                animHandler.postDelayed(clearTempExpressionRunnable, 2200L)
            }
            IdleBehavior.BLINK -> {
                triggerBlink()
                if (rng.nextInt(3) == 0) {
                    animHandler.postDelayed({ triggerBlink() }, 230L)
                }
            }
            IdleBehavior.EYE_GLANCE -> {
                val dir = if (rng.nextBoolean()) 1f else -1f
                animateGazeTo(dir * (0.65f + rng.nextFloat() * 0.25f), (rng.nextFloat() - 0.5f) * 0.35f)
                animHandler.removeCallbacks(resetMicroRunnable)
                animHandler.postDelayed(resetMicroRunnable, 1300L + rng.nextInt(600).toLong())
            }
            IdleBehavior.SLIDE_HORIZONTAL -> {
                triggerGentleHorizontalSlide()
            }
            IdleBehavior.TILT -> {
                val angle = (if (rng.nextBoolean()) 1f else -1f) * (5f + rng.nextFloat() * 4f)
                animateHeadTiltTo(angle)
                animateGazeTo(angle * 0.06f, -0.15f)
                animHandler.removeCallbacks(resetMicroRunnable)
                animHandler.postDelayed(resetMicroRunnable, 1500L)
            }
            IdleBehavior.WINK -> {
                activeTempExpression = NotchGloryMood.WINK
                animateHeadTiltTo(-4f)
                triggerFaceTransitionPop()
                invalidate()
                animHandler.removeCallbacks(clearTempExpressionRunnable)
                animHandler.postDelayed(clearTempExpressionRunnable, 1250L)
            }
            IdleBehavior.CHATTER -> {
                triggerMouthChatter()
            }
            IdleBehavior.BOUNCE -> {
                triggerBounce()
            }
            IdleBehavior.CIRCLE_LOOP -> {
                triggerSmallCircleLoop()
            }
        }
    }

    private fun triggerGentleHorizontalSlide() {
        if (!canAnimate() || !idlePlayAllowed || maxHorizontalSlidePx < 6f) return
        slideAnimator?.cancel()
        val amp = (maxHorizontalSlidePx * (0.58f + rng.nextFloat() * 0.28f)).coerceAtMost(maxHorizontalSlidePx)
        val firstDir = if (rng.nextBoolean()) -1f else 1f
        animateGazeTo(firstDir * 0.55f, 0f)
        slideAnimator = ValueAnimator.ofFloat(translationX, firstDir * amp, -firstDir * amp * 0.65f, 0f).apply {
            duration = 2100L
            interpolator = DecelerateInterpolator()
            addUpdateListener { anim ->
                translationX = (anim.animatedValue as Float).coerceIn(-maxHorizontalSlidePx, maxHorizontalSlidePx)
            }
            start()
        }
        animHandler.removeCallbacks(resetMicroRunnable)
        animHandler.postDelayed(resetMicroRunnable, 2150L)
    }

    private fun triggerSmallCircleLoop() {
        if (!canAnimate() || !idlePlayAllowed || maxHorizontalSlidePx < 6f) return
        circleAnimator?.cancel()
        val rx = (maxHorizontalSlidePx * 0.45f).coerceAtMost(maxHorizontalSlidePx)
        val ry = (height.takeIf { it > 0 } ?: 64) * 0.085f
        val dir = if (rng.nextBoolean()) 1f else -1f
        circleAnimator = ValueAnimator.ofFloat(0f, (Math.PI * 2.0).toFloat()).apply {
            duration = 1450L
            interpolator = DecelerateInterpolator()
            addUpdateListener { anim ->
                val theta = anim.animatedValue as Float
                val env = sin((theta / 2f).toDouble()).toFloat() // 0 at start & end -> seamless
                translationX = (sin((theta * dir).toDouble()).toFloat() * rx * env)
                    .coerceIn(-maxHorizontalSlidePx, maxHorizontalSlidePx)
                translationY = ((1f - cos(theta.toDouble()).toFloat()) * 0.5f * ry * env)
            }
            start()
        }
    }

    private fun triggerMouthChatter() {
        if (!canAnimate()) return
        chatterAnimator?.cancel()
        chatterAnimator = ValueAnimator.ofFloat(0f, 1f, 0.15f, 0.9f, 0.1f, 0.75f, 0f).apply {
            duration = 760L
            addUpdateListener {
                chatterOpen = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    private fun triggerBlink() {
        if (!canAnimate()) return
        blinkAnimator?.cancel()
        blinkAnimator = ValueAnimator.ofFloat(0f, 1f, 0f).apply {
            duration = 155L
            addUpdateListener {
                blinkProgress = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    private fun triggerBreathPulse() {
        if (!canAnimate()) return
        breathAnimator?.cancel()
        breathAnimator = ValueAnimator.ofFloat(1f, 1.045f, 1f).apply {
            duration = 920L
            interpolator = DecelerateInterpolator()
            addUpdateListener {
                breathScale = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    private fun animateHeadTiltTo(targetDeg: Float) {
        if (!canAnimate()) {
            headTiltDeg = 0f
            return
        }
        val startDeg = headTiltDeg
        tiltAnimator?.cancel()
        tiltAnimator = ValueAnimator.ofFloat(startDeg, targetDeg).apply {
            duration = 250L
            interpolator = DecelerateInterpolator()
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
            duration = 210L
            interpolator = DecelerateInterpolator()
            addUpdateListener {
                val f = it.animatedValue as Float
                gazeX = startX + (targetX - startX) * f
                gazeY = startY + (targetY - startY) * f
                invalidate()
            }
            start()
        }
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 2f || h <= 2f) return

        val cx = w / 2f
        val cy = h / 2f + bounceOffsetPx
        val minDim = min(w, h)
        val ringStroke = (minDim * 0.085f).coerceIn(2f, 5f)
        val orbRadius = if (showProgressRing) {
            (minDim / 2f) - ringStroke * 1.45f
        } else {
            (minDim / 2f) - 2.0f
        }.coerceAtLeast(4f)

        if (showProgressRing) {
            val ringPad = ringStroke * 0.65f
            ringRect.set(ringPad, ringPad, w - ringPad, h - ringPad)
            ringTrackPaint.strokeWidth = ringStroke
            ringPaint.strokeWidth = ringStroke
            canvas.drawOval(ringRect, ringTrackPaint)
            canvas.drawArc(ringRect, -90f, 360f * focusProgress, false, ringPaint)
        }

        if (orbRadius != lastRadius || cx != lastCx || cy != lastCy) {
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

        canvas.save()
        val totalScale = if (movementEnabled) breathScale * facePopScale else 1f
        if (movementEnabled) {
            canvas.scale(totalScale, totalScale, cx, cy)
            canvas.rotate(headTiltDeg, cx, cy)
        }

        if (!isDarkSurface && !showProgressRing) {
            canvas.drawCircle(cx, cy + 0.8f, orbRadius + 0.8f, lightContrastShadowPaint)
        }

        canvas.drawCircle(cx, cy, orbRadius, orbPaint)
        canvas.drawCircle(cx, cy, orbRadius, orbStrokePaint)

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

        val now = System.currentTimeMillis()
        val effectiveMood = when {
            debugMoodOverride != null && now <= debugOverrideUntilMs -> debugMoodOverride!!
            mood == NotchGloryMood.SLEEPY && now <= wakeAlertUntilMs -> NotchGloryMood.HAPPY
            mood == NotchGloryMood.IDLE && activeTempExpression != null -> activeTempExpression!!
            else -> mood
        }

        val gx = if (movementEnabled) gazeX * orbRadius * 0.095f else 0f
        val gy = if (movementEnabled) gazeY * orbRadius * 0.075f else 0f

        val blushRx = orbRadius * 0.15f
        val blushRy = orbRadius * 0.09f
        val blushY = cy + orbRadius * 0.07f
        val blushLx = cx - orbRadius * 0.57f + gx * 0.4f
        val blushRxPos = cx + orbRadius * 0.57f + gx * 0.4f
        val blushAlpha = when (effectiveMood) {
            NotchGloryMood.CUTE_ANGRY -> 205
            NotchGloryMood.TASK_COMPLETED, NotchGloryMood.HAPPY, NotchGloryMood.PLAYFUL,
            NotchGloryMood.CARING, NotchGloryMood.ENCOURAGING, NotchGloryMood.PROUD,
            NotchGloryMood.WINK, NotchGloryMood.DRINKING -> 165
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
            effectiveSleepy -> {
                drawClosedSleepingEye(canvas, eyeLx, eyeY, eyeW)
                drawClosedSleepingEye(canvas, eyeRx, eyeY, eyeW)
            }
            effectiveMood == NotchGloryMood.TASK_COMPLETED ||
                effectiveMood == NotchGloryMood.HAPPY ||
                effectiveMood == NotchGloryMood.DRINKING -> {
                drawHappyArchEye(canvas, eyeLx, eyeY, eyeW)
                drawHappyArchEye(canvas, eyeRx, eyeY, eyeW)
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
                    effectiveMood == NotchGloryMood.CUTE_ANGRY -> 0.85f
                    else -> 1f
                }
                val scaleY = ((1f - blinkProgress * 0.85f) * baseOpen).coerceAtLeast(0.15f)
                val isTeary = effectiveMood == NotchGloryMood.SAD || effectiveMood == NotchGloryMood.WORRIED
                val eyeShiftX = if (effectiveMood == NotchGloryMood.SIDE_EYE) orbRadius * 0.14f else 0f
                drawAnimeEye(canvas, eyeLx + eyeShiftX, eyeY, eyeW, eyeH * scaleY, gx, gy, teary = isTeary)
                drawAnimeEye(canvas, eyeRx + eyeShiftX, eyeY, eyeW, eyeH * scaleY, gx, gy, teary = isTeary)
            }
        }

        val mouthCx = cx + gx * 0.5f
        val mouthCy = cy + orbRadius * 0.10f + gy * 0.4f
        mouthPaint.strokeWidth = (orbRadius * 0.048f).coerceAtLeast(1.2f)
        drawMouth(canvas, mouthCx, mouthCy, orbRadius, effectiveMood, effectiveSleepy)

        // Cute shimmering water droplet next to Glory's mouth during DRINKING mood
        if (effectiveMood == NotchGloryMood.DRINKING) {
            drawWaterDroplet(canvas, cx + orbRadius * 0.48f, cy + orbRadius * 0.24f, orbRadius * 0.26f)
        }

        canvas.restore()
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
            effectiveSleepy -> {
                browPath.moveTo(eyeLx - bw, browY + r * 0.05f)
                browPath.quadTo(eyeLx, browY + r * 0.09f, eyeLx + bw, browY + r * 0.06f)
                browPath.moveTo(eyeRx - bw, browY + r * 0.06f)
                browPath.quadTo(eyeRx, browY + r * 0.09f, eyeRx + bw, browY + r * 0.05f)
            }
            effectiveMood == NotchGloryMood.SAD ||
                effectiveMood == NotchGloryMood.WORRIED ||
                effectiveMood == NotchGloryMood.OVERDUE -> {
                browPath.moveTo(eyeLx - bw, browY + r * 0.06f)
                browPath.quadTo(eyeLx, browY - r * 0.04f, eyeLx + bw, browY + r * 0.02f)
                browPath.moveTo(eyeRx - bw, browY + r * 0.02f)
                browPath.quadTo(eyeRx, browY - r * 0.04f, eyeRx + bw, browY + r * 0.06f)
            }
            effectiveMood == NotchGloryMood.SIDE_EYE -> {
                browPath.moveTo(eyeLx - bw, browY + r * 0.03f)
                browPath.lineTo(eyeLx + bw, browY + r * 0.01f)
                browPath.moveTo(eyeRx - bw, browY - r * 0.04f)
                browPath.quadTo(eyeRx, browY - r * 0.14f, eyeRx + bw, browY - r * 0.03f)
            }
            effectiveMood == NotchGloryMood.ANNOYED -> {
                // Flat low half-lidded annoyed brows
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
                browPath.moveTo(eyeLx - bw, browY - r * 0.06f)
                browPath.lineTo(eyeLx + bw, browY + r * 0.08f)
                browPath.moveTo(eyeRx + bw, browY - r * 0.06f)
                browPath.lineTo(eyeRx - bw, browY + r * 0.08f)
            }
            effectiveMood == NotchGloryMood.CARING -> {
                browPath.moveTo(eyeLx - bw, browY + r * 0.04f)
                browPath.quadTo(eyeLx, browY - r * 0.05f, eyeLx + bw, browY + r * 0.02f)
                browPath.moveTo(eyeRx - bw, browY + r * 0.02f)
                browPath.quadTo(eyeRx, browY - r * 0.05f, eyeRx + bw, browY + r * 0.04f)
            }
            effectiveMood == NotchGloryMood.CURIOUS -> {
                browPath.moveTo(eyeLx - bw, browY - r * 0.06f)
                browPath.quadTo(eyeLx, browY - r * 0.16f, eyeLx + bw, browY - r * 0.05f)
                browPath.moveTo(eyeRx - bw, browY + r * 0.02f)
                browPath.quadTo(eyeRx, browY - r * 0.01f, eyeRx + bw, browY + r * 0.03f)
            }
            effectiveMood == NotchGloryMood.THINKING -> {
                browPath.moveTo(eyeLx - bw, browY + r * 0.03f)
                browPath.quadTo(eyeLx, browY - r * 0.01f, eyeLx + bw, browY + r * 0.04f)
                browPath.moveTo(eyeRx - bw, browY - r * 0.05f)
                browPath.quadTo(eyeRx, browY - r * 0.16f, eyeRx + bw, browY - r * 0.04f)
            }
            effectiveMood == NotchGloryMood.PROUD ||
                effectiveMood == NotchGloryMood.ENCOURAGING ||
                effectiveMood == NotchGloryMood.DRINKING -> {
                browPath.moveTo(eyeLx - bw, browY - r * 0.04f)
                browPath.quadTo(eyeLx, browY - r * 0.13f, eyeLx + bw, browY - r * 0.04f)
                browPath.moveTo(eyeRx - bw, browY - r * 0.04f)
                browPath.quadTo(eyeRx, browY - r * 0.13f, eyeRx + bw, browY - r * 0.04f)
            }
            effectiveMood == NotchGloryMood.FOCUS -> {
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
    ) {
        canvas.drawOval(ex - rx, ey - ry, ex + rx, ey + ry, eyePaint)
        canvas.drawOval(ex - rx * 0.68f, ey + ry * 0.12f, ex + rx * 0.68f, ey + ry * 0.72f, irisPaint)
        val glintR = (rx * 0.35f).coerceAtLeast(1.2f)
        canvas.drawCircle(ex + rx * 0.24f + gx * 0.3f, ey - ry * 0.28f + gy * 0.3f, glintR, glintPaint)
        canvas.drawCircle(ex - rx * 0.24f + gx * 0.2f, ey + ry * 0.22f + gy * 0.2f, glintR * 0.46f, glintPaint)
        if (teary) {
            canvas.drawCircle(ex + rx * 0.10f, ey + ry * 0.42f, glintR * 0.34f, glintPaint)
        }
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
        when {
            chatterOpen > 0.08f && effectiveMood == NotchGloryMood.IDLE -> {
                val h = r * (0.045f + chatterOpen * 0.085f)
                canvas.drawOval(mx - mw * 0.65f, my - h * 0.3f, mx + mw * 0.65f, my + h, mouthFillPaint)
                canvas.drawOval(mx - mw * 0.65f, my - h * 0.3f, mx + mw * 0.65f, my + h, mouthPaint)
            }
            effectiveMood == NotchGloryMood.DRINKING -> {
                // Cute sipping 'o' mouth
                canvas.drawOval(mx - r * 0.055f, my - r * 0.02f, mx + r * 0.055f, my + r * 0.095f, mouthDarkFillPaint)
                canvas.drawOval(mx - r * 0.032f, my + r * 0.025f, mx + r * 0.032f, my + r * 0.075f, mouthFillPaint)
            }
            effectiveMood == NotchGloryMood.TASK_COMPLETED ||
                effectiveMood == NotchGloryMood.HAPPY ||
                effectiveMood == NotchGloryMood.PLAYFUL ||
                effectiveMood == NotchGloryMood.ENCOURAGING -> {
                mouthPath.moveTo(mx - mw, my - r * 0.02f)
                mouthPath.quadTo(mx, my + r * 0.19f, mx + mw, my - r * 0.02f)
                mouthPath.close()
                canvas.drawPath(mouthPath, mouthFillPaint)
                canvas.drawPath(mouthPath, mouthPaint)
            }
            effectiveSleepy -> {
                canvas.drawOval(mx - mw * 0.62f, my - r * 0.04f, mx + mw * 0.62f, my + r * 0.11f, mouthDarkFillPaint)
                canvas.drawOval(mx - mw * 0.38f, my + r * 0.03f, mx + mw * 0.38f, my + r * 0.09f, mouthFillPaint)
            }
            effectiveMood == NotchGloryMood.SAD ||
                effectiveMood == NotchGloryMood.WORRIED ||
                effectiveMood == NotchGloryMood.OVERDUE -> {
                mouthPath.moveTo(mx - mw * 0.85f, my + r * 0.05f)
                mouthPath.quadTo(mx, my - r * 0.04f, mx + mw * 0.85f, my + r * 0.05f)
                canvas.drawPath(mouthPath, mouthPaint)
            }
            effectiveMood == NotchGloryMood.SIDE_EYE ||
                effectiveMood == NotchGloryMood.STERN ||
                effectiveMood == NotchGloryMood.ANNOYED -> {
                canvas.drawLine(mx - mw * 0.78f, my + r * 0.02f, mx + mw * 0.78f, my + r * 0.02f, mouthPaint)
            }
            effectiveMood == NotchGloryMood.CUTE_ANGRY -> {
                mouthPath.moveTo(mx - mw * 0.82f, my + r * 0.07f)
                mouthPath.quadTo(mx, my - r * 0.07f, mx + mw * 0.82f, my + r * 0.07f)
                canvas.drawPath(mouthPath, mouthPaint)
            }
            effectiveMood == NotchGloryMood.CURIOUS || effectiveMood == NotchGloryMood.THINKING -> {
                canvas.drawOval(mx - r * 0.045f, my - r * 0.02f, mx + r * 0.045f, my + r * 0.075f, mouthDarkFillPaint)
            }
            effectiveMood == NotchGloryMood.PROUD || effectiveMood == NotchGloryMood.WINK -> {
                mouthPath.moveTo(mx - mw * 1.15f, my - r * 0.02f)
                mouthPath.quadTo(mx, my + r * 0.14f, mx + mw * 1.15f, my - r * 0.02f)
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
        const val MOOD_HOLD_DURATION_MS = 5_000L
        const val FACE_TRANSITION_MS = 210L
        const val IDLE_PAUSE_MIN_MS = 2_000L
        const val IDLE_PAUSE_MAX_MS = 6_000L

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
