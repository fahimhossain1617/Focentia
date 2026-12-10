package com.focentia.app.blocker

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.focentia.app.MainActivity
import com.focentia.app.R

/**
 * Builds and syncs the ongoing blocker/focus notification.
 * Used by FocentiaBlockerService for startForeground() and for non-service status updates.
 */
object FocusNotificationHelper {

    private const val CHANNEL_ID = "focentia_focus_block"
    const val NOTIFICATION_ID = 4401

    fun buildForegroundNotification(
        context: Context,
        config: BlockerConfig,
        focus: FocusState,
    ): Notification {
        val isBn = config.language == "bn"
        ensureChannel(context, isBn)

        val launchIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
        val contentIntent = PendingIntent.getActivity(context, 0, launchIntent, piFlags)

        val now = System.currentTimeMillis()
        val isFocusLive = config.focusModeEnabled &&
            config.focusApps.isNotEmpty() &&
            BlockEngine.isFocusLive(focus, now)

        val title = if (isBn) "Focentia অ্যাপ ব্লকার" else "Focentia App Blocker"
        val text = if (isFocusLive) {
            val appCount = config.focusApps.size
            if (isBn) {
                val countBn = BlockScreenFormatter.toBanglaDigits(appCount.toString())
                if (focus.phase == FocusState.PHASE_BREAK) {
                    "ব্রেক চলছে • $countBn টি অ্যাপ ব্লকড"
                } else {
                    "ফোকাস চলছে • $countBn টি অ্যাপ ব্লকড"
                }
            } else {
                val appWord = if (appCount == 1) "app" else "apps"
                if (focus.phase == FocusState.PHASE_BREAK) {
                    "Break active • $appCount $appWord blocked"
                } else {
                    "Focus active • $appCount $appWord blocked"
                }
            }
        } else {
            if (isBn) {
                "অ্যাপ ব্লকার সক্রিয় আছে"
            } else {
                "App Blocker protection active"
            }
        }

        return NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(contentIntent)
            .build()
    }

    fun sync(context: Context, config: BlockerConfig, focus: FocusState) {
        val now = System.currentTimeMillis()
        if (!config.enabled || !config.focusModeEnabled || config.focusApps.isEmpty() || !BlockEngine.isFocusLive(focus, now)) {
            if (!config.enabled) {
                cancel(context)
            }
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }

        val nm = NotificationManagerCompat.from(context)
        if (!nm.areNotificationsEnabled()) return

        val notification = buildForegroundNotification(context, config, focus)
        try {
            nm.notify(NOTIFICATION_ID, notification)
        } catch (_: Throwable) {
        }
    }

    fun cancel(context: Context) {
        try {
            NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)
        } catch (_: Throwable) {
        }
    }

    private fun ensureChannel(context: Context, isBn: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        val channel = NotificationChannel(
            CHANNEL_ID,
            if (isBn) "ফোকাস ব্লকিং" else "Focus Blocking",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = if (isBn) {
                "ফোকাস চলাকালীন ব্লক থাকা অ্যাপের স্ট্যাটাস"
            } else {
                "Shows active app blocking status during focus sessions"
            }
            setShowBadge(false)
        }
        nm.createNotificationChannel(channel)
    }
}
