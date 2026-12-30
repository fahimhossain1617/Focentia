package com.focentia.app.notch

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.Image
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.util.Base64
import android.util.DisplayMetrics
import android.view.Choreographer
import android.view.WindowManager
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt

/**
 * Exact 1:1 physical-display single-frame MediaProjection controller (Section E1–E2).
 * - Uses full physical display size (maximumWindowMetrics / getRealMetrics), NEVER app-window size.
 * - ImageReader RGBA_8888 with exact rowStride padding handling, cropped to width x height.
 * - Maintains an in-memory cached copy of the latest valid non-black frame (`lastValidBitmap`) so
 *   static screens (e.g. idle PDFs where VirtualDisplay emits no new frame) still attach cleanly.
 * - Hides pill, pencil, and panel, waits 2 Choreographer frames, then captures a fresh frame or
 *   falls back to the cached frame when VirtualDisplay produces null.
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

    enum class StaticFallbackDecision {
        USE_FRESH_FRAME,
        USE_CACHED_FRAME,
        BLOCK_DIARY,
        FAIL_NO_FRAME,
    }

    @Volatile
    var isSharing: Boolean = false
        private set

    @Volatile
    private var _currentFocentiaRoute: String = ""

    var currentFocentiaRoute: String
        get() = _currentFocentiaRoute
        set(value) {
            _currentFocentiaRoute = value
            if (value.equals("diary", ignoreCase = true)) {
                clearCachedBitmap()
            }
        }

    @Volatile
    var pendingMarkedBase64: String? = null

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var currentWidth = 0
    private var currentHeight = 0
    private val mainHandler: Handler by lazy { Handler(Looper.getMainLooper()) }
    private var captureThread: HandlerThread? = null
    private var captureHandler: Handler? = null
    private var stateListener: (() -> Unit)? = null

    private val cacheLock = Any()
    @Volatile
    private var lastValidBitmap: Bitmap? = null
    @Volatile
    private var captureInProgress: Boolean = false

    fun setStateListener(l: (() -> Unit)?) {
        stateListener = l
    }

    private fun ensureCaptureHandler(): Handler {
        captureHandler?.let { return it }
        val t = HandlerThread("FocentiaScreenCache").apply { start() }
        captureThread = t
        return Handler(t.looper).also { captureHandler = it }
    }

    private fun clearCachedBitmap() {
        synchronized(cacheLock) {
            val prev = lastValidBitmap
            lastValidBitmap = null
            if (prev != null && !prev.isRecycled) {
                try {
                    prev.recycle()
                } catch (_: Throwable) {
                }
            }
        }
    }

    private fun cacheValidBitmap(bmp: Bitmap) {
        if (!isSharing || _currentFocentiaRoute.equals("diary", ignoreCase = true) || bmp.isRecycled) {
            return
        }
        val copy = try {
            bmp.copy(Bitmap.Config.ARGB_8888, false)
        } catch (_: Throwable) {
            null
        } ?: return
        synchronized(cacheLock) {
            if (!isSharing || _currentFocentiaRoute.equals("diary", ignoreCase = true)) {
                copy.recycle()
                return
            }
            val prev = lastValidBitmap
            lastValidBitmap = copy
            if (prev != null && prev !== copy && !prev.isRecycled) {
                try {
                    prev.recycle()
                } catch (_: Throwable) {
                }
            }
        }
    }

    private fun getCachedBitmapCopy(): Bitmap? {
        if (_currentFocentiaRoute.equals("diary", ignoreCase = true)) return null
        synchronized(cacheLock) {
            val cached = lastValidBitmap ?: return null
            if (cached.isRecycled) {
                lastValidBitmap = null
                return null
            }
            return try {
                cached.copy(Bitmap.Config.ARGB_8888, false)
            } catch (_: Throwable) {
                null
            }
        }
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

        isSharing = true
        setupVirtualDisplay(context, proj)
        stateListener?.invoke()
    }

    private fun setupVirtualDisplay(context: Context, proj: MediaProjection) {
        clearCachedBitmap()
        try { virtualDisplay?.release() } catch (_: Throwable) {}
        try { imageReader?.close() } catch (_: Throwable) {}

        val (w, h, dpi) = getPhysicalDisplaySize(context)
        currentWidth = w
        currentHeight = h

        // E2: Exact 1:1 physical display resolution — NO downscaling.
        val reader = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 2)
        val bgHandler = ensureCaptureHandler()
        reader.setOnImageAvailableListener({ r ->
            if (!isSharing || captureInProgress) return@setOnImageAvailableListener
            val img = try {
                r.acquireLatestImage()
            } catch (_: Throwable) {
                null
            } ?: return@setOnImageAvailableListener
            val bmp = bitmapFromImage(img) ?: return@setOnImageAvailableListener
            if (!_currentFocentiaRoute.equals("diary", ignoreCase = true) && !isMostlySolidBlack(bmp)) {
                cacheValidBitmap(bmp)
            }
            bmp.recycle()
        }, bgHandler)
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

        // Proactively drain an initial frame if VirtualDisplay produces one right away
        mainHandler.postDelayed({
            if (!isSharing || captureInProgress) return@postDelayed
            bgHandler.post {
                if (!isSharing || captureInProgress) return@post
                val img = try {
                    imageReader?.acquireLatestImage()
                } catch (_: Throwable) {
                    null
                } ?: return@post
                val bmp = bitmapFromImage(img) ?: return@post
                if (!_currentFocentiaRoute.equals("diary", ignoreCase = true) && !isMostlySolidBlack(bmp)) {
                    cacheValidBitmap(bmp)
                }
                bmp.recycle()
            }
        }, 120L)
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
        captureInProgress = false
        pendingMarkedBase64 = null
        currentWidth = 0
        currentHeight = 0
        try {
            virtualDisplay?.release()
        } catch (_: Throwable) {
        }
        virtualDisplay = null
        try {
            imageReader?.setOnImageAvailableListener(null, null)
            imageReader?.close()
        } catch (_: Throwable) {
        }
        imageReader = null
        clearCachedBitmap()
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

    private fun bitmapFromImage(image: Image): Bitmap? {
        return try {
            val planes = image.planes
            if (planes.isEmpty()) return null
            val plane = planes[0]
            val buffer = plane.buffer
            val pixelStride = plane.pixelStride
            val rowStride = plane.rowStride
            if (pixelStride <= 0 || image.width <= 0 || image.height <= 0) return null
            val rowPadding = (rowStride - pixelStride * image.width).coerceAtLeast(0)
            val bitmapWidth = image.width + (rowPadding / pixelStride)
            val full = Bitmap.createBitmap(
                bitmapWidth,
                image.height,
                Bitmap.Config.ARGB_8888,
            )
            buffer.rewind()
            full.copyPixelsFromBuffer(buffer)
            if (bitmapWidth == image.width) {
                full
            } else {
                val cropped = Bitmap.createBitmap(full, 0, 0, image.width, image.height)
                full.recycle()
                cropped
            }
        } catch (_: Throwable) {
            null
        } finally {
            try {
                image.close()
            } catch (_: Throwable) {
            }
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
        if (_currentFocentiaRoute.equals("diary", ignoreCase = true)) {
            clearCachedBitmap()
            callback(CaptureResult.DiaryBlocked)
            return
        }

        // Preserve any already-buffered valid frame in cache before hiding UI
        try {
            val preImage = imageReader?.acquireLatestImage()
            if (preImage != null) {
                val preBmp = bitmapFromImage(preImage)
                if (preBmp != null) {
                    if (!isMostlySolidBlack(preBmp)) {
                        cacheValidBitmap(preBmp)
                    }
                    preBmp.recycle()
                }
            }
        } catch (_: Throwable) {
        }

        captureInProgress = true
        beforeCaptureHideNotch()
        // E2: Wait two frames after hiding pill, pencil, and panel, then take a NEW frame,
        // falling back cleanly to lastValidBitmap when static screens emit no new frame.
        waitTwoFrames {
            val reader = imageReader
            val image = try {
                reader?.acquireLatestImage()
            } catch (_: Throwable) {
                null
            }
            captureInProgress = false
            afterCaptureShowNotch()

            if (_currentFocentiaRoute.equals("diary", ignoreCase = true)) {
                try { image?.close() } catch (_: Throwable) {}
                clearCachedBitmap()
                callback(CaptureResult.DiaryBlocked)
                return@waitTwoFrames
            }

            val freshBmp = if (image != null) bitmapFromImage(image) else null
            if (freshBmp != null) {
                if (isMostlySolidBlack(freshBmp)) {
                    freshBmp.recycle()
                    clearCachedBitmap()
                    callback(CaptureResult.BlackDrmScreen)
                    return@waitTwoFrames
                }
                cacheValidBitmap(freshBmp)
                callback(CaptureResult.Ok(freshBmp))
                return@waitTwoFrames
            }

            val cachedCopy = getCachedBitmapCopy()
            if (cachedCopy != null) {
                if (isMostlySolidBlack(cachedCopy)) {
                    cachedCopy.recycle()
                    clearCachedBitmap()
                    callback(CaptureResult.BlackDrmScreen)
                } else {
                    callback(CaptureResult.Ok(cachedCopy))
                }
                return@waitTwoFrames
            }

            callback(CaptureResult.Failed)
        }
    }

    /** E2: Only the copy sent to the AI may be downscaled (longest side 1600px, same aspect). */
    fun encodeBitmapToBase64Jpeg(
        bmp: Bitmap,
        maxSide: Int = 1600,
        quality: Int = 84,
    ): String {
        val (targetW, targetH) = computeScaledDimensions(bmp.width, bmp.height, maxSide)
        val target = if (targetW != bmp.width || targetH != bmp.height) {
            Bitmap.createScaledBitmap(bmp, targetW, targetH, true)
        } else {
            bmp
        }
        val baos = ByteArrayOutputStream()
        target.compress(Bitmap.CompressFormat.JPEG, quality.coerceIn(1, 100), baos)
        if (target !== bmp) target.recycle()
        return Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
    }

    fun computeScaledDimensions(width: Int, height: Int, maxSide: Int = 1600): Pair<Int, Int> {
        val safeW = width.coerceAtLeast(1)
        val safeH = height.coerceAtLeast(1)
        val longest = maxOf(safeW, safeH)
        if (longest <= maxSide || maxSide <= 0) return safeW to safeH
        val scale = maxSide.toFloat() / longest.toFloat()
        return (safeW * scale).roundToInt().coerceAtLeast(1) to (safeH * scale).roundToInt().coerceAtLeast(1)
    }

    fun resolveStaticFallbackDecision(
        route: String,
        hasFreshFrame: Boolean,
        hasCachedFrame: Boolean,
    ): StaticFallbackDecision {
        if (route.equals("diary", ignoreCase = true)) {
            return StaticFallbackDecision.BLOCK_DIARY
        }
        if (hasFreshFrame) return StaticFallbackDecision.USE_FRESH_FRAME
        if (hasCachedFrame) return StaticFallbackDecision.USE_CACHED_FRAME
        return StaticFallbackDecision.FAIL_NO_FRAME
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
