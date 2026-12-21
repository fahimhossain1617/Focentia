package com.focentia.app.notch

import java.util.Random

/**
 * Single unified idle scheduler for Glory's natural life in the Focentia Notch.
 *
 * Three independent cadence tiers (all tunable in [NotchBehaviorConfig]):
 * - SMALL (3-8s): blink, double blink, glance left/right/down/up, slow eye roll, gentle head tilt.
 * - BIG (5-10 min): slow side-to-side drift with holds, rare dizzy swirl + blink recovery.
 * - PLAY (10-20 min): ball juggling, keyboard typing, cute yawn, peek over edge, hum with musical note.
 *
 * Invariants:
 * - Never plays the same action twice in a row (and avoids recent history).
 * - Never starts a BIG or PLAY action within 20 seconds (`IDLE_BIG_ACTION_COOLDOWN_MS`) of another BIG/PLAY action.
 * - Yields immediately when a notch message, focus timer, or warning is active (`isBusy == true`).
 * - Pauses completely when the screen is off or the notch is hidden (`isScreenOn == false || isVisible == false`).
 *
 * Pure Kotlin with explicit `nowMs` + injectable `Random` for deterministic JVM tests.
 */
class NotchGloryIdleScheduler(
    private val rng: Random = Random(),
) {

    enum class Tier {
        SMALL,
        BIG,
        PLAY,
    }

    enum class IdleAction(val tier: Tier, val durationMs: Long) {
        // Small micro-actions (2.5-6s cadence)
        BLINK(Tier.SMALL, 220L),
        DOUBLE_BLINK(Tier.SMALL, 460L),
        SMILE(Tier.SMALL, 2_800L),
        GLANCE_LEFT(Tier.SMALL, 1_500L),
        GLANCE_RIGHT(Tier.SMALL, 1_500L),
        GLANCE_DOWN(Tier.SMALL, 1_400L),
        GLANCE_UP(Tier.SMALL, 1_400L),
        EYE_ROLL(Tier.SMALL, 1_800L),
        HEAD_TILT(Tier.SMALL, 1_600L),

        // Bigger actions (40-85s cadence)
        SIDE_DRIFT(Tier.BIG, 5_600L),
        DIZZY_SWIRL(Tier.BIG, NotchBehaviorConfig.DIZZY_ACTION_DURATION_MS),

        // Special playful actions (30-75s cadence, ~6-8s each)
        JUGGLING(Tier.PLAY, NotchBehaviorConfig.PLAY_ACTION_DURATION_MS),
        TYPING(Tier.PLAY, NotchBehaviorConfig.PLAY_ACTION_DURATION_MS),
        YAWN(Tier.PLAY, 6_000L),
        PEEK_EDGE(Tier.PLAY, 6_200L),
        HUM_NOTE(Tier.PLAY, 6_500L),
    }

    private var initialized = false
    private var paused = false
    private var pausedAtMs = 0L

    private var nextSmallDueMs = 0L
    private var nextBigDueMs = 0L
    private var nextPlayDueMs = 0L

    private var activeAction: IdleAction? = null
    private var activeActionUntilMs = 0L
    private var lastBigOrPlayEndedAtMs = Long.MIN_VALUE / 4

    private val recentHistory = ArrayDeque<IdleAction>()
    private var lastAction: IdleAction? = null

    fun currentAction(): IdleAction? = activeAction

    fun isPaused(): Boolean = paused

    fun recentActions(): List<IdleAction> = recentHistory.toList()

    fun nextSmallDueAtMs(): Long = nextSmallDueMs

    fun nextBigDueAtMs(): Long = nextBigDueMs

    fun nextPlayDueAtMs(): Long = nextPlayDueMs

    fun randomIntervalMs(minMs: Long, maxMs: Long): Long {
        val safeMin = minMs.coerceAtLeast(0L)
        val safeMax = maxMs.coerceAtLeast(safeMin)
        val span = (safeMax - safeMin).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
        if (span <= 0) return safeMin
        return safeMin + rng.nextInt(span + 1).toLong()
    }

    /**
     * Pauses or resumes scheduling (e.g. screen-off / notch hidden).
     * Shifts future due timestamps forward by pause duration so actions don't fire in a burst on wake.
     */
    fun setPaused(shouldPause: Boolean, nowMs: Long) {
        if (paused == shouldPause) return
        if (shouldPause) {
            paused = true
            pausedAtMs = nowMs
            activeAction = null
            activeActionUntilMs = 0L
        } else {
            val delta = (nowMs - pausedAtMs).coerceAtLeast(0L)
            if (initialized && delta > 0L) {
                nextSmallDueMs = maxOf(nextSmallDueMs + delta, nowMs + NotchBehaviorConfig.IDLE_SMALL_MIN_MS)
                nextBigDueMs = maxOf(nextBigDueMs + delta, nowMs + NotchBehaviorConfig.IDLE_BIG_ACTION_COOLDOWN_MS)
                nextPlayDueMs = maxOf(nextPlayDueMs + delta, nowMs + NotchBehaviorConfig.IDLE_BIG_ACTION_COOLDOWN_MS)
            }
            paused = false
            pausedAtMs = 0L
        }
    }

    /**
     * Cancels any currently running idle action (e.g. when a notch message or timer starts).
     */
    fun yieldToMessage(nowMs: Long) {
        val running = activeAction
        if (running != null) {
            if (running.tier == Tier.BIG || running.tier == Tier.PLAY) {
                lastBigOrPlayEndedAtMs = nowMs
            }
            activeAction = null
            activeActionUntilMs = 0L
        }
    }

    /**
     * Evaluates whether a new idle action should start at `nowMs`.
     * Returns the newly triggered [IdleAction] or null if none should start right now.
     */
    fun tick(
        nowMs: Long,
        isScreenOn: Boolean,
        isVisible: Boolean,
        isBusyWithMessageOrTimer: Boolean,
        canSlideHorizontally: Boolean = true,
    ): IdleAction? {
        if (!isScreenOn || !isVisible) {
            setPaused(true, nowMs)
            return null
        }
        if (paused) {
            setPaused(false, nowMs)
        }

        if (!initialized) {
            initialized = true
            nextSmallDueMs = nowMs + randomIntervalMs(
                NotchBehaviorConfig.IDLE_SMALL_MIN_MS,
                NotchBehaviorConfig.IDLE_SMALL_MAX_MS,
            )
            nextBigDueMs = nowMs + randomIntervalMs(
                NotchBehaviorConfig.IDLE_BIG_MIN_MS,
                NotchBehaviorConfig.IDLE_BIG_MAX_MS,
            )
            nextPlayDueMs = nowMs + randomIntervalMs(
                NotchBehaviorConfig.IDLE_PLAY_MIN_MS,
                NotchBehaviorConfig.IDLE_PLAY_MAX_MS,
            )
            return null
        }

        if (isBusyWithMessageOrTimer) {
            yieldToMessage(nowMs)
            return null
        }

        // Wait for currently running idle action to complete
        val running = activeAction
        if (running != null) {
            if (nowMs < activeActionUntilMs) {
                return null
            }
            if (running.tier == Tier.BIG || running.tier == Tier.PLAY) {
                lastBigOrPlayEndedAtMs = nowMs
            }
            activeAction = null
            activeActionUntilMs = 0L
        }

        val bigCooldownSatisfied =
            (nowMs - lastBigOrPlayEndedAtMs) >= NotchBehaviorConfig.IDLE_BIG_ACTION_COOLDOWN_MS

        // Priority: PLAY > BIG > SMALL (only if cooldown satisfied for PLAY/BIG)
        if (nowMs >= nextPlayDueMs && bigCooldownSatisfied) {
            val action = pickFrom(PLAY_ACTIONS)
            nextPlayDueMs = nowMs + randomIntervalMs(
                NotchBehaviorConfig.IDLE_PLAY_MIN_MS,
                NotchBehaviorConfig.IDLE_PLAY_MAX_MS,
            )
            // Push small timer out slightly so a small action doesn't collide right after play
            nextSmallDueMs = maxOf(
                nextSmallDueMs,
                nowMs + action.durationMs + randomIntervalMs(
                    NotchBehaviorConfig.IDLE_SMALL_MIN_MS,
                    NotchBehaviorConfig.IDLE_SMALL_MAX_MS,
                ),
            )
            return activate(action, nowMs)
        }

        if (nowMs >= nextBigDueMs && bigCooldownSatisfied) {
            val candidates = if (canSlideHorizontally) {
                BIG_ACTIONS
            } else {
                listOf(IdleAction.DIZZY_SWIRL)
            }
            val action = pickFrom(candidates)
            nextBigDueMs = nowMs + randomIntervalMs(
                NotchBehaviorConfig.IDLE_BIG_MIN_MS,
                NotchBehaviorConfig.IDLE_BIG_MAX_MS,
            )
            nextSmallDueMs = maxOf(
                nextSmallDueMs,
                nowMs + action.durationMs + randomIntervalMs(
                    NotchBehaviorConfig.IDLE_SMALL_MIN_MS,
                    NotchBehaviorConfig.IDLE_SMALL_MAX_MS,
                ),
            )
            return activate(action, nowMs)
        }

        if (nowMs >= nextSmallDueMs) {
            val action = pickFrom(SMALL_ACTIONS)
            nextSmallDueMs = nowMs + action.durationMs + randomIntervalMs(
                NotchBehaviorConfig.IDLE_SMALL_MIN_MS,
                NotchBehaviorConfig.IDLE_SMALL_MAX_MS,
            )
            return activate(action, nowMs)
        }

        return null
    }

    private fun activate(action: IdleAction, nowMs: Long): IdleAction {
        activeAction = action
        activeActionUntilMs = nowMs + action.durationMs
        lastAction = action
        recentHistory.addLast(action)
        while (recentHistory.size > NotchBehaviorConfig.IDLE_RECENT_HISTORY_SIZE) {
            recentHistory.removeFirst()
        }
        return action
    }

    private fun pickFrom(pool: List<IdleAction>): IdleAction {
        if (pool.size <= 1) return pool.first()
        // First try actions not in recent history and not equal to lastAction
        val fresh = pool.filter { it != lastAction && it !in recentHistory }
        val candidates = when {
            fresh.isNotEmpty() -> fresh
            else -> pool.filter { it != lastAction }.ifEmpty { pool }
        }
        return candidates[rng.nextInt(candidates.size)]
    }

    fun reset() {
        initialized = false
        paused = false
        pausedAtMs = 0L
        nextSmallDueMs = 0L
        nextBigDueMs = 0L
        nextPlayDueMs = 0L
        activeAction = null
        activeActionUntilMs = 0L
        lastBigOrPlayEndedAtMs = Long.MIN_VALUE / 4
        recentHistory.clear()
        lastAction = null
    }

    companion object {
        val SMALL_ACTIONS = listOf(
            IdleAction.BLINK,
            IdleAction.DOUBLE_BLINK,
            IdleAction.SMILE,
            IdleAction.GLANCE_LEFT,
            IdleAction.GLANCE_RIGHT,
            IdleAction.GLANCE_DOWN,
            IdleAction.GLANCE_UP,
            IdleAction.EYE_ROLL,
            IdleAction.HEAD_TILT,
        )

        val BIG_ACTIONS = listOf(
            IdleAction.SIDE_DRIFT,
            IdleAction.SIDE_DRIFT, // Drift is more common than dizzy swirl
            IdleAction.SIDE_DRIFT,
            IdleAction.DIZZY_SWIRL,
        )

        val PLAY_ACTIONS = listOf(
            IdleAction.JUGGLING,
            IdleAction.TYPING,
            IdleAction.YAWN,
            IdleAction.PEEK_EDGE,
            IdleAction.HUM_NOTE,
        )
    }
}
