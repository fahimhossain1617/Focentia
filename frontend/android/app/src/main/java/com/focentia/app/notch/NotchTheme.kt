package com.focentia.app.notch

import android.graphics.Color

/**
 * Exact Focentia theme tokens mirrored from frontend/src/app/globals.css
 * for both Light (default) and Dark glassmorphic notch surfaces.
 */
data class NotchPalette(
    val isDark: Boolean,
    val accent: Int,
    val accentSoftBg: Int,
    val accentGlow: Int,
    val pillSurface: Int,
    val panelSurface: Int,
    val popupSurface: Int,
    val softTint: Int,
    val softTintStrong: Int,
    val borderStroke: Int,
    val textPrimary: Int,
    val textSecondary: Int,
    val textMuted: Int,
    val iconInactive: Int,
    val onAccent: Int,
    val success: Int,
    val warning: Int,
)

object NotchTheme {

    fun parseAccent(hex: String?, isDark: Boolean): Int {
        val fallback = if (isDark) "#3B82F6" else "#5B8DEF"
        return try {
            val cleaned = hex?.trim().orEmpty()
            if (cleaned.matches(Regex("^#[0-9a-fA-F]{6}$"))) {
                Color.parseColor(cleaned)
            } else {
                Color.parseColor(fallback)
            }
        } catch (_: Throwable) {
            Color.parseColor(fallback)
        }
    }

    fun resolve(themeMode: String, accentHex: String?): NotchPalette {
        val isDark = themeMode == "dark"
        val accent = parseAccent(accentHex, isDark)
        val r = Color.red(accent)
        val g = Color.green(accent)
        val b = Color.blue(accent)

        return if (isDark) {
            // globals.css Dark tokens: #0A0E1A / #0F1729 / #111827, text #F5F7FA / #94A3B8 / #64748B
            NotchPalette(
                isDark = true,
                accent = accent,
                accentSoftBg = Color.argb(46, r, g, b),
                accentGlow = Color.argb(64, r, g, b),
                pillSurface = Color.argb(226, 15, 23, 41),     // #0F1729 @ ~89% frosted
                panelSurface = Color.argb(232, 15, 23, 41),    // #0F1729 @ ~91% frosted
                popupSurface = Color.argb(246, 17, 24, 39),    // #111827 @ ~96%
                softTint = Color.argb(18, 148, 163, 255),      // rgba(148,163,255,0.07)
                softTintStrong = Color.argb(30, 148, 163, 255),
                borderStroke = Color.argb(46, 255, 255, 255),  // soft glass highlight
                textPrimary = Color.parseColor("#F5F7FA"),
                textSecondary = Color.parseColor("#94A3B8"),
                textMuted = Color.parseColor("#64748B"),
                iconInactive = Color.parseColor("#94A3B8"),
                onAccent = Color.WHITE,
                success = Color.parseColor("#22C55E"),
                warning = Color.parseColor("#F59E0B"),
            )
        } else {
            // globals.css Light tokens: #F3F7FC / #FFFFFF, text #111827 / #52627A / #8290A5
            NotchPalette(
                isDark = false,
                accent = accent,
                accentSoftBg = Color.argb(34, r, g, b),
                accentGlow = Color.argb(48, r, g, b),
                pillSurface = Color.argb(236, 243, 247, 252),  // #F3F7FC @ ~93% frosted
                panelSurface = Color.argb(240, 243, 247, 252), // #F3F7FC @ ~94% frosted
                popupSurface = Color.argb(250, 255, 255, 255), // #FFFFFF @ ~98%
                softTint = Color.argb(18, 34, 58, 94),         // very soft #223A5E tint
                softTintStrong = Color.argb(30, 34, 58, 94),
                borderStroke = Color.argb(190, 255, 255, 255), // crisp bright glass edge
                textPrimary = Color.parseColor("#111827"),
                textSecondary = Color.parseColor("#52627A"),
                textMuted = Color.parseColor("#8290A5"),
                iconInactive = Color.parseColor("#52627A"),
                onAccent = Color.WHITE,
                success = Color.parseColor("#2E9B73"),
                warning = Color.parseColor("#D99A32"),
            )
        }
    }
}
