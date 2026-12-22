package com.focentia.app.notch

import java.util.Calendar
import java.util.TimeZone

data class DeepWorkMessage(
    val en: String,
    val bn: String,
)

/**
 * 30 Deep Work daily motivation messages (EN + BN) and friendly idle pill lines.
 * Pure Kotlin so day-of-year rotation can be JVM-unit-tested deterministically.
 */
object NotchMotivation {

    val DEEP_WORK_MESSAGES: List<DeepWorkMessage> = listOf(
        DeepWorkMessage(
            en = "Don't just spend time working. Give your work your full attention.",
            bn = "শুধু সময় দিলেই হয় না, মন দিয়েও কাজ করতে হয়।",
        ),
        DeepWorkMessage(
            en = "In a world full of distractions, focus is your superpower.",
            bn = "চারপাশে সবাই যখন মন হারাচ্ছে, তখন নিজের মন ধরে রাখাটাই তোমার শক্তি।",
        ),
        DeepWorkMessage(
            en = "One hour of real focus can teach you more than hours of distraction.",
            bn = "মন দিয়ে এক ঘণ্টা শেখা, অমনোযোগে অনেক ঘণ্টা কাটানোর চেয়ে ভালো।",
        ),
        DeepWorkMessage(
            en = "It's not about how long you work. It's about how well you focus.",
            bn = "কতক্ষণ কাজ করলে, তার চেয়ে কতটা মন দিয়ে করলে সেটাই আসল।",
        ),
        DeepWorkMessage(
            en = "Every little distraction takes a little piece of your focus.",
            bn = "বারবার মন সরালে, নিজের কাজেই আর মন বসে না।",
        ),
        DeepWorkMessage(
            en = "The easy choice feels good now. The hard choice builds your future.",
            bn = "সহজ পথটা এখন ভালো লাগবে, কঠিন পথটাই তোমাকে এগিয়ে নেবে।",
        ),
        DeepWorkMessage(
            en = "You may not notice it, but distractions are stealing your time.",
            bn = "টেরও পাবে না, অথচ ছোট ছোট বিরতিতেই অনেকটা সময় হারিয়ে যাবে।",
        ),
        DeepWorkMessage(
            en = "Being busy isn't the same as making progress.",
            bn = "সারাদিন ব্যস্ত থাকলেই এগিয়ে যাওয়া হয় না।",
        ),
        DeepWorkMessage(
            en = "Let technology help you, not control you.",
            bn = "প্রযুক্তিকে কাজে লাগাও, প্রযুক্তির হাতে নিজেকে ছেড়ে দিও না।",
        ),
        DeepWorkMessage(
            en = "What you give your attention to shapes who you become.",
            bn = "আজ তুমি যেদিকে মন দিচ্ছ, কাল তোমার জীবনও সেদিকেই এগোবে।",
        ),
        DeepWorkMessage(
            en = "Give one task your full attention and enjoy getting lost in the work.",
            bn = "কোনো কাজে পুরো মনটা ডুবিয়ে দাও, দেখবে সময়ের হিসাবও ভুলে গেছ।",
        ),
        DeepWorkMessage(
            en = "Great work doesn't need a fancy title. It needs care and effort.",
            bn = "কাজ ছোট হোক বা বড়, মন দিয়ে করলে সেটারও আলাদা মূল্য আছে।",
        ),
        DeepWorkMessage(
            en = "Don't depend on motivation. Build habits that keep you going.",
            bn = "প্রতিদিন ইচ্ছা করবে না। তাই এমন অভ্যাস গড়ো, যা ইচ্ছা না থাকলেও তোমাকে এগিয়ে নেবে।",
        ),
        DeepWorkMessage(
            en = "You don't need a perfect routine. You need one that works for you.",
            bn = "অন্যের মতো হতে হবে না। নিজের জন্য যে নিয়মটা কাজ করে, সেটাই মেনে চলো।",
        ),
        DeepWorkMessage(
            en = "A clear plan makes it easier to start and harder to quit.",
            bn = "কী করবে আগে থেকেই ঠিক থাকলে, শুরু করাটাও অনেক সহজ হয়।",
        ),
        DeepWorkMessage(
            en = "Sometimes, a new place and a quiet space are all you need to focus.",
            bn = "মাঝে মাঝে জায়গাটা বদলালেই মনটা নতুন করে কাজে বসতে চায়।",
        ),
        DeepWorkMessage(
            en = "Think deeply on your own. Share your ideas when they're ready.",
            bn = "আগে নিজের মতো করে ভাবো, তারপর অন্যের সাথে আলোচনা করো।",
        ),
        DeepWorkMessage(
            en = "You don't need to do everything. Just do what matters most.",
            bn = "সবকিছু একসাথে করতে হবে না। যেটা সবচেয়ে জরুরি, আগে সেটাই করো।",
        ),
        DeepWorkMessage(
            en = "End your day with a clear mind. Tomorrow is another chance.",
            bn = "দিনের কাজ শেষ হলে মনটাকেও বিশ্রাম দাও। কাল আবার নতুন করে শুরু হবে।",
        ),
        DeepWorkMessage(
            en = "Focus gets stronger with practice. Start small and keep going.",
            bn = "মনোযোগও চর্চায় বাড়ে। অল্প দিয়ে শুরু করো, নিয়মিত চালিয়ে যাও।",
        ),
        DeepWorkMessage(
            en = "Don't check your phone every time you feel bored. Stay with your task.",
            bn = "একটু একঘেয়ে লাগলেই ফোন হাতে নিও না। কাজে মন ফেরাও।",
        ),
        DeepWorkMessage(
            en = "Use quiet moments to think. Some of your best ideas need silence.",
            bn = "সবসময় কিছু না কিছু করার দরকার নেই। চুপচাপ ভাবার মধ্যেও অনেক উত্তর লুকিয়ে থাকে।",
        ),
        DeepWorkMessage(
            en = "Challenge your memory. Give your brain something meaningful to remember.",
            bn = "শুধু পড়লেই হবে না, মনে রাখারও চর্চা করো।",
        ),
        DeepWorkMessage(
            en = "Keep the apps that help you grow. Let go of the ones that waste your time.",
            bn = "যে অ্যাপ তোমাকে এগিয়ে নেয়, সেটাই রাখো। বাকিগুলোকে বিদায় দাও।",
        ),
        DeepWorkMessage(
            en = "Step away for a while. See what your life feels like without scrolling.",
            bn = "কিছুদিন সোশ্যাল মিডিয়া ছাড়া থাকো। দেখো, নিজের জন্য কতটা সময় ফিরে পাও।",
        ),
        DeepWorkMessage(
            en = "Don't spend all your free time scrolling. Go out and live a little.",
            bn = "অবসরটা শুধু স্ক্রল করেই কাটিয়ো না। একটু বাইরে যাও, নিজের মতো করে বাঁচো।",
        ),
        DeepWorkMessage(
            en = "Plan your day before it begins. Don't let the day decide for you.",
            bn = "দিনটা কীভাবে কাটবে, সেটা আগে থেকেই ঠিক করো। সময়কে নিজের মতো চলতে দিও না।",
        ),
        DeepWorkMessage(
            en = "If a task makes you think, learn, and grow, give it your time.",
            bn = "যে কাজটা তোমাকে নতুন কিছু শেখায়, সেই কাজেই সময় দাও।",
        ),
        DeepWorkMessage(
            en = "Your time matters. You don't have to be available every moment.",
            bn = "সবসময় সবার জন্য সময় দিতে হবে না। নিজের জন্যও সময় রেখো।",
        ),
        DeepWorkMessage(
            en = "A better life isn't just about doing more. It's about doing what matters.",
            bn = "জীবনে বেশি কিছু করাটাই বড় কথা নয়, গুরুত্বপূর্ণ কাজগুলো ঠিকভাবে করাটাই আসল।",
        ),
    )

