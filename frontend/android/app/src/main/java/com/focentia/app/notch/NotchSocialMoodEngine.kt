package com.focentia.app.notch

import com.focentia.app.usage.SocialPlatformRegistry
import java.util.Calendar
import java.util.Random
import java.util.TimeZone
import kotlin.math.abs

/**
 * Pure Kotlin Social Usage Mood, Break Milestone, Water Reminder, and Idle Tip engine
 * for Focentia Notch. Mirrors `glorySocialMood.ts` with zero Android framework dependencies
 * so every rule, threshold, and anti-repetition invariant is JVM unit-tested.
 */
object NotchSocialMoodEngine {

    // Session duration mood thresholds (minutes)
    const val SESSION_WORRIED_MIN = 5
    const val SESSION_SAD_MIN = 15
    const val SESSION_STERN_MIN = 30
    const val SESSION_CUTE_ANGRY_MIN = 60

    // Daily total opens mood thresholds
    const val OPENS_SIDE_EYE = 15
    const val OPENS_ANNOYED = 25
    const val OPENS_CUTE_ANGRY = 40

    // Continuous session break milestones (minutes), then every +30m after 120m
    val SESSION_BREAK_MILESTONES_MIN: List<Int> = listOf(5, 15, 30, 45, 60, 90, 120)
    const val SESSION_BREAK_REPEAT_AFTER_120_MIN = 30

    // Daily total across ALL social apps (once each per day, persisted across restarts)
    val DAILY_TOTAL_MILESTONES_MIN: List<Int> = listOf(30, 60, 120, 180)

    // Message timing & anti-spam rules (centralized in NotchBehaviorConfig; never < 5s)
    const val SOCIAL_OPEN_BANNER_MS = NotchBehaviorConfig.USAGE_CHIP_DISPLAY_MS
    const val BREAK_MESSAGE_DISPLAY_MS = NotchBehaviorConfig.DEFAULT_MESSAGE_DISPLAY_MS
    const val WATER_INTERVAL_SCREEN_ON_MS = NotchBehaviorConfig.WATER_INTERVAL_MIN_MS
    const val WATER_MIN_GAP_FROM_OTHER_MS = NotchBehaviorConfig.WATER_MIN_GAP_FROM_OTHER_MS
    const val WATER_DISPLAY_MS = NotchBehaviorConfig.DEFAULT_MESSAGE_DISPLAY_MS

    const val IDLE_TIP_MIN_INTERVAL_MS = 5L * 60_000L
    const val IDLE_TIP_MAX_INTERVAL_MS = 10L * 60_000L
    const val IDLE_TIP_MIN_GAP_FROM_OTHER_MS = 3L * 60_000L
    const val IDLE_TIP_DISPLAY_MS = NotchBehaviorConfig.DEFAULT_MESSAGE_DISPLAY_MS
    const val HIGH_SOCIAL_TIP_THRESHOLD_MIN = 45
    const val RECENT_FOCUS_PRAISE_WINDOW_MS = 20L * 60_000L

    const val RECENT_MESSAGE_MEMORY = 5

    enum class MessageType {
        OPEN,
        REOPEN,
        SESSION_BREAK,
        DAILY_TOTAL,
        WATER,
        STUDY_TIP,
        TIME_TIP,
        TASK_TIP,
        HIGH_SOCIAL_TIP,
        PRAISE,
        POSTURE,
        CHECKIN,
        IDLE,
    }

    data class MoodState(
        val lastMood: NotchGloryMood? = null,
        val recentMessageKeys: List<String> = emptyList(),
        val lastTaskTipId: Long = 0L,
        val rotationCursor: Int = 0,
    )

    data class Evaluation(
        val mood: NotchGloryMood,
        val message: String?,
        val messageKey: String?,
        val displayDurationMs: Long,
        val nextState: MoodState,
    )

    data class MsgEntry(val key: String, val en: String, val bn: String)

    // -------------------------------------------------------------------------
    // Bilingual Message Pools (~35-45 chars, caring elder-brother Glory tone)
    // Native Bangladeshi Bangla ("তুমি"), simple English, >=6 variants each.
    // -------------------------------------------------------------------------

    val POOL_STUDY_MORNING = listOf(
        MsgEntry("study.m1", "Ready to study today?", "আজ পড়তে বসেছ?"),
        MsgEntry("study.m2", "Fresh morning. Open one book?", "সকালের শান্ত মন, বইটা খোলো?"),
        MsgEntry("study.m3", "Start the day with one win.", "দিনের শুরুটা একটা ছোট জয়ে করো।"),
        MsgEntry("study.m4", "Phone down, book open?", "ফোনটা রেখে বইটা খোলো?"),
        MsgEntry("study.m5", "Ten focused minutes right now?", "এখন দশ মিনিট মন দিয়ে পড়বে?"),
        MsgEntry("study.m6", "Just open page one.", "শুধু প্রথম পাতাটা খুলে বসো।"),
        MsgEntry("study.m7", "Small steps add up.", "অল্প অল্প করেই বড় কাজ হয়।"),
    )

