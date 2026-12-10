package com.focentia.app.ota

import android.app.Activity
import android.content.Context
import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import android.os.StatFs
import androidx.core.content.pm.PackageInfoCompat
import com.getcapacitor.Bridge
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale
import java.util.zip.ZipInputStream

class OtaException(val code: String, message: String, cause: Throwable? = null) :
    Exception(message, cause)

data class OtaInfo(
    val activeVersion: String,
    val activeBuildNumber: Int,
    val activePath: String,
    val previousVersion: String,
    val previousBuildNumber: Int,
    val previousPath: String,
    val nativeVersion: String,
    val nativeBuildNumber: Int,
    val pendingValidation: Boolean,
    val justUpdatedVersion: String,
    val rolledBackVersion: String,
)

data class OtaProgressEvent(
    val phase: String,
    val percent: Int,
    val receivedBytes: Long,
    val totalBytes: Long,
)

data class ManifestFetchResult(
    val status: Int,
    val body: String,
    val rateLimited: Boolean,
    val etag: String,
)

/**
 * Pure JVM-testable bundle integrity, extraction, and rollback state helpers.
 */
object OtaBundleCore {
    fun computeSha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(64 * 1024)
        FileInputStream(file).use { input ->
            while (true) {
                val read = input.read(buffer)
                if (read <= 0) break
                digest.update(buffer, 0, read)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(Locale.US, it) }
    }

    fun computeDownloadPercent(received: Long, total: Long): Int {
        if (total <= 0L) return if (received > 0L) 45 else 0
        val ratio = (received.toDouble() / total.toDouble()).coerceIn(0.0, 1.0)
        return (ratio * 90.0).toInt().coerceIn(0, 90)
    }

    /**
     * Extracts [zipFile] into [destDir] with strict Zip-Slip canonical path validation
     * and returns the directory containing `index.html`.
     */
    fun extractZipSafely(zipFile: File, destDir: File): File {
        if (destDir.exists()) {
            destDir.deleteRecursively()
        }
        if (!destDir.mkdirs() && !destDir.isDirectory) {
            throw OtaException("IO_ERROR", "Unable to create extraction directory")
        }

        val canonicalDest = destDir.canonicalPath + File.separator
        val buffer = ByteArray(16 * 1024)

        ZipInputStream(BufferedInputStream(FileInputStream(zipFile))).use { zis ->
            var entry = zis.nextEntry
            while (entry != null) {
                val normalizedName = entry.name.replace('\\', '/').trimStart('/')
                if (normalizedName.isNotEmpty()) {
                    val outFile = File(destDir, normalizedName)
                    val canonicalOut = outFile.canonicalPath
                    if (!canonicalOut.startsWith(canonicalDest) && canonicalOut != destDir.canonicalPath) {
                        throw OtaException("ZIP_SLIP", "Blocked unsafe zip path: ${entry.name}")
                    }
                    if (entry.isDirectory) {
                        outFile.mkdirs()
                    } else {
                        outFile.parentFile?.mkdirs()
                        BufferedOutputStream(FileOutputStream(outFile)).use { bos ->
                            while (true) {
                                val count = zis.read(buffer)
                                if (count <= 0) break
                                bos.write(buffer, 0, count)
                            }
                        }
                    }
                }
                zis.closeEntry()
                entry = zis.nextEntry
            }
        }

        return resolveBundleRoot(destDir)
    }

    fun resolveBundleRoot(extractDir: File): File {
        if (File(extractDir, "index.html").isFile) {
            return extractDir
        }
        val children = extractDir.listFiles()?.filter { it.isDirectory } ?: emptyList()
        if (children.size == 1 && File(children[0], "index.html").isFile) {
            return children[0]
        }
        throw OtaException("INVALID_BUNDLE", "Extracted bundle does not contain index.html")
    }

    fun sanitizeVersionSegment(version: String): String =
        version.replace(Regex("[^a-zA-Z0-9._-]"), "_")
}

/**
 * Native Android OTA manager for Capacitor 8 WebView web-bundle updates.
 *
 * Uses Capacitor's `CapWebViewSettings` (`serverBasePath`) plus an independent
 * 10-second `notifyAppReady()` rollback watchdog so a broken bundle always
 * reverts cleanly to the previous working bundle or built-in APK assets.
 */
