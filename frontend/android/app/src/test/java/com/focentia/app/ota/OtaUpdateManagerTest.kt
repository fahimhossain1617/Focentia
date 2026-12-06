package com.focentia.app.ota

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.FileOutputStream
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
}
