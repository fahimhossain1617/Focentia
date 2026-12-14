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
import java.util.Random
import kotlin.math.min

/**
 * Native Canvas rendering of Glory's Orb face matching AIOrbFace.tsx proportions,
 * palette, and mood set:
 * - Idle: blinks, glances left/right, sometimes smiles or looks thoughtful every 6-12s.
 * - Focus: calm and attentive, minimal movement + thin accent progress ring.
 * - Task completed: happy with small bounce.
 * - Late night: sleepy.
 * - Overdue task: gently concerned.
 * Stops all animations immediately when screen is off or system animations are disabled.
 */
class NotchGloryView(context: Context) : View(context) {

    private var accentColor: Int = Color.parseColor("#5B8DEF")
    private var focusProgress: Float = 0f
    private var showProgressRing: Boolean = false
    private var mood: NotchGloryMood = NotchGloryMood.IDLE
    private var movementEnabled: Boolean = true
    private var screenInteractive: Boolean = true

    private var gazeX: Float = 0f
    private var gazeY: Float = 0f
    private var blinkProgress: Float = 0f
    private var bounceOffsetPx: Float = 0f
    private var idleSmile: Boolean = false
    private var idleThoughtful: Boolean = false

    private val animHandler = Handler(Looper.getMainLooper())
    private val rng = Random()
    private var isAttached = false

    private var bounceAnimator: ValueAnimator? = null
    private var gazeAnimator: ValueAnimator? = null
    private var blinkAnimator: ValueAnimator? = null

    private val idleActionRunnable = object : Runnable {
        override fun run() {
            if (!canAnimate()) return
            runMoodTick()
            scheduleNextTick()
        }
    }

    private val resetExpressionRunnable = Runnable {
        idleSmile = false
        idleThoughtful = false
        animateGazeTo(0f, 0f)
        invalidate()
    }

