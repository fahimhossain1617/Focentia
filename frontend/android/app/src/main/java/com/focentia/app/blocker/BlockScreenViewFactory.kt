package com.focentia.app.blocker

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import androidx.core.content.ContextCompat
import androidx.core.graphics.ColorUtils
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.focentia.app.R
import java.util.Locale
import java.util.Random
import kotlin.math.ceil
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Non-repeating Fisher–Yates rotation bag for Glory's motivational block warnings.
 * Pure Kotlin (JVM-testable) so tests can verify rotation without consecutive repeats.
 */
class GloryMotivationBag(
    private val random: Random = Random(),
) {
    private val queues = HashMap<String, ArrayDeque<String>>()
    private val lastLine = HashMap<String, String>()

    @Synchronized
    fun nextLine(reason: BlockReason, isBn: Boolean = true): String {
        val pool = if (isBn) {
            when (reason) {
                BlockReason.FOCUS -> FOCUS_LINES
                BlockReason.SCHEDULE -> SCHEDULE_LINES
                BlockReason.ALWAYS -> ALWAYS_LINES
            }
        } else {
            when (reason) {
                BlockReason.FOCUS -> FOCUS_LINES_EN
                BlockReason.SCHEDULE -> SCHEDULE_LINES_EN
                BlockReason.ALWAYS -> ALWAYS_LINES_EN
            }
        }
        val key = "${reason.name}_${if (isBn) "bn" else "en"}"
        val queue = queues.getOrPut(key) { ArrayDeque() }
        if (queue.isEmpty()) {
            val shuffled = pool.toMutableList()
            for (i in shuffled.size - 1 downTo 1) {
                val j = random.nextInt(i + 1)
                val tmp = shuffled[i]
                shuffled[i] = shuffled[j]
                shuffled[j] = tmp
            }
            val prev = lastLine[key]
            if (shuffled.size > 1 && shuffled.first() == prev) {
                val swapIdx = 1 + random.nextInt(shuffled.size - 1)
                val tmp = shuffled[0]
                shuffled[0] = shuffled[swapIdx]
                shuffled[swapIdx] = tmp
            }
            shuffled.forEach { queue.addLast(it) }
        }
        val picked = queue.removeFirst()
        lastLine[key] = picked
        return picked
    }

    companion object {
        val FOCUS_LINES = listOf(
            "ফোকাস চলছে — তোমার স্বপ্নটা স্ক্রলিংয়ের চেয়ে অনেক বড়!",
            "একটু ধৈর্য ধরো, এই কয়েক মিনিটের মনোযোগই তোমাকে এগিয়ে দেবে।",
            "এখন পড়ায় ফিরলে নিজের প্রতি তোমার সম্মান আরও বাড়বে।",
            "রিলস বা ফিড অপেক্ষা করতে পারে, কিন্তু তোমার ফোকাস সময় নয়!",
            "তুমি নিজেই এই সেশন শুরু করেছিলে — শেষটাও শক্ত হাতে করো।",
            "পাঁচ মিনিটের মন দেওয়া মনটাকে আবার শান্ত করে দেয়, চলো ফিরে যাই।",
            "আজকের ছোট্ট শৃঙ্খলাই আগামী দিনের বড় সাফল্য গড়ে দেবে।",
            "মন ছুটতে চাইলেও লক্ষ্যটাকে ধরে রাখো — আমি সাথে আছি।",
            "এখন ফোন রেখে খাতা-কলমে ফিরলে সেশনটা জিতে যাবে!",
            "প্রতিটি নষ্ট না করা মিনিট তোমার লক্ষ্যের দিকে এক ধাপ এগিয়ে যাওয়া।",
            "একবার ডিস্ট্র্যাকশন জিতে গেলে বারবার টানবে — এখনই থামো!",
            "গভীর মনোযোগের মাঝপথে হাল ছেড়ো না, তুমি পারবে।",
        )

        val SCHEDULE_LINES = listOf(
            "এই সময়টা তুমি নিজের পড়াশোনার জন্য আলাদা রেখেছিলে।",
            "শিডিউল শেষ হওয়া পর্যন্ত মনটাকে শান্ত রাখো, তারপর না হয় দেখো।",
            "নিজের তৈরি নিয়ম নিজেই মানলে আত্মবিশ্বাস বাড়ে!",
            "এখন পড়ার নির্ধারিত সময় — অযথা ফিডে সময় নষ্ট কোরো না।",
            "সময়ের প্রতি যত্নশীল হও, ফলাফল নিজে থেকেই সুন্দর হবে।",
            "তোমার নির্ধারিত রুটিন তোমাকে রক্ষা করছে — চলো পড়া শেষ করি।",
        )

        val ALWAYS_LINES = listOf(
            "এই অ্যাপটি তুমি নিজেই সবসময়ের জন্য ব্লক করে রেখেছো।",
            "ডিস্ট্র্যাকশন থেকে দূরে থাকাটা তোমারই সচেতন সিদ্ধান্ত — ধরে রাখো!",
            "মন হালকা করতে চাইলে একটু পানি খাও বা চোখ বন্ধ করে বিশ্রাম নাও।",
            "সময় অনেক মূল্যবান — স্ক্রলিংয়ের বদলে নিজেকে সময় দাও।",
            "তোমার লক্ষ্য পরিষ্কার, তাই এই বাধাটা তোমাকে নিরাপদ রাখছে।",
            "আজ যেটা ছাড়তে পারছো, সেটাই তোমাকে অন্যদের থেকে আলাদা করবে।",
        )

        val FOCUS_LINES_EN = listOf(
            "Focus is active — your goals are bigger than endless scrolling.",
            "Stay with it. A few focused minutes right now will take you far.",
            "Returning to your work now builds real respect for yourself.",
            "Reels and feeds can wait — your focus time cannot.",
            "You started this session with purpose. Finish it strong.",
            "Give it five calm minutes and your mind will settle right back in.",
            "Small discipline today builds the big wins tomorrow.",
            "Even when your mind wanders, hold onto your goal — I'm right here with you.",
            "Put the phone down and get back to work — you've got this session.",
            "Every distraction you skip moves you one step closer to your goal.",
            "Don't let a quick check break your momentum — stay locked in.",
            "You're already in the zone. Don't give up halfway.",
        )

        val SCHEDULE_LINES_EN = listOf(
            "You set aside this time for focused work — protect it.",
            "Stay calm until your schedule ends; you can check this later.",
            "Keeping the rules you set for yourself builds real confidence.",
            "It's your scheduled focus window — skip the feed for now.",
            "Respect your time, and the results will follow naturally.",
            "Your routine is here to protect your attention. Let's finish strong.",
        )

        val ALWAYS_LINES_EN = listOf(
            "You chose to keep this app blocked to protect your focus.",
            "Staying away from distractions was your own smart decision — keep it up.",
            "Need a quick reset? Take a sip of water or rest your eyes for a minute.",
            "Your time is valuable — spend it on yourself instead of scrolling.",
            "Your goals are clear, and this boundary is keeping you on track.",
            "What you say no to today is what sets you apart tomorrow.",
        )
    }
}

