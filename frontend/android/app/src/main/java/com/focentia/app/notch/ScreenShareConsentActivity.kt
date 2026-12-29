package com.focentia.app.notch

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

/**
 * Translucent system-prompt trampoline for Screen Share (Section E1).
 * Directly requests RECORD_AUDIO (if missing) and then launches the OS MediaProjection
 * prompt without any intermediate custom bottom sheet or scrim.
 */
class ScreenShareConsentActivity : Activity() {

    private var didStartProjection = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState != null) return

        val hasMic = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED

        if (!hasMic) {
            ActivityCompat.requestPermissions(
                this,
                arrayOf(Manifest.permission.RECORD_AUDIO),
                REQ_MIC,
            )
        } else {
            launchProjectionPrompt()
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
            if (granted) {
                launchProjectionPrompt()
            } else {
                val isBn = NotchStore(this).loadConfig().language == "bn"
                Toast.makeText(
                    applicationContext,
                    if (isBn) "স্ক্রিন শেয়ারের জন্য মাইক্রোফোন অনুমতি প্রয়োজন।" else "Microphone permission is required for Screen Share.",
                    Toast.LENGTH_SHORT,
                ).show()
                finish()
            }
        }
    }

    private fun launchProjectionPrompt() {
        val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as? MediaProjectionManager
        if (mgr == null) {
            finish()
            return
        }
        try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                mgr.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay())
            } else {
                mgr.createScreenCaptureIntent()
            }
            @Suppress("DEPRECATION")
            startActivityForResult(intent, REQ_CAPTURE)
        } catch (_: Throwable) {
            finish()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_CAPTURE && resultCode == RESULT_OK && data != null) {
            didStartProjection = true
            NotchScreenShareService.start(this, resultCode, data)
        }
        finish()
    }

    override fun onDestroy() {
        super.onDestroy()
        if (isFinishing && !didStartProjection) {
            NotchScreenShareManager.notifyConsentDismissed()
        }
    }

    companion object {
        private const val REQ_CAPTURE = 7102
        private const val REQ_MIC = 7103

        fun launch(context: Context) {
            val intent = Intent(context.applicationContext, ScreenShareConsentActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS
            }
            context.applicationContext.startActivity(intent)
        }
    }
}
