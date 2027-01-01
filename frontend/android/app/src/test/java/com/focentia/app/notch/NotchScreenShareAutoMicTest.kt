package com.focentia.app.notch

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream

class NotchScreenShareAutoMicTest {

    @Test
    fun continuousAutoMicStaysInActiveStandbyAcrossLongSilence() {
        val vad = NotchVoiceEngine.VadStateTracker(
            startedMs = 1_000L,
            continuousAutoMic = true,
        )

        // 20 seconds and even 3 minutes of silence must NOT drop to STOP_IDLE or STOP_MAX_DURATION
        assertEquals(NotchVoiceEngine.VadDecision.CONTINUE, vad.onFrame(0.002f, 16_500L))
        assertEquals(NotchVoiceEngine.VadDecision.CONTINUE, vad.onFrame(0.003f, 190_000L))
        assertFalse(vad.hasSpoken)
    }

    @Test
    fun standaloneModeStillStopsAfter15sIdleSilence() {
        val vad = NotchVoiceEngine.VadStateTracker(
            startedMs = 1_000L,
            continuousAutoMic = false,
        )

        assertEquals(NotchVoiceEngine.VadDecision.CONTINUE, vad.onFrame(0.002f, 15_999L))
        assertEquals(NotchVoiceEngine.VadDecision.STOP_IDLE, vad.onFrame(0.002f, 16_000L))
        assertFalse(vad.hasSpoken)
    }

    @Test
    fun vadHysteresisRequiresTwoFramesAnd850msSustainedSilence() {
        val vad = NotchVoiceEngine.VadStateTracker(
            startedMs = 0L,
            continuousAutoMic = true,
        )

        // Single spike frame does not trigger speech
        assertEquals(NotchVoiceEngine.VadDecision.CONTINUE, vad.onFrame(0.05f, 100L))
        assertFalse(vad.hasSpoken)
        // Decays back to 0 on quiet frame
        assertEquals(NotchVoiceEngine.VadDecision.CONTINUE, vad.onFrame(0.001f, 164L))
        assertFalse(vad.hasSpoken)

        // 2 consecutive speech frames -> SPEECH_STARTED
        assertEquals(NotchVoiceEngine.VadDecision.CONTINUE, vad.onFrame(0.03f, 500L))
        assertEquals(NotchVoiceEngine.VadDecision.SPEECH_STARTED, vad.onFrame(0.04f, 564L))
        assertTrue(vad.hasSpoken)

        // Brief 600ms pause mid-sentence must NOT stop (< 1400ms)
        assertEquals(NotchVoiceEngine.VadDecision.CONTINUE, vad.onFrame(0.002f, 1_164L))

        // Continued speaking refreshes lastVoiceMs
        assertEquals(NotchVoiceEngine.VadDecision.SPEECH_ACTIVE, vad.onFrame(0.04f, 1_220L))

        // 1400ms sustained silence after last voice frame -> STOP_SILENCE
        assertEquals(NotchVoiceEngine.VadDecision.CONTINUE, vad.onFrame(0.002f, 2_619L))
        assertEquals(NotchVoiceEngine.VadDecision.STOP_SILENCE, vad.onFrame(0.002f, 2_620L))
    }

    @Test
    fun maxDurationCountsFromSpeechStartInContinuousMode() {
        val vad = NotchVoiceEngine.VadStateTracker(
            startedMs = 0L,
            continuousAutoMic = true,
        )
        // Silent for 130s in standby, then start speaking
        assertEquals(NotchVoiceEngine.VadDecision.CONTINUE, vad.onFrame(0.001f, 130_000L))
        assertEquals(NotchVoiceEngine.VadDecision.CONTINUE, vad.onFrame(0.03f, 130_064L))
        assertEquals(NotchVoiceEngine.VadDecision.SPEECH_STARTED, vad.onFrame(0.03f, 130_128L))
        // Still active 60s into speech
        assertEquals(NotchVoiceEngine.VadDecision.SPEECH_ACTIVE, vad.onFrame(0.03f, 190_128L))
        // Stops at 120s from speechStartedMs (130_128 + 120_000 = 250_128)
        assertEquals(NotchVoiceEngine.VadDecision.STOP_MAX_DURATION, vad.onFrame(0.03f, 250_128L))
    }

    @Test
    fun preRollRingBufferPreservesLatest400msWithoutOverflow() {
        val buf = NotchVoiceEngine.PreRollPcmBuffer(capacityBytes = 8)
        buf.append(byteArrayOf(1, 2, 3, 4, 5), 5)
        buf.append(byteArrayOf(6, 7, 8, 9, 10), 5)
        val out = ByteArrayOutputStream()
        val drained = buf.drainTo(out)
        assertEquals(8, drained)
        assertArrayEquals(byteArrayOf(3, 4, 5, 6, 7, 8, 9, 10), out.toByteArray())
        // Draining again yields empty
        assertEquals(0, buf.drainTo(ByteArrayOutputStream()))
    }

