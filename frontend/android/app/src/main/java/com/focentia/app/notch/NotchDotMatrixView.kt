package com.focentia.app.notch

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.os.SystemClock
import android.util.TypedValue
import android.view.View
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.sin
import kotlin.random.Random

/**
 * Exact Section E4 3x10 dot matrix view:
 * - Dots 3x10, 5dp diameter, gap 4dp.
 * - Smooths incoming RMS with fast attack / gentle release (`smoothedLevel`).
 * - Idle state (`smoothedLevel < 0.05f`): calm, quiet baseline with 1-2 slow subtle pulsing dots (~0.42-0.68).
 * - Speech state (`smoothedLevel >= 0.05f`): dynamic sweeping wave and pulse (0.55..1.0) synced with voice cadence.
 */
class NotchDotMatrixView(
    context: Context,
    dotColor: Int,
) : View(context) {

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = dotColor
        style = Paint.Style.FILL
    }
    private var baseColor = dotColor
    private var targetLevel: Float = 0f
    private var smoothedLevel: Float = 0f
    private var running = false

    private val dotDiameterPx = dp(5f)
    private val dotRadiusPx = dotDiameterPx / 2f
    private val gapPx = dp(4f)
    private val pitchPx = dotDiameterPx + gapPx

    private val startUptime = SystemClock.uptimeMillis()
    private var lastFrameMs = startUptime
    private val blinkStartMs = LongArray(30) { -1000L }
    private var lastBlinkTriggerMs = 0L

    private val tickRunnable = object : Runnable {
        override fun run() {
            if (!running) return
            invalidate()
            postDelayed(this, 33L)
        }
    }

    fun setDotColor(color: Int) {
        baseColor = color
        paint.color = color
        invalidate()
    }

    fun setRms(rms: Float) {
        targetLevel = rms.coerceIn(0f, 1f)
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        running = true
        lastFrameMs = SystemClock.uptimeMillis()
        post(tickRunnable)
    }

    override fun onDetachedFromWindow() {
        running = false
        removeCallbacks(tickRunnable)
        super.onDetachedFromWindow()
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val w = (9 * pitchPx + dotDiameterPx).toInt() + paddingLeft + paddingRight
        val h = (2 * pitchPx + dotDiameterPx).toInt() + paddingTop + paddingBottom
        setMeasuredDimension(w, h)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val now = SystemClock.uptimeMillis()
        val dtSec = ((now - lastFrameMs).coerceIn(1L, 100L)) / 1000f
        lastFrameMs = now
        val elapsed = now - startUptime

        // Fast attack, gentle release smoothing
        val rate = if (targetLevel > smoothedLevel) 18f else 5.5f
        val alpha = (1f - exp((-dtSec * rate).toDouble()).toFloat()).coerceIn(0.05f, 1f)
        smoothedLevel += (targetLevel - smoothedLevel) * alpha
        if (targetLevel == 0f && smoothedLevel < 0.004f) {
            smoothedLevel = 0f
        }

        val isSpeaking = smoothedLevel >= 0.05f
        val speechEnergy = if (isSpeaking) {
            ((smoothedLevel - 0.05f) / 0.95f).coerceIn(0f, 1f)
        } else {
            0f
        }

        // Only trigger dynamic blinks when speaking
        if (isSpeaking && now - lastBlinkTriggerMs >= 110L) {
            lastBlinkTriggerMs = now
            val count = if (Random.nextBoolean()) 2 else 3
            repeat(count) {
                blinkStartMs[Random.nextInt(30)] = now
            }
        }

        // head ping-pongs column 0..9 (700ms each way, ease in-out)
        val cyclePos = (elapsed % 1400L).toFloat() / 700f
        val linear = if (cyclePos <= 1f) cyclePos else (2f - cyclePos)
        val eased = (0.5f - 0.5f * cos(linear * PI)).toFloat()
        val head = eased * 9f

        // Calm idle pulse selects 2 subtle dots slowly rotating every 2.4s
        val idlePhase = (elapsed % 2400L) / 2400f
        val idleSlot = ((elapsed / 2400L).toInt()) % 10
        val idleGlow = (0.5f - 0.5f * cos(idlePhase * 2.0 * PI)).toFloat()
        val idleDotA = 10 + idleSlot // middle row
        val idleDotB = 10 + ((idleSlot + 4) % 10)

        val startX = paddingLeft + dotRadiusPx
        val startY = paddingTop + dotRadiusPx

        for (i in 0 until 30) {
            val col = i % 10
            val row = i / 10

            val opacity = if (!isSpeaking) {
                val base = 0.42f
                val gentlePulse = when (i) {
                    idleDotA -> 0.26f * idleGlow
                    idleDotB -> 0.20f * (1f - idleGlow)
                    else -> 0f
                }
                (base + gentlePulse).coerceIn(0.42f, 0.68f)
            } else {
                val diff = (col - head).toDouble()
                val sweep = exp(-(diff * diff) / 3.0).toFloat()
                val rowGain = if (row == 1) 1.0f else (0.78f + 0.22f * sin(col * 0.9 + elapsed * 0.012).toFloat().coerceAtLeast(0f))
                val blinkAge = now - blinkStartMs[i]
                val blink = if (blinkAge in 0..250L) (1f - blinkAge / 250f) else 0f

                val rawActive = 0.55f +
                    sweep * (0.26f + 0.34f * speechEnergy) * rowGain +
                    blink * (0.18f + 0.25f * speechEnergy)
                rawActive.coerceIn(0.55f, 1.0f)
            }

            paint.color = baseColor
            paint.alpha = (opacity * 255f).toInt().coerceIn(20, 255)
            val cx = startX + col * pitchPx
            val cy = startY + row * pitchPx
            canvas.drawCircle(cx, cy, dotRadiusPx, paint)
        }
    }

    private fun dp(v: Float): Float = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        v,
        resources.displayMetrics,
    )
}
