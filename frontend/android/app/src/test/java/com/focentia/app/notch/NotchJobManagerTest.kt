package com.focentia.app.notch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class NotchJobManagerTest {

    @Before
    fun setUp() {
        NotchJobManager.resetForTesting()
    }

    @Test
    fun tenUniqueSendsCreateTenDistinctJobs() {
        val ids = (1..10).map { "msg-$it" }
        val jobs = ids.map { cid ->
            NotchJobManager.createOrGetJob(
                userId = "userA",
                conversationId = "conv1",
                clientMessageId = cid,
                text = "hello $cid",
                source = "notch",
            )
        }
        assertEquals(10, jobs.count { it.second })
        assertEquals(10, jobs.map { it.first.jobId }.toSet().size)
    }

    @Test
    fun duplicateClientMessageIdReturnsExistingJobWithoutNewRequest() {
        val (first, isNew1) = NotchJobManager.createOrGetJob(
            userId = "userA",
            conversationId = "conv1",
            clientMessageId = "dup-uuid-1",
            text = "hi",
            source = "notch",
        )
        val (second, isNew2) = NotchJobManager.createOrGetJob(
            userId = "userA",
            conversationId = "conv1",
            clientMessageId = "dup-uuid-1",
            text = "hi",
            source = "notch",
        )
        assertTrue(isNew1)
        assertFalse(isNew2)
        assertEquals(first.jobId, second.jobId)
    }

    @Test
    fun forwardOnlyTransitionsAndToolThinkingLoopAndImmutableTerminal() {
        val (job, _) = NotchJobManager.createOrGetJob(
            userId = "userA",
            conversationId = "conv1",
            clientMessageId = "sm-1",
            text = "plan my day",
            source = "notch",
        )
        val e1 = NotchJobManager.transition(job.jobId, NotchJobState.THINKING, label = "Thinking")
        assertNotNull(e1)
        assertEquals(1L, e1?.seq)

        val e2 = NotchJobManager.transition(job.jobId, NotchJobState.TOOL, label = "Reading notes", toolName = "read_notes")
        assertNotNull(e2)
        assertEquals(2L, e2?.seq)

        val e3 = NotchJobManager.transition(job.jobId, NotchJobState.THINKING, label = "Thinking")
        assertNotNull(e3)
        assertEquals(3L, e3?.seq)
        assertEquals("Reading notes", e3?.previousLabel)

        val e4 = NotchJobManager.transition(job.jobId, NotchJobState.RESPONDING, label = "Responding", delta = "Hi")
        assertNotNull(e4)
        assertEquals(4L, e4?.seq)

        // Cannot go backwards from RESPONDING to THINKING
        val backward = NotchJobManager.transition(job.jobId, NotchJobState.THINKING, label = "Back")
        assertNull(backward)

        val e5 = NotchJobManager.transition(job.jobId, NotchJobState.DONE, label = "Reply ready", fullAssistantText = "Hi!")
        assertNotNull(e5)
        assertEquals(5L, e5?.seq)

        // Terminal state cannot change
        val afterDone = NotchJobManager.transition(job.jobId, NotchJobState.ERROR, label = "Oops")
        assertNull(afterDone)
    }

    @Test
    fun ownerSwitchCancelsActiveJobsAndIsolatesUsers() {
        val (jobA, _) = NotchJobManager.createOrGetJob(
            userId = "userA",
            conversationId = "convA",
            clientMessageId = "shared-id",
            text = "secret A",
            source = "notch",
        )
        val seenSnapshots = mutableListOf<NotchJob?>()
        val sub = object : NotchJobManager.Subscriber {
            override fun onSnapshot(job: NotchJob?) {
                seenSnapshots.add(job)
            }
            override fun onEvent(event: NotchJobEvent, job: NotchJob) {}
        }
        // Late subscriber receives snapshot immediately
        NotchJobManager.subscribe(sub)
        assertEquals(jobA.jobId, seenSnapshots.first()?.jobId)

        NotchJobManager.cancelAllForOwnerSwitch(null)
        assertNull(NotchJobManager.getActiveJob())
        assertNull(seenSnapshots.last())

        val (jobB, isNewB) = NotchJobManager.createOrGetJob(
            userId = "userB",
            conversationId = "convB",
            clientMessageId = "shared-id",
            text = "hello B",
            source = "notch",
        )
        assertTrue(isNewB)
        assertEquals("userB", jobB.userId)
    }

    @Test
    fun retryAfterErrorReusesClientAndAssistantMessageIds() {
        val (first, _) = NotchJobManager.createOrGetJob(
            userId = "userA",
            conversationId = "conv1",
            clientMessageId = "retry-1",
            text = "test",
            source = "notch",
        )
        NotchJobManager.transition(first.jobId, NotchJobState.ERROR, label = "No network", error = "No network")
        val (retried, isNew) = NotchJobManager.createOrGetJob(
            userId = "userA",
            conversationId = "conv1",
            clientMessageId = "retry-1",
            text = "test",
            source = "notch",
            allowRetryError = true,
        )
        assertTrue(isNew)
        assertEquals(first.clientMessageId, retried.clientMessageId)
        assertEquals(first.assistantMessageId, retried.assistantMessageId)
        assertEquals(NotchJobState.QUEUED, retried.state)
    }
}
