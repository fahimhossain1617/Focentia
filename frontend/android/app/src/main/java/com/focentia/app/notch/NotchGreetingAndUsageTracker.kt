package com.focentia.app.notch

import java.util.Calendar
import java.util.Random
import java.util.TimeZone
import kotlin.math.abs

/**
 * Pure Kotlin state machine for:
 * 1. Time-of-day unlock greetings (using existing `ACTION_USER_PRESENT` / `ACTION_SCREEN_ON`,
 *    zero new permissions, zero polling):
 *    - Morning (05:00-11:00 local): "Good morning" with `HAPPY_AWAKE`, strictly ONCE per day.
 *    - Night (00:00-04:00 local): "Good night, go to sleep" with `SLEEPY`, at most 1-2 times per night
 *      with a minimum 45-minute gap so unlocks never spam.
 * 2. Continuous & daily screen-on + per-app social tracking for caring long-use check-ins:
 *    - Tracks continuous screen-on time since last real break (`>= 15 minutes` screen-off),
 *      per-app continuous social time, and today's total screen-on time (resets on date rollover).
 *    - First caring check-in after 30-45 minutes of continuous use, then growing jittered gaps
 *      (40-55m, 55-75m, 75-100m), stronger wording after 3+ hours, and capped at 1 per hour
 *      so it never feels like nagging.
 *    - Persisted across process restarts to prevent duplicate triggers, with safe clock-change handling.
 */