    val POOL_STUDY_AFTERNOON = listOf(
        MsgEntry("study.a1", "One chapter closer today.", "আজ আরেকটা অধ্যায় এগোও।"),
        MsgEntry("study.a2", "Quick study sprint now?", "এখন একটা ছোট স্টাডি স্প্রিন্ট?"),
        MsgEntry("study.a3", "Phone down, book open?", "ফোনটা রেখে বইটা খোলো?"),
        MsgEntry("study.a4", "Quiet desk, sharp mind.", "শান্ত মনে পড়তে বসো তো।"),
        MsgEntry("study.a5", "Small steps add up.", "অল্প অল্প করেই বড় কাজ হয়।"),
        MsgEntry("study.a6", "Your future self will thank you.", "আজকের পড়াটাই কাল কাজে দেবে।"),
        MsgEntry("study.a7", "Ten focused minutes right now?", "এখন দশ মিনিট মন দিয়ে পড়বে?"),
    )

    val POOL_STUDY_EVENING = listOf(
        MsgEntry("study.e1", "Good evening. Quick review?", "সন্ধ্যায় একটু রিভিশন দেবে?"),
        MsgEntry("study.e2", "Finish one topic before rest.", "ঘুমানোর আগে একটা টপিক শেষ করো।"),
        MsgEntry("study.e3", "Phone down, book open?", "ফোনটা রেখে বইটা খোলো?"),
        MsgEntry("study.e4", "Wrap up today's study strong.", "আজকের পড়াটা সুন্দর করে শেষ করো।"),
        MsgEntry("study.e5", "Small steps add up.", "অল্প অল্প করেই বড় কাজ হয়।"),
        MsgEntry("study.e6", "One calm session tonight?", "রাতে একটা শান্ত সেশন করবে?"),
        MsgEntry("study.e7", "Your future self will thank you.", "আজকের পড়াটাই কাল কাজে দেবে।"),
    )

    val POOL_TIME = listOf(
        MsgEntry("time.1", "Pick one small task. Start now.", "একটা ছোট কাজ ধরো, এখনই।"),
        MsgEntry("time.2", "One task at a time.", "একটা একটা করে কাজ করো।"),
        MsgEntry("time.3", "Use this hour well.", "এই ঘণ্টাটা কাজে লাগাও।"),
        MsgEntry("time.4", "Protect your next 20 minutes.", "সামনের ২০ মিনিট কাজে দাও।"),
        MsgEntry("time.5", "Done beats perfect today.", "শুরু করাটাই সবচেয়ে বড় কাজ।"),
        MsgEntry("time.6", "Keep your phone away a bit.", "ফোনটা একটু দূরে রেখে দেখো।"),
        MsgEntry("time.7", "What matters most right now?", "এখন সবচেয়ে জরুরি কাজ কোনটা?"),
    )

    val POOL_TASK = listOf(
        MsgEntry("task.1", "Finish this: {task}", "এই কাজটা শেষ করো: {task}"),
        MsgEntry("task.2", "Do {task} now. Then relax.", "{task} করে ফেলো, তারপর বিশ্রাম।"),
        MsgEntry("task.3", "Next up: {task}", "এখন করার পালা: {task}"),
        MsgEntry("task.4", "Start {task} for 5 minutes?", "{task} মাত্র ৫ মিনিট শুরু করো?"),
        MsgEntry("task.5", "Knock out {task} right now.", "{task} এখনই সেরে ফেলো।"),
        MsgEntry("task.6", "Ready for {task}?", "{task} শুরু করবে এখন?"),
    )

    val POOL_HIGH_SOCIAL = listOf(
        MsgEntry("social.1", "Less {app} today?", "আজ {app} একটু কম, কেমন?"),
        MsgEntry("social.2", "Take a breather from {app}.", "{app} থেকে একটু বিরতি নাও।"),
        MsgEntry("social.3", "{app} can wait. Focus now.", "{app} পরে দেখো, এখন কাজে মন দাও।"),
        MsgEntry("social.4", "Skip {app} for an hour?", "এক ঘণ্টা {app} বাদ দেবে?"),
        MsgEntry("social.5", "Save your time from {app}.", "{app}-এ সময় একটু বাঁচাও।"),
        MsgEntry("social.6", "Your day is bigger than {app}.", "তোমার দিনটা {app}-এর চেয়ে বড়।"),
    )

    val POOL_PRAISE = listOf(
        MsgEntry("praise.1", "Great focus session! Proud of you.", "দারুণ ফোকাস করলে! গর্ব হচ্ছে।"),
        MsgEntry("praise.2", "Nice work! You stayed locked in.", "চমৎকার কাজ! মন ধরে রেখেছিলে।"),
        MsgEntry("praise.3", "Well done. Take a short breath.", "সাবাস! এবার একটু শ্বাস নাও।"),
        MsgEntry("praise.4", "Solid effort just now.", "খুব ভালো চেষ্টা ছিল এখন।"),
        MsgEntry("praise.5", "You kept your word. Nice!", "কথা রেখেছো, দারুণ লাগলো!"),
        MsgEntry("praise.6", "That session really counted.", "এই সেশনটা দারুণ কাজে দিলো।"),
    )

