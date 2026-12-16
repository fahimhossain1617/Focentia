package com.focentia.app.studypages

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.pdf.PdfDocument
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.view.View
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileOutputStream
import kotlin.math.ceil
import kotlin.math.max

data class StudyPdfResult(
    val filePath: String,
    val fileUri: String,
    val contentUri: String,
    val sizeBytes: Long,
    val pageCount: Int,
)

object StudyPdfHelper {
    private const val DIR_NAME = "study-pages"
    private const val A4_WIDTH_PT = 595
    private const val A4_HEIGHT_PT = 842
    // Logical CSS width for A4 at 96 DPI (~794px -> 595pt = 0.74937 scale)
    private const val WEB_A4_WIDTH_PX = 794
    private const val WEB_A4_HEIGHT_PX = 1123

    private fun getCacheDir(context: Context): File {
        val dir = File(context.cacheDir, DIR_NAME)
        if (!dir.exists()) {
            dir.mkdirs()
        }
        cleanupOldFiles(dir)
        return dir
    }

    private fun cleanupOldFiles(dir: File) {
        try {
            val cutoff = System.currentTimeMillis() - 2L * 60L * 60L * 1000L
            dir.listFiles()?.forEach { file ->
                if (file.isFile && file.lastModified() < cutoff) {
                    file.delete()
                }
            }
        } catch (_: Throwable) {
        }
    }

    fun sanitizeFileName(rawName: String?): String {
        val cleaned = (rawName ?: "Study_Pages.pdf")
            .trim()
            .replace(Regex("[\\\\/:*?\"<>|\\r\\n]+"), "_")
            .replace(Regex("\\s+"), " ")
            .take(100)
            .ifEmpty { "Study_Pages" }
        return if (cleaned.lowercase().endsWith(".pdf")) cleaned else "$cleaned.pdf"
    }

    fun writePdfBase64ToCache(
        context: Context,
        base64Data: String,
        fileName: String?,
        pageCount: Int = 1,
    ): StudyPdfResult {
        val cleanBase64 = base64Data.substringAfter("base64,", base64Data).trim()
        val bytes = Base64.decode(cleanBase64, Base64.DEFAULT)
        val safeName = sanitizeFileName(fileName)
        val uniqueName = "${System.currentTimeMillis()}_${safeName}"
        val outFile = File(getCacheDir(context), uniqueName)

        FileOutputStream(outFile).use { fos ->
            fos.write(bytes)
            fos.flush()
        }

        val contentUri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            outFile
        ).toString()

