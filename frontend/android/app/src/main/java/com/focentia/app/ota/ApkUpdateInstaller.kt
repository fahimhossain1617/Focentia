package com.focentia.app.ota

import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.net.Uri
import android.os.Build
import android.os.StatFs
import android.provider.Settings
import android.util.Log
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale

data class ApkInstallResult(
    val launched: Boolean,
    val needsPermission: Boolean,
    val stagedPath: String,
)

/**
 * Pure JVM-testable helpers for APK download progress, SHA-256 verification, and cleanup.
 */
object ApkUpdateCore {
    fun computeApkDownloadPercent(received: Long, total: Long): Int {
        if (total <= 0L) return if (received > 0L) 45 else 0
        val ratio = (received.toDouble() / total.toDouble()).coerceIn(0.0, 1.0)
        return (ratio * 94.0).toInt().coerceIn(0, 94)
    }

    fun verifyApkSha256OrDelete(
        file: File,
        expectedSha256: String,
        metaFile: File? = null,
    ): String {
        val cleanExpected = expectedSha256.trim().lowercase(Locale.US)
        if (!cleanExpected.matches(Regex("^[0-9a-f]{64}$"))) {
            file.delete()
            metaFile?.delete()
            throw OtaException("INVALID_MANIFEST", "Invalid SHA-256 in release manifest")
        }
        val actual = OtaBundleCore.computeSha256(file)
        if (actual != cleanExpected) {
            file.delete()
            metaFile?.delete()
            throw OtaException(
                "CHECKSUM_MISMATCH",
                "APK SHA-256 mismatch: expected $cleanExpected, got $actual",
            )
        }
        return actual
    }

    fun pruneApksInDir(dir: File, keepFileName: String? = null) {
        if (!dir.isDirectory) return
        dir.listFiles()?.forEach { child ->
            if (keepFileName == null || child.name != keepFileName) {
                child.deleteRecursively()
            }
        }
    }

    /**
     * Copies [inputStream] into [partFile] and executes flush -> fd.sync -> close in strict order
     * before BufferedOutputStream.close() closes the underlying FileOutputStream.
     */
    fun writeStreamToPartFile(
        inputStream: InputStream,
        partFile: File,
        appendMode: Boolean,
        totalBytes: Long,
        initialReceivedBytes: Long = 0L,
        onProgress: (OtaProgressEvent) -> Unit = {},
        onSyncWarning: (IOException) -> Unit = {},
    ): Long {
        var receivedBytes = initialReceivedBytes
        var lastEmitAt = 0L
        val buf = ByteArray(64 * 1024)

        try {
            BufferedInputStream(inputStream, 64 * 1024).use { input ->
                FileOutputStream(partFile, appendMode).use { fos ->
                    BufferedOutputStream(fos, 64 * 1024).use { bos ->
                        while (true) {
                            val read = input.read(buf)
                            if (read <= 0) break
                            bos.write(buf, 0, read)
                            receivedBytes += read
                            val now = System.currentTimeMillis()
                            if (now - lastEmitAt >= 40L) {
                                lastEmitAt = now
                                onProgress(
                                    OtaProgressEvent(
                                        phase = "downloading",
                                        percent = computeApkDownloadPercent(receivedBytes, totalBytes),
                                        receivedBytes = receivedBytes,
                                        totalBytes = totalBytes,
                                    )
                                )
                            }
                        }
                        bos.flush()
                        try {
                            fos.fd.sync()
                        } catch (syncErr: IOException) {
                            onSyncWarning(syncErr)
                        }
                    }
                    onProgress(
                        OtaProgressEvent(
                            phase = "downloading",
                            percent = computeApkDownloadPercent(receivedBytes, totalBytes),
                            receivedBytes = receivedBytes,
                            totalBytes = totalBytes,
                        )
                    )
                }
            }
        } catch (err: IOException) {
            val detail = "${err.javaClass.simpleName}: ${err.message ?: "Download interrupted"} (received $receivedBytes/$totalBytes bytes)"
            throw OtaException("DOWNLOAD_INTERRUPTED", detail, err)
        }
        return receivedBytes
    }
}

/**
 * Native Android APK downloader, SHA-256 verifier, and FileProvider PackageInstaller launcher.
 */
object ApkUpdateInstaller {
    private const val TAG = "FocentiaApkUpdater"
    private const val APK_PREFS_NAME = "focentia_apk_installer_prefs"
    private const val KEY_PENDING_APK_PATH = "pendingApkPath"
    private const val KEY_PENDING_VERSION_CODE = "pendingVersionCode"

