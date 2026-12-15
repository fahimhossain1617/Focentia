package com.focentia.app.usage

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import com.focentia.app.MainActivity
import com.focentia.app.notch.NotchService
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.concurrent.Executors

/**
 * Capacitor plugin for Social Time (`সোশ্যাল টাইম`).
 *
 * Uses ONLY Android Usage Access (`PACKAGE_USAGE_STATS`) via shared `SocialUsageEngine`.
 * Zero Accessibility service, zero reels fields, strictly isolated from `BlockerStore`.
 */
@CapacitorPlugin(name = "SocialTime")
class SocialTimePlugin : Plugin() {

    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val store by lazy { UsageStore(context) }

    private var waitingForUsageGrant = false
    private var grantWatchDeadlineElapsedMs = 0L

    private val usageListener = object : SocialUsageEngine.Listener {
        override fun onUsageUpdated(state: SocialUsageEngine.LiveTodayState, reason: String) {
            mainHandler.post {
                try {
                    val payload = JSObject().apply {
                        put("date", state.date)
                        if (state.activePlatform != null) put("activePlatform", state.activePlatform)
                        put("totalSocialTimeTodayMs", state.totalSocialTimeTodayMs)
                        put("totalOpensToday", state.totalOpensToday)
                        put("reason", reason)
                    }
                    notifyListeners("onUsageUpdate", payload)
                } catch (_: Throwable) {
                }
            }
        }
    }

    private val permissionGrantWatcher = object : Runnable {
        override fun run() {
            if (!waitingForUsageGrant) return
            if (SystemClock.elapsedRealtime() > grantWatchDeadlineElapsedMs) {
                cancelPermissionWatcher()
                return
            }
            if (AppUsageReader.hasUsageAccessPermission(context)) {
                cancelPermissionWatcher()
                bringAppToFront()
            } else {
                mainHandler.postDelayed(this, PERMISSION_WATCH_INTERVAL_MS)
            }
        }
    }

    override fun load() {
        super.load()
        SocialUsageEngine.addListener(usageListener)
    }

    override fun handleOnResume() {
        super.handleOnResume()
        cancelPermissionWatcher()
    }

    override fun handleOnDestroy() {
        cancelPermissionWatcher()
        SocialUsageEngine.removeListener(usageListener)
        mainHandler.removeCallbacksAndMessages(null)
        ioExecutor.shutdownNow()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun getPermissionStatus(call: PluginCall) {
        val usageGranted = AppUsageReader.hasUsageAccessPermission(context)
        call.resolve(JSObject().put("usageAccessGranted", usageGranted))
    }

    @PluginMethod
    fun getSettings(call: PluginCall) {
        val settings = store.loadSettings()
        call.resolve(JSObject(settings.toJson().toString()))
    }

    @PluginMethod
    fun setSettings(call: PluginCall) {
        val current = store.loadSettings()
        val enabled = call.getBoolean("enabled") ?: current.enabled
        val notchTips = call.getBoolean("notchTipsEnabled") ?: current.notchTipsEnabled
        val waterReminder = call.getBoolean("waterReminderEnabled") ?: current.waterReminderEnabled

        val platformsObj = call.getObject("platforms")
        val updatedPlatforms = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { key ->
            if (platformsObj != null && platformsObj.has(key)) {
                platformsObj.optBoolean(key, current.isPlatformEnabled(key))
            } else {
                current.isPlatformEnabled(key)
            }
        }

        val next = SocialTimeSettings(
            enabled = enabled,
            enabledPlatforms = updatedPlatforms,
            notchTipsEnabled = notchTips,
            waterReminderEnabled = waterReminder,
        )
        store.saveSettings(next)
        ioExecutor.execute {
            try {
                SocialUsageEngine.recomputeToday(context, "settings_changed")
            } catch (_: Throwable) {
            }
        }
        NotchService.instance?.refreshOverlay(previewMode = false)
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
                startPermissionWatcher()
            }
            call.resolve(JSObject().put("opened", opened))
        } catch (err: Throwable) {
            call.reject("Could not open Usage Access Settings: ${err.message}")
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
                val live = SocialUsageEngine.recomputeToday(context, "bridge_today")
                val usageGranted = AppUsageReader.hasUsageAccessPermission(context)
                val result = JSObject().apply {
                    put("day", JSObject(live.record.toJson(includeSessions = true).toString()))
                    put("usageAccessGranted", usageGranted)
                    if (live.activePlatform != null) {
                        put("activePlatform", live.activePlatform)
                        put("activeSessionElapsedMs", live.activeSessionElapsedMs)
                    }
                }
                call.resolve(result)
            } catch (err: Throwable) {
                call.reject("Failed to read today stats: ${err.message}")
            }
        }
    }

    @PluginMethod
    fun getDailyUsage(call: PluginCall) {
        val days = call.getInt("days") ?: 7
        ioExecutor.execute {
            try {
                val records = SocialUsageEngine.loadDailyUsage(context, days, "bridge_daily")
                val arr = JSArray()
                for (rec in records) {
                    arr.put(JSObject(rec.toJson(includeSessions = false).toString()))
                }
                val result = JSObject().apply {
                    put("days", arr)
                    put("usageAccessGranted", AppUsageReader.hasUsageAccessPermission(context))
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
                SocialUsageEngine.onDataCleared(context)
                call.resolve(JSObject().put("deleted", true))
            } catch (err: Throwable) {
                call.reject("Failed to delete usage data: ${err.message}")
            }
        }
    }

    private fun startPermissionWatcher() {
        cancelPermissionWatcher()
        waitingForUsageGrant = true
        grantWatchDeadlineElapsedMs = SystemClock.elapsedRealtime() + PERMISSION_WATCH_TIMEOUT_MS
        mainHandler.postDelayed(permissionGrantWatcher, PERMISSION_WATCH_INTERVAL_MS)
    }

    private fun cancelPermissionWatcher() {
        waitingForUsageGrant = false
        grantWatchDeadlineElapsedMs = 0L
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