    val POOL_WATER = listOf(
        MsgEntry("water.1", "Drink water.", "একটু পানি খাও।"),
        MsgEntry("water.2", "Time for a sip of water.", "এক ঢোক পানি খেয়ে নাও।"),
        MsgEntry("water.3", "Quick water break.", "পানি খাওয়ার সময় হলো।"),
        MsgEntry("water.4", "Stay fresh. Drink some water.", "সতেজ থাকো, একটু পানি খাও।"),
        MsgEntry("water.5", "Have a glass of water now.", "এখন এক গ্লাস পানি খেয়ে নাও।"),
        MsgEntry("water.6", "Don't forget water.", "পানি খেতে ভুলো না কিন্তু।"),
        MsgEntry("water.7", "Hydrate a bit. Grab your bottle.", "গলা ভিজিয়ে নাও, পানির বোতলটা হাতে নাও।"),
        MsgEntry("water.8", "A sip of water keeps focus sharp.", "একটু পানি খেলে মনটাও সতেজ থাকে।"),
    )

    val POOL_CHECKIN = listOf(
        MsgEntry("checkin.1", "How is your day going so far?", "আজকের দিনটা কেমন কাটছে তোমার?"),
        MsgEntry("checkin.2", "Checking in. Doing okay today?", "খবর নিচ্ছি, সব ঠিকঠাক চলছে তো?"),
        MsgEntry("checkin.3", "Take a calm breath. You got this.", "একটু শান্ত হয়ে শ্বাস নাও, তুমি পারবে।"),
        MsgEntry("checkin.4", "Steady pace beats rushing.", "তাড়াহুড়ো না করে ধীরে সুস্থে এগোও।"),
        MsgEntry("checkin.5", "Glad to be hanging out with you.", "তোমার সাথে থাকতে পেরে ভালো লাগছে।"),
        MsgEntry("checkin.6", "How's your energy right now?", "এখন শরীর-মন কেমন লাগছে তোমার?"),
    )

    val POOL_POSTURE = listOf(
        MsgEntry("posture.1", "Sit straight. Relax shoulders.", "সোজা হয়ে বসো, কাঁধ ছাড়ো।"),
        MsgEntry("posture.2", "Drop your shoulders a bit.", "কাঁধ হালকা করো, সোজা বসো।"),
        MsgEntry("posture.3", "Stretch your neck gently.", "ঘাড়টা একটু হালকা নাড়াও।"),
        MsgEntry("posture.4", "Rest your eyes for 10 seconds.", "চোখটা ১০ সেকেন্ড বিশ্রাম দাও।"),
        MsgEntry("posture.5", "Check your back posture.", "পিঠটা সোজা করে বসো তো।"),
        MsgEntry("posture.6", "Take one slow, deep breath.", "লম্বা করে একটা শ্বাস নাও।"),
    )

    val POOL_BREAK_5M = listOf(
        MsgEntry("b5.1", "{app} 5m now - {today} today", "{app} ৫ মি. এখন - আজ {today}"),
        MsgEntry("b5.2", "5 minutes in. Quick break soon?", "৫ মিনিট হলো। একটু পরে বিরতি?"),
        MsgEntry("b5.3", "5m on {app} ({today} today)", "{app}-এ ৫ মি. (আজ {today})"),
        MsgEntry("b5.4", "5m already. Wrap up soon?", "৫ মিনিট পার, এবার গুটাবে?"),
        MsgEntry("b5.5", "Keep it brief - {today} today", "ছোট রাখো - আজ {today}"),
        MsgEntry("b5.6", "Just checking in. {app} 5m.", "খবর নিচ্ছি, {app}-এ ৫ মিনিট।"),
    )

    val POOL_BREAK_15M = listOf(
        MsgEntry("b15.1", "{app} 15m now - {today} today", "{app} ১৫ মি. এখন - আজ {today}"),
        MsgEntry("b15.2", "15 minutes here. Stretch a bit?", "১৫ মিনিট হলো, একটু উঠবে?"),
        MsgEntry("b15.3", "15m on {app} ({today} today)", "{app}-এ ১৫ মি. (আজ {today})"),
        MsgEntry("b15.4", "15m in. Ready to close {app}?", "১৫ মিনিট হলো, {app} বন্ধ করবে?"),
        MsgEntry("b15.5", "Quarter hour gone. Back to plan?", "১৫ মিনিট পার, প্ল্যানে ফিরবে?"),
        MsgEntry("b15.6", "Time flies - {today} today", "সময় যাচ্ছে - আজ {today}"),
    )

    val POOL_BREAK_30M = listOf(
        MsgEntry("b30.1", "{app} {mins}m now - {today} today", "{app} {mins} মি. এখন - আজ {today}"),
        MsgEntry("b30.2", "{mins} minutes. Time to stop?", "{mins} মিনিট হলো। এবার থামো?"),
        MsgEntry("b30.3", "{mins}m on {app}. Take a break.", "{app}-এ {mins} মি. হলো, বিরতি নাও।"),
        MsgEntry("b30.4", "Focus slipping - {today} today", "মনোযোগ সরছে - আজ {today}"),
        MsgEntry("b30.5", "Enough scrolling for now?", "এখনকার মতো স্ক্রলিং থাক?"),
        MsgEntry("b30.6", "Close {app} and rest eyes?", "{app} বন্ধ করে চোখকে বিশ্রাম দাও?"),
    )

