package com.focentia.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.WindowManager
import androidx.activity.result.ActivityResult
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.widget.Toast
import android.content.pm.PackageManager
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import com.focentia.app.blocker.BlockerEventBridge
import com.focentia.app.blocker.BlockerJsonCodec
import com.focentia.app.blocker.BlockerStore
import com.focentia.app.blocker.FocusNotificationHelper
import com.focentia.app.blocker.InstalledAppsProvider
import com.focentia.app.notch.NotchJobManager
import com.focentia.app.notch.NotchService
import com.focentia.app.usage.SocialUsageEngine
import com.focentia.app.ota.ApkUpdateInstaller
import com.focentia.app.ota.OtaException
import com.focentia.app.ota.OtaInfo
import com.focentia.app.ota.OtaUpdateManager
import com.focentia.app.studypages.StudyPdfHelper
import com.focentia.app.studypages.StudyPrintHelper
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.io.File
import java.io.FileInputStream
import java.util.concurrent.Executors

/**
 * FocentiaNative
 *
 * Capacitor plugin providing native Distraction Blocker APIs and In-App OTA updates.
 */
@CapacitorPlugin(
    name = "FocentiaNative",
    permissions = [
        Permission(
            alias = "notifications",
            strings = [Manifest.permission.POST_NOTIFICATIONS]
        ),
        Permission(
            alias = "microphone",
            strings = [Manifest.permission.RECORD_AUDIO]
        )
    ]
)
class FocentiaNativePlugin : Plugin() {

    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val otaExecutor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val pluginScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val store by lazy { BlockerStore(context) }
    @Volatile
    private var pendingStudyPdfPath: String? = null
    private var activePermissionToast: Toast? = null

    private fun showPermissionToast(message: String) {
        mainHandler.post {
            try {
                activePermissionToast?.cancel()
                val toast = Toast.makeText(context.applicationContext, message, Toast.LENGTH_LONG)
                activePermissionToast = toast
                toast.show()
            } catch (_: Throwable) {
            }
        }
    }

    override fun load() {
        super.load()
        BlockerEventBridge.setListener(object : BlockerEventBridge.Listener {
            override fun onBlockerStateChanged() {
                mainHandler.post {
                    try {
                        notifyListeners("blockerStateChanged", buildBlockerStatePayload())
                    } catch (_: Throwable) {
                    }
                }
            }

            override fun onFocusEndedFromBlockScreen() {
                mainHandler.post {
                    try {
                        notifyListeners("focusEndedFromBlockScreen", JSObject())
                    } catch (_: Throwable) {
                    }
                }
            }

            override fun onPermissionChanged() {
                mainHandler.post {
                    try {
                        notifyListeners("permissionChanged", buildPermissionStatusPayload())
                    } catch (_: Throwable) {
                    }
                }
            }
        })
        FocentiaBlockerService.syncServiceState(context)
        // Privacy: sweep any stale temporary print folders on app start
        ioExecutor.execute { StudyPrintHelper.sweepStalePrintFolders(context) }
    }

    override fun handleOnResume() {
        super.handleOnResume()
        try {
            // Check expiry on resume & notify JS of live permission/focus state
            val cfg = store.loadConfig()
            val focus = store.loadFocusState()
            FocusNotificationHelper.sync(context, cfg, focus)
            FocentiaBlockerService.syncServiceState(context)
            if (ApkUpdateInstaller.resumePendingInstallIfPermitted(context)) {
                notifyListeners("apkInstallerLaunched", JSObject().put("launched", true))
            }
            notifyListeners("permissionChanged", buildPermissionStatusPayload())
            notifyListeners("blockerStateChanged", buildBlockerStatePayload())
        } catch (_: Throwable) {
        }
    }

