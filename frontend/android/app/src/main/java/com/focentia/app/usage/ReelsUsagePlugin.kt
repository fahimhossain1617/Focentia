package com.focentia.app.usage

import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import com.focentia.app.BuildConfig
import com.focentia.app.MainActivity
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.concurrent.Executors

/**
 * Capacitor plugin exposing Layer A (App Usage Time) and Layer B (Reels Counter) controls/stats,
 * live `onCounterUpdate` events, deep-linked permission settings, and bounded auto-return on grant.
 *
 * Strictly isolated from `FocentiaBlockerService` and `BlockerStore`.
 */
@CapacitorPlugin(name = "ReelsUsage")
class ReelsUsagePlugin : Plugin() {

    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val store by lazy { UsageStore(context) }

    private var pendingReturnTarget: String? = null // "usage_access" | "accessibility"
    private var pendingReturnDeadlineElapsedMs: Long = 0L

    private val liveListener = object : ReelsLiveState.Listener {
        override fun onCounterUpdate(
            date: String,
            platform: String?,
            reelsCount: Int,
            totalReelsToday: Int,
            reason: String,
        ) {
            mainHandler.post {
                try {
                    val payload = JSObject().apply {
                        put("date", date)
                        if (platform != null) put("platform", platform)
                        put("reelsCount", reelsCount)
                        put("totalReelsToday", totalReelsToday)
                        put("reason", reason)
                    }
                    notifyListeners("onCounterUpdate", payload)
                } catch (_: Throwable) {
                }
            }
        }
    }

    private val permissionGrantWatcher = object : Runnable {
        override fun run() {
            val target = pendingReturnTarget ?: return
            if (SystemClock.elapsedRealtime() > pendingReturnDeadlineElapsedMs) {
                cancelPermissionWatcher()
                return
            }
            val granted = when (target) {
                "usage_access" -> AppUsageReader.hasUsageAccessPermission(context)
                "accessibility" -> BuildConfig.REELS_COUNTER_ENABLED &&
                    AppUsageReader.isReelsAccessibilityEnabled(context)
                else -> false
            }
            if (granted) {
                if (target == "accessibility") {
                    store.syncAccessibilityObservedState(true)
                }
                cancelPermissionWatcher()
                bringAppToFront()
            } else {
                mainHandler.postDelayed(this, PERMISSION_WATCH_INTERVAL_MS)
            }
        }
    }

    override fun load() {
        super.load()
        ReelsLiveState.addListener(liveListener)
    }

    override fun handleOnResume() {
        super.handleOnResume()
        cancelPermissionWatcher()
        if (BuildConfig.REELS_COUNTER_ENABLED) {
            val granted = AppUsageReader.isReelsAccessibilityEnabled(context)
            if (granted) {
                store.syncAccessibilityObservedState(true)
            }
        }
    }

