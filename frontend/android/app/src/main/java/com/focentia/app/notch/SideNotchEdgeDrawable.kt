package com.focentia.app.notch

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Shader
import android.graphics.drawable.Drawable

/**
 * Draws an edge-docked glassmorphic capsule with smooth concave fillet curves
 * where it meets the LEFT or RIGHT screen edge (matching the Side Notch visual spec).
 *
 * The drawable expects `filletSizePx` extra vertical padding at top & bottom of the view
 * so the concave edge flares smoothly into the screen bezel without clipping.
 */
class SideNotchEdgeDrawable(
    private var dockLeft: Boolean,
    private var surfaceColor: Int,
    private var borderColor: Int,
    private var isDark: Boolean,
    private var cornerRadiusPx: Float,
    private var filletSizePx: Float,
    private var strokeWidthPx: Float,
) : Drawable() {

    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private val sheenPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeJoin = Paint.Join.ROUND
        strokeCap = Paint.Cap.ROUND
    }
    private val bodyPath = Path()
    private val borderPath = Path()

    fun updateStyle(
        dockLeft: Boolean,
        surfaceColor: Int,
        borderColor: Int,
        isDark: Boolean,
        cornerRadiusPx: Float = this.cornerRadiusPx,
        filletSizePx: Float = this.filletSizePx,
    ) {
        this.dockLeft = dockLeft
        this.surfaceColor = surfaceColor
        this.borderColor = borderColor
        this.isDark = isDark
        this.cornerRadiusPx = cornerRadiusPx
        this.filletSizePx = filletSizePx
        invalidateSelf()
    }

    override fun draw(canvas: Canvas) {
        val b = bounds
        val w = b.width().toFloat()
        val h = b.height().toFloat()
        if (w <= 4f || h <= 4f) return

        val f = filletSizePx.coerceIn(0f, minOf(w * 0.42f, h * 0.24f))
        val innerH = (h - 2f * f).coerceAtLeast(4f)
        val r = cornerRadiusPx.coerceAtMost(minOf(w - strokeWidthPx, innerH / 2f))
        val topY = f
        val botY = h - f

        bodyPath.reset()
        borderPath.reset()

        if (dockLeft) {
            // Docked flush to LEFT edge (x = 0). Outer rounded side is on the RIGHT (x = w).
            bodyPath.moveTo(0f, 0f)
            // Top concave flare from screen edge (0, 0) to (f, topY)
            if (f > 0.5f) {
                bodyPath.quadTo(0f, topY, f, topY)
            } else {
                bodyPath.lineTo(0f, topY)
            }
            // Top edge to outer top-right corner
            bodyPath.lineTo(w - r, topY)
            bodyPath.quadTo(w, topY, w, topY + r)
            // Outer right edge
            bodyPath.lineTo(w, botY - r)
            bodyPath.quadTo(w, botY, w - r, botY)
            // Bottom edge back to bottom concave flare
            if (f > 0.5f) {
                bodyPath.lineTo(f, botY)
                bodyPath.quadTo(0f, botY, 0f, h)
            } else {
                bodyPath.lineTo(0f, botY)
            }
            bodyPath.close()

            // Outer border path (open on the docked screen edge so no seam line appears)
            borderPath.moveTo(0f, 0f)
            if (f > 0.5f) {
                borderPath.quadTo(0f, topY, f, topY)
            } else {
                borderPath.lineTo(0f, topY)
            }
            borderPath.lineTo(w - r, topY)
            borderPath.quadTo(w - strokeWidthPx * 0.5f, topY, w - strokeWidthPx * 0.5f, topY + r)
            borderPath.lineTo(w - strokeWidthPx * 0.5f, botY - r)
            borderPath.quadTo(w - strokeWidthPx * 0.5f, botY, w - r, botY)
            if (f > 0.5f) {
                borderPath.lineTo(f, botY)
                borderPath.quadTo(0f, botY, 0f, h)
            } else {
                borderPath.lineTo(0f, botY)
            }
        } else {
            // Docked flush to RIGHT edge (x = w). Outer rounded side is on the LEFT (x = 0).
            bodyPath.moveTo(w, 0f)
            if (f > 0.5f) {
                bodyPath.quadTo(w, topY, w - f, topY)
            } else {
                bodyPath.lineTo(w, topY)
            }
            bodyPath.lineTo(r, topY)
            bodyPath.quadTo(0f, topY, 0f, topY + r)
            bodyPath.lineTo(0f, botY - r)
            bodyPath.quadTo(0f, botY, r, botY)
            if (f > 0.5f) {
                bodyPath.lineTo(w - f, botY)
                bodyPath.quadTo(w, botY, w, h)
            } else {
                bodyPath.lineTo(w, botY)
            }
            bodyPath.close()

            borderPath.moveTo(w, 0f)
            if (f > 0.5f) {
                borderPath.quadTo(w, topY, w - f, topY)
            } else {
                borderPath.lineTo(w, topY)
            }
            borderPath.lineTo(r, topY)
            borderPath.quadTo(strokeWidthPx * 0.5f, topY, strokeWidthPx * 0.5f, topY + r)
            borderPath.lineTo(strokeWidthPx * 0.5f, botY - r)
            borderPath.quadTo(strokeWidthPx * 0.5f, botY, r, botY)
            if (f > 0.5f) {
                borderPath.lineTo(w - f, botY)
                borderPath.quadTo(w, botY, w, h)
            } else {
                borderPath.lineTo(w, botY)
            }
        }

        fillPaint.color = surfaceColor
        canvas.drawPath(bodyPath, fillPaint)

        // Subtle glass top sheen
        sheenPaint.shader = LinearGradient(
            0f, topY, 0f, botY,
            intArrayOf(
                if (isDark) Color.argb(24, 255, 255, 255) else Color.argb(110, 255, 255, 255),
                Color.TRANSPARENT,
            ),
            floatArrayOf(0f, 0.55f),
            Shader.TileMode.CLAMP
        )
        canvas.drawPath(bodyPath, sheenPaint)

        strokePaint.color = borderColor
        strokePaint.strokeWidth = strokeWidthPx
        canvas.drawPath(borderPath, strokePaint)
    }

    override fun setAlpha(alpha: Int) {
        fillPaint.alpha = alpha
        sheenPaint.alpha = alpha
        strokePaint.alpha = alpha
        invalidateSelf()
    }

    override fun setColorFilter(colorFilter: ColorFilter?) {
        fillPaint.colorFilter = colorFilter
        strokePaint.colorFilter = colorFilter
        invalidateSelf()
    }

    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}