class NotchGreetingAndUsageTracker(
    private val zone: TimeZone = TimeZone.getDefault(),
    private val rng: Random = Random(),
) {

    data class TriggeredMessage(
        val id: String,
        val text: String,
        val mood: NotchGloryMood,
        val category: NotchMessageQueue.Category,
        val priority: NotchMessageQueue.Priority,
    )

    data class PersistedState(
        val dateKey: String = "",
        val morningGreetedDate: String = "",
        val nightDateKey: String = "",
        val nightGreetingCount: Int = 0,
        val lastNightGreetingWallMs: Long = 0L,
        val continuousScreenOnMs: Long = 0L,
        val todayTotalScreenOnMs: Long = 0L,
        val lastScreenOffWallMs: Long = 0L,
        val longUseAlertsToday: Int = 0,
        val firstLongUseThresholdMs: Long = NotchBehaviorConfig.LONG_USE_FIRST_MIN_MS,
        val secondLongUseThresholdMs: Long = NotchBehaviorConfig.LONG_USE_FIRST_MIN_MS + NotchBehaviorConfig.LONG_USE_GAP_STEP1_MIN_MS,
        val nextLongUseThresholdMs: Long = 0L,
        val lastLongUseAlertWallMs: Long = 0L,
        val activeSocialPlatform: String = "",
        val activeSocialContinuousMs: Long = 0L,
        val nextSocialThresholdMs: Long = 0L,
        val socialAlertsInStreak: Int = 0,
        val recentKeys: List<String> = emptyList(),
    )

    data class MsgLine(val key: String, val en: String, val bn: String)

    private var state = PersistedState()
    private var isScreenOn = false
    private var lastTickWallMs = 0L

    fun exportState(): PersistedState = state

    fun importState(saved: PersistedState) {
        state = saved.copy(
            nextLongUseThresholdMs = if (saved.nextLongUseThresholdMs > 0L) {
                saved.nextLongUseThresholdMs
            } else {
                randomRangeMs(NotchBehaviorConfig.LONG_USE_FIRST_MIN_MS, NotchBehaviorConfig.LONG_USE_FIRST_MAX_MS)
            },
            nextSocialThresholdMs = if (saved.nextSocialThresholdMs > 0L) {
                saved.nextSocialThresholdMs
            } else {
                randomRangeMs(NotchBehaviorConfig.LONG_USE_FIRST_MIN_MS, NotchBehaviorConfig.LONG_USE_FIRST_MAX_MS)
            },
        )
    }

    fun continuousScreenOnMs(): Long = state.continuousScreenOnMs

    fun todayTotalScreenOnMs(): Long = state.todayTotalScreenOnMs

    fun activeSocialContinuousMs(): Long = state.activeSocialContinuousMs

    fun onScreenOff(nowWallMs: Long) {
        accumulateScreenOn(nowWallMs, state.activeSocialPlatform.ifEmpty { null })
        isScreenOn = false
        lastTickWallMs = 0L
        state = state.copy(lastScreenOffWallMs = nowWallMs)
    }

    fun onScreenOn(nowWallMs: Long) {
        ensureDayRollover(nowWallMs)
        if (!isScreenOn && state.lastScreenOffWallMs > 0L) {
            val offDuration = (nowWallMs - state.lastScreenOffWallMs).coerceAtLeast(0L)
            if (offDuration >= NotchBehaviorConfig.LONG_USE_BREAK_RESET_MS) {
                val firstThreshold = randomRangeMs(
                    NotchBehaviorConfig.LONG_USE_FIRST_MIN_MS,
                    NotchBehaviorConfig.LONG_USE_FIRST_MAX_MS,
                )
                state = state.copy(
                    continuousScreenOnMs = 0L,
                    nextLongUseThresholdMs = firstThreshold,
                    activeSocialPlatform = "",
                    activeSocialContinuousMs = 0L,
                    nextSocialThresholdMs = firstThreshold,
                    socialAlertsInStreak = 0,
                )
            }
        }
        if (state.nextLongUseThresholdMs <= 0L) {
            state = state.copy(
                nextLongUseThresholdMs = randomRangeMs(
                    NotchBehaviorConfig.LONG_USE_FIRST_MIN_MS,
                    NotchBehaviorConfig.LONG_USE_FIRST_MAX_MS,
                )
            )
        }
        isScreenOn = true
        lastTickWallMs = nowWallMs
    }

    fun onUserPresent(
        nowWallMs: Long,
        isBn: Boolean,
        isFocusOrTimerActive: Boolean = false,
        isBlockScreenVisible: Boolean = false,
    ): TriggeredMessage? {
        onScreenOn(nowWallMs)
        if (isFocusOrTimerActive || isBlockScreenVisible) return null

        val cal = Calendar.getInstance(zone).apply { timeInMillis = nowWallMs }
        val hour = cal.get(Calendar.HOUR_OF_DAY)
        val today = dateKeyFor(nowWallMs)

        // 1. Morning greeting: 05:00 - 10:59, strictly once per day
        if (hour in NotchBehaviorConfig.MORNING_START_HOUR until NotchBehaviorConfig.MORNING_END_HOUR_EXCLUSIVE) {
            if (state.morningGreetedDate != today) {
                val line = pickLine(POOL_MORNING, state.recentKeys)
                state = state.copy(
                    morningGreetedDate = today,
                    recentKeys = appendKey(state.recentKeys, line.key),
                )
                return TriggeredMessage(
                    id = "greeting_morning_$today",
                    text = if (isBn) line.bn else line.en,
                    mood = NotchGloryMood.HAPPY_AWAKE,
                    category = NotchMessageQueue.Category.GREETING,
                    priority = NotchMessageQueue.Priority.NORMAL,
                )
            }
            return null
        }

        // 2. Late-night greeting: 00:00 - 03:59, max 2 per night, >=45m gap
        if (hour in NotchBehaviorConfig.NIGHT_START_HOUR until NotchBehaviorConfig.NIGHT_END_HOUR_EXCLUSIVE) {
            val nightCount = if (state.nightDateKey == today) state.nightGreetingCount else 0
            val lastNightMs = if (state.nightDateKey == today) state.lastNightGreetingWallMs else 0L
            val gapOk = lastNightMs <= 0L || (nowWallMs - lastNightMs) >= NotchBehaviorConfig.NIGHT_GREETING_MIN_GAP_MS
            if (nightCount < NotchBehaviorConfig.MAX_NIGHT_GREETINGS_PER_NIGHT && gapOk) {
                val line = pickLine(POOL_NIGHT, state.recentKeys)
                state = state.copy(
                    nightDateKey = today,
                    nightGreetingCount = nightCount + 1,
                    lastNightGreetingWallMs = nowWallMs,
                    recentKeys = appendKey(state.recentKeys, line.key),
                )
                return TriggeredMessage(
                    id = "greeting_night_${today}_${nightCount + 1}",
                    text = if (isBn) line.bn else line.en,
                    mood = NotchGloryMood.SLEEPY,
                    category = NotchMessageQueue.Category.GREETING,
                    priority = NotchMessageQueue.Priority.NORMAL,
                )
            }
        }

        return null
    }

    /**
     * Called periodically on the existing Notch screen-on tick (no extra timer/polling).
     * Advances screen-on + per-app social accumulators and emits caring check-ins:
     * - First after 30-45 minutes of continuous use
     * - Growing jittered gaps afterwards
     * - Stronger wording after 3+ hours
     * - Capped at 1 per hour
     */
    fun onScreenOnTick(
        nowWallMs: Long,
        isBn: Boolean,
        isFocusOrTimerActive: Boolean = false,
        isBlockScreenVisible: Boolean = false,
        activeSocialPlatform: String? = null,
    ): TriggeredMessage? {
        ensureDayRollover(nowWallMs)
        if (!isScreenOn) return null

        accumulateScreenOn(nowWallMs, activeSocialPlatform)

        if (isFocusOrTimerActive || isBlockScreenVisible) return null
        if (state.longUseAlertsToday >= NotchBehaviorConfig.MAX_LONG_USE_ALERTS_PER_DAY) return null

        // Safe clock-backward handling for hourly cap
        if (state.lastLongUseAlertWallMs > nowWallMs) {
            state = state.copy(lastLongUseAlertWallMs = 0L)
        }
        if (state.lastLongUseAlertWallMs > 0L &&
            (nowWallMs - state.lastLongUseAlertWallMs) < NotchBehaviorConfig.LONG_USE_HOURLY_CAP_WINDOW_MS
        ) {
            return null
        }

        // 1. Per-app continuous social use check-in (takes priority when inside a tracked app)
        if (!activeSocialPlatform.isNullOrBlank() &&
            state.nextSocialThresholdMs > 0L &&
            state.activeSocialContinuousMs >= state.nextSocialThresholdMs
        ) {
            val isStrong = state.activeSocialContinuousMs >= NotchBehaviorConfig.LONG_USE_STRONG_THRESHOLD_MS ||
                state.todayTotalScreenOnMs >= NotchBehaviorConfig.LONG_USE_STRONG_THRESHOLD_MS
            val pool = if (isStrong) POOL_SOCIAL_LONG_STRONG else POOL_SOCIAL_LONG
            val line = pickLine(pool, state.recentKeys)
            val nextAlertNum = state.longUseAlertsToday + 1
            val nextSocialNum = state.socialAlertsInStreak + 1
            val nextSocialThresh = state.activeSocialContinuousMs + nextGrowingGapMs(state.socialAlertsInStreak)
            val nextGeneralThresh = maxOf(
                state.nextLongUseThresholdMs,
                state.continuousScreenOnMs + NotchBehaviorConfig.LONG_USE_FIRST_MIN_MS,
            )
            state = state.copy(
                longUseAlertsToday = nextAlertNum,
                lastLongUseAlertWallMs = nowWallMs,
                socialAlertsInStreak = nextSocialNum,
                nextSocialThresholdMs = nextSocialThresh,
                nextLongUseThresholdMs = nextGeneralThresh,
                recentKeys = appendKey(state.recentKeys, line.key),
            )
            return TriggeredMessage(
                id = "long_social_${state.dateKey}_$nextAlertNum",
                text = if (isBn) line.bn else line.en,
                mood = if (isStrong) NotchGloryMood.WORRIED else NotchGloryMood.CARING,
                category = NotchMessageQueue.Category.LONG_USE,
                priority = if (isStrong) NotchMessageQueue.Priority.HIGH else NotchMessageQueue.Priority.NORMAL,
            )
        }

        // 2. General continuous phone use check-in
        val effectiveThreshold = state.nextLongUseThresholdMs.takeIf { it > 0L }
            ?: NotchBehaviorConfig.LONG_USE_FIRST_MIN_MS
        val effectiveUsageMs = maxOf(state.continuousScreenOnMs, state.todayTotalScreenOnMs)

        if (state.continuousScreenOnMs >= effectiveThreshold ||
            (state.longUseAlertsToday == 0 && effectiveUsageMs >= effectiveThreshold)
        ) {
            val isStrong = effectiveUsageMs >= NotchBehaviorConfig.LONG_USE_STRONG_THRESHOLD_MS
            val pool = if (isStrong) POOL_LONG_USE_4H else POOL_LONG_USE_3H
            val line = pickLine(pool, state.recentKeys)
            val nextAlertNum = state.longUseAlertsToday + 1
            val nextThresh = state.continuousScreenOnMs + nextGrowingGapMs(state.longUseAlertsToday)
            state = state.copy(
                longUseAlertsToday = nextAlertNum,
                lastLongUseAlertWallMs = nowWallMs,
                nextLongUseThresholdMs = nextThresh,
                recentKeys = appendKey(state.recentKeys, line.key),
            )
            return TriggeredMessage(
                id = "long_use_${state.dateKey}_$nextAlertNum",
                text = if (isBn) line.bn else line.en,
                mood = if (isStrong) NotchGloryMood.WORRIED else NotchGloryMood.CARING,
                category = NotchMessageQueue.Category.LONG_USE,
                priority = if (isStrong) NotchMessageQueue.Priority.HIGH else NotchMessageQueue.Priority.NORMAL,
            )
        }

        return null
    }

    private fun accumulateScreenOn(nowWallMs: Long, activeSocialPlatform: String?) {
        if (!isScreenOn || lastTickWallMs <= 0L) {
            lastTickWallMs = nowWallMs
            updateSocialPlatformTrack(activeSocialPlatform)
            return
        }
        val delta = (nowWallMs - lastTickWallMs).coerceIn(0L, 60_000L)
        lastTickWallMs = nowWallMs
        updateSocialPlatformTrack(activeSocialPlatform, delta)
        if (delta > 0L) {
            state = state.copy(
                continuousScreenOnMs = state.continuousScreenOnMs + delta,
                todayTotalScreenOnMs = state.todayTotalScreenOnMs + delta,
            )
        }
    }

    private fun updateSocialPlatformTrack(activeSocialPlatform: String?, deltaMs: Long = 0L) {
        val cleanPlat = activeSocialPlatform?.trim().orEmpty()
        if (cleanPlat.isEmpty()) {
            if (state.activeSocialPlatform.isNotEmpty() || state.activeSocialContinuousMs > 0L) {
                state = state.copy(
                    activeSocialPlatform = "",
                    activeSocialContinuousMs = 0L,
                    socialAlertsInStreak = 0,
                    nextSocialThresholdMs = randomRangeMs(
                        NotchBehaviorConfig.LONG_USE_FIRST_MIN_MS,
                        NotchBehaviorConfig.LONG_USE_FIRST_MAX_MS,
                    ),
                )
            }
            return
        }
        if (cleanPlat != state.activeSocialPlatform) {
            state = state.copy(
                activeSocialPlatform = cleanPlat,
                activeSocialContinuousMs = deltaMs,
                socialAlertsInStreak = 0,
                nextSocialThresholdMs = randomRangeMs(
                    NotchBehaviorConfig.LONG_USE_FIRST_MIN_MS,
                    NotchBehaviorConfig.LONG_USE_FIRST_MAX_MS,
                ),
            )
        } else if (deltaMs > 0L) {
            val nextThresh = if (state.nextSocialThresholdMs > 0L) {
                state.nextSocialThresholdMs
            } else {
                randomRangeMs(
                    NotchBehaviorConfig.LONG_USE_FIRST_MIN_MS,
                    NotchBehaviorConfig.LONG_USE_FIRST_MAX_MS,
                )
            }
            state = state.copy(
                activeSocialContinuousMs = state.activeSocialContinuousMs + deltaMs,
                nextSocialThresholdMs = nextThresh,
            )
        }
    }

    private fun ensureDayRollover(nowWallMs: Long) {
        val today = dateKeyFor(nowWallMs)
        if (state.dateKey != today) {
            val firstThreshold = randomRangeMs(
                NotchBehaviorConfig.LONG_USE_FIRST_MIN_MS,
                NotchBehaviorConfig.LONG_USE_FIRST_MAX_MS,
            )
            state = state.copy(
                dateKey = today,
                todayTotalScreenOnMs = 0L,
                longUseAlertsToday = 0,
                lastLongUseAlertWallMs = 0L,
                firstLongUseThresholdMs = firstThreshold,
                secondLongUseThresholdMs = firstThreshold + randomRangeMs(
                    NotchBehaviorConfig.LONG_USE_GAP_STEP1_MIN_MS,
                    NotchBehaviorConfig.LONG_USE_GAP_STEP1_MAX_MS,
                ),
                nextLongUseThresholdMs = firstThreshold,
            )
        }
    }

    private fun nextGrowingGapMs(priorAlertsInCycle: Int): Long = when (priorAlertsInCycle) {
        0 -> randomRangeMs(NotchBehaviorConfig.LONG_USE_GAP_STEP1_MIN_MS, NotchBehaviorConfig.LONG_USE_GAP_STEP1_MAX_MS)
        1 -> randomRangeMs(NotchBehaviorConfig.LONG_USE_GAP_STEP2_MIN_MS, NotchBehaviorConfig.LONG_USE_GAP_STEP2_MAX_MS)
        else -> randomRangeMs(NotchBehaviorConfig.LONG_USE_GAP_STEP3_MIN_MS, NotchBehaviorConfig.LONG_USE_GAP_STEP3_MAX_MS)
    }

    private fun randomRangeMs(minMs: Long, maxMs: Long): Long {
        val safeMin = minMs.coerceAtLeast(0L)
        val safeMax = maxMs.coerceAtLeast(safeMin)
        val span = (safeMax - safeMin).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
        if (span <= 0) return safeMin
        return safeMin + rng.nextInt(span + 1).toLong()
    }

    private fun dateKeyFor(nowWallMs: Long): String {
        val cal = Calendar.getInstance(zone).apply { timeInMillis = nowWallMs }
        val y = cal.get(Calendar.YEAR)
        val m = cal.get(Calendar.MONTH) + 1
        val d = cal.get(Calendar.DAY_OF_MONTH)
        return "%04d-%02d-%02d".format(y, m, d)
    }

    private fun pickLine(pool: List<MsgLine>, recentKeys: List<String>): MsgLine {
        val recentSet = recentKeys.takeLast(8).toSet()
        val candidates = pool.filter { it.key !in recentSet }.ifEmpty { pool }
        return candidates[abs(rng.nextInt()) % candidates.size]
    }

    private fun appendKey(recent: List<String>, key: String): List<String> =
        (recent + key).takeLast(10)

    companion object {
        val POOL_MORNING = listOf(
            MsgLine("gm.1", "Good morning! Ready for a calm day?", "সুপ্রভাত! আজকের দিনটা শান্তভাবে শুরু হোক।"),
            MsgLine("gm.2", "Morning! Hope you slept well.", "শুভ সকাল! ভালো ঘুম হয়েছে তো?"),
            MsgLine("gm.3", "Good morning! Start with a sip of water.", "সুপ্রভাত! একটু পানি খেয়ে দিনটা শুরু করো।"),
            MsgLine("gm.4", "Rise and shine! One small win today.", "শুভ সকাল! আজ একটা ছোট্ট জয় দিয়ে শুরু।"),
            MsgLine("gm.5", "Good morning! I'm right here with you.", "সুপ্রভাত! আমি আছি তোমার সাথেই।"),
        )

        val POOL_NIGHT = listOf(
            MsgLine("gn.1", "It's late. Good night, get some sleep.", "অনেক রাত হলো। শুভ রাত্রি, এবার ঘুমিয়ে পড়ো।"),
            MsgLine("gn.2", "Good night! Put the phone down and rest.", "শুভ রাত্রি! ফোনটা রেখে একটু বিশ্রাম নাও।"),
            MsgLine("gn.3", "Sleepy time now. Tomorrow needs you fresh.", "ঘুমানোর সময় হলো। কালকের জন্য সতেজ থাকো।"),
            MsgLine("gn.4", "Still awake? Let your eyes rest tonight.", "এখনো জেগে আছো? চোখকে একটু ঘুম দাও।"),
            MsgLine("gn.5", "Good night. Sweet dreams, see you tomorrow.", "শুভ রাত্রি। ভালো ঘুম হোক, কাল দেখা হবে।"),
        )

        /** Caring lines while inside one tracked social app for a long time (30-45m+). */
        val POOL_SOCIAL_LONG = listOf(
            MsgLine("sl.1", "Take a short break", "একটু ছোট বিরতি নাও"),
            MsgLine("sl.2", "Rest your eyes for a bit", "চোখটাকে একটু বিশ্রাম দাও"),
            MsgLine("sl.3", "Drink some water", "একটু পানি খেয়ে নাও"),
            MsgLine("sl.4", "Time to stop scrolling", "এবার স্ক্রলিং থামানোর সময়"),
            MsgLine("sl.5", "Wrap up this video soon?", "এটা শেষ করে রেখে দেবে?"),
            MsgLine("sl.6", "Look away from the screen", "স্ক্রিন থেকে একটু চোখ সরাও"),
            MsgLine("sl.7", "Step back for five minutes", "পাঁচ মিনিট বিরতি নিয়ে আসো"),
            MsgLine("sl.8", "Ready to get back to work?", "এবার নিজের কাজে ফিরবে?"),
        )

        /** Stronger caring lines inside a tracked social app after 3+ hours. */
        val POOL_SOCIAL_LONG_STRONG = listOf(
            MsgLine("sls.1", "3+ hours today. Close it now?", "আজ ৩+ ঘণ্টা হলো। এবার বন্ধ করবে?"),
            MsgLine("sls.2", "Please stop scrolling and rest", "দয়া করে স্ক্রল থামিয়ে বিশ্রাম নাও"),
            MsgLine("sls.3", "Your eyes need a real break", "তোমার চোখের এখন আসলেই বিশ্রাম দরকার"),
            MsgLine("sls.4", "Put the phone down for 10 mins", "ফোনটা অন্তত ১০ মিনিট রেখে দাও"),
            MsgLine("sls.5", "Save your day. Step away now.", "দিনটা বাঁচাও, এখন একটু থামো।"),
            MsgLine("sls.6", "Drink water and walk away", "পানি খাও আর একটু হেঁটে আসো"),
        )

        /** Caring lines during general continuous phone use (30-45m+). */
        val POOL_LONG_USE_3H = listOf(
            MsgLine("lu3.1", "Put the phone down and study a bit", "ফোনটা রেখে একটু পড়তে বসো তো"),
            MsgLine("lu3.2", "Go for a short walk", "একটু হেঁটে আসো না"),
            MsgLine("lu3.3", "Do one small task now", "এখন একটা ছোট কাজ সেরে ফেলো"),
            MsgLine("lu3.4", "Drink some water", "একটু পানি খেয়ে নাও"),
            MsgLine("lu3.5", "Rest your eyes for a minute", "চোখটাকে একটু বিশ্রাম দাও"),
            MsgLine("lu3.6", "Stretch your shoulders and neck", "হাত-পা আর ঘাড় একটু ছাড়ো"),
            MsgLine("lu3.7", "Take a breather away from screen", "স্ক্রিন থেকে একটু দূরে গিয়ে শ্বাস নাও"),
            MsgLine("lu3.8", "Ready to focus on one thing?", "একটা কাজে মন দেবে এখন?"),
        )

        /** Stronger caring lines during general phone use after 3+ hours. */
        val POOL_LONG_USE_4H = listOf(
            MsgLine("lu4.1", "3+ hours on screen. Rest your eyes.", "৩+ ঘণ্টা স্ক্রিনে আছো। চোখকে বিশ্রাম দাও।"),
            MsgLine("lu4.2", "Hey, put the phone down for a bit", "শোনো, ফোনটা এবার একটু রাখো"),
            MsgLine("lu4.3", "Long screen day. Take a real break", "আজ অনেকক্ষণ ফোন হলো, একটু থামো"),
            MsgLine("lu4.4", "Your eyes deserve a break now", "তোমার চোখের এখন সত্যিই বিশ্রাম দরকার"),
            MsgLine("lu4.5", "Step away and drink water", "স্ক্রিন ছেড়ে একটু পানি খেয়ে আসো"),
            MsgLine("lu4.6", "Switch off for 15 minutes?", "১৫ মিনিট ফোন ছাড়া থাকবে?"),
        )
    }
}
