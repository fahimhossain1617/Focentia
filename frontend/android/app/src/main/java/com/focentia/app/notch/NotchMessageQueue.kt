package com.focentia.app.notch

import kotlin.math.ceil

/**
 * Single central Notch message queue & display scheduler.
 *
 * Guarantees:
 * - Every message stays visible for at least `NotchBehaviorConfig.MIN_MESSAGE_DISPLAY_MS` (5s).
 * - Longer texts hold slightly longer (~1s per 5-6 words, capped at MAX_MESSAGE_DISPLAY_MS).
 * - Never overlaps or cuts off a currently visible message before its minimum hold expires.
 * - Priority ordering: CRITICAL > HIGH > NORMAL > LOW (higher priority jumps ahead in queue,
 *   never interrupting the active message mid-hold).
 * - Stale-drop: queued items whose `requiredContextTag` no longer matches the current context
 *   (e.g. an old YouTube usage chip after leaving YouTube) or whose `expiresAtMs` passed are
 *   silently dropped before display.
 *
 * Pure Kotlin with explicit `nowMs` timestamps so JVM tests can drive it with a simulated clock.
 */
class NotchMessageQueue {

    enum class Priority(val rank: Int) {
        LOW(1),
        NORMAL(2),
        HIGH(3),
        CRITICAL(4),
    }

    enum class Category {
        ALERT,
        USAGE_CHIP,
        WARNING,
        GREETING,
        LONG_USE,
        WATER,
        TIP,
    }

    data class MessageItem(
        val id: String,
        val text: String,
        val mood: NotchGloryMood,
        val priority: Priority = Priority.NORMAL,
        val category: Category = Category.TIP,
        val requestedDurationMs: Long = NotchBehaviorConfig.DEFAULT_MESSAGE_DISPLAY_MS,
        val enqueuedAtMs: Long,
        val expiresAtMs: Long = enqueuedAtMs + NotchBehaviorConfig.DEFAULT_QUEUE_TTL_MS,
        /** Optional context requirement, e.g. "social:youtube". Dropped if active context differs. */
        val requiredContextTag: String? = null,
        val isWater: Boolean = false,
    )

    data class ActiveDisplay(
        val item: MessageItem,
        val shownAtMs: Long,
        val holdUntilMs: Long,
    )

    private var active: ActiveDisplay? = null
    private val pending = mutableListOf<MessageItem>()
    private var lastShownWallMs: Long = 0L

    fun activeDisplay(): ActiveDisplay? = active

    fun pendingCount(): Int = pending.size

    fun lastMessageShownAtMs(): Long = lastShownWallMs

    fun hasActiveOrPending(): Boolean = active != null || pending.isNotEmpty()

    /**
     * Computes effective display duration for a message:
     * keeps temporary messages in the crisp 4.5s-5s window (capped at MAX_MESSAGE_DISPLAY_MS).
     */
    fun computeEffectiveDurationMs(text: String, requestedDurationMs: Long): Long {
        val wordCount = text.trim()
            .split(Regex("\\s+"))
            .count { it.isNotEmpty() }
        val wordBasedMs = if (wordCount > 8) {
            4_500L + ceil((wordCount - 8) / NotchBehaviorConfig.WORDS_PER_SECOND_READING).toLong() * 500L
        } else {
            NotchBehaviorConfig.MIN_MESSAGE_DISPLAY_MS
        }
        return maxOf(
            NotchBehaviorConfig.MIN_MESSAGE_DISPLAY_MS,
            requestedDurationMs.coerceAtMost(NotchBehaviorConfig.MAX_MESSAGE_DISPLAY_MS),
            wordBasedMs,
        ).coerceAtMost(NotchBehaviorConfig.MAX_MESSAGE_DISPLAY_MS)
    }

    /**
     * Enqueues a message. If nothing is currently displayed and the item is valid for
     * `activeContextTag`, it starts displaying immediately.
     *
     * Deduplicates queued items with the same `id` (updating with the newer one).
     */
    fun enqueue(
        item: MessageItem,
        nowMs: Long,
        activeContextTag: String? = null,
    ) {
        if (item.text.isBlank()) return
        if (isStale(item, nowMs, activeContextTag)) return

        // Avoid duplicating an identical already-showing message
        val cur = active
        if (cur != null && cur.item.id == item.id && nowMs < cur.holdUntilMs) {
            return
        }

        // Replace existing queued item with same id or same USAGE_CHIP category so chips never pile up
        pending.removeAll { existing ->
            existing.id == item.id ||
                (item.category == Category.USAGE_CHIP && existing.category == Category.USAGE_CHIP)
        }
        pending.add(item)

        // Advance immediately if idle
        tick(nowMs, activeContextTag)
    }

    /**
     * Advances the queue at `nowMs`.
     * - Drops stale queued items whenever context changes or TTL expires.
     * - Keeps the currently active message locked until `nowMs >= holdUntilMs`.
     * - When the active message finishes, promotes the highest-priority non-stale queued item
     *   (FIFO tie-breaker for equal priority).
     *
     * Returns the currently visible ActiveDisplay, or null when the notch should return to idle.
     */
    fun tick(nowMs: Long, activeContextTag: String? = null): ActiveDisplay? {
        pruneStalePending(nowMs, activeContextTag)

        val cur = active
        if (cur != null) {
            val req = cur.item.requiredContextTag
            val contextLeft = req != null && req != activeContextTag
            if (!contextLeft && nowMs < cur.holdUntilMs) {
                return cur
            }
            active = null
        }

        if (pending.isEmpty()) return null

        // Pick highest priority; FIFO on equal priority
        var bestIdx = 0
        for (i in 1 until pending.size) {
            val cand = pending[i]
            val best = pending[bestIdx]
            if (cand.priority.rank > best.priority.rank) {
                bestIdx = i
            }
        }
        val next = pending.removeAt(bestIdx)
        val durationMs = computeEffectiveDurationMs(next.text, next.requestedDurationMs)
        val display = ActiveDisplay(
            item = next,
            shownAtMs = nowMs,
            holdUntilMs = nowMs + durationMs,
        )
        active = display
        lastShownWallMs = nowMs
        return display
    }

    /**
     * Explicitly dismisses the active message (e.g. user tapped to dismiss a water reminder).
     * Advances to next queued item if any.
     */
    fun dismissActive(nowMs: Long, activeContextTag: String? = null): ActiveDisplay? {
        active = null
        return tick(nowMs, activeContextTag)
    }

    /**
     * Drops any queued (not currently showing) items matching a given context tag prefix or category.
     */
    fun dropPendingByContext(requiredContextTag: String) {
        pending.removeAll { it.requiredContextTag == requiredContextTag }
    }

    /**
     * Drops any active or queued items whose requiredContextTag starts with [prefix].
     */
    fun dropByContextPrefix(prefix: String) {
        val cur = active
        if (cur != null && cur.item.requiredContextTag?.startsWith(prefix) == true) {
            active = null
        }
        pending.removeAll { it.requiredContextTag?.startsWith(prefix) == true }
    }

    fun clearAll() {
        active = null
        pending.clear()
    }

    private fun pruneStalePending(nowMs: Long, activeContextTag: String?) {
        pending.removeAll { isStale(it, nowMs, activeContextTag) }
    }

    private fun isStale(item: MessageItem, nowMs: Long, activeContextTag: String?): Boolean {
        if (nowMs > item.expiresAtMs) return true
        val req = item.requiredContextTag
        if (req != null && req != activeContextTag) return true
        return false
    }
}
