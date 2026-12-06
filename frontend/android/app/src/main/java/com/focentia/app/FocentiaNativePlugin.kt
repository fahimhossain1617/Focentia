package com.focentia.app

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import com.focentia.app.blocker.AppBlockAccessibilityService
import com.focentia.app.blocker.BlockAlarmScheduler
import com.focentia.app.blocker.BlockConfigCodec
import com.focentia.app.blocker.BlockEvaluator
import com.focentia.app.blocker.BlockRulesStore
import com.focentia.app.blocker.SystemAppFilter
import com.focentia.app.ota.OtaException
import com.focentia.app.ota.OtaInfo
import com.focentia.app.ota.OtaUpdateManager
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.util.TimeZone
import java.util.concurrent.Executors

/**
 * FocentiaNative
 *
 * Capacitor plugin providing native Distraction Blocker APIs alongside
 * future native productivity stubs.
 */
@CapacitorPlugin(
    name = "FocentiaNative",
    permissions = [
        Permission(
            alias = "notifications",
            strings = [Manifest.permission.POST_NOTIFICATIONS]
        )
    ]
)
class FocentiaNativePlugin : Plugin() {

    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val otaExecutor = Executors.newSingleThreadExecutor()
    private val store by lazy { BlockRulesStore(context) }

    private fun resolveStub(call: PluginCall) {
        val ret = JSObject()
        ret.put("implemented", false)
        call.resolve(ret)
    }

    override fun handleOnDestroy() {
        ioExecutor.shutdownNow()
        otaExecutor.shutdownNow()
        super.handleOnDestroy()
    }

    // =========================================================================
    // Existing stubs (preserved)
    // =========================================================================

    @PluginMethod
    fun startFocusMode(call: PluginCall) {
        resolveStub(call)
    }

    @PluginMethod
    fun stopFocusMode(call: PluginCall) {
        resolveStub(call)
    }

    @PluginMethod
    fun enableDoNotDisturb(call: PluginCall) {
        resolveStub(call)
    }

    @PluginMethod
    fun disableDoNotDisturb(call: PluginCall) {
        resolveStub(call)
    }

    @PluginMethod
    fun getForegroundApp(call: PluginCall) {
        val ret = JSObject()
        ret.put("implemented", false)
        ret.put("packageName", JSObject.NULL)
        call.resolve(ret)
    }

    @PluginMethod
    fun showOverlay(call: PluginCall) {
        resolveStub(call)
    }

    @PluginMethod
    fun hideOverlay(call: PluginCall) {
        resolveStub(call)
    }

    @PluginMethod
    fun startReelsCounter(call: PluginCall) {
        resolveStub(call)
    }

    @PluginMethod
    fun stopReelsCounter(call: PluginCall) {
        resolveStub(call)
    }

    @PluginMethod
    fun getReelsCount(call: PluginCall) {
        val ret = JSObject()
        ret.put("implemented", false)
        ret.put("count", 0)
        call.resolve(ret)
    }

    @PluginMethod
    override fun checkPermissions(call: PluginCall) {
        val ret = JSObject()
        ret.put("implemented", false)
        ret.put("usageStats", false)
        ret.put("overlay", false)
        ret.put("dnd", false)
        ret.put("accessibility", false)
        ret.put("notifications", false)
        ret.put("microphone", false)
        call.resolve(ret)
    }

    @PluginMethod
    fun openPermissionSettings(call: PluginCall) {
        resolveStub(call)
    }

    // =========================================================================
    // Distraction Blocker Plugin API
    // =========================================================================

    @PluginMethod
    fun getInstalledApps(call: PluginCall) {
        val includeIcons = call.getBoolean("includeIcons", false) ?: false
        ioExecutor.execute {
            try {
                val entries = SystemAppFilter.getLaunchableUserApps(context, includeIcons)
                val arr = JSArray()
                for (entry in entries) {
                    val item = JSObject().apply {
                        put("packageName", entry.packageName)
                        put("label", entry.label)
                        if (entry.iconBase64 != null) {
                            put("iconBase64", entry.iconBase64)
                        }
                    }
                    arr.put(item)
                }
                val ret = JSObject().apply {
                    put("apps", arr)
                }
                call.resolve(ret)
            } catch (err: Throwable) {
                call.reject("ERR_GET_INSTALLED_APPS", err.message ?: "Failed to query apps")
            }
        }
    }

