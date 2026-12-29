package com.focentia.app.notch

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.Toast
import com.focentia.app.BuildConfig
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONArray
import org.json.JSONObject

/**
 * MediaNotchPlugin
 *
 * Capacitor bridge for Focentia Notch (floating Dynamic Island overlay).
 */
@CapacitorPlugin(
    name = "MediaNotch",
    permissions = [
        Permission(
            alias = "notifications",
            strings = [Manifest.permission.POST_NOTIFICATIONS]
        )
    ]
)
class MediaNotchPlugin : Plugin() {

    private val mainHandler = Handler(Looper.getMainLooper())
    private val store by lazy { NotchStore(context) }
    private var previewStopRunnable: Runnable? = null

    override fun load() {
        super.load()
        NotchEventBridge.setListener(object : NotchEventBridge.Listener {
            override fun onActionQueued(action: NotchActionItem) {
                mainHandler.post {
                    try {
                        notifyListeners(
                            "notchActionQueued",
                            JSObject.fromJSONObject(
                                NotchJsonCodec.actionsToJsonArray(listOf(action)).getJSONObject(0)
                            )
                        )
                    } catch (_: Throwable) {
                    }
                }
            }

            override fun onFocusStateChanged(state: NotchFocusState) {
                mainHandler.post {
                    try {
                        notifyListeners(
                            "notchFocusStateChanged",
                            JSObject.fromJSONObject(NotchJsonCodec.focusToJson(state))
                        )
                    } catch (_: Throwable) {
                    }
                }
            }

            override fun onPermissionChanged() {
                mainHandler.post {
                    try {
                        notifyListeners("notchPermissionChanged", buildPermissionsPayload())
                    } catch (_: Throwable) {
                    }
                }
            }

            override fun onRouteRequested(route: String) {
                mainHandler.post {
                    try {
                        notifyListeners("openRouteFromNotch", JSObject().put("route", route))
                    } catch (_: Throwable) {
                    }
                }
            }

            override fun onAiPromptRequested(prompt: String, sessionId: String) {
                mainHandler.post {
                    try {
                        notifyListeners(
                            "notchAiPromptRequested",
                            JSObject().put("prompt", prompt).put("sessionId", sessionId)
                        )
                    } catch (_: Throwable) {
                    }
                }
            }

            override fun onAiStopRequested() {
                mainHandler.post {
                    try {
                        notifyListeners("notchAiStopRequested", JSObject())
                    } catch (_: Throwable) {
                    }
                }
            }

            override fun onAiInboxUpdated() {
                mainHandler.post {
                    try {
                        notifyListeners("notchAiInboxUpdated", JSObject())
                    } catch (_: Throwable) {
                    }
                }
            }
        })
        NotchService.syncServiceState(context)
    }

    override fun handleOnResume() {
        super.handleOnResume()
        NotchService.instance?.setFocentiaInFront(true)
        try {
            notifyListeners("notchPermissionChanged", buildPermissionsPayload())
            val state = store.loadFocusState()
            notifyListeners(
                "notchFocusStateChanged",
                JSObject.fromJSONObject(NotchJsonCodec.focusToJson(state))
            )
            NotchService.syncServiceState(context)
        } catch (_: Throwable) {
        }
    }

    override fun handleOnPause() {
        super.handleOnPause()
        NotchService.instance?.setFocentiaInFront(false)
    }

    override fun handleOnDestroy() {
        NotchEventBridge.setListener(null)
        mainHandler.removeCallbacksAndMessages(null)
        super.handleOnDestroy()
    }

    @PluginMethod
    fun getPermissions(call: PluginCall) {
        try {
            call.resolve(buildPermissionsPayload())
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_PERMS", err.message ?: "Failed to read permissions")
        }
    }

