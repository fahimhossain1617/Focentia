package com.focentia.app.notch

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.Shader
import android.view.View
import android.view.animation.OvershootInterpolator
import kotlin.math.min

/**
 * Native Android counterpart of frontend/src/components/ui/GloryCheckIcon.tsx:
 * - Unchecked: worried/sad Glory face (slanted worried brows, glossy dark-blue eyes, little frown).
 * - Checked: happy & proud Glory (^ ^ arched eyes, joyful open smile with pink tongue, rosy cheeks,
 *   bottom-right blue checkmark badge) with a small bounce animation.
 * - Unticking immediately returns to the sad face.
 */
class NotchGloryCheckView(context: Context) : View(context) {

    private var checked: Boolean = false
    private var accentColor: Int = Color.parseColor("#3B82F6")
    private var bounceScale: Float = 1f
    private var bounceAnim: ValueAnimator? = null

    private val orbPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val orbStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = Color.argb(145, 100, 116, 139)
    }
    private val specularPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(190, 255, 255, 255)
    }
    private val blushPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#FB7185")
    }
    private val browPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        color = Color.parseColor("#64748B")
    }
    private val eyePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#0F172A")
    }
    private val irisPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(165, 30, 58, 138)
    }
    private val glintPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
    }
    private val happyStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        color = Color.parseColor("#172554")
    }
    private val sadMouthPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        color = Color.parseColor("#1E293B")
    }
    private val happyMouthFill = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = Color.parseColor("#172554")
    }
    private val tonguePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = Color.parseColor("#FB7185")
    }
    private val badgeBgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = accentColor
    }
    private val badgeStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = Color.WHITE
    }
    private val badgeCheckPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        color = Color.WHITE
    }

    private val path = Path()
    private var lastR = -1f

    fun setState(isChecked: Boolean, accent: Int, animate: Boolean = false) {
        accentColor = accent
        badgeBgPaint.color = accent
        val changed = checked != isChecked
        checked = isChecked
        if (animate && changed && isChecked && !NotchGloryView.areSystemAnimationsDisabled(context)) {
            bounceAnim?.cancel()
            bounceAnim = ValueAnimator.ofFloat(0.84f, 1.14f, 1f).apply {
                duration = 320L
                interpolator = OvershootInterpolator(1.2f)
                addUpdateListener {
                    bounceScale = it.animatedValue as Float
                    invalidate()
                }
                start()
            }
        } else {
            bounceScale = 1f
        }
        invalidate()
    }

    override fun onDetachedFromWindow() {
        bounceAnim?.cancel()
        bounceAnim = null
        super.onDetachedFromWindow()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        val dim = min(w, h)
        if (dim <= 8f) return

        val cx = w / 2f
        val cy = h / 2f
        val r = dim * 0.42f

        if (r != lastR) {
            lastR = r
            orbPaint.shader = RadialGradient(
                cx - r * 0.30f, cy - r * 0.35f, r * 1.45f,
                intArrayOf(
                    Color.parseColor("#FFFFFF"),
                    Color.parseColor("#F5F8FF"),
                    Color.parseColor("#D8E3F8"),
                    Color.parseColor("#B3C6EC"),
                ),
                floatArrayOf(0f, 0.48f, 0.78f, 1f),
                Shader.TileMode.CLAMP
            )
            orbStrokePaint.strokeWidth = (r * 0.06f).coerceAtLeast(1f)
        }

        canvas.save()
        canvas.scale(bounceScale, bounceScale, cx, cy)

        // 3D Pearl-White Orb
        canvas.drawCircle(cx, cy, r, orbPaint)
        canvas.drawCircle(cx, cy, r, orbStrokePaint)

        // Specular sheen
        canvas.save()
        canvas.rotate(-28f, cx - r * 0.35f, cy - r * 0.50f)
        canvas.drawOval(cx - r * 0.56f, cy - r * 0.62f, cx - r * 0.14f, cy - r * 0.36f, specularPaint)
        canvas.restore()

        // Rosy cheeks
        blushPaint.alpha = if (checked) 175 else 130
        val blushY = cy + r * 0.16f
        val blushRx = r * 0.16f
        val blushRy = r * 0.09f
        canvas.drawOval(cx - r * 0.56f - blushRx, blushY - blushRy, cx - r * 0.56f + blushRx, blushY + blushRy, blushPaint)
        canvas.drawOval(cx + r * 0.56f - blushRx, blushY - blushRy, cx + r * 0.56f + blushRx, blushY + blushRy, blushPaint)

        val eyeLx = cx - r * 0.34f
        val eyeRx = cx + r * 0.34f
        val eyeY = cy - r * 0.08f

        if (checked) {
            // Happy & Proud (^ ^ eyes + joyful open smile with pink tongue + blue check badge)
            happyStrokePaint.strokeWidth = (r * 0.13f).coerceAtLeast(1.5f)
            val ew = r * 0.16f
            path.reset()
            path.moveTo(eyeLx - ew, eyeY + ew * 0.15f)
            path.quadTo(eyeLx, eyeY - ew * 0.95f, eyeLx + ew, eyeY + ew * 0.15f)
            canvas.drawPath(path, happyStrokePaint)

            path.reset()
            path.moveTo(eyeRx - ew, eyeY + ew * 0.15f)
            path.quadTo(eyeRx, eyeY - ew * 0.95f, eyeRx + ew, eyeY + ew * 0.15f)
            canvas.drawPath(path, happyStrokePaint)

            val mw = r * 0.20f
            val my = cy + r * 0.14f
            path.reset()
            path.moveTo(cx - mw, my)
            path.quadTo(cx, my + r * 0.30f, cx + mw, my)
            path.close()
            canvas.drawPath(path, happyMouthFill)

            path.reset()
            path.moveTo(cx - mw * 0.6f, my + r * 0.11f)
            path.quadTo(cx, my + r * 0.25f, cx + mw * 0.6f, my + r * 0.11f)
            path.close()
            canvas.drawPath(path, tonguePaint)

            // Bottom-right blue check badge
            val bx = cx + r * 0.64f
            val by = cy + r * 0.64f
            val br = r * 0.42f
            badgeStrokePaint.strokeWidth = (r * 0.08f).coerceAtLeast(1f)
            badgeCheckPaint.strokeWidth = (r * 0.12f).coerceAtLeast(1.4f)
            canvas.drawCircle(bx, by, br, badgeBgPaint)
            canvas.drawCircle(bx, by, br, badgeStrokePaint)
            path.reset()
            path.moveTo(bx - br * 0.42f, by + br * 0.02f)
            path.lineTo(bx - br * 0.10f, by + br * 0.34f)
            path.lineTo(bx + br * 0.44f, by - br * 0.28f)
            canvas.drawPath(path, badgeCheckPaint)
        } else {
            // Unchecked: Worried / Sad face
            browPaint.strokeWidth = (r * 0.09f).coerceAtLeast(1.1f)
            val bw = r * 0.16f
            val browY = eyeY - r * 0.28f
            path.reset()
            path.moveTo(eyeLx - bw, browY + r * 0.08f)
            path.quadTo(eyeLx, browY - r * 0.01f, eyeLx + bw, browY - r * 0.05f)
            canvas.drawPath(path, browPaint)

            path.reset()
            path.moveTo(eyeRx + bw, browY + r * 0.08f)
            path.quadTo(eyeRx, browY - r * 0.01f, eyeRx - bw, browY - r * 0.05f)
            canvas.drawPath(path, browPaint)

            val erx = r * 0.16f
            val ery = r * 0.19f
            for (ex in floatArrayOf(eyeLx, eyeRx)) {
                canvas.drawOval(ex - erx, eyeY - ery, ex + erx, eyeY + ery, eyePaint)
                canvas.drawOval(ex - erx * 0.72f, eyeY + ery * 0.05f, ex + erx * 0.72f, eyeY + ery * 0.75f, irisPaint)
                canvas.drawCircle(ex - erx * 0.28f, eyeY - ery * 0.32f, (erx * 0.40f).coerceAtLeast(1f), glintPaint)
                canvas.drawCircle(ex + erx * 0.32f, eyeY + ery * 0.38f, (erx * 0.18f).coerceAtLeast(0.7f), glintPaint)
            }

            // Little worried frown
            sadMouthPaint.strokeWidth = (r * 0.10f).coerceAtLeast(1.2f)
            val mw = r * 0.13f
            val my = cy + r * 0.28f
            path.reset()
            path.moveTo(cx - mw, my)
            path.quadTo(cx, my - r * 0.11f, cx + mw, my)
            canvas.drawPath(path, sadMouthPaint)
        }

        canvas.restore()
    }
}
