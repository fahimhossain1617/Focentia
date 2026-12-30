package com.focentia.app.notch

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

/**
 * Native SSE & Transcription client for Android Floating Notch.
 * Executed exclusively by [NotchJobManager] inside [NotchService] so there is a single
 * authoritative request per clientMessageId (zero duplicate triggers).
 * Never logs message text or auth tokens.
 */
object NotchAiHttpClient {

    private const val TAG = "FocentiaJob"
    private const val VOICE_TAG = "FocentiaVoice"
    private const val CONNECT_TIMEOUT_MS = 10_000
    private const val READ_TIMEOUT_MS = 60_000 // A5: 60s without an event -> timeout error
    private const val STREAM_SNAPSHOT_THROTTLE_MS = 250L
    private const val MAX_NOTCH_HISTORY_TURNS = 4
    private const val MAX_HISTORY_CHARS = 800
    private val ALLOWED_IMAGE_MIMES = setOf("image/jpeg", "image/png", "image/webp")

    init {
        try {
            System.setProperty("http.keepAlive", "true")
            System.setProperty("http.maxConnections", "8")
        } catch (_: Throwable) {
        }
    }

    sealed class TranscribeOutcome {
        data class Ok(val text: String, val httpCode: Int, val latencyMs: Long) : TranscribeOutcome()
        data class Empty(val httpCode: Int, val latencyMs: Long) : TranscribeOutcome()
        data class Error(val detail: String, val httpCode: Int = 0) : TranscribeOutcome()
    }

    @Volatile
    private var cancelled: Boolean = false

    @Volatile
    private var activeConn: HttpURLConnection? = null

    @Volatile
    var jsOwnsActiveTurn: Boolean = false

    fun cancelActive() {
        cancelled = true
        jsOwnsActiveTurn = false
        try {
            activeConn?.disconnect()
        } catch (_: Throwable) {
        }
        activeConn = null
        NotchJobManager.cancelActive("cancelled")
    }

    /**
     * Compatibility wrapper that routes strictly through [NotchJobManager.sendMessage].
     * Eliminates the old 480ms dual-fire race between WebView and native HTTP.
     */
    fun sendChat(
        context: Context,
        store: NotchStore,
        userText: String,
        imageBase64: String? = null,
        imageMime: String = "image/jpeg",
        conversationId: String = "",
        clientMessageId: String = UUID.randomUUID().toString(),
        source: String = "notch",
        allowRetryError: Boolean = false,
        onComplete: ((sessionId: String, userMsg: NotchAiMessage, aiMsg: NotchAiMessage) -> Unit)? = null,
    ): NotchJob {
        return NotchJobManager.sendMessage(
            context = context,
            store = store,
            conversationId = conversationId,
            clientMessageId = clientMessageId,
            text = userText,
            source = source,
            imageBase64 = imageBase64,
            imageMime = imageMime,
            allowRetryError = allowRetryError,
            onComplete = onComplete,
        )
    }

