package com.focentia.app.notch

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.SystemClock
import android.util.TypedValue
import android.view.View
import kotlin.math.PI
import kotlin.math.cos

/**
 * Exact native mirror of Focentia's in-app `LatticeLoader.jsx` + `LatticeLoader.css` + `ThoughtLine.jsx`.
 * - 5 exact patterns in exact order: orbit, ripple, spiral, snake, arrow (cycling every 4000ms).
 * - Exact timing (`unitMs`, `scale`, `loop`), exact `lattice-on` keyframe (0.16..1.0..0.16, scale 0.78..1.0..0.78),
 *   exact circular cells (4dp, gap 1dp), and exact in-app colours (`#8AAEE0` dark / `#4A6C9B` light,
 *   done `#223A5E`/`#3A67B0`, error `#EF4444`).
 * - Section F4 fallback 3x3 pattern (`#F5C396`) is used ONLY for the `"Creating"` state, which has no
 *   dedicated icon in `LatticeLoader.jsx` / `ThoughtLine.jsx`.
 */
class NotchLatticeLoaderView(
    context: Context,
    private var dotColor: Int,
    cellSizeDp: Float = 4f,
    gapDp: Float = 1f,
) : View(context) {

    enum class Mode {
        THINKING_LATTICE,
        CREATING_FALLBACK,
        DONE,
        ERROR,
    }

    private data class PatternSpec(
        val cells: IntArray, // -1 == hole
        val loop: Int,
        val scale: Float,
        val unitMs: Int,
    )

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = dotColor
        style = Paint.Style.FILL
    }
    private val cellPx = dp(cellSizeDp)
    private val gapPx = dp(gapDp)
    private val stepPx = cellPx + gapPx
    private val startUptime = SystemClock.uptimeMillis()
    private var running = false
    private var mode: Mode = Mode.THINKING_LATTICE

    // Exact PATTERNS & order from frontend/src/components/ui/LatticeLoader.jsx
    private val inAppPatterns = arrayOf(
        PatternSpec(intArrayOf(0, 1, 2, 7, -1, 3, 6, 5, 4), 8, 1.0f, 230), // orbit
        PatternSpec(intArrayOf(2, 1, 2, 1, 0, 1, 2, 1, 2), 5, 1.4f, 245),  // ripple
        PatternSpec(intArrayOf(0, 1, 2, 7, 8, 3, 6, 5, 4), 9, 1.0f, 225),  // spiral
        PatternSpec(intArrayOf(0, 1, 2, 5, 4, 3, 6, 7, 8), 9, 1.0f, 225),  // snake
        PatternSpec(intArrayOf(1, 2, 3, 0, 1, 2, 1, 2, 3), 7, 1.0f, 245),  // arrow
    )

    // Fallback 3x3 pattern (every 160ms) used ONLY for "Creating" state which has no icon in LatticeLoader.jsx
    private val creatingFallbackPatterns = arrayOf(
        intArrayOf(0, 1, 2, 3, 5, 6, 7, 8), // square
        intArrayOf(1, 3, 4, 5, 7),          // plus
        intArrayOf(0, 2, 4, 6, 8),          // X
        intArrayOf(1, 3, 5, 7),             // checker
    )

    private val doneCells = intArrayOf(2, 3, 5, 7)       // MARKS[3].done
    private val errorCells = intArrayOf(0, 2, 4, 6, 8)   // MARKS[3].error

    private val tickRunnable = object : Runnable {
        override fun run() {
            if (!running) return
            invalidate()
            postDelayed(this, 33L)
        }
    }

    fun setAccentColor(color: Int) {
        if (dotColor != color) {
            dotColor = color
            invalidate()
        }
    }

    fun setStateForJob(state: NotchJobState, label: String, isDark: Boolean = true) {
        val low = label.lowercase()
        mode = when {
            state == NotchJobState.ERROR -> Mode.ERROR
            state == NotchJobState.DONE -> Mode.DONE
            low.contains("creat") || low.contains("তৈরি") -> Mode.CREATING_FALLBACK
            else -> Mode.THINKING_LATTICE
        }
        dotColor = colorForJob(state, label, isDark)
        invalidate()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        running = true
        post(tickRunnable)
    }

    override fun onDetachedFromWindow() {
        running = false
        removeCallbacks(tickRunnable)
        super.onDetachedFromWindow()
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val total = (cellPx * 3f + gapPx * 2f).toInt()
        setMeasuredDimension(total + paddingLeft + paddingRight, total + paddingTop + paddingBottom)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val elapsed = SystemClock.uptimeMillis() - startUptime

        when (mode) {
            Mode.DONE -> drawStaticMark(canvas, doneCells)
            Mode.ERROR -> drawStaticMark(canvas, errorCells)
            Mode.CREATING_FALLBACK -> {
                val idx = ((elapsed / 160L).toInt()) % creatingFallbackPatterns.size
                val active = creatingFallbackPatterns[idx]
                for (i in 0 until 9) {
                    val col = i % 3
                    val row = i / 3
                    paint.color = dotColor
                    paint.alpha = if (i in active) 245 else 40
                    val cx = paddingLeft + col * stepPx + cellPx / 2f
                    val cy = paddingTop + row * stepPx + cellPx / 2f
                    canvas.drawCircle(cx, cy, cellPx / 2f, paint)
                }
            }
            Mode.THINKING_LATTICE -> {
                // Shuffle across the 5 in-app patterns every 4000ms (matching ThoughtLine.jsx / LatticeLoader.jsx)
                val patIdx = ((elapsed / 4000L).toInt()) % inAppPatterns.size
                val pat = inAppPatterns[patIdx]
                val d = pat.unitMs * pat.scale
                val cycle = (pat.loop * d).coerceAtLeast(1f)

                for (i in 0 until 9) {
                    val col = i % 3
                    val row = i / 3
                    val unit = pat.cells[i]
                    val cx = paddingLeft + col * stepPx + cellPx / 2f
                    val cy = paddingTop + row * stepPx + cellPx / 2f

                    if (unit < 0) {
                        paint.color = dotColor
                        paint.alpha = (0.08f * 255f).toInt()
                        canvas.drawCircle(cx, cy, (cellPx / 2f) * 0.78f, paint)
                        continue
                    }

                    val delay = unit * d - cycle * 2f
                    val phase = ((((elapsed.toFloat() - delay) % cycle) + cycle) % cycle) / cycle
                    val (opacity, scale) = evalLatticeOnKeyframe(phase)
                    paint.color = dotColor
                    paint.alpha = (opacity * 255f).toInt().coerceIn(20, 255)
                    canvas.drawCircle(cx, cy, (cellPx / 2f) * scale, paint)
                }
            }
        }
    }

    private fun drawStaticMark(canvas: Canvas, activeCells: IntArray) {
        for (i in 0 until 9) {
            val col = i % 3
            val row = i / 3
            val cx = paddingLeft + col * stepPx + cellPx / 2f
            val cy = paddingTop + row * stepPx + cellPx / 2f
            paint.color = dotColor
            paint.alpha = if (i in activeCells) 255 else 36
            canvas.drawCircle(cx, cy, cellPx / 2f, paint)
        }
    }

    /** Exact keyframe from LatticeLoader.css `@keyframes lattice-on` */
    private fun evalLatticeOnKeyframe(p: Float): Pair<Float, Float> {
        fun ease(t: Float): Float = (0.5f - 0.5f * cos(t * PI)).toFloat()
        return when {
            p < 0.18f -> {
                val k = ease(p / 0.18f)
                (0.16f + 0.84f * k) to (0.78f + 0.22f * k)
            }
            p <= 0.42f -> 1.0f to 1.0f
            p < 0.62f -> {
                val k = ease((p - 0.42f) / 0.20f)
                (1.0f - 0.84f * k) to (1.0f - 0.22f * k)
            }
            else -> 0.16f to 0.78f
        }
    }

    private fun dp(v: Float): Float = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        v,
        resources.displayMetrics,
    )

    companion object {
        // In-app colours from COLOR_SYSTEM.md (--secondary / --primary / --danger) + F4 Creating fallback
        val COLOR_IN_APP_DARK = Color.parseColor("#8AAEE0")
        val COLOR_IN_APP_LIGHT = Color.parseColor("#4A6C9B")
        val COLOR_DONE_DARK = Color.parseColor("#3A67B0")
        val COLOR_DONE_LIGHT = Color.parseColor("#223A5E")
        val COLOR_ERROR = Color.parseColor("#EF4444")
        val COLOR_CREATING_FALLBACK = Color.parseColor("#F5C396")

        fun colorForJob(state: NotchJobState, label: String, isDark: Boolean = true): Int {
            val low = label.lowercase()
            return when {
                state == NotchJobState.ERROR -> COLOR_ERROR
                state == NotchJobState.DONE -> if (isDark) COLOR_DONE_DARK else COLOR_DONE_LIGHT
                low.contains("creat") || low.contains("তৈরি") -> COLOR_CREATING_FALLBACK
                else -> if (isDark) COLOR_IN_APP_DARK else COLOR_IN_APP_LIGHT
            }
        }
    }
}
