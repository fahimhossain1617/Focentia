package com.focentia.app.notch

import java.util.Calendar
import java.util.Random
import java.util.TimeZone
import kotlin.math.abs

/**
 * Pure Kotlin idle side-text conversation engine for Glory in the Focentia Notch.
 *
 * Behavior:
 * - When the user is NOT in a tracked social app, NOT in a blocking focus session/timer,
 *   and no other message is showing:
 *   - First line appears ~1 minute (`SIDE_TEXT_FIRST_DELAY_MS`) after idle begins.
 *   - Subsequent lines appear every 2-3 minutes (random in `SIDE_TEXT_MIN_INTERVAL_MS..SIDE_TEXT_MAX_INTERVAL_MS`,
 *     never later than 3 minutes).
 * - Lines are short (2-8 words), friendly, in English and native Bangladeshi Bangla ("তুমি").
 * - Includes 100+ lines across Motivation, Study, Task check-ins (real Focentia tasks),
 *   Caring check-ins, Light humor, and Time-of-day lines.
 * - Maintains a per-day used-lines history so no line repeats in the same day, and never repeats
 *   the immediate previous line. Reshuffles fresh on midnight/date rollover.
 */
class NotchSideTextEngine(
    private val zone: TimeZone = TimeZone.getDefault(),
    private val rng: Random = Random(),
) {

    enum class Group {
        MOTIVATION,
        STUDY,
        TASK_PENDING,
        TASK_ALL_DONE,
        TASK_NONE,
        CARING,
        HUMOR,
        TIME_MORNING,
        TIME_AFTERNOON,
        TIME_EVENING,
        TIME_LATE_NIGHT,
    }

    data class SideLine(
        val key: String,
        val group: Group,
        val en: String,
        val bn: String,
        val mood: NotchGloryMood = NotchGloryMood.HAPPY,
    )

    data class PersistedState(
        val dateKey: String = "",
        val usedKeysToday: List<String> = emptyList(),
        val lastKey: String = "",
    )

    data class SideTextResult(
        val key: String,
        val text: String,
        val mood: NotchGloryMood,
        val group: Group,
    )

    private var state = PersistedState()
    private var nextDueWallMs: Long = 0L
    private var hasShownInCurrentIdleStreak: Boolean = false

    fun exportState(): PersistedState = state

    fun importState(saved: PersistedState) {
        state = saved
    }

    fun nextDueAtWallMs(): Long = nextDueWallMs

    /**
     * Resets the idle countdown (e.g. when entering a social app, starting focus timer,
     * showing a block screen, or turning screen off).
     */
    fun resetIdleCountdown() {
        nextDueWallMs = 0L
        hasShownInCurrentIdleStreak = false
    }

    /**
     * Evaluates whether an idle side-text line should be shown at `nowWallMs`.
     * Returns null if not idle, blocked by focus/social/active message, or before due time.
     */
    fun tick(
        nowWallMs: Long,
        isScreenOn: Boolean,
        isInSocialApp: Boolean,
        isFocusOrTimerActive: Boolean,
        isBlockScreenVisible: Boolean,
        hasActiveOrPendingMessage: Boolean,
        notchTipsEnabled: Boolean,
        tasksToday: List<NotchTaskItem>,
        isBn: Boolean,
    ): SideTextResult? {
        ensureDayRollover(nowWallMs)

        if (!notchTipsEnabled || !isScreenOn || isInSocialApp || isFocusOrTimerActive || isBlockScreenVisible) {
            resetIdleCountdown()
            return null
        }

        if (hasActiveOrPendingMessage) {
            // Do not fire while another message is showing; keep streak alive and wait until clear
            return null
        }

        if (nextDueWallMs <= 0L) {
            nextDueWallMs = nowWallMs + NotchBehaviorConfig.SIDE_TEXT_FIRST_DELAY_MS
            return null
        }

        // Handle clock jumps gracefully: never wait more than MAX_INTERVAL
        if (nextDueWallMs - nowWallMs > NotchBehaviorConfig.SIDE_TEXT_MAX_INTERVAL_MS) {
            nextDueWallMs = nowWallMs + NotchBehaviorConfig.SIDE_TEXT_FIRST_DELAY_MS
            return null
        }

        if (nowWallMs < nextDueWallMs) {
            return null
        }

        val picked = pickLine(nowWallMs, tasksToday, isBn)
        hasShownInCurrentIdleStreak = true
        nextDueWallMs = nowWallMs + nextIntervalMs()
        return picked
    }

    fun nextIntervalMs(): Long {
        val minMs = NotchBehaviorConfig.SIDE_TEXT_MIN_INTERVAL_MS
        val maxMs = NotchBehaviorConfig.SIDE_TEXT_MAX_INTERVAL_MS
        val span = (maxMs - minMs).toInt().coerceAtLeast(1)
        return minMs + rng.nextInt(span + 1).toLong()
    }

    /**
     * Picks one context-aware, non-repeating line for today.
     * Exposed internally for deterministic unit testing.
     */
    internal fun pickLine(
        nowWallMs: Long,
        tasksToday: List<NotchTaskItem>,
        isBn: Boolean,
    ): SideTextResult {
        ensureDayRollover(nowWallMs)

        val cal = Calendar.getInstance(zone).apply { timeInMillis = nowWallMs }
        val hour = cal.get(Calendar.HOUR_OF_DAY)

        val pendingTasks = tasksToday.filter { !it.completed }
        val completedCount = tasksToday.count { it.completed }
        val totalCount = tasksToday.size

        val timeGroup = when (hour) {
            in 5..11 -> Group.TIME_MORNING
            in 12..16 -> Group.TIME_AFTERNOON
            in 17..21 -> Group.TIME_EVENING
            else -> Group.TIME_LATE_NIGHT
        }

        val taskGroup = when {
            pendingTasks.isNotEmpty() -> Group.TASK_PENDING
            totalCount > 0 && completedCount == totalCount -> Group.TASK_ALL_DONE
            else -> Group.TASK_NONE
        }

        val weightedGroups = listOf(
            Group.MOTIVATION to 22,
            Group.STUDY to 20,
            taskGroup to 22,
            Group.CARING to 18,
            Group.HUMOR to 12,
            timeGroup to 18,
        )

        val usedSet = state.usedKeysToday.toSet()

        // Try weighted group selection among groups that still have unused lines today
        val availableGroups = weightedGroups.filter { (grp, _) ->
            poolForGroup(grp).any { it.key !in usedSet && it.key != state.lastKey }
        }

        val chosenLine: SideLine = if (availableGroups.isNotEmpty()) {
            val totalWeight = availableGroups.sumOf { it.second }.coerceAtLeast(1)
            var roll = rng.nextInt(totalWeight)
            var chosenGroup = availableGroups.first().first
            for ((grp, w) in availableGroups) {
                roll -= w
                if (roll < 0) {
                    chosenGroup = grp
                    break
                }
            }
            val pool = poolForGroup(chosenGroup).filter { it.key !in usedSet && it.key != state.lastKey }
            pool[rng.nextInt(pool.size)]
        } else {
            // All eligible lines used today: reshuffle across all eligible groups except immediate lastKey
            val eligibleGroups = setOf(
                Group.MOTIVATION,
                Group.STUDY,
                taskGroup,
                Group.CARING,
                Group.HUMOR,
                timeGroup,
            )
            val fallbackPool = ALL_LINES
                .filter { it.group in eligibleGroups && it.key != state.lastKey }
                .ifEmpty { ALL_LINES }
            state = state.copy(usedKeysToday = emptyList())
            fallbackPool[rng.nextInt(fallbackPool.size)]
        }

        state = state.copy(
            usedKeysToday = (state.usedKeysToday + chosenLine.key).distinct(),
            lastKey = chosenLine.key,
        )

        val formatted = formatLine(chosenLine, pendingTasks, isBn)
        return SideTextResult(
            key = chosenLine.key,
            text = formatted,
            mood = chosenLine.mood,
            group = chosenLine.group,
        )
    }

    private fun formatLine(
        line: SideLine,
        pendingTasks: List<NotchTaskItem>,
        isBn: Boolean,
    ): String {
        var text = if (isBn) line.bn else line.en
        if (text.contains("{n}")) {
            val count = pendingTasks.size
            val countStr = if (isBn) NotchTimerMath.toBanglaDigits(count.toString()) else count.toString()
            text = text.replace("{n}", countStr)
            if (!isBn && count == 1) {
                text = text.replace("tasks left", "task left")
            }
        }
        if (text.contains("{task}")) {
            val picked = if (pendingTasks.isNotEmpty()) {
                pendingTasks[abs(rng.nextInt()) % pendingTasks.size].title
            } else {
                ""
            }
            val shortTitle = NotchSocialMoodEngine.truncateForNotch(picked, maxChars = 16)
            text = text.replace("{task}", shortTitle)
        }
        return text
    }

    private fun ensureDayRollover(nowWallMs: Long) {
        val today = dateKeyFor(nowWallMs)
        if (state.dateKey != today) {
            state = state.copy(
                dateKey = today,
                usedKeysToday = emptyList(),
            )
        }
    }

    private fun dateKeyFor(nowWallMs: Long): String {
        val cal = Calendar.getInstance(zone).apply { timeInMillis = nowWallMs }
        return "%04d-%02d-%02d".format(
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH),
        )
    }

    private fun poolForGroup(group: Group): List<SideLine> =
        LINES_BY_GROUP[group] ?: ALL_LINES

    companion object {
        val ALL_LINES: List<SideLine> = listOf(
            // -----------------------------------------------------------------
            // a. Motivation & focus (18 lines)
            // -----------------------------------------------------------------
            SideLine("mot.1", Group.MOTIVATION, "Keep going", "এগিয়ে যাও", NotchGloryMood.ENCOURAGING),
            SideLine("mot.2", Group.MOTIVATION, "Stay focused", "মন ধরে রাখো", NotchGloryMood.ENCOURAGING),
            SideLine("mot.3", Group.MOTIVATION, "You are doing great", "বেশ ভালো করছো তুমি", NotchGloryMood.PROUD),
            SideLine("mot.4", Group.MOTIVATION, "One more small step", "আর একটা ছোট পদক্ষেপ", NotchGloryMood.ENCOURAGING),
            SideLine("mot.5", Group.MOTIVATION, "Small steps build big wins", "ছোট চেষ্টাতেই বড় জয়", NotchGloryMood.HAPPY),
            SideLine("mot.6", Group.MOTIVATION, "You got this", "তুমি পারবেই", NotchGloryMood.PROUD),
            SideLine("mot.7", Group.MOTIVATION, "Calm mind, steady work", "শান্ত মনে কাজ করো", NotchGloryMood.HAPPY),
            SideLine("mot.8", Group.MOTIVATION, "Start now, adjust later", "এখন শুরু করো তো", NotchGloryMood.ENCOURAGING),
            SideLine("mot.9", Group.MOTIVATION, "Protect this quiet hour", "এই সময়টা কাজে লাগাও", NotchGloryMood.ENCOURAGING),
            SideLine("mot.10", Group.MOTIVATION, "Focus beats rushing", "তাড়াহুড়োর চেয়ে মনোযোগ ভালো", NotchGloryMood.CARING),
            SideLine("mot.11", Group.MOTIVATION, "Just five focused minutes", "মাত্র পাঁচ মিনিট মন দাও", NotchGloryMood.ENCOURAGING),
            SideLine("mot.12", Group.MOTIVATION, "Keep the streak alive", "ধারাবাহিকতা ধরে রাখো", NotchGloryMood.HAPPY),
            SideLine("mot.13", Group.MOTIVATION, "Progress over perfection", "নিখুঁত নয়, এগিয়ে যাও", NotchGloryMood.CARING),
            SideLine("mot.14", Group.MOTIVATION, "Finish what you started", "শুরু করা কাজটা শেষ করো", NotchGloryMood.ENCOURAGING),
            SideLine("mot.15", Group.MOTIVATION, "Do your future self proud", "নিজেকে গর্বিত করো আজ", NotchGloryMood.PROUD),
            SideLine("mot.16", Group.MOTIVATION, "One thing at a time", "একটা একটা করে করো", NotchGloryMood.CARING),
            SideLine("mot.17", Group.MOTIVATION, "Stay locked in", "মনোযোগটা ধরে রাখো", NotchGloryMood.ENCOURAGING),
            SideLine("mot.18", Group.MOTIVATION, "Every minute counts today", "প্রতিটা মিনিট আজ মূল্যবান", NotchGloryMood.HAPPY),

            // -----------------------------------------------------------------
            // b. Study encouragement (16 lines)
            // -----------------------------------------------------------------
            SideLine("std.1", Group.STUDY, "Time to open your book", "বইটা খোলার সময় হলো", NotchGloryMood.ENCOURAGING),
            SideLine("std.2", Group.STUDY, "Ten minutes of study?", "দশ মিনিট পড়বে এখন?", NotchGloryMood.CURIOUS),
            SideLine("std.3", Group.STUDY, "Revise one topic now", "একটা টপিক রিভিশন দাও", NotchGloryMood.ENCOURAGING),
            SideLine("std.4", Group.STUDY, "Read two pages right now", "দুই পাতা পড়ে ফেলো তো", NotchGloryMood.HAPPY),
            SideLine("std.5", Group.STUDY, "Quick notes review?", "নোটগুলো একটু চোখ বোলো?", NotchGloryMood.CURIOUS),
            SideLine("std.6", Group.STUDY, "Phone down, book open", "ফোন রেখে বই খোলো", NotchGloryMood.CARING),
            SideLine("std.7", Group.STUDY, "One chapter closer today", "আজ আরেকটু এগিয়ে যাও", NotchGloryMood.ENCOURAGING),
            SideLine("std.8", Group.STUDY, "Solve two practice problems", "দুটো অঙ্ক বা প্রশ্ন করো", NotchGloryMood.ENCOURAGING),
            SideLine("std.9", Group.STUDY, "Just open page one", "প্রথম পাতাটা খুলে বসো", NotchGloryMood.HAPPY),
            SideLine("std.10", Group.STUDY, "Quiet desk, sharp brain", "টেবিলে বসো, মন বসবে", NotchGloryMood.HAPPY),
            SideLine("std.11", Group.STUDY, "Test yourself on one topic", "নিজেকে একটু যাচাই করো", NotchGloryMood.CURIOUS),
            SideLine("std.12", Group.STUDY, "Short study sprint now?", "ছোট্ট একটা স্টাডি সেশন?", NotchGloryMood.ENCOURAGING),
            SideLine("std.13", Group.STUDY, "Write down what you learned", "যা পড়লে তা লিখে রাখো", NotchGloryMood.CARING),
            SideLine("std.14", Group.STUDY, "Learn something new today", "আজ নতুন কিছু শিখে নাও", NotchGloryMood.HAPPY),
            SideLine("std.15", Group.STUDY, "Hard topic first, easy later", "কঠিনটা আগে সেরে ফেলো", NotchGloryMood.ENCOURAGING),
            SideLine("std.16", Group.STUDY, "Make today's study count", "আজকের পড়াটা কাজে লাগুক", NotchGloryMood.PROUD),

            // -----------------------------------------------------------------
            // c1. Task check-ins — pending tasks exist (10 lines)
            // -----------------------------------------------------------------
            SideLine("tp.1", Group.TASK_PENDING, "Did you finish today's tasks?", "আজকের কাজগুলো শেষ হয়েছে?", NotchGloryMood.CURIOUS),
            SideLine("tp.2", Group.TASK_PENDING, "{n} tasks left today", "আজ {n}টা কাজ বাকি", NotchGloryMood.CARING),
            SideLine("tp.3", Group.TASK_PENDING, "Next up: {task}", "এখন পালা: {task}", NotchGloryMood.ENCOURAGING),
            SideLine("tp.4", Group.TASK_PENDING, "Start {task} for 5 mins?", "{task} ৫ মিনিট করবে?", NotchGloryMood.CURIOUS),
            SideLine("tp.5", Group.TASK_PENDING, "Finish {task} now", "{task} এখনই সেরে ফেলো", NotchGloryMood.ENCOURAGING),
            SideLine("tp.6", Group.TASK_PENDING, "{n} tasks waiting for you", "তোমার {n}টা কাজ বাকি আছে", NotchGloryMood.CARING),
            SideLine("tp.7", Group.TASK_PENDING, "Ready for {task}?", "{task} শুরু করবে এখন?", NotchGloryMood.CURIOUS),
            SideLine("tp.8", Group.TASK_PENDING, "Tick off one task now", "একটা কাজ শেষ করে ফেলো", NotchGloryMood.ENCOURAGING),
            SideLine("tp.9", Group.TASK_PENDING, "Quick win: {task}", "সহজ শুরু: {task}", NotchGloryMood.HAPPY),
            SideLine("tp.10", Group.TASK_PENDING, "Still {n} tasks to go", "এখনো {n}টা কাজ বাকি", NotchGloryMood.CARING),

            // -----------------------------------------------------------------
            // c2. Task check-ins — all tasks done (6 lines)
            // -----------------------------------------------------------------
            SideLine("td.1", Group.TASK_ALL_DONE, "All tasks done, nice work", "সব কাজ শেষ, দারুণ!", NotchGloryMood.PROUD),
            SideLine("td.2", Group.TASK_ALL_DONE, "Today's list is all clear", "আজকের সব কাজ সম্পন্ন", NotchGloryMood.HAPPY),
            SideLine("td.3", Group.TASK_ALL_DONE, "Every task finished today!", "আজকের পুরো তালিকা শেষ!", NotchGloryMood.PROUD),
            SideLine("td.4", Group.TASK_ALL_DONE, "Clean sweep on tasks today", "সব কাজ সুন্দর করে শেষ!", NotchGloryMood.HAPPY),
            SideLine("td.5", Group.TASK_ALL_DONE, "Zero tasks left, proud of you", "কোনো কাজ বাকি নেই, সাবাস!", NotchGloryMood.PROUD),
            SideLine("td.6", Group.TASK_ALL_DONE, "You cleared today's goals", "আজকের লক্ষ্য পূরণ হয়েছে", NotchGloryMood.HAPPY),

            // -----------------------------------------------------------------
            // c3. Task check-ins — no tasks planned (6 lines)
            // -----------------------------------------------------------------
            SideLine("tn.1", Group.TASK_NONE, "Plan something for today?", "আজকের জন্য কিছু প্ল্যান করবে?", NotchGloryMood.CURIOUS),
            SideLine("tn.2", Group.TASK_NONE, "Add one task for today?", "আজ একটা কাজ যোগ করবে?", NotchGloryMood.CURIOUS),
            SideLine("tn.3", Group.TASK_NONE, "Pick one goal for today", "আজকের একটা লক্ষ্য ঠিক করো", NotchGloryMood.ENCOURAGING),
            SideLine("tn.4", Group.TASK_NONE, "Got a plan for today?", "আজকের কোনো প্ল্যান আছে?", NotchGloryMood.CURIOUS),
            SideLine("tn.5", Group.TASK_NONE, "Set one small goal today", "ছোট্ট একটা টার্গেট সেট করো", NotchGloryMood.HAPPY),
            SideLine("tn.6", Group.TASK_NONE, "What's the main goal today?", "আজ সবচেয়ে জরুরি কাজ কী?", NotchGloryMood.CURIOUS),

            // -----------------------------------------------------------------
            // d. Caring check-ins (16 lines)
            // -----------------------------------------------------------------
            SideLine("car.1", Group.CARING, "How is your day going?", "আজকের দিনটা কেমন কাটছে?", NotchGloryMood.CARING),
            SideLine("car.2", Group.CARING, "Drink a sip of water", "একটু পানি খেয়ে নাও", NotchGloryMood.DRINKING),
            SideLine("car.3", Group.CARING, "Sit straight, relax shoulders", "সোজা হয়ে বসো, কাঁধ ছাড়ো", NotchGloryMood.CARING),
            SideLine("car.4", Group.CARING, "Rest your eyes 10 seconds", "চোখটা ১০ সেকেন্ড বিশ্রাম দাও", NotchGloryMood.CARING),
            SideLine("car.5", Group.CARING, "Take a short walk", "একটু হেঁটে আসো না", NotchGloryMood.CARING),
            SideLine("car.6", Group.CARING, "Take one deep breath", "লম্বা একটা শ্বাস নাও", NotchGloryMood.CARING),
            SideLine("car.7", Group.CARING, "Stretch your neck gently", "ঘাড়টা একটু হালকা নাড়াও", NotchGloryMood.CARING),
            SideLine("car.8", Group.CARING, "Doing okay right now?", "সব ঠিকঠাক চলছে তো?", NotchGloryMood.CURIOUS),
            SideLine("car.9", Group.CARING, "Look away from the screen", "স্ক্রিন থেকে চোখ সরাও একটু", NotchGloryMood.CARING),
            SideLine("car.10", Group.CARING, "Unclench your jaw, relax", "চোয়াল হালকা করো, রিল্যাক্স", NotchGloryMood.CARING),
            SideLine("car.11", Group.CARING, "Stand up and stretch", "একটু দাঁড়িয়ে হাত-পা ছাড়ো", NotchGloryMood.CARING),
            SideLine("car.12", Group.CARING, "Check your posture now", "বসার ভঙ্গিটা ঠিক করো তো", NotchGloryMood.CARING),
            SideLine("car.13", Group.CARING, "How is your energy today?", "আজ শরীর-মন কেমন লাগছে?", NotchGloryMood.CURIOUS),
            SideLine("car.14", Group.CARING, "Take care of yourself", "নিজের একটু যত্ন নিও", NotchGloryMood.CARING),
            SideLine("car.15", Group.CARING, "Blink your eyes slowly", "চোখ দুটো ধীরে পিটপিট করো", NotchGloryMood.CARING),
            SideLine("car.16", Group.CARING, "Grab your water bottle", "পানির বোতলটা হাতে নাও", NotchGloryMood.DRINKING),

            // -----------------------------------------------------------------
            // e. Light, friendly, respectful humor (14 lines)
            // -----------------------------------------------------------------
            SideLine("hum.1", Group.HUMOR, "Still friends with your book?", "বইয়ের সাথে ভাব আছে তো?", NotchGloryMood.PLAYFUL),
            SideLine("hum.2", Group.HUMOR, "No peeking at reels yet!", "রিলসে উঁকি দিও না কিন্তু!", NotchGloryMood.WINK),
            SideLine("hum.3", Group.HUMOR, "Brain battery check: charged?", "মাথার ব্যাটারি চার্জ আছে তো?", NotchGloryMood.PLAYFUL),
            SideLine("hum.4", Group.HUMOR, "I am watching... kindly", "আমি কিন্তু দেখছি... আদর করে!", NotchGloryMood.WINK),
            SideLine("hum.5", Group.HUMOR, "Plot twist: you actually focus", "টুইস্ট: তুমি আসলেই মন দিলে!", NotchGloryMood.PLAYFUL),
            SideLine("hum.6", Group.HUMOR, "Your desk misses you", "পড়ার টেবিলটা তোমাকে খুঁজছে", NotchGloryMood.PLAYFUL),
            SideLine("hum.7", Group.HUMOR, "Scrolling won't pass the exam", "স্ক্রল করলে তো পড়া হবে না", NotchGloryMood.WINK),
            SideLine("hum.8", Group.HUMOR, "Tiny orb, big expectations", "ছোট্ট আমি, আশা কিন্তু বড়!", NotchGloryMood.PLAYFUL),
            SideLine("hum.9", Group.HUMOR, "Pretend I am your study buddy", "ধরো আমি তোমার স্টাডি পার্টনার", NotchGloryMood.HAPPY),
            SideLine("hum.10", Group.HUMOR, "Break time is not nap time", "বিরতি মানেই কিন্তু ঘুম নয়!", NotchGloryMood.WINK),
            SideLine("hum.11", Group.HUMOR, "Don't ghost your to-do list", "টু-ডু লিস্টটাকে ভুলে যেও না", NotchGloryMood.PLAYFUL),
            SideLine("hum.12", Group.HUMOR, "Certified distraction guard here", "আমি কিন্তু ডিস্ট্র্যাকশন গার্ড!", NotchGloryMood.PROUD),
            SideLine("hum.13", Group.HUMOR, "Coffee or water? Pick water", "চা নাকি পানি? পানিই ভালো", NotchGloryMood.DRINKING),
            SideLine("hum.14", Group.HUMOR, "High five for showing up", "চেষ্টা করার জন্য হাই-ফাইভ!", NotchGloryMood.HAPPY),

            // -----------------------------------------------------------------
            // f1. Time-of-day: Morning 05:00-11:59 (6 lines)
            // -----------------------------------------------------------------
            SideLine("tm.1", Group.TIME_MORNING, "Fresh morning, fresh start", "সকালের মন, নতুন শুরু", NotchGloryMood.HAPPY_AWAKE),
            SideLine("tm.2", Group.TIME_MORNING, "Win the morning first", "সকালটা ভালোভাবে কাজে লাগাও", NotchGloryMood.ENCOURAGING),
            SideLine("tm.3", Group.TIME_MORNING, "Morning focus hits different", "সকালের পড়াটা দারুণ কাজে দেয়", NotchGloryMood.HAPPY_AWAKE),
            SideLine("tm.4", Group.TIME_MORNING, "Did you have breakfast?", "সকালের নাস্তা করেছো তো?", NotchGloryMood.CARING),
            SideLine("tm.5", Group.TIME_MORNING, "Start slow, stay steady", "ধীরে শুরু করো, স্থির থাকো", NotchGloryMood.HAPPY),
            SideLine("tm.6", Group.TIME_MORNING, "Good morning energy today", "সকালের দারুণ এনার্জি আজ", NotchGloryMood.HAPPY_AWAKE),

            // -----------------------------------------------------------------
            // f2. Time-of-day: Afternoon 12:00-16:59 (6 lines)
            // -----------------------------------------------------------------
            SideLine("ta.1", Group.TIME_AFTERNOON, "Afternoon slump? Drink water", "দুপুরের অলসতা? পানি খাও", NotchGloryMood.DRINKING),
            SideLine("ta.2", Group.TIME_AFTERNOON, "Keep the afternoon steady", "দুপুরটাও কাজে লাগাও", NotchGloryMood.ENCOURAGING),
            SideLine("ta.3", Group.TIME_AFTERNOON, "Did you have lunch?", "দুপুরের খাবার খেয়েছো তো?", NotchGloryMood.CARING),
            SideLine("ta.4", Group.TIME_AFTERNOON, "One quick afternoon sprint", "দুপুরে ছোট্ট একটা সেশন করো", NotchGloryMood.ENCOURAGING),
            SideLine("ta.5", Group.TIME_AFTERNOON, "Half day left, plenty of time", "এখনো অনেক সময় বাকি আছে", NotchGloryMood.HAPPY),
            SideLine("ta.6", Group.TIME_AFTERNOON, "Stay sharp this afternoon", "বিকেলের আগে একটু কাজ সারো", NotchGloryMood.ENCOURAGING),

            // -----------------------------------------------------------------
            // f3. Time-of-day: Evening 17:00-21:59 (6 lines)
            // -----------------------------------------------------------------
            SideLine("te.1", Group.TIME_EVENING, "Calm evening study session?", "সন্ধ্যায় শান্ত হয়ে পড়বে?", NotchGloryMood.ENCOURAGING),
            SideLine("te.2", Group.TIME_EVENING, "Wrap up one task tonight", "সন্ধ্যায় একটা কাজ শেষ করো", NotchGloryMood.ENCOURAGING),
            SideLine("te.3", Group.TIME_EVENING, "Evening revision works wonders", "সন্ধ্যার রিভিশন দারুণ কাজে দেয়", NotchGloryMood.HAPPY),
            SideLine("te.4", Group.TIME_EVENING, "Slow down and finish strong", "শান্তভাবে দিনের কাজ গোছাও", NotchGloryMood.CARING),
            SideLine("te.5", Group.TIME_EVENING, "Good evening, how are you?", "শুভ সন্ধ্যা, কেমন আছো?", NotchGloryMood.HAPPY),
            SideLine("te.6", Group.TIME_EVENING, "Finish one topic before dinner", "রাতের খাবারের আগে একটু পড়ো", NotchGloryMood.ENCOURAGING),

            // -----------------------------------------------------------------
            // f4. Time-of-day: Late Night 22:00-04:59 (6 lines)
            // -----------------------------------------------------------------
            SideLine("tnl.1", Group.TIME_LATE_NIGHT, "Getting late, wrap up soon", "রাত বাড়ছে, এবার গুটিয়ে নাও", NotchGloryMood.SLEEPY),
            SideLine("tnl.2", Group.TIME_LATE_NIGHT, "Don't stay up too late", "বেশি রাত জেগো না কিন্তু", NotchGloryMood.CARING),
            SideLine("tnl.3", Group.TIME_LATE_NIGHT, "Sleep helps memory stick", "ভালো ঘুম পড়া মনে রাখে", NotchGloryMood.SLEEPY),
            SideLine("tnl.4", Group.TIME_LATE_NIGHT, "Rest your eyes tonight", "চোখকে এবার বিশ্রাম দাও", NotchGloryMood.SLEEPY),
            SideLine("tnl.5", Group.TIME_LATE_NIGHT, "Finish up and get rest", "কাজ শেষ করে ঘুমিয়ে পড়ো", NotchGloryMood.CARING),
            SideLine("tnl.6", Group.TIME_LATE_NIGHT, "Tomorrow needs you fresh", "কালকের জন্য সতেজ থেকো", NotchGloryMood.SLEEPY),
        )

        private val LINES_BY_GROUP: Map<Group, List<SideLine>> = ALL_LINES.groupBy { it.group }
    }
}
