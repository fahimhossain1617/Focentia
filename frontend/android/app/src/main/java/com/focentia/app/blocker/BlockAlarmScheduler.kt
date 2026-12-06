package com.focentia.app.blocker

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import java.util.TimeZone

/**
 * Coordinates AlarmManager boundary wakeups (session end, schedule start/end)
 * and KeepAliveForegroundService lifecycle.
 */
object BlockAlarmScheduler {

    private const val ALARM_REQUEST_CODE = 4401

    fun reconcile(context: Context) {
        val appContext = context.applicationContext
        val store = BlockRulesStore(appContext)
        val now = System.currentTimeMillis()
        store.purgeExpired(now)
        val cfg = store.loadConfig(now)

        val alarmManager = appContext.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
        val intent = Intent(appContext, BlockAlarmReceiver::class.java)
        val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val pi = PendingIntent.getBroadcast(appContext, ALARM_REQUEST_CODE, intent, pendingFlags)

        val nextBoundary = BlockEvaluator.computeNextBoundaryEpochMs(now, TimeZone.getDefault(), cfg)
        if (alarmManager != null) {
            if (nextBoundary != null) {
                scheduleBoundaryAlarm(alarmManager, nextBoundary, pi)
            } else {
                try {
                    alarmManager.cancel(pi)
                } catch (_: Throwable) {
                }
            }
        }

        if (BlockEvaluator.isAnyRuleArmed(cfg, now)) {
            KeepAliveForegroundService.startOrUpdate(appContext)
        } else {
            KeepAliveForegroundService.stop(appContext)
        }
    }

    private fun scheduleBoundaryAlarm(
        alarmManager: AlarmManager,
        triggerAtMs: Long,
        pi: PendingIntent,
    ) {
        val canExact = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                alarmManager.canScheduleExactAlarms()
            } catch (_: Throwable) {
                false
            }
        } else {
            true
        }

        try {
            if (canExact) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
                } else {
                    alarmManager.setExact(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
                }
            } else {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
                } else {
                    alarmManager.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
                }
            }
        } catch (_: SecurityException) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
                } else {
                    alarmManager.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
                }
            } catch (_: Throwable) {
            }
        } catch (_: Throwable) {
        }
    }
}