    @PluginMethod
    fun openOverlaySettings(call: PluginCall) {
        try {
            val intent = NotchPermissionsHelper.buildOverlayIntent(context)
            val opened = launchIntent(intent)
            if (opened) {
                val isBn = store.loadConfig().language == "bn"
                showToast(
                    if (isBn) "Focentia খুঁজে 'Display over other apps' চালু করুন"
                    else "Find Focentia and allow Display over other apps"
                )
            }
            call.resolve(JSObject().put("opened", opened))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_OVERLAY", err.message ?: "Failed to open overlay settings")
        }
    }

    @PluginMethod
    fun requestNotificationPermission(call: PluginCall) {
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                val granted = NotchPermissionsHelper.hasNotificationsPermission(context)
                call.resolve(JSObject().put("granted", granted))
                return
            }
            if (getPermissionState("notifications") == PermissionState.GRANTED ||
                NotchPermissionsHelper.hasNotificationsPermission(context)
            ) {
                call.resolve(JSObject().put("granted", true))
                return
            }
            requestPermissionForAlias("notifications", call, "notificationsCallback")
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_NOTIF", err.message ?: "Failed to request notification permission")
        }
    }

    @PermissionCallback
    private fun notificationsCallback(call: PluginCall) {
        val granted = NotchPermissionsHelper.hasNotificationsPermission(context)
        notifyListeners("notchPermissionChanged", buildPermissionsPayload())
        NotchService.syncServiceState(context)
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun openAppInfo(call: PluginCall) {
        try {
            val opened = launchIntent(NotchPermissionsHelper.buildAppInfoIntent(context))
            call.resolve(JSObject().put("opened", opened))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_APP_INFO", err.message ?: "Failed to open App info")
        }
    }

    @PluginMethod
    fun getConfig(call: PluginCall) {
        try {
            val cfg = store.loadConfig()
            call.resolve(JSObject.fromJSONObject(NotchJsonCodec.configToJson(cfg)))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_GET_CFG", err.message ?: "Failed to load notch config")
        }
    }

    @PluginMethod
    fun setConfig(call: PluginCall) {
        try {
            val raw = call.getObject("config") ?: call.data ?: JSONObject()
            val cfg = NotchJsonCodec.configFromJson(raw).copy(placementMode = NotchConfig.PLACEMENT_SIDE)
            store.saveConfig(cfg)
            val svc = NotchService.instance
            if (svc != null && cfg.enabled) {
                svc.refreshConfigInPlace()
            } else if (svc != null && previewStopRunnable != null) {
                // Keep active preview alive while user adjusts settings
                svc.refreshConfigInPlace()
            } else {
                NotchService.syncServiceState(context)
            }
            call.resolve(JSObject().put("saved", true))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_SET_CFG", err.message ?: "Failed to save notch config")
        }
    }

    @PluginMethod
    fun setThemeAndLang(call: PluginCall) {
        try {
            val prev = store.loadConfig()
            val rawAccent = call.getString("accentHex")?.trim().orEmpty()
            val safeAccent = if (rawAccent.matches(Regex("^#[0-9a-fA-F]{6}$"))) rawAccent else prev.accentHex
            val lang = if (call.getString("language") == "bn") "bn" else "en"
            val rawTheme = call.getString("themeMode")?.trim()?.lowercase()
            val safeTheme = when (rawTheme) {
                "dark" -> "dark"
                "light" -> "light"
                else -> prev.themeMode
            }
            store.saveConfig(prev.copy(accentHex = safeAccent, language = lang, themeMode = safeTheme))
            NotchService.syncServiceState(context)
            call.resolve(JSObject().put("saved", true))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_THEME", err.message ?: "Failed to update theme/language")
        }
    }

    @PluginMethod
    fun setCustomFocusMinutes(call: PluginCall) {
        try {
            val mins = (call.getInt("minutes") ?: 0).coerceIn(0, 720)
            val prev = store.loadConfig()
            store.saveConfig(prev.copy(customFocusMinutes = mins))
            NotchService.instance?.refreshOverlay(previewMode = false)
            call.resolve(JSObject().put("saved", true).put("minutes", mins))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_CUSTOM_FOCUS", err.message ?: "Failed to save custom focus duration")
        }
    }

    @PluginMethod
    fun setTasksSnapshot(call: PluginCall) {
        try {
            val arr = call.getArray("tasks") ?: JSONArray()
            val dateStr = call.getString("date")?.trim().orEmpty()
                .ifEmpty { NotchTimerMath.todayDateString(System.currentTimeMillis()) }
            val parsed = NotchJsonCodec.tasksFromJsonArray(arr)
            store.saveTasksSnapshot(parsed, dateStr)
            NotchService.instance?.refreshOverlay(previewMode = false)
            call.resolve(JSObject().put("saved", true).put("count", parsed.size))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_TASKS", err.message ?: "Failed to save task snapshot")
        }
    }

    @PluginMethod
    fun setHistorySnapshot(call: PluginCall) {
        try {
            val arr = call.getArray("items") ?: JSONArray()
            val dateStr = call.getString("date")?.trim().orEmpty()
                .ifEmpty { NotchTimerMath.todayDateString(System.currentTimeMillis()) }
            val parsed = NotchJsonCodec.historyFromJsonArray(arr)
            store.saveHistorySnapshot(parsed, dateStr)
            NotchService.instance?.refreshOverlay(previewMode = false)
            call.resolve(JSObject().put("saved", true).put("count", parsed.size))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_HISTORY", err.message ?: "Failed to save history snapshot")
        }
    }

    @PluginMethod
    fun setFocusState(call: PluginCall) {
        try {
            val raw = call.getObject("state") ?: call.data ?: JSONObject()
            val state = NotchJsonCodec.focusFromJson(raw)
            store.saveFocusState(state, syncToBlocker = true)
            NotchService.instance?.refreshOverlay(previewMode = false)
            call.resolve(JSObject().put("saved", true))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_FOCUS", err.message ?: "Failed to save focus state")
        }
    }

    @PluginMethod
    fun getFocusState(call: PluginCall) {
        try {
            val state = store.loadFocusState()
            call.resolve(JSObject.fromJSONObject(NotchJsonCodec.focusToJson(state)))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_GET_FOCUS", err.message ?: "Failed to load focus state")
        }
    }

    @PluginMethod
    fun drainPendingActions(call: PluginCall) {
        try {
            val actions = store.drainPendingActions()
            val jsArr = JSArray()
            val rawArr = NotchJsonCodec.actionsToJsonArray(actions)
            for (i in 0 until rawArr.length()) {
                jsArr.put(JSObject.fromJSONObject(rawArr.getJSONObject(i)))
            }
            call.resolve(JSObject().put("actions", jsArr))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_DRAIN", err.message ?: "Failed to drain actions")
        }
    }

    @PluginMethod
    fun clearUserData(call: PluginCall) {
        try {
            NotchJobManager.cancelAllForOwnerSwitch(context)
            NotchAiHttpClient.cancelActive()
            NotchScreenShareManager.stopProjection(context)
            store.clearUserScopedData()
            NotchService.instance?.refreshOverlay(previewMode = false)
            call.resolve(JSObject().put("cleared", true))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_CLEAR", err.message ?: "Failed to clear user data")
        }
    }

    @PluginMethod
    fun drainAiInbox(call: PluginCall) {
        try {
            val activeOwner = store.getActiveOwnerId()
            val items = store.loadInboxItems(activeOwner)
            val jsArr = JSArray()
            val rawArr = NotchJsonCodec.inboxItemsToJsonArray(items)
            for (i in 0 until rawArr.length()) {
                jsArr.put(JSObject.fromJSONObject(rawArr.getJSONObject(i)))
            }
            call.resolve(JSObject().put("items", jsArr))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_INBOX", err.message ?: "Failed to read AI inbox")
        }
    }

    @PluginMethod
    fun ackAiInbox(call: PluginCall) {
        try {
            val assistantMessageId = call.getString("assistantMessageId")?.trim().orEmpty()
            if (assistantMessageId.isNotEmpty()) {
                store.removeInboxItem(assistantMessageId)
            }
            call.resolve(JSObject().put("acked", true))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_INBOX_ACK", err.message ?: "Failed to ack AI inbox")
        }
    }

    @PluginMethod
    fun getActiveAiJobSnapshot(call: PluginCall) {
        try {
            val job = NotchJobManager.getActiveOrLatestJob()
            val activeOwner = store.getActiveOwnerId()
            if (job != null && job.userId == activeOwner) {
                call.resolve(JSObject().put("job", JSObject.fromJSONObject(NotchJsonCodec.jobToJson(job))))
            } else {
                call.resolve(JSObject().put("job", JSObject.NULL))
            }
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_JOB_SNAP", err.message ?: "Failed to read job snapshot")
        }
    }

    @PluginMethod
    fun previewNotch(call: PluginCall) {
        try {
            val durationMs = (call.getInt("durationMs") ?: 3500).coerceIn(1000, 10000).toLong()
            if (!NotchPermissionsHelper.hasOverlayPermission(context)) {
                call.resolve(JSObject().put("shown", false).put("needsOverlay", true))
                return
            }
            previewStopRunnable?.let { mainHandler.removeCallbacks(it) }
            NotchService.syncServiceState(context, preview = true)
            val stopTask = Runnable {
                previewStopRunnable = null
                NotchService.syncServiceState(context, preview = false)
            }
            previewStopRunnable = stopTask
            mainHandler.postDelayed(stopTask, durationMs)
            call.resolve(JSObject().put("shown", true))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_PREVIEW", err.message ?: "Failed to preview notch")
        }
    }

    @PluginMethod
    fun stopPreview(call: PluginCall) {
        previewStopRunnable?.let { mainHandler.removeCallbacks(it) }
        previewStopRunnable = null
        NotchService.syncServiceState(context, preview = false)
        call.resolve(JSObject().put("stopped", true))
    }

    @PluginMethod
    fun consumePendingRoute(call: PluginCall) {
        val route = store.consumePendingRoute()
        call.resolve(JSObject().put("route", route ?: JSObject.NULL))
    }

    @PluginMethod
    fun setGazeHint(call: PluginCall) {
        val gaze = call.getString("gaze")?.trim()?.lowercase() ?: "neutral"
        NotchService.instance?.setInAppGazeHint(gaze == "down")
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun setAiSnapshot(call: PluginCall) {
        try {
            val raw = call.getObject("snapshot")
            val snap = NotchJsonCodec.aiSnapshotFromJson(raw)
            if (snap.isThinking || snap.isTyping) {
                NotchAiHttpClient.jsOwnsActiveTurn = true
            } else {
                NotchAiHttpClient.jsOwnsActiveTurn = false
            }
            store.saveAiSnapshot(snap)
            NotchEventBridge.notifyAiStateUpdated()
            call.resolve(JSObject().put("saved", true))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_AI_SNAP", err.message ?: "Failed to save AI snapshot")
        }
    }

    @PluginMethod
    fun setAiAuthContext(call: PluginCall) {
        try {
            val raw = call.getObject("auth")
            val auth = NotchJsonCodec.aiAuthFromJson(raw)
            store.saveAiAuthContext(auth)
            call.resolve(JSObject().put("saved", true))
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_AI_AUTH", err.message ?: "Failed to save AI auth context")
        }
    }

    @PluginMethod
    fun setActiveAppRoute(call: PluginCall) {
        val route = call.getString("route")?.trim().orEmpty()
        NotchScreenShareManager.currentFocentiaRoute = route
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun debugPreview(call: PluginCall) {
        if (!BuildConfig.DEBUG) {
            call.resolve(JSObject().put("ok", false).put("debugOnly", true))
            return
        }
        val action = call.getString("action")
        val fakeMins = if (call.data?.has("fakeUsageMinutes") == true) call.getInt("fakeUsageMinutes") else null
        val ok = NotchService.instance?.triggerDebugPreview(action, fakeMins) == true
        call.resolve(JSObject().put("ok", ok))
    }

    @PluginMethod
    fun getDisplayMetrics(call: PluginCall) {
        try {
            val dm = context.resources.displayMetrics
            val density = dm.density.coerceAtLeast(1f)
            val screenWidthDp = dm.widthPixels / density
            var statusTopPx = 0
            var cutoutSafeTopPx = 0
            var hasCutout = false
            var cutoutLeftDp = 0f
            var cutoutTopDp = 0f
            var cutoutRightDp = 0f
            var cutoutBottomDp = 0f

            val wm = context.getSystemService(android.content.Context.WINDOW_SERVICE) as? WindowManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && wm != null) {
                try {
                    val metrics = wm.currentWindowMetrics
                    statusTopPx = metrics.windowInsets.getInsetsIgnoringVisibility(WindowInsets.Type.statusBars()).top
                    val cutout = metrics.windowInsets.displayCutout
                    if (cutout != null) {
                        cutoutSafeTopPx = cutout.safeInsetTop
                        val rect = cutout.boundingRectTop
                        if (!rect.isEmpty) {
                            hasCutout = true
                            cutoutLeftDp = rect.left / density
                            cutoutTopDp = rect.top / density
                            cutoutRightDp = rect.right / density
                            cutoutBottomDp = rect.bottom / density
                        }
                    }
                } catch (_: Throwable) {
                }
            }
            if (!hasCutout && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                try {
                    val cutout = activity?.window?.decorView?.rootWindowInsets?.displayCutout
                    if (cutout != null) {
                        cutoutSafeTopPx = maxOf(cutoutSafeTopPx, cutout.safeInsetTop)
                        val rect = cutout.boundingRectTop
                        if (!rect.isEmpty) {
                            hasCutout = true
                            cutoutLeftDp = rect.left / density
                            cutoutTopDp = rect.top / density
                            cutoutRightDp = rect.right / density
                            cutoutBottomDp = rect.bottom / density
                        }
                    }
                } catch (_: Throwable) {
                }
            }
            if (statusTopPx <= 0) {
                val resId = context.resources.getIdentifier("status_bar_height", "dimen", "android")
                if (resId > 0) {
                    statusTopPx = context.resources.getDimensionPixelSize(resId)
                }
            }
            if (statusTopPx <= 0) {
                statusTopPx = (28f * density).toInt()
            }

            call.resolve(
                JSObject().apply {
                    put("screenWidthDp", screenWidthDp.toDouble())
                    put("statusBarHeightDp", (statusTopPx / density).toDouble())
                    put("cutoutSafeTopDp", (cutoutSafeTopPx / density).toDouble())
                    put("hasCutout", hasCutout)
                    put("cutoutLeftDp", cutoutLeftDp.toDouble())
                    put("cutoutTopDp", cutoutTopDp.toDouble())
                    put("cutoutRightDp", cutoutRightDp.toDouble())
                    put("cutoutBottomDp", cutoutBottomDp.toDouble())
                    put("isDebugBuild", BuildConfig.DEBUG)
                }
            )
        } catch (err: Throwable) {
            call.reject("ERR_NOTCH_METRICS", err.message ?: "Failed to read display metrics")
        }
    }

    private fun buildPermissionsPayload(): JSObject {
        val status = NotchPermissionsHelper.getStatus(context)
        return JSObject().apply {
            put("overlay", status.overlay)
            put("notifications", status.notifications)
            put("sdkInt", status.sdkInt)
            put("manufacturer", status.manufacturer)
        }
    }

    private fun launchIntent(intent: Intent): Boolean {
        return try {
            val host = activity ?: context
            if (activity == null) {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (intent.resolveActivity(context.packageManager) != null) {
                host.startActivity(intent)
                true
            } else {
                false
            }
        } catch (_: Throwable) {
            false
        }
    }

    private fun showToast(text: String) {
        mainHandler.post {
            try {
                Toast.makeText(context.applicationContext, text, Toast.LENGTH_LONG).show()
            } catch (_: Throwable) {
            }
        }
    }
}