    private val IDLE_PILL_EN = listOf(
        "Ready?",
        "Let's focus",
        "All clear",
        "Fresh start",
        "Stay calm",
        "One step",
    )

    private val IDLE_PILL_BN = listOf(
        "চলো শুরু করি",
        "প্রস্তুত?",
        "শান্ত মন",
        "নতুন শুরু",
        "একটু ফোকাস",
        "সব গুছানো",
    )

    val FOCUS_PAUSE_MOTIVATIONS_EN = listOf(
        "Stay a little longer. This focus is building your future.",
        "You are closer than you think. Finish this round.",
        "Small focus today, big result later.",
    )

    val FOCUS_PAUSE_MOTIVATIONS_BN = listOf(
        "আর একটু থাকো। এই মনোযোগটাই তোমাকে সামনে নিয়ে যাচ্ছে।",
        "তুমি যতটা ভাবছ তার চেয়ে কাছে আছ। এই রাউন্ডটা শেষ করো।",
        "আজকের ছোট্ট মনোযোগই কাল বড় ফল দেবে।",
    )

    fun getFocusPauseMotivation(isBn: Boolean, index: Int): String {
        val list = if (isBn) FOCUS_PAUSE_MOTIVATIONS_BN else FOCUS_PAUSE_MOTIVATIONS_EN
        val safe = ((index % list.size) + list.size) % list.size
        return list[safe]
    }

    /**
     * Returns one deterministic motivation message for the given calendar day.
     */
    fun getDailyMessage(
        nowWallMs: Long,
        isBn: Boolean,
        zone: TimeZone = TimeZone.getDefault(),
    ): String {
        val cal = Calendar.getInstance(zone).apply { timeInMillis = nowWallMs }
        val daySeed = cal.get(Calendar.YEAR) * 366 + (cal.get(Calendar.DAY_OF_YEAR) - 1)
        val idx = ((daySeed % DEEP_WORK_MESSAGES.size) + DEEP_WORK_MESSAGES.size) % DEEP_WORK_MESSAGES.size
        val msg = DEEP_WORK_MESSAGES[idx]
        return if (isBn) msg.bn else msg.en
    }

    /**
     * Returns a short friendly pill prompt when no timer is running and no tasks remain.
     * Rotates calmly every ~20 minutes; never says "0 tasks".
     */
    fun getIdlePillPrompt(nowWallMs: Long, isBn: Boolean): String {
        val list = if (isBn) IDLE_PILL_BN else IDLE_PILL_EN
        val slot = ((nowWallMs / (20L * 60_000L)) % list.size).toInt().coerceAtLeast(0)
        return list[slot]
    }
}