object GloryMotivation {
    private val bag = GloryMotivationBag()
    fun nextLine(reason: BlockReason?, isBn: Boolean = false): String =
        bag.nextLine(reason ?: BlockReason.ALWAYS, isBn)
}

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
    fun formatTimeEn(minutesFromMidnight: Int): String {
        val safe = minutesFromMidnight.coerceIn(0, 1439)
        val h24 = safe / 60
        val m = safe % 60
        val period = if (h24 >= 12) "PM" else "AM"
        val h12 = if (h24 % 12 == 0) 12 else h24 % 12
        return String.format(Locale.US, "%d:%02d %s", h12, m, period)
    }

    fun formatScheduleWindow(schedule: BlockSchedule?, isBn: Boolean): String {
        if (isBn) return formatScheduleWindowBn(schedule)
        if (schedule == null) return "Scheduled time"
        return "${formatTimeEn(schedule.startMin)} – ${formatTimeEn(schedule.endMin)}"
    }

    fun formatRemaining(remainingMillis: Long, isBn: Boolean): String {
        if (isBn) return formatRemainingBn(remainingMillis)
        val totalSec = (remainingMillis / 1000L).coerceAtLeast(0L)
        val hours = totalSec / 3600L
        val mins = (totalSec % 3600L) / 60L
        val secs = totalSec % 60L
        return if (hours > 0) {
            String.format(Locale.US, "%dh %02dm left", hours, mins)
        } else if (mins > 0) {
            String.format(Locale.US, "%dm %02ds left", mins, secs)
        } else {
            String.format(Locale.US, "%ds left", secs)
        }
    }
}