        return StudyPdfResult(
            filePath = outFile.absolutePath,
            fileUri = Uri.fromFile(outFile).toString(),
            contentUri = contentUri,
            sizeBytes = outFile.length(),
            pageCount = max(1, pageCount),
        )
    }

    /**
     * Renders an HTML document using Android's native WebView (HarfBuzz/Skia text shaping
     * for full Bangla conjunct fidelity: ক্ষ, ন্ত্র, স্ত্রী, কর্ম) into a multi-page A4 PdfDocument.
     */
    fun renderHtmlToPdf(
        context: Context,
        html: String,
        fileName: String?,
        onSuccess: (StudyPdfResult) -> Unit,
        onError: (Throwable) -> Unit,
    ) {
        val mainHandler = Handler(Looper.getMainLooper())
        mainHandler.post {
            var webView: WebView? = null
            var finished = false

            fun failOnce(err: Throwable) {
                if (finished) return
                finished = true
                try {
                    webView?.destroy()
                } catch (_: Throwable) {
                }
                onError(err)
            }

            try {
                val wv = WebView(context)
                webView = wv
                wv.setBackgroundColor(Color.WHITE)
                wv.settings.apply {
                    javaScriptEnabled = false
                    loadWithOverviewMode = false
                    useWideViewPort = false
                    cacheMode = WebSettings.LOAD_CACHE_ELSE_NETWORK
                    blockNetworkImage = false
                    allowFileAccess = false
                    allowContentAccess = false
                    defaultTextEncodingName = "UTF-8"
                }

                // Measure initial viewport at A4 logical width
                val widthSpec = View.MeasureSpec.makeMeasureSpec(WEB_A4_WIDTH_PX, View.MeasureSpec.EXACTLY)
                val heightSpec = View.MeasureSpec.makeMeasureSpec(WEB_A4_HEIGHT_PX, View.MeasureSpec.EXACTLY)
                wv.measure(widthSpec, heightSpec)
                wv.layout(0, 0, WEB_A4_WIDTH_PX, WEB_A4_HEIGHT_PX)

                var renderTriggered = false
                fun triggerPdfRender() {
                    if (finished || renderTriggered) return
                    renderTriggered = true
                    // Short settle tick for HarfBuzz/Skia layout
                    mainHandler.postDelayed({
                        if (finished) return@postDelayed
                        try {
                            val contentHeightCss = max(WEB_A4_HEIGHT_PX, wv.contentHeight)
                            val totalPages = max(
                                1,
                                ceil(contentHeightCss.toDouble() / WEB_A4_HEIGHT_PX.toDouble()).toInt()
                            ).coerceAtMost(100)

                            val fullHeightPx = totalPages * WEB_A4_HEIGHT_PX
                            val fullHeightSpec = View.MeasureSpec.makeMeasureSpec(
                                fullHeightPx,
                                View.MeasureSpec.EXACTLY
                            )
                            wv.measure(widthSpec, fullHeightSpec)
                            wv.layout(0, 0, WEB_A4_WIDTH_PX, fullHeightPx)

                            val pdfDoc = PdfDocument()
                            val scale = A4_WIDTH_PT.toFloat() / WEB_A4_WIDTH_PX.toFloat()

                            try {
                                for (pageIndex in 0 until totalPages) {
                                    val pageInfo = PdfDocument.PageInfo.Builder(
                                        A4_WIDTH_PT,
                                        A4_HEIGHT_PT,
                                        pageIndex + 1
                                    ).create()
                                    val page = pdfDoc.startPage(pageInfo)
                                    val canvas: Canvas = page.canvas
                                    canvas.drawColor(Color.WHITE)
                                    canvas.save()
                                    canvas.scale(scale, scale)
                                    canvas.translate(0f, -(pageIndex * WEB_A4_HEIGHT_PX).toFloat())
                                    wv.draw(canvas)
                                    canvas.restore()
                                    pdfDoc.finishPage(page)
                                }

                                val safeName = sanitizeFileName(fileName)
                                val uniqueName = "${System.currentTimeMillis()}_${safeName}"
                                val outFile = File(getCacheDir(context), uniqueName)

                                FileOutputStream(outFile).use { fos ->
                                    pdfDoc.writeTo(fos)
                                    fos.flush()
                                }

                                val contentUri = FileProvider.getUriForFile(
                                    context,
                                    "${context.packageName}.fileprovider",
                                    outFile
                                ).toString()

                                finished = true
                                val result = StudyPdfResult(
                                    filePath = outFile.absolutePath,
                                    fileUri = Uri.fromFile(outFile).toString(),
                                    contentUri = contentUri,
                                    sizeBytes = outFile.length(),
                                    pageCount = totalPages,
                                )
                                try {
                                    wv.destroy()
                                } catch (_: Throwable) {
                                }
                                onSuccess(result)
                            } finally {
                                try {
                                    pdfDoc.close()
                                } catch (_: Throwable) {
                                }
                            }
                        } catch (err: Throwable) {
                            failOnce(err)
                        }
                    }, 160L)
                }

                // Hard safety timeout so offline/slow subresources can NEVER hang PDF export
                mainHandler.postDelayed({
                    if (!finished && !renderTriggered) {
                        try {
                            wv.stopLoading()
                        } catch (_: Throwable) {
                        }
                        triggerPdfRender()
                    }
                }, 4500L)

                wv.webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView?, url: String?) {
                        triggerPdfRender()
                    }
                }

                wv.loadDataWithBaseURL("https://localhost/", html, "text/html", "UTF-8", null)
            } catch (err: Throwable) {
                failOnce(err)
            }
        }
    }
}