    private const val CONNECT_TIMEOUT_MS = 20_000
    private const val READ_TIMEOUT_MS = 45_000
    private const val MAX_REDIRECTS = 6

    private fun appendCacheBuster(rawUrl: String): String {
        val sep = if (rawUrl.contains("?")) "&" else "?"
        return "$rawUrl${sep}_t=${System.currentTimeMillis()}"
    }

    private fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(APK_PREFS_NAME, Context.MODE_PRIVATE)

    private fun readCurrentVersionCode(context: Context): Int {
        return try {
            val pInfo = context.packageManager.getPackageInfo(context.packageName, 0)
            PackageInfoCompat.getLongVersionCode(pInfo).toInt()
        } catch (_: Throwable) {
            0
        }
    }

    /**
     * Deletes staged APK installers once the app has upgraded to >= pendingVersionCode
     * (or when no pending install exists), freeing ~65 MB of device storage automatically.
     */
    fun cleanupInstalledOrStaleApks(context: Context) {
        try {
            val p = prefs(context)
            val pendingPath = p.getString(KEY_PENDING_APK_PATH, "").orEmpty()
            val pendingCode = p.getInt(KEY_PENDING_VERSION_CODE, 0)
            val currentCode = readCurrentVersionCode(context)

            val apkDir = File(context.filesDir, "apk-updates")
            if (pendingPath.isEmpty() || (pendingCode > 0 && currentCode >= pendingCode)) {
                p.edit().remove(KEY_PENDING_APK_PATH).remove(KEY_PENDING_VERSION_CODE).apply()
                ApkUpdateCore.pruneApksInDir(apkDir, keepFileName = null)
            } else {
                val keepName = File(pendingPath).name
                ApkUpdateCore.pruneApksInDir(apkDir, keepFileName = keepName)
            }
        } catch (_: Throwable) {
        }
    }

    fun canRequestPackageInstalls(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true
        return try {
            context.packageManager.canRequestPackageInstalls()
        } catch (_: Throwable) {
            false
        }
    }

