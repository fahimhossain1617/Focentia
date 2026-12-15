package com.focentia.app.notch

import com.focentia.app.usage.SocialPlatformRegistry

/**
 * Pure Kotlin mirror of `gloryReelsMood.ts` for native Android Notch Glory reactions
 * and 20-minute social app usage milestone toasts.
 */
object NotchReelsMoodEngine {

    const val REELS_TIER_CURIOUS = 10
    const val REELS_TIER_SAD = 20
    const val REELS_TIER_ROTATE = 30
    const val REELS_TIER_STERN = 40
    const val REELS_TIER_CUTE_ANGRY = 60

    const val SOCIAL_TIME_WORRIED_MS = 60L * 60L * 1000L // 60m
    const val SOCIAL_TIME_ANGRY_MS = 120L * 60L * 1000L // 120m

    const val MESSAGE_COOLDOWN_MS = 120_000L // 2 minutes
    const val MESSAGE_DISPLAY_MS = 4_000L // ~4 seconds
    const val REELS_STEP_RETRIGGER = 10
    const val USAGE_TOAST_INTERVAL_MINUTES = 20

    enum class Tier(val severity: Int) {
        TIER_0_9(0),
        TIER_10_19(1),
        TIER_20_29(2),
        TIER_30_39(3),
        TIME_60M(3),
        TIER_40_59(4),
        TIER_60_PLUS(5),
        TIME_120M(5),
    }

    data class MoodState(
        val lastTier: Tier = Tier.TIER_0_9,
        val lastRotatingMood: NotchGloryMood? = null,
        val lastMessageKey: String? = null,
        val lastMessageAtMs: Long = Long.MIN_VALUE / 2,
        val lastTriggeredReelsBucket: Int = -1,
        val rotationCursor: Int = 0,
    )

    data class Evaluation(
        val mood: NotchGloryMood,
        val tier: Tier,
        val message: String?,
        val messageKey: String?,
        val displayDurationMs: Long,
        val nextState: MoodState,
    )

    private data class MsgEntry(val key: String, val en: String, val bn: String)

    private val rotatingPool30to39 = listOf(
        NotchGloryMood.SAD,
        NotchGloryMood.WORRIED,
        NotchGloryMood.SIDE_EYE,
    )

    private val messagePools: Map<Tier, List<MsgEntry>> = mapOf(
        Tier.TIER_20_29 to listOf(
            MsgEntry("t20.1", "That's a lot of reels. Take a break?", "অনেক রিলস দেখে ফেললে, একটু থামো?"),
            MsgEntry("t20.2", "20+ reels already. Water break?", "২০টার বেশি রিলস! একটু পানি খাও।"),
            MsgEntry("t20.3", "Easy on the scrolling, alright?", "স্ক্রলিং একটু কমাও, প্লিজ?"),
        ),
        Tier.TIER_30_39 to listOf(
            MsgEntry("t30.1", "Your focus is melting away.", "তোমার মনোযোগ কিন্তু গলে যাচ্ছে।"),
            MsgEntry("t30.2", "Still scrolling? Come back soon.", "এখনো স্ক্রল করছো? ফিরে আসো।"),
            MsgEntry("t30.3", "Too many reels. You can stop now.", "এত রিলস ভালো না, তুমি পারবে থামতে।"),
            MsgEntry("t30.4", "One last reel, then back to work?", "এটাই শেষ রিলস, তারপর কাজে ফিরবে?"),
        ),
        Tier.TIER_40_59 to listOf(
            MsgEntry("t40.1", "Enough scrolling. Back to study?", "আর না, পড়াশোনায় ফিরে চলো।"),
            MsgEntry("t40.2", "Your goals are waiting for you.", "তোমার লক্ষ্যগুলো অপেক্ষা করছে।"),
            MsgEntry("t40.3", "Put the feed down. You got this.", "ফিড বন্ধ করো, তুমি পারবে ফিরে আসতে।"),
        ),
        Tier.TIER_60_PLUS to listOf(
            MsgEntry("t60.1", "Okay, stop now! Save your day.", "ব্যস, এখনই থামো! দিনটা বাঁচাও।"),
            MsgEntry("t60.2", "Way too many reels. Close it now.", "অনেক হয়েছে! এবার অ্যাপটা বন্ধ করো।"),
            MsgEntry("t60.3", "I'm serious — back to your work!", "সত্যি বলছি, এবার কাজে ফিরে যাও!"),
        ),
        Tier.TIME_60M to listOf(
            MsgEntry("time60.1", "Over 1h on socials. Time to pause.", "সোশ্যালে ১ ঘণ্টার বেশি! একটু থামো।"),
            MsgEntry("time60.2", "An hour gone scrolling. Rest eyes.", "এক ঘণ্টা চলে গেল, চোখকে বিশ্রাম দাও।"),
            MsgEntry("time60.3", "1h+ social time. Back to focus?", "১ ঘণ্টার বেশি হলো, ফোকাসে ফিরবে?"),
        ),
        Tier.TIME_120M to listOf(
            MsgEntry("time120.1", "2+ hours on socials! Close it now.", "২ ঘণ্টার বেশি সোশ্যাল! এখনই বন্ধ করো।"),
            MsgEntry("time120.2", "Too much social time today. Stop!", "আজ অনেক সময় নষ্ট হলো, এবার থামো!"),
            MsgEntry("time120.3", "2h+ gone. Protect your focus now.", "২ ঘণ্টা পার! নিজের ফোকাস বাঁচাও।"),
        ),
    )

