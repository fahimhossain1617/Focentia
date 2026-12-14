package com.focentia.app.notch

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.util.TypedValue
import android.view.View
import android.view.animation.DecelerateInterpolator
import kotlin.math.roundToInt

/**
 * Native large rolling-digit display matching Focentia's RollingDigit.tsx.
 * Each numeric digit animates smoothly along a vertical 0..9 strip.
 */
class NotchRollingDigitsView(context: Context) : View(context) {

    private var textString: String = "00:00:00"
    private val digitPositions = FloatArray(8) { 0f }
    private val targetDigits = IntArray(8) { 0 }
    private val digitAnimators = arrayOfNulls<ValueAnimator>(8)

    private val boxPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(18, 255, 255, 255)
    }
    private val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = dp(1).toFloat()
        color = Color.argb(30, 255, 255, 255)
    }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
        textAlign = Paint.Align.CENTER
    }
    private val colonPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#9CA3AF")
        typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
        textAlign = Paint.Align.CENTER
    }
    private val boxRect = RectF()
    private var isBn: Boolean = false

    fun setDisplay(formattedHhMmSs: String, banglaDigits: Boolean) {
        isBn = banglaDigits
        if (textString == formattedHhMmSs) return
        textString = formattedHhMmSs
        val noAnim = NotchGloryView.areSystemAnimationsDisabled(context)

        for (i in 0 until minOf(8, formattedHhMmSs.length)) {
            val ch = formattedHhMmSs[i]
            if (ch in '0'..'9') {
                val target = ch - '0'
                if (targetDigits[i] != target) {
                    targetDigits[i] = target
                    digitAnimators[i]?.cancel()
                    if (noAnim) {
                        digitPositions[i] = target.toFloat()
                    } else {
                        val startVal = digitPositions[i]
                        digitAnimators[i] = ValueAnimator.ofFloat(startVal, target.toFloat()).apply {
                            duration = 210L
                            interpolator = DecelerateInterpolator()
                            addUpdateListener { anim ->
                                digitPositions[i] = anim.animatedValue as Float
                                invalidate()
                            }
                            start()
                        }
                    }
                }
            }
        }
        invalidate()
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val desiredW = dp(248)
        val desiredH = dp(48)
        setMeasuredDimension(
            resolveSize(desiredW, widthMeasureSpec),
            resolveSize(desiredH, heightMeasureSpec)
        )
    }

    override fun onDetachedFromWindow() {
        for (i in digitAnimators.indices) {
            digitAnimators[i]?.cancel()
            digitAnimators[i] = null
        }
        super.onDetachedFromWindow()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 10f || h <= 10f) return

        // Layout: 6 digit boxes + 2 colon slots ("HH:MM:SS")
        val colonW = w * 0.055f
        val gap = w * 0.014f
        val boxW = ((w - colonW * 2f - gap * 7f) / 6f).coerceAtLeast(10f)
        val boxH = (h - dp(2)).coerceAtLeast(24f)
        val top = (h - boxH) / 2f
        val radius = dp(8).toFloat()

        textPaint.textSize = (boxH * 0.56f).coerceIn(sp(16f), sp(26f))
        colonPaint.textSize = textPaint.textSize
        val fm = textPaint.fontMetrics
        val baselineOffset = -(fm.ascent + fm.descent) / 2f

        var cursorX = 0f
        for (i in 0 until minOf(8, textString.length)) {
            val ch = textString[i]
            if (ch == ':') {
                canvas.drawText(":", cursorX + colonW / 2f, h / 2f + baselineOffset, colonPaint)
                cursorX += colonW + gap
            } else {
                boxRect.set(cursorX, top, cursorX + boxW, top + boxH)
                canvas.drawRoundRect(boxRect, radius, radius, boxPaint)
                canvas.drawRoundRect(boxRect, radius, radius, borderPaint)

                canvas.save()
                canvas.clipRect(boxRect)
                val pos = digitPositions[i]
                val floorDigit = pos.toInt().coerceIn(0, 9)
                val frac = pos - floorDigit
                val centerX = cursorX + boxW / 2f
                val centerY = h / 2f + baselineOffset

                val curStr = NotchTimerMath.localizeDigits(floorDigit.toString(), isBn)
                canvas.drawText(curStr, centerX, centerY - frac * boxH, textPaint)

                if (frac > 0.001f && floorDigit < 9) {
                    val nextStr = NotchTimerMath.localizeDigits((floorDigit + 1).toString(), isBn)
                    canvas.drawText(nextStr, centerX, centerY + (1f - frac) * boxH, textPaint)
                } else if (frac < -0.001f && floorDigit > 0) {
                    val prevStr = NotchTimerMath.localizeDigits((floorDigit - 1).toString(), isBn)
                    canvas.drawText(prevStr, centerX, centerY - (1f + frac) * boxH, textPaint)
                }
                canvas.restore()

                cursorX += boxW + gap
            }
        }
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            context.resources.displayMetrics
        ).roundToInt()

    private fun sp(value: Float): Float =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_SP,
            value,
            context.resources.displayMetrics
        )
}