    val POOL_BREAK_60M = listOf(
        MsgEntry("b60.1", "{app} {dur} now - {today} today", "{app} {dur} এখন - আজ {today}"),
        MsgEntry("b60.2", "1 hour. Please take a break.", "১ ঘণ্টা হয়ে গেছে। একটু বিরতি নাও।"),
        MsgEntry("b60.3", "{dur} on {app}! Close it now.", "{app}-এ {dur}! এবার বন্ধ করো।"),
        MsgEntry("b60.4", "Save your day - {today} today", "দিনটা বাঁচাও - আজ {today}"),
        MsgEntry("b60.5", "Long session. Step away now.", "অনেকক্ষণ হলো, এবার একটু থামো।"),
        MsgEntry("b60.6", "I'm serious - time to stop!", "সত্যি বলছি, এবার থামা দরকার!"),
    )

    val POOL_DAILY_TOTAL = listOf(
        MsgEntry("dt.1", "{today} on socials today. Pause?", "আজ সোশ্যালে {today} হলো। একটু থামো?"),
        MsgEntry("dt.2", "Social time hit {today} today.", "আজ সোশ্যাল টাইম {today} ছাড়ালো।"),
        MsgEntry("dt.3", "{today} gone on socials today.", "সোশ্যালে আজ {today} চলে গেছে।"),
        MsgEntry("dt.4", "That's {today} today. Rest eyes.", "আজ {today} হলো, চোখকে বিশ্রাম দাও।"),
        MsgEntry("dt.5", "{today} on apps. Back to goals?", "অ্যাপে {today} হলো, কাজে ফিরবে?"),
        MsgEntry("dt.6", "Big social day: {today} so far.", "আজ অনেক সময় গেলো: {today}।"),
    )

    // -------------------------------------------------------------------------
    // Core Mood Resolution (Pure + Non-Repeating within Tier)
    // -------------------------------------------------------------------------

    fun evaluateMood(
        currentSessionMinutes: Int,
        todayTotalSocialMinutes: Int,
        todayOpens: Int,
        messageType: MessageType,
        prevState: MoodState = MoodState(),
    ): Pair<NotchGloryMood, MoodState> {
        val sessMin = currentSessionMinutes.coerceAtLeast(0)
        val opens = todayOpens.coerceAtLeast(0)

        val pool: List<NotchGloryMood> = when (messageType) {
            MessageType.WATER -> listOf(NotchGloryMood.DRINKING)
            MessageType.PRAISE -> listOf(NotchGloryMood.PROUD, NotchGloryMood.HAPPY)
            MessageType.STUDY_TIP,
            MessageType.TIME_TIP,
            MessageType.TASK_TIP,
            MessageType.POSTURE,
            MessageType.CHECKIN -> listOf(
                NotchGloryMood.ENCOURAGING,
                NotchGloryMood.HAPPY,
                NotchGloryMood.CARING,
            )
            MessageType.HIGH_SOCIAL_TIP -> listOf(
                NotchGloryMood.WORRIED,
                NotchGloryMood.SIDE_EYE,
                NotchGloryMood.CARING,
            )
            MessageType.IDLE -> listOf(NotchGloryMood.IDLE)
            MessageType.OPEN,
            MessageType.REOPEN,
            MessageType.SESSION_BREAK,
            MessageType.DAILY_TOTAL -> {
                val (sessionPool, sessionSeverity) = when {
                    sessMin >= SESSION_CUTE_ANGRY_MIN -> listOf(NotchGloryMood.CUTE_ANGRY) to 5
                    sessMin >= SESSION_STERN_MIN -> listOf(NotchGloryMood.STERN, NotchGloryMood.SIDE_EYE) to 4
                    sessMin >= SESSION_SAD_MIN -> listOf(NotchGloryMood.SAD, NotchGloryMood.WORRIED) to 3
                    sessMin >= SESSION_WORRIED_MIN -> listOf(NotchGloryMood.WORRIED, NotchGloryMood.CARING) to 2
                    else -> listOf(NotchGloryMood.CURIOUS, NotchGloryMood.IDLE) to 1
                }
                val (opensPool, opensSeverity) = when {
                    opens >= OPENS_CUTE_ANGRY -> listOf(NotchGloryMood.CUTE_ANGRY) to 5
                    opens >= OPENS_ANNOYED -> listOf(NotchGloryMood.ANNOYED, NotchGloryMood.STERN) to 4
                    opens >= OPENS_SIDE_EYE -> listOf(NotchGloryMood.SIDE_EYE, NotchGloryMood.WORRIED) to 3
                    else -> null to 0
                }
                if (opensPool != null && opensSeverity > sessionSeverity) opensPool else sessionPool
            }
        }

        val (pickedMood, nextCursor) = pickMoodFromPool(pool, prevState.lastMood, prevState.rotationCursor)
        return pickedMood to prevState.copy(
            lastMood = pickedMood,
            rotationCursor = nextCursor,
        )
    }

    // -------------------------------------------------------------------------
    // Formatting & Threshold Helpers
    // -------------------------------------------------------------------------

