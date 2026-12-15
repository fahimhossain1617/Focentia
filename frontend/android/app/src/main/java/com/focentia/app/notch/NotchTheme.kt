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
            // Dark glass: slightly higher alpha (~+8%) so behind-panel widgets are softer, still clearly glass
            NotchPalette(
                isDark = true,
                accent = accent,
                accentSoftBg = Color.argb(48, r, g, b),
                accentGlow = Color.argb(64, r, g, b),
                pillSurface = Color.argb(238, 13, 20, 36),     // ~93% frosted dark glass
                panelSurface = Color.argb(242, 13, 20, 36),    // ~95% frosted dark glass (+8% opacity)
                popupSurface = Color.argb(248, 17, 24, 39),    // #111827 @ ~97%
                softTint = Color.argb(20, 148, 163, 255),
                softTintStrong = Color.argb(34, 148, 163, 255),
                borderStroke = Color.argb(52, 255, 255, 255),
                textPrimary = Color.parseColor("#F5F7FA"),
                textSecondary = Color.parseColor("#94A3B8"),
                textMuted = Color.parseColor("#64748B"),
                iconInactive = Color.parseColor("#94A3B8"),
                onAccent = Color.WHITE,
                success = Color.parseColor("#22C55E"),
                warning = Color.parseColor("#F59E0B"),
            )
        } else {
            // Light glass (notch only): soft blue-stone tint so white Glory face contrasts cleanly
            NotchPalette(
                isDark = false,
                accent = accent,
                accentSoftBg = Color.argb(36, r, g, b),
                accentGlow = Color.argb(44, r, g, b),
                pillSurface = Color.argb(238, 224, 234, 246),  // soft blue-stone frosted glass
                panelSurface = Color.argb(240, 228, 237, 248), // soft blue-stone frosted panel
                popupSurface = Color.argb(250, 247, 250, 254),
                softTint = Color.argb(20, 34, 58, 94),
                softTintStrong = Color.argb(34, 34, 58, 94),
                borderStroke = Color.argb(150, 165, 188, 218), // subtle cool blue-stone edge
                textPrimary = Color.parseColor("#111827"),
                textSecondary = Color.parseColor("#475569"),
                textMuted = Color.parseColor("#64748B"),
                iconInactive = Color.parseColor("#475569"),
                onAccent = Color.WHITE,
                success = Color.parseColor("#2E9B73"),
                warning = Color.parseColor("#D99A32"),
            )
        }
    }
}
