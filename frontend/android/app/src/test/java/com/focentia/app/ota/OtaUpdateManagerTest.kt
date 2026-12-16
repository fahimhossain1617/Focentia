package com.focentia.app.ota

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest
import java.util.Locale
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class OtaUpdateManagerTest {

    @get:Rule
    val tempFolder = TemporaryFolder()

    private fun createZip(entries: Map<String, ByteArray>): File {
        val zipFile = tempFolder.newFile("test-bundle-${System.nanoTime()}.zip")
        ZipOutputStream(FileOutputStream(zipFile)).use { zos ->
            for ((name, bytes) in entries) {
                zos.putNextEntry(ZipEntry(name))
                zos.write(bytes)
                zos.closeEntry()
            }
        }
        return zipFile
    }

    @Test
    fun computeSha256MatchesExpectedDigest() {
        val file = tempFolder.newFile("sample.bin")
        val content = "Focentia OTA bundle payload".toByteArray(Charsets.UTF_8)
        file.writeBytes(content)

        val expected = MessageDigest.getInstance("SHA-256")
            .digest(content)
            .joinToString("") { "%02x".format(Locale.US, it) }

        assertEquals(expected, OtaBundleCore.computeSha256(file))
    }

    @Test
    fun computeDownloadPercentScalesToNinety() {
        assertEquals(0, OtaBundleCore.computeDownloadPercent(0L, 1000L))
        assertEquals(45, OtaBundleCore.computeDownloadPercent(500L, 1000L))
        assertEquals(90, OtaBundleCore.computeDownloadPercent(1000L, 1000L))
        assertEquals(90, OtaBundleCore.computeDownloadPercent(1500L, 1000L))
    }

    @Test
    fun extractZipSafelyExtractsValidBundle() {
        val zip = createZip(
            mapOf(
                "index.html" to "<!doctype html><html><body>v1.1.1</body></html>".toByteArray(),
                "_next/static/app.js" to "console.log('ok');".toByteArray(),
            )
        )
        val extractDir = tempFolder.newFolder("extract-ok")
        val root = OtaBundleCore.extractZipSafely(zip, extractDir)
        assertTrue(File(root, "index.html").isFile)
        assertTrue(File(root, "_next/static/app.js").isFile)
    }

    @Test
    fun extractZipSafelyBlocksZipSlipTraversal() {
        val zip = createZip(
            mapOf(
                "../../evil.txt" to "pwned".toByteArray(),
                "index.html" to "<html></html>".toByteArray(),
            )
        )
        val extractDir = tempFolder.newFolder("extract-slip")
        try {
            OtaBundleCore.extractZipSafely(zip, extractDir)
            fail("Expected OtaException with ZIP_SLIP")
        } catch (err: OtaException) {
            assertEquals("ZIP_SLIP", err.code)
        }
    }

    @Test
    fun extractZipSafelyRejectsBundleWithoutIndexHtml() {
        val zip = createZip(
            mapOf(
                "assets/readme.txt" to "no index".toByteArray(),
            )
        )
        val extractDir = tempFolder.newFolder("extract-invalid")
        try {
            OtaBundleCore.extractZipSafely(zip, extractDir)
            fail("Expected OtaException with INVALID_BUNDLE")
        } catch (err: OtaException) {
            assertEquals("INVALID_BUNDLE", err.code)
        }
    }

    @Test
    fun computeApkDownloadPercentScalesToNinetyFour() {
        assertEquals(0, ApkUpdateCore.computeApkDownloadPercent(0L, 1000L))
        assertEquals(47, ApkUpdateCore.computeApkDownloadPercent(500L, 1000L))
        assertEquals(94, ApkUpdateCore.computeApkDownloadPercent(1000L, 1000L))
        assertEquals(94, ApkUpdateCore.computeApkDownloadPercent(1500L, 1000L))
    }

    @Test
    fun verifyApkSha256PassesOnExactDigestAndDeletesFileOnMismatch() {
        val okFile = tempFolder.newFile("good.apk")
        val bytes = "valid apk bytes".toByteArray(Charsets.UTF_8)
        okFile.writeBytes(bytes)
        val expected = MessageDigest.getInstance("SHA-256")
            .digest(bytes)
            .joinToString("") { "%02x".format(Locale.US, it) }

        assertEquals(expected, ApkUpdateCore.verifyApkSha256OrDelete(okFile, expected))
        assertTrue(okFile.exists())

        val badFile = tempFolder.newFile("bad.apk")
        val metaFile = tempFolder.newFile("bad.apk.meta")
        badFile.writeBytes("corrupt bytes".toByteArray(Charsets.UTF_8))
        metaFile.writeText("1.1.3|$expected")
        try {
            ApkUpdateCore.verifyApkSha256OrDelete(badFile, expected, metaFile)
            fail("Expected OtaException with CHECKSUM_MISMATCH")
        } catch (err: OtaException) {
            assertEquals("CHECKSUM_MISMATCH", err.code)
            assertTrue(!badFile.exists())
            assertTrue(!metaFile.exists())
        }
    }

    @Test
    fun pruneApksInDirKeepsOnlyTargetApk() {
        val dir = tempFolder.newFolder("apk-updates")
        val oldApk = File(dir, "Focentia-1.1.2.apk").apply { writeText("old") }
        val partFile = File(dir, "Focentia-1.1.3.apk.part").apply { writeText("part") }
        val keepApk = File(dir, "Focentia-1.1.3.apk").apply { writeText("new") }

        ApkUpdateCore.pruneApksInDir(dir, keepFileName = "Focentia-1.1.3.apk")
        assertTrue(!oldApk.exists())
        assertTrue(!partFile.exists())
        assertTrue(keepApk.exists())
    }

    @Test
    fun writeStreamToPartFileFlushesAndSyncsBeforeCloseWithoutSyncFailedException() {
        val partFile = tempFolder.newFile("Focentia-1.1.24.apk.part")
        val payload = ByteArray(150_000) { idx -> (idx and 0xff).toByte() }
        val progressEvents = mutableListOf<OtaProgressEvent>()
        var syncWarning: IOException? = null

        val received = ApkUpdateCore.writeStreamToPartFile(
            inputStream = ByteArrayInputStream(payload),
            partFile = partFile,
            appendMode = false,
            totalBytes = payload.size.toLong(),
            initialReceivedBytes = 0L,
            onProgress = { evt -> progressEvents.add(evt) },
            onSyncWarning = { err -> syncWarning = err },
        )

        assertEquals(payload.size.toLong(), received)
        assertEquals(payload.size.toLong(), partFile.length())
        assertTrue("Expected no sync warning on valid FileOutputStream", syncWarning == null)
        assertTrue("Expected final progress event reaching 94%", progressEvents.lastOrNull()?.percent == 94)
        assertTrue("Downloaded bytes must match payload", partFile.readBytes().contentEquals(payload))
    }

    @Test
    fun writeStreamToPartFileWrapsMidStreamReadFailureAsDownloadInterrupted() {
        val partFile = tempFolder.newFile("Focentia-1.1.24-interrupted.apk.part")
        val failingStream = object : InputStream() {
            private var emitted = 0
            override fun read(): Int = throw IOException("simulated socket reset")
            override fun read(b: ByteArray, off: Int, len: Int): Int {
                if (emitted >= 1024) {
                    throw IOException("simulated socket reset")
                }
                val count = minOf(len, 1024 - emitted)
                b.fill(0x2a, off, off + count)
                emitted += count
                return count
            }
        }

        try {
            ApkUpdateCore.writeStreamToPartFile(
                inputStream = failingStream,
                partFile = partFile,
                appendMode = false,
                totalBytes = 4096L,
            )
            fail("Expected OtaException with DOWNLOAD_INTERRUPTED")
        } catch (err: OtaException) {
            assertEquals("DOWNLOAD_INTERRUPTED", err.code)
            assertTrue(err.message?.contains("received 1024/4096 bytes") == true)
        }
    }
}