    fun formatLiveUsageBadge(platform: String, totalMinutes: Int, isBn: Boolean): String {
        val prefix = SocialPlatformRegistry.platformShortLabel(platform)
        if (prefix.isEmpty()) return ""
        return "$prefix ${formatCompactMinutes(totalMinutes.coerceAtLeast(0), isBn)}"
    }

    fun formatCompactMinutes(totalMinutes: Int, isBn: Boolean): String {
        val safe = totalMinutes.coerceAtLeast(0)
        val h = safe / 60
        val m = safe % 60
        return if (isBn) {
            when {
                h > 0 && m > 0 -> "${NotchTimerMath.toBanglaDigits(h.toString())}ঘ ${NotchTimerMath.toBanglaDigits(m.toString())}মি"
                h > 0 -> "${NotchTimerMath.toBanglaDigits(h.toString())}ঘ"
                else -> "${NotchTimerMath.toBanglaDigits(m.toString())}মি"
            }
        } else {
            when {
                h > 0 && m > 0 -> "${h}h ${m}m"
                h > 0 -> "${h}h"
                else -> "${m}m"
            }
        }
    }

    fun formatOrdinal(n: Int, isBn: Boolean): String {
        val safe = n.coerceAtLeast(1)
        if (isBn) {
            val bn = NotchTimerMath.toBanglaDigits(safe.toString())
            val suffix = when (safe) {
                1 -> "ম"
                2, 3 -> "য়"
                4 -> "র্থ"
                else -> "ম"
            }
            return "$bn$suffix"
        }
        val mod100 = safe % 100
        val suffix = if (mod100 in 11..13) "th" else when (safe % 10) {
            1 -> "st"
            2 -> "nd"
            3 -> "rd"
            else -> "th"
        }
        return "$safe$suffix"
    }

    fun formatOpenBanner(
        platform: String,
        openCountToday: Int,
        platformTodayMinutes: Int,
        todayTotalOpens: Int,
        isBn: Boolean,
        prevState: MoodState = MoodState(),
    ): Evaluation {
        val opens = openCountToday.coerceAtLeast(1)
        val isReopen = opens >= 2
        val (mood, stateAfterMood) = evaluateMood(
            currentSessionMinutes = 0,
            todayTotalSocialMinutes = platformTodayMinutes,
            todayOpens = todayTotalOpens,
            messageType = if (isReopen) MessageType.REOPEN else MessageType.OPEN,
            prevState = prevState,
        )

        val appName = if (isBn) {
            SocialPlatformRegistry.platformDisplayNameBn(platform)
        } else {
            SocialPlatformRegistry.platformDisplayName(platform)
        }
        val ord = formatOrdinal(opens, isBn)
        val todayStr = formatCompactMinutes(platformTodayMinutes, isBn)

        val msg = if (isBn) {
            if (isReopen) {
                if (platformTodayMinutes > 0) "আবার $appName · আজ $ord বার · $todayStr"
                else "আবার $appName। আজ $ord বার।"
            } else {
                if (platformTodayMinutes > 0) "$appName · আজ $ord বার · $todayStr"
                else "$appName · আজ $ord বার"
            }
        } else {
            if (isReopen) {
                if (platformTodayMinutes > 0) "$appName again · $ord time · $todayStr today"
                else "$appName again. $ord time today."
            } else {
                if (platformTodayMinutes > 0) "$appName · $ord time · $todayStr so far"
                else "$appName · $ord time today"
            }
        }

        return Evaluation(
            mood = mood,
            message = msg,
            messageKey = "open_${platform}_$opens",
            displayDurationMs = SOCIAL_OPEN_BANNER_MS,
            nextState = stateAfterMood,
        )
    }

    /**
     * Returns the highest continuous session break milestone crossed (5, 15, 30, 45, 60, 90, 120, 150, 180...)
     * strictly greater than `lastFiredMilestone`, or `0` if none newly crossed.
     */
    fun nextCrossedSessionMilestone(sessionMinutes: Int, lastFiredMilestone: Int): Int {
        if (sessionMinutes < SESSION_BREAK_MILESTONES_MIN.first()) return 0
        var highest = 0
        for (m in SESSION_BREAK_MILESTONES_MIN) {
            if (sessionMinutes >= m) highest = m
        }
        if (sessionMinutes > 120) {
            val extraSteps = (sessionMinutes - 120) / SESSION_BREAK_REPEAT_AFTER_120_MIN
            if (extraSteps > 0) {
                highest = 120 + extraSteps * SESSION_BREAK_REPEAT_AFTER_120_MIN
            }
        }
        return if (highest > lastFiredMilestone) highest else 0
    }