/**
 * Draws a frosted glass speech-bubble with a smooth triangular pointer pointing
 * toward the LEFT or RIGHT docked side button (matching Image 2 visual reference).
 */
class SideSpeechBubbleDrawable(
    private var pointerOnLeft: Boolean,
    private var surfaceColor: Int,
    private var borderColor: Int,
    private var isDark: Boolean,
    private var cornerRadiusPx: Float,
    private var pointerWidthPx: Float,
    private var pointerHeightPx: Float,
    private var strokeWidthPx: Float,
) : Drawable() {

    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val sheenPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeJoin = Paint.Join.ROUND
    }
    private val path = Path()

    override fun draw(canvas: Canvas) {
        val b = bounds
        val w = b.width().toFloat()
        val h = b.height().toFloat()
        if (w <= pointerWidthPx + 4f || h <= 4f) return

        val pad = strokeWidthPx * 0.5f
        val left = if (pointerOnLeft) pointerWidthPx else pad
        val right = if (pointerOnLeft) w - pad else w - pointerWidthPx
        val top = pad
        val bottom = h - pad
        val r = cornerRadiusPx.coerceAtMost(minOf((right - left) / 2f, (bottom - top) / 2f))
        val cy = h / 2f
        val halfPtr = (pointerHeightPx / 2f).coerceAtMost((bottom - top) / 2f - r).coerceAtLeast(2f)

        path.reset()
        if (pointerOnLeft) {
            path.moveTo(left + r, top)
            path.lineTo(right - r, top)
            path.quadTo(right, top, right, top + r)
            path.lineTo(right, bottom - r)
            path.quadTo(right, bottom, right - r, bottom)
            path.lineTo(left + r, bottom)
            path.quadTo(left, bottom, left, bottom - r)
            path.lineTo(left, cy + halfPtr)
            path.lineTo(pad, cy)
            path.lineTo(left, cy - halfPtr)
            path.lineTo(left, top + r)
            path.quadTo(left, top, left + r, top)
            path.close()
        } else {
            path.moveTo(left + r, top)
            path.lineTo(right - r, top)
            path.quadTo(right, top, right, top + r)
            path.lineTo(right, cy - halfPtr)
            path.lineTo(w - pad, cy)
            path.lineTo(right, cy + halfPtr)
            path.lineTo(right, bottom - r)
            path.quadTo(right, bottom, right - r, bottom)
            path.lineTo(left + r, bottom)
            path.quadTo(left, bottom, left, bottom - r)
            path.lineTo(left, top + r)
            path.quadTo(left, top, left + r, top)
            path.close()
        }

        fillPaint.color = surfaceColor
        canvas.drawPath(path, fillPaint)

        sheenPaint.shader = LinearGradient(
            0f, top, 0f, bottom,
            intArrayOf(
                if (isDark) Color.argb(24, 255, 255, 255) else Color.argb(115, 255, 255, 255),
                Color.TRANSPARENT,
            ),
            floatArrayOf(0f, 0.55f),
            Shader.TileMode.CLAMP
        )
        canvas.drawPath(path, sheenPaint)

        strokePaint.color = borderColor
        strokePaint.strokeWidth = strokeWidthPx
        canvas.drawPath(path, strokePaint)
    }

    override fun setAlpha(alpha: Int) {
        fillPaint.alpha = alpha
        sheenPaint.alpha = alpha
        strokePaint.alpha = alpha
        invalidateSelf()
    }

    override fun setColorFilter(colorFilter: ColorFilter?) {
        fillPaint.colorFilter = colorFilter
        strokePaint.colorFilter = colorFilter
        invalidateSelf()
    }

    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}
