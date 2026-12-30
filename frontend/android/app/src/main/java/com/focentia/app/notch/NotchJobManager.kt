package com.focentia.app.notch

import android.content.Context
import android.util.Log
import com.focentia.app.NativeOwnerScope
import java.util.UUID
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors
import java.util.concurrent.Future

/**
 * Single authoritative job coordinator for Focentia Notch AI turns (Section A).
 *
 * Guarantees:
 * - A1: Deduplication by clientMessageId across all entry points (notch, voice, pencil).
 * - A2: Strictly forward state machine (queued -> thinking <-> tool -> responding -> done | error | cancelled).
 *       Terminal states never change.
 * - A3: Monotonic seq per job; late subscribers receive full snapshot first, then incremental events.
 * - A5: Retry reuses exact clientMessageId and assistantMessageId without creating a duplicate user message.
 * - A6: Per-owner isolation; logout/account switch cancels active jobs and clears that owner's inbox.
 * - A7: Logs under tag "FocentiaJob" with jobId, seq, and state transitions only (no message text or tokens).
 */
object NotchJobManager {

    const val TAG = "FocentiaJob"

    interface Subscriber {
        fun onSnapshot(job: NotchJob?)
        fun onEvent(event: NotchJobEvent, job: NotchJob)
    }

    /** Optional hook for unit tests to inject logger/dispatcher. */
    var logger: (String) -> Unit = { msg ->
        try {
            Log.i(TAG, msg)
        } catch (_: Throwable) {
        }
    }

    private val lock = Any()
    private val subscribers = CopyOnWriteArraySet<Subscriber>()
    private val jobsByClientId = LinkedHashMap<String, NotchJob>()
    private val completedClientIds = LinkedHashSet<String>()
    private var activeJobId: String? = null
    private var activeTask: Future<*>? = null
    private var activeOwnerSnapshot: String = ""

    private val executor = Executors.newSingleThreadExecutor()

    fun isValidTransition(from: NotchJobState, to: NotchJobState): Boolean {
        if (from.isTerminal) return false
        if (from == to) return true
        if (to == NotchJobState.CANCELLED || to == NotchJobState.ERROR) return true
        return when (from) {
            NotchJobState.QUEUED -> to == NotchJobState.THINKING || to == NotchJobState.TOOL || to == NotchJobState.RESPONDING || to == NotchJobState.DONE
            NotchJobState.THINKING -> to == NotchJobState.TOOL || to == NotchJobState.RESPONDING || to == NotchJobState.DONE
            NotchJobState.TOOL -> to == NotchJobState.THINKING || to == NotchJobState.RESPONDING || to == NotchJobState.DONE
            NotchJobState.RESPONDING -> to == NotchJobState.DONE
            NotchJobState.DONE, NotchJobState.ERROR, NotchJobState.CANCELLED -> false
        }
    }

    fun subscribe(sub: Subscriber) {
        subscribers.add(sub)
        val snapshot = getActiveOrLatestJob()
        try {
            sub.onSnapshot(snapshot)
        } catch (_: Throwable) {
        }
    }

    fun unsubscribe(sub: Subscriber) {
        subscribers.remove(sub)
    }

    fun getActiveOrLatestJob(): NotchJob? = synchronized(lock) {
        val aid = activeJobId
        if (aid != null) {
            jobsByClientId.values.firstOrNull { it.jobId == aid }?.let { return it }
        }
        jobsByClientId.values.lastOrNull()
    }

    fun getActiveJob(): NotchJob? = synchronized(lock) {
        val aid = activeJobId ?: return null
        val job = jobsByClientId.values.firstOrNull { it.jobId == aid } ?: return null
        if (job.state.isTerminal) null else job
    }

    fun hasActiveJob(): Boolean = getActiveJob() != null

