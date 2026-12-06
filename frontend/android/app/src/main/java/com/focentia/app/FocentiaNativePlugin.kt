package com.focentia.app

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * FocentiaNative
 *
 * Local Capacitor plugin skeleton for future native Android productivity features.
 * All methods currently return `{ implemented: false }` without altering system state.
 */
@CapacitorPlugin(name = "FocentiaNative")
class FocentiaNativePlugin : Plugin() {

    private fun resolveStub(call: PluginCall) {
        val ret = JSObject()
        ret.put("implemented", false)
        call.resolve(ret)
    }

    /**
     * Future implementation:
     * Start a foreground service using UsageStatsManager (queryEvents / queryUsageStats)
     * and/or FocentiaAccessibilityService to monitor distracted app launches (Instagram,
     * YouTube, Facebook) during Focus Mode and show a blocking/warning overlay.
     */
    @PluginMethod
    fun startFocusMode(call: PluginCall) {
        resolveStub(call)
    }

    /**
     * Future implementation:
     * Stop the Focus Mode monitoring ForegroundService and dismiss any active warning overlay.
     */
    @PluginMethod
    fun stopFocusMode(call: PluginCall) {
        resolveStub(call)
    }

    /**
     * Future implementation:
     * Use NotificationManager.isNotificationPolicyAccessGranted and
     * NotificationManager.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY)
     * to enable Do Not Disturb during study sessions.
     */
    @PluginMethod
    fun enableDoNotDisturb(call: PluginCall) {
        resolveStub(call)
    }

    /**
     * Future implementation:
     * Restore the previous interruption filter via
     * NotificationManager.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALL).
     */
    @PluginMethod
    fun disableDoNotDisturb(call: PluginCall) {
        resolveStub(call)
    }

    /**
     * Future implementation:
     * Query UsageStatsManager.queryEvents(...) over the recent window to identify
     * the current foreground package name (requires PACKAGE_USAGE_STATS permission).
     */
    @PluginMethod
    fun getForegroundApp(call: PluginCall) {
        val ret = JSObject()
        ret.put("implemented", false)
        ret.put("packageName", JSObject.NULL)
        call.resolve(ret)
    }

    /**
     * Future implementation:
     * Use WindowManager with WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
     * (and Settings.canDrawOverlays check) to display the floating "Glory" AI notch/orb overlay.
     */
    @PluginMethod
    fun showOverlay(call: PluginCall) {
        resolveStub(call)
    }

    /**
     * Future implementation:
     * Remove the floating Glory overlay view cleanly via WindowManager.removeViewImmediate(...).
     */
    @PluginMethod
    fun hideOverlay(call: PluginCall) {
        resolveStub(call)
    }

    /**
     * Future implementation:
     * Activate scroll/view-event tracking inside FocentiaAccessibilityService
     * (AccessibilityEvent.TYPE_VIEW_SCROLLED) for short-form video feeds (Reels/Shorts).
     */
    @PluginMethod
    fun startReelsCounter(call: PluginCall) {
        resolveStub(call)
    }

    /**
     * Future implementation:
     * Pause/disable short-form video scroll counting in FocentiaAccessibilityService.
     */
    @PluginMethod
    fun stopReelsCounter(call: PluginCall) {
        resolveStub(call)
    }

    /**
     * Future implementation:
     * Read the persisted/in-memory reels scroll counter tracked by FocentiaAccessibilityService.
     */
    @PluginMethod
    fun getReelsCount(call: PluginCall) {
        val ret = JSObject()
        ret.put("implemented", false)
        ret.put("count", 0)
        call.resolve(ret)
    }

    /**
     * Future implementation:
     * Inspect special Android permission states via AppOpsManager (PACKAGE_USAGE_STATS),
     * Settings.canDrawOverlays (SYSTEM_ALERT_WINDOW), NotificationManager.isNotificationPolicyAccessGranted
     * (ACCESS_NOTIFICATION_POLICY), and AccessibilityManager (AccessibilityService enabled).
     */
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

    /**
     * Future implementation:
     * Launch the matching Android system settings screen via Intent:
     * Settings.ACTION_USAGE_ACCESS_SETTINGS, Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
     * Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS, or Settings.ACTION_ACCESSIBILITY_SETTINGS.
     */
    @PluginMethod
    fun openPermissionSettings(call: PluginCall) {
        resolveStub(call)
    }
}
