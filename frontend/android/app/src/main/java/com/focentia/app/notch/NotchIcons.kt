package com.focentia.app.notch

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.view.View

enum class NotchIconKind {
    HOME,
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
    CLOSE,
    // Home Quick Access & status icons
    PLANNER,
    NOTES,
    MIND,
    DIARY,
    LEARNING,
    GLORY,
    BLOCKER,
    AUDIO,
    WEATHER,
    CLOCK,
}

/**
 * Crisp consistent line-art vector icon view matching Lucide stroke proportions.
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

        val s = minOf(w, h) * 0.68f
        val cx = w / 2f
        val cy = h / 2f
        val l = cx - s / 2f
        val t = cy - s / 2f
        val r = cx + s / 2f
        val b = cy + s / 2f
        strokePaint.strokeWidth = (s * 0.095f).coerceIn(1.5f, 3.6f)

        when (kind) {
            NotchIconKind.HOME -> {
                path.reset()
                path.moveTo(l + s * 0.08f, cy - s * 0.04f)
                path.lineTo(cx, t + s * 0.08f)
                path.lineTo(r - s * 0.08f, cy - s * 0.04f)
                canvas.drawPath(path, strokePaint)
                path.reset()
                path.moveTo(l + s * 0.20f, cy - s * 0.02f)
                path.lineTo(l + s * 0.20f, b - s * 0.12f)
                path.quadTo(l + s * 0.20f, b - s * 0.06f, l + s * 0.28f, b - s * 0.06f)
                path.lineTo(r - s * 0.28f, b - s * 0.06f)
                path.quadTo(r - s * 0.20f, b - s * 0.06f, r - s * 0.20f, b - s * 0.12f)
                path.lineTo(r - s * 0.20f, cy - s * 0.02f)
                canvas.drawPath(path, strokePaint)
            }
            NotchIconKind.TASKS -> {
                rect.set(l + s * 0.06f, t + s * 0.12f, l + s * 0.38f, t + s * 0.44f)
                canvas.drawRoundRect(rect, s * 0.08f, s * 0.08f, strokePaint)
                canvas.drawLine(l + s * 0.52f, t + s * 0.28f, r - s * 0.04f, t + s * 0.28f, strokePaint)
                rect.set(l + s * 0.06f, b - s * 0.42f, l + s * 0.38f, b - s * 0.10f)
                canvas.drawRoundRect(rect, s * 0.08f, s * 0.08f, strokePaint)
                canvas.drawLine(l + s * 0.52f, b - s * 0.26f, r - s * 0.04f, b - s * 0.26f, strokePaint)
            }
            NotchIconKind.FOCUS -> {
                canvas.drawCircle(cx, cy, s * 0.42f, strokePaint)
                canvas.drawCircle(cx, cy, s * 0.21f, strokePaint)
                canvas.drawCircle(cx, cy, s * 0.06f, fillPaint)
            }
            NotchIconKind.TIMER -> {
                canvas.drawLine(cx - s * 0.14f, t + s * 0.05f, cx + s * 0.14f, t + s * 0.05f, strokePaint)
                canvas.drawLine(cx, t + s * 0.05f, cx, t + s * 0.16f, strokePaint)
                canvas.drawCircle(cx, cy + s * 0.06f, s * 0.37f, strokePaint)
                canvas.drawLine(cx, cy + s * 0.06f, cx + s * 0.15f, cy - s * 0.08f, strokePaint)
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
                path.moveTo(l + s * 0.24f, t + s * 0.14f)
                path.lineTo(r - s * 0.12f, cy)
                path.lineTo(l + s * 0.24f, b - s * 0.14f)
                path.close()
                canvas.drawPath(path, fillPaint)
            }
            NotchIconKind.PAUSE -> {
                val barW = s * 0.18f
                rect.set(cx - s * 0.24f, t + s * 0.16f, cx - s * 0.24f + barW, b - s * 0.16f)
                canvas.drawRoundRect(rect, barW / 2f, barW / 2f, fillPaint)
                rect.set(cx + s * 0.24f - barW, t + s * 0.16f, cx + s * 0.24f, b - s * 0.16f)
                canvas.drawRoundRect(rect, barW / 2f, barW / 2f, fillPaint)
            }
            NotchIconKind.PREV -> {
                val barW = s * 0.10f
                rect.set(l + s * 0.14f, t + s * 0.22f, l + s * 0.14f + barW, b - s * 0.22f)
                canvas.drawRoundRect(rect, barW / 2f, barW / 2f, fillPaint)
                path.reset()
                path.moveTo(r - s * 0.14f, t + s * 0.20f)
                path.lineTo(l + s * 0.30f, cy)
                path.lineTo(r - s * 0.14f, b - s * 0.20f)
                path.close()
                canvas.drawPath(path, fillPaint)
            }
            NotchIconKind.NEXT -> {
                val barW = s * 0.10f
                rect.set(r - s * 0.14f - barW, t + s * 0.22f, r - s * 0.14f, b - s * 0.22f)
                canvas.drawRoundRect(rect, barW / 2f, barW / 2f, fillPaint)
                path.reset()
                path.moveTo(l + s * 0.14f, t + s * 0.20f)
                path.lineTo(r - s * 0.30f, cy)
                path.lineTo(l + s * 0.14f, b - s * 0.20f)
                path.close()
                canvas.drawPath(path, fillPaint)
            }
            NotchIconKind.RESET -> {
                rect.set(l + s * 0.14f, t + s * 0.14f, r - s * 0.14f, b - s * 0.14f)
                canvas.drawArc(rect, -35f, 290f, false, strokePaint)
                canvas.drawLine(r - s * 0.18f, t + s * 0.12f, r - s * 0.18f, t + s * 0.34f, strokePaint)
                canvas.drawLine(r - s * 0.38f, t + s * 0.32f, r - s * 0.18f, t + s * 0.34f, strokePaint)
            }
            NotchIconKind.CHECK -> {
                path.reset()
                path.moveTo(l + s * 0.18f, cy + s * 0.02f)
                path.lineTo(cx - s * 0.04f, b - s * 0.24f)
                path.lineTo(r - s * 0.16f, t + s * 0.24f)
                canvas.drawPath(path, strokePaint)
            }
            NotchIconKind.PLUS -> {
                canvas.drawLine(cx, t + s * 0.18f, cx, b - s * 0.18f, strokePaint)
                canvas.drawLine(l + s * 0.18f, cy, r - s * 0.18f, cy, strokePaint)
            }
            NotchIconKind.CLOSE -> {
                canvas.drawLine(l + s * 0.22f, t + s * 0.22f, r - s * 0.22f, b - s * 0.22f, strokePaint)
                canvas.drawLine(r - s * 0.22f, t + s * 0.22f, l + s * 0.22f, b - s * 0.22f, strokePaint)
            }
            NotchIconKind.PLANNER -> {
                rect.set(l + s * 0.10f, t + s * 0.20f, r - s * 0.10f, b - s * 0.08f)
                canvas.drawRoundRect(rect, s * 0.12f, s * 0.12f, strokePaint)
                canvas.drawLine(l + s * 0.32f, t + s * 0.08f, l + s * 0.32f, t + s * 0.24f, strokePaint)
                canvas.drawLine(r - s * 0.32f, t + s * 0.08f, r - s * 0.32f, t + s * 0.24f, strokePaint)
                canvas.drawLine(l + s * 0.12f, t + s * 0.42f, r - s * 0.12f, t + s * 0.42f, strokePaint)
            }
            NotchIconKind.NOTES -> {
                rect.set(l + s * 0.16f, t + s * 0.08f, r - s * 0.16f, b - s * 0.08f)
                canvas.drawRoundRect(rect, s * 0.10f, s * 0.10f, strokePaint)
                canvas.drawLine(l + s * 0.30f, t + s * 0.34f, r - s * 0.30f, t + s * 0.34f, strokePaint)
                canvas.drawLine(l + s * 0.30f, cy + s * 0.02f, r - s * 0.30f, cy + s * 0.02f, strokePaint)
                canvas.drawLine(l + s * 0.30f, b - s * 0.30f, cx + s * 0.06f, b - s * 0.30f, strokePaint)
            }
            NotchIconKind.MIND -> {
                // Thought / brain-spark bulb
                canvas.drawCircle(cx, cy - s * 0.08f, s * 0.28f, strokePaint)
                canvas.drawLine(cx - s * 0.12f, b - s * 0.20f, cx + s * 0.12f, b - s * 0.20f, strokePaint)
                canvas.drawLine(cx - s * 0.08f, b - s * 0.08f, cx + s * 0.08f, b - s * 0.08f, strokePaint)
            }
            NotchIconKind.DIARY -> {
                // Closed notebook with spine (never leaks content)
                rect.set(l + s * 0.16f, t + s * 0.08f, r - s * 0.14f, b - s * 0.08f)
                canvas.drawRoundRect(rect, s * 0.10f, s * 0.10f, strokePaint)
                canvas.drawLine(l + s * 0.32f, t + s * 0.08f, l + s * 0.32f, b - s * 0.08f, strokePaint)
            }
            NotchIconKind.LEARNING -> {
                // Open book / study cap
                path.reset()
                path.moveTo(l + s * 0.06f, cy - s * 0.06f)
                path.lineTo(cx, t + s * 0.14f)
                path.lineTo(r - s * 0.06f, cy - s * 0.06f)
                path.lineTo(cx, cy + s * 0.14f)
                path.close()
                canvas.drawPath(path, strokePaint)
                path.reset()
                path.moveTo(l + s * 0.22f, cy + s * 0.04f)
                path.lineTo(l + s * 0.22f, b - s * 0.16f)
                path.quadTo(cx, b - s * 0.04f, r - s * 0.22f, b - s * 0.16f)
                path.lineTo(r - s * 0.22f, cy + s * 0.04f)
                canvas.drawPath(path, strokePaint)
            }
            NotchIconKind.GLORY -> {
                // Four-point AI spark
                path.reset()
                path.moveTo(cx, t + s * 0.06f)
                path.quadTo(cx, cy, r - s * 0.06f, cy)
                path.quadTo(cx, cy, cx, b - s * 0.06f)
                path.quadTo(cx, cy, l + s * 0.06f, cy)
                path.quadTo(cx, cy, cx, t + s * 0.06f)
                path.close()
                canvas.drawPath(path, strokePaint)
            }
            NotchIconKind.BLOCKER -> {
                // Shield
                path.reset()
                path.moveTo(cx, t + s * 0.06f)
                path.lineTo(r - s * 0.14f, t + s * 0.22f)
                path.lineTo(r - s * 0.14f, cy + s * 0.08f)
                path.quadTo(r - s * 0.14f, b - s * 0.14f, cx, b - s * 0.06f)
                path.quadTo(l + s * 0.14f, b - s * 0.14f, l + s * 0.14f, cy + s * 0.08f)
                path.lineTo(l + s * 0.14f, t + s * 0.22f)
                path.close()
                canvas.drawPath(path, strokePaint)
            }
            NotchIconKind.AUDIO -> {
                // Three minimal equalizer bars
                canvas.drawLine(cx - s * 0.24f, cy - s * 0.12f, cx - s * 0.24f, cy + s * 0.22f, strokePaint)
                canvas.drawLine(cx, t + s * 0.16f, cx, b - s * 0.16f, strokePaint)
                canvas.drawLine(cx + s * 0.24f, cy - s * 0.20f, cx + s * 0.24f, cy + s * 0.18f, strokePaint)
            }
            NotchIconKind.WEATHER -> {
                // Cloud + subtle sun arc
                rect.set(l + s * 0.10f, cy - s * 0.06f, r - s * 0.10f, b - s * 0.12f)
                canvas.drawRoundRect(rect, s * 0.18f, s * 0.18f, strokePaint)
                canvas.drawArc(
                    RectF(cx - s * 0.22f, t + s * 0.14f, cx + s * 0.22f, cy + s * 0.16f),
                    195f,
                    150f,
                    false,
                    strokePaint
                )
            }
            NotchIconKind.CLOCK -> {
                canvas.drawCircle(cx, cy, s * 0.40f, strokePaint)
                canvas.drawLine(cx, cy, cx, cy - s * 0.20f, strokePaint)
                canvas.drawLine(cx, cy, cx + s * 0.16f, cy + s * 0.08f, strokePaint)
            }
        }
    }
}