    /**
     * Registers or returns an existing job for [clientMessageId] (A1 idempotency).
     * Returns pair(job, isNewJob). When isNewJob == false, callers must NOT start another request.
     */
    fun createOrGetJob(
        userId: String,
        conversationId: String,
        clientMessageId: String,
        text: String,
        source: String,
        imageBase64: String? = null,
        imageMime: String = "image/jpeg",
        allowRetryError: Boolean = false,
        nowMs: Long = System.currentTimeMillis(),
    ): Pair<NotchJob, Boolean> {
        val safeClientId = clientMessageId.ifBlank { UUID.randomUUID().toString() }
        synchronized(lock) {
            val existing = jobsByClientId[safeClientId]
            if (existing != null) {
                if (existing.userId == userId) {
                    if (allowRetryError && existing.state == NotchJobState.ERROR) {
                        val retried = existing.copy(
                            jobId = UUID.randomUUID().toString(),
                            state = NotchJobState.QUEUED,
                            label = "Queued",
                            previousLabel = "",
                            toolName = "",
                            seq = 0L,
                            startedAt = nowMs,
                            updatedAt = nowMs,
                            error = "",
                            assistantText = "",
                            imageBase64 = imageBase64 ?: existing.imageBase64,
                            imageMime = if (imageBase64 != null) imageMime else existing.imageMime,
                        )
                        jobsByClientId[safeClientId] = retried
                        activeJobId = retried.jobId
                        activeOwnerSnapshot = userId
                        logger("jobId=${retried.jobId} seq=0 state=QUEUED retry=true")
                        return retried to true
                    }
                    logger("dedupe clientMessageId=${safeClientId.take(8)} existingJobId=${existing.jobId} state=${existing.state}")
                    return existing to false
                }
            }
            if (!allowRetryError && completedClientIds.contains("$userId:$safeClientId")) {
                val stub = existing ?: NotchJob(
                    jobId = "done_${safeClientId.take(8)}",
                    userId = userId,
                    conversationId = conversationId,
                    clientMessageId = safeClientId,
                    assistantMessageId = UUID.randomUUID().toString(),
                    state = NotchJobState.DONE,
                    seq = 1L,
                    startedAt = nowMs,
                    updatedAt = nowMs,
                    source = source,
                )
                return stub to false
            }

            val job = NotchJob(
                jobId = UUID.randomUUID().toString(),
                userId = userId,
                conversationId = conversationId.ifBlank { UUID.randomUUID().toString() },
                clientMessageId = safeClientId,
                assistantMessageId = UUID.randomUUID().toString(),
                state = NotchJobState.QUEUED,
                label = "Queued",
                seq = 0L,
                startedAt = nowMs,
                updatedAt = nowMs,
                userText = text.trim(),
                source = source,
                imageBase64 = imageBase64,
                imageMime = imageMime,
            )
            if (jobsByClientId.size >= 40) {
                val firstKey = jobsByClientId.keys.firstOrNull()
                if (firstKey != null) jobsByClientId.remove(firstKey)
            }
            jobsByClientId[safeClientId] = job
            activeJobId = job.jobId
            activeOwnerSnapshot = userId
            logger("jobId=${job.jobId} seq=0 state=QUEUED source=$source")
            return job to true
        }
    }

    /**
     * Advances [jobId] to [nextState] if the transition is valid (A2 + A3).
     * Returns the emitted event, or null if ignored (unknown job, wrong owner, or invalid/terminal transition).
     */
    fun transition(
        jobId: String,
        nextState: NotchJobState,
        label: String? = null,
        toolName: String? = null,
        delta: String? = null,
        fullAssistantText: String? = null,
        error: String? = null,
        nowMs: Long = System.currentTimeMillis(),
    ): NotchJobEvent? {
        val updatedPair: Pair<NotchJobEvent, NotchJob> = synchronized(lock) {
            val entry = jobsByClientId.entries.firstOrNull { it.value.jobId == jobId } ?: return null
            val cur = entry.value
            if (!isValidTransition(cur.state, nextState)) {
                return null
            }
            val nextLabel = label ?: cur.label
            val prevLabel = if (label != null && label != cur.label && cur.label.isNotBlank() && cur.label != "Queued") {
                cur.label
            } else {
                cur.previousLabel
            }
            val nextSeq = cur.seq + 1L
            val nextJob = cur.copy(
                state = nextState,
                label = nextLabel,
                previousLabel = prevLabel,
                toolName = toolName ?: cur.toolName,
                seq = nextSeq,
                updatedAt = nowMs,
                error = error ?: cur.error,
                assistantText = fullAssistantText ?: cur.assistantText,
            )
            jobsByClientId[entry.key] = nextJob
            if (nextState.isTerminal) {
                if (nextState == NotchJobState.DONE) {
                    completedClientIds.add("${nextJob.userId}:${nextJob.clientMessageId}")
                    if (completedClientIds.size > 200) {
                        val first = completedClientIds.firstOrNull()
                        if (first != null) completedClientIds.remove(first)
                    }
                }
                if (activeJobId == jobId) {
                    activeJobId = null
                }
            }
            val ev = NotchJobEvent(
                jobId = jobId,
                seq = nextSeq,
                state = nextState,
                label = nextLabel,
                previousLabel = prevLabel,
                toolName = nextJob.toolName,
                delta = delta,
                error = error,
            )
            if (nextState != cur.state || delta == null) {
                logger("jobId=$jobId seq=$nextSeq state=${nextState.name}")
            }
            ev to nextJob
        }

        val (ev, nextJob) = updatedPair
        for (sub in subscribers) {
            try {
                sub.onEvent(ev, nextJob)
            } catch (_: Throwable) {
            }
        }
        return ev
    }

