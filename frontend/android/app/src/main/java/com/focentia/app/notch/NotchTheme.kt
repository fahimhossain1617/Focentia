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
        // G3 default primary tokens: Light #223A5E, Dark #3A67B0
        val fallback = if (isDark) "#3A67B0" else "#223A5E"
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
        val supportsBlur = android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S

        return if (isDark) {
            // Section G3 Dark: fill rgba(17,24,39,.82) #D1111827 (fallback 0.96 #F5111827),
            // border rgba(138,174,224,.25) #408AAEE0, text #F5F7FA, muted #B4C0D3, primary #3A67B0
            NotchPalette(
                isDark = true,
                accent = accent,
                accentSoftBg = Color.argb(48, r, g, b),
                accentGlow = Color.argb(40, r, g, b),
                pillSurface = Color.parseColor(if (supportsBlur) "#D1111827" else "#F5111827"),
                panelSurface = Color.parseColor(if (supportsBlur) "#D1111827" else "#F5111827"),
                popupSurface = Color.parseColor("#F5111827"),
                softTint = Color.argb(255, 27, 42, 68),
                softTintStrong = Color.argb(255, 30, 42, 63),
                borderStroke = Color.parseColor("#408AAEE0"),
                textPrimary = Color.parseColor("#F5F7FA"),
                textSecondary = Color.parseColor("#B4C0D3"),
                textMuted = Color.parseColor("#B4C0D3"),
                iconInactive = Color.parseColor("#B4C0D3"),
                onAccent = Color.WHITE,
                success = Color.parseColor("#22C55E"),
                warning = Color.parseColor("#F59E0B"),
            )
        } else {
            // Section G3 Light: fill rgba(255,255,255,.88) #E0FFFFFF (fallback 0.96 #F5FFFFFF),
            // border #B9C9E0, text #111827, muted #3F4F68, primary #223A5E
            NotchPalette(
                isDark = false,
                accent = accent,
                accentSoftBg = Color.argb(48, r, g, b),
                accentGlow = Color.argb(36, r, g, b),
                pillSurface = Color.parseColor(if (supportsBlur) "#E0FFFFFF" else "#F5FFFFFF"),
                panelSurface = Color.parseColor(if (supportsBlur) "#E0FFFFFF" else "#F5FFFFFF"),
                popupSurface = Color.parseColor("#F5FFFFFF"),
                softTint = Color.argb(255, 229, 237, 248),
                softTintStrong = Color.argb(255, 210, 224, 242),
                borderStroke = Color.parseColor("#B9C9E0"),
                textPrimary = Color.parseColor("#111827"),
                textSecondary = Color.parseColor("#3F4F68"),
                textMuted = Color.parseColor("#3F4F68"),
                iconInactive = Color.parseColor("#3F4F68"),
                onAccent = Color.WHITE,
                success = Color.parseColor("#2E9B73"),
                warning = Color.parseColor("#D99A32"),
            )
        }
    }
}
