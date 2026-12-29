package com.focentia.app.notch

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.drawable.Drawable

/**
 * Native Kotlin equivalent of Focentia Navy uniform glass capsule & continuous 1px border (.gbar / .gorb).
 * - Dark:  uniform fill rgba(17,24,39,.72); uniform continuous 1dp border rgba(138,174,224,.22)
 * - Light: uniform fill rgba(255,255,255,.92); uniform continuous 1dp border rgba(34,58,94,.18)
 */
class GlassCurvedRimDrawable(
    private val isDark: Boolean,
    private val density: Float,
    private val isCapsule: Boolean = true,
    private val fillColorOverride: Int? = null,
    private val hideRim: Boolean = false,
) : Drawable() {

    private val rect = RectF()
    private val strokeRect = RectF()

    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = (1f * density).coerceAtLeast(1f)
        color = if (isDark) Color.argb(56, 138, 174, 224) else Color.argb(46, 34, 58, 94)
    }

    private val fillDefault = if (isDark) Color.argb(184, 17, 24, 39) else Color.argb(235, 255, 255, 255)

    override fun draw(canvas: Canvas) {
        val b = bounds
        val w = b.width()
        val h = b.height()
        if (w <= 0 || h <= 0) return

        rect.set(b.left.toFloat(), b.top.toFloat(), b.right.toFloat(), b.bottom.toFloat())
        val radius = rect.height() / 2f

        fillPaint.color = fillColorOverride ?: fillDefault
        canvas.drawRoundRect(rect, radius, radius, fillPaint)

        if (!hideRim) {
            val halfStroke = rimPaint.strokeWidth / 2f
            strokeRect.set(
                rect.left + halfStroke,
                rect.top + halfStroke,
                rect.right - halfStroke,
                rect.bottom - halfStroke,
            )
            canvas.drawRoundRect(strokeRect, strokeRect.height() / 2f, strokeRect.height() / 2f, rimPaint)
        }
    }

    override fun setAlpha(alpha: Int) {
        fillPaint.alpha = alpha
        rimPaint.alpha = alpha
        invalidateSelf()
    }

    override fun setColorFilter(colorFilter: ColorFilter?) {
        fillPaint.colorFilter = colorFilter
        rimPaint.colorFilter = colorFilter
        invalidateSelf()
    }

    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT

    companion object {
        fun attachPressFeedback(view: android.view.View) {
            view.setOnTouchListener { v, ev ->
                when (ev.actionMasked) {
                    android.view.MotionEvent.ACTION_DOWN -> {
                        v.animate().scaleX(0.96f).scaleY(0.96f).setDuration(120L).start()
                    }
                    android.view.MotionEvent.ACTION_UP,
                    android.view.MotionEvent.ACTION_CANCEL -> {
                        v.animate().scaleX(1f).scaleY(1f).setDuration(120L).start()
                    }
                }
                false
            }
        }
    }
}
