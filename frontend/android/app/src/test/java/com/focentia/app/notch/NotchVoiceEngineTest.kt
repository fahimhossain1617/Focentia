package com.focentia.app.notch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class NotchVoiceEngineTest {

    @Test
    fun waveLevelFormulaRespondsToSoftSpeechAndClamps() {
        // Silence / below noise gate -> 0.0
        assertEquals(0f, NotchVoiceEngine.computeWaveLevel(0f, 0.002f), 0.0001f)
        assertEquals(0f, NotchVoiceEngine.computeWaveLevel(0.008f, 0.002f), 0.0001f)
        // Soft speech clearly differs from silence
        val soft = NotchVoiceEngine.computeWaveLevel(0.02f, 0.002f)
        assertTrue("Expected soft speech level > 0.3, got $soft", soft > 0.3f)
        // Loud speech is stronger than soft and clamps at 1.0
        val normal = NotchVoiceEngine.computeWaveLevel(0.08f, 0.002f)
        assertTrue("Expected normal > soft", normal > soft)
        assertEquals(1f, NotchVoiceEngine.computeWaveLevel(0.8f, 0.002f), 0.0001f)
    }

    @Test
    fun softSpeechNormalizationBoostsQuietWithoutClippingLoud() {
        // Quiet PCM16 (~0.03 peak) gets boosted toward ~0.45 capped at 6x
        val quietPcm = ByteArray(200)
        for (i in 0 until 100) {
            val s = 1000 // ~0.0305
            quietPcm[i * 2] = (s and 0xFF).toByte()
            quietPcm[i * 2 + 1] = ((s shr 8) and 0xFF).toByte()
        }
        val boosted = NotchVoiceEngine.normalizeLowLevelPcm16(quietPcm)
        val boostedSample = (boosted[0].toInt() and 0xFF) or (boosted[1].toInt() shl 8)
        assertTrue("Expected quiet sample boosted above 4000, got $boostedSample", boostedSample > 4000)

        // Loud PCM16 (~0.6 peak) stays untouched
        val loudPcm = ByteArray(200)
        for (i in 0 until 100) {
            val s = 20000 // ~0.61
            loudPcm[i * 2] = (s and 0xFF).toByte()
            loudPcm[i * 2 + 1] = ((s shr 8) and 0xFF).toByte()
        }
        val untouched = NotchVoiceEngine.normalizeLowLevelPcm16(loudPcm)
        val loudSample = (untouched[0].toInt() and 0xFF) or (untouched[1].toInt() shl 8)
        assertEquals(20000, loudSample)
    }

    @Test
    fun adaptiveVadTracksNoiseFloorAndUsesUpdatedTiming() {
        val vad = NotchVoiceEngine.VadStateTracker(startedMs = 0L)
        // Ambient quiet frames keep hasSpoken false
        assertEquals(NotchVoiceEngine.VadDecision.CONTINUE, vad.onFrame(0.0015f, 100L))
        assertEquals(NotchVoiceEngine.VadDecision.CONTINUE, vad.onFrame(0.0015f, 200L))
        assertTrue(!vad.hasSpoken)
        // Whispered speech above adaptive threshold triggers after hysteresis
        assertEquals(NotchVoiceEngine.VadDecision.CONTINUE, vad.onFrame(0.008f, 300L))
        assertEquals(NotchVoiceEngine.VadDecision.SPEECH_STARTED, vad.onFrame(0.008f, 360L))
        // Short natural pause (< 1400ms) does not stop
        assertEquals(NotchVoiceEngine.VadDecision.CONTINUE, vad.onFrame(0.001f, 1200L))
        // Sustained silence >= 1400ms stops
        assertEquals(NotchVoiceEngine.VadDecision.STOP_SILENCE, vad.onFrame(0.001f, 1800L))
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
        assertTrue(NotchVoiceEngine.SILENCE_AUTO_STOP_MS == 1400L)
        assertTrue(NotchVoiceEngine.PRE_ROLL_MS == 700L)
        assertTrue(NotchVoiceEngine.MAX_DURATION_MS == 120_000L)
        assertTrue(NotchVoiceEngine.NO_AUDIO_WATCHDOG_MS == 3000L)
    }
}
