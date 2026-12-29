package com.focentia.app.notch

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.view.View

/** Shared icon size tokens (Section G4). */
object NotchIconTokens {
    const val PHONE_ICON_DP = 20
    const val PHONE_BTN_DP = 36
    const val TOUCH_DP = 48
    const val BOTTOM_NAV_DP = 22
    const val COMPOSER_ICON_DP = 22
    const val PENCIL_ICON_DP = 22
    const val PENCIL_BTN_DP = 44
}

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
    // Home Quick Access & status icons (exact 24x24 app SVG geometry)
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
    SEND,
    MIC,
    VOICE_WAVE,
    STOP,
    SCREEN_SHARE,
    PENCIL,
    COPY,
    SHARE,
    RETRY,
    LIKE,
    DISLIKE,
}

/**
 * Crisp consistent line-art vector icon view matching the exact 24x24 Lucide & custom SVG icons
 * used in Focentia's Sidebar.tsx / BottomNav.tsx (CalendarDays, Files, MindSpaceIcon,
 * BookOpenText, Clock, GloryOrbIcon, ShieldCheck).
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

        val s = minOf(w, h) * 0.72f
        val cx = w / 2f
        val cy = h / 2f
        val l = cx - s / 2f
        val t = cy - s / 2f
        val r = cx + s / 2f
        val b = cy + s / 2f
        val u = s / 24f // 24x24 SVG viewBox unit
        fun x(v: Float) = l + v * u
        fun y(v: Float) = t + v * u

        strokePaint.strokeWidth = (u * 2.0f).coerceIn(1.5f, 3.6f)

        when (kind) {
            NotchIconKind.HOME -> {
                path.reset()
                path.moveTo(x(3f), y(10f))
                path.lineTo(x(12f), y(3f))
                path.lineTo(x(21f), y(10f))
                canvas.drawPath(path, strokePaint)
                path.reset()
                path.moveTo(x(5f), y(10f))
                path.lineTo(x(5f), y(20f))
                path.quadTo(x(5f), y(21f), x(6.5f), y(21f))
                path.lineTo(x(17.5f), y(21f))
                path.quadTo(x(19f), y(21f), x(19f), y(20f))
                path.lineTo(x(19f), y(10f))
                canvas.drawPath(path, strokePaint)
            }
            NotchIconKind.TASKS -> {
                rect.set(x(3f), y(4f), x(9f), y(10f))
                canvas.drawRoundRect(rect, u * 1.6f, u * 1.6f, strokePaint)
                canvas.drawLine(x(13f), y(7f), x(21f), y(7f), strokePaint)
                rect.set(x(3f), y(14f), x(9f), y(20f))
                canvas.drawRoundRect(rect, u * 1.6f, u * 1.6f, strokePaint)
                canvas.drawLine(x(13f), y(17f), x(21f), y(17f), strokePaint)
            }
            NotchIconKind.FOCUS -> {
                // Lucide Target
                canvas.drawCircle(cx, cy, u * 10f, strokePaint)
                canvas.drawCircle(cx, cy, u * 6f, strokePaint)
                canvas.drawCircle(cx, cy, u * 2f, fillPaint)
            }
            NotchIconKind.TIMER -> {
                canvas.drawLine(x(10f), y(2f), x(14f), y(2f), strokePaint)
                canvas.drawLine(x(12f), y(2f), x(12f), y(5f), strokePaint)
                canvas.drawCircle(x(12f), y(14f), u * 8f, strokePaint)
                canvas.drawLine(x(12f), y(14f), x(15.5f), y(10.5f), strokePaint)
            }
            NotchIconKind.OPEN_APP -> {
                path.reset()
                path.moveTo(x(12f), y(5f))
                path.lineTo(x(6f), y(5f))
                path.quadTo(x(4f), y(5f), x(4f), y(7f))
                path.lineTo(x(4f), y(18f))
                path.quadTo(x(4f), y(20f), x(6f), y(20f))
                path.lineTo(x(17f), y(20f))
                path.quadTo(x(19f), y(20f), x(19f), y(18f))
                path.lineTo(x(19f), y(12f))
                canvas.drawPath(path, strokePaint)
                canvas.drawLine(x(11f), y(13f), x(20f), y(4f), strokePaint)
                canvas.drawLine(x(15f), y(4f), x(20f), y(4f), strokePaint)
                canvas.drawLine(x(20f), y(4f), x(20f), y(9f), strokePaint)
            }
            NotchIconKind.PLAY -> {
                path.reset()
                path.moveTo(x(6f), y(4f))
                path.lineTo(x(20f), y(12f))
                path.lineTo(x(6f), y(20f))
                path.close()
                canvas.drawPath(path, fillPaint)
            }
            NotchIconKind.PAUSE -> {
                val barW = u * 4.2f
                rect.set(x(6.5f), y(5f), x(6.5f) + barW, y(19f))
                canvas.drawRoundRect(rect, barW / 2f, barW / 2f, fillPaint)
                rect.set(x(17.5f) - barW, y(5f), x(17.5f), y(19f))
                canvas.drawRoundRect(rect, barW / 2f, barW / 2f, fillPaint)
            }
            NotchIconKind.PREV -> {
                val barW = u * 2.4f
                rect.set(x(4.5f), y(6f), x(4.5f) + barW, y(18f))
                canvas.drawRoundRect(rect, barW / 2f, barW / 2f, fillPaint)
                path.reset()
                path.moveTo(x(19.5f), y(5.5f))
                path.lineTo(x(8.5f), y(12f))
                path.lineTo(x(19.5f), y(18.5f))
                path.close()
                canvas.drawPath(path, fillPaint)
            }
            NotchIconKind.NEXT -> {
                val barW = u * 2.4f
                rect.set(x(19.5f) - barW, y(6f), x(19.5f), y(18f))
                canvas.drawRoundRect(rect, barW / 2f, barW / 2f, fillPaint)
                path.reset()
                path.moveTo(x(4.5f), y(5.5f))
                path.lineTo(x(15.5f), y(12f))
                path.lineTo(x(4.5f), y(18.5f))
                path.close()
                canvas.drawPath(path, fillPaint)
            }
            NotchIconKind.RESET -> {
                rect.set(x(4f), y(4f), x(20f), y(20f))
                canvas.drawArc(rect, -35f, 290f, false, strokePaint)
                canvas.drawLine(x(19.5f), y(3.5f), x(19.5f), y(8.5f), strokePaint)
                canvas.drawLine(x(14.5f), y(8f), x(19.5f), y(8.5f), strokePaint)
            }
            NotchIconKind.CHECK -> {
                path.reset()
                path.moveTo(x(5f), y(12.5f))
                path.lineTo(x(10f), y(17.5f))
                path.lineTo(x(19.5f), y(7f))
                canvas.drawPath(path, strokePaint)
            }
            NotchIconKind.PLUS -> {
                canvas.drawLine(x(12f), y(5f), x(12f), y(19f), strokePaint)
                canvas.drawLine(x(5f), y(12f), x(19f), y(12f), strokePaint)
            }
            NotchIconKind.CLOSE -> {
                canvas.drawLine(x(6f), y(6f), x(18f), y(18f), strokePaint)
                canvas.drawLine(x(18f), y(6f), x(6f), y(18f), strokePaint)
            }
            NotchIconKind.PLANNER -> {
                // Exact Lucide CalendarDays (Sidebar.tsx & BottomNav.tsx)
                rect.set(x(3f), y(4f), x(21f), y(22f))
                canvas.drawRoundRect(rect, u * 2.4f, u * 2.4f, strokePaint)
                canvas.drawLine(x(8f), y(2f), x(8f), y(6f), strokePaint)
                canvas.drawLine(x(16f), y(2f), x(16f), y(6f), strokePaint)
                canvas.drawLine(x(3f), y(10f), x(21f), y(10f), strokePaint)
                val dotR = (u * 1.0f).coerceAtLeast(1.1f)
                canvas.drawCircle(x(8f), y(14f), dotR, fillPaint)
                canvas.drawCircle(x(12f), y(14f), dotR, fillPaint)
                canvas.drawCircle(x(16f), y(14f), dotR, fillPaint)
                canvas.drawCircle(x(8f), y(18f), dotR, fillPaint)
                canvas.drawCircle(x(12f), y(18f), dotR, fillPaint)
            }
            NotchIconKind.NOTES -> {
                // Exact Lucide Files (Sidebar.tsx & BottomNav.tsx)
                // Front document sheet
                path.reset()
                path.moveTo(x(15f), y(2f))
                path.lineTo(x(10f), y(2f))
                path.quadTo(x(8f), y(2f), x(8f), y(4f))
                path.lineTo(x(8f), y(16f))
                path.quadTo(x(8f), y(18f), x(10f), y(18f))
                path.lineTo(x(18f), y(18f))
                path.quadTo(x(20f), y(18f), x(20f), y(16f))
                path.lineTo(x(20f), y(7f))
                path.close()
                canvas.drawPath(path, strokePaint)
                // Fold corner
                path.reset()
                path.moveTo(x(15f), y(2f))
                path.lineTo(x(15f), y(7f))
                path.lineTo(x(20f), y(7f))
                canvas.drawPath(path, strokePaint)
                // Back stacked sheet outline
                path.reset()
                path.moveTo(x(4f), y(7f))
                path.lineTo(x(4f), y(20f))
                path.quadTo(x(4f), y(22f), x(6f), y(22f))
                path.lineTo(x(15f), y(22f))
                canvas.drawPath(path, strokePaint)
            }
            NotchIconKind.MIND -> {
                // Exact MindSpaceIcon.tsx 24x24 brain + center stem + branches
                path.reset()
                path.moveTo(x(11f), y(4.5f))
                path.cubicTo(x(8.5f), y(2.5f), x(5.5f), y(3.5f), x(4.5f), y(6.5f))
                path.cubicTo(x(2.8f), y(8.8f), x(2.8f), y(12.2f), x(4.2f), y(14.2f))
                path.cubicTo(x(3.8f), y(16.5f), x(5.2f), y(19.2f), x(8.5f), y(19.8f))
                path.cubicTo(x(9.8f), y(20f), x(10.8f), y(19.5f), x(11f), y(19f))
                canvas.drawPath(path, strokePaint)

                path.reset()
                path.moveTo(x(13f), y(4.5f))
                path.cubicTo(x(15.5f), y(2.5f), x(18.5f), y(3.5f), x(19.5f), y(6.5f))
                path.cubicTo(x(21.2f), y(8.8f), x(21.2f), y(12.2f), x(19.8f), y(14.2f))
                path.cubicTo(x(20.2f), y(16.5f), x(18.8f), y(19.2f), x(15.5f), y(19.8f))
                path.cubicTo(x(14.2f), y(20f), x(13.2f), y(19.5f), x(13f), y(19f))
                canvas.drawPath(path, strokePaint)

                canvas.drawLine(x(12f), y(3.8f), x(12f), y(20.2f), strokePaint)
                path.reset()
                path.moveTo(x(12f), y(13f))
                path.cubicTo(x(9.2f), y(13f), x(7.5f), y(11.2f), x(7.5f), y(8.5f))
                canvas.drawPath(path, strokePaint)

                path.reset()
                path.moveTo(x(12f), y(16.5f))
                path.cubicTo(x(14.8f), y(16.5f), x(16.5f), y(14.8f), x(16.5f), y(12f))
                canvas.drawPath(path, strokePaint)
            }
            NotchIconKind.DIARY -> {
                // Exact Lucide BookOpenText (Sidebar.tsx & BottomNav.tsx)
                canvas.drawLine(x(12f), y(7f), x(12f), y(21f), strokePaint)
                path.reset()
                path.moveTo(x(12f), y(7f))
                path.quadTo(x(10f), y(3.5f), x(4f), y(3.5f))
                path.lineTo(x(2.5f), y(3.5f))
                path.lineTo(x(2.5f), y(18f))
                path.lineTo(x(5.5f), y(18f))
                path.quadTo(x(10f), y(18f), x(12f), y(21f))
                path.quadTo(x(14f), y(18f), x(18.5f), y(18f))
                path.lineTo(x(21.5f), y(18f))
                path.lineTo(x(21.5f), y(3.5f))
                path.lineTo(x(20f), y(3.5f))
                path.quadTo(x(14f), y(3.5f), x(12f), y(7f))
                canvas.drawPath(path, strokePaint)
                // Page text lines
                canvas.drawLine(x(5.5f), y(8.5f), x(8.8f), y(8.5f), strokePaint)
                canvas.drawLine(x(5.5f), y(12.5f), x(8.8f), y(12.5f), strokePaint)
                canvas.drawLine(x(15.2f), y(8.5f), x(18.5f), y(8.5f), strokePaint)
                canvas.drawLine(x(15.2f), y(12.5f), x(18.5f), y(12.5f), strokePaint)
            }
            NotchIconKind.LEARNING, NotchIconKind.CLOCK -> {
                // Exact Lucide Clock (Sidebar.tsx & BottomNav.tsx for Time Log / Learning)
                canvas.drawCircle(x(12f), y(12f), u * 9.5f, strokePaint)
                canvas.drawLine(x(12f), y(6.5f), x(12f), y(12f), strokePaint)
                canvas.drawLine(x(12f), y(12f), x(16f), y(14.2f), strokePaint)
            }
            NotchIconKind.GLORY -> {
                // Exact GloryOrbIcon.tsx 24x24 (circle face + oval eyes + curved brows + smile)
                canvas.drawCircle(x(12f), y(12f), u * 9.2f, strokePaint)
                canvas.drawOval(x(7.0f), y(9.3f), x(10.0f), y(13.7f), fillPaint)
                canvas.drawOval(x(14.0f), y(9.3f), x(17.0f), y(13.7f), fillPaint)
                val prevW = strokePaint.strokeWidth
                strokePaint.strokeWidth = (u * 1.5f).coerceAtLeast(1.2f)
                path.reset()
                path.moveTo(x(7f), y(8f))
                path.quadTo(x(8.5f), y(6.8f), x(10f), y(7.8f))
                canvas.drawPath(path, strokePaint)
                path.reset()
                path.moveTo(x(14f), y(7.8f))
                path.quadTo(x(15.5f), y(6.8f), x(17f), y(8f))
                canvas.drawPath(path, strokePaint)
                path.reset()
                path.moveTo(x(10.1f), y(14.8f))
                path.quadTo(x(12f), y(17.0f), x(13.9f), y(14.8f))
                canvas.drawPath(path, strokePaint)
                strokePaint.strokeWidth = prevW
            }
            NotchIconKind.BLOCKER -> {
                // Exact Lucide ShieldCheck (App Blocker shield with check)
                path.reset()
                path.moveTo(x(12f), y(2.5f))
                path.lineTo(x(20f), y(6f))
                path.lineTo(x(20f), y(12.2f))
                path.quadTo(x(20f), y(18.2f), x(12f), y(21.5f))
                path.quadTo(x(4f), y(18.2f), x(4f), y(12.2f))
                path.lineTo(x(4f), y(6f))
                path.close()
                canvas.drawPath(path, strokePaint)
                path.reset()
                path.moveTo(x(8.8f), y(12.2f))
                path.lineTo(x(11f), y(14.4f))
                path.lineTo(x(15.6f), y(9.6f))
                canvas.drawPath(path, strokePaint)
            }
            NotchIconKind.AUDIO -> {
                canvas.drawLine(x(7f), y(9f), x(7f), y(17f), strokePaint)
                canvas.drawLine(x(12f), y(5f), x(12f), y(19f), strokePaint)
                canvas.drawLine(x(17f), y(8f), x(17f), y(16f), strokePaint)
            }
            NotchIconKind.WEATHER -> {
                rect.set(x(3.5f), y(11f), x(20.5f), y(19.5f))
                canvas.drawRoundRect(rect, u * 4.2f, u * 4.2f, strokePaint)
                canvas.drawArc(
                    RectF(x(7f), y(5.5f), x(17f), y(14.5f)),
                    195f,
                    150f,
                    false,
                    strokePaint
                )
            }
            NotchIconKind.SEND -> {
                canvas.drawLine(x(12f), y(19f), x(12f), y(5f), strokePaint)
                path.reset()
                path.moveTo(x(5.5f), y(11.5f))
                path.lineTo(x(12f), y(5f))
                path.lineTo(x(18.5f), y(11.5f))
                canvas.drawPath(path, strokePaint)
            }
            NotchIconKind.MIC -> {
                rect.set(x(9f), y(3f), x(15f), y(13.5f))
                canvas.drawRoundRect(rect, u * 3f, u * 3f, strokePaint)
                canvas.drawArc(RectF(x(5.5f), y(8f), x(18.5f), y(17.5f)), 0f, 180f, false, strokePaint)
                canvas.drawLine(x(12f), y(17.5f), x(12f), y(21f), strokePaint)
                canvas.drawLine(x(8.5f), y(21f), x(15.5f), y(21f), strokePaint)
            }
            NotchIconKind.VOICE_WAVE -> {
                canvas.drawLine(x(4f), y(10f), x(4f), y(14f), strokePaint)
                canvas.drawLine(x(8f), y(6f), x(8f), y(18f), strokePaint)
                canvas.drawLine(x(12f), y(3.5f), x(12f), y(20.5f), strokePaint)
                canvas.drawLine(x(16f), y(7f), x(16f), y(17f), strokePaint)
                canvas.drawLine(x(20f), y(10f), x(20f), y(14f), strokePaint)
            }
            NotchIconKind.STOP -> {
                rect.set(x(6f), y(6f), x(18f), y(18f))
                canvas.drawRoundRect(rect, u * 2f, u * 2f, fillPaint)
            }
            NotchIconKind.SCREEN_SHARE -> {
                // Exact Section C7 SVG (viewBox 0 0 24 24, stroke 1.7, round caps/joins)
                val prevStroke = strokePaint.strokeWidth
                strokePaint.strokeWidth = (u * 1.7f).coerceAtLeast(1.4f)
                path.reset()
                // M13 4H6a3 3 0 0 0-3 3v7a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-2
                path.moveTo(x(13f), y(4f))
                path.lineTo(x(6f), y(4f))
                path.arcTo(x(3f), y(4f), x(9f), y(10f), -90f, -90f, false)
                path.lineTo(x(3f), y(14f))
                path.arcTo(x(3f), y(11f), x(9f), y(17f), 180f, -90f, false)
                path.lineTo(x(18f), y(17f))
                path.arcTo(x(15f), y(11f), x(21f), y(17f), 90f, -90f, false)
                path.lineTo(x(21f), y(12f))
                canvas.drawPath(path, strokePaint)
                // M8.5 21h7M12 17v4
                canvas.drawLine(x(8.5f), y(21f), x(15.5f), y(21f), strokePaint)
                canvas.drawLine(x(12f), y(17f), x(12f), y(21f), strokePaint)
                // M16 3.5h5v5M21 3.5l-6 6
                path.reset()
                path.moveTo(x(16f), y(3.5f))
                path.lineTo(x(21f), y(3.5f))
                path.lineTo(x(21f), y(8.5f))
                canvas.drawPath(path, strokePaint)
                canvas.drawLine(x(21f), y(3.5f), x(15f), y(9.5f), strokePaint)
                strokePaint.strokeWidth = prevStroke
            }
            NotchIconKind.PENCIL -> {
                path.reset()
                path.moveTo(x(16.5f), y(3.5f))
                path.lineTo(x(20.5f), y(7.5f))
                path.lineTo(x(8f), y(20f))
                path.lineTo(x(4f), y(20f))
                path.lineTo(x(4f), y(16f))
                path.close()
                canvas.drawPath(path, strokePaint)
                canvas.drawLine(x(14f), y(6f), x(18f), y(10f), strokePaint)
            }
            NotchIconKind.COPY -> {
                rect.set(x(9f), y(9f), x(20f), y(20f))
                canvas.drawRoundRect(rect, u * 2f, u * 2f, strokePaint)
                path.reset()
                path.moveTo(x(5f), y(15f))
                path.lineTo(x(5f), y(5f))
                path.lineTo(x(15f), y(5f))
                canvas.drawPath(path, strokePaint)
            }
            NotchIconKind.SHARE -> {
                canvas.drawCircle(x(18f), y(5f), u * 2.5f, strokePaint)
                canvas.drawCircle(x(6f), y(12f), u * 2.5f, strokePaint)
                canvas.drawCircle(x(18f), y(19f), u * 2.5f, strokePaint)
                canvas.drawLine(x(8.4f), y(10.6f), x(15.6f), y(6.4f), strokePaint)
                canvas.drawLine(x(8.4f), y(13.4f), x(15.6f), y(17.6f), strokePaint)
            }
            NotchIconKind.RETRY -> {
                path.reset()
                path.moveTo(x(17f), y(2f))
                path.lineTo(x(21f), y(6f))
                path.lineTo(x(17f), y(10f))
                canvas.drawPath(path, strokePaint)
                path.reset()
                path.moveTo(x(3f), y(11f))
                path.lineTo(x(3f), y(9f))
                path.quadTo(x(3f), y(6f), x(6f), y(6f))
                path.lineTo(x(20f), y(6f))
                canvas.drawPath(path, strokePaint)
                path.reset()
                path.moveTo(x(7f), y(22f))
                path.lineTo(x(3f), y(18f))
                path.lineTo(x(7f), y(14f))
                canvas.drawPath(path, strokePaint)
                path.reset()
                path.moveTo(x(21f), y(13f))
                path.lineTo(x(21f), y(15f))
                path.quadTo(x(21f), y(18f), x(18f), y(18f))
                path.lineTo(x(4f), y(18f))
                canvas.drawPath(path, strokePaint)
            }
            NotchIconKind.LIKE -> {
                path.reset()
                path.moveTo(x(7f), y(11f))
                path.lineTo(x(7f), y(20f))
                path.lineTo(x(4f), y(20f))
                path.lineTo(x(4f), y(11f))
                path.close()
                canvas.drawPath(path, strokePaint)
                path.reset()
                path.moveTo(x(7f), y(11f))
                path.lineTo(x(11f), y(3f))
                path.quadTo(x(14f), y(3.5f), x(13f), y(8f))
                path.lineTo(x(19f), y(8f))
                path.lineTo(x(17f), y(20f))
                path.lineTo(x(7f), y(20f))
                canvas.drawPath(path, strokePaint)
            }
            NotchIconKind.DISLIKE -> {
                path.reset()
                path.moveTo(x(17f), y(13f))
                path.lineTo(x(17f), y(4f))
                path.lineTo(x(20f), y(4f))
                path.lineTo(x(20f), y(13f))
                path.close()
                canvas.drawPath(path, strokePaint)
                path.reset()
                path.moveTo(x(17f), y(13f))
                path.lineTo(x(13f), y(21f))
                path.quadTo(x(10f), y(20.5f), x(11f), y(16f))
                path.lineTo(x(5f), y(16f))
                path.lineTo(x(7f), y(4f))
                path.lineTo(x(17f), y(4f))
                canvas.drawPath(path, strokePaint)
            }
        }
    }
}