    fun buildSessionBreakEvaluation(
        platform: String,
        milestoneMinutes: Int,
        platformTodayMinutes: Int,
        todayTotalSocialMinutes: Int,
        todayTotalOpens: Int,
        isBn: Boolean,
        prevState: MoodState = MoodState(),
    ): Evaluation {
        val (mood, stateAfterMood) = evaluateMood(
            currentSessionMinutes = milestoneMinutes,
            todayTotalSocialMinutes = todayTotalSocialMinutes,
            todayOpens = todayTotalOpens,
            messageType = MessageType.SESSION_BREAK,
            prevState = prevState,
        )
        val pool = when {
            milestoneMinutes >= 60 -> POOL_BREAK_60M
            milestoneMinutes >= 30 -> POOL_BREAK_30M
            milestoneMinutes >= 15 -> POOL_BREAK_15M
            else -> POOL_BREAK_5M
        }
        val entry = pickNonRepeatingEntry(
            pool = pool,
            recentKeys = stateAfterMood.recentMessageKeys,
            seed = stateAfterMood.rotationCursor + milestoneMinutes,
        )
        val appName = if (isBn) {
            SocialPlatformRegistry.platformDisplayNameBn(platform)
        } else {
            SocialPlatformRegistry.platformDisplayName(platform)
        }
        val todayStr = formatCompactMinutes(maxOf(platformTodayMinutes, milestoneMinutes), isBn)
        val durStr = formatCompactMinutes(milestoneMinutes, isBn)
        val minsStr = if (isBn) NotchTimerMath.toBanglaDigits(milestoneMinutes.toString()) else milestoneMinutes.toString()

        val raw = if (isBn) entry.bn else entry.en
        val formatted = raw
            .replace("{app}", appName)
            .replace("{today}", todayStr)
            .replace("{dur}", durStr)
            .replace("{mins}", minsStr)

        return Evaluation(
            mood = mood,
            message = formatted,
            messageKey = entry.key,
            displayDurationMs = BREAK_MESSAGE_DISPLAY_MS,
            nextState = appendRecentKey(stateAfterMood, entry.key),
        )
    }

    fun buildDailyTotalEvaluation(
        milestoneMinutes: Int,
        todayTotalOpens: Int,
        isBn: Boolean,
        prevState: MoodState = MoodState(),
    ): Evaluation {
        val (mood, stateAfterMood) = evaluateMood(
            currentSessionMinutes = milestoneMinutes / 2,
            todayTotalSocialMinutes = milestoneMinutes,
            todayOpens = todayTotalOpens,
            messageType = MessageType.DAILY_TOTAL,
            prevState = prevState,
        )
        val entry = pickNonRepeatingEntry(
            pool = POOL_DAILY_TOTAL,
            recentKeys = stateAfterMood.recentMessageKeys,
            seed = stateAfterMood.rotationCursor + milestoneMinutes,
        )
        val todayStr = formatCompactMinutes(milestoneMinutes, isBn)
        val raw = if (isBn) entry.bn else entry.en
        return Evaluation(
            mood = mood,
            message = raw.replace("{today}", todayStr),
            messageKey = entry.key,
            displayDurationMs = BREAK_MESSAGE_DISPLAY_MS,
            nextState = appendRecentKey(stateAfterMood, entry.key),
        )
    }

    fun buildWaterReminderEvaluation(
        isBn: Boolean,
        prevState: MoodState = MoodState(),
    ): Evaluation {
        val (mood, stateAfterMood) = evaluateMood(
            currentSessionMinutes = 0,
            todayTotalSocialMinutes = 0,
            todayOpens = 0,
            messageType = MessageType.WATER,
            prevState = prevState,
        )
        val entry = pickNonRepeatingEntry(
            pool = POOL_WATER,
            recentKeys = stateAfterMood.recentMessageKeys,
            seed = stateAfterMood.rotationCursor + 17,
        )
        return Evaluation(
            mood = mood,
            message = if (isBn) entry.bn else entry.en,
            messageKey = entry.key,
            displayDurationMs = WATER_DISPLAY_MS,
            nextState = appendRecentKey(stateAfterMood, entry.key),
        )
    }

    fun nextRandomWaterIntervalMs(rng: Random = Random()): Long {
        val minMs = NotchBehaviorConfig.WATER_INTERVAL_MIN_MS
        val maxMs = NotchBehaviorConfig.WATER_INTERVAL_MAX_MS
        val span = (maxMs - minMs).toInt().coerceAtLeast(1)
        return minMs + rng.nextInt(span + 1).toLong()
    }

    fun shouldShowWaterReminder(
        screenOnAccumMs: Long,
        nowWallMs: Long,
        lastAnyMessageWallMs: Long,
        isFocusOrTimerActive: Boolean,
        isBlockScreenVisible: Boolean,
        isScreenOn: Boolean,
        waterEnabled: Boolean,
        targetIntervalMs: Long = NotchBehaviorConfig.WATER_INTERVAL_MIN_MS,
    ): Boolean {
        if (!waterEnabled || !isScreenOn || isFocusOrTimerActive || isBlockScreenVisible) return false
        val effectiveTarget = targetIntervalMs.coerceIn(
            NotchBehaviorConfig.WATER_INTERVAL_MIN_MS,
            NotchBehaviorConfig.WATER_INTERVAL_MAX_MS,
        )
        if (screenOnAccumMs < effectiveTarget) return false
        if ((nowWallMs - lastAnyMessageWallMs) < WATER_MIN_GAP_FROM_OTHER_MS) return false
        return true
    }

    fun nextRandomIdleTipDelayMs(rng: Random = Random()): Long {
        val span = (IDLE_TIP_MAX_INTERVAL_MS - IDLE_TIP_MIN_INTERVAL_MS).toInt().coerceAtLeast(1)
        return IDLE_TIP_MIN_INTERVAL_MS + rng.nextInt(span + 1).toLong()
    }

