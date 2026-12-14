package com.focentia.app.notch

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.text.TextUtils
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

data class NotchPermissionStatus(
    val overlay: Boolean,
    val notifications: Boolean,
    val notificationAccess: Boolean,
    val sdkInt: Int = Build.VERSION.SDK_INT,
    val manufacturer: String = Build.MANUFACTURER ?: "",
)

object NotchPermissionsHelper {

    fun hasOverlayPermission(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Settings.canDrawOverlays(context)
            } catch (_: Throwable) {
                false
            }
        } else {
            true
        }
    }

    fun hasNotificationsPermission(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return false
        }
        return try {
            NotificationManagerCompat.from(context).areNotificationsEnabled()
        } catch (_: Throwable) {
            true
        }
    }

    fun hasNotificationListenerPermission(context: Context): Boolean {
        return try {
            val cn = ComponentName(context, "com.focentia.app.notch.MediaSessionListenerService")
            val flat = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners")
                ?: return false
            if (flat.isBlank()) return false
            val splitter = TextUtils.SimpleStringSplitter(':').apply { setString(flat) }
            while (splitter.hasNext()) {
                val entry = ComponentName.unflattenFromString(splitter.next())
                if (entry != null && entry == cn) return true
            }
            false
        } catch (_: Throwable) {
            false
        }
    }

    fun getStatus(context: Context): NotchPermissionStatus = NotchPermissionStatus(
        overlay = hasOverlayPermission(context),
        notifications = hasNotificationsPermission(context),
        notificationAccess = hasNotificationListenerPermission(context),
    )

    fun buildOverlayIntent(context: Context): Intent {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:${context.packageName}")
            )
        } else {
            buildAppInfoIntent(context)
        }
    }

    fun buildNotificationListenerIntent(): Intent =
        Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)

    fun buildAppInfoIntent(context: Context): Intent =
        Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:${context.packageName}")
        )
}