    fun evaluate(
        totalReelsToday: Int,
        totalSocialTimeTodayMs: Long,
        nowMs: Long,
        isBn: Boolean,
        prevState: MoodState = MoodState(),
    ): Evaluation {
        val safeReels = totalReelsToday.coerceAtLeast(0)
        val safeSocialMs = totalSocialTimeTodayMs.coerceAtLeast(0L)
        val tier = resolveEffectiveTier(safeReels, safeSocialMs)
        val reelsBucket = safeReels / REELS_STEP_RETRIGGER

        var nextCursor = prevState.rotationCursor
        var nextLastRotating = prevState.lastRotatingMood

        val mood = when (tier) {
            Tier.TIER_0_9 -> NotchGloryMood.IDLE
            Tier.TIER_10_19 -> NotchGloryMood.CURIOUS
            Tier.TIER_20_29 -> NotchGloryMood.SAD
            Tier.TIER_30_39 -> {
                var idx = prevState.rotationCursor % rotatingPool30to39.size
                var candidate = rotatingPool30to39[idx]
                if (candidate == prevState.lastRotatingMood) {
                    idx = (idx + 1) % rotatingPool30to39.size
                    candidate = rotatingPool30to39[idx]
                }
                nextCursor = idx + 1
                nextLastRotating = candidate
                candidate
            }
            Tier.TIME_60M -> NotchGloryMood.WORRIED
            Tier.TIER_40_59 -> NotchGloryMood.STERN
            Tier.TIER_60_PLUS, Tier.TIME_120M -> NotchGloryMood.CUTE_ANGRY
        }

        if (tier == Tier.TIER_0_9 || tier == Tier.TIER_10_19) {
            return Evaluation(
                mood = mood,
                tier = tier,
                message = null,
                messageKey = null,
                displayDurationMs = 0L,
                nextState = prevState.copy(
                    lastTier = tier,
                    rotationCursor = nextCursor,
                    lastRotatingMood = nextLastRotating,
                ),
            )
        }

        val enteredNewTier = tier != prevState.lastTier
        val crossedTenStep = safeReels >= REELS_TIER_SAD && reelsBucket > prevState.lastTriggeredReelsBucket
        val cooldownElapsed = (nowMs - prevState.lastMessageAtMs) >= MESSAGE_COOLDOWN_MS

        if (!cooldownElapsed || (!enteredNewTier && !crossedTenStep)) {
            return Evaluation(
                mood = mood,
                tier = tier,
                message = null,
                messageKey = null,
                displayDurationMs = 0L,
                nextState = prevState.copy(
                    lastTier = tier,
                    rotationCursor = nextCursor,
                    lastRotatingMood = nextLastRotating,
                ),
            )
        }

        val pool = messagePools[tier].orEmpty()
        val filtered = pool.filter { it.key != prevState.lastMessageKey }.ifEmpty { pool }
        val seed = (safeReels + nextCursor + (safeSocialMs / 60_000L).toInt()).let { kotlin.math.abs(it) }
        val chosen = filtered[seed % filtered.size]

        return Evaluation(
            mood = mood,
            tier = tier,
            message = if (isBn) chosen.bn else chosen.en,
            messageKey = chosen.key,
            displayDurationMs = MESSAGE_DISPLAY_MS,
            nextState = MoodState(
                lastTier = tier,
                lastRotatingMood = nextLastRotating,
                lastMessageKey = chosen.key,
                lastMessageAtMs = nowMs,
                lastTriggeredReelsBucket = maxOf(prevState.lastTriggeredReelsBucket, reelsBucket),
                rotationCursor = nextCursor,
            ),
        )
    }

    fun formatLiveReelBadge(platform: String, countToday: Int): String {
        val prefix = SocialPlatformRegistry.platformShortLabel(platform)
        if (prefix.isEmpty()) return ""
        return "$prefix ${countToday.coerceAtLeast(1)}"
    }

    fun computeUsageMilestoneMinutes(totalPlatformTimeMs: Long): Int {
        val totalMinutes = (totalPlatformTimeMs / 60_000L).toInt()
        if (totalMinutes < USAGE_TOAST_INTERVAL_MINUTES) return 0
        return (totalMinutes / USAGE_TOAST_INTERVAL_MINUTES) * USAGE_TOAST_INTERVAL_MINUTES
    }

    fun formatUsageMilestoneToast(platform: String, milestoneMinutes: Int, isBn: Boolean): String {
        val name = SocialPlatformRegistry.platformDisplayName(platform)
        return if (isBn) {
            "$name: আজ ${NotchTimerMath.toBanglaDigits(milestoneMinutes.toString())} মি."
        } else {
            "$name: ${milestoneMinutes}m today"
        }
    }

    private fun resolveEffectiveTier(totalReels: Int, totalSocialMs: Long): Tier {
        val reelsTier = when {
            totalReels >= REELS_TIER_CUTE_ANGRY -> Tier.TIER_60_PLUS
            totalReels >= REELS_TIER_STERN -> Tier.TIER_40_59
            totalReels >= REELS_TIER_ROTATE -> Tier.TIER_30_39
            totalReels >= REELS_TIER_SAD -> Tier.TIER_20_29
            totalReels >= REELS_TIER_CURIOUS -> Tier.TIER_10_19
            else -> Tier.TIER_0_9
        }
        val timeTier = when {
            totalSocialMs > SOCIAL_TIME_ANGRY_MS -> Tier.TIME_120M
            totalSocialMs > SOCIAL_TIME_WORRIED_MS -> Tier.TIME_60M
            else -> null
        }
        if (timeTier != null && timeTier.severity >= reelsTier.severity) {
            if (reelsTier == Tier.TIER_60_PLUS && timeTier == Tier.TIME_120M) return reelsTier
            if (reelsTier == Tier.TIER_30_39 && timeTier == Tier.TIME_60M) return reelsTier
            return timeTier
        }
        return reelsTier
    }
}
