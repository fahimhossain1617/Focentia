package com.focentia.app.studypages

import android.app.Activity
import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.pdf.PdfDocument
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintManager
import android.provider.MediaStore
import android.util.Base64
import android.util.Log
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.Collections
import java.util.WeakHashMap
import kotlin.math.ceil
import kotlin.math.max

data class PrintStageResult(
    val folderPath: String,
    val filePath: String,
)

data class SaveNotePdfOutcome(
    val savedToDownloads: Boolean,
    val uri: String?,
    val fallbackTempPdfPath: String?,
    val renderPath: String,
)

/**
 * Native Android Print & Save-as-PDF engine (Problem 6).
 *
 * - Stages HTML + page images in cache/print/<jobId>/ (never sends multi-MB base64 strings over bridge).
 * - Creates headless WebView on main thread, waits for document.fonts.ready JS callback.
 * - Direct Print: PrintManager + WebView.createPrintDocumentAdapter with strong reference retention
 *   until PrintDocumentAdapter.onFinish() (prevents silent GC cancellation bug).
 * - Save as PDF: MediaStore.Downloads on Android 10+ (zero permissions) or SAF fallback on Android <= 9.
 * - Automatic 200 DPI (1654x2339) bitmap-canvas PDF fallback if vector draw fails; logs which path ran.
 * - Privacy: deletes cache/print/<jobId>/ on finish/cancel/error and sweeps stale folders on app start.
 */
object StudyPrintHelper {
    private const val TAG = "FocentiaPrint"
    private const val PRINT_ROOT = "print"
    private const val A4_WIDTH_PT = 595
    private const val A4_HEIGHT_PT = 842
    private const val WEB_A4_WIDTH_PX = 794
    private const val WEB_A4_HEIGHT_PX = 1123
    private const val FALLBACK_200DPI_W = 1654
    private const val FALLBACK_200DPI_H = 2339

    // Strong references held until PrintDocumentAdapter.onFinish() so Android PrintManager never drops the job
    private val activePrintRetainers = Collections.synchronizedSet(mutableSetOf<Any>())

    fun sweepStalePrintFolders(context: Context) {
        try {
            val root = File(context.cacheDir, PRINT_ROOT)
            if (root.exists() && root.isDirectory) {
                root.deleteRecursively()
                Log.i(TAG, "Swept stale print cache folder on startup.")
            }
        } catch (t: Throwable) {
            Log.w(TAG, "Could not sweep stale print cache: ${t.message}")
        }
    }

    fun deleteJobFolder(folderPath: String?) {
        if (folderPath.isNullOrBlank()) return
        try {
            val dir = File(folderPath)
            if (dir.exists() && dir.absolutePath.contains(File.separator + PRINT_ROOT + File.separator)) {
                dir.deleteRecursively()
            }
        } catch (_: Throwable) {
        }
    }

    private fun sanitizeSegment(raw: String): String {
        return raw.replace(Regex("[^a-zA-Z0-9._-]"), "_").take(80).ifEmpty { "file" }
    }

    fun sanitizePdfDisplayName(raw: String?): String {
        val cleaned = (raw ?: "Note - Focentia.pdf")
            .trim()
            .replace(Regex("[^\\p{L}\\p{M}\\p{N}\\s._-]"), "")
            .replace(Regex("\\s+"), " ")
            .take(90)
            .ifEmpty { "Note - Focentia" }
        return if (cleaned.lowercase().endsWith(".pdf")) cleaned else "$cleaned.pdf"
    }

    fun stageAsset(
        context: Context,
        jobId: String,
        fileName: String,
        content: String,
        isBase64: Boolean,
    ): PrintStageResult {
        val safeJob = sanitizeSegment(jobId)
        val safeFile = sanitizeSegment(fileName)
        val jobDir = File(File(context.cacheDir, PRINT_ROOT), safeJob)
        if (!jobDir.exists()) {
            jobDir.mkdirs()
        }
        val outFile = File(jobDir, safeFile)
        if (isBase64) {
            val clean = content.substringAfter("base64,", content).trim()
            val bytes = Base64.decode(clean, Base64.DEFAULT)
            FileOutputStream(outFile).use { fos ->
                fos.write(bytes)
                fos.flush()
            }
        } else {
            outFile.writeText(content, Charsets.UTF_8)
        }
        return PrintStageResult(
            folderPath = jobDir.absolutePath,
            filePath = outFile.absolutePath,
        )
    }

