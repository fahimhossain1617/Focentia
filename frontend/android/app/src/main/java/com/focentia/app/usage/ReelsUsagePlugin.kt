package com.focentia.app.usage

import android.content.Intent
import android.provider.Settings
import com.focentia.app.BuildConfig
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.concurrent.Executors

/**
 * Capacitor plugin exposing Layer A (App Usage Time) and Layer B (Reels Counter) controls/stats.
 *
 * Strictly isolated from `FocentiaNativePlugin` and `FocentiaBlockerService`.
 */
@CapacitorPlugin(name = "ReelsUsage")
class ReelsUsagePlugin : Plugin() {

    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val store by lazy { UsageStore(context) }

    override fun handleOnDestroy() {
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
        val payload = JSObject().apply {
            put("usageAccessGranted", AppUsageReader.hasUsageAccessPermission(context))
            put(
                "accessibilityGranted",
                if (BuildConfig.REELS_COUNTER_ENABLED) {
                    AppUsageReader.isReelsAccessibilityEnabled(context)
                } else {
                    false
                }
            )
        }
        call.resolve(payload)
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
        call.resolve(JSObject(next.toJson().toString()))
    }

    @PluginMethod
    fun openUsageAccessSettings(call: PluginCall) {
        try {
            val intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            call.resolve(JSObject().put("opened", true))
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
        try {
            val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            call.resolve(JSObject().put("opened", true))
        } catch (err: Throwable) {
            call.reject("Could not open Accessibility Settings: ${err.message}")
        }
    }

    @PluginMethod
    fun getDailyUsage(call: PluginCall) {
        val days = call.getInt("days") ?: 7
        ioExecutor.execute {
            try {
                val records = AppUsageReader.loadDailyUsageRecords(context, store, days)
                val arr = JSArray()
                for (rec in records) {
                    arr.put(JSObject(rec.toJson().toString()))
                }
                val result = JSObject().apply {
                    put("days", arr)
                    put("usageAccessGranted", AppUsageReader.hasUsageAccessPermission(context))
                    put(
                        "accessibilityGranted",
                        if (BuildConfig.REELS_COUNTER_ENABLED) {
                            AppUsageReader.isReelsAccessibilityEnabled(context)
                        } else {
                            false
                        }
                    )
                }
                call.resolve(result)
            } catch (err: Throwable) {
                call.reject("Failed to read daily usage: ${err.message}")
            }
        }
    }

    @PluginMethod
    fun deleteAllData(call: PluginCall) {
        ioExecutor.execute {
            try {
                store.deleteAllDailyData()
                call.resolve(JSObject().put("deleted", true))
            } catch (err: Throwable) {
                call.reject("Failed to delete usage data: ${err.message}")
            }
        }
    }
}