    /**
     * Picks a weighted, time-of-day-aware idle tip when no usage/timer/block message is active.
     * Uses today's pending planner tasks when available, high social usage nudges when social time
     * is high, praise after a recent completed focus session, water (if enabled), posture,
     * study motivation, and time management.
     */
    fun pickIdleTip(
        nowWallMs: Long,
        lastAnyMessageWallMs: Long,
        isFocusOrTimerActive: Boolean,
        isBlockScreenVisible: Boolean,
        isInSocialApp: Boolean,
        isScreenOn: Boolean,
        notchTipsEnabled: Boolean,
        waterReminderEnabled: Boolean,
        pendingTasksToday: List<NotchTaskItem>,
        totalSocialMinutesToday: Int,
        topSocialPlatformToday: String?,
        lastFocusCompletedWallMs: Long,
        isBn: Boolean,
        prevState: MoodState = MoodState(),
        zone: TimeZone = TimeZone.getDefault(),
        rng: Random = Random(),
    ): Evaluation? {
        if (!notchTipsEnabled || !isScreenOn || isFocusOrTimerActive || isBlockScreenVisible || isInSocialApp) {
            return null
        }
        if ((nowWallMs - lastAnyMessageWallMs) < IDLE_TIP_MIN_GAP_FROM_OTHER_MS) {
            return null
        }

        val cal = Calendar.getInstance(zone).apply { timeInMillis = nowWallMs }
        val hour = cal.get(Calendar.HOUR_OF_DAY)
        if (hour >= 23 || hour < 5) return null // Quiet during late night sleepy hours

        val weighted = mutableListOf<Pair<MessageType, Int>>()
        weighted.add(MessageType.STUDY_TIP to 24)
        weighted.add(MessageType.TIME_TIP to 20)
        if (pendingTasksToday.isNotEmpty()) {
            weighted.add(MessageType.TASK_TIP to 26)
        }
        if (totalSocialMinutesToday >= HIGH_SOCIAL_TIP_THRESHOLD_MIN && !topSocialPlatformToday.isNullOrBlank()) {
            weighted.add(MessageType.HIGH_SOCIAL_TIP to 18)
        }
        if (lastFocusCompletedWallMs > 0L && (nowWallMs - lastFocusCompletedWallMs) in 0L..RECENT_FOCUS_PRAISE_WINDOW_MS) {
            weighted.add(MessageType.PRAISE to 28)
        }
        if (waterReminderEnabled) {
            weighted.add(MessageType.WATER to 8)
        }
        weighted.add(MessageType.POSTURE to 10)
        weighted.add(MessageType.CHECKIN to 14)

        val totalWeight = weighted.sumOf { it.second }.coerceAtLeast(1)
        var roll = rng.nextInt(totalWeight)
        var chosenType = weighted.first().first
        for ((type, w) in weighted) {
            roll -= w
            if (roll < 0) {
                chosenType = type
                break
            }
        }

        val (mood, stateAfterMood) = evaluateMood(
            currentSessionMinutes = 0,
            todayTotalSocialMinutes = totalSocialMinutesToday,
            todayOpens = 0,
            messageType = chosenType,
            prevState = prevState,
        )

        var nextState = stateAfterMood
        val (entry, renderedText) = when (chosenType) {
            MessageType.STUDY_TIP -> {
                val pool = when (hour) {
                    in 5..11 -> POOL_STUDY_MORNING
                    in 12..16 -> POOL_STUDY_AFTERNOON
                    else -> POOL_STUDY_EVENING
                }
                val e = pickNonRepeatingEntry(pool, nextState.recentMessageKeys, nextState.rotationCursor + hour)
                e to (if (isBn) e.bn else e.en)
            }
            MessageType.TIME_TIP -> {
                val e = pickNonRepeatingEntry(POOL_TIME, nextState.recentMessageKeys, nextState.rotationCursor + 3)
                e to (if (isBn) e.bn else e.en)
            }
            MessageType.TASK_TIP -> {
                val taskCandidates = pendingTasksToday.filter { it.id != nextState.lastTaskTipId }
                    .ifEmpty { pendingTasksToday }
                val task = taskCandidates[abs(nextState.rotationCursor + rng.nextInt(taskCandidates.size)) % taskCandidates.size]
                nextState = nextState.copy(lastTaskTipId = task.id)
                val shortTitle = truncateForNotch(task.title, maxChars = 18)
                val e = pickNonRepeatingEntry(POOL_TASK, nextState.recentMessageKeys, nextState.rotationCursor + task.id.toInt())
                val raw = if (isBn) e.bn else e.en
                e to raw.replace("{task}", shortTitle)
            }
            MessageType.HIGH_SOCIAL_TIP -> {
                val plat = topSocialPlatformToday ?: SocialPlatformRegistry.FACEBOOK
                val appName = if (isBn) {
                    SocialPlatformRegistry.platformDisplayNameBn(plat)
                } else {
                    SocialPlatformRegistry.platformDisplayName(plat)
                }
                val e = pickNonRepeatingEntry(POOL_HIGH_SOCIAL, nextState.recentMessageKeys, nextState.rotationCursor + totalSocialMinutesToday)
                val raw = if (isBn) e.bn else e.en
                e to raw.replace("{app}", appName)
            }
            MessageType.PRAISE -> {
                val e = pickNonRepeatingEntry(POOL_PRAISE, nextState.recentMessageKeys, nextState.rotationCursor + 5)
                e to (if (isBn) e.bn else e.en)
            }
            MessageType.WATER -> {
                val e = pickNonRepeatingEntry(POOL_WATER, nextState.recentMessageKeys, nextState.rotationCursor + 7)
                e to (if (isBn) e.bn else e.en)
            }
            MessageType.POSTURE -> {
                val e = pickNonRepeatingEntry(POOL_POSTURE, nextState.recentMessageKeys, nextState.rotationCursor + 11)
                e to (if (isBn) e.bn else e.en)
            }
            MessageType.CHECKIN -> {
                val e = pickNonRepeatingEntry(POOL_CHECKIN, nextState.recentMessageKeys, nextState.rotationCursor + 13)
                e to (if (isBn) e.bn else e.en)
            }
            else -> return null
        }

        return Evaluation(
            mood = mood,
            message = renderedText,
            messageKey = entry.key,
            displayDurationMs = IDLE_TIP_DISPLAY_MS,
            nextState = appendRecentKey(nextState, entry.key),
        )
    }