    override fun handleOnDestroy() {
        BlockerEventBridge.setListener(null)
        mainHandler.removeCallbacksAndMessages(null)
        pluginScope.cancel()
        ioExecutor.shutdownNow()
        otaExecutor.shutdownNow()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun setSystemBarsBackgroundColor(call: PluginCall) {
        val hex = call.getString("color")?.trim().orEmpty()
        val hostActivity = activity
        if (hex.isEmpty() || hostActivity == null) {
            call.resolve(JSObject().put("applied", false))
            return
        }
        mainHandler.post {
            try {
                hostActivity.window?.decorView?.setBackgroundColor(Color.parseColor(hex))
                call.resolve(JSObject().put("applied", true))
            } catch (_: Throwable) {
                call.resolve(JSObject().put("applied", false))
            }
        }
    }

    @PluginMethod
    fun setAppTheme(call: PluginCall) {
        val raw = call.getString("theme")?.trim()?.lowercase().orEmpty()
        val theme = if (raw == "dark") "dark" else "light"
        val isDark = theme == "dark"
        val bgColor = if (isDark) MainActivity.COLOR_DARK_BG else MainActivity.COLOR_LIGHT_BG
        try {
            context.getSharedPreferences(MainActivity.APP_THEME_PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(MainActivity.APP_THEME_KEY, theme)
                .apply()
        } catch (_: Throwable) {
        }
        mainHandler.post {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val uiModeManager = context.getSystemService(Context.UI_MODE_SERVICE) as? android.app.UiModeManager
                    uiModeManager?.setApplicationNightMode(
                        if (isDark) android.app.UiModeManager.MODE_NIGHT_YES else android.app.UiModeManager.MODE_NIGHT_NO
                    )
                }
                activity?.window?.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(bgColor))
                activity?.window?.decorView?.setBackgroundColor(bgColor)
                activity?.window?.navigationBarColor = bgColor
                bridge?.webView?.setBackgroundColor(bgColor)
                (bridge?.webView?.parent as? android.view.View)?.setBackgroundColor(bgColor)
                call.resolve(JSObject().put("applied", true))
            } catch (_: Throwable) {
                call.resolve(JSObject().put("applied", false))
            }
        }
    }

    @PluginMethod
    fun setSoftInputMode(call: PluginCall) {
        val mode = call.getString("mode")?.trim()?.lowercase().orEmpty()
        val hostActivity = activity
        if (hostActivity == null) {
            call.resolve(JSObject().put("applied", false))
            return
        }
        val flag = when (mode) {
            "adjustnothing", "nothing" -> WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING
            else -> WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
        }
        mainHandler.post {
            try {
                hostActivity.window?.setSoftInputMode(flag)
                call.resolve(JSObject().put("applied", true))
            } catch (_: Throwable) {
                call.resolve(JSObject().put("applied", false))
            }
        }
    }

    @PluginMethod
    fun copyToClipboard(call: PluginCall) {
        val text = call.getString("text")
        if (text == null) {
            call.resolve(JSObject().put("copied", false))
            return
        }
        mainHandler.post {
            try {
                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("Focentia", text))
                    call.resolve(JSObject().put("copied", true))
                } else {
                    call.resolve(JSObject().put("copied", false))
                }
            } catch (_: Throwable) {
                call.resolve(JSObject().put("copied", false))
            }
        }
    }

    // =========================================================================
    // Native Google Sign-In (Android Credential Manager)
    // =========================================================================

    @PluginMethod
    fun signInWithGoogleNative(call: PluginCall) {
        var serverClientId = call.getString("serverClientId")?.trim().orEmpty()
        if (serverClientId.isEmpty()) {
            val resId = context.resources.getIdentifier("google_web_client_id", "string", context.packageName)
            if (resId != 0) {
                serverClientId = try {
                    context.getString(resId).trim()
                } catch (_: Throwable) {
                    ""
                }
            }
        }
        val hashedNonce = call.getString("hashedNonce")?.trim()

        if (serverClientId.isEmpty()) {
            call.reject("Google Web Client ID is required", "MISSING_CLIENT_ID")
            return
        }

        val hostActivity = activity
        if (hostActivity == null) {
            call.reject("Active Android activity is required for Google Sign-In", "NO_ACTIVITY")
            return
        }

        val googleIdOptionBuilder = GetGoogleIdOption.Builder()
            .setFilterByAuthorizedAccounts(false)
            .setServerClientId(serverClientId)
            .setAutoSelectEnabled(false)

        if (!hashedNonce.isNullOrEmpty()) {
            googleIdOptionBuilder.setNonce(hashedNonce)
        }

        val request = GetCredentialRequest.Builder()
            .addCredentialOption(googleIdOptionBuilder.build())
            .build()

        val credentialManager = CredentialManager.create(hostActivity)

        pluginScope.launch {
            try {
                val result = credentialManager.getCredential(
                    request = request,
                    context = hostActivity
                )
                val credential = result.credential
                if (credential is CustomCredential &&
                    credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                ) {
                    val googleIdTokenCredential = GoogleIdTokenCredential.createFrom(credential.data)
                    call.resolve(
                        JSObject().apply {
                            put("cancelled", false)
                            put("idToken", googleIdTokenCredential.idToken)
                            put("email", googleIdTokenCredential.id)
                            put("displayName", googleIdTokenCredential.displayName ?: "")
                            put("profilePictureUri", googleIdTokenCredential.profilePictureUri?.toString() ?: "")
                        }
                    )
                } else {
                    call.reject("Unexpected credential type returned", "UNEXPECTED_CREDENTIAL")
                }
            } catch (_: GetCredentialCancellationException) {
                call.resolve(JSObject().put("cancelled", true))
            } catch (_: NoCredentialException) {
                call.reject(
                    "No Google account found on this device. Please add a Google account in Android Settings.",
                    "NO_CREDENTIAL"
                )
            } catch (err: GetCredentialException) {
                call.reject(err.message ?: "Google Sign-In failed", "GOOGLE_SIGNIN_FAILED")
            } catch (err: Throwable) {
                call.reject(err.message ?: "Unexpected Google Sign-In error", "GOOGLE_SIGNIN_ERROR")
            }
        }
    }

    // =========================================================================
    // Distraction Blocker Plugin API
    // =========================================================================

    @PluginMethod
    fun setActiveOwner(call: PluginCall) {
        try {
            val ownerId = call.getString("ownerId")
            val prevOwner = NativeOwnerScope.getActiveOwnerId(context)
            val nextOwner = NativeOwnerScope.sanitizeOwnerId(ownerId)
            NativeOwnerScope.setActiveOwnerId(context, ownerId)
            if (prevOwner != nextOwner) {
                NotchJobManager.cancelAllForOwnerSwitch(context)
                SocialUsageEngine.onDataCleared(context)
                FocusNotificationHelper.cancel(context)
                FocusNotificationHelper.cancelTempPassWarning(context)
                try {
                    File(context.cacheDir, "study-pages").deleteRecursively()
                } catch (_: Throwable) {
                }
                mainHandler.post {
                    try {
                        NotchService.instance?.refreshOverlay(previewMode = false)
                    } catch (_: Throwable) {
                    }
                }
            }
            call.resolve(JSObject().put("ownerId", nextOwner))
        } catch (err: Throwable) {
            call.reject("ERR_SET_ACTIVE_OWNER", err.message ?: "Failed to set active owner")
        }
    }

    @PluginMethod
    fun clearUserData(call: PluginCall) {
        try {
            NotchJobManager.cancelAllForOwnerSwitch(context)
            store.clearUserData()
            FocusNotificationHelper.cancel(context)
            FocusNotificationHelper.cancelTempPassWarning(context)
            try {
                context.stopService(Intent(context, FocentiaBlockerService::class.java))
            } catch (_: Throwable) {
            }
            try {
                File(context.cacheDir, "study-pages").deleteRecursively()
            } catch (_: Throwable) {
            }
            call.resolve(JSObject().put("cleared", true))
        } catch (err: Throwable) {
            call.reject("ERR_CLEAR_USER_DATA", err.message ?: "Failed to clear native user data")
        }
    }

    @PluginMethod
    fun getPermissionStatus(call: PluginCall) {
        try {
            call.resolve(buildPermissionStatusPayload())
        } catch (err: Throwable) {
            call.reject("ERR_PERMISSION_STATUS", err.message ?: "Failed to read permissions")
        }
    }

    @PluginMethod
    fun openUsageAccessSettings(call: PluginCall) {
        try {
            val intents = mutableListOf<Intent>()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                intents.add(
                    Intent(
                        Settings.ACTION_USAGE_ACCESS_SETTINGS,
                        Uri.parse("package:${context.packageName}")
                    )
                )
            }
            intents.add(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))
            intents.add(appDetailsIntent())

            val opened = launchFirstAvailableIntent(intents)
            if (opened) {
                val isBn = store.loadConfig().language == "bn"
                showPermissionToast(
                    if (isBn) "Focentia খুঁজে Usage Access চালু করো" else "Find Focentia and allow Usage Access"
                )
            }
            call.resolve(JSObject().put("opened", opened))
        } catch (err: Throwable) {
            call.reject("ERR_OPEN_USAGE_ACCESS", err.message ?: "Failed to open usage access settings")
        }
    }

    @PluginMethod
    fun openOverlaySettings(call: PluginCall) {
        try {
            val intents = mutableListOf<Intent>()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                intents.add(
                    Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:${context.packageName}")
                    )
                )
                intents.add(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION))
            }
            intents.add(appDetailsIntent())

            val opened = launchFirstAvailableIntent(intents)
            if (opened) {
                val isBn = store.loadConfig().language == "bn"
                showPermissionToast(
                    if (isBn) "Focentia খুঁজে অন্য অ্যাপের উপরে দেখার অনুমতি দাও" else "Find Focentia and allow Display over other apps"
                )
            }
            call.resolve(JSObject().put("opened", opened))
        } catch (err: Throwable) {
            call.reject("ERR_OPEN_OVERLAY", err.message ?: "Failed to open overlay settings")
        }
    }

    @PluginMethod
    fun openAppInfo(call: PluginCall) {
        try {
            val opened = launchFirstAvailableIntent(listOf(appDetailsIntent()))
            call.resolve(JSObject().put("opened", opened))
        } catch (err: Throwable) {
            call.reject("ERR_OPEN_APP_INFO", err.message ?: "Failed to open app info")
        }
    }

    @PluginMethod
    fun openInstallUnknownAppsSettings(call: PluginCall) {
        try {
            val intents = mutableListOf<Intent>()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intents.add(
                    Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:${context.packageName}")
                    )
                )
            }
            intents.add(appDetailsIntent())
            val opened = launchFirstAvailableIntent(intents)
            call.resolve(JSObject().put("opened", opened))
        } catch (err: Throwable) {
            call.reject("ERR_OPEN_INSTALL_UNKNOWN_APPS", err.message ?: "Failed to open install unknown apps settings")
        }
    }

    @SuppressLint("BatteryLife")
    @PluginMethod
    fun requestIgnoreBatteryOptimizations(call: PluginCall) {
        try {
            val intents = mutableListOf<Intent>()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
                val alreadyIgnored = pm?.isIgnoringBatteryOptimizations(context.packageName) == true
                if (!alreadyIgnored) {
                    intents.add(
                        Intent(
                            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                            Uri.parse("package:${context.packageName}")
                        )
                    )
                }
                intents.add(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            }
            intents.add(appDetailsIntent())
            val opened = launchFirstAvailableIntent(intents)
            call.resolve(JSObject().put("opened", opened))
        } catch (err: Throwable) {
            call.reject("ERR_BATTERY_OPT", err.message ?: "Failed to open battery optimization settings")
        }
    }

    @PluginMethod
    fun openOemBatterySettings(call: PluginCall) {
        try {
            val intents = mutableListOf<Intent>()
            intents.addAll(buildOemAutostartIntents())
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                intents.add(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            }
            intents.add(appDetailsIntent())
            val opened = launchFirstAvailableIntent(intents)
            call.resolve(JSObject().put("opened", opened))
        } catch (err: Throwable) {
            call.reject("ERR_OEM_BATTERY", err.message ?: "Failed to open OEM battery settings")
        }
    }

    @PluginMethod
    fun requestNotificationPermission(call: PluginCall) {
        try {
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
        } catch (err: Throwable) {
            call.reject("ERR_NOTIFICATION_PERM", err.message ?: "Failed to request notification permission")
        }
    }

    @PermissionCallback
    private fun notificationsPermissionCallback(call: PluginCall) {
        val granted = getPermissionState("notifications") == PermissionState.GRANTED ||
            NotificationManagerCompat.from(context).areNotificationsEnabled()
        notifyListeners("permissionChanged", buildPermissionStatusPayload())
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun requestMicrophonePermission(call: PluginCall) {
        try {
            val grantedNow = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.RECORD_AUDIO
            ) == PackageManager.PERMISSION_GRANTED
            if (grantedNow) {
                notifyListeners("permissionChanged", buildPermissionStatusPayload())
                call.resolve(JSObject().put("granted", true).put("permanentlyDenied", false))
                return
            }
            requestPermissionForAlias("microphone", call, "microphonePermissionCallback")
        } catch (err: Throwable) {
            call.reject("ERR_MICROPHONE_PERM", err.message ?: "Failed to request microphone permission")
        }
    }

    @PermissionCallback
    private fun microphonePermissionCallback(call: PluginCall) {
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        val permanentlyDenied = !granted && activity?.let {
            !ActivityCompat.shouldShowRequestPermissionRationale(it, Manifest.permission.RECORD_AUDIO)
        } == true
        notifyListeners("permissionChanged", buildPermissionStatusPayload())
        call.resolve(
            JSObject()
                .put("granted", granted)
                .put("permanentlyDenied", permanentlyDenied)
        )
    }

    @PluginMethod
    fun getInstalledApps(call: PluginCall) {
        val includeIcons = call.getBoolean("includeIcons", true) ?: true
        ioExecutor.execute {
            try {
                val apps = InstalledAppsProvider.getLaunchableApps(context, includeIcons)
                val arr = JSArray()
                for (app in apps) {
                    arr.put(
                        JSObject().apply {
                            put("packageName", app.packageName)
                            put("label", app.label)
                            put("iconBase64", app.iconBase64)
                            put("category", app.category)
                        }
                    )
                }
                call.resolve(JSObject().put("apps", arr))
            } catch (err: Throwable) {
                call.reject("ERR_GET_INSTALLED_APPS", err.message ?: "Failed to list installed apps")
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
                val icon = InstalledAppsProvider.getAppIconBase64(context, pkg)
                call.resolve(JSObject().put("iconBase64", icon ?: JSObject.NULL))
            } catch (_: Throwable) {
                call.resolve(JSObject().put("iconBase64", JSObject.NULL))
            }
        }
    }

    @PluginMethod
    fun setBlockerConfig(call: PluginCall) {
        try {
            val rawObj = call.getObject("config") ?: call.data
            android.util.Log.d("FocentiaBlock", "setBlockerConfig rawKeys=${rawObj?.length() ?: 0} hasConfigObj=${call.getObject("config") != null}")
            val cfg = BlockerJsonCodec.configFromJson(rawObj)
            store.saveConfig(cfg)
            val schedSummary = cfg.schedules.joinToString("; ") { s ->
                "id=${s.id},en=${s.enabled},days=${s.days},win=${s.startMin}..${s.endMin},useFocus=${s.useFocusApps},apps=${s.apps.size}"
            }
            android.util.Log.d(
                "FocentiaBlock",
                "setBlockerConfig saved: enabled=${cfg.enabled}, focusMode=${cfg.focusModeEnabled}, focusApps=${cfg.focusApps.size}, alwaysApps=${cfg.alwaysApps.size}, schedules=[$schedSummary]"
            )
            val focus = store.loadFocusState()
            FocusNotificationHelper.sync(context, cfg, focus)
            FocentiaBlockerService.syncServiceState(context)
            notifyListeners("blockerStateChanged", buildBlockerStatePayload())
            call.resolve(JSObject().put("saved", true))
        } catch (err: Throwable) {
            android.util.Log.e("FocentiaBlock", "setBlockerConfig error: ${err.message}", err)
            call.reject("ERR_SET_BLOCKER_CONFIG", err.message ?: "Failed to save blocker config")
        }
    }

    @PluginMethod
    fun getBlockerConfig(call: PluginCall) {
        try {
            val cfg = store.loadConfig()
            val json = BlockerJsonCodec.configToJson(cfg)
            call.resolve(JSObject.fromJSONObject(json))
        } catch (err: Throwable) {
            call.reject("ERR_GET_BLOCKER_CONFIG", err.message ?: "Failed to load blocker config")
        }
    }

    @PluginMethod
    fun setFocusState(call: PluginCall) {
        try {
            val rawObj = call.getObject("state") ?: call.data
            val state = BlockerJsonCodec.focusFromJson(rawObj)
            store.saveFocusState(state)
            val cfg = store.loadConfig()
            FocusNotificationHelper.sync(context, cfg, state)
            FocentiaBlockerService.syncServiceState(context)
            notifyListeners("blockerStateChanged", buildBlockerStatePayload())
            call.resolve(JSObject().put("saved", true))
        } catch (err: Throwable) {
            call.reject("ERR_SET_FOCUS_STATE", err.message ?: "Failed to save focus state")
        }
    }

    @PluginMethod
    fun getFocusState(call: PluginCall) {
        try {
            val state = store.loadFocusState()
            val json = BlockerJsonCodec.focusToJson(state)
            call.resolve(JSObject.fromJSONObject(json))
        } catch (err: Throwable) {
            call.reject("ERR_GET_FOCUS_STATE", err.message ?: "Failed to load focus state")
        }
    }

    @PluginMethod
    fun getBlockedTimeUsage(call: PluginCall) {
        val days = call.getInt("days") ?: 62
        ioExecutor.execute {
            try {
                val (dayList, todayLive) = store.computeAndPersistBlockedUsage(days = days)
                val daysArr = JSArray()
                for ((dateKey, appsMap) in dayList) {
                    val appsObj = JSObject()
                    for ((pkg, entry) in appsMap) {
                        appsObj.put(
                            pkg,
                            JSObject().apply {
                                put("label", entry.label)
                                put("minutes", entry.minutes)
                                put("usedPassMinutes", entry.usedPassMinutes)
                            }
                        )
                    }
                    daysArr.put(
                        JSObject().apply {
                            put("date", dateKey)
                            put("apps", appsObj)
                        }
                    )
                }
                val liveObj = JSObject()
                for ((pkg, entry) in todayLive) {
                    liveObj.put(
                        pkg,
                        JSObject().apply {
                            put("label", entry.label)
                            put("minutes", entry.minutes)
                            put("usedPassMinutes", entry.usedPassMinutes)
                            put("isLive", entry.isLive)
                        }
                    )
                }
                call.resolve(
                    JSObject().apply {
                        put("days", daysArr)
                        put("todayLive", liveObj)
                    }
                )
            } catch (err: Throwable) {
                call.reject("ERR_GET_BLOCKED_TIME", err.message ?: "Failed to load blocked time usage")
            }
        }
    }

    private fun buildPermissionStatusPayload(): JSObject {
        val usageAccess = InstalledAppsProvider.hasUsageStatsPermission(context)
        val overlay = InstalledAppsProvider.hasOverlayPermission(context)
        val notifications = NotificationManagerCompat.from(context).areNotificationsEnabled()
        val microphone = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        val batteryIgnored = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
            pm?.isIgnoringBatteryOptimizations(context.packageName) == true
        } else {
            true
        }
        val installUnknownApps = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                context.packageManager.canRequestPackageInstalls()
            } catch (_: Throwable) {
                false
            }
        } else {
            true
        }
        return JSObject().apply {
            put("usageAccess", usageAccess)
            put("overlay", overlay)
            put("batteryOptimizationIgnored", batteryIgnored)
            put("notifications", notifications)
            put("microphone", microphone)
            put("installUnknownApps", installUnknownApps)
            put("sdkInt", Build.VERSION.SDK_INT)
            put("manufacturer", Build.MANUFACTURER ?: "")
        }
    }

    private fun buildBlockerStatePayload(): JSObject {
        val cfg = store.loadConfig()
        val focus = store.loadFocusState()
        return JSObject().apply {
            put("config", JSObject.fromJSONObject(BlockerJsonCodec.configToJson(cfg)))
            put("focus", JSObject.fromJSONObject(BlockerJsonCodec.focusToJson(focus)))
            put("serviceConnected", FocentiaBlockerService.instance != null)
        }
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
        if (brand.contains("oppo") || brand.contains("realme") || brand.contains("oneplus")) {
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
        if (brand.contains("vivo") || brand.contains("iqoo")) {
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
                if (activity == null) {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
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
    // In-App OTA Update Engine (preserved)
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

    @PluginMethod
    fun downloadAndInstallApk(call: PluginCall) {
        val apkUrl = call.getString("apkUrl")?.trim().orEmpty()
        val sha256 = call.getString("sha256")?.trim().orEmpty()
        val versionName = call.getString("version")?.trim().orEmpty()
        val versionCode = call.getInt("buildNumber") ?: call.getInt("versionCode") ?: 0
        val sizeBytes = (call.data.opt("sizeBytes") as? Number)?.toLong() ?: 0L

        if (apkUrl.isEmpty() || sha256.isEmpty() || versionName.isEmpty()) {
            call.reject("INVALID_ARGS", "apkUrl, sha256, and version are required")
            return
        }

        otaExecutor.execute {
            try {
                val res = ApkUpdateInstaller.downloadVerifyAndInstall(
                    context = context,
                    apkUrl = apkUrl,
                    expectedSha256 = sha256,
                    versionName = versionName,
                    versionCode = versionCode,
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
                call.resolve(
                    JSObject().apply {
                        put("launched", res.launched)
                        put("needsPermission", res.needsPermission)
                        put("stagedPath", res.stagedPath)
                    }
                )
            } catch (err: Throwable) {
                val code = (err as? OtaException)?.code ?: "DOWNLOAD_FAILED"
                val msg = err.message ?: "APK update download failed"
                android.util.Log.e("FocentiaNative", "downloadAndInstallApk failed [$code]: $msg", err)
                call.reject(msg, code)
            }
        }
    }

    @PluginMethod
    fun installStagedApk(call: PluginCall) {
        val stagedPath = call.getString("stagedPath")?.trim()
        val versionCode = call.getInt("versionCode") ?: call.getInt("buildNumber") ?: 0
        try {
            val res = ApkUpdateInstaller.installStagedApkFromPath(context, stagedPath, versionCode)
            call.resolve(
                JSObject().apply {
                    put("launched", res.launched)
                    put("needsPermission", res.needsPermission)
                    put("stagedPath", res.stagedPath)
                }
            )
        } catch (err: Throwable) {
            val code = (err as? OtaException)?.code ?: "ERR_INSTALL_APK"
            val msg = err.message ?: "Failed to launch APK installer"
            android.util.Log.e("FocentiaNative", "installStagedApk failed [$code]: $msg", err)
            call.reject(msg, code)
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Study Pages: Native PDF Cache, Bangla-Safe HTML->PDF, & ACTION_CREATE_DOCUMENT Save-As
    // ─────────────────────────────────────────────────────────────────────────

    @PluginMethod
    fun writeStudyPdfCache(call: PluginCall) {
        val base64 = call.getString("base64")?.trim().orEmpty()
        val fileName = call.getString("fileName")
        val pageCount = call.getInt("pageCount") ?: 1

        if (base64.isEmpty()) {
            call.reject("Missing PDF data", "INVALID_ARGS")
            return
        }

        ioExecutor.execute {
            try {
                val res = StudyPdfHelper.writePdfBase64ToCache(context, base64, fileName, pageCount)
                call.resolve(
                    JSObject().apply {
                        put("filePath", res.filePath)
                        put("fileUri", res.fileUri)
                        put("contentUri", res.contentUri)
                        put("sizeBytes", res.sizeBytes)
                        put("pageCount", res.pageCount)
                    }
                )
            } catch (err: Throwable) {
                call.reject(err.message ?: "Failed to cache PDF", "ERR_PDF_CACHE")
            }
        }
    }

    @PluginMethod
    fun renderHtmlToPdf(call: PluginCall) {
        val html = call.getString("html").orEmpty()
        val fileName = call.getString("fileName")

        if (html.isBlank()) {
            call.reject("Missing HTML content", "INVALID_ARGS")
            return
        }

        StudyPdfHelper.renderHtmlToPdf(
            context = context,
            html = html,
            fileName = fileName,
            onSuccess = { res ->
                call.resolve(
                    JSObject().apply {
                        put("filePath", res.filePath)
                        put("fileUri", res.fileUri)
                        put("contentUri", res.contentUri)
                        put("sizeBytes", res.sizeBytes)
                        put("pageCount", res.pageCount)
                    }
                )
            },
            onError = { err ->
                call.reject(err.message ?: "Failed to render PDF", "ERR_HTML_PDF")
            }
        )
    }

    @PluginMethod
    fun saveStudyPdfToUserLocation(call: PluginCall) {
        val filePath = call.getString("filePath")?.trim().orEmpty()
        val suggestedName = StudyPdfHelper.sanitizeFileName(call.getString("suggestedFileName"))

        if (filePath.isEmpty()) {
            call.reject("Missing PDF file path", "INVALID_ARGS")
            return
        }

        val sourceFile = File(filePath)
        if (!sourceFile.exists() || !sourceFile.isFile) {
            call.reject("Cached PDF file not found", "ERR_FILE_NOT_FOUND")
            return
        }

        pendingStudyPdfPath = filePath
        try {
            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "application/pdf"
                putExtra(Intent.EXTRA_TITLE, suggestedName)
            }
            startActivityForResult(call, intent, "handleSaveStudyPdfResult")
        } catch (err: Throwable) {
            pendingStudyPdfPath = null
            call.reject(err.message ?: "Could not open Save As picker", "ERR_PICKER")
        }
    }

    @ActivityCallback
    private fun handleSaveStudyPdfResult(call: PluginCall?, result: ActivityResult) {
        val activeCall = call ?: return
        val sourcePath = pendingStudyPdfPath
        pendingStudyPdfPath = null

        if (result.resultCode != Activity.RESULT_OK) {
            activeCall.resolve(
                JSObject().apply {
                    put("saved", false)
                    put("cancelled", true)
                }
            )
            return
        }

        val destUri = result.data?.data
        if (destUri == null || sourcePath.isNullOrEmpty()) {
            activeCall.resolve(
                JSObject().apply {
                    put("saved", false)
                    put("cancelled", true)
                }
            )
            return
        }

        ioExecutor.execute {
            try {
                val sourceFile = File(sourcePath)
                if (!sourceFile.exists()) {
                    activeCall.reject("Source PDF no longer exists", "ERR_FILE_NOT_FOUND")
                    return@execute
                }
                val outputStream = context.contentResolver.openOutputStream(destUri, "w")
                    ?: throw IllegalStateException("Could not open destination file")

                outputStream.use { os ->
                    FileInputStream(sourceFile).use { fis ->
                        fis.copyTo(os, bufferSize = 16 * 1024)
                    }
                    os.flush()
                }

                activeCall.resolve(
                    JSObject().apply {
                        put("saved", true)
                        put("cancelled", false)
                        put("uri", destUri.toString())
                    }
                )
            } catch (err: Throwable) {
                activeCall.reject(err.message ?: "Failed to save PDF", "ERR_SAVE_WRITE")
            }
        }
    }

    // ── Study Pages Print & Direct Save-as-PDF (Problem 6) ────────────────────

    @PluginMethod
    fun stagePrintAsset(call: PluginCall) {
        val jobId = call.getString("jobId")?.trim().orEmpty()
        val fileName = call.getString("fileName")?.trim().orEmpty()
        val content = call.getString("content") ?: ""
        val isBase64 = call.getBoolean("isBase64", false) ?: false

        if (jobId.isEmpty() || fileName.isEmpty()) {
            call.reject("Missing jobId or fileName", "INVALID_ARGS")
            return
        }

        ioExecutor.execute {
            try {
                val res = StudyPrintHelper.stageAsset(context, jobId, fileName, content, isBase64)
                call.resolve(
                    JSObject().apply {
                        put("folderPath", res.folderPath)
                        put("filePath", res.filePath)
                    }
                )
            } catch (err: Throwable) {
                call.reject(err.message ?: "Failed to stage print asset", "ERR_PRINT_STAGE")
            }
        }
    }

    @PluginMethod
    fun printNote(call: PluginCall) {
        val jobName = call.getString("jobName")?.trim().orEmpty().ifEmpty { "Focentia Note" }
        val folderPath = call.getString("folderPath")?.trim().orEmpty()
        val currentActivity = activity

        if (folderPath.isEmpty() || currentActivity == null) {
            call.reject("Missing folderPath or active Activity", "INVALID_ARGS")
            return
        }

        StudyPrintHelper.printNote(
            activity = currentActivity,
            jobName = jobName,
            folderPath = folderPath,
            onStarted = {
                call.resolve(JSObject().apply { put("started", true) })
            },
            onError = { err ->
                call.reject(err.message ?: "Could not start print job", "ERR_PRINT_START")
            }
        )
    }

    @PluginMethod
    fun saveNotePdf(call: PluginCall) {
        val fileName = call.getString("fileName")?.trim().orEmpty().ifEmpty { "Note - Focentia.pdf" }
        val folderPath = call.getString("folderPath")?.trim().orEmpty()

        if (folderPath.isEmpty()) {
            call.reject("Missing folderPath", "INVALID_ARGS")
            return
        }

        StudyPrintHelper.saveNotePdf(
            context = context,
            fileName = fileName,
            folderPath = folderPath,
            onSuccess = { outcome ->
                if (outcome.savedToDownloads) {
                    call.resolve(
                        JSObject().apply {
                            put("saved", true)
                            put("cancelled", false)
                            put("uri", outcome.uri ?: "")
                            put("renderPath", outcome.renderPath)
                        }
                    )
                } else if (!outcome.fallbackTempPdfPath.isNullOrEmpty()) {
                    // Android <= 9 fallback: launch SAF ACTION_CREATE_DOCUMENT
                    pendingStudyPdfPath = outcome.fallbackTempPdfPath
                    try {
                        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "application/pdf"
                            putExtra(Intent.EXTRA_TITLE, StudyPrintHelper.sanitizePdfDisplayName(fileName))
                        }
                        startActivityForResult(call, intent, "handleSaveStudyPdfResult")
                    } catch (err: Throwable) {
                        pendingStudyPdfPath = null
                        call.reject(err.message ?: "Could not open Save As picker", "ERR_PICKER")
                    }
                } else {
                    call.reject("Failed to generate PDF", "ERR_PDF_SAVE")
                }
            },
            onError = { err ->
                call.reject(err.message ?: "Could not save PDF", "ERR_PDF_SAVE")
            }
        )
    }

    @PluginMethod
    fun getOnboardingCompleted(call: PluginCall) {
        try {
            val flagFile = java.io.File(context.noBackupFilesDir, "focentia_onboarding_completed.flag")
            val completed = flagFile.exists() && flagFile.readText().trim() == "true"
            val pkgInfo = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.TIRAMISU) {
                context.packageManager.getPackageInfo(
                    context.packageName,
                    android.content.pm.PackageManager.PackageInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                context.packageManager.getPackageInfo(context.packageName, 0)
            }
            val isFreshInstall = !completed && (pkgInfo.firstInstallTime == pkgInfo.lastUpdateTime)
            call.resolve(
                JSObject().apply {
                    put("completed", completed)
                    put("isFreshInstall", isFreshInstall)
                }
            )
        } catch (_: Throwable) {
            call.resolve(
                JSObject().apply {
                    put("completed", false)
                    put("isFreshInstall", false)
                }
            )
        }
    }

    @PluginMethod
    fun setOnboardingCompleted(call: PluginCall) {
        val completed = call.getBoolean("completed", true) ?: true
        try {
            val flagFile = java.io.File(context.noBackupFilesDir, "focentia_onboarding_completed.flag")
            if (completed) {
                flagFile.writeText("true")
            } else if (flagFile.exists()) {
                flagFile.delete()
            }
            call.resolve(JSObject().put("saved", true))
        } catch (_: Throwable) {
            call.resolve(JSObject().put("saved", false))
        }
    }

    @PluginMethod
    fun saveAccountCredential(call: PluginCall) {
        val accountId = call.getString("accountId")?.trim().orEmpty()
        val refreshToken = call.getString("refreshToken").orEmpty()
        val savedAt = call.getDouble("savedAt")?.toLong() ?: System.currentTimeMillis()
        val e2eeKey = call.getString("e2eeKey")
        val saved = SavedAccountKeystore.saveCredential(context, accountId, refreshToken, savedAt, e2eeKey)
        call.resolve(JSObject().put("saved", saved))
    }

    @PluginMethod
    fun getAccountCredential(call: PluginCall) {
        val accountId = call.getString("accountId")?.trim().orEmpty()
        val json = SavedAccountKeystore.getCredential(context, accountId)
        val ret = JSObject()
        if (json == null) {
            ret.put("found", false)
            ret.put("expired", false)
        } else if (json.optBoolean("expired", false)) {
            ret.put("found", false)
            ret.put("expired", true)
        } else {
            ret.put("found", true)
            ret.put("expired", false)
            ret.put("refreshToken", json.optString("refreshToken", ""))
            ret.put("savedAt", json.optLong("savedAt", 0L))
            val e2ee = json.optString("e2eeKey", "")
            if (e2ee.isNotEmpty()) {
                ret.put("e2eeKey", e2ee)
            }
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun deleteAccountCredential(call: PluginCall) {
        val accountId = call.getString("accountId")?.trim().orEmpty()
        val deleted = SavedAccountKeystore.deleteCredential(context, accountId)
        call.resolve(JSObject().put("deleted", deleted))
    }

    @PluginMethod
    fun clearAllAccountCredentials(call: PluginCall) {
        val cleared = SavedAccountKeystore.clearAll(context)
        call.resolve(JSObject().put("cleared", cleared))
    }
}
