package com.focentia.app.blocker

import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.focentia.app.MainActivity
import com.focentia.app.R
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Calm, instant native block screen (no WebView).
 * Supports Session mode (no unlock), Always-on/Schedule mode (30s/60s delay -> temporary pass),
 * Strict mode (unlock hidden), light/dark tokens, rotation, tablets, and 130%+ font scale.
 */
class BlockActivity : AppCompatActivity() {

    private lateinit var store: BlockRulesStore
    private val handler = Handler(Looper.getMainLooper())

    private var targetPkg: String = ""
    private var appLabel: String = ""
    private var blockReason: BlockReason = BlockReason.ALWAYS_OR_SCHEDULE
    private var canUnlock: Boolean = false
    private var currentConfig: BlockConfig = BlockConfig()
    private var currentLine: String = ""

    private var unlockStage: UnlockStage = UnlockStage.INITIAL
    private var remainingUnlockSeconds: Int = 0

    private lateinit var rootFrame: FrameLayout
    private lateinit var contentColumn: LinearLayout
    private lateinit var gloryImage: ImageView
    private lateinit var titleView: TextView
    private lateinit var countdownNumberView: TextView
    private lateinit var lineView: TextView
    private lateinit var sessionTimerView: TextView
    private lateinit var primaryButton: Button
    private lateinit var secondaryButton: Button

    private enum class UnlockStage {
        INITIAL,
        COUNTING_DOWN,
        READY_TO_OPEN,
    }

    private val sessionTicker = object : Runnable {
        override fun run() {
            val now = System.currentTimeMillis()
            val cfg = store.loadConfig(now)
            currentConfig = cfg
            if (blockReason == BlockReason.SESSION) {
                if (!BlockEvaluator.isSessionActive(cfg, now)) {
                    finish()
                    return
                }
                val endsAt = cfg.session.endsAtEpochMs
                val startedAt = cfg.session.startedAtEpochMs
                if (endsAt != null) {
                    sessionTimerView.visibility = View.VISIBLE
                    sessionTimerView.text = BlockerStringsNative.sessionRemaining(endsAt - now, cfg.lang)
                } else if (startedAt != null) {
                    sessionTimerView.visibility = View.VISIBLE
                    sessionTimerView.text = BlockerStringsNative.sessionElapsed(now - startedAt, cfg.lang)
                } else {
                    sessionTimerView.visibility = View.GONE
                }
                handler.postDelayed(this, 1000L)
            }
        }
    }

    private val unlockCountdownTicker = object : Runnable {
        override fun run() {
            if (unlockStage != UnlockStage.COUNTING_DOWN) return
            if (remainingUnlockSeconds > 1) {
                remainingUnlockSeconds -= 1
                countdownNumberView.text =
                    BlockerStringsNative.formatDigits(remainingUnlockSeconds, currentConfig.lang)
                handler.postDelayed(this, 1000L)
            } else {
                unlockStage = UnlockStage.READY_TO_OPEN
                remainingUnlockSeconds = 0
                renderUnlockStage()
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = BlockRulesStore(this)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                navigateHomeAndFinish()
            }
        })

