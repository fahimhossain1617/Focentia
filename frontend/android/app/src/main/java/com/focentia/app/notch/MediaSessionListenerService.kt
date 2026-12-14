package com.focentia.app.notch

import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * Minimal NotificationListenerService required by Android so MediaSessionManager.getActiveSessions()
 * can read active playback metadata and transport controls when the user grants optional Notification Access.
 *
 * Strictly zero notification reading, storing, or transmission: both callbacks are intentionally empty.
 */
class MediaSessionListenerService : NotificationListenerService() {

    override fun onListenerConnected() {
        super.onListenerConnected()
        NotchEventBridge.notifyPermissionChanged()
        NotchService.syncServiceState(applicationContext)
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        NotchEventBridge.notifyPermissionChanged()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        // Intentionally empty: notification contents are never read, stored, or sent.
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        // Intentionally empty: notification contents are never read, stored, or sent.
    }
}