class BlockScreenViewHolder(
    val rootView: View,
    private val remainingView: TextView,
    private val isBn: Boolean = false,
) {
    fun updateRemaining(endsAtMillis: Long, nowMillis: Long = System.currentTimeMillis()) {
        if (endsAtMillis <= 0L) {
            remainingView.visibility = View.GONE
            return
        }
        val rem = (endsAtMillis - nowMillis).coerceAtLeast(0L)
        remainingView.visibility = View.VISIBLE
        remainingView.text = BlockScreenFormatter.formatRemaining(rem, isBn)
    }
}

object BlockScreenViewFactory {

    private const val COUNTDOWN_TOTAL_MS = 30_000L

    private class BlockerRootLayout(
        context: Context,
        private val isLightBg: Boolean,
        private val onBackAction: () -> Unit,
        private val onDetachCleanup: () -> Unit,
    ) : FrameLayout(context) {

        private var backCallback: Any? = null

        override fun dispatchKeyEvent(event: KeyEvent): Boolean {
            if (event.keyCode == KeyEvent.KEYCODE_BACK) {
                if (event.action == KeyEvent.ACTION_UP && !event.isCanceled) {
                    onBackAction()
                }
                return true
            }
            return super.dispatchKeyEvent(event)
        }

        override fun onAttachedToWindow() {
            super.onAttachedToWindow()
            requestFocus()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                try {
                    val appearance = if (isLightBg) {
                        WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                            WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
                    } else {
                        0
                    }
                    windowInsetsController?.setSystemBarsAppearance(
                        appearance,
                        WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                            WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
                    )
                } catch (_: Throwable) {
                }
            } else {
                @Suppress("DEPRECATION")
                var vis = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                    View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                if (isLightBg && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    @Suppress("DEPRECATION")
                    vis = vis or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                }
                if (isLightBg && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    @Suppress("DEPRECATION")
                    vis = vis or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
                }
                @Suppress("DEPRECATION")
                systemUiVisibility = vis
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                try {
                    val dispatcher = findOnBackInvokedDispatcher()
                    if (dispatcher != null && backCallback == null) {
                        val cb = OnBackInvokedCallback { onBackAction() }
                        dispatcher.registerOnBackInvokedCallback(
                            OnBackInvokedDispatcher.PRIORITY_OVERLAY,
                            cb
                        )
                        backCallback = cb
                    }
                } catch (_: Throwable) {
                }
            }
        }