    /**
     * Single entry point for native Notch, voice, and pencil sends (A1).
     */
    fun sendMessage(
        context: Context,
        store: NotchStore,
        conversationId: String,
        clientMessageId: String,
        text: String,
        source: String = "notch",
        imageBase64: String? = null,
        imageMime: String = "image/jpeg",
        allowRetryError: Boolean = false,
        onComplete: ((sessionId: String, userMsg: NotchAiMessage, aiMsg: NotchAiMessage) -> Unit)? = null,
    ): NotchJob {
        val appCtx = context.applicationContext
        val ownerId = store.getActiveOwnerId()
        val auth = store.loadAiAuthContext()
        val cfg = store.loadConfig()
        val isBn = (auth.appLang.ifBlank { cfg.language }) == "bn"
        val resolvedConvId = conversationId.ifBlank {
            store.loadAiSnapshot().sessionId.ifBlank { UUID.randomUUID().toString() }
        }
        val cleanClientId = clientMessageId.ifBlank { UUID.randomUUID().toString() }

        val (job, isNew) = createOrGetJob(
            userId = ownerId,
            conversationId = resolvedConvId,
            clientMessageId = cleanClientId,
            text = text,
            source = source,
            imageBase64 = imageBase64,
            imageMime = imageMime,
            allowRetryError = allowRetryError,
        )
        if (!isNew) {
            return job
        }

        // Persist user message once in snapshot (unless retrying an errored message)
        val baseSnapshot = store.loadAiSnapshot()
        val hasUserMsg = baseSnapshot.messages.any { it.id == job.clientMessageId }
        val userMsg = NotchAiMessage(
            id = job.clientMessageId,
            role = "user",
            content = text.trim(),
        )
        val updatedMessages = if (hasUserMsg) baseSnapshot.messages else (baseSnapshot.messages + userMsg)

        store.saveAiSnapshot(
            baseSnapshot.copy(
                sessionId = resolvedConvId,
                messages = updatedMessages,
                streamingText = "",
                isThinking = true,
                isTyping = false,
                statusText = if (isBn) "ভাবছি…" else "Thinking…",
                errorText = "",
                doneReady = false,
            )
        )
        NotchEventBridge.notifyAiStateUpdated()
        NotchService.setJobActive(appCtx, true, if (isBn) "ভাবছি…" else "Thinking…")

        // Ensure no previous stream races with the new turn
        synchronized(lock) {
            activeTask?.cancel(true)
            activeTask = executor.submit {
                try {
                    NotchAiHttpClient.executeJob(
                        context = appCtx,
                        store = store,
                        job = job,
                        historySource = baseSnapshot.messages.takeLast(6),
                        onComplete = onComplete,
                    )
                } finally {
                    if (!hasActiveJob()) {
                        NotchService.setJobActive(appCtx, false, "")
                    }
                }
            }
        }
        return job
    }

    fun retryLastError(context: Context, store: NotchStore): NotchJob? {
        val lastErr = synchronized(lock) {
            jobsByClientId.values.lastOrNull { it.state == NotchJobState.ERROR && it.userId == store.getActiveOwnerId() }
        } ?: return null
        return sendMessage(
            context = context,
            store = store,
            conversationId = lastErr.conversationId,
            clientMessageId = lastErr.clientMessageId,
            text = lastErr.userText,
            source = lastErr.source,
            imageBase64 = lastErr.imageBase64,
            imageMime = lastErr.imageMime,
            allowRetryError = true,
        )
    }

    fun cancelActive(reason: String = "cancelled") {
        val toCancel = synchronized(lock) {
            val aid = activeJobId
            activeTask?.cancel(true)
            activeTask = null
            activeJobId = null
            aid
        }
        if (toCancel != null) {
            transition(toCancel, NotchJobState.CANCELLED, label = reason)
        }
    }

    /**
     * A6: Called on logout or account switch. Cancels active jobs, clears in-memory jobs/caches,
     * stops voice/screen share, and clears votedMap. Never leaks owner A into owner B.
     */
    fun cancelAllForOwnerSwitch(context: Context?) {
        val oldIds: List<String>
        synchronized(lock) {
            activeTask?.cancel(true)
            activeTask = null
            activeJobId = null
            oldIds = jobsByClientId.values.filter { !it.state.isTerminal }.map { it.jobId }
            jobsByClientId.clear()
            completedClientIds.clear()
            activeOwnerSnapshot = ""
        }
        for (id in oldIds) {
            logger("jobId=$id state=CANCELLED reason=owner_switch")
        }
        try {
            NotchGloryAiPanelBuilder.clearVolatileCaches()
        } catch (_: Throwable) {
        }
        try {
            NotchScreenShareManager.stopProjection(context?.applicationContext)
        } catch (_: Throwable) {
        }
        if (context != null) {
            try {
                NotchService.instance?.stopVoiceForOwnerSwitch()
                NotchService.setJobActive(context.applicationContext, false, "")
            } catch (_: Throwable) {
            }
        }
        for (sub in subscribers) {
            try {
                sub.onSnapshot(null)
            } catch (_: Throwable) {
            }
        }
    }

    fun resetForTesting() {
        synchronized(lock) {
            activeTask?.cancel(true)
            activeTask = null
            activeJobId = null
            jobsByClientId.clear()
            completedClientIds.clear()
            subscribers.clear()
            activeOwnerSnapshot = ""
        }
    }

    fun isCurrentOwner(expectedOwnerId: String, context: Context): Boolean {
        return NativeOwnerScope.getActiveOwnerId(context.applicationContext) == expectedOwnerId
    }
}
