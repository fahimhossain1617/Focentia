package com.focentia.app.notch

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

/**
 * Visible translucent Activity solely for requesting runtime RECORD_AUDIO permission
 * and upgrading NotchService to microphone FGS type from a foregrounded Activity on Android 14+.
 * Adds zero new permissions to AndroidManifest.xml.
 */
class NotchMicPermissionActivity : Activity() {

    private var pendingAlreadyGrantedUpgrade = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            pendingAlreadyGrantedUpgrade = true
            return
        }
        ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.RECORD_AUDIO), REQ_MIC)
    }

    override fun onResume() {
        super.onResume()
        if (pendingAlreadyGrantedUpgrade) {
            window?.decorView?.postDelayed({
                if (pendingAlreadyGrantedUpgrade && !isFinishing && !isDestroyed) {
                    pendingAlreadyGrantedUpgrade = false
                    deliverResult(true)
                }
            }, 220L)
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && pendingAlreadyGrantedUpgrade && !isFinishing && !isDestroyed) {
            pendingAlreadyGrantedUpgrade = false
            deliverResult(true)
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_MIC) {
            val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
            deliverResult(granted)
        }
    }

    override fun onDestroy() {
        val cb = pendingCallback
        if (cb != null && isFinishing) {
            pendingCallback = null
            try {
                cb.invoke(false)
            } catch (_: Throwable) {
            }
        }
        super.onDestroy()
    }

    private fun deliverResult(granted: Boolean) {
        val cb = pendingCallback
        pendingCallback = null
        var finalOk = granted
        try {
            if (granted) {
                val svc = NotchService.instance
                if (svc != null) {
                    val upgraded = svc.updateForegroundForVoice()
                    finalOk = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                        upgraded && svc.hasMicrophoneFgsType
                    } else {
                        upgraded
                    }
                }
            }
        } catch (_: Throwable) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE &&
                NotchService.instance?.hasMicrophoneFgsType != true
            ) {
                finalOk = false
            }
        }
        finish()
        overridePendingTransition(0, 0)
        try {
            cb?.invoke(finalOk)
        } catch (_: Throwable) {
        }
    }

    companion object {
        private const val REQ_MIC = 4602

        @Volatile
        private var pendingCallback: ((Boolean) -> Unit)? = null

        fun request(context: Context, onResult: (Boolean) -> Unit) {
            ensureMicPermissionAndFgs(context, onResult)
        }

        fun ensureMicPermissionAndFgs(context: Context, onResult: (Boolean) -> Unit) {
            val appCtx = context.applicationContext
            val hasMic = ContextCompat.checkSelfPermission(
                appCtx,
                Manifest.permission.RECORD_AUDIO
            ) == PackageManager.PERMISSION_GRANTED
            val needsFgsUpgrade =
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE &&
                    NotchService.instance?.let { !it.hasMicrophoneFgsType } == true

            if (hasMic && !needsFgsUpgrade) {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    NotchService.instance?.updateForegroundForVoice()
                }
                onResult(true)
                return
            }

            val prev = pendingCallback
            pendingCallback = onResult
            if (prev != null) {
                try {
                    prev.invoke(false)
                } catch (_: Throwable) {
                }
            }
            try {
                val intent = Intent(appCtx, NotchMicPermissionActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
                }
                appCtx.startActivity(intent)
            } catch (_: Throwable) {
                pendingCallback = null
                onResult(false)
            }
        }
    }
}
