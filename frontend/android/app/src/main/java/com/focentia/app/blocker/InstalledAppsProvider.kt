package com.focentia.app.blocker

import android.app.AppOpsManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Path
import android.graphics.RectF
import android.graphics.drawable.AdaptiveIconDrawable
import android.graphics.drawable.BitmapDrawable
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import android.provider.Telephony
import android.telecom.TelecomManager
import android.util.Base64
import android.view.inputmethod.InputMethodManager
import java.io.ByteArrayOutputStream
import java.util.concurrent.ConcurrentHashMap

data class InstalledAppEntry(
    val packageName: String,
    val label: String,
    val iconBase64: String,
    val category: String,
)

/**
 * Resolves the safe-list (packages that must never be blocked), checks Usage Access &
 * Display-over-other-apps permissions, and enumerates launchable user apps with cached 96x96 PNG icons and categories.
 */
object InstalledAppsProvider {

    private const val MAX_ICON_CACHE = 400
    private val iconCache = ConcurrentHashMap<String, String>()

    private val SOCIAL_PACKAGES = setOf(
        "com.facebook.katana",
        "com.facebook.lite",
        "com.facebook.orca",
        "com.facebook.mlite",
        "com.instagram.android",
        "com.instagram.lite",
        "com.zhiliaoapp.musically",
        "com.ss.android.ugc.trill",
        "com.zhiliaoapp.musically.go",
        "com.whatsapp",
        "com.whatsapp.w4b",
        "com.snapchat.android",
        "com.twitter.android",
        "com.twitter.android.lite",
        "com.reddit.frontpage",
        "org.telegram.messenger",
        "org.telegram.messenger.web",
        "org.thunderdog.challegram",
        "com.pinterest",
        "com.discord",
        "com.linkedin.android",
        "com.imo.android.imoim",
        "com.viber.voip",
        "jp.naver.line.android",
        "com.instagram.barcelona", // Threads
        "com.likee.android",
        "video.like",
        "com.ss.android.ugc.aweme",
        "com.kwai.video",
    )

    private val VIDEO_PACKAGES = setOf(
        "com.google.android.youtube",
        "com.google.android.apps.youtube.kids",
        "com.google.android.apps.youtube.music",
        "com.vanced.android.youtube",
        "app.revanced.android.youtube",
        "app.rvx.android.youtube",
        "com.netflix.mediaclient",
        "com.amazon.avod.thirdpartyclient",
        "in.startv.hotstar",
        "com.bongo.bongobd",
        "com.chorki.android",
        "com.hoichoi.android",
        "tv.twitch.android.app",
        "com.mxtech.videoplayer.ad",
        "com.mxtech.videoplayer.pro",
        "org.videolan.vlc",
        "com.zhiliaoapp.musically",
        "com.ss.android.ugc.trill",
        "com.zhiliaoapp.musically.go",
        "com.instagram.android",
    )

    private val BROWSER_PACKAGES = setOf(
        "com.android.chrome",
        "com.chrome.beta",
        "com.chrome.dev",
        "org.mozilla.firefox",
        "org.mozilla.fenix",
        "com.microsoft.emmx",
        "com.opera.browser",
        "com.opera.mini.native",
        "com.brave.browser",
        "com.duckduckgo.mobile.android",
        "com.sec.android.app.sbrowser",
        "com.UCMobile.intl",
        "com.uc.browser.en",
        "com.mi.globalbrowser",
        "com.kiwibrowser.browser",
    )

    private val GAME_PACKAGES = setOf(
        "com.dts.freefireth",
        "com.dts.freefiremax",
        "com.tencent.ig",
        "com.pubg.imobile",
        "com.pubg.krmobile",
        "com.supercell.clashofclans",
        "com.supercell.clashroyale",
        "com.supercell.brawlstars",
        "com.mobile.legends",
        "com.activision.callofduty.shooter",
        "com.roblox.client",
        "com.mojang.minecraftpe",
        "com.kiloo.subwaysurf",
        "com.imangi.templerun2",
        "com.ludo.king",
        "com.king.candycrushsaga",
        "com.ea.gp.fifamobile",
        "jp.konami.pesam",
        "com.firsttouchgames.dls7",
        "com.miniclip.eightballpool",
    )

    private val STATIC_SAFE_PACKAGES = setOf(
        "android",
        "com.android.systemui",
        "com.android.settings",
        "com.android.emergency",
        "com.google.android.apps.safetyhub",
        "com.android.permissioncontroller",
        "com.google.android.permissioncontroller",
        "com.android.packageinstaller",
        "com.google.android.packageinstaller",
        "com.miui.securitycenter",
        "com.coloros.safecenter",
        "com.oplus.safecenter",
        "com.samsung.android.lool",
        "com.samsung.android.sm",
        "com.huawei.systemmanager",
        "com.vivo.permissionmanager",
        "com.iqoo.secure",
        "com.transsion.phonemaster",
        "com.android.incallui",
        "com.samsung.android.incallui",
        "com.samsung.android.dialer",
        "com.google.android.dialer",
        "com.android.dialer",
        "com.android.phone",
        "com.android.server.telecom",
        "com.miui.incallui",
        "com.asus.incallui",
    )