    /**
     * Executes a single [NotchJob] against POST /api/glory/chat.
     * Writes finished answers into the owner-scoped encrypted [NotchInboxItem] queue so the
     * JS chat store ingests, encrypts, and syncs idempotently by assistantMessageId.
     */
    fun executeJob(
        context: Context,
        store: NotchStore,
        job: NotchJob,
        historySource: List<NotchAiMessage>,
        onComplete: ((sessionId: String, userMsg: NotchAiMessage, aiMsg: NotchAiMessage) -> Unit)? = null,
    ) {
        cancelled = false
        val appCtx = context.applicationContext
        val cfg = store.loadConfig()
        val auth = store.loadAiAuthContext()
        val isBn = (auth.appLang.ifBlank { cfg.language }) == "bn"
        val baseUrl = auth.apiBaseUrl.ifBlank { "https://focentia.vercel.app" }.trimEnd('/')

        val initialLabel = if (isBn) "ভাবছি…" else "Thinking"
        NotchJobManager.transition(job.jobId, NotchJobState.THINKING, label = initialLabel)
        NotchService.updateJobNotificationLabel(appCtx, initialLabel)

        var conn: HttpURLConnection? = null
        try {
            if (!NotchJobManager.isCurrentOwner(job.userId, appCtx)) {
                NotchJobManager.transition(job.jobId, NotchJobState.CANCELLED, label = "owner_changed")
                return
            }

            val url = URL("$baseUrl/api/glory/chat")
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                doOutput = true
                useCaches = false
                setChunkedStreamingMode(0)
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("Accept", "text/event-stream")
                setRequestProperty("Connection", "keep-alive")
                setRequestProperty("x-app-lang", if (isBn) "bn" else "en")
                if (auth.guestId.isNotBlank()) {
                    setRequestProperty("x-guest-id", auth.guestId)
                }
                if (auth.authToken.isNotBlank()) {
                    setRequestProperty("Authorization", "Bearer ${auth.authToken}")
                }
            }
            activeConn = conn

            val todayStr = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
            val tz = TimeZone.getDefault().id ?: "Asia/Dhaka"

            val historyArr = JSONArray()
            for (m in historySource.takeLast(MAX_NOTCH_HISTORY_TURNS)) {
                historyArr.put(JSONObject().apply {
                    put("id", m.id)
                    put("role", m.role)
                    put("content", m.content.take(MAX_HISTORY_CHARS))
                })
            }

            val rawB64 = job.imageBase64?.trim().orEmpty()
            val cleanB64 = if (rawB64.startsWith("data:") && rawB64.contains(",")) {
                rawB64.substringAfter(",").trim()
            } else {
                rawB64
            }
            val normalizedMime = job.imageMime.trim().lowercase(Locale.US)
            val safeMime = if (normalizedMime in ALLOWED_IMAGE_MIMES) normalizedMime else "image/jpeg"

            if (cleanB64.isNotEmpty()) {
                Log.i(TAG, "jobId=${job.jobId} source=${job.source} hasImage=true imageBytes=${cleanB64.length} mime=$safeMime")
            } else if (job.source == "screenshare" || job.source == "pencil") {
                Log.w(TAG, "jobId=${job.jobId} source=${job.source} hasImage=false")
            }

            val bodyJson = JSONObject().apply {
                put("message", job.userText)
                put("history", historyArr)
                put("deviceDate", todayStr)
                put("timeZone", tz)
                put("lang", if (isBn) "bn" else "en")
                put("mode", "default")
                put("notchMode", true)
                put("round", 1)
                if (cleanB64.isNotEmpty()) {
                    put("attachments", JSONArray().apply {
                        put(JSONObject().apply {
                            put("kind", "image")
                            put("mimeType", safeMime)
                            put("name", "screen_note.jpg")
                            put("inlineBase64", cleanB64)
                        })
                    })
                }
            }

            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(bodyJson.toString())
                writer.flush()
            }

            val code = conn.responseCode
            if (code !in 200..299) {
                val errMsg = when {
                    code == 401 -> if (isBn) "আবার সাইন ইন করতে Focentia অ্যাপ খোলো।" else "Please open Focentia to sign in again."
                    code == 429 -> if (isBn) "আজকের সীমা শেষ হয়েছে।" else "Daily limit reached."
                    code in 500..599 -> if (isBn) "সার্ভারে সমস্যা হয়েছে। আবার চেষ্টা করো।" else "Server error. Please retry."
                    else -> if (isBn) "উত্তর আনা যায়নি। আবার চেষ্টা করো।" else "Could not get answer. Please retry."
                }
                Log.w(TAG, "jobId=${job.jobId} http=$code state=ERROR")
                failJob(appCtx, store, job, errMsg, isLimit = code == 429)
                return
            }

            val streamBuf = StringBuilder()
            val pendingActions = JSONArray()
            var receivedDone = false
            var lastNotifLabel = initialLabel
            var lastSnapshotSyncMs = 0L

            BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8), 512).use { reader ->
                var line: String?
                while (reader.readLine().also { line = it } != null) {
                    if (cancelled || Thread.currentThread().isInterrupted || !NotchJobManager.isCurrentOwner(job.userId, appCtx)) {
                        NotchJobManager.transition(job.jobId, NotchJobState.CANCELLED, label = "cancelled")
                        return
                    }
                    val raw = line?.trim() ?: continue
                    if (!raw.startsWith("data:")) continue
                    val payload = raw.removePrefix("data:").trim()
                    if (payload.isEmpty() || payload == "[DONE]") continue

                    try {
                        val ev = JSONObject(payload)
                        when (ev.optString("type")) {
                            "status" -> {
                                val phase = ev.optString("phase")
                                val toolName = ev.optString("tool", ev.optString("label", "")).trim()
                                val nextState = when (phase) {
                                    "reading", "acting", "tool" -> NotchJobState.TOOL
                                    "writing" -> NotchJobState.RESPONDING
                                    else -> NotchJobState.THINKING
                                }
                                val label = when {
                                    toolName.isNotBlank() -> toolName
                                    phase == "reading" -> if (isBn) "পড়ছি" else "Reading"
                                    phase == "acting" -> if (isBn) "তৈরি করছি" else "Creating"
                                    phase == "writing" -> if (isBn) "উত্তর লিখছি" else "Responding"
                                    else -> if (isBn) "ভাবছি" else "Thinking"
                                }
                                NotchJobManager.transition(job.jobId, nextState, label = label, toolName = toolName)
                                if (label != lastNotifLabel) {
                                    lastNotifLabel = label
                                    NotchService.updateJobNotificationLabel(appCtx, label)
                                }
                                if (NotchJobManager.isCurrentOwner(job.userId, appCtx)) {
                                    val cur = store.loadAiSnapshot()
                                    store.saveAiSnapshot(
                                        cur.copy(
                                            isThinking = nextState != NotchJobState.RESPONDING,
                                            isTyping = nextState == NotchJobState.RESPONDING,
                                            statusText = label,
                                        )
                                    )
                                    NotchEventBridge.notifyAiStateUpdated()
                                }
                            }
                            "tool_call" -> {
                                val toolName = ev.optString("name", "tool").trim()
                                val args = ev.optJSONObject("args") ?: JSONObject()
                                val actionObj = JSONObject().apply {
                                    put("actionId", "${job.jobId}_${pendingActions.length()}")
                                    put("name", toolName)
                                    put("args", args)
                                }
                                pendingActions.put(actionObj)
                                val label = when {
                                    toolName.contains("note", true) -> if (isBn) "নোট পড়ছি" else "Read notes"
                                    toolName.contains("plan", true) || toolName.contains("task", true) -> if (isBn) "টাস্ক দেখছি" else "Updating tasks"
                                    toolName.contains("focus", true) || toolName.contains("timer", true) -> if (isBn) "ফোকাস টাইমার" else "Focus timer"
                                    else -> if (isBn) "কাজ করছি" else "Working"
                                }
                                NotchJobManager.transition(job.jobId, NotchJobState.TOOL, label = label, toolName = toolName)
                                if (label != lastNotifLabel) {
                                    lastNotifLabel = label
                                    NotchService.updateJobNotificationLabel(appCtx, label)
                                }
                            }
                            "restart" -> {
                                streamBuf.setLength(0)
                            }
                            "text" -> {
                                val delta = ev.optString("delta", "")
                                if (delta.isNotEmpty()) {
                                    streamBuf.append(delta)
                                    val clean = stripTitleTag(streamBuf.toString(), isStreaming = true)
                                    val label = if (isBn) "উত্তর লিখছি" else "Responding"
                                    NotchJobManager.transition(
                                        job.jobId,
                                        NotchJobState.RESPONDING,
                                        label = label,
                                        delta = delta,
                                        fullAssistantText = clean,
                                    )
                                    if (label != lastNotifLabel) {
                                        lastNotifLabel = label
                                        NotchService.updateJobNotificationLabel(appCtx, label)
                                    }
                                    val nowMs = System.currentTimeMillis()
                                    if (nowMs - lastSnapshotSyncMs >= STREAM_SNAPSHOT_THROTTLE_MS && NotchJobManager.isCurrentOwner(job.userId, appCtx)) {
                                        lastSnapshotSyncMs = nowMs
                                        val cur = store.loadAiSnapshot()
                                        store.saveAiSnapshot(
                                            cur.copy(
                                                isThinking = false,
                                                isTyping = true,
                                                streamingText = clean,
                                                statusText = label,
                                            )
                                        )
                                        NotchEventBridge.notifyAiStateUpdated()
                                    }
                                }
                            }
                            "error" -> {
                                val msg = ev.optString("message", "").ifBlank {
                                    if (isBn) "উত্তর আনা যায়নি। আবার চেষ্টা করো।" else "Something went wrong. Please retry."
                                }
                                failJob(appCtx, store, job, msg, isLimit = ev.optString("code") == "LIMIT_EXCEEDED")
                                return
                            }
                            "done" -> {
                                receivedDone = true
                                val finalText = stripTitleTag(streamBuf.toString(), isStreaming = false).ifBlank {
                                    formatEmptyTurnSummary(pendingActions, isBn)
                                }
                                completeJob(appCtx, store, job, finalText, pendingActions.toString(), isBn, onComplete)
                                return
                            }
                        }
                    } catch (_: Throwable) {
                    }
                }
            }

            if (!receivedDone && streamBuf.isNotEmpty() && !cancelled && NotchJobManager.isCurrentOwner(job.userId, appCtx)) {
                completeJob(appCtx, store, job, stripTitleTag(streamBuf.toString(), isStreaming = false), pendingActions.toString(), isBn, onComplete)
            } else if (!receivedDone && !cancelled) {
                failJob(
                    appCtx,
                    store,
                    job,
                    if (isBn) "সংযোগ বিচ্ছিন্ন হয়েছে। আবার চেষ্টা করো।" else "Connection ended early. Please retry.",
                    isLimit = false,
                )
            }
        } catch (_: SocketTimeoutException) {
            if (!cancelled) {
                failJob(
                    appCtx,
                    store,
                    job,
                    if (isBn) "সময় শেষ হয়েছে (৬০ সে.)। আবার চেষ্টা করো।" else "Timed out waiting for reply (60s). Please retry.",
                    isLimit = false,
                )
            }
        } catch (_: InterruptedException) {
            NotchJobManager.transition(job.jobId, NotchJobState.CANCELLED, label = "interrupted")
        } catch (_: Throwable) {
            if (!cancelled) {
                failJob(
                    appCtx,
                    store,
                    job,
                    if (isBn) "ইন্টারনেট সংযোগ নেই বা সার্ভার পাওয়া যায়নি। আবার চেষ্টা করো।" else "No network connection. Please retry.",
                    isLimit = false,
                )
            }
        } finally {
            activeConn = null
            try {
                conn?.disconnect()
            } catch (_: Throwable) {
            }
        }
    }

    private fun completeJob(
        appCtx: Context,
        store: NotchStore,
        job: NotchJob,
        finalText: String,
        actionsJson: String,
        isBn: Boolean,
        onComplete: ((sessionId: String, userMsg: NotchAiMessage, aiMsg: NotchAiMessage) -> Unit)?,
    ) {
        if (!NotchJobManager.isCurrentOwner(job.userId, appCtx)) {
            NotchJobManager.transition(job.jobId, NotchJobState.CANCELLED, label = "owner_changed")
            return
        }
        val readyLabel = if (isBn) "উত্তর তৈরি" else "Reply ready"
        NotchJobManager.transition(
            job.jobId,
            NotchJobState.DONE,
            label = readyLabel,
            fullAssistantText = finalText,
        )

        val userMsg = NotchAiMessage(id = job.clientMessageId, role = "user", content = job.userText)
        val aiMsg = NotchAiMessage(id = job.assistantMessageId, role = "assistant", content = finalText)

        // Update snapshot idempotently by assistantMessageId
        val cur = store.loadAiSnapshot()
        val dedupedMsgs = cur.messages.filterNot { it.id == aiMsg.id } + aiMsg
        store.saveAiSnapshot(
            cur.copy(
                sessionId = job.conversationId,
                messages = dedupedMsgs,
                isThinking = false,
                isTyping = false,
                streamingText = "",
                statusText = readyLabel,
                errorText = "",
                doneReady = true,
            )
        )

        // A4: Write finished reply to owner-scoped encrypted inbox for idempotent JS ingest
        store.enqueueInboxItem(
            NotchInboxItem(
                userId = job.userId,
                conversationId = job.conversationId,
                clientMessageId = job.clientMessageId,
                userText = job.userText,
                assistantMessageId = job.assistantMessageId,
                assistantText = finalText,
                createdAt = System.currentTimeMillis(),
                source = job.source,
                actionsJson = actionsJson,
            )
        )

        NotchEventBridge.notifyAiStateUpdated()
        onComplete?.invoke(job.conversationId, userMsg, aiMsg)
    }

    private fun failJob(
        appCtx: Context,
        store: NotchStore,
        job: NotchJob,
        message: String,
        isLimit: Boolean,
    ) {
        if (!NotchJobManager.isCurrentOwner(job.userId, appCtx)) {
            return
        }
        NotchJobManager.transition(job.jobId, NotchJobState.ERROR, label = message, error = message)
        val cur = store.loadAiSnapshot()
        store.saveAiSnapshot(
            cur.copy(
                isThinking = false,
                isTyping = false,
                streamingText = "",
                statusText = "",
                errorText = message,
                isLimitExhausted = isLimit || cur.isLimitExhausted,
                doneReady = false,
            )
        )
        NotchEventBridge.notifyAiStateUpdated()
    }

    fun transcribeAudioBytesWithResult(
        store: NotchStore,
        audioBytes: ByteArray,
        fileName: String = "voice.wav",
        mimeType: String = "audio/wav",
        durationSec: Double? = null,
    ): TranscribeOutcome {
        val cfg = store.loadConfig()
        val auth = store.loadAiAuthContext()
        val isBn = (auth.appLang.ifBlank { cfg.language }) == "bn"
        val baseUrl = auth.apiBaseUrl.ifBlank { "https://focentia.vercel.app" }.trimEnd('/')
        val boundary = "----FocentiaNotchBoundary${System.currentTimeMillis()}"
        val startedMs = System.currentTimeMillis()
        var conn: HttpURLConnection? = null
        return try {
            val baos = ByteArrayOutputStream(audioBytes.size + 512)
            fun writePart(name: String, valStr: String) {
                baos.write("--$boundary\r\nContent-Disposition: form-data; name=\"$name\"\r\n\r\n$valStr\r\n".toByteArray(Charsets.UTF_8))
            }
            writePart("lang", "auto")
            val safeDuration = if (durationSec != null && durationSec >= 0.0) durationSec else 0.0
            writePart("durationSec", String.format(Locale.US, "%.2f", safeDuration))
            baos.write(("--$boundary\r\nContent-Disposition: form-data; name=\"file\"; filename=\"$fileName\"\r\nContent-Type: $mimeType\r\n\r\n").toByteArray(Charsets.UTF_8))
            baos.write(audioBytes)
            baos.write("\r\n--$boundary--\r\n".toByteArray(Charsets.UTF_8))
            val multipartBytes = baos.toByteArray()

            val url = URL("$baseUrl/api/glory/transcribe")
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = 30_000
                doOutput = true
                useCaches = false
                setFixedLengthStreamingMode(multipartBytes.size)
                setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
                setRequestProperty("Connection", "keep-alive")
                setRequestProperty("x-app-lang", if (isBn) "bn" else "en")
                if (auth.guestId.isNotBlank()) setRequestProperty("x-guest-id", auth.guestId)
                if (auth.authToken.isNotBlank()) setRequestProperty("Authorization", "Bearer ${auth.authToken}")
            }

            conn.outputStream.use { os ->
                os.write(multipartBytes)
                os.flush()
            }
            val code = conn.responseCode
            val latencyMs = System.currentTimeMillis() - startedMs
            if (code !in 200..299) {
                val errBody = try {
                    conn.errorStream?.bufferedReader(Charsets.UTF_8)?.readText().orEmpty()
                } catch (_: Throwable) {
                    ""
                }
                val parsedErr = try {
                    JSONObject(errBody).optString("error", "")
                } catch (_: Throwable) {
                    ""
                }
                val detail = when (code) {
                    401 -> if (isBn) "আবার সাইন ইন করতে Focentia অ্যাপ খোলো।" else "Please open Focentia to sign in again."
                    else -> parsedErr.ifBlank { "HTTP $code from /api/glory/transcribe" }
                }
                Log.w(VOICE_TAG, "transcript error code=$code bytes=${audioBytes.size}")
                return TranscribeOutcome.Error(detail, code)
            }
            val body = conn.inputStream.bufferedReader(Charsets.UTF_8).readText()
            val obj = JSONObject(body)
            val txt = obj.optString("text", "").trim()
            val isSilence = obj.optBoolean("isSilence", false)
            if (isSilence || txt.isBlank()) {
                Log.i(VOICE_TAG, "transcript empty code=$code latencyMs=$latencyMs bytes=${audioBytes.size}")
                TranscribeOutcome.Empty(code, latencyMs)
            } else {
                Log.i(VOICE_TAG, "transcript ok code=$code latencyMs=$latencyMs chars=${txt.length}")
                TranscribeOutcome.Ok(txt, code, latencyMs)
            }
        } catch (t: Throwable) {
            val detail = "${t.javaClass.simpleName}: network error"
            Log.e(VOICE_TAG, "transcript exception $detail")
            TranscribeOutcome.Error(detail, 0)
        } finally {
            try {
                conn?.disconnect()
            } catch (_: Throwable) {
            }
        }
    }

    fun transcribeAudioBytes(
        store: NotchStore,
        audioBytes: ByteArray,
        fileName: String = "voice.wav",
        mimeType: String = "audio/wav",
    ): String? {
        return when (val out = transcribeAudioBytesWithResult(store, audioBytes, fileName, mimeType)) {
            is TranscribeOutcome.Ok -> out.text
            else -> null
        }
    }

    private fun formatEmptyTurnSummary(pendingActions: JSONArray, isBn: Boolean): String {
        if (pendingActions.length() == 0) {
            return if (isBn) "প্রস্তুত।" else "Completed."
        }
        val names = (0 until pendingActions.length())
            .mapNotNull { pendingActions.optJSONObject(it)?.optString("name")?.lowercase() }
        return when {
            names.any { it.contains("task") || it.contains("plan") } ->
                if (isBn) "তোমার কাজ আপডেট করা হয়েছে।" else "Updated your tasks."
            names.any { it.contains("note") } ->
                if (isBn) "তোমার নোট আপডেট করা হয়েছে।" else "Updated your notes."
            names.any { it.contains("focus") || it.contains("timer") } ->
                if (isBn) "ফোকাস টাইমার আপডেট করা হয়েছে।" else "Updated your focus timer."
            names.any { it.contains("habit") } ->
                if (isBn) "অভ্যাস আপডেট করা হয়েছে।" else "Updated your habits."
            else ->
                if (isBn) "অনুরোধ করা কাজ সম্পন্ন হয়েছে।" else "Completed requested actions."
        }
    }

    private fun stripTitleTag(raw: String, isStreaming: Boolean = false): String {
        return NotchOutputSanitizer.sanitize(raw, isStreaming = isStreaming)
    }
}
