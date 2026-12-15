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
 * 2. Continuous & daily screen-on tracking for caring long-phone-use check-ins:
 *    - Tracks continuous screen-on time via screen on/off events; resets continuous counter
 *      after a real break (`>= 15 minutes` screen-off).
 *    - Also tracks today's total screen-on time (resets on date rollover).
 *    - At ~3h and ~4h (with small random jitter), emits a warm older-brother check-in with
 *      `CARING` or `WORRIED` face (never angry), max 2 times per day.
 *
 * Pure Kotlin with explicit timestamps and injectable `TimeZone` & `Random` for JVM tests.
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
        val firstLongUseThresholdMs: Long = NotchBehaviorConfig.LONG_USE_FIRST_BASE_MS,
        val secondLongUseThresholdMs: Long = NotchBehaviorConfig.LONG_USE_SECOND_BASE_MS,
        val recentKeys: List<String> = emptyList(),
    )

    data class MsgLine(val key: String, val en: String, val bn: String)

    private var state = PersistedState()
    private var isScreenOn = false
    private var lastTickWallMs = 0L

    fun exportState(): PersistedState = state

    fun importState(saved: PersistedState) {
        state = saved
    }

    fun continuousScreenOnMs(): Long = state.continuousScreenOnMs

    fun todayTotalScreenOnMs(): Long = state.todayTotalScreenOnMs

    /**
     * Called when screen turns OFF (`ACTION_SCREEN_OFF`).
     * Records the exact timestamp so we can measure break duration on next screen-on.
     */
    fun onScreenOff(nowWallMs: Long) {
        accumulateScreenOn(nowWallMs)
        isScreenOn = false
        lastTickWallMs = 0L
        state = state.copy(lastScreenOffWallMs = nowWallMs)
    }

    /**
     * Called when screen turns ON (`ACTION_SCREEN_ON`).
     * Resets continuous screen-on counter if the user took a real break (>= 15 minutes off).
     */
    fun onScreenOn(nowWallMs: Long) {
        ensureDayRollover(nowWallMs)
        if (!isScreenOn && state.lastScreenOffWallMs > 0L) {
            val offDuration = (nowWallMs - state.lastScreenOffWallMs).coerceAtLeast(0L)
            if (offDuration >= NotchBehaviorConfig.LONG_USE_BREAK_RESET_MS) {
                state = state.copy(continuousScreenOnMs = 0L)
            }
        }
        isScreenOn = true
        lastTickWallMs = nowWallMs
    }

    /**
     * Called when the user unlocks the phone (`ACTION_USER_PRESENT`).
     * Returns a morning or night greeting if within the window and daily/nightly caps allow.
     */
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
     * Advances screen-on accumulators and returns a caring long-use check-in at ~3h and ~4h.
     */
    fun onScreenOnTick(
        nowWallMs: Long,
        isBn: Boolean,
        isFocusOrTimerActive: Boolean = false,
        isBlockScreenVisible: Boolean = false,
    ): TriggeredMessage? {
        ensureDayRollover(nowWallMs)
        if (!isScreenOn) return null

        accumulateScreenOn(nowWallMs)

        if (isFocusOrTimerActive || isBlockScreenVisible) return null
        if (state.longUseAlertsToday >= NotchBehaviorConfig.MAX_LONG_USE_ALERTS_PER_DAY) return null

        val effectiveUsageMs = maxOf(state.continuousScreenOnMs, state.todayTotalScreenOnMs)

        if (state.longUseAlertsToday == 0 && effectiveUsageMs >= state.firstLongUseThresholdMs) {
            val line = pickLine(POOL_LONG_USE_3H, state.recentKeys)
            state = state.copy(
                longUseAlertsToday = 1,
                recentKeys = appendKey(state.recentKeys, line.key),
            )
            return TriggeredMessage(
                id = "long_use_${state.dateKey}_1",
                text = if (isBn) line.bn else line.en,
                mood = NotchGloryMood.CARING,
                category = NotchMessageQueue.Category.LONG_USE,
                priority = NotchMessageQueue.Priority.NORMAL,
            )
        }

        if (state.longUseAlertsToday == 1 && effectiveUsageMs >= state.secondLongUseThresholdMs) {
            val line = pickLine(POOL_LONG_USE_4H, state.recentKeys)
            state = state.copy(
                longUseAlertsToday = 2,
                recentKeys = appendKey(state.recentKeys, line.key),
            )
            return TriggeredMessage(
                id = "long_use_${state.dateKey}_2",
                text = if (isBn) line.bn else line.en,
                mood = NotchGloryMood.WORRIED,
                category = NotchMessageQueue.Category.LONG_USE,
                priority = NotchMessageQueue.Priority.HIGH,
            )
        }

        return null
    }

    private fun accumulateScreenOn(nowWallMs: Long) {
        if (!isScreenOn || lastTickWallMs <= 0L) {
            lastTickWallMs = nowWallMs
            return
        }
        val delta = (nowWallMs - lastTickWallMs).coerceIn(0L, 60_000L)
        lastTickWallMs = nowWallMs
        if (delta > 0L) {
            state = state.copy(
                continuousScreenOnMs = state.continuousScreenOnMs + delta,
                todayTotalScreenOnMs = state.todayTotalScreenOnMs + delta,
            )
        }
    }

    private fun ensureDayRollover(nowWallMs: Long) {
        val today = dateKeyFor(nowWallMs)
        if (state.dateKey != today) {
            val jitter1 = randomSignedJitterMs()
            val jitter2 = randomSignedJitterMs()
            state = state.copy(
                dateKey = today,
                todayTotalScreenOnMs = 0L,
                longUseAlertsToday = 0,
                firstLongUseThresholdMs = NotchBehaviorConfig.LONG_USE_FIRST_BASE_MS + jitter1,
                secondLongUseThresholdMs = NotchBehaviorConfig.LONG_USE_SECOND_BASE_MS + jitter2,
            )
        }
    }

    private fun randomSignedJitterMs(): Long {
        val max = NotchBehaviorConfig.LONG_USE_JITTER_MS.toInt().coerceAtLeast(1)
        return (rng.nextInt(max * 2 + 1) - max).toLong()
    }

    private fun dateKeyFor(nowWallMs: Long): String {
        val cal = Calendar.getInstance(zone).apply { timeInMillis = nowWallMs }
        val y = cal.get(Calendar.YEAR)
        val m = cal.get(Calendar.MONTH) + 1
        val d = cal.get(Calendar.DAY_OF_MONTH)
        return "%04d-%02d-%02d".format(y, m, d)
    }

    private fun pickLine(pool: List<MsgLine>, recentKeys: List<String>): MsgLine {
        val recentSet = recentKeys.takeLast(5).toSet()
        val candidates = pool.filter { it.key !in recentSet }.ifEmpty { pool }
        return candidates[abs(rng.nextInt()) % candidates.size]
    }

    private fun appendKey(recent: List<String>, key: String): List<String> =
        (recent + key).takeLast(6)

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

        val POOL_LONG_USE_3H = listOf(
            MsgLine("lu3.1", "Long phone stretch. Put it down a bit?", "অনেকক্ষণ ফোনে আছো, একটু রেখে বিশ্রাম নাও?"),
            MsgLine("lu3.2", "Eyes could use a 5-minute break now.", "চোখটাকে এখন ৫ মিনিট বিশ্রাম দিলে ভালো হয়।"),
            MsgLine("lu3.3", "You've been on your phone a while. Stretch?", "অনেকক্ষণ ফোন চলছে, একটু উঠে হাত-পা ছাড়ো?"),
            MsgLine("lu3.4", "Take a small breather away from the screen.", "স্ক্রিন থেকে একটু দূরে গিয়ে শ্বাস নাও।"),
        )

        val POOL_LONG_USE_4H = listOf(
            MsgLine("lu4.1", "4 hours on screen. Please rest your eyes.", "প্রায় ৪ ঘণ্টা স্ক্রিনে আছো। একটু চোখকে বিশ্রাম দাও।"),
            MsgLine("lu4.2", "Hey, put the phone down for a bit. Take care.", "শোনো, ফোনটা একটু রাখো। নিজের যত্ন নাও।"),
            MsgLine("lu4.3", "Long screen day. Step away for a few minutes?", "আজ অনেকক্ষণ ফোন হলো। কিছুক্ষণ দূরে থাকবে?"),
            MsgLine("lu4.4", "Your eyes deserve a real break right now.", "তোমার চোখের এখন সত্যিই একটু বিশ্রাম দরকার।"),
        )
    }
}