object OtaUpdateManager {
    private const val OTA_PREFS_NAME = "focentia_ota_prefs"
    private const val CAP_WEBVIEW_PREFS_NAME = "CapWebViewSettings"
    private const val CAP_SERVER_PATH_KEY = "serverBasePath"

    private const val KEY_ACTIVE_VERSION = "activeVersion"
    private const val KEY_ACTIVE_BUILD = "activeBuildNumber"
    private const val KEY_ACTIVE_PATH = "activePath"
    private const val KEY_PREV_VERSION = "previousVersion"
    private const val KEY_PREV_BUILD = "previousBuildNumber"
    private const val KEY_PREV_PATH = "previousPath"
    private const val KEY_LAST_NATIVE_CODE = "lastNativeVersionCode"
    private const val KEY_PENDING_VALIDATION = "pendingValidation"
    private const val KEY_PENDING_SINCE_MS = "pendingSinceMs"
    private const val KEY_PENDING_COLD_BOOTS = "pendingColdBoots"
    private const val KEY_JUST_UPDATED_VERSION = "justUpdatedVersion"
    private const val KEY_ROLLED_BACK_VERSION = "rolledBackVersion"

    private const val ROLLBACK_TIMEOUT_MS = 10_000L
    private const val CONNECT_TIMEOUT_MS = 10_000
    private const val READ_TIMEOUT_MS = 15_000
    private const val MAX_REDIRECTS = 6

    private val mainHandler = Handler(Looper.getMainLooper())
    private var watchdogRunnable: Runnable? = null

    private fun otaPrefs(context: Context): SharedPreferences =
        context.getSharedPreferences(OTA_PREFS_NAME, Context.MODE_PRIVATE)

    private fun capPrefs(context: Context): SharedPreferences =
        context.getSharedPreferences(CAP_WEBVIEW_PREFS_NAME, Activity.MODE_PRIVATE)

    private fun readNativeVersion(context: Context): Pair<String, Int> {
        return try {
            val pInfo = context.packageManager.getPackageInfo(context.packageName, 0)
            val vName = pInfo.versionName ?: "1.0.0"
            val vCode = PackageInfoCompat.getLongVersionCode(pInfo).toInt()
            vName to vCode
        } catch (_: Throwable) {
            "1.0.0" to 10000
        }
    }

    /**
     * Runs inside `MainActivity.onCreate` BEFORE `super.onCreate` (before Capacitor `Bridge` boots).
     * Reconciles native APK upgrades, broken missing directories, and interrupted/crashed pending
     * OTA boots so WebView never opens into a broken bundle.
     */
    fun reconcileBeforeBridgeCreate(context: Context) {
        val prefs = otaPrefs(context)
        val cap = capPrefs(context)
        val (nativeVer, nativeCode) = readNativeVersion(context)
        val lastNativeCode = prefs.getInt(KEY_LAST_NATIVE_CODE, -1)

        if (lastNativeCode != nativeCode) {
            prefs.edit()
                .putInt(KEY_LAST_NATIVE_CODE, nativeCode)
                .putBoolean(KEY_PENDING_VALIDATION, false)
                .putInt(KEY_PENDING_COLD_BOOTS, 0)
                .putString(KEY_ACTIVE_PATH, "")
                .putString(KEY_ACTIVE_VERSION, nativeVer)
                .putInt(KEY_ACTIVE_BUILD, nativeCode)
                .putString(KEY_PREV_PATH, "")
                .putString(KEY_PREV_VERSION, "")
                .putInt(KEY_PREV_BUILD, 0)
                .apply()
            cap.edit().putString(CAP_SERVER_PATH_KEY, "").apply()
            return
        }

        // If a pending bundle never called notifyAppReady() and user cold-booted again (or >15s elapsed), roll back now.
        if (prefs.getBoolean(KEY_PENDING_VALIDATION, false)) {
            val coldBoots = prefs.getInt(KEY_PENDING_COLD_BOOTS, 0)
            val pendingSince = prefs.getLong(KEY_PENDING_SINCE_MS, 0L)
            val elapsed = System.currentTimeMillis() - pendingSince
            if (coldBoots >= 1 || elapsed > 15_000L) {
                rollbackPrefsOnly(context)
            } else {
                prefs.edit().putInt(KEY_PENDING_COLD_BOOTS, coldBoots + 1).apply()
            }
        }

        val activePath = prefs.getString(KEY_ACTIVE_PATH, "").orEmpty()
        if (activePath.isNotEmpty() && !File(activePath, "index.html").isFile) {
            rollbackPrefsOnly(context)
        } else {
            val currentCap = cap.getString(CAP_SERVER_PATH_KEY, "").orEmpty()
            if (currentCap != activePath) {
                cap.edit().putString(CAP_SERVER_PATH_KEY, activePath).apply()
            }
        }
    }