    private val ringTrackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = Color.argb(45, 255, 255, 255)
    }

    private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        color = accentColor
    }

    private val orbPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val orbStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = Color.argb(95, 148, 163, 184)
    }
    private val specularPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(190, 255, 255, 255)
    }
    private val blushPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val eyePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#080D1A")
    }
    private val irisPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(100, 2, 132, 199)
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
                idleSmile = false
                idleThoughtful = false
                animateGazeTo(0f, 0f)
            }
            if (nextMood == NotchGloryMood.TASK_COMPLETED) {
                triggerBounce()
            }
            rescheduleAnimations()
            invalidate()
        }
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
        bounceAnimator = ValueAnimator.ofFloat(0f, -amp, 0f, -amp * 0.4f, 0f).apply {
            duration = 420L
            interpolator = DecelerateInterpolator()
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
        idleSmile = false
        idleThoughtful = false
    }

    private fun stopAllAnimations() {
        animHandler.removeCallbacksAndMessages(null)
        bounceAnimator?.cancel()
        bounceAnimator = null
        gazeAnimator?.cancel()
        gazeAnimator = null
        blinkAnimator?.cancel()
        blinkAnimator = null
    }

    private fun rescheduleAnimations() {
        animHandler.removeCallbacks(idleActionRunnable)
        if (canAnimate() && (mood == NotchGloryMood.IDLE || mood == NotchGloryMood.FOCUS || mood == NotchGloryMood.OVERDUE)) {
            scheduleNextTick()
        }
    }

    private fun scheduleNextTick() {
        animHandler.removeCallbacks(idleActionRunnable)
        if (!canAnimate()) return
        // 6-12 seconds random cadence for Idle; calm 8-12s blink for Focus/Overdue
        val delayMs = when (mood) {
            NotchGloryMood.IDLE -> 6000L + rng.nextInt(6001).toLong()
            NotchGloryMood.FOCUS, NotchGloryMood.OVERDUE -> 8000L + rng.nextInt(4001).toLong()
            else -> return
        }
        animHandler.postDelayed(idleActionRunnable, delayMs)
    }

    private fun runMoodTick() {
        if (!canAnimate()) return
        if (mood == NotchGloryMood.FOCUS || mood == NotchGloryMood.OVERDUE) {
            // Calm and attentive: gentle blink only
            triggerBlink()
            return
        }
        if (mood != NotchGloryMood.IDLE) return

        when (rng.nextInt(5)) {
            0 -> triggerBlink()
            1 -> {
                // Glance left
                animateGazeTo(-0.78f, 0.05f)
                animHandler.removeCallbacks(resetExpressionRunnable)
                animHandler.postDelayed(resetExpressionRunnable, 1300L)
            }
            2 -> {
                // Glance right
                animateGazeTo(0.78f, 0.05f)
                animHandler.removeCallbacks(resetExpressionRunnable)
                animHandler.postDelayed(resetExpressionRunnable, 1300L)
            }
            3 -> {
                // Warm brief smile
                idleSmile = true
                idleThoughtful = false
                invalidate()
                animHandler.removeCallbacks(resetExpressionRunnable)
                animHandler.postDelayed(resetExpressionRunnable, 1800L)
            }
            else -> {
                // Thoughtful look
                idleThoughtful = true
                idleSmile = false
                animateGazeTo(0.35f, -0.45f)
                animHandler.removeCallbacks(resetExpressionRunnable)
                animHandler.postDelayed(resetExpressionRunnable, 1800L)
            }
        }
    }

    private fun triggerBlink() {
        if (!canAnimate()) return
        blinkAnimator?.cancel()
        blinkAnimator = ValueAnimator.ofFloat(0f, 1f, 0f).apply {
            duration = 160L
            addUpdateListener {
                blinkProgress = it.animatedValue as Float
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
            duration = 240L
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
            (minDim / 2f) - 1.5f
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
            orbStrokePaint.strokeWidth = (orbRadius * 0.03f).coerceAtLeast(1f)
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

        val gx = if (movementEnabled) gazeX * orbRadius * 0.08f else 0f
        val gy = if (movementEnabled) gazeY * orbRadius * 0.06f else 0f

        val blushRx = orbRadius * 0.14f
        val blushRy = orbRadius * 0.085f
        val blushY = cy + orbRadius * 0.06f
        val blushLx = cx - orbRadius * 0.58f + gx * 0.4f
        val blushRxPos = cx + orbRadius * 0.58f + gx * 0.4f
        blushPaint.shader = RadialGradient(
            blushLx, blushY, blushRx,
            Color.argb(110, 255, 51, 102), Color.TRANSPARENT, Shader.TileMode.CLAMP
        )
        canvas.drawOval(blushLx - blushRx, blushY - blushRy, blushLx + blushRx, blushY + blushRy, blushPaint)
        blushPaint.shader = RadialGradient(
            blushRxPos, blushY, blushRx,
            Color.argb(110, 255, 51, 102), Color.TRANSPARENT, Shader.TileMode.CLAMP
        )
        canvas.drawOval(blushRxPos - blushRx, blushY - blushRy, blushRxPos + blushRx, blushY + blushRy, blushPaint)

        val eyeLx = cx - orbRadius * 0.33f + gx
        val eyeRx = cx + orbRadius * 0.33f + gx
        val eyeY = cy - orbRadius * 0.14f + gy
        val eyeW = orbRadius * 0.165f
        val eyeH = orbRadius * 0.195f

        browPaint.strokeWidth = (orbRadius * 0.042f).coerceAtLeast(1.1f)
        drawBrows(canvas, eyeLx, eyeRx, eyeY, orbRadius)

        when {
            mood == NotchGloryMood.SLEEPY -> {
                drawClosedSleepingEye(canvas, eyeLx, eyeY, eyeW)
                drawClosedSleepingEye(canvas, eyeRx, eyeY, eyeW)
            }
            mood == NotchGloryMood.TASK_COMPLETED || (mood == NotchGloryMood.IDLE && idleSmile) -> {
                drawHappyArchEye(canvas, eyeLx, eyeY, eyeW)
                drawHappyArchEye(canvas, eyeRx, eyeY, eyeW)
            }
            blinkProgress > 0.72f -> {
                drawBlinkLine(canvas, eyeLx, eyeY, eyeW)
                drawBlinkLine(canvas, eyeRx, eyeY, eyeW)
            }
            else -> {
                val scaleY = (1f - blinkProgress * 0.85f).coerceAtLeast(0.15f)
                drawAnimeEye(canvas, eyeLx, eyeY, eyeW, eyeH * scaleY, gx, gy)
                drawAnimeEye(canvas, eyeRx, eyeY, eyeW, eyeH * scaleY, gx, gy)
            }
        }

        val mouthCx = cx + gx * 0.5f
        val mouthCy = cy + orbRadius * 0.08f + gy * 0.4f
        mouthPaint.strokeWidth = (orbRadius * 0.042f).coerceAtLeast(1.1f)
        drawMouth(canvas, mouthCx, mouthCy, orbRadius)
    }

    private fun drawBrows(canvas: Canvas, eyeLx: Float, eyeRx: Float, eyeY: Float, r: Float) {
        val browY = eyeY - r * 0.25f
        val bw = r * 0.15f
        browPath.reset()
        when {
            mood == NotchGloryMood.SLEEPY -> {
                browPath.moveTo(eyeLx - bw, browY + r * 0.04f)
                browPath.quadTo(eyeLx, browY + r * 0.08f, eyeLx + bw, browY + r * 0.05f)
                browPath.moveTo(eyeRx - bw, browY + r * 0.05f)
                browPath.quadTo(eyeRx, browY + r * 0.08f, eyeRx + bw, browY + r * 0.04f)
            }
            mood == NotchGloryMood.OVERDUE -> {
                browPath.moveTo(eyeLx - bw, browY + r * 0.03f)
                browPath.quadTo(eyeLx, browY - r * 0.06f, eyeLx + bw, browY + r * 0.01f)
                browPath.moveTo(eyeRx - bw, browY + r * 0.01f)
                browPath.quadTo(eyeRx, browY - r * 0.06f, eyeRx + bw, browY + r * 0.03f)
            }
            mood == NotchGloryMood.FOCUS -> {
                browPath.moveTo(eyeLx - bw, browY - r * 0.01f)
                browPath.lineTo(eyeLx + bw, browY + r * 0.03f)
                browPath.moveTo(eyeRx + bw, browY - r * 0.01f)
                browPath.lineTo(eyeRx - bw, browY + r * 0.03f)
            }
            mood == NotchGloryMood.IDLE && idleThoughtful -> {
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

    private fun drawMouth(canvas: Canvas, mx: Float, my: Float, r: Float) {
        val mw = r * 0.11f
        mouthPath.reset()
        when {
            mood == NotchGloryMood.TASK_COMPLETED -> {
                mouthPath.moveTo(mx - mw, my - r * 0.02f)
                mouthPath.quadTo(mx, my + r * 0.16f, mx + mw, my - r * 0.02f)
                mouthPath.close()
                canvas.drawPath(mouthPath, mouthFillPaint)
                canvas.drawPath(mouthPath, mouthPaint)
            }
            mood == NotchGloryMood.SLEEPY -> {
                canvas.drawOval(mx - mw * 0.55f, my - r * 0.03f, mx + mw * 0.55f, my + r * 0.08f, eyePaint)
            }
            mood == NotchGloryMood.OVERDUE -> {
                mouthPath.moveTo(mx - mw * 0.85f, my + r * 0.03f)
                mouthPath.quadTo(mx, my - r * 0.03f, mx + mw * 0.85f, my + r * 0.03f)
                canvas.drawPath(mouthPath, mouthPaint)
            }
            mood == NotchGloryMood.IDLE && idleThoughtful -> {
                canvas.drawCircle(mx, my + r * 0.02f, (r * 0.035f).coerceAtLeast(1.2f), eyePaint)
            }
            else -> {
                mouthPath.moveTo(mx - mw, my - r * 0.01f)
                mouthPath.quadTo(mx, my + r * 0.08f, mx + mw, my - r * 0.01f)
                canvas.drawPath(mouthPath, mouthPaint)
            }
        }
    }

    companion object {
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
