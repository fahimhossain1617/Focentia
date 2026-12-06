package com.focentia.app.blocker

import android.accessibilityservice.AccessibilityServiceInfo
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.BitmapDrawable
import android.os.Build
import android.provider.AlarmClock
import android.provider.MediaStore
import android.provider.Settings
import android.provider.Telephony
import android.telecom.TelecomManager
import android.util.Base64
import android.view.accessibility.AccessibilityManager
import android.view.inputmethod.InputMethodManager
import java.io.ByteArrayOutputStream

data class LaunchableAppEntry(
    val packageName: String,
    val label: String,
    val iconBase64: String? = null,
)

/**
 * Resolves safe/system packages that must never be blocked and enumerates launchable user apps
 * for the AppPicker without exposing system infrastructure.
 */
object SystemAppFilter {

    fun getNeverBlockPackages(context: Context): Set<String> {
        val result = linkedSetOf<String>()
        result.add(context.packageName)
        result.add("com.android.systemui")
        result.add("com.android.settings")
        result.add("com.android.emergency")
        result.add("com.google.android.apps.safetyhub")

        val pm = context.packageManager

        // Home / Launchers
        addIntentPackages(
            pm,
            Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME),
            result
        )

        // Default Dialer + Dial handlers
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                val tm = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
                tm?.defaultDialerPackage?.takeIf { it.isNotBlank() }?.let { result.add(it) }
            } catch (_: Throwable) {
            }
        }
        addIntentPackages(pm, Intent(Intent.ACTION_DIAL), result)

        // Emergency call handlers
        addIntentPackages(pm, Intent("android.intent.action.CALL_EMERGENCY"), result)

        // Default SMS app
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

    fun getPickerExcludedPackages(context: Context): Set<String> {
        val excluded = getNeverBlockPackages(context).toMutableSet()
        val pm = context.packageManager

        // Exclude system Camera & Clock apps from picker per spec
        addSystemIntentPackages(pm, Intent(MediaStore.ACTION_IMAGE_CAPTURE), excluded)
        addSystemIntentPackages(pm, Intent(AlarmClock.ACTION_SHOW_ALARMS), excluded)
        addSystemIntentPackages(pm, Intent(AlarmClock.ACTION_SET_ALARM), excluded)
        excluded.add("com.android.camera")
        excluded.add("com.android.camera2")
        excluded.add("com.google.android.GoogleCamera")
        excluded.add("com.android.deskclock")
        excluded.add("com.google.android.deskclock")

        return excluded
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

    fun isImePackage(context: Context, pkg: String): Boolean {
        if (pkg.startsWith("com.google.android.inputmethod.")) return true
        return pkg in getEnabledImePackages(context)
    }

    fun hasLaunchIntent(pm: PackageManager, pkg: String): Boolean {
        return try {
            pm.getLaunchIntentForPackage(pkg) != null
        } catch (_: Throwable) {
            false
        }
    }

    fun getAppLabel(pm: PackageManager, pkg: String): String {
        return try {
            val appInfo = pm.getApplicationInfo(pkg, 0)
            pm.getApplicationLabel(appInfo)?.toString()?.takeIf { it.isNotBlank() } ?: pkg
        } catch (_: Throwable) {
            pkg
        }
    }

    fun getLaunchableUserApps(
        context: Context,
        includeIcons: Boolean = false,
    ): List<LaunchableAppEntry> {
        val pm = context.packageManager
        val excluded = getPickerExcludedPackages(context)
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

        val byPackage = linkedMapOf<String, LaunchableAppEntry>()
        for (ri in resolved) {
            val pkg = ri.activityInfo?.packageName ?: continue
            if (pkg.isBlank() || pkg in excluded || byPackage.containsKey(pkg)) continue
            val label = try {
                ri.loadLabel(pm)?.toString()?.trim().orEmpty().ifEmpty { getAppLabel(pm, pkg) }
            } catch (_: Throwable) {
                getAppLabel(pm, pkg)
            }
            val icon = if (includeIcons) encodeAppIconBase64(pm, pkg) else null
            byPackage[pkg] = LaunchableAppEntry(pkg, label, icon)
        }

        return byPackage.values.sortedWith(
            compareBy(String.CASE_INSENSITIVE_ORDER) { it.label }
        )
    }

    fun encodeAppIconBase64(
        pm: PackageManager,
        pkg: String,
        targetSizePx: Int = 96,
    ): String? {
        return try {
            val drawable = pm.getApplicationIcon(pkg)
            val bitmap = if (drawable is BitmapDrawable && drawable.bitmap != null &&
                drawable.bitmap.width == targetSizePx && drawable.bitmap.height == targetSizePx
            ) {
                drawable.bitmap
            } else {
                val bmp = Bitmap.createBitmap(targetSizePx, targetSizePx, Bitmap.Config.ARGB_8888)
                val canvas = Canvas(bmp)
                drawable.setBounds(0, 0, targetSizePx, targetSizePx)
                drawable.draw(canvas)
                bmp
            }

            val baos = ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.PNG, 90, baos)
            if (drawable !is BitmapDrawable || drawable.bitmap !== bitmap) {
                bitmap.recycle()
            }
            Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
        } catch (_: Throwable) {
            null
        }
    }

    fun isAccessibilityServiceEnabled(context: Context): Boolean {
        val component = ComponentName(context, AppBlockAccessibilityService::class.java)
        val fullName = component.flattenToString()
        val shortName = component.flattenToShortString()

        try {
            val enabledServices = Settings.Secure.getString(
                context.contentResolver,
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            )
            if (!enabledServices.isNullOrBlank()) {
                val entries = enabledServices.split(':')
                if (entries.any { it.equals(fullName, ignoreCase = true) || it.equals(shortName, ignoreCase = true) }) {
                    return true
                }
            }
        } catch (_: Throwable) {
        }

        return try {
            val am = context.getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager
            val list = am?.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
                ?: emptyList()
            list.any {
                val svcInfo = it.resolveInfo?.serviceInfo
                svcInfo != null &&
                    svcInfo.packageName == context.packageName &&
                    svcInfo.name == AppBlockAccessibilityService::class.java.name
            }
        } catch (_: Throwable) {
            false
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

    private fun addSystemIntentPackages(pm: PackageManager, intent: Intent, target: MutableSet<String>) {
        try {
            val list = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.queryIntentActivities(intent, PackageManager.ResolveInfoFlags.of(0L))
            } else {
                @Suppress("DEPRECATION")
                pm.queryIntentActivities(intent, 0)
            }
            for (ri in list) {
                val appInfo = ri.activityInfo?.applicationInfo ?: continue
                val isSystem = (appInfo.flags and ApplicationInfo.FLAG_SYSTEM) != 0 ||
                    (appInfo.flags and ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0
                if (isSystem) {
                    target.add(appInfo.packageName)
                }
            }
        } catch (_: Throwable) {
        }
    }
}
