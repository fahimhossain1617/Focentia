package com.focentia.app.blocker

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.focentia.app.MainActivity

/**
 * Low-priority persistent foreground service running ONLY while at least one
 * distraction-blocking rule or focus session is armed.
 */
class KeepAliveForegroundService : Service() {

    private val handler = Handler(Looper.getMainLooper())
    private val tickRunnable = object : Runnable {
        override fun run() {
            val now = System.currentTimeMillis()
            val store = BlockRulesStore(this@KeepAliveForegroundService)
            val cfg = store.loadConfig(now)
            if (!BlockEvaluator.isAnyRuleArmed(cfg, now)) {
                stopForegroundCompat()
                stopSelf()
                return
            }
            updateNotification(cfg, store, now)
            if (BlockEvaluator.isSessionActive(cfg, now) && cfg.session.endsAtEpochMs != null) {
                handler.postDelayed(this, 60_000L)
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        handler.removeCallbacks(tickRunnable)
        val now = System.currentTimeMillis()
        val store = BlockRulesStore(this)
        val cfg = store.loadConfig(now)

        if (!BlockEvaluator.isAnyRuleArmed(cfg, now)) {
            stopForegroundCompat()
            stopSelf()
            return START_NOT_STICKY
        }

        ensureChannel(cfg.lang)
        val notification = buildNotification(cfg, store, now)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        if (BlockEvaluator.isSessionActive(cfg, now) && cfg.session.endsAtEpochMs != null) {
            handler.postDelayed(tickRunnable, 60_000L)
        }

        return START_STICKY
    }

    override fun onDestroy() {
        handler.removeCallbacks(tickRunnable)
        super.onDestroy()
    }

    private fun updateNotification(cfg: BlockConfig, store: BlockRulesStore, now: Long) {
        ensureChannel(cfg.lang)
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        nm.notify(NOTIFICATION_ID, buildNotification(cfg, store, now))
    }

    private fun ensureChannel(lang: String) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        val existing = nm.getNotificationChannel(CHANNEL_ID)
        val channelName = BlockerStringsNative.notificationChannelName(lang)
        if (existing == null) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                channelName,
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                setShowBadge(false)
                enableLights(false)
                enableVibration(false)
                setSound(null, null)
            }
            nm.createNotificationChannel(channel)
        } else if (existing.name != channelName) {
            existing.name = channelName
            nm.createNotificationChannel(existing)
        }
    }

    private fun buildNotification(
        cfg: BlockConfig,
        store: BlockRulesStore,
        now: Long,
    ): Notification {
        val accessibilityOk = SystemAppFilter.isAccessibilityServiceEnabled(this)
        val remainingMs = if (BlockEvaluator.isSessionActive(cfg, now) && cfg.session.endsAtEpochMs != null) {
            (cfg.session.endsAtEpochMs - now).coerceAtLeast(0L)
        } else {
            null
        }

        val contentText = if (!accessibilityOk) {
            BlockerStringsNative.notificationPermissionOff(cfg.lang)
        } else {
            BlockerStringsNative.notificationArmed(cfg.blockedPackages.size, remainingMs, cfg.lang)
        }

        val launchIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            if (!accessibilityOk) {
                putExtra("openBlockerGuide", true)
            }
        }
        val pi = PendingIntent.getActivity(
            this,
            4402,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val smallIconRes = applicationInfo.icon.takeIf { it != 0 }
            ?: android.R.drawable.ic_lock_idle_lock

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(smallIconRes)
            .setContentTitle("Focentia")
            .setContentText(contentText)
            .setContentIntent(pi)
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build()
    }

    private fun stopForegroundCompat() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        } catch (_: Throwable) {
        }
    }

    companion object {
        private const val CHANNEL_ID = "focentia_focus_blocker_status"
        private const val NOTIFICATION_ID = 44010

        fun startOrUpdate(context: Context) {
            val intent = Intent(context.applicationContext, KeepAliveForegroundService::class.java)
            try {
                ContextCompat.startForegroundService(context.applicationContext, intent)
            } catch (_: Throwable) {
                // On Android 12+ if background start is disallowed before Accessibility binds,
                // AccessibilityService will reconcile when active.
            }
        }

        fun stop(context: Context) {
            try {
                context.applicationContext.stopService(
                    Intent(context.applicationContext, KeepAliveForegroundService::class.java)
                )
            } catch (_: Throwable) {
            }
        }
    }
}
