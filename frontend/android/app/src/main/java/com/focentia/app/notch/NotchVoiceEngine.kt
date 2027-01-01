package com.focentia.app.notch

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.content.ContextCompat
import com.focentia.app.BuildConfig
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.sqrt

/**
 * Native Android Notch Voice Engine using AudioRecord 16kHz mono PCM16 (Section D).
 * - Requests RECORD_AUDIO from a visible Activity ([NotchMicPermissionActivity]).
 * - Upgrades foreground service safely to microphone type inside try/catch.
 * - Single capture buffer feeds both RMS loudness (SilkWave + DotMatrix, ~30fps)
 *   and PCM16 -> WAV upload to /api/glory/transcribe (auto Bangla/English).
 * - State machine: IDLE -> STARTING -> LISTENING -> TRANSCRIBING -> [job states] -> IDLE (+ ERROR).
 * - Crisp VAD endpointing: stops after 850ms sustained silence following speech (with 2-frame
 *   hysteresis and 400ms pre-roll buffer), on manual mic tap, or at 2 minutes max speech.
 * - Supports continuous Screen-Share Active Standby (`continuousAutoMic = true`), staying armed
 *   across silence and post-AI/Empty/transient-Error turns unless manually muted.
 * - 3s no-audio watchdog -> "Can't hear you. Check microphone permission." + Retry.
 * - Releases AudioRecord in every exit path.
 */
