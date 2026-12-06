package com.focentia.app.blocker

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Restores distraction-blocking alarms and foreground monitoring after device reboot,
 * app update, timezone change, or manual clock adjustment.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (
            action == Intent.ACTION_BOOT_COMPLETED ||
            action == Intent.ACTION_MY_PACKAGE_REPLACED ||
            action == Intent.ACTION_TIMEZONE_CHANGED ||
            action == Intent.ACTION_TIME_CHANGED
        ) {
            BlockAlarmScheduler.reconcile(context)
        }
    }
}
