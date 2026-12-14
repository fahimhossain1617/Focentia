package com.focentia.app.notch

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.View
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * Decorative music waveform styled after Focentia's VoiceWaveform.tsx (center-weighted harmonic bars).
 * Driven strictly by MediaController play/pause state — never records audio and never uses RECORD_AUDIO.
 */
class NotchWaveView(
    context: Context,
    private val compact: Boolean,
) : View(context) {

    private var isPlaying: Boolean = false
    private var screenInteractive: Boolean = true
    private var accentColor: Int = Color.WHITE
    private var phase: Float = 0f

    private val handler = Handler(Looper.getMainLooper())
    private var isAttached = false

    private val barPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(235, 255, 255, 255)
    }
    private val rect = RectF()

    private val tickRunnable = object : Runnable {
        override fun run() {
            if (!shouldAnimate()) return
            phase += 0.16f
            invalidate()
            handler.postDelayed(this, 33L)
        }
    }

    fun setPlaying(playing: Boolean) {
        if (isPlaying != playing) {
            isPlaying = playing
            updateTicker()
            invalidate()
        }
    }

    fun setScreenInteractive(interactive: Boolean) {
        if (screenInteractive != interactive) {
            screenInteractive = interactive
            updateTicker()
            invalidate()
        }
    }

    fun setAccentColor(color: Int) {
        accentColor = color
        barPaint.color = if (compact) color else Color.argb(235, 255, 255, 255)
        invalidate()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        isAttached = true
        updateTicker()
    }

    override fun onDetachedFromWindow() {
        isAttached = false
        handler.removeCallbacks(tickRunnable)
        super.onDetachedFromWindow()
    }

    private fun shouldAnimate(): Boolean =
        isAttached &&
            isPlaying &&
            screenInteractive &&
            !NotchGloryView.areSystemAnimationsDisabled(context)

    private fun updateTicker() {
        handler.removeCallbacks(tickRunnable)
        if (shouldAnimate()) {
            handler.post(tickRunnable)
        }
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 4f || h <= 4f) return

        val barWidth = if (compact) dpF(2.2f) else dpF(2.5f)
        val gap = if (compact) dpF(2.2f) else dpF(3.2f)
        val step = barWidth + gap
        val totalBars = if (compact) {
            4
        } else {
            ((w - dpF(8f)) / step).toInt().coerceIn(12, 34)
        }

        val startX = (w - totalBars * step + gap) / 2f
        val centerY = h / 2f
        val centerIdx = (totalBars - 1) / 2f
        val minBarH = dpF(3f)
        val maxBarH = (h * 0.84f).coerceAtLeast(minBarH + 2f)

        for (i in 0 until totalBars) {
            val x = startX + i * step
            val dist = if (centerIdx > 0f) abs(i - centerIdx) / centerIdx else 0f
            val envelope = 1f - dist.pow(1.1f) * 0.68f

            val barH = if (!isPlaying) {
                minBarH + (1f - dist * 0.4f) * dpF(2f)
            } else {
                val wave = sin(phase * 1.4f - dist * 5.2f)
                val harmonic = cos(phase * 0.9f + i * 0.65f) * 0.25f
                val normalized = ((wave * 0.45f + 0.5f) + harmonic).coerceIn(0.08f, 1f)
                minBarH + normalized * (maxBarH - minBarH) * envelope
            }

            val top = centerY - barH / 2f
            val bottom = centerY + barH / 2f
            rect.set(x, top, x + barWidth, bottom)
            canvas.drawRoundRect(rect, barWidth / 2f, barWidth / 2f, barPaint)
        }
    }

    private fun dpF(value: Float): Float =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            context.resources.displayMetrics
        )
}
