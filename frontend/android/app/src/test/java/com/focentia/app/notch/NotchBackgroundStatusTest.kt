package com.focentia.app.notch

import org.junit.Assert.assertEquals
import org.junit.Test

class NotchBackgroundStatusTest {

    private fun runningJob(label: String = "Thinking", prev: String = "Read notes") = NotchJob(
        jobId = "j1",
        userId = "u1",
        conversationId = "c1",
        clientMessageId = "m1",
        assistantMessageId = "a1",
        state = NotchJobState.THINKING,
        label = label,
        previousLabel = prev,
    )

    @Test
    fun hidesWhenFocentiaIsInFront() {
        val snap = NotchBackgroundStatusPolicy.resolve(
            focentiaInFront = true,
            errorText = "Boom",
            errorVisible = true,
            socialAlertText = "YT 10m",
            socialAlertVisible = true,
            answerReadyVisible = true,
            answerReadyLabel = "Reply ready",
            activeJob = runningJob(),
        )
        assertEquals(NotchBackgroundStatusPolicy.Kind.HIDDEN, snap.kind)
    }

    @Test
    fun respectsExactPriorityOrder() {
        val job = runningJob()
        // 1: error wins over social, answer ready, and job
        val p1 = NotchBackgroundStatusPolicy.resolve(false, "Network failed", true, "YT 5m", true, true, "Reply ready", job)
        assertEquals(NotchBackgroundStatusPolicy.Kind.ERROR, p1.kind)

        // 2: social alert wins while job runs
        val p2 = NotchBackgroundStatusPolicy.resolve(false, null, false, "YT 5m", true, true, "Reply ready", job)
        assertEquals(NotchBackgroundStatusPolicy.Kind.SOCIAL_ALERT, p2.kind)

        // 3: answer ready
        val p3 = NotchBackgroundStatusPolicy.resolve(false, null, false, null, false, true, "Reply ready", job)
        assertEquals(NotchBackgroundStatusPolicy.Kind.ANSWER_READY, p3.kind)

        // 4: job running
        val p4 = NotchBackgroundStatusPolicy.resolve(false, null, false, null, false, false, "Reply ready", job)
        assertEquals(NotchBackgroundStatusPolicy.Kind.JOB_RUNNING, p4.kind)
        assertEquals("Read notes", p4.previousLine)
        assertEquals("Thinking", p4.currentLine)

        // 5: nothing -> hidden
        val p5 = NotchBackgroundStatusPolicy.resolve(false, null, false, null, false, false, "Reply ready", null)
        assertEquals(NotchBackgroundStatusPolicy.Kind.HIDDEN, p5.kind)
    }
}