    @PluginMethod
    fun getAppIcon(call: PluginCall) {
        val pkg = call.getString("packageName")?.trim().orEmpty()
        if (pkg.isEmpty()) {
            call.reject("ERR_INVALID_PACKAGE", "packageName is required")
            return
        }
        ioExecutor.execute {
            try {
                val icon = SystemAppFilter.encodeAppIconBase64(context.packageManager, pkg)
                val ret = JSObject().apply {
                    put("iconBase64", icon ?: JSObject.NULL)
                }
                call.resolve(ret)
            } catch (_: Throwable) {
                val ret = JSObject().apply {
                    put("iconBase64", JSObject.NULL)
                }
                call.resolve(ret)
            }
        }
    }

    @PluginMethod
    fun saveBlockConfig(call: PluginCall) {
        val configObj = call.getObject("config")
        if (configObj == null) {
            call.reject("ERR_INVALID_CONFIG", "Missing config object")
            return
        }
        try {
            val cfg = BlockConfigCodec.fromJson(configObj)
            store.saveConfig(cfg)
            BlockAlarmScheduler.reconcile(context)
            if (BlockEvaluator.isAnyRuleArmed(cfg, System.currentTimeMillis())) {
                activity?.runOnUiThread {
                    AppBlockAccessibilityService.instance?.evaluateCurrentForegroundNow()
                }
            }
            call.resolve(JSObject().put("saved", true))
        } catch (err: Throwable) {
            call.reject("ERR_SAVE_BLOCK_CONFIG", err.message ?: "Failed to save block config")
        }
    }

    @PluginMethod
    fun getBlockState(call: PluginCall) {
        try {
            val now = System.currentTimeMillis()
            store.purgeExpired(now)
            val cfg = store.loadConfig(now)
            val passes = store.loadPasses(now)
            val sessionActive = BlockEvaluator.isSessionActive(cfg, now)
            val schedulesActiveNow = BlockEvaluator.isAnyScheduleActive(cfg, now, TimeZone.getDefault())
            val armed = BlockEvaluator.isAnyRuleArmed(cfg, now)

            val passesObj = JSObject()
            for ((pkg, exp) in passes) {
                passesObj.put(pkg, exp)
            }

            val ret = JSObject().apply {
                put("armed", armed)
                put("sessionActive", sessionActive)
                put("sessionEndsAtEpochMs", cfg.session.endsAtEpochMs ?: JSObject.NULL)
                put("sessionMode", cfg.session.mode)
                put("sessionStartedAtEpochMs", cfg.session.startedAtEpochMs ?: JSObject.NULL)
                put("schedulesActiveNow", schedulesActiveNow)
                put("passes", passesObj)
                put(
                    "serviceConnected",
                    AppBlockAccessibilityService.instance != null ||
                        (store.isServiceConnected() && SystemAppFilter.isAccessibilityServiceEnabled(context))
                )
            }
            call.resolve(ret)
        } catch (err: Throwable) {
            call.reject("ERR_GET_BLOCK_STATE", err.message ?: "Failed to read block state")
        }
    }

    @PluginMethod
    fun startSession(call: PluginCall) {
        try {
            val mode = call.getString("mode") ?: "countdown"
            val endsAtRaw = call.data.opt("endsAtEpochMs")
            val endsAtEpochMs: Long? = when (endsAtRaw) {
                is Number -> endsAtRaw.toLong()
                else -> null
            }
            store.startSession(endsAtEpochMs = endsAtEpochMs, mode = mode)
            BlockAlarmScheduler.reconcile(context)
            activity?.runOnUiThread {
                AppBlockAccessibilityService.instance?.evaluateCurrentForegroundNow()
            }
            call.resolve(JSObject().put("started", true))
        } catch (err: Throwable) {
            call.reject("ERR_START_SESSION", err.message ?: "Failed to start block session")
        }
    }

    @PluginMethod
    fun endSession(call: PluginCall) {
        try {
            store.endSession()
            BlockAlarmScheduler.reconcile(context)
            call.resolve(JSObject().put("ended", true))
        } catch (err: Throwable) {
            call.reject("ERR_END_SESSION", err.message ?: "Failed to end block session")
        }
    }

    @PluginMethod
    fun getBlockPermissionStatus(call: PluginCall) {
        try {
            val accessibility = SystemAppFilter.isAccessibilityServiceEnabled(context)
            val overlay = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Settings.canDrawOverlays(context)
            } else {
                true
            }
            val notifications = NotificationManagerCompat.from(context).areNotificationsEnabled()
            val batteryIgnored = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
                pm?.isIgnoringBatteryOptimizations(context.packageName) == true
            } else {
                true
            }
            val restrictedNeeded = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !accessibility

