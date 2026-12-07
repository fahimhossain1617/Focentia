package com.focentia.app.blocker

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.content.ContextCompat
import com.focentia.app.R
import java.util.Locale
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Formatting helpers and reusable full-screen Bangla block UI used by both
 * FocentiaBlockerService (TYPE_ACCESSIBILITY_OVERLAY) and BlockActivity (fallback).
 */
object BlockScreenFormatter {

    private val BN_DIGITS = charArrayOf('০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯')

    fun toBanglaDigits(input: String): String {
        val sb = StringBuilder(input.length)
        for (ch in input) {
            if (ch in '0'..'9') {
                sb.append(BN_DIGITS[ch - '0'])
            } else {
                sb.append(ch)
            }
        }
        return sb.toString()
    }

    fun formatTimeBn(minutesFromMidnight: Int): String {
        val safe = minutesFromMidnight.coerceIn(0, 1439)
        val h24 = safe / 60
        val m = safe % 60
        val period = when {
            h24 in 4..11 -> "সকাল"
            h24 in 12..15 -> "দুপুর"
            h24 in 16..18 -> "বিকাল"
            else -> "রাত"
        }
        val h12 = if (h24 % 12 == 0) 12 else h24 % 12
        val hStr = toBanglaDigits(h12.toString())
        return if (m == 0) {
            "$period ${hStr}টা"
        } else {
            val mStr = toBanglaDigits(String.format(Locale.US, "%02d", m))
            "$period $hStr:$mStr"
        }
    }

    fun formatScheduleWindowBn(schedule: BlockSchedule?): String {
        if (schedule == null) return "নির্ধারিত সময়"
        return "${formatTimeBn(schedule.startMin)} – ${formatTimeBn(schedule.endMin)}"
    }

    fun formatRemainingBn(remainingMillis: Long): String {
        val totalSec = (remainingMillis / 1000L).coerceAtLeast(0L)
        val hours = totalSec / 3600L
        val mins = (totalSec % 3600L) / 60L
        val secs = totalSec % 60L
        return if (hours > 0) {
            toBanglaDigits(String.format(Locale.US, "বাকি %d ঘণ্টা %02d মিনিট", hours, mins))
        } else if (mins > 0) {
            toBanglaDigits(String.format(Locale.US, "বাকি %d মি %02d সে", mins, secs))
        } else {
            toBanglaDigits(String.format(Locale.US, "বাকি %d সেকেন্ড", secs))
        }
    }
}

class BlockScreenViewHolder(
    val rootView: View,
    private val remainingView: TextView,
) {
    fun updateRemaining(endsAtMillis: Long, nowMillis: Long = System.currentTimeMillis()) {
        if (endsAtMillis <= 0L) {
            remainingView.visibility = View.GONE
            return
        }
        val rem = (endsAtMillis - nowMillis).coerceAtLeast(0L)
        remainingView.visibility = View.VISIBLE
        remainingView.text = BlockScreenFormatter.formatRemainingBn(rem)
    }
}

object BlockScreenViewFactory {