    fun openUnknownSourcesSettings(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
        return try {
            val intent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}"),
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            true
        } catch (_: Throwable) {
            false
        }
    }

    fun downloadVerifyAndInstall(
        context: Context,
        apkUrl: String,
        expectedSha256: String,
        versionName: String,
        versionCode: Int,
        expectedSizeBytes: Long,
        onProgress: (OtaProgressEvent) -> Unit,
    ): ApkInstallResult {
        val cleanSha = expectedSha256.trim().lowercase(Locale.US)
        if (!cleanSha.matches(Regex("^[0-9a-f]{64}$"))) {
            throw OtaException("INVALID_MANIFEST", "Invalid SHA-256 in release manifest")
        }

        val apkDir = File(context.filesDir, "apk-updates").apply { mkdirs() }
        val safeVer = OtaBundleCore.sanitizeVersionSegment(versionName)
        val finalApkFile = File(apkDir, "Focentia-$safeVer.apk")

        // Fast-path: if exact size & SHA-256 verified APK is already staged on disk, skip re-download
        if (finalApkFile.isFile) {
            val sizeOk = expectedSizeBytes <= 0L || finalApkFile.length() == expectedSizeBytes
            val existingSha = if (sizeOk) {
                try {
                    OtaBundleCore.computeSha256(finalApkFile)
                } catch (_: Throwable) {
                    ""
                }
            } else {
                ""
            }
            if (sizeOk && existingSha == cleanSha) {
                Log.i(TAG, "Using verified staged APK: ${finalApkFile.absolutePath} (${finalApkFile.length()} bytes)")
                onProgress(OtaProgressEvent("ready", 100, finalApkFile.length(), finalApkFile.length()))
                return installStagedApk(context, finalApkFile, versionCode)
            } else {
                Log.w(TAG, "Deleting stale/corrupt staged APK: sizeOk=$sizeOk shaMatch=${existingSha == cleanSha}")
                finalApkFile.delete()
            }
        }

        val freeBytes = try {
            StatFs(context.filesDir.absolutePath).availableBytes
        } catch (_: Throwable) {
            Long.MAX_VALUE
        }
        val minRequired = maxOf(expectedSizeBytes * 2L, 80L * 1024L * 1024L)
        if (freeBytes < minRequired) {
            throw OtaException("LOW_STORAGE", "Insufficient free storage on device ($freeBytes < $minRequired)")
        }

        val partFile = File(apkDir, "Focentia-$safeVer.apk.part")
        val metaFile = File(apkDir, "Focentia-$safeVer.apk.meta")
        // Always start clean from a fresh cache-busted URL so stale/corrupt partial files never loop
        partFile.delete()
        metaFile.delete()
        metaFile.writeText("$versionName|$cleanSha")

        val freshUrl = appendCacheBuster(apkUrl)
        Log.i(TAG, "Starting APK download: url=$freshUrl expectedBytes=$expectedSizeBytes")
        onProgress(OtaProgressEvent("downloading", 0, 0L, expectedSizeBytes))

        try {
            val (conn, status) = openConnectionFollowingRedirects(freshUrl, rangeStart = 0L)
            try {
                val remaining = conn.getHeaderField("X-RateLimit-Remaining")
                if (status == 429 || (status == 403 && remaining == "0")) {
                    throw OtaException("RATE_LIMIT", "Download rate limit reached (HTTP $status)")
                }
                streamToPart(
                    conn = conn,
                    status = status,
                    partFile = partFile,
                    expectedSizeBytes = expectedSizeBytes,
                    existingLen = 0L,
                    onProgress = onProgress,
                )
            } finally {
                conn.disconnect()
            }

            val downloadedSize = partFile.length()
            if (expectedSizeBytes > 0L && downloadedSize != expectedSizeBytes) {
                throw OtaException(
                    "DOWNLOAD_INTERRUPTED",
                    "Incomplete APK download: got $downloadedSize bytes, expected $expectedSizeBytes bytes",
                )
            }

            onProgress(OtaProgressEvent("verifying", 96, downloadedSize, maxOf(expectedSizeBytes, downloadedSize)))
            ApkUpdateCore.verifyApkSha256OrDelete(partFile, cleanSha, metaFile)

            onProgress(OtaProgressEvent("installing", 98, downloadedSize, maxOf(expectedSizeBytes, downloadedSize)))
            if (finalApkFile.exists()) {
                finalApkFile.delete()
            }
            if (!partFile.renameTo(finalApkFile)) {
                partFile.copyTo(finalApkFile, overwrite = true)
                partFile.delete()
            }
            metaFile.delete()
            ApkUpdateCore.pruneApksInDir(apkDir, keepFileName = finalApkFile.name)

            Log.i(TAG, "APK verified (${finalApkFile.length()} bytes). Launching installer.")
            onProgress(OtaProgressEvent("ready", 100, finalApkFile.length(), finalApkFile.length()))
            return installStagedApk(context, finalApkFile, versionCode)
        } catch (err: Throwable) {
            Log.e(TAG, "APK download/verify/install failed: ${err.message}", err)
            partFile.delete()
            metaFile.delete()
            throw err
        }
    }

    fun installStagedApkFromPath(
        context: Context,
        pathOrEmpty: String?,
        versionCode: Int,
    ): ApkInstallResult {
        val candidatePath = pathOrEmpty?.trim().orEmpty().ifEmpty {
            prefs(context).getString(KEY_PENDING_APK_PATH, "").orEmpty()
        }
        val targetCode = if (versionCode > 0) {
            versionCode
        } else {
            prefs(context).getInt(KEY_PENDING_VERSION_CODE, 0)
        }
        if (candidatePath.isEmpty()) {
            throw OtaException("INVALID_BUNDLE", "No staged APK found")
        }
        val file = File(candidatePath)
        if (!file.isFile) {
            throw OtaException("INVALID_BUNDLE", "Staged APK file no longer exists")
        }
        return installStagedApk(context, file, targetCode)
    }

    fun installStagedApk(
        context: Context,
        apkFile: File,
        versionCode: Int,
    ): ApkInstallResult {
        val appCtx = context.applicationContext
        if (!canRequestPackageInstalls(appCtx)) {
            prefs(appCtx).edit()
                .putString(KEY_PENDING_APK_PATH, apkFile.absolutePath)
                .putInt(KEY_PENDING_VERSION_CODE, versionCode)
                .commit()
            openUnknownSourcesSettings(appCtx)
            return ApkInstallResult(
                launched = false,
                needsPermission = true,
                stagedPath = apkFile.absolutePath,
            )
        }

        prefs(appCtx).edit()
            .putString(KEY_PENDING_APK_PATH, apkFile.absolutePath)
            .putInt(KEY_PENDING_VERSION_CODE, versionCode)
            .commit()

        val apkUri = FileProvider.getUriForFile(
            appCtx,
            "${appCtx.packageName}.fileprovider",
            apkFile,
        )
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(apkUri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true)
        }
        try {
            appCtx.startActivity(installIntent)
        } catch (err: Throwable) {
            Log.e(TAG, "Failed to launch PackageInstaller: ${err.message}", err)
            throw OtaException(
                "INSTALL_LAUNCH_FAILED",
                err.message ?: "Could not open Android package installer",
                err,
            )
        }
        return ApkInstallResult(
            launched = true,
            needsPermission = false,
            stagedPath = apkFile.absolutePath,
        )
    }

    /**
     * When the user returns to Focentia after toggling "Allow from this source",
     * automatically re-launches the Android PackageInstaller if an APK was waiting.
     */
    fun resumePendingInstallIfPermitted(context: Context): Boolean {
        val appCtx = context.applicationContext
        val p = prefs(appCtx)
        val pendingPath = p.getString(KEY_PENDING_APK_PATH, "").orEmpty()
        val pendingCode = p.getInt(KEY_PENDING_VERSION_CODE, 0)
        if (pendingPath.isEmpty()) return false
        val currentCode = readCurrentVersionCode(appCtx)
        if (pendingCode > 0 && currentCode >= pendingCode) {
            cleanupInstalledOrStaleApks(appCtx)
            return false
        }
        val file = File(pendingPath)
        if (!file.isFile || !canRequestPackageInstalls(appCtx)) {
            return false
        }
        return try {
            val res = installStagedApk(appCtx, file, pendingCode)
            res.launched
        } catch (_: Throwable) {
            false
        }
    }

    private fun streamToPart(
        conn: HttpURLConnection,
        status: Int,
        partFile: File,
        expectedSizeBytes: Long,
        existingLen: Long,
        onProgress: (OtaProgressEvent) -> Unit,
    ) {
        if (status !in listOf(200, 206)) {
            throw OtaException("HTTP_ERROR", "APK download failed with HTTP $status")
        }

        val appendMode = (status == 206 && existingLen > 0L)
        if (!appendMode && partFile.exists()) {
            partFile.delete()
        }

        val contentLength = conn.getHeaderField("Content-Length")?.toLongOrNull() ?: -1L
        val totalBytes = when {
            appendMode && contentLength > 0L -> existingLen + contentLength
            contentLength > 0L -> contentLength
            expectedSizeBytes > 0L -> expectedSizeBytes
            else -> -1L
        }

        val initialReceived = if (appendMode) existingLen else 0L
        try {
            ApkUpdateCore.writeStreamToPartFile(
                inputStream = conn.inputStream,
                partFile = partFile,
                appendMode = appendMode,
                totalBytes = totalBytes,
                initialReceivedBytes = initialReceived,
                onProgress = onProgress,
                onSyncWarning = { syncErr ->
                    Log.w(
                        TAG,
                        "Non-fatal fd.sync() failed after flush for ${partFile.name}: ${syncErr.message}",
                        syncErr,
                    )
                },
            )
        } catch (err: OtaException) {
            Log.e(TAG, "streamToPart IOException: ${err.message}", err)
            throw err
        } catch (err: IOException) {
            val detail = "${err.javaClass.simpleName}: ${err.message ?: "Download interrupted"} (received $initialReceived/$totalBytes bytes)"
            Log.e(TAG, "streamToPart IOException: $detail", err)
            throw OtaException("DOWNLOAD_INTERRUPTED", detail, err)
        }
    }

    private fun openConnectionFollowingRedirects(
        urlStr: String,
        rangeStart: Long = 0L,
    ): Pair<HttpURLConnection, Int> {
        var currentUrl = urlStr
        for (hop in 0 until MAX_REDIRECTS) {
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                useCaches = false
                setRequestProperty("Cache-Control", "no-cache, no-store")
                setRequestProperty("User-Agent", "Focentia-APK-Updater/1.0")
                if (rangeStart > 0L) {
                    setRequestProperty("Range", "bytes=$rangeStart-")
                }
            }
            val code = conn.responseCode
            if (code in listOf(301, 302, 303, 307, 308)) {
                val location = conn.getHeaderField("Location").orEmpty()
                conn.disconnect()
                if (location.isEmpty()) {
                    throw OtaException("HTTP_REDIRECT_ERROR", "Missing redirect Location header")
                }
                currentUrl = URL(URL(currentUrl), location).toString()
                continue
            }
            return conn to code
        }
        throw OtaException("TOO_MANY_REDIRECTS", "Exceeded $MAX_REDIRECTS HTTP redirects")
    }
}
