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
import kotlin.math.min

/**
 * Native Canvas rendering of Glory's Orb face matching AIOrbFace.tsx & useOrbMood.ts:
 * - Always: natural blinking, eyes looking left/right/up, subtle breathing & slight head tilt.
 * - Calm mood rotation every MOOD_ROTATE_INTERVAL_MS (24s) across 6 cute app moods:
 *   HAPPY, EXCITED (wink), ATTENTIVE (curious), THINKING, PROUD, SUCCESS (caring smile),
 *   never repeating the same mood twice in a row. No angry mood.
 * - Night (11pm-5am): SLEEPY with occasional brief peek.
 * - Task done: TASK_COMPLETED (happy + caring reaction with bounce).
 * - Focus running: FOCUS (calm, attentive + progress ring).
 * - Battery-light: short bursts only, stops immediately when screen is off or animations disabled.
 */
class NotchGloryView(context: Context) : View(context) {

    private var accentColor: Int = Color.parseColor("#5B8DEF")
    private var isDarkSurface: Boolean = false
    private var focusProgress: Float = 0f
    private var showProgressRing: Boolean = false
    private var mood: NotchGloryMood = NotchGloryMood.IDLE
    private var activeRotatingMood: NotchGloryMood? = null
    private var lastRotatedMood: NotchGloryMood? = null
    private var movementEnabled: Boolean = true
    private var screenInteractive: Boolean = true

    private var gazeX: Float = 0f
    private var gazeY: Float = 0f
    private var blinkProgress: Float = 0f
    private var bounceOffsetPx: Float = 0f
    private var breathScale: Float = 1f
    private var headTiltDeg: Float = 0f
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

    private val microTickRunnable = object : Runnable {
        override fun run() {
            if (!canAnimate()) return
            runMicroExpressionTick()
            scheduleNextMicroTick()
        }
    }

    private val moodRotateRunnable = object : Runnable {
        override fun run() {
            if (!canAnimate()) return
            if (mood == NotchGloryMood.IDLE) {
                triggerNextCuteMood()
            }
            animHandler.postDelayed(this, MOOD_ROTATE_INTERVAL_MS)
        }
    }

