package com.focentia.app.notch

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.content.ContextCompat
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
 * - Stops after 1.5s silence following speech, on mic tap, or at 2 minutes max.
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

    interface Listener {
        fun onLevel(level: Float)
        fun onStateChanged()
        fun onIdleShutOff()
        fun onFinalTranscript(text: String)
        fun onResumeCancelledAi() {}
    }

    var listener: Listener? = null

    @Volatile
    var voiceState: VoiceState = VoiceState.IDLE
        private set
    var isVoiceOpen: Boolean = false
        private set
    var isMicPaused: Boolean = false
        private set
    var isTranscribing: Boolean = false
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
    private var manuallyPaused = false
    private var generationToken = 0L

    fun startVoice(isNewConversation: Boolean = true) {
        isVoiceOpen = true
        if (isNewConversation) {
            liveTranscript = ""
        }
        followUpPrompt = null
        errorMessage = null
        voiceState = VoiceState.STARTING
        isMicPaused = false
        manuallyPaused = false
        listener?.onStateChanged()

        val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        val needsFgsUpgrade =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE &&
                NotchService.instance?.let { !it.hasMicrophoneFgsType } == true
        if (!granted || needsFgsUpgrade) {
            Log.i(TAG, "Ensuring RECORD_AUDIO + mic FGS via NotchMicPermissionActivity (granted=$granted, needsFgsUpgrade=$needsFgsUpgrade)")
            val myGen = ++generationToken
            NotchMicPermissionActivity.ensureMicPermissionAndFgs(context) { ok ->
                mainHandler.post {
                    if (!isVoiceOpen || myGen != generationToken || isMicPaused) return@post
                    if (ok) {
                        beginAudioRecordCapture()
                    } else {
                        val isBn = store.loadConfig().language == "bn"
                        failVoice(
                            if (isBn) "কথা শোনা যাচ্ছে না। মাইক্রোফোনের অনুমতি পরীক্ষা করো।"
                            else "Can't hear you. Check microphone permission."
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
        if (!isVoiceOpen || isMicPaused) return

        // Never downgrade FGS from background on Android 14+; only upgrade if needed & safe
        val svc = NotchService.instance
        if (svc != null && !svc.hasMicrophoneFgsType) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                Log.w(TAG, "Microphone FGS type missing on Android 14+; skipping background FGS downgrade")
                val isBn = store.loadConfig().language == "bn"
                failVoice(
                    if (isBn) "কথা শোনা যাচ্ছে না। মাইক্রোফোনের অনুমতি পরীক্ষা করো।"
                    else "Can't hear you. Check microphone permission."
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
            AudioRecord(
                MediaRecorder.AudioSource.MIC,
                SAMPLE_RATE_HZ,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                bufferSize,
            )
        } catch (t: Throwable) {
            failVoice("Could not open microphone: ${t.javaClass.simpleName}")
            return
        }

        if (rec.state != AudioRecord.STATE_INITIALIZED) {
            try { rec.release() } catch (_: Throwable) {}
            failVoice("Can't hear you. Check microphone permission.")
            return
        }

        audioRecord = rec
        recordingActive.set(true)
        voiceState = VoiceState.LISTENING
        isMicPaused = false
        listener?.onStateChanged()

        captureExecutor.submit {
            val pcmOut = ByteArrayOutputStream(SAMPLE_RATE_HZ * 2 * 4)
            val chunk = ShortArray(1024)
            val startedMs = System.currentTimeMillis()
            var lastVoiceMs = startedMs
            var lastLevelPushMs = 0L
            var hasSpoken = false
            var receivedNonZeroFrame = false
            var speechFrames = 0

            try {
                rec.startRecording()
                Log.i(TAG, "AudioRecord started 16kHz mono PCM16")

                while (recordingActive.get() && myGen == generationToken && isVoiceOpen && !isMicPaused) {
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
                            // Little-endian PCM16 write into single shared buffer
                            pcmOut.write(s.toInt() and 0xFF)
                            pcmOut.write((s.toInt() shr 8) and 0xFF)
                        }
                        if (nonZero) {
                            receivedNonZeroFrame = true
                        }
                        val rms = sqrt(sumSq / read).toFloat().coerceIn(0f, 1f)
                        val waveLevel = computeWaveLevel(rms)

                        if (now - lastLevelPushMs >= LEVEL_PUSH_INTERVAL_MS) {
                            lastLevelPushMs = now
                            mainHandler.post {
                                if (isVoiceOpen && !isMicPaused) {
                                    listener?.onLevel(waveLevel)
                                }
                            }
                        }

                        if (rms > SPEECH_VAD_RMS) {
                            speechFrames += 1
                            if (speechFrames >= 2) {
                                hasSpoken = true
                                lastVoiceMs = now
                                if (isBusyRef) {
                                    isBusyRef = false
                                    mainHandler.post { listener?.onResumeCancelledAi() }
                                }
                            }
                        } else {
                            speechFrames = (speechFrames - 1).coerceAtLeast(0)
                        }
                    }

                    // D4: 3s no-audio watchdog
                    if (!receivedNonZeroFrame && now - startedMs >= NO_AUDIO_WATCHDOG_MS) {
                        mainHandler.post {
                            if (myGen == generationToken && isVoiceOpen) {
                                val isBn = store.loadConfig().language == "bn"
                                failVoice(
                                    if (isBn) "কথা শোনা যাচ্ছে না। মাইক্রোফোনের অনুমতি পরীক্ষা করো।"
                                    else "Can't hear you. Check microphone permission."
                                )
                            }
                        }
                        return@submit
                    }

                    // D4: 15s idle with no speech -> shut mic off cleanly
                    if (!hasSpoken && now - startedMs >= IDLE_AUTO_OFF_MS) {
                        Log.i(TAG, "15s idle with no speech -> shutting mic off cleanly")
                        break
                    }

                    // D4: Stop after 1.5s silence following speech
                    if (hasSpoken && now - lastVoiceMs >= SILENCE_AUTO_STOP_MS) {
                        Log.i(TAG, "1.5s silence after speech -> stopping & transcribing")
                        break
                    }

                    // D4: Stop at 2 minutes max
                    if (now - startedMs >= MAX_DURATION_MS) {
                        Log.i(TAG, "2-minute max reached -> stopping & transcribing")
                        break
                    }
                }
            } catch (t: Throwable) {
                Log.e(TAG, "AudioRecord capture error: ${t.javaClass.simpleName}")
                mainHandler.post {
                    if (myGen == generationToken && isVoiceOpen) {
                        failVoice("Microphone capture failed. Please retry.")
                    }
                }
                return@submit
            } finally {
                recordingActive.set(false)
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

            if (myGen != generationToken || !isVoiceOpen) return@submit

            val pcmBytes = pcmOut.toByteArray()
            if (hasSpoken && pcmBytes.size > MIN_PCM_BYTES) {
                val wavBytes = wrapPcm16AsWav(pcmBytes, SAMPLE_RATE_HZ, 1, 16)
                transcribeWav(wavBytes, myGen)
            } else {
                mainHandler.post {
                    if (myGen == generationToken && isVoiceOpen) {
                        val wasManualPause = isMicPaused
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

    private fun transcribeWav(wavBytes: ByteArray, myGen: Long) {
        mainHandler.post {
            if (myGen != generationToken || !isVoiceOpen) return@post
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
                if (myGen != generationToken || !isVoiceOpen) return@post
                val isBn = store.loadConfig().language == "bn"
                when (outcome) {
                    is NotchAiHttpClient.TranscribeOutcome.Ok -> {
                        val txt = outcome.text.trim()
                        liveTranscript = txt
                        voiceState = VoiceState.IDLE
                        isBusyRef = true
                        listener?.onStateChanged()
                        listener?.onFinalTranscript(txt)
                    }
                    is NotchAiHttpClient.TranscribeOutcome.Empty -> {
                        voiceState = VoiceState.IDLE
                        followUpPrompt = if (isBn) {
                            "কথাটা স্পষ্ট বুঝতে পারিনি — আরেকবার বলবে?"
                        } else {
                            "Didn't quite catch that — tap mic to retry."
                        }
                        listener?.onStateChanged()
                    }
                    is NotchAiHttpClient.TranscribeOutcome.Error -> {
                        failVoice(outcome.detail)
                    }
                }
            }
        }
    }

    fun toggleMicPause() {
        if (!isVoiceOpen) return
        if (isTranscribing) return
        if (isMicPaused || voiceState == VoiceState.ERROR) {
            manuallyPaused = false
            startVoice(isNewConversation = false)
            return
        }
        manuallyPaused = true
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
        if (wasBusy && !isBusy && isVoiceOpen && !isTranscribing) {
            liveTranscript = ""
            if (voiceState == VoiceState.IDLE && !manuallyPaused && isMicPaused) {
                startVoice(isNewConversation = false)
                return
            }
            if (voiceState == VoiceState.IDLE) {
                listener?.onStateChanged()
            }
        }
    }

    fun stopVoice(cancelActiveJob: Boolean = false) {
        generationToken += 1
        isVoiceOpen = false
        isMicPaused = false
        manuallyPaused = false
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
        const val NOISE_GATE_RMS = 0.025f
        const val SPEECH_VAD_RMS = 0.010f
        const val SILENCE_AUTO_STOP_MS = 1500L
        const val IDLE_AUTO_OFF_MS = 15_000L
        const val MAX_DURATION_MS = 120_000L
        const val NO_AUDIO_WATCHDOG_MS = 3000L
        private const val LEVEL_PUSH_INTERVAL_MS = 33L // ~30 fps
        private const val MIN_PCM_BYTES = 1600 // 0.05s of 16kHz PCM16

        /** Exact Section C5 formula: x = clamp((rms - 0.025) * 5.2, 0, 1) */
        fun computeWaveLevel(rms: Float): Float {
            return ((rms - NOISE_GATE_RMS) * 5.2f).coerceIn(0f, 1f)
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
