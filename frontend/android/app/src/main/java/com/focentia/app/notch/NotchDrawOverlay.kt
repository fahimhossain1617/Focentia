package com.focentia.app.notch

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.roundToInt

/**
 * Preferred transparent full-screen drawing overlay (Section E2 & E3).
 * - Uses FLAG_LAYOUT_IN_SCREEN | FLAG_LAYOUT_NO_LIMITS + layoutInDisplayCutoutMode = ALWAYS
 *   at (0, 0) over the LIVE screen — zero double status bar, zero shift, zero pixelation!
 * - Uses quadratic Bézier smoothing and a soft luminous Focentia sky-blue glow stroke.
 * - On Done: hides overlay, waits 2 frames, captures exact 1:1 frame, draws strokes onto it.
 * - Never writes screenshots to disk.
 */
class NotchDrawOverlay(
    private val context: Context,
    private val palette: NotchPalette,
    private val isBn: Boolean,
    private val onRequestCaptureFrame: (hideForCapture: () -> Unit, onCaptured: (Bitmap?) -> Unit) -> Unit,
    private val onDoneMarked: (Bitmap) -> Unit,
    private val onCancel: () -> Unit,
) {
    private val wm = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
    private var rootView: FrameLayout? = null
    private val strokes = mutableListOf<Path>()
    private var activePath: Path? = null
    private var lastX = 0f
    private var lastY = 0f

    private val primaryColor = if (palette.isDark) Color.parseColor("#3A67B0") else Color.parseColor("#223A5E")

    private val outerGlowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(150, 56, 189, 248) // translucent #38BDF8
        style = Paint.Style.STROKE
        strokeWidth = dp(10f)
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        maskFilter = BlurMaskFilter(dp(8f), BlurMaskFilter.Blur.NORMAL)
    }

    private val midGlowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(185, 96, 165, 250) // #60A5FA soft halo
        style = Paint.Style.STROKE
        strokeWidth = dp(5.5f)
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }

    private val coreStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#BAE6FD")
        style = Paint.Style.STROKE
        strokeWidth = dp(2.8f)
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }

    private fun drawGlowingPath(canvas: Canvas, path: Path) {
        canvas.drawPath(path, outerGlowPaint)
        canvas.drawPath(path, midGlowPaint)
        canvas.drawPath(path, coreStrokePaint)
    }

    fun show() {
        val windowManager = wm ?: run {
            onCancel()
            return
        }

        val root = FrameLayout(context).apply {
            setBackgroundColor(Color.TRANSPARENT)
        }

        val drawView = object : View(context) {
            init {
                setLayerType(LAYER_TYPE_SOFTWARE, null)
            }

            override fun onDraw(canvas: Canvas) {
                super.onDraw(canvas)
                for (p in strokes) {
                    drawGlowingPath(canvas, p)
                }
                activePath?.let {
                    drawGlowingPath(canvas, it)
                }
            }

            override fun onTouchEvent(event: MotionEvent): Boolean {
                val x = event.rawX
                val y = event.rawY
                when (event.actionMasked) {
                    MotionEvent.ACTION_DOWN -> {
                        lastX = x
                        lastY = y
                        activePath = Path().apply {
                            moveTo(x, y)
                            lineTo(x + 0.1f, y + 0.1f)
                        }
                        invalidate()
                        return true
                    }
                    MotionEvent.ACTION_MOVE -> {
                        activePath?.quadTo(lastX, lastY, (lastX + x) / 2f, (lastY + y) / 2f)
                        lastX = x
                        lastY = y
                        invalidate()
                        return true
                    }
                    MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                        activePath?.let {
                            it.lineTo(lastX, lastY)
                            strokes.add(it)
                        }
                        activePath = null
                        invalidate()
                        return true
                    }
                }
                return super.onTouchEvent(event)
            }
        }
        root.addView(
            drawView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            ),
        )

        val controlsBar = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            setPadding(dp(10f).roundToInt(), dp(6f).roundToInt(), dp(10f).roundToInt(), dp(6f).roundToInt())
            background = GlassCurvedRimDrawable(isDark = palette.isDark, density = context.resources.displayMetrics.density, isCapsule = true)
        }

        fun pillBtn(label: String, filled: Boolean = false, onClick: () -> Unit): TextView {
            return TextView(context).apply {
                text = label
                setTextColor(if (filled) Color.WHITE else palette.textPrimary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                setPadding(dp(16f).roundToInt(), dp(9f).roundToInt(), dp(16f).roundToInt(), dp(9f).roundToInt())
                if (filled) {
                    background = GradientDrawable().apply {
                        cornerRadius = dp(999f)
                        setColor(primaryColor)
                    }
                }
                isClickable = true
                GlassCurvedRimDrawable.attachPressFeedback(this)
                setOnClickListener { onClick() }
            }
        }

        controlsBar.addView(pillBtn(if (isBn) "আগেরটি" else "Undo") {
            if (strokes.isNotEmpty()) {
                strokes.removeAt(strokes.lastIndex)
                drawView.invalidate()
            }
        })
        controlsBar.addView(pillBtn(if (isBn) "বাতিল" else "Cancel") {
            dismiss()
            onCancel()
        })
        controlsBar.addView(pillBtn(if (isBn) "হয়েছে" else "Done", filled = true) {
            val savedStrokes = strokes.map { Path(it) }
            onRequestCaptureFrame(
                { root.visibility = View.INVISIBLE },
                { capturedBmp ->
                    dismiss()
                    if (capturedBmp == null) {
                        onCancel()
                        return@onRequestCaptureFrame
                    }
                    val out = Bitmap.createBitmap(capturedBmp.width, capturedBmp.height, Bitmap.Config.ARGB_8888)
                    val c = Canvas(out)
                    // Draw 1:1 with zero scaling/offset
                    c.drawBitmap(capturedBmp, 0f, 0f, null)
                    capturedBmp.recycle()
                    for (p in savedStrokes) {
                        drawGlowingPath(c, p)
                    }
                    onDoneMarked(out)
                },
            )
        })

        root.addView(
            controlsBar,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL,
            ).apply {
                bottomMargin = dp(32f).roundToInt()
            },
        )

        val windowType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            0,
            0,
            windowType,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                } else {
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                }
            }
        }
        rootView = root
        try {
            windowManager.addView(root, params)
        } catch (_: Throwable) {
            rootView = null
            onCancel()
        }
    }

    fun dismiss() {
        val v = rootView ?: return
        rootView = null
        try {
            wm?.removeViewImmediate(v)
        } catch (_: Throwable) {
        }
    }

    private fun dp(v: Float): Float = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        v,
        context.resources.displayMetrics,
    )
}
