package com.focentia.app.notch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NotchAiBriefSectionTest {

    @Test
    fun leftRailOrder_placesGloryAiDirectlyBelowHome() {
        val tabs = NotchTab.values().toList()
        assertEquals(
            listOf(NotchTab.HOME, NotchTab.GLORY_AI, NotchTab.FOCUS, NotchTab.TIMER),
            tabs,
        )
    }

    @Test
    fun aiSnapshotJsonCodec_roundTripsCorrectly() {
        val orig = NotchAiSnapshot(
            sessionId = "sess-123",
            greeting = "Good morning!",
            streamingText = "Streaming delta",
            isThinking = false,
            isTyping = true,
            statusText = "Writing...",
            errorText = "",
            isLimitExhausted = false,
            doneReady = false,
            messages = listOf(
                NotchAiMessage(id = "u1", role = "user", content = "Hi Glory"),
                NotchAiMessage(id = "a1", role = "assistant", content = "Hello!"),
            ),
        )
        val json = NotchJsonCodec.aiSnapshotToJson(orig)
        val restored = NotchJsonCodec.aiSnapshotFromJson(json)
        assertEquals(orig, restored)
    }

    @Test
    fun aiAuthJsonCodec_roundTripsAndSanitizesLang() {
        val orig = NotchAiAuthContext(
            authToken = "tok_abc",
            guestId = "guest_xyz",
            apiBaseUrl = "https://focentia.vercel.app",
            appLang = "bn",
        )
        val json = NotchJsonCodec.aiAuthToJson(orig)
        val restored = NotchJsonCodec.aiAuthFromJson(json)
        assertEquals(orig, restored)

        val fallbackLang = NotchJsonCodec.aiAuthFromJson(
            NotchJsonCodec.aiAuthToJson(orig.copy(appLang = "other"))
        )
        assertEquals("en", fallbackLang.appLang)
    }

    @Test
    fun screenShareManager_isInitiallyOffAndHasNoMarkedImage() {
        assertFalse(NotchScreenShareManager.isSharing)
        assertTrue(NotchScreenShareManager.consumePendingMarkedBase64() == null)
    }
}