    override fun handleOnDestroy() {
        cancelPermissionWatcher()
        ReelsLiveState.removeListener(liveListener)
        mainHandler.removeCallbacksAndMessages(null)
        ioExecutor.shutdownNow()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun getCapability(call: PluginCall) {
        val supportObj = JSObject()
        for ((key, status) in SocialPlatformRegistry.PLATFORM_REELS_SUPPORT) {
            supportObj.put(key, status)
        }
        val payload = JSObject().apply {
            put("reelsCounterSupported", BuildConfig.REELS_COUNTER_ENABLED)
            put("usageStatsSupported", true)
            put("applicationId", context.packageName)
            put("platformSupport", supportObj)
        }
        call.resolve(payload)
    }

    @PluginMethod
    fun getPermissionStatus(call: PluginCall) {
        val usageGranted = AppUsageReader.hasUsageAccessPermission(context)
        val a11yGranted = BuildConfig.REELS_COUNTER_ENABLED &&
            AppUsageReader.isReelsAccessibilityEnabled(context)
        val disabledBySystem = BuildConfig.REELS_COUNTER_ENABLED &&
            store.isAccessibilityDisabledBySystem(a11yGranted)

        val payload = JSObject().apply {
            put("usageAccessGranted", usageGranted)
            put("accessibilityGranted", a11yGranted)
            put("accessibilityDisabledBySystem", disabledBySystem)
        }
        call.resolve(payload)
    }

    @PluginMethod
    fun isAccessibilityEnabled(call: PluginCall) {
        val enabled = BuildConfig.REELS_COUNTER_ENABLED &&
            AppUsageReader.isReelsAccessibilityEnabled(context)
        call.resolve(JSObject().put("enabled", enabled))
    }

    @PluginMethod
    fun getSettings(call: PluginCall) {
        val settings = store.loadSettings()
        call.resolve(JSObject(settings.toJson().toString()))
    }

    @PluginMethod
    fun setSettings(call: PluginCall) {
        val current = store.loadSettings()
        val usageEnabled = call.getBoolean("usageTrackingEnabled") ?: current.usageTrackingEnabled
        val reelsEnabled = if (BuildConfig.REELS_COUNTER_ENABLED) {
            call.getBoolean("reelsCounterEnabled") ?: current.reelsCounterEnabled
        } else {
            false
        }

        val platformsObj = call.getObject("platforms")
        val updatedPlatforms = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { key ->
            if (platformsObj != null && platformsObj.has(key)) {
                platformsObj.optBoolean(key, current.isPlatformEnabled(key))
            } else {
                current.isPlatformEnabled(key)
            }
        }

        val next = ReelsUsageSettings(
            usageTrackingEnabled = usageEnabled,
            reelsCounterEnabled = reelsEnabled,
            enabledPlatforms = updatedPlatforms,
        )
        store.saveSettings(next)
        if (!reelsEnabled) {
            ReelsLiveState.onReelsContextExited()
        }
        call.resolve(JSObject(next.toJson().toString()))
    }

    @PluginMethod
    fun openUsageAccessSettings(call: PluginCall) {
        val alreadyGranted = AppUsageReader.hasUsageAccessPermission(context)
        try {
            val intents = mutableListOf<Intent>()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                intents.add(
                    Intent(
                        Settings.ACTION_USAGE_ACCESS_SETTINGS,
                        Uri.parse("package:${context.packageName}"),
                    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
            }
            intents.add(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            intents.add(appDetailsIntent())

            var opened = false
            for (intent in intents) {
                try {
                    context.startActivity(intent)
                    opened = true
                    break
                } catch (_: Throwable) {
                }
            }
            if (opened && !alreadyGranted) {
                startPermissionWatcher("usage_access")
            }
            call.resolve(JSObject().put("opened", opened))
        } catch (err: Throwable) {
            call.reject("Could not open Usage Access Settings: ${err.message}")
        }
    }

    @PluginMethod
    fun openAccessibilitySettings(call: PluginCall) {
        if (!BuildConfig.REELS_COUNTER_ENABLED) {
            call.resolve(JSObject().put("opened", false).put("reason", "not_supported_in_flavor"))
            return
        }
        val alreadyGranted = AppUsageReader.isReelsAccessibilityEnabled(context)
        try {
            val componentName = ComponentName(
                context.packageName,
                "com.focentia.app.reels.ReelsCounterService",
            ).flattenToString()

            val deepLinkIntent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                putExtra(":settings:fragment_args_key", componentName)
                putExtra(
                    ":settings:show_fragment_args",
                    Bundle().apply { putString(":settings:fragment_args_key", componentName) },
                )
            }
            val fallbackIntent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }

            var opened = false
            for (intent in listOf(deepLinkIntent, fallbackIntent)) {
                try {
                    context.startActivity(intent)
                    opened = true
                    break
                } catch (_: Throwable) {
                }
            }
            if (opened && !alreadyGranted) {
                startPermissionWatcher("accessibility")
            }
            call.resolve(JSObject().put("opened", opened))
        } catch (err: Throwable) {
            call.reject("Could not open Accessibility Settings: ${err.message}")
        }
    }

    @PluginMethod
    fun openAppInfo(call: PluginCall) {
        try {
            context.startActivity(appDetailsIntent())
            call.resolve(JSObject().put("opened", true))
        } catch (err: Throwable) {
            call.reject("Could not open App Info: ${err.message}")
        }
    }

    @PluginMethod
    fun getTodayStats(call: PluginCall) {
        ioExecutor.execute {
            try {
                val records = AppUsageReader.loadDailyUsageRecords(context, store, 1)
                val today = records.lastOrNull() ?: DailyUsageRecord.empty("")
                ReelsLiveState.onStatsRefreshed(today, "today_stats")
                val usageGranted = AppUsageReader.hasUsageAccessPermission(context)
                val a11yGranted = BuildConfig.REELS_COUNTER_ENABLED &&
                    AppUsageReader.isReelsAccessibilityEnabled(context)
                val disabledBySystem = BuildConfig.REELS_COUNTER_ENABLED &&
                    store.isAccessibilityDisabledBySystem(a11yGranted)

                val result = JSObject().apply {
                    put("day", JSObject(today.toJson().toString()))
                    put("usageAccessGranted", usageGranted)
                    put("accessibilityGranted", a11yGranted)
                    put("accessibilityDisabledBySystem", disabledBySystem)
                }
                call.resolve(result)
            } catch (err: Throwable) {
                call.reject("Failed to read today stats: ${err.message}")
            }
        }
    }

    @PluginMethod
    fun getStats(call: PluginCall) {
        val range = call.getString("range") ?: "7d"
        val days = call.getInt("days") ?: if (range == "today") 1 else 7
        resolveDailyUsage(call, days)
    }

    @PluginMethod
    fun getDailyUsage(call: PluginCall) {
        val days = call.getInt("days") ?: 7
        resolveDailyUsage(call, days)
    }

    @PluginMethod
    fun deleteAllData(call: PluginCall) {
        ioExecutor.execute {
            try {
                store.deleteAllDailyData()
                ReelsLiveState.onDataCleared()
                call.resolve(JSObject().put("deleted", true))
            } catch (err: Throwable) {
                call.reject("Failed to delete usage data: ${err.message}")
            }
        }
    }

    private fun resolveDailyUsage(call: PluginCall, days: Int) {
        ioExecutor.execute {
            try {
                val records = AppUsageReader.loadDailyUsageRecords(context, store, days)
                records.lastOrNull()?.let { ReelsLiveState.onStatsRefreshed(it, "daily_usage") }
                val arr = JSArray()
                for (rec in records) {
                    arr.put(JSObject(rec.toJson().toString()))
                }
                val usageGranted = AppUsageReader.hasUsageAccessPermission(context)
                val a11yGranted = BuildConfig.REELS_COUNTER_ENABLED &&
                    AppUsageReader.isReelsAccessibilityEnabled(context)
                val disabledBySystem = BuildConfig.REELS_COUNTER_ENABLED &&
                    store.isAccessibilityDisabledBySystem(a11yGranted)

                val result = JSObject().apply {
                    put("days", arr)
                    put("usageAccessGranted", usageGranted)
                    put("accessibilityGranted", a11yGranted)
                    put("accessibilityDisabledBySystem", disabledBySystem)
                }
                call.resolve(result)
            } catch (err: Throwable) {
                call.reject("Failed to read daily usage: ${err.message}")
            }
        }
    }

    private fun startPermissionWatcher(target: String) {
        cancelPermissionWatcher()
        pendingReturnTarget = target
        pendingReturnDeadlineElapsedMs = SystemClock.elapsedRealtime() + PERMISSION_WATCH_TIMEOUT_MS
        mainHandler.postDelayed(permissionGrantWatcher, PERMISSION_WATCH_INTERVAL_MS)
    }

    private fun cancelPermissionWatcher() {
        pendingReturnTarget = null
        pendingReturnDeadlineElapsedMs = 0L
        mainHandler.removeCallbacks(permissionGrantWatcher)
    }

    private fun bringAppToFront() {
        try {
            val intent = Intent(context, MainActivity::class.java).apply {
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP or
                        Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                )
            }
            context.startActivity(intent)
        } catch (_: Throwable) {
        }
    }

    private fun appDetailsIntent(): Intent =
        Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:${context.packageName}"),
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    companion object {
        private const val PERMISSION_WATCH_INTERVAL_MS = 1_200L
        private const val PERMISSION_WATCH_TIMEOUT_MS = 90_000L
    }
}
