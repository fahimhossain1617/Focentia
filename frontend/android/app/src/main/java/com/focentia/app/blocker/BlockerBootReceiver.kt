package com.focentia.app.blocker

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.focentia.app.FocentiaBlockerService

/**
 * Restarts the Foreground Service Distraction Blocker after device reboot or app update
 * when blocking is enabled and permissions are granted.
 */
class BlockerBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) {
            return
        }
        FocentiaBlockerService.syncServiceState(context.applicationContext)
    }
}