class NotchVoiceEngine(
    private val context: Context,
    private val store: NotchStore,
) {
    enum class VoiceState {
        IDLE,
        STARTING,
        LISTENING,
        TRANSCRIBING,
        ERROR,
    }

    enum class VadDecision {
        CONTINUE,
        SPEECH_STARTED,
        SPEECH_ACTIVE,
        STOP_IDLE,
        STOP_SILENCE,
        STOP_MAX_DURATION,
    }

    enum class RearmAction {
        NONE,
        FAIL_ERROR,
        SHOW_FOLLOW_UP_PAUSE,
        REARM_ACTIVE_STANDBY,
        REARM_AFTER_DELAY,
    }

    /** Rolling ring buffer keeping the latest [capacityBytes] of PCM16 audio before VAD triggers. */
    class PreRollPcmBuffer(private val capacityBytes: Int) {
        private val ring = ByteArray(capacityBytes.coerceAtLeast(1))
        private var writePos = 0
        private var size = 0

        fun append(src: ByteArray, length: Int) {
            if (capacityBytes <= 0 || length <= 0) return
            val count = length.coerceAtMost(src.size)
            if (count >= capacityBytes) {
                val offset = count - capacityBytes
                System.arraycopy(src, offset, ring, 0, capacityBytes)
                writePos = 0
                size = capacityBytes
                return
            }
            val firstPart = (capacityBytes - writePos).coerceAtMost(count)
            System.arraycopy(src, 0, ring, writePos, firstPart)
            val remaining = count - firstPart
            if (remaining > 0) {
                System.arraycopy(src, firstPart, ring, 0, remaining)
            }
            writePos = (writePos + count) % capacityBytes
            size = (size + count).coerceAtMost(capacityBytes)
        }

        fun drainTo(out: ByteArrayOutputStream): Int {
            if (size <= 0) return 0
            val startPos = (writePos - size + capacityBytes) % capacityBytes
            val firstPart = (capacityBytes - startPos).coerceAtMost(size)
            out.write(ring, startPos, firstPart)
            val remaining = size - firstPart
            if (remaining > 0) {
                out.write(ring, 0, remaining)
            }
            val drained = size
            clear()
            return drained
        }

        fun clear() {
            writePos = 0
            size = 0
        }
    }

    /** Pure VAD + endpointing state machine shared between runtime capture and unit tests. */
    class VadStateTracker(
        startedMs: Long,
        private val continuousAutoMic: Boolean = false,
        private val silenceAutoStopMs: Long = SILENCE_AUTO_STOP_MS,
        private val idleAutoOffMs: Long = IDLE_AUTO_OFF_MS,
        private val maxDurationMs: Long = MAX_DURATION_MS,
    ) {
        private val startMs: Long = startedMs
        var speechStartedMs: Long = 0L
            private set
        var lastVoiceMs: Long = startedMs
            private set
        var hasSpoken: Boolean = false
            private set
        var speechFrames: Int = 0
            private set
        var noiseFloorRms: Float = 0.002f
            private set

        fun currentThreshold(): Float = (noiseFloorRms * 2.2f).coerceAtLeast(SPEECH_VAD_RMS)

        fun onFrame(rms: Float, nowMs: Long): VadDecision {
            var transitionedToSpeech = false
            var speechActive = false
            val threshold = currentThreshold()
            if (rms > threshold) {
                speechFrames += 1
                if (speechFrames >= SPEECH_HYSTERESIS_FRAMES) {
                    if (!hasSpoken) {
                        hasSpoken = true
                        speechStartedMs = nowMs
                        transitionedToSpeech = true
                    } else {
                        speechActive = true
                    }
                    lastVoiceMs = nowMs
                }
            } else {
                speechFrames = (speechFrames - 1).coerceAtLeast(0)
                // Slowly track ambient noise floor strictly during non-speech
                if (!hasSpoken) {
                    val alpha = if (rms < noiseFloorRms) 0.15f else 0.03f
                    noiseFloorRms = (noiseFloorRms * (1f - alpha) + rms * alpha).coerceIn(0.001f, 0.015f)
                }
            }

            if (!hasSpoken && !continuousAutoMic && nowMs - startMs >= idleAutoOffMs) {
                return VadDecision.STOP_IDLE
            }
            if (hasSpoken && nowMs - lastVoiceMs >= silenceAutoStopMs) {
                return VadDecision.STOP_SILENCE
            }
            if (hasSpoken && nowMs - speechStartedMs >= maxDurationMs) {
                return VadDecision.STOP_MAX_DURATION
            }
            if (!hasSpoken && !continuousAutoMic && nowMs - startMs >= maxDurationMs) {
                return VadDecision.STOP_MAX_DURATION
            }
            return when {
                transitionedToSpeech -> VadDecision.SPEECH_STARTED
                speechActive -> VadDecision.SPEECH_ACTIVE
                else -> VadDecision.CONTINUE
            }
        }
    }

    interface Listener {
        fun onLevel(level: Float)
        fun onStateChanged()
        fun onIdleShutOff()
        fun onFinalTranscript(text: String)
        fun onDictationTranscript(text: String) {}
        fun onResumeCancelledAi() {}
    }

    var listener: Listener? = null

    @Volatile
    var voiceState: VoiceState = VoiceState.IDLE
        private set
    var isVoiceOpen: Boolean = false
        private set
    var isDictationActive: Boolean = false
        private set
    var isMicPaused: Boolean = false
        private set
    var isTranscribing: Boolean = false
        private set
    var isContinuousAutoMicMode: Boolean = false
        private set
    var isManuallyPaused: Boolean = false
        private set
    var liveTranscript: String = ""
        private set
    var followUpPrompt: String? = null
        private set
    var errorMessage: String? = null
        private set

    private val mainHandler = Handler(Looper.getMainLooper())
    private val captureExecutor = Executors.newSingleThreadExecutor()
    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val recordingActive = AtomicBoolean(false)

    @Volatile
    private var audioRecord: AudioRecord? = null
    private var isBusyRef = false
    private var generationToken = 0L

    private fun hasRecordAudioPermission(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    private fun permissionMissingMessage(): String {
        val isBn = store.loadConfig().language == "bn"
        return if (isBn) "মাইক্রোফোনের অনুমতি চালু নেই। অনুগ্রহ করে অনুমতি দাও।"
        else "Microphone permission is off. Please allow Microphone in Settings."
    }

    private fun isCaptureSessionOpen(): Boolean = isVoiceOpen || isDictationActive

    fun startDictation() {
        if (isDictationActive) {
            stopDictationAndTranscribe()
            return
        }
        if (isVoiceOpen) {
            stopVoice()
        }
        isDictationActive = true
        isVoiceOpen = false
        isContinuousAutoMicMode = false
        followUpPrompt = null
        errorMessage = null
        voiceState = VoiceState.STARTING
        isMicPaused = false
        isManuallyPaused = false
        listener?.onStateChanged()

        ensurePermissionAndStartCapture()
    }

    fun stopDictationAndTranscribe() {
        if (!isDictationActive) return
        if (isTranscribing) return
        if (voiceState == VoiceState.STARTING) {
            stopDictation()
            return
        }
        // Let the capture loop exit cleanly and transcribe any captured speech
        recordingActive.set(false)
    }

    fun stopDictation() {
        if (!isDictationActive && voiceState == VoiceState.IDLE) return
        generationToken += 1
        isDictationActive = false
        isMicPaused = false
        isManuallyPaused = false
        isTranscribing = false
        voiceState = VoiceState.IDLE
        errorMessage = null
        stopCaptureOnly()
        listener?.onLevel(0f)
        listener?.onStateChanged()
    }

    fun startVoice(isNewConversation: Boolean = true, continuousAutoMic: Boolean = false) {
        if (isDictationActive) {
            stopDictation()
        }
        isVoiceOpen = true
        isDictationActive = false
        isContinuousAutoMicMode = continuousAutoMic
        if (isNewConversation) {
            liveTranscript = ""
        }
        followUpPrompt = null
        errorMessage = null
        voiceState = VoiceState.STARTING
        isMicPaused = false
        isManuallyPaused = false
        listener?.onStateChanged()

        ensurePermissionAndStartCapture()
    }

    private fun ensurePermissionAndStartCapture() {
        val granted = hasRecordAudioPermission()
        val needsFgsUpgrade =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.R &&
                NotchService.instance?.let { !it.hasMicrophoneFgsType } == true
        if (!granted || needsFgsUpgrade) {
            Log.i(TAG, "Ensuring RECORD_AUDIO + mic FGS via NotchMicPermissionActivity (granted=$granted, needsFgsUpgrade=$needsFgsUpgrade)")
            val myGen = ++generationToken
            NotchMicPermissionActivity.ensureMicPermissionAndFgs(context) { ok ->
                mainHandler.post {
                    if (!isCaptureSessionOpen() || myGen != generationToken || isMicPaused || isManuallyPaused) return@post
                    if (ok) {
                        beginAudioRecordCapture()
                    } else if (!hasRecordAudioPermission()) {
                        failVoice(permissionMissingMessage())
                    } else {
                        val isBn = store.loadConfig().language == "bn"
                        failVoice(
                            if (isBn) "ব্যাকগ্রাউন্ড মাইক সার্ভিস চালু করা যায়নি। আবার চেষ্টা করো।"
                            else "Could not start background microphone service. Tap Retry."
                        )
                    }
                }
            }
            return
        }

        beginAudioRecordCapture()
    }

    @SuppressLint("MissingPermission")
    private fun beginAudioRecordCapture() {
        stopCaptureOnly()
        if (!isCaptureSessionOpen() || isMicPaused || isManuallyPaused) return

        if (!hasRecordAudioPermission()) {
            failVoice(permissionMissingMessage())
            return
        }

        // Never downgrade FGS from background on Android 14+; only upgrade if needed & safe
        val svc = NotchService.instance
        if (svc != null && !svc.hasMicrophoneFgsType) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                Log.w(TAG, "Microphone FGS type missing on Android 14+; skipping background FGS downgrade")
                val isBn = store.loadConfig().language == "bn"
                failVoice(
                    if (isBn) "মাইক সার্ভিস প্রস্তুত নয়। আবার চেষ্টা করো।"
                    else "Microphone service is not ready. Tap Retry."
                )
                return
            } else {
                try {
                    svc.updateForegroundForVoice()
                } catch (t: Throwable) {
                    Log.w(TAG, "FGS microphone upgrade skipped: ${t.javaClass.simpleName}")
                }
            }
        }

        val myGen = ++generationToken
        val continuousSnapshot = isContinuousAutoMicMode
        val minBuf = AudioRecord.getMinBufferSize(
            SAMPLE_RATE_HZ,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
        )
        if (minBuf <= 0) {
            failVoice("Microphone unavailable on this device.")
            return
        }
        val bufferSize = maxOf(minBuf * 2, SAMPLE_RATE_HZ) // >= ~0.5s buffer

        val rec = try {
            val vr = AudioRecord(
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                SAMPLE_RATE_HZ,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                bufferSize,
            )
            if (vr.state == AudioRecord.STATE_INITIALIZED) {
                vr
            } else {
                try { vr.release() } catch (_: Throwable) {}
                AudioRecord(
                    MediaRecorder.AudioSource.MIC,
                    SAMPLE_RATE_HZ,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufferSize,
                )
            }
        } catch (t: Throwable) {
            try {
                AudioRecord(
                    MediaRecorder.AudioSource.MIC,
                    SAMPLE_RATE_HZ,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufferSize,
                )
            } catch (t2: Throwable) {
                failVoice("Could not open microphone: ${t2.javaClass.simpleName}")
                return
            }
        }

        if (rec.state != AudioRecord.STATE_INITIALIZED) {
            try { rec.release() } catch (_: Throwable) {}
            val isBn = store.loadConfig().language == "bn"
            failVoice(
                if (!hasRecordAudioPermission()) permissionMissingMessage()
                else if (isBn) "মাইক্রোফোন এখন ব্যস্ত বা চালু করা যায়নি। আবার চেষ্টা করো।"
                else "Microphone is busy or unavailable. Tap Retry."
            )
            return
        }

        val dictationSnapshot = isDictationActive
        audioRecord = rec
        recordingActive.set(true)
        voiceState = VoiceState.LISTENING
        isMicPaused = false
        listener?.onStateChanged()

        captureExecutor.submit {
            val pcmOut = ByteArrayOutputStream(SAMPLE_RATE_HZ * 2 * 4)
            val preRoll = PreRollPcmBuffer(PRE_ROLL_BYTES)
            val chunk = ShortArray(1024)
            val frameBytes = ByteArray(chunk.size * 2)
            val startedMs = System.currentTimeMillis()
            val vad = VadStateTracker(
                startedMs = startedMs,
                continuousAutoMic = continuousSnapshot,
            )
            var lastLevelPushMs = 0L
            var receivedNonZeroFrame = false
            val agc: AutomaticGainControl? = try {
                if (AutomaticGainControl.isAvailable()) {
                    AutomaticGainControl.create(rec.audioSessionId)?.apply { enabled = true }
                } else null
            } catch (_: Throwable) { null }
            val ns: NoiseSuppressor? = try {
                if (NoiseSuppressor.isAvailable()) {
                    NoiseSuppressor.create(rec.audioSessionId)?.apply { enabled = true }
                } else null
            } catch (_: Throwable) { null }

            try {
                rec.startRecording()
                Log.i(TAG, "AudioRecord started 16kHz mono PCM16 continuous=$continuousSnapshot dictation=$dictationSnapshot")

                while (recordingActive.get() && myGen == generationToken && isCaptureSessionOpen() && !isMicPaused) {
                    val read = rec.read(chunk, 0, chunk.size)
                    val now = System.currentTimeMillis()

                    if (read < 0) {
                        Log.w(TAG, "AudioRecord read error=$read")
                        break
                    }
                    if (read > 0) {
                        var sumSq = 0.0
                        var nonZero = false
                        for (i in 0 until read) {
                            val s = chunk[i]
                            if (s.toInt() != 0) nonZero = true
                            val norm = s / 32768.0
                            sumSq += norm * norm
                            val byteIdx = i * 2
                            frameBytes[byteIdx] = (s.toInt() and 0xFF).toByte()
                            frameBytes[byteIdx + 1] = ((s.toInt() shr 8) and 0xFF).toByte()
                        }
                        if (nonZero) {
                            receivedNonZeroFrame = true
                        }
                        val rms = sqrt(sumSq / read).toFloat().coerceIn(0f, 1f)
                        val waveLevel = computeWaveLevel(rms, vad.noiseFloorRms)
                        if (BuildConfig.DEBUG && now - lastLevelPushMs >= LEVEL_PUSH_INTERVAL_MS) {
                            Log.d(TAG, "VoiceInput rms=${"%.4f".format(rms)} wave=${"%.2f".format(waveLevel)} floor=${"%.4f".format(vad.noiseFloorRms)}")
                        }

                        if (now - lastLevelPushMs >= LEVEL_PUSH_INTERVAL_MS) {
                            lastLevelPushMs = now
                            mainHandler.post {
                                if (isCaptureSessionOpen() && !isMicPaused) {
                                    listener?.onLevel(waveLevel)
                                }
                            }
                        }

                        val decision = vad.onFrame(rms, now)
                        when (decision) {
                            VadDecision.SPEECH_STARTED -> {
                                preRoll.drainTo(pcmOut)
                                pcmOut.write(frameBytes, 0, read * 2)
                                if (isBusyRef) {
                                    isBusyRef = false
                                    mainHandler.post { listener?.onResumeCancelledAi() }
                                }
                            }
                            VadDecision.SPEECH_ACTIVE -> {
                                pcmOut.write(frameBytes, 0, read * 2)
                                if (isBusyRef) {
                                    isBusyRef = false
                                    mainHandler.post { listener?.onResumeCancelledAi() }
                                }
                            }
                            VadDecision.CONTINUE -> {
                                if (vad.hasSpoken) {
                                    pcmOut.write(frameBytes, 0, read * 2)
                                } else {
                                    preRoll.append(frameBytes, read * 2)
                                }
                            }
                            VadDecision.STOP_IDLE -> {
                                Log.i(TAG, "15s idle with no speech -> shutting mic off cleanly")
                                break
                            }
                            VadDecision.STOP_SILENCE -> {
                                if (vad.hasSpoken) {
                                    pcmOut.write(frameBytes, 0, read * 2)
                                }
                                Log.i(TAG, "${SILENCE_AUTO_STOP_MS}ms silence after speech -> stopping & transcribing")
                                break
                            }
                            VadDecision.STOP_MAX_DURATION -> {
                                if (vad.hasSpoken) {
                                    pcmOut.write(frameBytes, 0, read * 2)
                                }
                                Log.i(TAG, "2-minute max reached -> stopping & transcribing")
                                break
                            }
                        }
                    }

                    // D4: 3s no-audio watchdog
                    if (!receivedNonZeroFrame && now - startedMs >= NO_AUDIO_WATCHDOG_MS) {
                        mainHandler.post {
                            if (myGen == generationToken && isCaptureSessionOpen()) {
                                val isBn = store.loadConfig().language == "bn"
                                failVoice(
                                    if (!hasRecordAudioPermission()) permissionMissingMessage()
                                    else if (isBn) "মাইক্রোফোন থেকে কোনো শব্দ পাওয়া যাচ্ছে না। অন্য কোনো অ্যাপ মাইক ব্যবহার করছে কিনা দেখে আবার চেষ্টা করো।"
                                    else "No audio detected from microphone. Make sure no other app is using it and tap Retry."
                                )
                            }
                        }
                        return@submit
                    }
                }
            } catch (t: Throwable) {
                Log.e(TAG, "AudioRecord capture error: ${t.javaClass.simpleName}")
                mainHandler.post {
                    if (myGen == generationToken && isCaptureSessionOpen()) {
                        failVoice("Microphone capture failed. Please retry.")
                    }
                }
                return@submit
            } finally {
                recordingActive.set(false)
                try { agc?.release() } catch (_: Throwable) {}
                try { ns?.release() } catch (_: Throwable) {}
                try {
                    if (rec.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                        rec.stop()
                    }
                } catch (_: Throwable) {
                }
                try {
                    rec.release()
                } catch (_: Throwable) {
                }
                if (audioRecord === rec) audioRecord = null
                mainHandler.post { listener?.onLevel(0f) }
            }

            if (myGen != generationToken || !isCaptureSessionOpen()) return@submit

            val pcmBytes = pcmOut.toByteArray()
            if ((vad.hasSpoken || dictationSnapshot) && pcmBytes.size > MIN_PCM_BYTES) {
                val normalizedPcm = normalizeLowLevelPcm16(pcmBytes)
                val wavBytes = wrapPcm16AsWav(normalizedPcm, SAMPLE_RATE_HZ, 1, 16)
                transcribeWav(wavBytes, myGen, dictationSnapshot)
            } else {
                mainHandler.post {
                    if (myGen == generationToken && isCaptureSessionOpen()) {
                        if (dictationSnapshot) {
                            isDictationActive = false
                            voiceState = VoiceState.IDLE
                            listener?.onStateChanged()
                        } else if (continuousSnapshot && !isManuallyPaused) {
                            startVoice(isNewConversation = false, continuousAutoMic = true)
                        } else {
                            val wasManualPause = isMicPaused || isManuallyPaused
                            isMicPaused = true
                            voiceState = VoiceState.IDLE
                            if (!wasManualPause) {
                                listener?.onIdleShutOff()
                            }
                            listener?.onStateChanged()
                        }
                    }
                }
            }
        }
    }

    private fun transcribeWav(wavBytes: ByteArray, myGen: Long, isDictation: Boolean = false) {
        mainHandler.post {
            if (myGen != generationToken || !isCaptureSessionOpen()) return@post
            isTranscribing = true
            isMicPaused = true
            voiceState = VoiceState.TRANSCRIBING
            listener?.onLevel(0f)
            listener?.onStateChanged()
        }

        ioExecutor.submit {
            val outcome = NotchAiHttpClient.transcribeAudioBytesWithResult(
                store = store,
                audioBytes = wavBytes,
                fileName = "voice.wav",
                mimeType = "audio/wav",
            )
            mainHandler.post {
                isTranscribing = false
                if (myGen != generationToken || !isCaptureSessionOpen()) return@post
                val isBn = store.loadConfig().language == "bn"
                if (isDictation) {
                    isDictationActive = false
                    isMicPaused = false
                    voiceState = VoiceState.IDLE
                    when (outcome) {
                        is NotchAiHttpClient.TranscribeOutcome.Ok -> {
                            val txt = outcome.text.trim()
                            listener?.onStateChanged()
                            if (txt.isNotEmpty()) {
                                listener?.onDictationTranscript(txt)
                            }
                        }
                        is NotchAiHttpClient.TranscribeOutcome.Empty -> {
                            listener?.onStateChanged()
                        }
                        is NotchAiHttpClient.TranscribeOutcome.Error -> {
                            failVoice(outcome.detail)
                        }
                    }
                    return@post
                }
                when (outcome) {
                    is NotchAiHttpClient.TranscribeOutcome.Ok -> {
                        val txt = outcome.text.trim()
                        if (BuildConfig.DEBUG) {
                            Log.d(TAG, "VoiceTranscript len=${txt.length} text=\"$txt\"")
                        }
                        liveTranscript = txt
                        voiceState = VoiceState.IDLE
                        isBusyRef = true
                        listener?.onStateChanged()
                        listener?.onFinalTranscript(txt)
                    }
                    is NotchAiHttpClient.TranscribeOutcome.Empty -> {
                        when (
                            decidePostTranscribeAction(
                                isSuccess = false,
                                isEmpty = true,
                                httpCode = outcome.httpCode,
                                continuousAutoMic = isContinuousAutoMicMode,
                                manuallyPaused = isManuallyPaused,
                                isVoiceOpen = isVoiceOpen,
                            )
                        ) {
                            RearmAction.REARM_ACTIVE_STANDBY -> {
                                startVoice(isNewConversation = false, continuousAutoMic = true)
                            }
                            else -> {
                                voiceState = VoiceState.IDLE
                                followUpPrompt = if (isBn) {
                                    "কথাটা স্পষ্ট বুঝতে পারিনি — আরেকবার বলবে?"
                                } else {
                                    "Didn't quite catch that — tap mic to retry."
                                }
                                listener?.onStateChanged()
                            }
                        }
                    }
                    is NotchAiHttpClient.TranscribeOutcome.Error -> {
                        when (
                            decidePostTranscribeAction(
                                isSuccess = false,
                                isEmpty = false,
                                httpCode = outcome.httpCode,
                                continuousAutoMic = isContinuousAutoMicMode,
                                manuallyPaused = isManuallyPaused,
                                isVoiceOpen = isVoiceOpen,
                            )
                        ) {
                            RearmAction.REARM_AFTER_DELAY -> {
                                failVoice(outcome.detail)
                                mainHandler.postDelayed({
                                    if (myGen == generationToken &&
                                        isVoiceOpen &&
                                        isContinuousAutoMicMode &&
                                        !isManuallyPaused &&
                                        !isTranscribing
                                    ) {
                                        startVoice(isNewConversation = false, continuousAutoMic = true)
                                    }
                                }, ERROR_REARM_DELAY_MS)
                            }
                            else -> failVoice(outcome.detail)
                        }
                    }
                }
            }
        }
    }

    fun toggleMicPause() {
        if (!isVoiceOpen) return
        if (isTranscribing) return
        if (isMicPaused || voiceState == VoiceState.ERROR) {
            isManuallyPaused = false
            startVoice(isNewConversation = false, continuousAutoMic = isContinuousAutoMicMode)
            return
        }
        isManuallyPaused = true
        isMicPaused = true
        if (voiceState == VoiceState.STARTING) {
            generationToken += 1
            stopCaptureOnly()
        } else {
            // Stopping by tap lets the capture loop exit cleanly & transcribe if speech was captured
            recordingActive.set(false)
        }
        voiceState = VoiceState.IDLE
        listener?.onLevel(0f)
        listener?.onStateChanged()
    }

    fun onAiBusyStateChanged(isBusy: Boolean) {
        val wasBusy = isBusyRef
        isBusyRef = isBusy
        if (shouldRearmOnAiIdle(
                wasBusy = wasBusy,
                isBusy = isBusy,
                isVoiceOpen = isVoiceOpen,
                isTranscribing = isTranscribing,
                manuallyPaused = isManuallyPaused,
                isMicPaused = isMicPaused,
                voiceState = voiceState,
                continuousAutoMic = isContinuousAutoMicMode,
            )
        ) {
            liveTranscript = ""
            startVoice(isNewConversation = false, continuousAutoMic = isContinuousAutoMicMode)
            return
        }
        if (wasBusy && !isBusy && isVoiceOpen && !isTranscribing && voiceState == VoiceState.IDLE) {
            liveTranscript = ""
            listener?.onStateChanged()
        }
    }

    fun stopVoice(cancelActiveJob: Boolean = false) {
        generationToken += 1
        isVoiceOpen = false
        isDictationActive = false
        isContinuousAutoMicMode = false
        isMicPaused = false
        isManuallyPaused = false
        isBusyRef = false
        isTranscribing = false
        voiceState = VoiceState.IDLE
        liveTranscript = ""
        followUpPrompt = null
        errorMessage = null
        stopCaptureOnly()
        if (cancelActiveJob) {
            NotchAiHttpClient.cancelActive()
        }
        listener?.onLevel(0f)
        listener?.onStateChanged()
    }

    private fun failVoice(message: String) {
        stopCaptureOnly()
        isDictationActive = false
        isMicPaused = true
        isTranscribing = false
        voiceState = VoiceState.ERROR
        errorMessage = message
        listener?.onLevel(0f)
        listener?.onStateChanged()
    }

    private fun stopCaptureOnly() {
        recordingActive.set(false)
        val rec = audioRecord
        audioRecord = null
        if (rec != null) {
            try {
                if (rec.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                    rec.stop()
                }
            } catch (_: Throwable) {
            }
            try {
                rec.release()
            } catch (_: Throwable) {
            }
        }
    }

    companion object {
        private const val TAG = "FocentiaVoice"
        const val SAMPLE_RATE_HZ = 16000
        const val NOISE_GATE_RMS = 0.008f
        const val SPEECH_VAD_RMS = 0.0045f
        const val SPEECH_HYSTERESIS_FRAMES = 2
        const val SILENCE_AUTO_STOP_MS = 1400L
        const val IDLE_AUTO_OFF_MS = 15_000L
        const val MAX_DURATION_MS = 120_000L
        const val NO_AUDIO_WATCHDOG_MS = 3000L
        const val PRE_ROLL_MS = 700L
        const val PRE_ROLL_BYTES = (SAMPLE_RATE_HZ * 2 * PRE_ROLL_MS / 1000L).toInt()
        const val ERROR_REARM_DELAY_MS = 1200L
        private const val LEVEL_PUSH_INTERVAL_MS = 33L // ~30 fps
        private const val MIN_PCM_BYTES = 1600 // 0.05s of 16kHz PCM16

        fun decidePostTranscribeAction(
            isSuccess: Boolean,
            isEmpty: Boolean,
            httpCode: Int,
            continuousAutoMic: Boolean,
            manuallyPaused: Boolean,
            isVoiceOpen: Boolean,
        ): RearmAction {
            if (!isVoiceOpen || isSuccess) return RearmAction.NONE
            if (isEmpty) {
                return if (continuousAutoMic && !manuallyPaused) {
                    RearmAction.REARM_ACTIVE_STANDBY
                } else {
                    RearmAction.SHOW_FOLLOW_UP_PAUSE
                }
            }
            if (continuousAutoMic && !manuallyPaused && httpCode != 401) {
                return RearmAction.REARM_AFTER_DELAY
            }
            return RearmAction.FAIL_ERROR
        }

        fun shouldRearmOnAiIdle(
            wasBusy: Boolean,
            isBusy: Boolean,
            isVoiceOpen: Boolean,
            isTranscribing: Boolean,
            manuallyPaused: Boolean,
            isMicPaused: Boolean,
            voiceState: VoiceState,
            continuousAutoMic: Boolean,
        ): Boolean {
            if (isBusy || !isVoiceOpen || isTranscribing || manuallyPaused) return false
            if (voiceState == VoiceState.LISTENING || voiceState == VoiceState.STARTING) return false
            if (continuousAutoMic) {
                return wasBusy || voiceState == VoiceState.IDLE || isMicPaused
            }
            return wasBusy && voiceState == VoiceState.IDLE && isMicPaused
        }

        /** Adaptive wave level mapping so whispered/soft speech visibly differs from silence. */
        fun computeWaveLevel(rms: Float, noiseFloor: Float = 0.002f): Float {
            val gate = (noiseFloor * 1.8f).coerceAtLeast(NOISE_GATE_RMS)
            val effective = (rms - gate).coerceAtLeast(0f)
            if (effective <= 0f) return 0f
            return (sqrt((effective * 16f).toDouble()).toFloat()).coerceIn(0f, 1f)
        }

        /** Gentle peak normalization strictly for quiet/whispered PCM16 speech (capped <= 6x). */
        fun normalizeLowLevelPcm16(pcmData: ByteArray): ByteArray {
            if (pcmData.size < 2) return pcmData
            var maxAbs = 0
            var i = 0
            while (i + 1 < pcmData.size) {
                val lo = pcmData[i].toInt() and 0xFF
                val hi = pcmData[i + 1].toInt()
                val sample = ((hi shl 8) or lo).toShort().toInt()
                val abs = if (sample == Short.MIN_VALUE.toInt()) 32768 else kotlin.math.abs(sample)
                if (abs > maxAbs) maxAbs = abs
                i += 2
            }
            val peak = maxAbs / 32768f
            if (peak >= 0.25f || peak <= 0.005f) return pcmData
            val gain = (0.45f / peak).coerceIn(1f, 6f)
            val out = ByteArray(pcmData.size)
            i = 0
            while (i + 1 < pcmData.size) {
                val lo = pcmData[i].toInt() and 0xFF
                val hi = pcmData[i + 1].toInt()
                val sample = ((hi shl 8) or lo).toShort().toInt()
                val scaled = (sample * gain).toInt().coerceIn(-32768, 32767)
                out[i] = (scaled and 0xFF).toByte()
                out[i + 1] = ((scaled shr 8) and 0xFF).toByte()
                i += 2
            }
            return out
        }

        /** Standard 44-byte RIFF/WAVE header wrapping raw little-endian PCM16 mono bytes. */
        fun wrapPcm16AsWav(
            pcmData: ByteArray,
            sampleRate: Int = SAMPLE_RATE_HZ,
            channels: Int = 1,
            bitsPerSample: Int = 16,
        ): ByteArray {
            val byteRate = sampleRate * channels * bitsPerSample / 8
            val blockAlign = channels * bitsPerSample / 8
            val totalDataLen = pcmData.size + 36
            val out = ByteArray(44 + pcmData.size)

            fun writeAscii(offset: Int, s: String) {
                for (i in s.indices) out[offset + i] = s[i].code.toByte()
            }
            fun writeIntLE(offset: Int, v: Int) {
                out[offset] = (v and 0xFF).toByte()
                out[offset + 1] = ((v shr 8) and 0xFF).toByte()
                out[offset + 2] = ((v shr 16) and 0xFF).toByte()
                out[offset + 3] = ((v shr 24) and 0xFF).toByte()
            }
            fun writeShortLE(offset: Int, v: Int) {
                out[offset] = (v and 0xFF).toByte()
                out[offset + 1] = ((v shr 8) and 0xFF).toByte()
            }

            writeAscii(0, "RIFF")
            writeIntLE(4, totalDataLen)
            writeAscii(8, "WAVE")
            writeAscii(12, "fmt ")
            writeIntLE(16, 16) // PCM chunk size
            writeShortLE(20, 1) // PCM format
            writeShortLE(22, channels)
            writeIntLE(24, sampleRate)
            writeIntLE(28, byteRate)
            writeShortLE(32, blockAlign)
            writeShortLE(34, bitsPerSample)
            writeAscii(36, "data")
            writeIntLE(40, pcmData.size)
            System.arraycopy(pcmData, 0, out, 44, pcmData.size)
            return out
        }
    }
}