    fun truncateForNotch(title: String, maxChars: Int = 18): String {
        val clean = title.trim().replace(Regex("\\s+"), " ")
        if (clean.length <= maxChars) return clean
        return clean.take((maxChars - 1).coerceAtLeast(4)).trimEnd() + "…"
    }

    private fun pickMoodFromPool(
        pool: List<NotchGloryMood>,
        lastMood: NotchGloryMood?,
        cursor: Int,
    ): Pair<NotchGloryMood, Int> {
        if (pool.size <= 1) {
            return (pool.firstOrNull() ?: NotchGloryMood.IDLE) to (cursor + 1)
        }
        var idx = abs(cursor) % pool.size
        var candidate = pool[idx]
        if (candidate == lastMood) {
            idx = (idx + 1) % pool.size
            candidate = pool[idx]
        }
        return candidate to (idx + 1)
    }

    private fun pickNonRepeatingEntry(
        pool: List<MsgEntry>,
        recentKeys: List<String>,
        seed: Int,
    ): MsgEntry {
        val recentSet = recentKeys.takeLast(RECENT_MESSAGE_MEMORY).toSet()
        val filtered = pool.filter { it.key !in recentSet }.ifEmpty { pool }
        return filtered[abs(seed) % filtered.size]
    }

    private fun appendRecentKey(state: MoodState, key: String): MoodState {
        val updated = (state.recentMessageKeys + key).takeLast(RECENT_MESSAGE_MEMORY)
        return state.copy(recentMessageKeys = updated)
    }

    /**
     * Resolves the single collapsed overlay text line with strict priority:
     * critical alert -> active queued message / usage chip / warning -> running timer -> empty.
     * When a temporary message or usage warning finishes, the overlay returns to the running timer.
     */
    fun resolveCollapsedOverlayText(
        isDraggingSide: Boolean,
        isCriticalAlert: Boolean,
        activeMessageText: String?,
        showTimer: Boolean,
        timerText: String,
    ): String {
        if (isDraggingSide) return ""
        if (isCriticalAlert && !activeMessageText.isNullOrBlank()) return activeMessageText
        if (!activeMessageText.isNullOrBlank()) return activeMessageText
        if (showTimer && timerText.isNotBlank()) return timerText
        return ""
    }

    /**
     * Single centralized message/state-to-face reaction mapper for Glory.
     * Temporary reactions hold while text is visible, then ease smoothly back to idle/focus/sleepy.
     */
    fun resolveDisplayMood(
        isCriticalAlert: Boolean,
        isRecentComplete: Boolean,
        activeCategory: NotchMessageQueue.Category?,
        activeMessageMood: NotchGloryMood?,
        showTimer: Boolean,
        isFocusMode: Boolean,
        isLateNight: Boolean,
        hasOverdue: Boolean,
    ): NotchGloryMood {
        if (isCriticalAlert || isRecentComplete) return NotchGloryMood.TASK_COMPLETED
        if (activeCategory != null) {
            return when (activeCategory) {
                NotchMessageQueue.Category.ALERT -> NotchGloryMood.TASK_COMPLETED
                NotchMessageQueue.Category.WATER -> NotchGloryMood.DRINKING
                NotchMessageQueue.Category.USAGE_CHIP,
                NotchMessageQueue.Category.WARNING,
                NotchMessageQueue.Category.LONG_USE -> activeMessageMood ?: NotchGloryMood.CARING
                NotchMessageQueue.Category.GREETING -> activeMessageMood ?: NotchGloryMood.HAPPY
                NotchMessageQueue.Category.TIP -> activeMessageMood ?: NotchGloryMood.ENCOURAGING
            }
        }
        if (showTimer && isFocusMode) return NotchGloryMood.FOCUS
        if (isLateNight) return NotchGloryMood.SLEEPY
        if (hasOverdue) return NotchGloryMood.OVERDUE
        return NotchGloryMood.IDLE
    }
}
