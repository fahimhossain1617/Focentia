package com.focentia.app.blocker

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.SystemClock
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.content.ContextCompat
import com.focentia.app.R
import java.util.TimeZone
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Foreground-app detector for Distraction Blocker.
 *
 * Privacy guarantee: `canRetrieveWindowContent="false"` in `block_accessibility_config.xml`.
 * Reads only `event.packageName` (and `event.className` / `event.text` solely when Settings or
 * PackageInstaller appears during an active strict/session block to prevent mid-session disabling).
 */
class AppBlockAccessibilityService : AccessibilityService() {

    private lateinit var store: BlockRulesStore
    private var cachedNeverBlock: Set<String> = emptySet()
    private var lastNeverBlockRefreshMs: Long = 0L

    private var lastBlockedPkg: String? = null
    private var lastBlockedElapsedMs: Long = 0L

    private var fallbackOverlayView: View? = null

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        store = BlockRulesStore(this)
        store.setServiceConnected(true)
        refreshSafePackages(force = true)
        BlockAlarmScheduler.reconcile(this)
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null || event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            return
        }

        if (!::store.isInitialized) {
            store = BlockRulesStore(this)
        }

        val pkg = event.packageName?.toString()?.trim().orEmpty()
        if (pkg.isEmpty()) return

        val className = event.className?.toString().orEmpty()
        if (pkg == packageName && className.endsWith("BlockActivity")) {
            return
        }

        // Ignore keyboards / SystemUI popups (notification shade, volume bar, etc.)
        if (pkg == BlockEvaluator.SYSTEM_UI_PACKAGE || SystemAppFilter.isImePackage(this, pkg)) {
            return
        }

        refreshSafePackages(force = false)
        val nowMs = System.currentTimeMillis()
        val cfg = store.loadConfig(nowMs)

        // Strict anti-tamper guard ONLY when a block is currently active AND (session or strict mode)
        if (shouldEnforceStrictAntiTamper(cfg, nowMs) && isSensitiveTamperScreen(pkg, className, event)) {
            triggerBlock(
                pkg = pkg,
                appLabel = "Focentia",
                reason = BlockReason.STRICT_GUARD,
                canUnlock = false,
                cfg = cfg,
                bypassDebounce = false,
            )
            return
        }

        // Skip non-launchable background/system helper windows
        if (pkg !in cachedNeverBlock && !SystemAppFilter.hasLaunchIntent(packageManager, pkg)) {
            return
        }

        store.setLastForegroundPackage(pkg)
        evaluateAndEnforce(pkg, cfg, nowMs, bypassDebounce = false)
    }

    override fun onInterrupt() {
        // No-op
    }

    override fun onUnbind(intent: Intent?): Boolean {
        removeFallbackOverlay()
        instance = null
        if (::store.isInitialized) {
            store.setServiceConnected(false)
        }
        BlockAlarmScheduler.reconcile(this)
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        removeFallbackOverlay()
        instance = null
        if (::store.isInitialized) {
            store.setServiceConnected(false)
        }
        super.onDestroy()
    }

    /**
     * Immediately evaluates the currently active app (used when a Focus session or
     * scheduled window begins while the distracting app is already open in the foreground).
     */
    fun evaluateCurrentForegroundNow() {
        if (!::store.isInitialized) {
            store = BlockRulesStore(this)
        }
        refreshSafePackages(force = false)
        val nowMs = System.currentTimeMillis()
        val cfg = store.loadConfig(nowMs)
        val currentPkg = try {
            rootInActiveWindow?.packageName?.toString()?.takeIf { it.isNotBlank() }
        } catch (_: Throwable) {
            null
        } ?: store.getLastForegroundPackage()

        if (!currentPkg.isNullOrBlank() && currentPkg != packageName) {
            evaluateAndEnforce(currentPkg, cfg, nowMs, bypassDebounce = true)
        }
    }

    private fun evaluateAndEnforce(
        pkg: String,
        cfg: BlockConfig,
        nowMs: Long,
        bypassDebounce: Boolean,
    ) {
        val passes = store.loadPasses(nowMs)
        val decision = BlockEvaluator.shouldBlock(
            pkg = pkg,
            nowEpochMs = nowMs,
            cfg = cfg,
            passes = passes,
            timeZone = TimeZone.getDefault(),
            ownPackage = packageName,
            systemSafePackages = cachedNeverBlock,
        )

        if (decision is BlockDecision.Block) {
            val label = SystemAppFilter.getAppLabel(packageManager, pkg)
            triggerBlock(
                pkg = pkg,
                appLabel = label,
                reason = decision.reason,
                canUnlock = decision.canUnlock,
                cfg = cfg,
                bypassDebounce = bypassDebounce,
            )
        }
    }

    private fun triggerBlock(
        pkg: String,
        appLabel: String,
        reason: BlockReason,
        canUnlock: Boolean,
        cfg: BlockConfig,
        bypassDebounce: Boolean,
    ) {
        val elapsedNow = SystemClock.elapsedRealtime()
        if (!bypassDebounce && pkg == lastBlockedPkg && (elapsedNow - lastBlockedElapsedMs) < DEBOUNCE_MS) {
            return
        }
        lastBlockedPkg = pkg
        lastBlockedElapsedMs = elapsedNow

        // Send blocked app away immediately
        performGlobalAction(GLOBAL_ACTION_HOME)

        val blockIntent = Intent(this, BlockActivity::class.java).apply {
            addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_NO_ANIMATION
            )
            putExtra(BlockActivity.EXTRA_PACKAGE, pkg)
            putExtra(BlockActivity.EXTRA_APP_LABEL, appLabel)
            putExtra(BlockActivity.EXTRA_REASON, reason.name)
            putExtra(BlockActivity.EXTRA_CAN_UNLOCK, canUnlock)
        }

        try {
            startActivity(blockIntent)
            removeFallbackOverlay()
        } catch (_: Throwable) {
            // Fallback: TYPE_ACCESSIBILITY_OVERLAY needs no SYSTEM_ALERT_WINDOW permission
            showFallbackOverlay(appLabel, reason, cfg)
        }
    }

    private fun shouldEnforceStrictAntiTamper(cfg: BlockConfig, nowMs: Long): Boolean {
        if (!cfg.enabled || cfg.blockedPackages.isEmpty()) return false
        val sessionActive = BlockEvaluator.isSessionActive(cfg, nowMs)
        if (sessionActive) return true
        if (!cfg.unlock.strict) return false
        return cfg.alwaysOn || BlockEvaluator.isAnyScheduleActive(cfg, nowMs, TimeZone.getDefault())
    }

    private fun isSensitiveTamperScreen(
        pkg: String,
        className: String,
        event: AccessibilityEvent,
    ): Boolean {
        val isSettings = pkg == "com.android.settings"
        val isInstaller = pkg == "com.android.packageinstaller" ||
            pkg == "com.google.android.packageinstaller"
        if (!isSettings && !isInstaller) return false

        val textJoined = buildString {
            event.text?.forEach { append(it).append(' ') }
            event.contentDescription?.let { append(it).append(' ') }
        }.lowercase()

        val mentionsFocentia = textJoined.contains("focentia") || textJoined.contains(packageName.lowercase())
        if (!mentionsFocentia) return false

        if (isInstaller) return true

        val lowerClass = className.lowercase()
        return lowerClass.contains("accessibility") ||
            lowerClass.contains("installedappdetails") ||
            lowerClass.contains("appinfo") ||
            lowerClass.contains("subsettings")
    }

    private fun showFallbackOverlay(appLabel: String, reason: BlockReason, cfg: BlockConfig) {
        val wm = getSystemService(WINDOW_SERVICE) as? WindowManager ?: return
        removeFallbackOverlay()

        val bg = parseColorSafe(cfg.theme?.background, ContextCompat.getColor(this, R.color.blocker_bg))
        val fg = parseColorSafe(cfg.theme?.foreground, ContextCompat.getColor(this, R.color.blocker_fg))
        val primary = parseColorSafe(cfg.theme?.primary, ContextCompat.getColor(this, R.color.blocker_primary))
        val onPrimary = parseColorSafe(cfg.theme?.onPrimary, ContextCompat.getColor(this, R.color.blocker_on_primary))

        val container = FrameLayout(this).apply {
            setBackgroundColor(bg)
            setPadding(dp(28), dp(48), dp(28), dp(48))
        }

        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            layoutParams = FrameLayout.LayoutParams(
                min(dp(460), resources.displayMetrics.widthPixels - dp(32)),
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
            )
        }

        val img = ImageView(this).apply {
            setImageResource(
                if (reason == BlockReason.SESSION || reason == BlockReason.STRICT_GUARD) {
                    R.drawable.glory_stern
                } else {
                    R.drawable.glory_calm
                }
            )
            layoutParams = LinearLayout.LayoutParams(dp(150), dp(150)).apply {
                bottomMargin = dp(20)
            }
        }

        val title = TextView(this).apply {
            text = BlockerStringsNative.appClosedTitle(appLabel, cfg.lang)
            setTextColor(fg)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(12)
            }
        }

        val body = TextView(this).apply {
            text = if (reason == BlockReason.STRICT_GUARD) {
                BlockerStringsNative.strictGuardLine(cfg.lang)
            } else {
                val arrRes = if (BlockerStringsNative.isEnglish(cfg.lang)) {
                    R.array.blocker_motivation_en
                } else {
                    R.array.blocker_motivation_bn
                }
                store.motivationBag.nextLine(resources.getStringArray(arrRes).toList())
            }
            setTextColor(fg)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16.5f)
            setLineSpacing(0f, 1.55f)
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(28)
            }
        }

        val backBtn = Button(this).apply {
            isAllCaps = false
            minHeight = dp(52)
            text = BlockerStringsNative.goBackStudy(cfg.lang)
            setTextColor(onPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(primary)
            }
            setOnClickListener {
                performGlobalAction(GLOBAL_ACTION_HOME)
                removeFallbackOverlay()
            }
        }

        col.addView(img)
        col.addView(title)
        col.addView(body)
        col.addView(backBtn)
        container.addView(col)

        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_SYSTEM_ALERT
        }
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            type,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        )

        try {
            wm.addView(container, params)
            fallbackOverlayView = container
        } catch (_: Throwable) {
        }
    }

    private fun removeFallbackOverlay() {
        val view = fallbackOverlayView ?: return
        fallbackOverlayView = null
        try {
            val wm = getSystemService(WINDOW_SERVICE) as? WindowManager
            wm?.removeViewImmediate(view)
        } catch (_: Throwable) {
        }
    }

    private fun refreshSafePackages(force: Boolean) {
        val now = SystemClock.elapsedRealtime()
        if (force || cachedNeverBlock.isEmpty() || (now - lastNeverBlockRefreshMs) > 60_000L) {
            cachedNeverBlock = SystemAppFilter.getNeverBlockPackages(this)
            lastNeverBlockRefreshMs = now
        }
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
        private const val DEBOUNCE_MS = 400L

        @Volatile
        var instance: AppBlockAccessibilityService? = null
            private set
    }
}