    private val clearRotatingMoodRunnable = Runnable {
        activeRotatingMood = null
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
        color = Color.argb(105, 2, 132, 199)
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

    private val ringRect = RectF()
    private val mouthPath = Path()
    private val browPath = Path()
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

    fun setMood(nextMood: NotchGloryMood) {
        if (mood != nextMood) {
            mood = nextMood
            if (nextMood != NotchGloryMood.IDLE) {
                activeRotatingMood = null
                animateGazeTo(0f, 0f)
                animateHeadTiltTo(0f)
            }
            if (nextMood != NotchGloryMood.SLEEPY) {
                nightPeeking = false
            }
            if (nextMood == NotchGloryMood.TASK_COMPLETED) {
                triggerBounce()
            }
            rescheduleAnimations()
            invalidate()
        }
    }

    fun wakeUpForUser() {
        wakeAlertUntilMs = System.currentTimeMillis() + 6500L
        nightPeeking = false
        activeRotatingMood = NotchGloryMood.HAPPY
        animateGazeTo(0f, 0.06f)
        animateHeadTiltTo(0f)
        triggerBreathPulse()
        if (canAnimate()) {
            animHandler.postDelayed({ triggerBlink() }, 220L)
            animHandler.removeCallbacks(clearRotatingMoodRunnable)
            animHandler.postDelayed(clearRotatingMoodRunnable, 2600L)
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
        val amp = (height.takeIf { it > 0 } ?: 64) * 0.10f
        bounceAnimator = ValueAnimator.ofFloat(0f, -amp, 0f, -amp * 0.42f, 0f).apply {
            duration = 460L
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
        activeRotatingMood = null
        nightPeeking = false
    }

    private fun stopAllAnimations() {
        animHandler.removeCallbacksAndMessages(null)
        bounceAnimator?.cancel()
        bounceAnimator = null
        gazeAnimator?.cancel()
        gazeAnimator = null
        blinkAnimator?.cancel()
        blinkAnimator = null
        breathAnimator?.cancel()
        breathAnimator = null
        tiltAnimator?.cancel()
        tiltAnimator = null
    }

    private fun rescheduleAnimations() {
        animHandler.removeCallbacks(microTickRunnable)
        animHandler.removeCallbacks(moodRotateRunnable)
        if (canAnimate()) {
            scheduleNextMicroTick(initialShortDelay = true)
            if (mood == NotchGloryMood.IDLE) {
                animHandler.postDelayed(moodRotateRunnable, MOOD_ROTATE_INTERVAL_MS / 2L)
            }
        }
    }

    private fun scheduleNextMicroTick(initialShortDelay: Boolean = false) {
        animHandler.removeCallbacks(microTickRunnable)
        if (!canAnimate()) return
        val delayMs = when (mood) {
            NotchGloryMood.IDLE -> if (initialShortDelay) 1600L + rng.nextInt(1400).toLong() else 3200L + rng.nextInt(3200).toLong()
            NotchGloryMood.SLEEPY -> 7000L + rng.nextInt(5500).toLong()
            NotchGloryMood.FOCUS, NotchGloryMood.OVERDUE -> 6000L + rng.nextInt(3500).toLong()
            else -> 4000L
        }
        animHandler.postDelayed(microTickRunnable, delayMs)
    }

    private fun triggerNextCuteMood() {
        if (!canAnimate() || mood != NotchGloryMood.IDLE) return
        val candidates = CUTE_ROTATION_MOODS.filter { it != lastRotatedMood }
        val chosen = candidates[rng.nextInt(candidates.size)]
        lastRotatedMood = chosen
        activeRotatingMood = chosen

        when (chosen) {
            NotchGloryMood.THINKING -> {
                animateGazeTo(0.45f, -0.52f)
                animateHeadTiltTo(6f)
            }
            NotchGloryMood.ATTENTIVE -> {
                animateGazeTo(-0.35f, -0.35f)
                animateHeadTiltTo(-5f)
            }
            NotchGloryMood.PROUD -> {
                animateGazeTo(0f, -0.15f)
                triggerBreathPulse()
            }
            else -> {
                triggerBreathPulse()
            }
        }
        invalidate()
        animHandler.removeCallbacks(clearRotatingMoodRunnable)
        animHandler.postDelayed(clearRotatingMoodRunnable, MOOD_HOLD_DURATION_MS)
    }

    private fun runMicroExpressionTick() {
        if (!canAnimate()) return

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

        if (mood == NotchGloryMood.OVERDUE) {
            triggerBlink()
            animateHeadTiltTo(if (rng.nextBoolean()) -4f else 4f)
            animHandler.removeCallbacks(resetMicroRunnable)
            animHandler.postDelayed(resetMicroRunnable, 1500L)
            return
        }

        if (mood != NotchGloryMood.IDLE) return

        // Natural blinking + looking left, right, up + slight body movement
        when (rng.nextInt(6)) {
            0 -> triggerBlink()
            1 -> {
                animateGazeTo(-0.82f, 0.04f)
                animateHeadTiltTo(-5f)
                animHandler.removeCallbacks(resetMicroRunnable)
                animHandler.postDelayed(resetMicroRunnable, 1350L)
            }
            2 -> {
                animateGazeTo(0.82f, 0.04f)
                animateHeadTiltTo(5f)
                animHandler.removeCallbacks(resetMicroRunnable)
                animHandler.postDelayed(resetMicroRunnable, 1350L)
            }
            3 -> {
                animateGazeTo(0.12f, -0.72f)
                triggerBreathPulse()
                animHandler.removeCallbacks(resetMicroRunnable)
                animHandler.postDelayed(resetMicroRunnable, 1250L)
            }
            4 -> {
                triggerBlink()
                animHandler.postDelayed({ triggerBlink() }, 220L)
            }
            else -> triggerBreathPulse()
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
            duration = 950L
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
            duration = 280L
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
            duration = 230L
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
        if (movementEnabled) {
            canvas.scale(breathScale, breathScale, cx, cy)
            canvas.rotate(headTiltDeg, cx, cy)
        }

        // Gentle contrasting outer ring on Light surface so white Glory pops cleanly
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

        val effectiveMood = when {
            mood == NotchGloryMood.SLEEPY && System.currentTimeMillis() <= wakeAlertUntilMs -> NotchGloryMood.HAPPY
            mood == NotchGloryMood.IDLE && activeRotatingMood != null -> activeRotatingMood!!
            else -> mood
        }

        val gx = if (movementEnabled) gazeX * orbRadius * 0.095f else 0f
        val gy = if (movementEnabled) gazeY * orbRadius * 0.075f else 0f

        val blushRx = orbRadius * 0.145f
        val blushRy = orbRadius * 0.088f
        val blushY = cy + orbRadius * 0.07f
        val blushLx = cx - orbRadius * 0.57f + gx * 0.4f
        val blushRxPos = cx + orbRadius * 0.57f + gx * 0.4f
        val blushAlpha = when (effectiveMood) {
            NotchGloryMood.TASK_COMPLETED, NotchGloryMood.HAPPY, NotchGloryMood.SUCCESS, NotchGloryMood.PROUD -> 155
            else -> 110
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

        browPaint.strokeWidth = (orbRadius * 0.042f).coerceAtLeast(1.1f)
        drawBrows(canvas, eyeLx, eyeRx, eyeY, orbRadius, effectiveMood, effectiveSleepy)

        when {
            effectiveSleepy -> {
                drawClosedSleepingEye(canvas, eyeLx, eyeY, eyeW)
                drawClosedSleepingEye(canvas, eyeRx, eyeY, eyeW)
            }
            effectiveMood == NotchGloryMood.TASK_COMPLETED ||
                effectiveMood == NotchGloryMood.HAPPY ||
                effectiveMood == NotchGloryMood.SUCCESS -> {
                drawHappyArchEye(canvas, eyeLx, eyeY, eyeW)
                drawHappyArchEye(canvas, eyeRx, eyeY, eyeW)
            }
            effectiveMood == NotchGloryMood.EXCITED -> {
                // Cute wink: left eye open, right eye happy arch
                drawAnimeEye(canvas, eyeLx, eyeY, eyeW, eyeH, gx, gy)
                drawHappyArchEye(canvas, eyeRx, eyeY, eyeW)
            }
            blinkProgress > 0.72f -> {
                drawBlinkLine(canvas, eyeLx, eyeY, eyeW)
                drawBlinkLine(canvas, eyeRx, eyeY, eyeW)
            }
            else -> {
                val baseOpen = if (nightPeeking) 0.58f else 1f
                val scaleY = ((1f - blinkProgress * 0.85f) * baseOpen).coerceAtLeast(0.15f)
                drawAnimeEye(canvas, eyeLx, eyeY, eyeW, eyeH * scaleY, gx, gy)
                drawAnimeEye(canvas, eyeRx, eyeY, eyeW, eyeH * scaleY, gx, gy)
            }
        }

        val mouthCx = cx + gx * 0.5f
        val mouthCy = cy + orbRadius * 0.09f + gy * 0.4f
        mouthPaint.strokeWidth = (orbRadius * 0.042f).coerceAtLeast(1.1f)
        drawMouth(canvas, mouthCx, mouthCy, orbRadius, effectiveMood, effectiveSleepy)

        canvas.restore()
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
                browPath.moveTo(eyeLx - bw, browY + r * 0.04f)
                browPath.quadTo(eyeLx, browY + r * 0.08f, eyeLx + bw, browY + r * 0.05f)
                browPath.moveTo(eyeRx - bw, browY + r * 0.05f)
                browPath.quadTo(eyeRx, browY + r * 0.08f, eyeRx + bw, browY + r * 0.04f)
            }
            effectiveMood == NotchGloryMood.OVERDUE -> {
                browPath.moveTo(eyeLx - bw, browY + r * 0.03f)
                browPath.quadTo(eyeLx, browY - r * 0.06f, eyeLx + bw, browY + r * 0.01f)
                browPath.moveTo(eyeRx - bw, browY + r * 0.01f)
                browPath.quadTo(eyeRx, browY - r * 0.06f, eyeRx + bw, browY + r * 0.03f)
            }
            effectiveMood == NotchGloryMood.FOCUS -> {
                browPath.moveTo(eyeLx - bw, browY - r * 0.01f)
                browPath.lineTo(eyeLx + bw, browY + r * 0.03f)
                browPath.moveTo(eyeRx + bw, browY - r * 0.01f)
                browPath.lineTo(eyeRx - bw, browY + r * 0.03f)
            }
            effectiveMood == NotchGloryMood.THINKING || effectiveMood == NotchGloryMood.ATTENTIVE -> {
                browPath.moveTo(eyeLx - bw, browY + r * 0.02f)
                browPath.quadTo(eyeLx, browY - r * 0.02f, eyeLx + bw, browY + r * 0.03f)
                browPath.moveTo(eyeRx - bw, browY - r * 0.04f)
                browPath.quadTo(eyeRx, browY - r * 0.13f, eyeRx + bw, browY - r * 0.03f)
            }
            else -> {
                browPath.moveTo(eyeLx - bw, browY)
                browPath.quadTo(eyeLx, browY - r * 0.07f, eyeLx + bw, browY)
                browPath.moveTo(eyeRx - bw, browY)
                browPath.quadTo(eyeRx, browY - r * 0.07f, eyeRx + bw, browY)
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
    ) {
        canvas.drawOval(ex - rx, ey - ry, ex + rx, ey + ry, eyePaint)
        canvas.drawOval(ex - rx * 0.68f, ey + ry * 0.12f, ex + rx * 0.68f, ey + ry * 0.72f, irisPaint)
        val glintR = (rx * 0.34f).coerceAtLeast(1.2f)
        canvas.drawCircle(ex + rx * 0.24f + gx * 0.3f, ey - ry * 0.28f + gy * 0.3f, glintR, glintPaint)
        canvas.drawCircle(ex - rx * 0.24f + gx * 0.2f, ey + ry * 0.22f + gy * 0.2f, glintR * 0.44f, glintPaint)
    }

    private fun drawHappyArchEye(canvas: Canvas, ex: Float, ey: Float, w: Float) {
        mouthPath.reset()
        mouthPath.moveTo(ex - w, ey + w * 0.15f)
        mouthPath.quadTo(ex, ey - w * 0.85f, ex + w, ey + w * 0.15f)
        canvas.drawPath(mouthPath, mouthPaint)
    }

    private fun drawClosedSleepingEye(canvas: Canvas, ex: Float, ey: Float, w: Float) {
        mouthPath.reset()
        mouthPath.moveTo(ex - w, ey)
        mouthPath.quadTo(ex, ey + w * 0.6f, ex + w, ey)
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
        val mw = r * 0.115f
        mouthPath.reset()
        when {
            effectiveMood == NotchGloryMood.TASK_COMPLETED ||
                effectiveMood == NotchGloryMood.HAPPY ||
                effectiveMood == NotchGloryMood.EXCITED -> {
                mouthPath.moveTo(mx - mw, my - r * 0.02f)
                mouthPath.quadTo(mx, my + r * 0.16f, mx + mw, my - r * 0.02f)
                mouthPath.close()
                canvas.drawPath(mouthPath, mouthFillPaint)
                canvas.drawPath(mouthPath, mouthPaint)
            }
            effectiveSleepy -> {
                canvas.drawOval(mx - mw * 0.52f, my - r * 0.03f, mx + mw * 0.52f, my + r * 0.075f, eyePaint)
            }
            effectiveMood == NotchGloryMood.OVERDUE -> {
                mouthPath.moveTo(mx - mw * 0.85f, my + r * 0.03f)
                mouthPath.quadTo(mx, my - r * 0.03f, mx + mw * 0.85f, my + r * 0.03f)
                canvas.drawPath(mouthPath, mouthPaint)
            }
            effectiveMood == NotchGloryMood.THINKING || effectiveMood == NotchGloryMood.ATTENTIVE -> {
                canvas.drawCircle(mx, my + r * 0.02f, (r * 0.035f).coerceAtLeast(1.2f), eyePaint)
            }
            effectiveMood == NotchGloryMood.PROUD || effectiveMood == NotchGloryMood.SUCCESS -> {
                mouthPath.moveTo(mx - mw * 1.15f, my - r * 0.02f)
                mouthPath.quadTo(mx, my + r * 0.13f, mx + mw * 1.15f, my - r * 0.02f)
                canvas.drawPath(mouthPath, mouthPaint)
            }
            else -> {
                mouthPath.moveTo(mx - mw, my - r * 0.01f)
                mouthPath.quadTo(mx, my + r * 0.085f, mx + mw, my - r * 0.01f)
                canvas.drawPath(mouthPath, mouthPaint)
            }
        }
    }

    companion object {
        /** One calm, consistent mood-rotation interval (24s, within 20-30s). */
        const val MOOD_ROTATE_INTERVAL_MS = 24_000L
        const val MOOD_HOLD_DURATION_MS = 4_500L

        val CUTE_ROTATION_MOODS: List<NotchGloryMood> = listOf(
            NotchGloryMood.HAPPY,
            NotchGloryMood.EXCITED,
            NotchGloryMood.ATTENTIVE,
            NotchGloryMood.THINKING,
            NotchGloryMood.PROUD,
            NotchGloryMood.SUCCESS,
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