    fun getSafePackages(context: Context): Set<String> {
        val result = linkedSetOf<String>()
        result.add(context.packageName)
        result.addAll(STATIC_SAFE_PACKAGES)

        val pm = context.packageManager

        // Launchers / Home screens
        addIntentPackages(pm, Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), result)

        // Default Dialer + Dial + Emergency + InCallService
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                val tm = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
                tm?.defaultDialerPackage?.takeIf { it.isNotBlank() }?.let { result.add(it) }
            } catch (_: Throwable) {
            }
        }
        addIntentPackages(pm, Intent(Intent.ACTION_DIAL), result)
        addIntentPackages(pm, Intent("android.intent.action.CALL_EMERGENCY"), result)
        addIntentServices(pm, Intent("android.telecom.InCallService"), result)

        // Default SMS
        try {
            Telephony.Sms.getDefaultSmsPackage(context)?.takeIf { it.isNotBlank() }?.let {
                result.add(it)
            }
        } catch (_: Throwable) {
        }

        // Enabled keyboards / IMEs
        result.addAll(getEnabledImePackages(context))

        return result
    }

    fun getEnabledImePackages(context: Context): Set<String> {
        val result = linkedSetOf<String>()
        try {
            val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
            imm?.enabledInputMethodList?.forEach { info ->
                info.packageName?.takeIf { it.isNotBlank() }?.let { result.add(it) }
            }
        } catch (_: Throwable) {
        }
        return result
    }

    /**
     * Returns true while the phone is ringing or in an active cellular call so the blocker
     * immediately clears any overlay and never interferes with answering or ending calls.
     */
    fun isCellularCallActive(context: Context): Boolean {
        return try {
            val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
            val mode = am.mode
            mode == AudioManager.MODE_RINGTONE || mode == AudioManager.MODE_IN_CALL
        } catch (_: Throwable) {
            false
        }
    }

    /**
     * System UI overlays (notification shade, volume bar, keyboard, permission dialogs)
     * should not cancel or overwrite the current foreground app check or trigger a block.
     */
    fun isTransientSystemPackage(context: Context, pkg: String): Boolean {
        if (pkg == "com.android.systemui" ||
            pkg == "android" ||
            pkg == "com.android.permissioncontroller" ||
            pkg == "com.google.android.permissioncontroller" ||
            pkg.startsWith("com.google.android.inputmethod.")
        ) {
            return true
        }
        return pkg in getEnabledImePackages(context)
    }

    fun hasUsageStatsPermission(context: Context): Boolean {
        return try {
            val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager ?: return false
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    context.packageName
                )
            } else {
                @Suppress("DEPRECATION")
                appOps.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    context.packageName
                )
            }
            mode == AppOpsManager.MODE_ALLOWED
        } catch (_: Throwable) {
            false
        }
    }

    fun hasOverlayPermission(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Settings.canDrawOverlays(context)
            } catch (_: Throwable) {
                false
            }
        } else {
            true
        }
    }

    fun hasBlockerPermissions(context: Context): Boolean {
        return hasUsageStatsPermission(context) && hasOverlayPermission(context)
    }

    fun getLaunchableApps(context: Context, includeIcons: Boolean = true): List<InstalledAppEntry> {
        val pm = context.packageManager
        val excluded = getSafePackages(context)
        val browserPackages = getInstalledBrowserPackages(pm)

        val launcherIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val resolved = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.queryIntentActivities(
                    launcherIntent,
                    PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_ALL.toLong())
                )
            } else {
                @Suppress("DEPRECATION")
                pm.queryIntentActivities(launcherIntent, 0)
            }
        } catch (_: Throwable) {
            emptyList()
        }

        val byPackage = linkedMapOf<String, InstalledAppEntry>()
        for (ri in resolved) {
            val pkg = ri.activityInfo?.packageName ?: continue
            if (pkg.isBlank() || pkg in excluded || byPackage.containsKey(pkg)) continue

            val label = try {
                ri.loadLabel(pm)?.toString()?.trim().orEmpty().ifEmpty { getAppLabel(pm, pkg) }
            } catch (_: Throwable) {
                getAppLabel(pm, pkg)
            }

            val appInfo = ri.activityInfo?.applicationInfo
            val category = classifyCategory(pkg, appInfo, browserPackages)
            val icon = if (includeIcons) (getAppIconBase64(context, pkg) ?: "") else ""

            byPackage[pkg] = InstalledAppEntry(
                packageName = pkg,
                label = label,
                iconBase64 = icon,
                category = category,
            )
        }

        return byPackage.values.sortedWith(
            compareBy(String.CASE_INSENSITIVE_ORDER) { it.label }
        )
    }

    fun getAppIconBase64(context: Context, pkg: String): String? {
        iconCache[pkg]?.let { return it }
        val encoded = encodeAppIconBase64(context.packageManager, pkg, 96) ?: return null
        if (iconCache.size >= MAX_ICON_CACHE) {
            iconCache.clear()
        }
        iconCache[pkg] = encoded
        return encoded
    }

    fun getAppLabel(pm: PackageManager, pkg: String): String {
        return try {
            val appInfo = pm.getApplicationInfo(pkg, 0)
            pm.getApplicationLabel(appInfo)?.toString()?.trim()?.takeIf { it.isNotEmpty() } ?: pkg
        } catch (_: Throwable) {
            pkg
        }
    }

    private fun classifyCategory(
        pkg: String,
        appInfo: ApplicationInfo?,
        detectedBrowsers: Set<String>,
    ): String {
        val lower = pkg.lowercase()
        if (lower in VIDEO_PACKAGES) return "video"
        if (lower in SOCIAL_PACKAGES) return "social"
        if (lower in GAME_PACKAGES) return "game"
        if (lower in BROWSER_PACKAGES || pkg in detectedBrowsers) return "browser"

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && appInfo != null) {
            when (appInfo.category) {
                ApplicationInfo.CATEGORY_GAME -> return "game"
                ApplicationInfo.CATEGORY_SOCIAL -> return "social"
                ApplicationInfo.CATEGORY_VIDEO -> return "video"
            }
        }
        if (appInfo != null && (appInfo.flags and ApplicationInfo.FLAG_IS_GAME) != 0) {
            return "game"
        }
        if (lower.contains("browser") || lower.contains("chrome")) return "browser"
        if (lower.contains("youtube") || lower.contains("video") || lower.contains("player")) return "video"
        return "other"
    }

    private fun getInstalledBrowserPackages(pm: PackageManager): Set<String> {
        val result = linkedSetOf<String>()
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com"))
        addIntentPackages(pm, intent, result)
        return result
    }

    private fun encodeAppIconBase64(
        pm: PackageManager,
        pkg: String,
        targetSizePx: Int,
    ): String? {
        return try {
            val drawable = pm.getApplicationIcon(pkg)
            val isAdaptive = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && drawable is AdaptiveIconDrawable
            val bmp = Bitmap.createBitmap(targetSizePx, targetSizePx, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bmp)
            if (isAdaptive) {
                // Clip full-bleed square adaptive icons cleanly to a balanced rounded squircle.
                val corner = targetSizePx * 0.22f
                val clipPath = Path().apply {
                    addRoundRect(
                        RectF(0f, 0f, targetSizePx.toFloat(), targetSizePx.toFloat()),
                        corner,
                        corner,
                        Path.Direction.CW,
                    )
                }
                canvas.save()
                canvas.clipPath(clipPath)
                drawable.setBounds(0, 0, targetSizePx, targetSizePx)
                drawable.draw(canvas)
                canvas.restore()
            } else {
                val iw = drawable.intrinsicWidth
                val ih = drawable.intrinsicHeight
                if (iw > 0 && ih > 0 && iw != ih) {
                    val scale = minOf(targetSizePx.toFloat() / iw, targetSizePx.toFloat() / ih)
                    val w = (iw * scale).toInt().coerceIn(1, targetSizePx)
                    val h = (ih * scale).toInt().coerceIn(1, targetSizePx)
                    val left = (targetSizePx - w) / 2
                    val top = (targetSizePx - h) / 2
                    drawable.setBounds(left, top, left + w, top + h)
                } else {
                    drawable.setBounds(0, 0, targetSizePx, targetSizePx)
                }
                drawable.draw(canvas)
            }

            val baos = ByteArrayOutputStream()
            bmp.compress(Bitmap.CompressFormat.PNG, 85, baos)
            bmp.recycle()
            Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
        } catch (_: Throwable) {
            null
        }
    }

    private fun addIntentPackages(pm: PackageManager, intent: Intent, target: MutableSet<String>) {
        try {
            val list = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.queryIntentActivities(intent, PackageManager.ResolveInfoFlags.of(0L))
            } else {
                @Suppress("DEPRECATION")
                pm.queryIntentActivities(intent, 0)
            }
            for (ri in list) {
                ri.activityInfo?.packageName?.takeIf { it.isNotBlank() }?.let { target.add(it) }
            }
        } catch (_: Throwable) {
        }
    }

    private fun addIntentServices(pm: PackageManager, intent: Intent, target: MutableSet<String>) {
        try {
            val list = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.queryIntentServices(intent, PackageManager.ResolveInfoFlags.of(0L))
            } else {
                @Suppress("DEPRECATION")
                pm.queryIntentServices(intent, 0)
            }
            for (ri in list) {
                ri.serviceInfo?.packageName?.takeIf { it.isNotBlank() }?.let { target.add(it) }
            }
        } catch (_: Throwable) {
        }
    }
}
