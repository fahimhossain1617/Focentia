package com.focentia.app.blocker

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Fires at session end and schedule start/end boundaries to re-arm alarms,
 * update the foreground service notification, and block an already-open app immediately.
 */
class BlockAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        BlockAlarmScheduler.reconcile(context)
        AppBlockAccessibilityService.instance?.evaluateCurrentForegroundNow()
    }
}
