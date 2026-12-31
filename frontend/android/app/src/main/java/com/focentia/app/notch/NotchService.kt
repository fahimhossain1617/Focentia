package com.focentia.app.notch

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.focentia.app.MainActivity
import com.focentia.app.R
import com.focentia.app.usage.SocialUsageEngine

/**
 * Foreground Service (specialUse) hosting Focentia Notch floating overlay.
 */
class NotchService : Service() {

    @Volatile
    var hasMicrophoneFgsType: Boolean = false
        private set

    private lateinit var store: NotchStore
    private lateinit var overlayManager: NotchOverlayManager
    private lateinit var statusNotchController: NotchBackgroundStatusController

    private val systemReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    SocialUsageEngine.onScreenStateChanged(this@NotchService, false)
                    NotchScreenShareManager.stopProjection(this@NotchService)
                    overlayManager.setScreenInteractive(false)
                }
                Intent.ACTION_SCREEN_ON -> {
                    SocialUsageEngine.onScreenStateChanged(this@NotchService, true)
                    overlayManager.setScreenInteractive(true)
                }
                Intent.ACTION_USER_PRESENT -> {
                    SocialUsageEngine.onScreenStateChanged(this@NotchService, true)
                    overlayManager.setScreenInteractive(true)
                    overlayManager.onUserPresent()
                }
                Intent.ACTION_DATE_CHANGED, Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED -> {
                    SocialUsageEngine.onSystemClockOrDateChanged(this@NotchService)
                    if (::overlayManager.isInitialized) {
                        overlayManager.showOrUpdate(previewMode = false)
                    }
                }
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        store = NotchStore(this)
        overlayManager = NotchOverlayManager(this, store)
        statusNotchController = NotchBackgroundStatusController(this) {
            overlayManager.openGloryAiPanelFromStatusNotch()
        }
        statusNotchController.start()

        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        overlayManager.setScreenInteractive(pm?.isInteractive ?: true)

        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_USER_PRESENT)
            addAction(Intent.ACTION_DATE_CHANGED)
            addAction(Intent.ACTION_TIME_CHANGED)
            addAction(Intent.ACTION_TIMEZONE_CHANGED)
        }
        ContextCompat.registerReceiver(this, systemReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)

        startForegroundSafely(store.loadConfig())
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!::store.isInitialized) {
            store = NotchStore(this)
        }
        if (!::overlayManager.isInitialized) {
            overlayManager = NotchOverlayManager(this, store)
        }

        val cfg = store.loadConfig()
        startForegroundSafely(cfg)

        val isPreview = intent?.action == ACTION_PREVIEW
        val hasActiveJob = NotchJobManager.hasActiveJob()
        if (!cfg.enabled && !isPreview && !hasActiveJob) {
            overlayManager.hide()
            stopSelf()
            return START_NOT_STICKY
        }

        if (NotchPermissionsHelper.hasOverlayPermission(this) && (cfg.enabled || isPreview)) {
            overlayManager.showOrUpdate(previewMode = isPreview)
        }
        return START_STICKY
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (::overlayManager.isInitialized) {
            overlayManager.onConfigurationChanged(newConfig)
        }
    }

    override fun onDestroy() {
        if (::statusNotchController.isInitialized) {
            statusNotchController.stop()
        }
        if (::overlayManager.isInitialized) {
            overlayManager.destroy()
        }
        try {
            unregisterReceiver(systemReceiver)
        } catch (_: Throwable) {
        }
        hasMicrophoneFgsType = false
        instance = null
        super.onDestroy()
    }

    fun refreshOverlay(previewMode: Boolean = false) {
        if (::overlayManager.isInitialized) {
            overlayManager.showOrUpdate(previewMode)
        }
    }

    fun refreshConfigInPlace() {
        if (::overlayManager.isInitialized) {
            overlayManager.refreshConfigInPlace()
        }
    }

    fun setInAppGazeHint(gazeDown: Boolean) {
        if (::overlayManager.isInitialized) {
            overlayManager.setInAppGazeHint(gazeDown)
        }
    }

    fun triggerDebugPreview(action: String?, fakeUsageMinutes: Int?): Boolean {
        if (!::overlayManager.isInitialized) return false
        return overlayManager.triggerDebugPreview(action, fakeUsageMinutes)
    }

    fun showTempPassNotice(
        id: String,
        message: String,
        mood: NotchGloryMood = NotchGloryMood.CARING,
        category: NotchMessageQueue.Category = NotchMessageQueue.Category.WARNING,
        durationMs: Long = 5000L,
    ) {
        if (::overlayManager.isInitialized) {
            overlayManager.showTempPassNotice(id, message, mood, category, durationMs)
        }
    }

    fun updateForegroundForVoice(): Boolean {
        val hasMic = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (hasMicrophoneFgsType && hasMic) {
            return true
        }
        return startForegroundSafely(store.loadConfig(), requireMicType = true)
    }

    fun stopVoiceForOwnerSwitch() {
        if (::overlayManager.isInitialized) {
            overlayManager.stopVoiceForOwnerSwitch()
        }
    }

    fun setFocentiaInFront(inFront: Boolean) {
        if (::statusNotchController.isInitialized) {
            statusNotchController.setFocentiaInFront(inFront)
        }
    }

    fun notifySocialAlertForStatusNotch(text: String) {
        if (::statusNotchController.isInitialized) {
            statusNotchController.showSocialAlert(text)
        }
    }

    private fun startForegroundSafely(
        cfg: NotchConfig,
        requireMicType: Boolean = false,
        jobLabel: String? = null,
    ): Boolean {
        val notification = buildOngoingNotification(cfg, jobLabel)
        val hasMic = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                val includeMic = hasMic && (requireMicType || hasMicrophoneFgsType)
                val fgsTypes = if (includeMic) {
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                } else {
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                }
                ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, fgsTypes)
                hasMicrophoneFgsType = includeMic
                !requireMicType || includeMic
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val includeMic = hasMic && (requireMicType || hasMicrophoneFgsType)
                val fgsTypes = if (includeMic) {
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                } else {
                    0
                }
                ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, fgsTypes)
                hasMicrophoneFgsType = includeMic
                !requireMicType || includeMic
            } else {
                startForeground(NOTIFICATION_ID, notification)
                if (requireMicType && hasMic) {
                    hasMicrophoneFgsType = true
                }
                !requireMicType || hasMic
            }
        } catch (err: Throwable) {
            android.util.Log.e("NotchService", "startForegroundSafely(requireMicType=$requireMicType) failed: ${err.javaClass.simpleName}: ${err.message}")
            hasMicrophoneFgsType = false
            // Fallback to specialUse only if microphone FGS upgrade is blocked from background
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    ServiceCompat.startForeground(
                        this,
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
                    )
                } else {
                    startForeground(NOTIFICATION_ID, notification)
                }
            } catch (_: Throwable) {
            }
            !requireMicType
        }
    }

    private fun updateNotificationText(label: String?) {
        try {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            nm.notify(NOTIFICATION_ID, buildOngoingNotification(store.loadConfig(), label))
        } catch (_: Throwable) {
        }
    }

    private fun buildOngoingNotification(cfg: NotchConfig, jobLabel: String? = null): Notification {
        val isBn = cfg.language == "bn"
        ensureChannel(isBn)

        val launchIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra("notch_route", if (!jobLabel.isNullOrBlank()) "ai-agent" else "settings_notch")
        }
        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
        val contentIntent = PendingIntent.getActivity(this, 4501, launchIntent, piFlags)

        val contentText = when {
            !jobLabel.isNullOrBlank() -> jobLabel
            isBn -> "ফ্লোটিং নচ চালু আছে"
            else -> "Floating notch is active"
        }

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_focentia)
            .setContentTitle(if (!jobLabel.isNullOrBlank()) "Glory AI" else if (isBn) "Focentia নচ" else "Focentia Notch")
            .setContentText(contentText)
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(contentIntent)
            .build()
    }

    private fun ensureChannel(isBn: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        val channel = NotificationChannel(
            CHANNEL_ID,
            if (isBn) "Focentia নচ" else "Focentia Notch",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = if (isBn) {
                "ফ্লোটিং নচ চালু রাখার জন্য নীরব নোটিফিকেশন"
            } else {
                "Quiet ongoing notice to keep Focentia Notch running"
            }
            setShowBadge(false)
        }
        nm.createNotificationChannel(channel)
    }

    companion object {
        private const val CHANNEL_ID = "focentia_notch_service"
        const val NOTIFICATION_ID = 4501
        const val ACTION_SYNC = "com.focentia.app.notch.SYNC"
        const val ACTION_PREVIEW = "com.focentia.app.notch.PREVIEW"
        const val ACTION_JOB_ACTIVE = "com.focentia.app.notch.JOB_ACTIVE"

        @Volatile
        var instance: NotchService? = null
            private set

        @Volatile
        var jobActiveFlag: Boolean = false
            private set

        fun setJobActive(context: Context, active: Boolean, label: String) {
            jobActiveFlag = active
            val appCtx = context.applicationContext
            val svc = instance
            if (active) {
                if (svc != null) {
                    svc.updateNotificationText(label.ifBlank { "Thinking…" })
                } else {
                    val intent = Intent(appCtx, NotchService::class.java).apply {
                        action = ACTION_JOB_ACTIVE
                    }
                    try {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            ContextCompat.startForegroundService(appCtx, intent)
                        } else {
                            appCtx.startService(intent)
                        }
                    } catch (_: Throwable) {
                    }
                }
            } else {
                val cfg = NotchStore(appCtx).loadConfig()
                if (svc != null) {
                    svc.updateNotificationText(null)
                    if (!cfg.enabled) {
                        svc.stopSelf()
                    }
                }
            }
        }

        fun updateJobNotificationLabel(context: Context, label: String) {
            if (label.isBlank()) return
            instance?.updateNotificationText(label)
        }

        fun showTempPassNotice(
            id: String,
            message: String,
            mood: NotchGloryMood = NotchGloryMood.CARING,
            category: NotchMessageQueue.Category = NotchMessageQueue.Category.WARNING,
            durationMs: Long = 5000L,
        ) {
            instance?.showTempPassNotice(id, message, mood, category, durationMs)
        }

        fun syncServiceState(context: Context, preview: Boolean = false) {
            val appCtx = context.applicationContext
            val store = NotchStore(appCtx)
            val cfg = store.loadConfig()
            val shouldRun = (cfg.enabled || preview) && NotchPermissionsHelper.hasOverlayPermission(appCtx)

            if (!shouldRun) {
                instance?.overlayManager?.hide()
                try {
                    appCtx.stopService(Intent(appCtx, NotchService::class.java))
                } catch (_: Throwable) {
                }
                return
            }

            val svc = instance
            if (svc != null) {
                svc.refreshOverlay(previewMode = preview)
                return
            }

            val intent = Intent(appCtx, NotchService::class.java).apply {
                action = if (preview) ACTION_PREVIEW else ACTION_SYNC
            }
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ContextCompat.startForegroundService(appCtx, intent)
                } else {
                    appCtx.startService(intent)
                }
            } catch (_: Throwable) {
            }
        }
    }
}