    @Test
    fun postTranscribeAndAiIdleRearmRespectManualMuteOverride() {
        // Empty transcript in Screen Share auto-rearms Active Standby unless manually muted
        assertEquals(
            NotchVoiceEngine.RearmAction.REARM_ACTIVE_STANDBY,
            NotchVoiceEngine.decidePostTranscribeAction(
                isSuccess = false,
                isEmpty = true,
                httpCode = 200,
                continuousAutoMic = true,
                manuallyPaused = false,
                isVoiceOpen = true,
            ),
        )
        assertEquals(
            NotchVoiceEngine.RearmAction.SHOW_FOLLOW_UP_PAUSE,
            NotchVoiceEngine.decidePostTranscribeAction(
                isSuccess = false,
                isEmpty = true,
                httpCode = 200,
                continuousAutoMic = true,
                manuallyPaused = true,
                isVoiceOpen = true,
            ),
        )
        // Transient error in Screen Share rearms after delay; 401 fails explicitly
        assertEquals(
            NotchVoiceEngine.RearmAction.REARM_AFTER_DELAY,
            NotchVoiceEngine.decidePostTranscribeAction(
                isSuccess = false,
                isEmpty = false,
                httpCode = 500,
                continuousAutoMic = true,
                manuallyPaused = false,
                isVoiceOpen = true,
            ),
        )
        assertEquals(
            NotchVoiceEngine.RearmAction.FAIL_ERROR,
            NotchVoiceEngine.decidePostTranscribeAction(
                isSuccess = false,
                isEmpty = false,
                httpCode = 401,
                continuousAutoMic = true,
                manuallyPaused = false,
                isVoiceOpen = true,
            ),
        )

        // Post-AI response re-arm
        assertTrue(
            NotchVoiceEngine.shouldRearmOnAiIdle(
                wasBusy = true,
                isBusy = false,
                isVoiceOpen = true,
                isTranscribing = false,
                manuallyPaused = false,
                isMicPaused = true,
                voiceState = NotchVoiceEngine.VoiceState.IDLE,
                continuousAutoMic = true,
            ),
        )
        // Manual mute blocks post-AI auto-rearm
        assertFalse(
            NotchVoiceEngine.shouldRearmOnAiIdle(
                wasBusy = true,
                isBusy = false,
                isVoiceOpen = true,
                isTranscribing = false,
                manuallyPaused = true,
                isMicPaused = true,
                voiceState = NotchVoiceEngine.VoiceState.IDLE,
                continuousAutoMic = true,
            ),
        )
        // Already listening does not restart capture
        assertFalse(
            NotchVoiceEngine.shouldRearmOnAiIdle(
                wasBusy = false,
                isBusy = false,
                isVoiceOpen = true,
                isTranscribing = false,
                manuallyPaused = false,
                isMicPaused = false,
                voiceState = NotchVoiceEngine.VoiceState.LISTENING,
                continuousAutoMic = true,
            ),
        )
    }

    @Test
    fun staticPdfScreenFallsBackToCachedFrameAndPreservesDiaryGuard() {
        assertEquals(
            NotchScreenShareManager.StaticFallbackDecision.USE_FRESH_FRAME,
            NotchScreenShareManager.resolveStaticFallbackDecision(
                route = "learning",
                hasFreshFrame = true,
                hasCachedFrame = true,
            ),
        )
        assertEquals(
            NotchScreenShareManager.StaticFallbackDecision.USE_CACHED_FRAME,
            NotchScreenShareManager.resolveStaticFallbackDecision(
                route = "external_pdf_viewer",
                hasFreshFrame = false,
                hasCachedFrame = true,
            ),
        )
        assertEquals(
            NotchScreenShareManager.StaticFallbackDecision.BLOCK_DIARY,
            NotchScreenShareManager.resolveStaticFallbackDecision(
                route = "diary",
                hasFreshFrame = true,
                hasCachedFrame = true,
            ),
        )
        assertEquals(
            NotchScreenShareManager.StaticFallbackDecision.FAIL_NO_FRAME,
            NotchScreenShareManager.resolveStaticFallbackDecision(
                route = "today",
                hasFreshFrame = false,
                hasCachedFrame = false,
            ),
        )
    }

    @Test
    fun visionDownscaleCapsLongEdgeAt1600PreservingAspect() {
        assertEquals(720 to 1600, NotchScreenShareManager.computeScaledDimensions(1080, 2400, maxSide = 1600))
        assertEquals(1600 to 900, NotchScreenShareManager.computeScaledDimensions(3200, 1800, maxSide = 1600))
        assertEquals(1080 to 1440, NotchScreenShareManager.computeScaledDimensions(1080, 1440, maxSide = 1600))
    }

    @Test
    fun jobManagerPreservesVisionAttachmentAcrossRetriesAndClearsShareOnOwnerSwitch() {
        NotchJobManager.resetForTesting()
        val (job1, isNew1) = NotchJobManager.createOrGetJob(
            userId = "user-a",
            conversationId = "conv-1",
            clientMessageId = "msg-1",
            text = "What does this PDF say?",
            source = "notch",
            imageBase64 = "FAKE_BASE64_JPEG",
            imageMime = "image/jpeg",
        )
        assertTrue(isNew1)
        assertEquals("FAKE_BASE64_JPEG", job1.imageBase64)

        NotchJobManager.transition(job1.jobId, NotchJobState.ERROR, error = "network")

        val (retried, isNewRetry) = NotchJobManager.createOrGetJob(
            userId = "user-a",
            conversationId = "conv-1",
            clientMessageId = "msg-1",
            text = "What does this PDF say?",
            source = "notch",
            imageBase64 = null,
            allowRetryError = true,
        )
        assertTrue(isNewRetry)
        assertEquals("FAKE_BASE64_JPEG", retried.imageBase64)
        assertEquals("image/jpeg", retried.imageMime)

        NotchJobManager.cancelAllForOwnerSwitch(null)
        assertFalse(NotchScreenShareManager.isSharing)
        assertEquals(null, NotchJobManager.getActiveJob())
    }
}
