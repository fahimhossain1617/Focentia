package com.focentia.app.notch

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.view.View

enum class NotchIconKind {
    TASKS,
    FOCUS,
    TIMER,
    OPEN_APP,
    PLAY,
    PAUSE,
    PREV,
    NEXT,
    RESET,
    CHECK,
    PLUS,
}

/**
 * Crisp stroke/fill vector icon view matching Lucide proportions for Focentia Notch.
 */
class NotchIconView(
    context: Context,
    private var kind: NotchIconKind,
) : View(context) {

    private var tintColor: Int = Color.WHITE
    private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        color = tintColor
    }
    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = tintColor
    }
    private val path = Path()
    private val rect = RectF()

    fun setKind(nextKind: NotchIconKind) {
        if (kind != nextKind) {
            kind = nextKind
            invalidate()
        }
    }

    fun setTint(color: Int) {
        if (tintColor != color) {
            tintColor = color
            strokePaint.color = color
            fillPaint.color = color
            invalidate()
        }
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 4f || h <= 4f) return

        val s = minOf(w, h) * 0.62f
        val cx = w / 2f
        val cy = h / 2f
        val l = cx - s / 2f
        val t = cy - s / 2f
        val r = cx + s / 2f
        val b = cy + s / 2f
        strokePaint.strokeWidth = (s * 0.105f).coerceAtLeast(1.8f)

        when (kind) {
            NotchIconKind.TASKS -> {
                // Rounded check box + two lines
                rect.set(l + s * 0.05f, t + s * 0.10f, l + s * 0.40f, t + s * 0.45f)
                canvas.drawRoundRect(rect, s * 0.08f, s * 0.08f, strokePaint)
                canvas.drawLine(l + s * 0.54f, t + s * 0.27f, r - s * 0.04f, t + s * 0.27f, strokePaint)
                rect.set(l + s * 0.05f, b - s * 0.42f, l + s * 0.40f, b - s * 0.07f)
                canvas.drawRoundRect(rect, s * 0.08f, s * 0.08f, strokePaint)
                canvas.drawLine(l + s * 0.54f, b - s * 0.24f, r - s * 0.04f, b - s * 0.24f, strokePaint)
            }
            NotchIconKind.FOCUS -> {
                canvas.drawCircle(cx, cy, s * 0.44f, strokePaint)
                canvas.drawCircle(cx, cy, s * 0.22f, strokePaint)
                canvas.drawCircle(cx, cy, s * 0.07f, fillPaint)
            }
            NotchIconKind.TIMER -> {
                canvas.drawLine(cx - s * 0.14f, t + s * 0.04f, cx + s * 0.14f, t + s * 0.04f, strokePaint)
                canvas.drawLine(cx, t + s * 0.04f, cx, t + s * 0.16f, strokePaint)
                canvas.drawCircle(cx, cy + s * 0.06f, s * 0.38f, strokePaint)
                canvas.drawLine(cx, cy + s * 0.06f, cx + s * 0.16f, cy - s * 0.08f, strokePaint)
            }
            NotchIconKind.OPEN_APP -> {
                path.reset()
                path.moveTo(cx, t + s * 0.14f)
                path.lineTo(l + s * 0.22f, t + s * 0.14f)
                path.quadTo(l + s * 0.08f, t + s * 0.14f, l + s * 0.08f, t + s * 0.28f)
                path.lineTo(l + s * 0.08f, b - s * 0.18f)
                path.quadTo(l + s * 0.08f, b - s * 0.06f, l + s * 0.22f, b - s * 0.06f)
                path.lineTo(r - s * 0.28f, b - s * 0.06f)
                path.quadTo(r - s * 0.14f, b - s * 0.06f, r - s * 0.14f, b - s * 0.18f)
                path.lineTo(r - s * 0.14f, cy)
                canvas.drawPath(path, strokePaint)
                canvas.drawLine(cx - s * 0.04f, cy + s * 0.04f, r - s * 0.08f, t + s * 0.08f, strokePaint)
                canvas.drawLine(r - s * 0.34f, t + s * 0.08f, r - s * 0.08f, t + s * 0.08f, strokePaint)
                canvas.drawLine(r - s * 0.08f, t + s * 0.08f, r - s * 0.08f, t + s * 0.34f, strokePaint)
            }
            NotchIconKind.PLAY -> {
                path.reset()
                path.moveTo(l + s * 0.22f, t + s * 0.12f)
                path.lineTo(r - s * 0.12f, cy)
                path.lineTo(l + s * 0.22f, b - s * 0.12f)
                path.close()
                canvas.drawPath(path, fillPaint)
            }
            NotchIconKind.PAUSE -> {
                val barW = s * 0.19f
                rect.set(cx - s * 0.24f, t + s * 0.16f, cx - s * 0.24f + barW, b - s * 0.16f)
                canvas.drawRoundRect(rect, barW / 2f, barW / 2f, fillPaint)
                rect.set(cx + s * 0.24f - barW, t + s * 0.16f, cx + s * 0.24f, b - s * 0.16f)
                canvas.drawRoundRect(rect, barW / 2f, barW / 2f, fillPaint)
            }
            NotchIconKind.PREV -> {
                val barW = s * 0.11f
                rect.set(l + s * 0.14f, t + s * 0.20f, l + s * 0.14f + barW, b - s * 0.20f)
                canvas.drawRoundRect(rect, barW / 2f, barW / 2f, fillPaint)
                path.reset()
                path.moveTo(r - s * 0.14f, t + s * 0.18f)
                path.lineTo(l + s * 0.30f, cy)
                path.lineTo(r - s * 0.14f, b - s * 0.18f)
                path.close()
                canvas.drawPath(path, fillPaint)
            }
            NotchIconKind.NEXT -> {
                val barW = s * 0.11f
                rect.set(r - s * 0.14f - barW, t + s * 0.20f, r - s * 0.14f, b - s * 0.20f)
                canvas.drawRoundRect(rect, barW / 2f, barW / 2f, fillPaint)
                path.reset()
                path.moveTo(l + s * 0.14f, t + s * 0.18f)
                path.lineTo(r - s * 0.30f, cy)
                path.lineTo(l + s * 0.14f, b - s * 0.18f)
                path.close()
                canvas.drawPath(path, fillPaint)
            }
            NotchIconKind.RESET -> {
                rect.set(l + s * 0.14f, t + s * 0.14f, r - s * 0.14f, b - s * 0.14f)
                canvas.drawArc(rect, -35f, 290f, false, strokePaint)
                canvas.drawLine(r - s * 0.18f, t + s * 0.12f, r - s * 0.18f, t + s * 0.36f, strokePaint)
                canvas.drawLine(r - s * 0.40f, t + s * 0.34f, r - s * 0.18f, t + s * 0.36f, strokePaint)
            }
            NotchIconKind.CHECK -> {
                path.reset()
                path.moveTo(l + s * 0.18f, cy + s * 0.02f)
                path.lineTo(cx - s * 0.05f, b - s * 0.24f)
                path.lineTo(r - s * 0.16f, t + s * 0.24f)
                canvas.drawPath(path, strokePaint)
            }
            NotchIconKind.PLUS -> {
                canvas.drawLine(cx, t + s * 0.18f, cx, b - s * 0.18f, strokePaint)
                canvas.drawLine(l + s * 0.18f, cy, r - s * 0.18f, cy, strokePaint)
            }
        }
    }
}
