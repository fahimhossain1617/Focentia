package com.focentia.app.notch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class NotchVoiceEngineTest {

    @Test
    fun waveLevelFormulaMatchesSectionC5() {
        // Below or equal to noise gate -> 0.0 (resting height 1.50)
        assertEquals(0f, NotchVoiceEngine.computeWaveLevel(0f), 0.0001f)
        assertEquals(0f, NotchVoiceEngine.computeWaveLevel(0.025f), 0.0001f)
        // Mid speech: (0.125 - 0.025) * 5.2 = 0.52
        assertEquals(0.52f, NotchVoiceEngine.computeWaveLevel(0.125f), 0.001f)
        // Loud speech clamps at 1.0
        assertEquals(1f, NotchVoiceEngine.computeWaveLevel(0.8f), 0.0001f)
    }

    @Test
    fun wavHeaderIsValidRiffPcm16Mono16kHz() {
        val pcm = ByteArray(3200) // 100ms of 16kHz mono PCM16
        val wav = NotchVoiceEngine.wrapPcm16AsWav(pcm, sampleRate = 16000, channels = 1, bitsPerSample = 16)
        assertEquals(44 + pcm.size, wav.size)
        assertEquals("RIFF", String(wav, 0, 4, Charsets.US_ASCII))
        assertEquals("WAVE", String(wav, 8, 4, Charsets.US_ASCII))
        assertEquals("fmt ", String(wav, 12, 4, Charsets.US_ASCII))
        assertEquals("data", String(wav, 36, 4, Charsets.US_ASCII))
        // AudioFormat PCM = 1
        assertEquals(1, (wav[20].toInt() and 0xFF) or ((wav[21].toInt() and 0xFF) shl 8))
        // Channels = 1
        assertEquals(1, (wav[22].toInt() and 0xFF) or ((wav[23].toInt() and 0xFF) shl 8))
        // Sample rate = 16000
        val sr = (wav[24].toInt() and 0xFF) or
            ((wav[25].toInt() and 0xFF) shl 8) or
            ((wav[26].toInt() and 0xFF) shl 16) or
            ((wav[27].toInt() and 0xFF) shl 24)
        assertEquals(16000, sr)
        // Data size = 3200
        val dataSize = (wav[40].toInt() and 0xFF) or
            ((wav[41].toInt() and 0xFF) shl 8) or
            ((wav[42].toInt() and 0xFF) shl 16) or
            ((wav[43].toInt() and 0xFF) shl 24)
        assertEquals(3200, dataSize)
        assertTrue(NotchVoiceEngine.SILENCE_AUTO_STOP_MS == 1500L)
        assertTrue(NotchVoiceEngine.MAX_DURATION_MS == 120_000L)
        assertTrue(NotchVoiceEngine.NO_AUDIO_WATCHDOG_MS == 3000L)
    }
}