    private fun preparePrintWebView(
        context: Context,
        folderPath: String,
        onReady: (WebView) -> Unit,
        onError: (Throwable) -> Unit,
    ) {
        val mainHandler = Handler(Looper.getMainLooper())
        mainHandler.post {
            val indexFile = File(folderPath, "index.html")
            if (!indexFile.exists()) {
                onError(IllegalStateException("Print HTML not found in staged folder."))
                return@post
            }

            var webView: WebView? = null
            var triggered = false

            fun fireReadyOnce() {
                if (triggered) return
                triggered = true
                val wv = webView
                if (wv != null) {
                    onReady(wv)
                }
            }

            try {
                val wv = WebView(context)
                webView = wv
                wv.setBackgroundColor(Color.WHITE)
                wv.settings.apply {
                    javaScriptEnabled = true
                    allowFileAccess = true
                    @Suppress("DEPRECATION")
                    allowFileAccessFromFileURLs = false
                    @Suppress("DEPRECATION")
                    allowUniversalAccessFromFileURLs = false
                    allowContentAccess = false
                    cacheMode = WebSettings.LOAD_NO_CACHE
                    defaultTextEncodingName = "UTF-8"
                    loadWithOverviewMode = false
                    useWideViewPort = false
                }

                val widthSpec = View.MeasureSpec.makeMeasureSpec(WEB_A4_WIDTH_PX, View.MeasureSpec.EXACTLY)
                val heightSpec = View.MeasureSpec.makeMeasureSpec(WEB_A4_HEIGHT_PX, View.MeasureSpec.EXACTLY)
                wv.measure(widthSpec, heightSpec)
                wv.layout(0, 0, WEB_A4_WIDTH_PX, WEB_A4_HEIGHT_PX)

                wv.addJavascriptInterface(object {
                    @JavascriptInterface
                    fun onReady() {
                        mainHandler.post { fireReadyOnce() }
                    }
                }, "FocentiaPrintReady")

                wv.webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView?, url: String?) {
                        // Fallback trigger if JS callback hasn't fired within 900ms after page load
                        mainHandler.postDelayed({ fireReadyOnce() }, 900L)
                    }
                }

                // Hard safety timeout so printing never hangs
                mainHandler.postDelayed({ fireReadyOnce() }, 4500L)

                wv.loadUrl("file://${indexFile.absolutePath}")
            } catch (t: Throwable) {
                try {
                    webView?.destroy()
                } catch (_: Throwable) {
                }
                onError(t)
            }
        }
    }

    /**
     * Launches Android's system PrintManager dialog with A4 portrait and zero margins.
     * Retains strong references to WebView + PrintDocumentAdapter until onFinish(), then wipes temp folder.
     */
    fun printNote(
        activity: Activity,
        jobName: String,
        folderPath: String,
        onStarted: () -> Unit,
        onError: (Throwable) -> Unit,
    ) {
        val safeJobName = sanitizePdfDisplayName(jobName).removeSuffix(".pdf")
        preparePrintWebView(
            context = activity,
            folderPath = folderPath,
            onReady = { webView ->
                try {
                    val printManager = activity.getSystemService(Context.PRINT_SERVICE) as? PrintManager
                        ?: throw IllegalStateException("Android PrintManager unavailable")

                    val innerAdapter = webView.createPrintDocumentAdapter(safeJobName)
                    val holder = object {
                        val retainedWebView: WebView = webView
                        val retainedInner: PrintDocumentAdapter = innerAdapter
                    }
                    activePrintRetainers.add(holder)

                    val wrappedAdapter = object : PrintDocumentAdapter() {
                        override fun onStart() {
                            innerAdapter.onStart()
                        }

                        override fun onLayout(
                            oldAttributes: PrintAttributes?,
                            newAttributes: PrintAttributes?,
                            cancellationSignal: CancellationSignal?,
                            callback: LayoutResultCallback?,
                            extras: Bundle?,
                        ) {
                            innerAdapter.onLayout(oldAttributes, newAttributes, cancellationSignal, callback, extras)
                        }

                        override fun onWrite(
                            pages: Array<out PageRange>?,
                            destination: ParcelFileDescriptor?,
                            cancellationSignal: CancellationSignal?,
                            callback: WriteResultCallback?,
                        ) {
                            innerAdapter.onWrite(pages, destination, cancellationSignal, callback)
                        }

                        override fun onFinish() {
                            try {
                                innerAdapter.onFinish()
                            } finally {
                                activePrintRetainers.remove(holder)
                                Handler(Looper.getMainLooper()).post {
                                    try {
                                        holder.retainedWebView.destroy()
                                    } catch (_: Throwable) {
                                    }
                                    deleteJobFolder(folderPath)
                                }
                            }
                        }
                    }

                    val attrs = PrintAttributes.Builder()
                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                        .setResolution(PrintAttributes.Resolution("focentia_a4", "A4", 300, 300))
                        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                        .build()

                    printManager.print(safeJobName, wrappedAdapter, attrs)
                    Log.i(TAG, "Launched Android PrintManager job='$safeJobName' (vector WebView path).")
                    onStarted()
                } catch (t: Throwable) {
                    try {
                        webView.destroy()
                    } catch (_: Throwable) {
                    }
                    deleteJobFolder(folderPath)
                    onError(t)
                }
            },
            onError = { err ->
                deleteJobFolder(folderPath)
                onError(err)
            }
        )
    }

    /**
     * Renders the staged HTML into a multi-page A4 PDF (vector WebView draw primary,
     * 200 DPI bitmap canvas fallback if vector draw fails) and writes directly to
     * Downloads via MediaStore (Android 10+, zero permissions) or returns a temp PDF for SAF.
     */
    fun saveNotePdf(
        context: Context,
        fileName: String,
        folderPath: String,
        onSuccess: (SaveNotePdfOutcome) -> Unit,
        onError: (Throwable) -> Unit,
    ) {
        val safeFileName = sanitizePdfDisplayName(fileName)
        preparePrintWebView(
            context = context,
            folderPath = folderPath,
            onReady = { webView ->
                try {
                    val contentHeightCss = max(WEB_A4_HEIGHT_PX, webView.contentHeight)
                    val totalPages = max(
                        1,
                        ceil(contentHeightCss.toDouble() / WEB_A4_HEIGHT_PX.toDouble()).toInt()
                    ).coerceAtMost(120)

                    val fullHeightPx = totalPages * WEB_A4_HEIGHT_PX
                    val widthSpec = View.MeasureSpec.makeMeasureSpec(WEB_A4_WIDTH_PX, View.MeasureSpec.EXACTLY)
                    val heightSpec = View.MeasureSpec.makeMeasureSpec(fullHeightPx, View.MeasureSpec.EXACTLY)
                    webView.measure(widthSpec, heightSpec)
                    webView.layout(0, 0, WEB_A4_WIDTH_PX, fullHeightPx)

                    val tempPdf = File(context.cacheDir, "focentia_pdf_${System.currentTimeMillis()}.pdf")
                    var renderPath = "webview_vector"

                    try {
                        renderWebViewVectorPdf(webView, totalPages, tempPdf)
                    } catch (vectorErr: Throwable) {
                        Log.w(TAG, "Vector WebView PDF failed (${vectorErr.message}); switching to 200 DPI canvas fallback.")
                        renderPath = "canvas_200dpi_fallback"
                        renderWebViewBitmapFallbackPdf(webView, totalPages, tempPdf)
                    }

                    try {
                        webView.destroy()
                    } catch (_: Throwable) {
                    }
                    deleteJobFolder(folderPath)

                    Log.i(TAG, "Generated PDF '$safeFileName' via $renderPath (${tempPdf.length()} bytes, $totalPages pages).")

                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        val savedUri = writePdfToMediaStoreDownloads(context, tempPdf, safeFileName)
                        tempPdf.delete()
                        onSuccess(
                            SaveNotePdfOutcome(
                                savedToDownloads = true,
                                uri = savedUri,
                                fallbackTempPdfPath = null,
                                renderPath = renderPath,
                            )
                        )
                    } else {
                        onSuccess(
                            SaveNotePdfOutcome(
                                savedToDownloads = false,
                                uri = null,
                                fallbackTempPdfPath = tempPdf.absolutePath,
                                renderPath = renderPath,
                            )
                        )
                    }
                } catch (t: Throwable) {
                    try {
                        webView.destroy()
                    } catch (_: Throwable) {
                    }
                    deleteJobFolder(folderPath)
                    onError(t)
                }
            },
            onError = { err ->
                deleteJobFolder(folderPath)
                onError(err)
            }
        )
    }

    private fun renderWebViewVectorPdf(webView: WebView, totalPages: Int, outFile: File) {
        val pdfDoc = PdfDocument()
        val scale = A4_WIDTH_PT.toFloat() / WEB_A4_WIDTH_PX.toFloat()
        try {
            for (pageIndex in 0 until totalPages) {
                val pageInfo = PdfDocument.PageInfo.Builder(A4_WIDTH_PT, A4_HEIGHT_PT, pageIndex + 1).create()
                val page = pdfDoc.startPage(pageInfo)
                val canvas: Canvas = page.canvas
                canvas.drawColor(Color.WHITE)
                canvas.save()
                canvas.scale(scale, scale)
                canvas.translate(0f, -(pageIndex * WEB_A4_HEIGHT_PX).toFloat())
                webView.draw(canvas)
                canvas.restore()
                pdfDoc.finishPage(page)
            }
            FileOutputStream(outFile).use { fos ->
                pdfDoc.writeTo(fos)
                fos.flush()
            }
        } finally {
            pdfDoc.close()
        }
    }

    private fun renderWebViewBitmapFallbackPdf(webView: WebView, totalPages: Int, outFile: File) {
        val pdfDoc = PdfDocument()
        val scaleTo200Dpi = FALLBACK_200DPI_W.toFloat() / WEB_A4_WIDTH_PX.toFloat()
        val scaleToPt = A4_WIDTH_PT.toFloat() / FALLBACK_200DPI_W.toFloat()
        try {
            for (pageIndex in 0 until totalPages) {
                val bmp = Bitmap.createBitmap(FALLBACK_200DPI_W, FALLBACK_200DPI_H, Bitmap.Config.ARGB_8888)
                try {
                    val bmpCanvas = Canvas(bmp)
                    bmpCanvas.drawColor(Color.WHITE)
                    bmpCanvas.scale(scaleTo200Dpi, scaleTo200Dpi)
                    bmpCanvas.translate(0f, -(pageIndex * WEB_A4_HEIGHT_PX).toFloat())
                    webView.draw(bmpCanvas)

                    val pageInfo = PdfDocument.PageInfo.Builder(A4_WIDTH_PT, A4_HEIGHT_PT, pageIndex + 1).create()
                    val page = pdfDoc.startPage(pageInfo)
                    page.canvas.save()
                    page.canvas.scale(scaleToPt, scaleToPt)
                    page.canvas.drawBitmap(bmp, 0f, 0f, null)
                    page.canvas.restore()
                    pdfDoc.finishPage(page)
                } finally {
                    bmp.recycle()
                }
            }
            FileOutputStream(outFile).use { fos ->
                pdfDoc.writeTo(fos)
                fos.flush()
            }
        } finally {
            pdfDoc.close()
        }
    }

    private fun writePdfToMediaStoreDownloads(
        context: Context,
        sourcePdf: File,
        displayName: String,
    ): String {
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, displayName)
            put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf")
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
        }
        val resolver = context.contentResolver
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            ?: throw IllegalStateException("Could not create Downloads entry via MediaStore")

        resolver.openOutputStream(uri, "w")?.use { os ->
            FileInputStream(sourcePdf).use { fis ->
                fis.copyTo(os, bufferSize = 16 * 1024)
            }
            os.flush()
        } ?: throw IllegalStateException("Could not open Downloads output stream")

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val doneValues = ContentValues().apply {
                put(MediaStore.MediaColumns.IS_PENDING, 0)
            }
            resolver.update(uri, doneValues, null, null)
        }
        return uri.toString()
    }
}