            val ret = JSObject().apply {
                put("accessibility", accessibility)
                put("overlay", overlay)
                put("notifications", notifications)
                put("batteryOptimizationIgnored", batteryIgnored)
                put("restrictedSettingsLikelyNeeded", restrictedNeeded)
                put("manufacturer", Build.MANUFACTURER ?: "")
                put("sdkInt", Build.VERSION.SDK_INT)
            }
            call.resolve(ret)
        } catch (err: Throwable) {
            call.reject("ERR_PERMISSION_STATUS", err.message ?: "Failed to check permissions")
        }
    }

    @PluginMethod
    fun openAccessibilitySettings(call: PluginCall) {
        val opened = launchFirstAvailableIntent(
            listOf(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        )
        call.resolve(JSObject().put("opened", opened))
    }

    @PluginMethod
    fun openOverlaySettings(call: PluginCall) {
        val intents = mutableListOf<Intent>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            intents.add(
                Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:${context.packageName}")
                )
            )
        }
        intents.add(appDetailsIntent())
        call.resolve(JSObject().put("opened", launchFirstAvailableIntent(intents)))
    }

    @PluginMethod
    fun openAppDetailsSettings(call: PluginCall) {
        val opened = launchFirstAvailableIntent(listOf(appDetailsIntent()))
        call.resolve(JSObject().put("opened", opened))
    }

    @PluginMethod
    fun openBatterySettings(call: PluginCall) {
        val preferOemAutostart = call.getBoolean("oemAutostart", false) ?: false
        val intents = mutableListOf<Intent>()

        if (preferOemAutostart) {
            intents.addAll(buildOemAutostartIntents())
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            intents.add(
                Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:${context.packageName}")
                )
            )
            intents.add(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
        }
        intents.add(appDetailsIntent())

        call.resolve(JSObject().put("opened", launchFirstAvailableIntent(intents)))
    }

    @PluginMethod
    fun requestNotificationPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            val granted = NotificationManagerCompat.from(context).areNotificationsEnabled()
            call.resolve(JSObject().put("granted", granted))
            return
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        requestPermissionForAlias("notifications", call, "notificationsPermissionCallback")
    }

    @PermissionCallback
    private fun notificationsPermissionCallback(call: PluginCall) {
        val granted = getPermissionState("notifications") == PermissionState.GRANTED ||
            NotificationManagerCompat.from(context).areNotificationsEnabled()
        call.resolve(JSObject().put("granted", granted))
    }

    private fun appDetailsIntent(): Intent =
        Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:${context.packageName}")
        )

    private fun buildOemAutostartIntents(): List<Intent> {
        val brand = (Build.MANUFACTURER ?: "").lowercase()
        val list = mutableListOf<Intent>()
        if (brand.contains("xiaomi") || brand.contains("redmi") || brand.contains("poco")) {
            list.add(
                Intent().setComponent(
                    ComponentName(
                        "com.miui.securitycenter",
                        "com.miui.permcenter.autostart.AutoStartManagementActivity"
                    )
                )
            )
        }
        if (brand.contains("oppo") || brand.contains("realme")) {
            list.add(
                Intent().setComponent(
                    ComponentName(
                        "com.coloros.safecenter",
                        "com.coloros.safecenter.permission.startup.StartupAppListActivity"
                    )
                )
            )
            list.add(
                Intent().setComponent(
                    ComponentName(
                        "com.oplus.safecenter",
                        "com.oplus.safecenter.permission.startup.StartupAppListActivity"
                    )
                )
            )
        }
        if (brand.contains("vivo")) {
            list.add(
                Intent().setComponent(
                    ComponentName(
                        "com.iqoo.secure",
                        "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"
                    )
                )
            )
            list.add(
                Intent().setComponent(
                    ComponentName(
                        "com.vivo.permissionmanager",
                        "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"
                    )
                )
            )
        }
        if (brand.contains("infinix") || brand.contains("tecno") || brand.contains("itel")) {
            list.add(
                Intent().setComponent(
                    ComponentName(
                        "com.transsion.phonemaster",
                        "com.cyin.himgr.autostart.AutoStartActivity"
                    )
                )
            )
        }
        if (brand.contains("samsung")) {
            list.add(
                Intent().setComponent(
                    ComponentName(
                        "com.samsung.android.lool",
                        "com.samsung.android.sm.ui.battery.BatteryActivity"
                    )
                )
            )
        }
        return list
    }

    private fun launchFirstAvailableIntent(intents: List<Intent>): Boolean {
        val host = activity ?: context
        for (intent in intents) {
            try {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                if (intent.resolveActivity(context.packageManager) != null) {
                    host.startActivity(intent)
                    return true
                }
            } catch (_: Throwable) {
            }
        }
        return false
    }

    // =========================================================================
    // In-App OTA Update Engine
    // =========================================================================

    private fun otaInfoToJs(info: OtaInfo): JSObject = JSObject().apply {
        put("activeVersion", info.activeVersion)
        put("activeBuildNumber", info.activeBuildNumber)
        put("activePath", info.activePath)
        put("previousVersion", info.previousVersion)
        put("previousBuildNumber", info.previousBuildNumber)
        put("nativeVersion", info.nativeVersion)
        put("nativeBuildNumber", info.nativeBuildNumber)
        put("pendingValidation", info.pendingValidation)
        put("justUpdatedVersion", info.justUpdatedVersion)
        put("rolledBackVersion", info.rolledBackVersion)
    }

    @PluginMethod
    fun getOtaInfo(call: PluginCall) {
        try {
            call.resolve(otaInfoToJs(OtaUpdateManager.getOtaInfo(context)))
        } catch (err: Throwable) {
            call.reject("ERR_OTA_INFO", err.message ?: "Failed to read OTA info")
        }
    }

    @PluginMethod
    fun fetchOtaManifest(call: PluginCall) {
        val url = call.getString("url")?.trim().orEmpty()
        if (url.isEmpty()) {
            call.reject("INVALID_URL", "Manifest URL is required")
            return
        }
        val ifNoneMatch = call.getString("ifNoneMatch")?.trim()
        otaExecutor.execute {
            try {
                val res = OtaUpdateManager.fetchManifest(url, ifNoneMatch)
                call.resolve(
                    JSObject().apply {
                        put("status", res.status)
                        put("body", res.body)
                        put("rateLimited", res.rateLimited)
                        put("etag", res.etag)
                    }
                )
            } catch (err: Throwable) {
                val code = (err as? OtaException)?.code ?: "NETWORK_ERROR"
                call.reject(code, err.message ?: "Failed to fetch OTA manifest")
            }
        }
    }

    @PluginMethod
    fun downloadAndStageOta(call: PluginCall) {
        val bundleUrl = call.getString("bundleUrl")?.trim().orEmpty()
        val sha256 = call.getString("sha256")?.trim().orEmpty()
        val version = call.getString("version")?.trim().orEmpty()
        val buildNumber = call.getInt("buildNumber") ?: 0
        val sizeBytes = (call.data.opt("sizeBytes") as? Number)?.toLong() ?: 0L

        if (bundleUrl.isEmpty() || sha256.isEmpty() || version.isEmpty()) {
            call.reject("INVALID_ARGS", "bundleUrl, sha256, and version are required")
            return
        }

        otaExecutor.execute {
            try {
                val stagedPath = OtaUpdateManager.downloadVerifyAndStage(
                    context = context,
                    bundleUrl = bundleUrl,
                    expectedSha256 = sha256,
                    version = version,
                    buildNumber = buildNumber,
                    expectedSizeBytes = sizeBytes,
                ) { evt ->
                    val payload = JSObject().apply {
                        put("phase", evt.phase)
                        put("percent", evt.percent)
                        put("receivedBytes", evt.receivedBytes)
                        put("totalBytes", evt.totalBytes)
                    }
                    notifyListeners("otaProgress", payload)
                }
                val ret = otaInfoToJs(OtaUpdateManager.getOtaInfo(context)).apply {
                    put("staged", true)
                    put("stagedPath", stagedPath)
                }
                call.resolve(ret)
            } catch (err: Throwable) {
                val code = (err as? OtaException)?.code ?: "DOWNLOAD_FAILED"
                call.reject(code, err.message ?: "OTA download failed")
            }
        }
    }

    @PluginMethod
    fun applyOtaBundle(call: PluginCall) {
        try {
            val applied = OtaUpdateManager.applyStagedBundle(context, bridge)
            call.resolve(JSObject().put("applied", applied))
        } catch (err: Throwable) {
            call.reject("ERR_APPLY_OTA", err.message ?: "Failed to apply OTA bundle")
        }
    }

    @PluginMethod
    fun notifyAppReady(call: PluginCall) {
        try {
            val info = OtaUpdateManager.notifyAppReady(context)
            call.resolve(otaInfoToJs(info))
        } catch (err: Throwable) {
            call.reject("ERR_NOTIFY_READY", err.message ?: "Failed to acknowledge bundle")
        }
    }

    @PluginMethod
    fun rollbackOtaBundle(call: PluginCall) {
        try {
            val info = OtaUpdateManager.rollbackLive(context, bridge)
            call.resolve(otaInfoToJs(info))
        } catch (err: Throwable) {
            call.reject("ERR_ROLLBACK", err.message ?: "Failed to rollback OTA bundle")
        }
    }
}