    /**
     * Arms the 10-second watchdog if a newly applied OTA bundle is awaiting `notifyAppReady()`.
     */
    fun armBootWatchdogIfPending(context: Context, bridge: Bridge?) {
        val prefs = otaPrefs(context)
        if (!prefs.getBoolean(KEY_PENDING_VALIDATION, false)) return

        cancelWatchdog()
        val appContext = context.applicationContext
        val task = Runnable {
            val stillPending = otaPrefs(appContext).getBoolean(KEY_PENDING_VALIDATION, false)
            if (stillPending) {
                rollbackLive(appContext, bridge)
            }
        }
        watchdogRunnable = task
        mainHandler.postDelayed(task, ROLLBACK_TIMEOUT_MS)
    }

    private fun cancelWatchdog() {
        watchdogRunnable?.let { mainHandler.removeCallbacks(it) }
        watchdogRunnable = null
    }

    fun getOtaInfo(context: Context): OtaInfo {
        val prefs = otaPrefs(context)
        val (nativeVer, nativeCode) = readNativeVersion(context)
        val activePath = prefs.getString(KEY_ACTIVE_PATH, "").orEmpty()
        val activeVersion = prefs.getString(KEY_ACTIVE_VERSION, "").orEmpty().ifEmpty { nativeVer }
        val activeBuild = prefs.getInt(KEY_ACTIVE_BUILD, 0).let { if (it > 0) it else nativeCode }

        return OtaInfo(
            activeVersion = activeVersion,
            activeBuildNumber = activeBuild,
            activePath = activePath,
            previousVersion = prefs.getString(KEY_PREV_VERSION, "").orEmpty(),
            previousBuildNumber = prefs.getInt(KEY_PREV_BUILD, 0),
            previousPath = prefs.getString(KEY_PREV_PATH, "").orEmpty(),
            nativeVersion = nativeVer,
            nativeBuildNumber = nativeCode,
            pendingValidation = prefs.getBoolean(KEY_PENDING_VALIDATION, false),
            justUpdatedVersion = prefs.getString(KEY_JUST_UPDATED_VERSION, "").orEmpty(),
            rolledBackVersion = prefs.getString(KEY_ROLLED_BACK_VERSION, "").orEmpty(),
        )
    }

    /**
     * Marks the active OTA bundle as healthy, cancels the 10-second rollback watchdog,
     * and cleans up obsolete bundle directories (keeping only active & previous).
     */
    fun notifyAppReady(context: Context): OtaInfo {
        cancelWatchdog()
        val prefs = otaPrefs(context)
        val infoBefore = getOtaInfo(context)
        prefs.edit()
            .putBoolean(KEY_PENDING_VALIDATION, false)
            .putInt(KEY_PENDING_COLD_BOOTS, 0)
            .putString(KEY_JUST_UPDATED_VERSION, "")
            .apply()

        cleanupOldBundles(context, infoBefore.activePath, infoBefore.previousPath)
        return infoBefore
    }

    private fun cleanupOldBundles(context: Context, activePath: String, previousPath: String) {
        try {
            val bundlesDir = File(context.filesDir, "ota-bundles")
            if (!bundlesDir.isDirectory) return
            val keep = setOf(
                activePath.takeIf { it.isNotEmpty() }?.let { File(it).canonicalPath },
                previousPath.takeIf { it.isNotEmpty() }?.let { File(it).canonicalPath },
            ).filterNotNull().toSet()

            bundlesDir.listFiles()?.forEach { child ->
                if (!keep.contains(child.canonicalPath)) {
                    child.deleteRecursively()
                }
            }
        } catch (_: Throwable) {
        }
    }

