package com.focentia.app.notch

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.DisplayMetrics
import android.view.Choreographer
import android.view.WindowManager
import java.io.ByteArrayOutputStream

/**
 * Exact 1:1 physical-display single-frame MediaProjection controller (Section E1–E2).
 * - Uses full physical display size (maximumWindowMetrics / getRealMetrics), NEVER app-window size.
 * - ImageReader RGBA_8888 with exact rowStride padding handling, cropped to width x height.
 * - Hides pill, pencil, and panel, waits 2 Choreographer frames, then captures a NEW frame.
 * - Only the copy sent to the AI is downscaled (longest side 1600px, same aspect).
 * - Recreates VirtualDisplay/ImageReader cleanly on rotation. Never saves to disk.
 */
object NotchScreenShareManager {

    sealed class CaptureResult {
        data class Ok(val bitmap: Bitmap) : CaptureResult()
        data object NotSharing : CaptureResult()
        data object DiaryBlocked : CaptureResult()
        data object BlackDrmScreen : CaptureResult()
        data object Failed : CaptureResult()
    }

    @Volatile
    var isSharing: Boolean = false
        private set

    @Volatile
    var currentFocentiaRoute: String = ""

    @Volatile
    var pendingMarkedBase64: String? = null

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var currentWidth = 0
    private var currentHeight = 0
    private val mainHandler: Handler by lazy { Handler(Looper.getMainLooper()) }
    private var stateListener: (() -> Unit)? = null

    fun setStateListener(l: (() -> Unit)?) {
        stateListener = l
    }

