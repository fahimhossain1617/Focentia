package com.focentia.app.notch

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.util.TypedValue
import android.view.View
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Circular progress ring with large centered time readout for the Focus tab running view.
 */
class NotchFocusRingView(context: Context) : View(context) {

    private var progress: Float = 0f
    private var timeText: String = "25:00"
    private var subText: String = ""

    private val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val progressPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val timePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
        textAlign = Paint.Align.CENTER
    }
    private val subPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = Typeface.create("sans-serif", Typeface.NORMAL)
        textAlign = Paint.Align.CENTER
    }
    private val arcRect = RectF()

    fun applyPalette(palette: NotchPalette) {
        trackPaint.color = palette.softTintStrong
        progressPaint.color = palette.accent
        timePaint.color = palette.textPrimary
        subPaint.color = palette.textSecondary
        invalidate()
    }

    fun update(progressFraction: Float, formattedTime: String, subtitle: String) {
        val clamped = progressFraction.coerceIn(0f, 1f)
        if (kotlin.math.abs(progress - clamped) > 0.003f || timeText != formattedTime || subText != subtitle) {
            progress = clamped
            timeText = formattedTime
            subText = subtitle
            invalidate()
        }
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val desired = dp(116)
        setMeasuredDimension(
            resolveSize(desired, widthMeasureSpec),
            resolveSize(desired, heightMeasureSpec)
        )
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        val dim = min(w, h)
        if (dim <= 16f) return

        val stroke = dp(6).toFloat()
        trackPaint.strokeWidth = stroke
        progressPaint.strokeWidth = stroke

        val pad = stroke / 2f + dp(2)
        val left = (w - dim) / 2f + pad
        val top = (h - dim) / 2f + pad
        arcRect.set(left, top, left + dim - pad * 2f, top + dim - pad * 2f)

        canvas.drawOval(arcRect, trackPaint)
        canvas.drawArc(arcRect, -90f, 360f * progress, false, progressPaint)

        timePaint.textSize = sp(22f)
        subPaint.textSize = sp(10.5f)
        val cx = w / 2f
        val cy = h / 2f
        val timeFm = timePaint.fontMetrics
        val timeBaseline = cy - (timeFm.ascent + timeFm.descent) / 2f - if (subText.isNotEmpty()) dp(6) else 0
        canvas.drawText(timeText, cx, timeBaseline, timePaint)

        if (subText.isNotEmpty()) {
            val truncated = if (subText.length > 14) subText.take(13) + "…" else subText
            canvas.drawText(truncated, cx, timeBaseline + dp(16), subPaint)
        }
    }

    private fun dp(v: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), context.resources.displayMetrics).roundToInt()

    private fun sp(v: Float): Float =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, v, context.resources.displayMetrics)
}