    private fun rollbackPrefsOnly(context: Context): String {
        val prefs = otaPrefs(context)
        val (nativeVer, nativeCode) = readNativeVersion(context)
        val badVersion = prefs.getString(KEY_ACTIVE_VERSION, "").orEmpty()
        val badPath = prefs.getString(KEY_ACTIVE_PATH, "").orEmpty()
        val prevPath = prefs.getString(KEY_PREV_PATH, "").orEmpty()
        val prevVer = prefs.getString(KEY_PREV_VERSION, "").orEmpty()
        val prevBuild = prefs.getInt(KEY_PREV_BUILD, 0)

        val fallbackValid = prevPath.isNotEmpty() && File(prevPath, "index.html").isFile
        val restoredPath = if (fallbackValid) prevPath else ""
        val restoredVer = if (fallbackValid && prevVer.isNotEmpty()) prevVer else nativeVer
        val restoredBuild = if (fallbackValid && prevBuild > 0) prevBuild else nativeCode

        prefs.edit()
            .putBoolean(KEY_PENDING_VALIDATION, false)
            .putInt(KEY_PENDING_COLD_BOOTS, 0)
            .putString(KEY_ACTIVE_PATH, restoredPath)
            .putString(KEY_ACTIVE_VERSION, restoredVer)
            .putInt(KEY_ACTIVE_BUILD, restoredBuild)
            .putString(KEY_PREV_PATH, "")
            .putString(KEY_PREV_VERSION, "")
            .putInt(KEY_PREV_BUILD, 0)
            .putString(KEY_JUST_UPDATED_VERSION, "")
            .putString(KEY_ROLLED_BACK_VERSION, badVersion)
            .apply()

        capPrefs(context).edit().putString(CAP_SERVER_PATH_KEY, restoredPath).apply()

        if (badPath.isNotEmpty() && badPath != restoredPath) {
            try {
                File(badPath).deleteRecursively()
            } catch (_: Throwable) {
            }
        }
        return restoredPath
    }

    fun rollbackLive(context: Context, bridge: Bridge?): OtaInfo {
        cancelWatchdog()
        val restoredPath = rollbackPrefsOnly(context)
        if (bridge != null) {
            mainHandler.post {
                if (restoredPath.isNotEmpty()) {
                    bridge.setServerBasePath(restoredPath)
                } else {
                    bridge.setServerAssetPath("public")
                }
            }
        }
        return getOtaInfo(context)
    }