    fun create(
        context: Context,
        appLabel: String,
        decision: BlockDecision,
        config: BlockerConfig,
        onGoHome: () -> Unit,
        onConfirmEndFocus: () -> Unit,
    ): BlockScreenViewHolder {
        val bg = parseColorSafe(
            config.theme?.background,
            ContextCompat.getColor(context, R.color.blocker_bg)
        )
        val fg = parseColorSafe(
            config.theme?.foreground,
            ContextCompat.getColor(context, R.color.blocker_fg)
        )
        val muted = parseColorSafe(
            config.theme?.muted,
            ContextCompat.getColor(context, R.color.blocker_muted)
        )
        val primary = parseColorSafe(
            config.theme?.primary,
            ContextCompat.getColor(context, R.color.blocker_primary)
        )
        val onPrimary = parseColorSafe(
            config.theme?.onPrimary,
            ContextCompat.getColor(context, R.color.blocker_on_primary)
        )

        val dm = context.resources.displayMetrics
        fun dp(v: Int): Int =
            TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), dm).roundToInt()

        val root = FrameLayout(context).apply {
            setBackgroundColor(bg)
            isClickable = true
            isFocusable = true
        }

        val scroll = ScrollView(context).apply {
            isFillViewport = true
            isVerticalScrollBarEnabled = false
        }

        val outer = FrameLayout(context).apply {
            setPadding(dp(24), dp(40), dp(24), dp(40))
        }

        val maxColWidth = min(dp(440), dm.widthPixels - dp(32)).coerceAtLeast(dp(260))
        val column = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            layoutParams = FrameLayout.LayoutParams(
                maxColWidth,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
            )
        }

        val glorySize = min((dm.heightPixels * 0.22f).roundToInt(), dp(176)).coerceAtLeast(dp(104))
        val gloryView = ImageView(context).apply {
            setImageResource(
                if (decision.reason == BlockReason.FOCUS || config.strictMode) {
                    R.drawable.glory_stern
                } else {
                    R.drawable.glory_calm
                }
            )
            scaleType = ImageView.ScaleType.FIT_CENTER
            contentDescription = "Glory"
            layoutParams = LinearLayout.LayoutParams(glorySize, glorySize).apply {
                bottomMargin = dp(20)
            }
        }

        val appBadge = TextView(context).apply {
            text = appLabel.ifBlank { "অ্যাপ" }
            setTextColor(muted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            gravity = Gravity.CENTER
            setPadding(dp(14), dp(6), dp(14), dp(6))
            background = GradientDrawable().apply {
                cornerRadius = dp(999).toFloat()
                setColor(Color.argb(26, Color.red(fg), Color.green(fg), Color.blue(fg)))
                setStroke(dp(1), Color.argb(38, Color.red(fg), Color.green(fg), Color.blue(fg)))
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(14)
            }
        }

        val titleView = TextView(context).apply {
            text = "এই অ্যাপ এখন ব্লক করা আছে"
            setTextColor(fg)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 23f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            setLineSpacing(0f, 1.3f)
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(10)
            }
        }

        val subtitleText = when (decision.reason) {
            BlockReason.FOCUS -> "ফোকাস চলছে — পড়ায় মন দাও 💪"
            BlockReason.SCHEDULE -> "শিডিউল অনুযায়ী ব্লক (${BlockScreenFormatter.formatScheduleWindowBn(decision.schedule)})"
            BlockReason.ALWAYS, null -> "এই অ্যাপ সবসময় ব্লক থাকে"
        }

        val subtitleView = TextView(context).apply {
            text = subtitleText
            setTextColor(muted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            setLineSpacing(0f, 1.45f)
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(12)
            }
        }

        val remainingView = TextView(context).apply {
            setTextColor(primary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            gravity = Gravity.CENTER
            visibility = View.GONE
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(24)
            }
        }

        if (decision.reason == BlockReason.FOCUS && decision.focusEndsAtMillis > 0L) {
            remainingView.visibility = View.VISIBLE
            remainingView.text = BlockScreenFormatter.formatRemainingBn(
                (decision.focusEndsAtMillis - System.currentTimeMillis()).coerceAtLeast(0L)
            )
        } else {
            subtitleView.layoutParams = (subtitleView.layoutParams as LinearLayout.LayoutParams).apply {
                bottomMargin = dp(28)
            }
        }

        val primaryButton = Button(context).apply {
            isAllCaps = false
            minHeight = dp(52)
            minimumHeight = dp(52)
            text = "পড়ায় ফিরে যাই"
            setTextColor(onPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            stateListAnimator = null
            setPadding(dp(24), dp(14), dp(24), dp(14))
            background = GradientDrawable().apply {
                cornerRadius = dp(14).toFloat()
                setColor(primary)
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(12)
            }
            setOnClickListener { onGoHome() }
        }

        column.addView(gloryView)
        column.addView(appBadge)
        column.addView(titleView)
        column.addView(subtitleView)
        column.addView(remainingView)
        column.addView(primaryButton)

        // Secondary action ONLY when Strict Mode is OFF and reason is FOCUS.
        // Uses an inline confirmation panel inside the same overlay view (never AlertDialog
        // from an AccessibilityService context, which can throw BadTokenException).
        if (!config.strictMode && decision.reason == BlockReason.FOCUS) {
            val confirmBox = LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                visibility = View.GONE
                setPadding(dp(16), dp(16), dp(16), dp(16))
                background = GradientDrawable().apply {
                    cornerRadius = dp(14).toFloat()
                    setColor(Color.argb(28, Color.red(fg), Color.green(fg), Color.blue(fg)))
                    setStroke(dp(1), Color.argb(46, Color.red(fg), Color.green(fg), Color.blue(fg)))
                }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    topMargin = dp(8)
                }
            }

            val endFocusButton = Button(context).apply {
                isAllCaps = false
                minHeight = dp(48)
                minimumHeight = dp(48)
                text = "ফোকাস শেষ করো"
                setTextColor(muted)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f)
                background = null
                stateListAnimator = null
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
            }

            val confirmText = TextView(context).apply {
                text = "নিশ্চিত? এখন ফোকাস শেষ করলে ব্লক উঠে যাবে।"
                setTextColor(fg)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = dp(12)
                }
            }

            val confirmRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
            }

            val cancelBtn = Button(context).apply {
                isAllCaps = false
                minHeight = dp(46)
                text = "না, পড়ায় থাকি"
                setTextColor(fg)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                stateListAnimator = null
                background = GradientDrawable().apply {
                    cornerRadius = dp(10).toFloat()
                    setColor(Color.argb(30, Color.red(fg), Color.green(fg), Color.blue(fg)))
                }
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                    marginEnd = dp(8)
                }
                setOnClickListener {
                    confirmBox.visibility = View.GONE
                    endFocusButton.visibility = View.VISIBLE
                }
            }

            val yesEndBtn = Button(context).apply {
                isAllCaps = false
                minHeight = dp(46)
                text = "হ্যাঁ, শেষ করো"
                setTextColor(Color.WHITE)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
                stateListAnimator = null
                background = GradientDrawable().apply {
                    cornerRadius = dp(10).toFloat()
                    setColor(Color.parseColor("#EF4444"))
                }
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                setOnClickListener { onConfirmEndFocus() }
            }

            confirmRow.addView(cancelBtn)
            confirmRow.addView(yesEndBtn)
            confirmBox.addView(confirmText)
            confirmBox.addView(confirmRow)

            endFocusButton.setOnClickListener {
                endFocusButton.visibility = View.GONE
                confirmBox.visibility = View.VISIBLE
            }

            column.addView(endFocusButton)
            column.addView(confirmBox)
        }

        outer.addView(column)
        scroll.addView(outer)
        root.addView(scroll)

        return BlockScreenViewHolder(root, remainingView)
    }

    private fun parseColorSafe(hex: String?, fallback: Int): Int {
        if (hex.isNullOrBlank()) return fallback
        return try {
            Color.parseColor(hex.trim())
        } catch (_: Throwable) {
            fallback
        }
    }
}
