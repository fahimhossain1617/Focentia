package com.focentia.app.blocker

import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.WindowManager
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.graphics.ColorUtils
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.focentia.app.FocentiaBlockerService
import java.util.TimeZone

/**
 * Fallback full-screen blocker activity used only if an OEM rejects WindowManager
 * TYPE_ACCESSIBILITY_OVERLAY. Shares the exact same UI via BlockScreenViewFactory.
 */
class BlockActivity : AppCompatActivity() {

    private lateinit var store: BlockerStore
    private val handler = Handler(Looper.getMainLooper())
    private var viewHolder: BlockScreenViewHolder? = null
    private var focusEndsAtMillis: Long = 0L

    private val ticker = object : Runnable {
        override fun run() {
            val now = System.currentTimeMillis()
            val focus = store.loadFocusState(now)
            if (!focus.active) {
                finish()
                return
            }
            viewHolder?.updateRemaining(focusEndsAtMillis, now)
            handler.postDelayed(this, 1000L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = BlockerStore(this)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                goHomeAndFinish()
            }
        })

        renderFromIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        renderFromIntent(intent)
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    private fun renderFromIntent(src: Intent) {
        handler.removeCallbacks(ticker)

        val cfg = store.loadConfig()
        val isBn = cfg.language == "bn"
        val pkg = src.getStringExtra(EXTRA_PACKAGE).orEmpty()
        val label = src.getStringExtra(EXTRA_APP_LABEL).orEmpty().ifBlank {
            if (pkg.isNotBlank()) InstalledAppsProvider.getAppLabel(packageManager, pkg) else (if (isBn) "অ্যাপ" else "App")
        }
        val reasonName = src.getStringExtra(EXTRA_REASON)
        val reason = try {
            if (reasonName != null) BlockReason.valueOf(reasonName) else BlockReason.ALWAYS
        } catch (_: Throwable) {
            BlockReason.ALWAYS
        }

        // Sync Android status/navigation bar icon contrast with block screen background
        try {
            val bgColor = cfg.theme?.background?.let { Color.parseColor(it.trim()) }
                ?: Color.parseColor("#F3F6FB")
            val isLightBg = ColorUtils.calculateLuminance(bgColor) > 0.5
            WindowInsetsControllerCompat(window, window.decorView).apply {
                isAppearanceLightStatusBars = isLightBg
                isAppearanceLightNavigationBars = isLightBg
            }
        } catch (_: Throwable) {
        }

        val focus = store.loadFocusState()
        val now = System.currentTimeMillis()
        val decision = BlockEngine(
            config = cfg,
            focus = focus,
            safePackages = InstalledAppsProvider.getSafePackages(this),
            ownPackage = packageName
        ).isBlocked(pkg, now, TimeZone.getDefault())

        val effectiveDecision = if (decision.blocked) {
            decision
        } else {
            BlockDecision(
                blocked = true,
                reason = reason,
                focusEndsAtMillis = src.getLongExtra(EXTRA_FOCUS_ENDS_AT, 0L)
            )
        }

        focusEndsAtMillis = effectiveDecision.focusEndsAtMillis

        val holder = BlockScreenViewFactory.create(
            context = this,
            appLabel = label,
            decision = effectiveDecision,
            config = cfg,
            onGoHome = { goHomeAndFinish() },
            onConfirmEndFocus = {
                store.endFocusFromBlockScreen()
                finish()
            },
            onUseFiveMinutes = {
                if ((!cfg.strictMode || effectiveDecision.reason == BlockReason.ALWAYS) && pkg.isNotBlank()) {
                    store.grantTempPass(pkg, label)
                    FocentiaBlockerService.syncServiceState(this)
                    finish()
                }
            }
        )
        viewHolder = holder
        setContentView(holder.rootView)

        if (effectiveDecision.reason == BlockReason.FOCUS && focusEndsAtMillis > 0L) {
            handler.post(ticker)
        }
    }

    private fun goHomeAndFinish() {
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

    companion object {
        const val EXTRA_PACKAGE = "extra_package"
        const val EXTRA_APP_LABEL = "extra_app_label"
        const val EXTRA_REASON = "extra_reason"
        const val EXTRA_FOCUS_ENDS_AT = "extra_focus_ends_at"
    }
}
