package com.focentia.app.blocker

/**
 * Bilingual (Bangla + English) copy and numeral formatting for native Android UI
 * (`BlockActivity` and `KeepAliveForegroundService`).
 */
object BlockerStringsNative {

    private val bnDigits = charArrayOf('০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯')

    fun isEnglish(lang: String?): Boolean = lang?.trim()?.equals("en", ignoreCase = true) == true

    fun formatDigits(value: Int, lang: String?): String = formatDigits(value.toString(), lang)

    fun formatDigits(raw: String, lang: String?): String {
        if (isEnglish(lang)) return raw
        val sb = StringBuilder(raw.length)
        for (ch in raw) {
            if (ch in '0'..'9') {
                sb.append(bnDigits[ch - '0'])
            } else {
                sb.append(ch)
            }
        }
        return sb.toString()
    }

    fun appClosedTitle(appLabel: String, lang: String?): String {
        val label = appLabel.ifBlank { if (isEnglish(lang)) "This app" else "এই অ্যাপ" }
        return if (isEnglish(lang)) {
            "$label is closed right now"
        } else {
            "$label এখন বন্ধ"
        }
    }

    fun goBackStudy(lang: String?): String =
        if (isEnglish(lang)) "Go back and study" else "পড়তে ফিরে যাই"

    fun wantToOpen(lang: String?): String =
        if (isEnglish(lang)) "I want to open it" else "খুলতে চাই"

    fun openNow(passMinutes: Int, lang: String?): String {
        return if (isEnglish(lang)) {
            "Open now ($passMinutes min)"
        } else {
            "এখন খুলুন (${formatDigits(passMinutes, lang)} মিনিট)"
        }
    }

    fun strictGuardLine(lang: String?): String =
        if (isEnglish(lang)) "Focus is active. Not right now." else "ফোকাস চলছে। এখন নয়।"

    fun sessionRemaining(remainingMs: Long, lang: String?): String {
        val safeMs = remainingMs.coerceAtLeast(0L)
        return if (safeMs >= 60_000L) {
            val mins = ((safeMs + 59_999L) / 60_000L).toInt().coerceAtLeast(1)
            if (isEnglish(lang)) {
                "$mins min left"
            } else {
                "বাকি ${formatDigits(mins, lang)} মিনিট"
            }
        } else {
            val secs = ((safeMs + 999L) / 1000L).toInt().coerceAtLeast(0)
            if (isEnglish(lang)) {
                "$secs sec left"
            } else {
                "বাকি ${formatDigits(secs, lang)} সেকেন্ড"
            }
        }
    }

    fun sessionElapsed(elapsedMs: Long, lang: String?): String {
        val totalSecs = (elapsedMs.coerceAtLeast(0L) / 1000L).toInt()
        val hrs = totalSecs / 3600
        val mins = (totalSecs % 3600) / 60
        val secs = totalSecs % 60
        val formatted = if (hrs > 0) {
            String.format("%02d:%02d:%02d", hrs, mins, secs)
        } else {
            String.format("%02d:%02d", mins, secs)
        }
        return if (isEnglish(lang)) {
            "Elapsed $formatted"
        } else {
            "চলছে ${formatDigits(formatted, lang)}"
        }
    }

    fun notificationChannelName(lang: String?): String =
        if (isEnglish(lang)) "Focus Blocker" else "ফোকাস ব্লক"

    fun notificationPermissionOff(lang: String?): String =
        if (isEnglish(lang)) {
            "Permission off — blocking is paused"
        } else {
            "অনুমতি বন্ধ — ব্লক কাজ করছে না"
        }

    fun notificationArmed(count: Int, remainingMs: Long?, lang: String?): String {
        val base = if (isEnglish(lang)) {
            if (count == 1) "1 app blocked" else "$count apps blocked"
        } else {
            "${formatDigits(count, lang)}টি অ্যাপ ব্লক চালু"
        }
        if (remainingMs != null && remainingMs > 0L) {
            val mins = ((remainingMs + 59_999L) / 60_000L).toInt().coerceAtLeast(1)
            val rem = if (isEnglish(lang)) {
                "$mins min left"
            } else {
                "বাকি ${formatDigits(mins, lang)} মিনিট"
            }
            return "$base • $rem"
        }
        return base
    }
}