        buildViews()
        applyIntentAndRender(intent, animateEntry = true)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        resetUnlockCountdown()
        applyIntentAndRender(intent, animateEntry = false)
    }

    override fun onResume() {
        super.onResume()
        if (blockReason == BlockReason.SESSION) {
            handler.removeCallbacks(sessionTicker)
            handler.post(sessionTicker)
        }
    }

    override fun onPause() {
        super.onPause()
        handler.removeCallbacks(sessionTicker)
        // Spec: if the student leaves the block screen or countdown is interrupted, reset it
        if (unlockStage == UnlockStage.COUNTING_DOWN || unlockStage == UnlockStage.READY_TO_OPEN) {
            resetUnlockCountdown()
            renderUnlockStage()
        }
    }

    override fun onStop() {
        super.onStop()
        resetUnlockCountdown()
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    private fun buildViews() {
        rootFrame = FrameLayout(this)

        val scrollView = ScrollView(this).apply {
            isFillViewport = true
            isVerticalScrollBarEnabled = false
        }

        val outerCenter = FrameLayout(this).apply {
            setPadding(dp(24), dp(24), dp(24), dp(24))
        }

        val maxColWidthPx = min(
            dp(480),
            resources.displayMetrics.widthPixels - dp(32)
        ).coerceAtLeast(dp(260))

        contentColumn = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            layoutParams = FrameLayout.LayoutParams(
                maxColWidthPx,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
            )
        }

        val screenHeightPx = resources.displayMetrics.heightPixels
        val gloryHeightPx = min((screenHeightPx * 0.28f).roundToInt(), dp(220)).coerceAtLeast(dp(110))

        gloryImage = ImageView(this).apply {
            scaleType = ImageView.ScaleType.FIT_CENTER
            layoutParams = LinearLayout.LayoutParams(gloryHeightPx, gloryHeightPx).apply {
                bottomMargin = dp(24)
            }
        }

        titleView = TextView(this).apply {
            gravity = Gravity.CENTER
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 24f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            setLineSpacing(0f, 1.25f)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(14)
            }
        }

        countdownNumberView = TextView(this).apply {
            gravity = Gravity.CENTER
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 52f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            visibility = View.GONE
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(10)
            }
        }

        lineView = TextView(this).apply {
            gravity = Gravity.CENTER
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
            typeface = Typeface.SANS_SERIF
            setLineSpacing(0f, 1.55f)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(16)
            }
        }

        sessionTimerView = TextView(this).apply {
            gravity = Gravity.CENTER
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            typeface = Typeface.SANS_SERIF
            visibility = View.GONE
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(28)
            }
        }

        primaryButton = Button(this).apply {
            isAllCaps = false
            minHeight = dp(52)
            minimumHeight = dp(52)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            stateListAnimator = null
            setPadding(dp(24), dp(14), dp(24), dp(14))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(8)
                bottomMargin = dp(10)
            }
            setOnClickListener {
                onPrimaryAction()
            }
        }

        secondaryButton = Button(this).apply {
            isAllCaps = false
            minHeight = dp(48)
            minimumHeight = dp(48)
            background = null
            stateListAnimator = null
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.NORMAL)
            setPadding(dp(16), dp(12), dp(16), dp(12))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            setOnClickListener {
                onSecondaryAction()
            }
        }

        contentColumn.addView(gloryImage)
        contentColumn.addView(titleView)
        contentColumn.addView(countdownNumberView)
        contentColumn.addView(lineView)
        contentColumn.addView(sessionTimerView)
        contentColumn.addView(primaryButton)
        contentColumn.addView(secondaryButton)

        outerCenter.addView(contentColumn)
        scrollView.addView(outerCenter)
        rootFrame.addView(scrollView)

        ViewCompat.setOnApplyWindowInsetsListener(outerCenter) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(
                dp(24) + bars.left,
                dp(24) + bars.top,
                dp(24) + bars.right,
                dp(24) + bars.bottom
            )
            insets
        }

        setContentView(rootFrame)
    }

    private fun applyIntentAndRender(srcIntent: Intent, animateEntry: Boolean) {
        val now = System.currentTimeMillis()
        currentConfig = store.loadConfig(now)

        targetPkg = srcIntent.getStringExtra(EXTRA_PACKAGE).orEmpty()
        appLabel = srcIntent.getStringExtra(EXTRA_APP_LABEL).orEmpty().ifBlank {
            if (targetPkg.isNotBlank()) SystemAppFilter.getAppLabel(packageManager, targetPkg) else ""
        }
        val reasonName = srcIntent.getStringExtra(EXTRA_REASON)
        blockReason = try {
            if (reasonName != null) BlockReason.valueOf(reasonName) else BlockReason.ALWAYS_OR_SCHEDULE
        } catch (_: Exception) {
            BlockReason.ALWAYS_OR_SCHEDULE
        }
        canUnlock = srcIntent.getBooleanExtra(EXTRA_CAN_UNLOCK, false) &&
            blockReason == BlockReason.ALWAYS_OR_SCHEDULE &&
            !currentConfig.unlock.strict

        val palette = resolvePalette(currentConfig.theme)
        rootFrame.setBackgroundColor(palette.bg)
        WindowInsetsControllerCompat(window, rootFrame).apply {
            isAppearanceLightStatusBars = !palette.isDark
            isAppearanceLightNavigationBars = !palette.isDark
        }

        // Glory expression: stern during active session or strict guard; calm in always-on/schedule
        val gloryDrawableRes = if (blockReason == BlockReason.SESSION || blockReason == BlockReason.STRICT_GUARD) {
            R.drawable.glory_stern
        } else {
            R.drawable.glory_calm
        }
        gloryImage.setImageResource(gloryDrawableRes)
        gloryImage.contentDescription = "Glory"

        titleView.setTextColor(palette.fg)
        countdownNumberView.setTextColor(palette.fg)
        lineView.setTextColor(palette.fg)
        sessionTimerView.setTextColor(palette.muted)

        primaryButton.text = BlockerStringsNative.goBackStudy(currentConfig.lang)
        primaryButton.setTextColor(palette.onPrimary)
        primaryButton.background = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(12).toFloat()
            setColor(palette.primary)
        }

        if (blockReason == BlockReason.STRICT_GUARD) {
            titleView.text = BlockerStringsNative.appClosedTitle(
                if (appLabel.isNotBlank()) appLabel else "Focentia",
                currentConfig.lang
            )
            currentLine = BlockerStringsNative.strictGuardLine(currentConfig.lang)
        } else {
            titleView.text = BlockerStringsNative.appClosedTitle(appLabel, currentConfig.lang)
            currentLine = pickNextMotivationLine(currentConfig.lang)
        }

        unlockStage = UnlockStage.INITIAL
        remainingUnlockSeconds = 0
        renderUnlockStage(palette)

        handler.removeCallbacks(sessionTicker)
        if (blockReason == BlockReason.SESSION) {
            handler.post(sessionTicker)
        } else {
            sessionTimerView.visibility = View.GONE
        }

        if (animateEntry && !isReducedMotionEnabled()) {
            contentColumn.alpha = 0f
            contentColumn.animate()
                .alpha(1f)
                .setDuration(180L)
                .start()
        } else {
            contentColumn.alpha = 1f
        }
    }

    private fun pickNextMotivationLine(lang: String): String {
        val arrayRes = if (BlockerStringsNative.isEnglish(lang)) {
            R.array.blocker_motivation_en
        } else {
            R.array.blocker_motivation_bn
        }
        val pool = resources.getStringArray(arrayRes).toList()
        return store.motivationBag.nextLine(pool)
    }

    private fun renderUnlockStage(palette: ResolvedPalette = resolvePalette(currentConfig.theme)) {
        if (!canUnlock) {
            countdownNumberView.visibility = View.GONE
            lineView.text = currentLine
            lineView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
            lineView.setTextColor(palette.fg)
            secondaryButton.visibility = View.GONE
            return
        }

        secondaryButton.visibility = View.VISIBLE
        when (unlockStage) {
            UnlockStage.INITIAL -> {
                countdownNumberView.visibility = View.GONE
                lineView.text = currentLine
                lineView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
                lineView.setTextColor(palette.fg)
                secondaryButton.isEnabled = true
                secondaryButton.alpha = 1f
                secondaryButton.text = BlockerStringsNative.wantToOpen(currentConfig.lang)
                secondaryButton.setTextColor(palette.muted)
                secondaryButton.typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.NORMAL)
            }

            UnlockStage.COUNTING_DOWN -> {
                countdownNumberView.visibility = View.VISIBLE
                countdownNumberView.text =
                    BlockerStringsNative.formatDigits(remainingUnlockSeconds, currentConfig.lang)
                lineView.text = currentLine
                lineView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
                lineView.setTextColor(palette.muted)
                secondaryButton.isEnabled = false
                secondaryButton.alpha = 0.45f
                secondaryButton.text = BlockerStringsNative.openNow(
                    currentConfig.unlock.passMinutes,
                    currentConfig.lang
                )
                secondaryButton.setTextColor(palette.muted)
            }

            UnlockStage.READY_TO_OPEN -> {
                countdownNumberView.visibility = View.GONE
                lineView.text = currentLine
                lineView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
                lineView.setTextColor(palette.muted)
                secondaryButton.isEnabled = true
                secondaryButton.alpha = 1f
                secondaryButton.text = BlockerStringsNative.openNow(
                    currentConfig.unlock.passMinutes,
                    currentConfig.lang
                )
                secondaryButton.setTextColor(palette.fg)
                secondaryButton.typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            }
        }
    }

    private fun onPrimaryAction() {
        resetUnlockCountdown()
        if (blockReason == BlockReason.SESSION) {
            try {
                val focentiaIntent = Intent(this, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP or
                        Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                startActivity(focentiaIntent)
                finish()
                return
            } catch (_: Throwable) {
            }
        }
        navigateHomeAndFinish()
    }

    private fun onSecondaryAction() {
        if (!canUnlock) return
        when (unlockStage) {
            UnlockStage.INITIAL -> {
                unlockStage = UnlockStage.COUNTING_DOWN
                remainingUnlockSeconds = currentConfig.unlock.delaySeconds.coerceAtLeast(1)
                renderUnlockStage()
                handler.removeCallbacks(unlockCountdownTicker)
                handler.postDelayed(unlockCountdownTicker, 1000L)
            }

            UnlockStage.COUNTING_DOWN -> Unit

            UnlockStage.READY_TO_OPEN -> {
                grantPassAndOpenTarget()
            }
        }
    }

    private fun grantPassAndOpenTarget() {
        val pkg = targetPkg
        if (pkg.isBlank()) {
            navigateHomeAndFinish()
            return
        }
        store.grantPass(pkg, currentConfig.unlock.passMinutes)
        val launchIntent = try {
            packageManager.getLaunchIntentForPackage(pkg)?.apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
            }
        } catch (_: Throwable) {
            null
        }
        if (launchIntent != null) {
            try {
                startActivity(launchIntent)
                finish()
                return
            } catch (_: Throwable) {
            }
        }
        navigateHomeAndFinish()
    }

    private fun resetUnlockCountdown() {
        handler.removeCallbacks(unlockCountdownTicker)
        unlockStage = UnlockStage.INITIAL
        remainingUnlockSeconds = 0
    }

    private fun navigateHomeAndFinish() {
        try {
            val home = Intent(Intent.ACTION_MAIN).apply {
                addCategory(Intent.CATEGORY_HOME)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            }
            startActivity(home)
        } catch (_: Throwable) {
        }
        finish()
    }

    private fun isReducedMotionEnabled(): Boolean {
        return try {
            val scale = Settings.Global.getFloat(
                contentResolver,
                Settings.Global.ANIMATOR_DURATION_SCALE,
                1f
            )
            scale == 0f
        } catch (_: Throwable) {
            false
        }
    }

    private data class ResolvedPalette(
        val isDark: Boolean,
        val bg: Int,
        val fg: Int,
        val muted: Int,
        val primary: Int,
        val onPrimary: Int,
    )

    private fun resolvePalette(tokens: BlockThemeTokens?): ResolvedPalette {
        val nightModeFlags = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        val systemIsDark = nightModeFlags == Configuration.UI_MODE_NIGHT_YES
        val isDark = tokens?.isDark ?: systemIsDark

        val fallbackBg = ContextCompat.getColor(this, R.color.blocker_bg)
        val fallbackFg = ContextCompat.getColor(this, R.color.blocker_fg)
        val fallbackMuted = ContextCompat.getColor(this, R.color.blocker_muted)
        val fallbackPrimary = ContextCompat.getColor(this, R.color.blocker_primary)
        val fallbackOnPrimary = ContextCompat.getColor(this, R.color.blocker_on_primary)

        return ResolvedPalette(
            isDark = isDark,
            bg = parseColorSafe(tokens?.background, fallbackBg),
            fg = parseColorSafe(tokens?.foreground, fallbackFg),
            muted = parseColorSafe(tokens?.muted, fallbackMuted),
            primary = parseColorSafe(tokens?.primary, fallbackPrimary),
            onPrimary = parseColorSafe(tokens?.onPrimary, fallbackOnPrimary),
        )
    }

    private fun parseColorSafe(hex: String?, fallback: Int): Int {
        if (hex.isNullOrBlank()) return fallback
        return try {
            Color.parseColor(hex.trim())
        } catch (_: Throwable) {
            fallback
        }
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).roundToInt()

    companion object {
        const val EXTRA_PACKAGE = "extra_package"
        const val EXTRA_APP_LABEL = "extra_app_label"
        const val EXTRA_REASON = "extra_reason"
        const val EXTRA_CAN_UNLOCK = "extra_can_unlock"
    }
}