        override fun onDetachedFromWindow() {
            onDetachCleanup()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                try {
                    val cb = backCallback as? OnBackInvokedCallback
                    if (cb != null) {
                        findOnBackInvokedDispatcher()?.unregisterOnBackInvokedCallback(cb)
                    }
                } catch (_: Throwable) {
                }
                backCallback = null
            }
            super.onDetachedFromWindow()
        }
    }

    private class CountdownRingView(
        context: Context,
        private val ringColor: Int,
        private val trackColor: Int,
        strokeWidthPx: Float,
    ) : View(context) {

        private var progressFraction: Float = 1f
        private val rect = RectF()

        private val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = strokeWidthPx
            color = trackColor
        }

        private val arcPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = strokeWidthPx
            strokeCap = Paint.Cap.ROUND
            color = ringColor
        }

        fun setProgress(fraction: Float) {
            progressFraction = fraction.coerceIn(0f, 1f)
            invalidate()
        }

        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            val pad = trackPaint.strokeWidth / 2f + 2f
            rect.set(pad, pad, width - pad, height - pad)
            canvas.drawOval(rect, trackPaint)
            canvas.drawArc(rect, -90f, 360f * progressFraction, false, arcPaint)
        }
    }

    fun create(
        context: Context,
        appLabel: String,
        decision: BlockDecision,
        config: BlockerConfig,
        onGoHome: () -> Unit,
        onConfirmEndFocus: () -> Unit,
        onUseFiveMinutes: () -> Unit = {},
    ): BlockScreenViewHolder {
        val isBn = config.language == "bn"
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
        val isLightBg = ColorUtils.calculateLuminance(bg) > 0.5

        val dm = context.resources.displayMetrics
        fun dp(v: Int): Int =
            TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), dm).roundToInt()

        val countdownHandler = Handler(Looper.getMainLooper())
        var countdownTicker: Runnable? = null
        val cancelCountdown = {
            countdownTicker?.let { countdownHandler.removeCallbacks(it) }
            countdownTicker = null
        }

        val root = BlockerRootLayout(
            context = context,
            isLightBg = isLightBg,
            onBackAction = {
                cancelCountdown()
                onGoHome()
            },
            onDetachCleanup = { cancelCountdown() }
        ).apply {
            setBackgroundColor(bg)
            isClickable = true
            isFocusable = true
            isFocusableInTouchMode = true
        }

        val scroll = ScrollView(context).apply {
            isFillViewport = true
            isVerticalScrollBarEnabled = false
        }

        val basePadH = dp(24)
        val basePadV = dp(48)
        val outer = FrameLayout(context).apply {
            setPadding(basePadH, basePadV, basePadH, basePadV)
        }
        ViewCompat.setOnApplyWindowInsetsListener(outer) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(
                basePadH + bars.left,
                maxOf(basePadV, bars.top + dp(24)),
                basePadH + bars.right,
                maxOf(basePadV, bars.bottom + dp(24))
            )
            insets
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

        val warningBadge = TextView(context).apply {
            text = if (isBn) {
                when (decision.reason) {
                    BlockReason.FOCUS -> "Glory • ফোকাস সতর্কতা"
                    BlockReason.SCHEDULE -> "Glory • শিডিউল সতর্কতা"
                    BlockReason.ALWAYS, null -> "Glory • ব্লক সতর্কতা"
                }
            } else {
                when (decision.reason) {
                    BlockReason.FOCUS -> "Glory • Focus Guard"
                    BlockReason.SCHEDULE -> "Glory • Schedule Guard"
                    BlockReason.ALWAYS, null -> "Glory • App Blocked"
                }
            }
            setTextColor(primary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            gravity = Gravity.CENTER
            setPadding(dp(12), dp(5), dp(12), dp(5))
            background = GradientDrawable().apply {
                cornerRadius = dp(999).toFloat()
                setColor(Color.argb(30, Color.red(primary), Color.green(primary), Color.blue(primary)))
                setStroke(dp(1), Color.argb(65, Color.red(primary), Color.green(primary), Color.blue(primary)))
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(12)
            }
        }

        val glorySize = min((dm.heightPixels * 0.22f).roundToInt(), dp(176)).coerceAtLeast(dp(104))
        val initialGloryRes = if (decision.reason == BlockReason.FOCUS || config.strictMode) {
            R.drawable.glory_stern
        } else {
            R.drawable.glory_calm
        }
        val gloryView = ImageView(context).apply {
            setImageResource(initialGloryRes)
            scaleType = ImageView.ScaleType.FIT_CENTER
            contentDescription = "Glory"
            layoutParams = LinearLayout.LayoutParams(glorySize, glorySize).apply {
                bottomMargin = dp(20)
            }
        }

        val appBadge = TextView(context).apply {
            text = appLabel.ifBlank { if (isBn) "অ্যাপ" else "App" }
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
            text = if (isBn) "এই অ্যাপ এখন ব্লক করা আছে" else "This app is blocked right now"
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

        val subtitleText = GloryMotivation.nextLine(decision.reason, isBn)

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
                bottomMargin = dp(10)
            }
        }

        val scheduleWindowView = if (decision.reason == BlockReason.SCHEDULE) {
            TextView(context).apply {
                text = if (isBn) {
                    "শিডিউল: ${BlockScreenFormatter.formatScheduleWindow(decision.schedule, true)}"
                } else {
                    "Schedule: ${BlockScreenFormatter.formatScheduleWindow(decision.schedule, false)}"
                }
                setTextColor(primary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = dp(16)
                }
            }
        } else {
            null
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
            remainingView.text = BlockScreenFormatter.formatRemaining(
                (decision.focusEndsAtMillis - System.currentTimeMillis()).coerceAtLeast(0L),
                isBn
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
            text = if (isBn) "পড়ায় ফিরে যাই" else "Back to Focus"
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
            setOnClickListener {
                cancelCountdown()
                onGoHome()
            }
        }

        column.addView(warningBadge)
        column.addView(gloryView)
        column.addView(appBadge)
        column.addView(titleView)
        column.addView(subtitleView)
        if (scheduleWindowView != null) {
            column.addView(scheduleWindowView)
        }
        column.addView(remainingView)

        // 30-second calm countdown panel (replaces main block screen content when "Use for 5 minutes" is tapped)
        var useFiveMinButton: Button? = null
        var endFocusButtonRef: Button? = null
        var confirmBoxRef: LinearLayout? = null
        val hadRemaining = decision.reason == BlockReason.FOCUS && decision.focusEndsAtMillis > 0L

        // Show "Use for 5 minutes" for Always Block even when Strict Mode is on (deliberate, counted pass).
        // Focus-session block keeps strictMode rule.
        if (!config.strictMode || decision.reason == BlockReason.ALWAYS) {
            val countdownBox = LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_HORIZONTAL
                visibility = View.GONE
                setPadding(dp(20), dp(22), dp(20), dp(22))
                background = GradientDrawable().apply {
                    cornerRadius = dp(18).toFloat()
                    setColor(Color.argb(18, Color.red(fg), Color.green(fg), Color.blue(fg)))
                    setStroke(dp(1), Color.argb(36, Color.red(fg), Color.green(fg), Color.blue(fg)))
                }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = dp(14)
                }
            }

            val ringContainer = FrameLayout(context).apply {
                val size = dp(96)
                layoutParams = LinearLayout.LayoutParams(size, size).apply {
                    bottomMargin = dp(14)
                }
            }

            val ringView = CountdownRingView(
                context = context,
                ringColor = primary,
                trackColor = Color.argb(40, Color.red(fg), Color.green(fg), Color.blue(fg)),
                strokeWidthPx = dp(6).toFloat()
            ).apply {
                layoutParams = FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
                )
            }

            val countdownSecText = TextView(context).apply {
                text = if (isBn) BlockScreenFormatter.toBanglaDigits("30") else "30"
                setTextColor(fg)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 24f)
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
                gravity = Gravity.CENTER
                layoutParams = FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
                )
            }

            ringContainer.addView(ringView)
            ringContainer.addView(countdownSecText)

            val breathLine = TextView(context).apply {
                text = if (isBn) {
                    "একটু শ্বাস নাও। এটা কি সত্যিই দরকার?"
                } else {
                    "Take a breath. Do you really need this?"
                }
                setTextColor(fg)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f)
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
                setLineSpacing(0f, 1.35f)
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = dp(18)
                }
            }

            val restoreBlockScreen = {
                cancelCountdown()
                countdownBox.visibility = View.GONE
                gloryView.setImageResource(initialGloryRes)
                titleView.visibility = View.VISIBLE
                subtitleView.visibility = View.VISIBLE
                scheduleWindowView?.visibility = View.VISIBLE
                if (hadRemaining) remainingView.visibility = View.VISIBLE
                useFiveMinButton?.visibility = View.VISIBLE
                primaryButton.visibility = View.VISIBLE
                endFocusButtonRef?.visibility = View.VISIBLE
                confirmBoxRef?.visibility = View.GONE
            }

            val cancelWaitButton = Button(context).apply {
                isAllCaps = false
                minHeight = dp(48)
                minimumHeight = dp(48)
                text = if (isBn) "বাতিল করো" else "Cancel"
                setTextColor(fg)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
                stateListAnimator = null
                setPadding(dp(24), dp(12), dp(24), dp(12))
                background = GradientDrawable().apply {
                    cornerRadius = dp(14).toFloat()
                    setColor(Color.argb(20, Color.red(fg), Color.green(fg), Color.blue(fg)))
                    setStroke(dp(1), Color.argb(56, Color.red(fg), Color.green(fg), Color.blue(fg)))
                }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
                setOnClickListener {
                    restoreBlockScreen()
                }
            }

            countdownBox.addView(ringContainer)
            countdownBox.addView(breathLine)
            countdownBox.addView(cancelWaitButton)
            column.addView(countdownBox)

            useFiveMinButton = Button(context).apply {
                isAllCaps = false
                minHeight = dp(50)
                minimumHeight = dp(50)
                text = if (isBn) "৫ মিনিটের জন্য ব্যবহার করো" else "Use for 5 minutes"
                setTextColor(fg)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
                stateListAnimator = null
                setPadding(dp(24), dp(12), dp(24), dp(12))
                background = GradientDrawable().apply {
                    cornerRadius = dp(14).toFloat()
                    setColor(Color.TRANSPARENT)
                    setStroke(dp(1.5f.roundToInt().coerceAtLeast(1)), Color.argb(72, Color.red(fg), Color.green(fg), Color.blue(fg)))
                }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = dp(12)
                }
                setOnClickListener {
                    gloryView.setImageResource(R.drawable.glory_calm)
                    titleView.visibility = View.GONE
                    subtitleView.visibility = View.GONE
                    scheduleWindowView?.visibility = View.GONE
                    remainingView.visibility = View.GONE
                    visibility = View.GONE
                    primaryButton.visibility = View.GONE
                    endFocusButtonRef?.visibility = View.GONE
                    confirmBoxRef?.visibility = View.GONE
                    countdownBox.visibility = View.VISIBLE
                    ringView.setProgress(1f)
                    cancelCountdown()
                    val endElapsed = SystemClock.elapsedRealtime() + COUNTDOWN_TOTAL_MS
                    val tick = object : Runnable {
                        override fun run() {
                            val remMs = (endElapsed - SystemClock.elapsedRealtime()).coerceAtLeast(0L)
                            val secs = ceil(remMs / 1000.0).toInt().coerceIn(0, 30)
                            countdownSecText.text = if (isBn) {
                                BlockScreenFormatter.toBanglaDigits(secs.toString())
                            } else {
                                secs.toString()
                            }
                            ringView.setProgress(remMs.toFloat() / COUNTDOWN_TOTAL_MS.toFloat())
                            if (remMs <= 0L) {
                                cancelCountdown()
                                onUseFiveMinutes()
                            } else {
                                countdownHandler.postDelayed(this, 250L)
                            }
                        }
                    }
                    countdownTicker = tick
                    countdownHandler.post(tick)
                }
            }
            // [Use for 5 minutes] ABOVE [Back to Focus]
            column.addView(useFiveMinButton)
            column.addView(primaryButton)
        } else {
            column.addView(primaryButton)
        }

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
                text = if (isBn) "ফোকাস শেষ করো" else "End Focus Session"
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
                text = if (isBn) "নিশ্চিত? এখন ফোকাস শেষ করলে ব্লক উঠে যাবে।" else "Are you sure? Ending focus now will lift the block."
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
                text = if (isBn) "না, পড়ায় থাকি" else "Stay Focused"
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
                text = if (isBn) "হ্যাঁ, শেষ করো" else "Yes, End Focus"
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

            endFocusButtonRef = endFocusButton
            confirmBoxRef = confirmBox
            column.addView(endFocusButton)
            column.addView(confirmBox)
        }

        outer.addView(column)
        scroll.addView(outer)
        root.addView(scroll)

        return BlockScreenViewHolder(root, remainingView, isBn)
    }

    /**
     * Builds the slide-down Glory warning card shown at the top of the screen
     * when 2 minutes remain on a temporary 5-minute pass.
     */
    fun createWarningBanner(
        context: Context,
        appLabel: String,
        config: BlockerConfig,
        onExtendFiveMinutes: () -> Unit,
        onDismiss: () -> Unit,
        minutesLeft: Int = 2,
        isGoodbye: Boolean = false,
    ): View {
        val isBn = config.language == "bn"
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

        val wrapper = FrameLayout(context).apply {
            setPadding(dp(12), dp(10), dp(12), dp(6))
        }
        ViewCompat.setOnApplyWindowInsetsListener(wrapper) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(dp(12), maxOf(dp(10), bars.top + dp(6)), dp(12), dp(6))
            insets
        }

        val card = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            isClickable = true
            elevation = dp(10).toFloat()
            setPadding(dp(14), dp(12), dp(14), dp(12))
            background = GradientDrawable().apply {
                cornerRadius = dp(18).toFloat()
                setColor(bg)
                setStroke(dp(1), Color.argb(60, Color.red(primary), Color.green(primary), Color.blue(primary)))
            }
            layoutParams = FrameLayout.LayoutParams(
                min(dp(440), dm.widthPixels - dp(24)),
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER_HORIZONTAL
            )
            translationY = -dp(120).toFloat()
            alpha = 0f
            animate()
                .translationY(0f)
                .alpha(1f)
                .setDuration(260L)
                .start()
        }

        val topRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(10)
            }
        }

        val gloryIcon = ImageView(context).apply {
            setImageResource(R.drawable.glory_calm)
            scaleType = ImageView.ScaleType.FIT_CENTER
            contentDescription = "Glory"
            layoutParams = LinearLayout.LayoutParams(dp(38), dp(38)).apply {
                marginEnd = dp(10)
            }
        }

        val textCol = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        val safeLabel = appLabel.ifBlank { if (isBn) "অ্যাপ" else "App" }
        val titleText = TextView(context).apply {
            text = if (isGoodbye) {
                if (isBn) "সময় শেষ — বিদায়!" else "Time's up — see you later!"
            } else if (minutesLeft <= 1) {
                if (isBn) "আর ১ মিনিট বাকি" else "1 minute left"
            } else {
                if (isBn) "আর ২ মিনিট বাকি" else "2 minutes left"
            }
            setTextColor(fg)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
        }

        val subText = TextView(context).apply {
            text = if (isGoodbye) {
                if (isBn) {
                    "$safeLabel আবার ব্লক করা হয়েছে। ফোকাসে ফিরে যাও।"
                } else {
                    "$safeLabel is blocked again. Back to focus!"
                }
            } else if (minutesLeft <= 1) {
                if (isBn) {
                    "$safeLabel ১ মিনিট পর আবার ব্লক হবে।"
                } else {
                    "$safeLabel will be blocked again in 1 minute."
                }
            } else {
                if (isBn) {
                    "$safeLabel ২ মিনিট পর আবার ব্লক হবে।"
                } else {
                    "$safeLabel will be blocked again in 2 minutes."
                }
            }
            setTextColor(muted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
        }

        textCol.addView(titleText)
        textCol.addView(subText)
        topRow.addView(gloryIcon)
        topRow.addView(textCol)

        val btnRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }

        val actionHandled = java.util.concurrent.atomic.AtomicBoolean(false)

        val okBtn = Button(context).apply {
            isAllCaps = false
            minHeight = dp(38)
            minimumHeight = dp(38)
            text = if (isBn) "ঠিক আছে" else "OK"
            setTextColor(fg)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            stateListAnimator = null
            setPadding(dp(16), dp(6), dp(16), dp(6))
            background = GradientDrawable().apply {
                cornerRadius = dp(10).toFloat()
                setColor(Color.argb(20, Color.red(fg), Color.green(fg), Color.blue(fg)))
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                marginEnd = dp(8)
            }
            setOnClickListener {
                if (actionHandled.compareAndSet(false, true)) {
                    isEnabled = false
                    onDismiss()
                }
            }
        }

        val plusFiveBtn = Button(context).apply {
            isAllCaps = false
            minHeight = dp(38)
            minimumHeight = dp(38)
            text = if (isBn) "+৫ মিনিট" else "+5 minutes"
            setTextColor(onPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            stateListAnimator = null
            setPadding(dp(16), dp(6), dp(16), dp(6))
            background = GradientDrawable().apply {
                cornerRadius = dp(10).toFloat()
                setColor(primary)
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            setOnClickListener {
                if (actionHandled.compareAndSet(false, true)) {
                    isEnabled = false
                    onExtendFiveMinutes()
                }
            }
        }

        if (!isGoodbye) {
            btnRow.addView(okBtn)
            btnRow.addView(plusFiveBtn)
            card.addView(topRow)
            card.addView(btnRow)
        } else {
            card.addView(topRow)
        }
        wrapper.addView(card)
        return wrapper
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
