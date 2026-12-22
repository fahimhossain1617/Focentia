package com.focentia.app.notch

import android.graphics.Color

/**
 * Focentia Notch V2 theme tokens:
 * - Dark mode: slightly higher frosted alpha (+~8%) so background text is less distracting while still clearly glass.
 * - Light mode: soft blue-stone glass tint for the notch only so the white Glory face stands out cleanly.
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
        val fallback = if (isDark) "#8AAEE0" else "#4A6C9B"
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

    fun resolveEffectiveThemeMode(appearanceMode: String?, appThemeMode: String?): String =
        when (appearanceMode?.trim()?.lowercase()) {
            NotchConfig.APPEARANCE_LIGHT -> "light"
            NotchConfig.APPEARANCE_DARK -> "dark"
            else -> if (appThemeMode?.trim()?.lowercase() == "dark") "dark" else "light"
        }

    fun resolveForConfig(cfg: NotchConfig): NotchPalette =
        resolve(resolveEffectiveThemeMode(cfg.appearanceMode, cfg.themeMode), cfg.accentHex)

    fun resolve(themeMode: String, accentHex: String?): NotchPalette {
        val isDark = themeMode == "dark"
        val accent = parseAccent(accentHex, isDark)
        val r = Color.red(accent)
        val g = Color.green(accent)
        val b = Color.blue(accent)

        return if (isDark) {
            NotchPalette(
                isDark = true,
                accent = accent,
                accentSoftBg = Color.argb(48, r, g, b),
                accentGlow = Color.argb(40, r, g, b),
                pillSurface = Color.argb(238, 17, 24, 39),     // #111827 @ ~93%
                panelSurface = Color.argb(244, 17, 24, 39),    // #111827 @ ~95%
                popupSurface = Color.argb(250, 15, 23, 41),    // #0F1729 @ ~98%
                softTint = Color.argb(255, 27, 42, 68),        // #1B2A44
                softTintStrong = Color.argb(255, 30, 42, 63),  // #1E2A3F
                borderStroke = Color.argb(255, 31, 41, 55),    // #1F2937
                textPrimary = Color.parseColor("#F5F7FA"),
                textSecondary = Color.parseColor("#94A3B8"),
                textMuted = Color.parseColor("#94A3B8"),
                iconInactive = Color.parseColor("#94A3B8"),
                onAccent = Color.parseColor("#0F1A2E"),
                success = Color.parseColor("#22C55E"),
                warning = Color.parseColor("#F59E0B"),
            )
        } else {
            NotchPalette(
                isDark = false,
                accent = accent,
                accentSoftBg = Color.argb(48, r, g, b),
                accentGlow = Color.argb(36, r, g, b),
                pillSurface = Color.argb(242, 255, 255, 255),  // #FFFFFF @ ~95%
                panelSurface = Color.argb(245, 243, 246, 251), // #F3F6FB @ ~96%
                popupSurface = Color.argb(252, 247, 250, 254), // #F7FAFE @ ~99%
                softTint = Color.argb(255, 229, 237, 248),     // #E5EDF8
                softTintStrong = Color.argb(255, 210, 224, 242), // #D2E0F2
                borderStroke = Color.argb(255, 220, 229, 240), // #DCE5F0
                textPrimary = Color.parseColor("#111827"),
                textSecondary = Color.parseColor("#52627A"),
                textMuted = Color.parseColor("#52627A"),
                iconInactive = Color.parseColor("#52627A"),
                onAccent = Color.WHITE,
                success = Color.parseColor("#2E9B73"),
                warning = Color.parseColor("#D99A32"),
            )
        }
    }
}