    /** Returns full physical display dimensions (width, height, densityDpi). */
    fun getPhysicalDisplaySize(context: Context): Triple<Int, Int, Int> {
        val wm = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
        val densityDpi = context.resources.displayMetrics.densityDpi.coerceAtLeast(160)
        if (wm != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                try {
                    val b = wm.maximumWindowMetrics.bounds
                    if (b.width() > 0 && b.height() > 0) {
                        return Triple(b.width(), b.height(), densityDpi)
                    }
                } catch (_: Throwable) {
                }
            }
            try {
                val real = DisplayMetrics()
                @Suppress("DEPRECATION")
                wm.defaultDisplay.getRealMetrics(real)
                if (real.widthPixels > 0 && real.heightPixels > 0) {
                    return Triple(real.widthPixels, real.heightPixels, real.densityDpi.coerceAtLeast(160))
                }
            } catch (_: Throwable) {
            }
        }
        val dm = context.resources.displayMetrics
        return Triple(dm.widthPixels.coerceAtLeast(360), dm.heightPixels.coerceAtLeast(640), densityDpi)
    }

    fun startProjection(context: Context, resultCode: Int, data: Intent) {
        stopProjection(context)
        if (resultCode != Activity.RESULT_OK) return
        val mgr = context.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as? MediaProjectionManager
            ?: return
        val proj = try {
            mgr.getMediaProjection(resultCode, data)
        } catch (_: Throwable) {
            null
        } ?: return

        mediaProjection = proj
        proj.registerCallback(object : MediaProjection.Callback() {
            override fun onStop() {
                mainHandler.post { stopProjection(context) }
            }
        }, mainHandler)

        setupVirtualDisplay(context, proj)
        isSharing = true
        stateListener?.invoke()
    }

    private fun setupVirtualDisplay(context: Context, proj: MediaProjection) {
        try { virtualDisplay?.release() } catch (_: Throwable) {}
        try { imageReader?.close() } catch (_: Throwable) {}

        val (w, h, dpi) = getPhysicalDisplaySize(context)
        currentWidth = w
        currentHeight = h

        // E2: Exact 1:1 physical display resolution — NO downscaling.
        val reader = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 2)
        imageReader = reader
        virtualDisplay = proj.createVirtualDisplay(
            "FocentiaNotchShare",
            w,
            h,
            dpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            reader.surface,
            null,
            mainHandler,
        )
    }

    fun recreateOnRotation(context: Context) {
        val proj = mediaProjection ?: return
        if (!isSharing) return
        val (w, h, _) = getPhysicalDisplaySize(context)
        if (w == currentWidth && h == currentHeight) return
        setupVirtualDisplay(context, proj)
    }

    fun stopProjection(context: Context? = null) {
        isSharing = false
        pendingMarkedBase64 = null
        currentWidth = 0
        currentHeight = 0
        try {
            virtualDisplay?.release()
        } catch (_: Throwable) {
        }
        virtualDisplay = null
        try {
            imageReader?.close()
        } catch (_: Throwable) {
        }
        imageReader = null
        try {
            mediaProjection?.stop()
        } catch (_: Throwable) {
        }
        mediaProjection = null
        context?.let { NotchScreenShareService.stop(it) }
        stateListener?.invoke()
    }

    fun consumePendingMarkedBase64(): String? {
        val v = pendingMarkedBase64
        pendingMarkedBase64 = null
        return v
    }

    fun notifyConsentDismissed() {
        if (!isSharing) {
            mainHandler.post { stateListener?.invoke() }
        }
    }

    private fun waitTwoFrames(action: () -> Unit) {
        try {
            Choreographer.getInstance().postFrameCallback {
                Choreographer.getInstance().postFrameCallback {
                    mainHandler.post(action)
                }
            }
        } catch (_: Throwable) {
            mainHandler.postDelayed(action, 48L)
        }
    }

    fun captureSingleFrameAsync(
        beforeCaptureHideNotch: () -> Unit,
        afterCaptureShowNotch: () -> Unit,
        callback: (CaptureResult) -> Unit,
    ) {
        if (!isSharing || imageReader == null) {
            callback(CaptureResult.NotSharing)
            return
        }
        if (currentFocentiaRoute.equals("diary", ignoreCase = true)) {
            callback(CaptureResult.DiaryBlocked)
            return
        }

        // Flush any stale buffered frame before hiding UI
        try {
            imageReader?.acquireLatestImage()?.close()
        } catch (_: Throwable) {
        }

        beforeCaptureHideNotch()
        // E2: Wait two frames after hiding pill, pencil, and panel, then take a NEW frame.
        waitTwoFrames {
            val reader = imageReader
            val image = try {
                reader?.acquireLatestImage()
            } catch (_: Throwable) {
                null
            }
            afterCaptureShowNotch()

            if (image == null) {
                callback(CaptureResult.Failed)
                return@waitTwoFrames
            }

            val bmp = try {
                val plane = image.planes[0]
                val buffer = plane.buffer
                val pixelStride = plane.pixelStride
                val rowStride = plane.rowStride
                val rowPadding = rowStride - pixelStride * image.width
                val bitmapWidth = image.width + (rowPadding / pixelStride)
                val full = Bitmap.createBitmap(
                    bitmapWidth,
                    image.height,
                    Bitmap.Config.ARGB_8888,
                )
                full.copyPixelsFromBuffer(buffer)
                val cropped = Bitmap.createBitmap(full, 0, 0, image.width, image.height)
                if (full !== cropped) full.recycle()
                cropped
            } catch (_: Throwable) {
                null
            } finally {
                try {
                    image.close()
                } catch (_: Throwable) {
                }
            }

            if (bmp == null) {
                callback(CaptureResult.Failed)
                return@waitTwoFrames
            }
            if (isMostlySolidBlack(bmp)) {
                bmp.recycle()
                callback(CaptureResult.BlackDrmScreen)
                return@waitTwoFrames
            }
            callback(CaptureResult.Ok(bmp))
        }
    }

    /** E2: Only the copy sent to the AI may be downscaled (longest side 1600px, same aspect). */
    fun encodeBitmapToBase64Jpeg(bmp: Bitmap): String {
        val maxSide = 1600
        val longest = maxOf(bmp.width, bmp.height)
        val scale = if (longest > maxSide) maxSide.toFloat() / longest.toFloat() else 1f
        val target = if (scale < 1f) {
            Bitmap.createScaledBitmap(
                bmp,
                (bmp.width * scale).toInt().coerceAtLeast(1),
                (bmp.height * scale).toInt().coerceAtLeast(1),
                true,
            )
        } else bmp
        val baos = ByteArrayOutputStream()
        target.compress(Bitmap.CompressFormat.JPEG, 85, baos)
        if (target !== bmp) target.recycle()
        return Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
    }

    private fun isMostlySolidBlack(bmp: Bitmap): Boolean {
        val w = bmp.width
        val h = bmp.height
        val stepX = (w / 12).coerceAtLeast(1)
        val stepY = (h / 16).coerceAtLeast(1)
        var nonBlack = 0
        var y = 0
        while (y < h) {
            var x = 0
            while (x < w) {
                val px = bmp.getPixel(x, y)
                if (Color.red(px) > 5 || Color.green(px) > 5 || Color.blue(px) > 5) {
                    nonBlack++
                    if (nonBlack >= 4) return false
                }
                x += stepX
            }
            y += stepY
        }
        return true
    }
}