    /**
     * Fetches manifest JSON natively (bypassing WebView CORS restrictions on GitHub release redirects).
     */
    fun fetchManifest(urlStr: String, ifNoneMatch: String? = null): ManifestFetchResult {
        val (conn, status) = openConnectionFollowingRedirects(urlStr, ifNoneMatch = ifNoneMatch)
        try {
            val remaining = conn.getHeaderField("X-RateLimit-Remaining")
            val rateLimited = status == 429 || (status == 403 && remaining == "0")
            val etag = conn.getHeaderField("ETag").orEmpty()
            if (status == 304) {
                return ManifestFetchResult(status = 304, body = "", rateLimited = false, etag = etag)
            }
            val stream = if (status in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            return ManifestFetchResult(
                status = status,
                body = body,
                rateLimited = rateLimited,
                etag = etag,
            )
        } finally {
            conn.disconnect()
        }
    }

    private fun openConnectionFollowingRedirects(
        urlStr: String,
        rangeStart: Long = 0L,
        ifNoneMatch: String? = null,
    ): Pair<HttpURLConnection, Int> {
        var currentUrl = urlStr
        for (hop in 0 until MAX_REDIRECTS) {
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                useCaches = false
                setRequestProperty("Cache-Control", "no-cache, no-store")
                setRequestProperty("User-Agent", "Focentia-OTA-Android/1.0")
                if (!ifNoneMatch.isNullOrBlank()) {
                    setRequestProperty("If-None-Match", ifNoneMatch)
                }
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

    fun downloadVerifyAndStage(
        context: Context,
        bundleUrl: String,
        expectedSha256: String,
        version: String,
        buildNumber: Int,
        expectedSizeBytes: Long,
        onProgress: (OtaProgressEvent) -> Unit,
    ): String {
        val cleanSha = expectedSha256.trim().lowercase(Locale.US)
        if (!cleanSha.matches(Regex("^[0-9a-f]{64}$"))) {
            throw OtaException("INVALID_MANIFEST", "Invalid SHA-256 in release manifest")
        }

        // Check available internal storage before writing anything
        val freeBytes = try {
            val stat = StatFs(context.filesDir.absolutePath)
            stat.availableBytes
        } catch (_: Throwable) {
            Long.MAX_VALUE
        }
        val minRequired = maxOf(expectedSizeBytes * 3L, 25L * 1024L * 1024L)
        if (freeBytes < minRequired) {
            throw OtaException("LOW_STORAGE", "Insufficient free storage on device")
        }

        val stagingDir = File(context.filesDir, "ota-staging").apply { mkdirs() }
        val safeVer = OtaBundleCore.sanitizeVersionSegment(version)
        val partFile = File(stagingDir, "bundle-$safeVer.zip.part")
        val metaFile = File(stagingDir, "bundle-$safeVer.zip.meta")
        val metaSig = "$version|$cleanSha"

        var existingLen = 0L
        if (partFile.isFile && metaFile.isFile && metaFile.readText() == metaSig) {
            existingLen = partFile.length()
        } else {
            partFile.delete()
            metaFile.writeText(metaSig)
        }

        onProgress(OtaProgressEvent("downloading", 0, existingLen, expectedSizeBytes))

        val (conn, status) = openConnectionFollowingRedirects(bundleUrl, rangeStart = existingLen)
        try {
            val remaining = conn.getHeaderField("X-RateLimit-Remaining")
            if (status == 429 || (status == 403 && remaining == "0")) {
                throw OtaException("RATE_LIMIT", "GitHub rate limit reached")
            }
            if (status == 416 && existingLen > 0L) {
                // Range unsatisfied: restart cleanly from 0
                conn.disconnect()
                partFile.delete()
                existingLen = 0L
                val retry = openConnectionFollowingRedirects(bundleUrl, rangeStart = 0L)
                return streamAndFinalize(
                    context = context,
                    conn = retry.first,
                    status = retry.second,
                    partFile = partFile,
                    metaFile = metaFile,
                    stagingDir = stagingDir,
                    cleanSha = cleanSha,
                    version = version,
                    buildNumber = buildNumber,
                    expectedSizeBytes = expectedSizeBytes,
                    existingLen = 0L,
                    onProgress = onProgress,
                )
            }
            return streamAndFinalize(
                context = context,
                conn = conn,
                status = status,
                partFile = partFile,
                metaFile = metaFile,
                stagingDir = stagingDir,
                cleanSha = cleanSha,
                version = version,
                buildNumber = buildNumber,
                expectedSizeBytes = expectedSizeBytes,
                existingLen = existingLen,
                onProgress = onProgress,
            )
        } finally {
            conn.disconnect()
        }
    }

    private fun streamAndFinalize(
        context: Context,
        conn: HttpURLConnection,
        status: Int,
        partFile: File,
        metaFile: File,
        stagingDir: File,
        cleanSha: String,
        version: String,
        buildNumber: Int,
        expectedSizeBytes: Long,
        existingLen: Long,
        onProgress: (OtaProgressEvent) -> Unit,
    ): String {
        if (status !in listOf(200, 206)) {
            throw OtaException("HTTP_ERROR", "Bundle download failed with HTTP $status")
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

        var receivedBytes = if (appendMode) existingLen else 0L
        var lastEmitAt = 0L
        val buf = ByteArray(16 * 1024)

        try {
            BufferedInputStream(conn.inputStream).use { input ->
                FileOutputStream(partFile, appendMode).use { fos ->
                    while (true) {
                        val read = input.read(buf)
                        if (read <= 0) break
                        fos.write(buf, 0, read)
                        receivedBytes += read
                        val now = System.currentTimeMillis()
                        if (now - lastEmitAt >= 60L) {
                            lastEmitAt = now
                            onProgress(
                                OtaProgressEvent(
                                    phase = "downloading",
                                    percent = OtaBundleCore.computeDownloadPercent(receivedBytes, totalBytes),
                                    receivedBytes = receivedBytes,
                                    totalBytes = totalBytes,
                                )
                            )
                        }
                    }
                    fos.fd.sync()
                }
            }
        } catch (err: IOException) {
            throw OtaException("DOWNLOAD_INTERRUPTED", err.message ?: "Download interrupted", err)
        }

        onProgress(OtaProgressEvent("verifying", 92, receivedBytes, maxOf(totalBytes, receivedBytes)))

        val actualSha = OtaBundleCore.computeSha256(partFile)
        if (actualSha != cleanSha) {
            partFile.delete()
            metaFile.delete()
            throw OtaException(
                "CHECKSUM_MISMATCH",
                "SHA-256 mismatch: expected $cleanSha, got $actualSha",
            )
        }

        onProgress(OtaProgressEvent("installing", 95, receivedBytes, maxOf(totalBytes, receivedBytes)))

        val safeVer = OtaBundleCore.sanitizeVersionSegment(version)
        val extractTempDir = File(stagingDir, "extract-$safeVer")
        val bundleRoot = try {
            OtaBundleCore.extractZipSafely(partFile, extractTempDir)
        } catch (err: Throwable) {
            partFile.delete()
            metaFile.delete()
            extractTempDir.deleteRecursively()
            if (err is OtaException) throw err
            throw OtaException("UNZIP_FAILED", err.message ?: "Failed to extract update zip", err)
        }

        val bundlesParent = File(context.filesDir, "ota-bundles").apply { mkdirs() }
        val finalDir = File(bundlesParent, "${safeVer}-${System.currentTimeMillis()}")
        if (finalDir.exists()) {
            finalDir.deleteRecursively()
        }
        if (!bundleRoot.renameTo(finalDir)) {
            bundleRoot.copyRecursively(finalDir, overwrite = true)
        }
        extractTempDir.deleteRecursively()
        partFile.delete()
        metaFile.delete()

        onProgress(OtaProgressEvent("installing", 99, receivedBytes, maxOf(totalBytes, receivedBytes)))

        // Persist active & previous pointers safely; WebView stays on old path until applyStagedBundle()
        val prefs = otaPrefs(context)
        val prevInfo = getOtaInfo(context)
        prefs.edit()
            .putString(KEY_PREV_PATH, prevInfo.activePath)
            .putString(KEY_PREV_VERSION, prevInfo.activeVersion)
            .putInt(KEY_PREV_BUILD, prevInfo.activeBuildNumber)
            .putString(KEY_ACTIVE_PATH, finalDir.absolutePath)
            .putString(KEY_ACTIVE_VERSION, version)
            .putInt(KEY_ACTIVE_BUILD, buildNumber)
            .putBoolean(KEY_PENDING_VALIDATION, true)
            .putLong(KEY_PENDING_SINCE_MS, System.currentTimeMillis())
            .putInt(KEY_PENDING_COLD_BOOTS, 0)
            .putString(KEY_JUST_UPDATED_VERSION, version)
            .putString(KEY_ROLLED_BACK_VERSION, "")
            .apply()

        capPrefs(context).edit().putString(CAP_SERVER_PATH_KEY, finalDir.absolutePath).apply()
        onProgress(OtaProgressEvent("ready", 100, receivedBytes, maxOf(totalBytes, receivedBytes)))
        return finalDir.absolutePath
    }

    fun applyStagedBundle(context: Context, bridge: Bridge?): Boolean {
        val prefs = otaPrefs(context)
        val activePath = prefs.getString(KEY_ACTIVE_PATH, "").orEmpty()
        if (activePath.isEmpty() || !File(activePath, "index.html").isFile) {
            return false
        }

        prefs.edit()
            .putBoolean(KEY_PENDING_VALIDATION, true)
            .putLong(KEY_PENDING_SINCE_MS, System.currentTimeMillis())
            .putInt(KEY_PENDING_COLD_BOOTS, 0)
            .apply()
        capPrefs(context).edit().putString(CAP_SERVER_PATH_KEY, activePath).apply()

        armBootWatchdogIfPending(context, bridge)
        if (bridge != null) {
            mainHandler.post {
                bridge.setServerBasePath(activePath)
            }
        }
        return true
    }

    /** Utility helper kept for tests: drains an InputStream cleanly if needed */
    @Suppress("unused")
    private fun readBytes(stream: java.io.InputStream): ByteArray {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(4096)
        while (true) {
            val n = stream.read(buf)
            if (n <= 0) break
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }
}
