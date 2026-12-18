package com.focentia.app.notch

import kotlin.math.roundToInt

/**
 * Pure, JVM-testable geometry and idle-fade logic for Focentia Side Notch.
 * Handles edge snapping, safe-area vertical clamping, percent<->px mapping,
 * button sizing, and idle fade timing.
 */
object NotchSideGeometry {

    const val RESTING_ALPHA = 0.42f
    const val RESTING_SCALE = 0.92f
    const val RESTING_TUCK_DP = 5
    const val TOP_SAFE_EXTRA_DP = 14
    const val BOTTOM_SAFE_EXTRA_DP = 24
    const val DEFAULT_FADE_DELAY_SEC = 12
    const val FADE_ANIM_DURATION_MS = 300L
    const val RESTORE_ANIM_DURATION_MS = 240L
    const val SNAP_ANIM_DURATION_MS = 280L

    data class SafeVerticalBounds(
        val minY: Int,
        val maxY: Int,
    ) {
        val span: Int get() = (maxY - minY).coerceAtLeast(1)
    }

    /**
     * Side button outer diameter (dp) mapped cleanly to the 4 existing size presets.
     */
    fun buttonSizeDp(pillSize: String?): Int = when (NotchJsonCodec.sanitizePillSize(pillSize)) {
        NotchConfig.PILL_SIZE_LOW -> 40
        NotchConfig.PILL_SIZE_MEDIUM -> 48
        NotchConfig.PILL_SIZE_HIGH -> 52
        else -> 44
    }

    /**
     * Glory face diameter inside the side button (dp).
     */
    fun sideGlorySizeDp(pillSize: String?): Int = when (NotchJsonCodec.sanitizePillSize(pillSize)) {
        NotchConfig.PILL_SIZE_LOW -> 28
        NotchConfig.PILL_SIZE_MEDIUM -> 34
        NotchConfig.PILL_SIZE_HIGH -> 38
        else -> 31
    }

    /**
     * Compute safe vertical travel bounds for the side button so it never overlaps
     * the status bar, camera cutout, gesture navigation bar, or rounded corners.
     */
    fun computeSafeVerticalBounds(
        screenHeightPx: Int,
        statusBarTopPx: Int,
        cutoutTopPx: Int,
        navBarBottomPx: Int,
        buttonHeightPx: Int,
        topExtraPx: Int,
        bottomExtraPx: Int,
    ): SafeVerticalBounds {
        val minY = maxOf(statusBarTopPx, cutoutTopPx) + topExtraPx
        val maxYRaw = screenHeightPx - navBarBottomPx - bottomExtraPx - buttonHeightPx
        val maxY = maxOf(minY, maxYRaw)
        return SafeVerticalBounds(minY = minY, maxY = maxY)
    }

    fun clampY(yPx: Int, bounds: SafeVerticalBounds): Int =
        yPx.coerceIn(bounds.minY, bounds.maxY)

    fun percentToY(percent: Int, bounds: SafeVerticalBounds): Int {
        val p = percent.coerceIn(0, 100) / 100f
        return clampY(bounds.minY + (bounds.span * p).roundToInt(), bounds)
    }

    fun yToPercent(yPx: Int, bounds: SafeVerticalBounds): Int {
        val clamped = clampY(yPx, bounds)
        if (bounds.maxY <= bounds.minY) return 0
        return (((clamped - bounds.minY).toFloat() / bounds.span.toFloat()) * 100f)
            .roundToInt()
            .coerceIn(0, 100)
    }

    /**
     * Always snaps to the nearest screen edge (left or right). Never stays in the middle.
     */
    fun resolveSnapSide(centerXPx: Float, screenWidthPx: Int): String {
        val half = screenWidthPx / 2f
        return if (centerXPx < half) NotchConfig.DOCK_LEFT else NotchConfig.DOCK_RIGHT
    }

    fun resolveIdleFadeDelayMs(delaySec: Int): Long =
        NotchJsonCodec.sanitizeIdleFadeDelaySec(delaySec) * 1_000L

    fun shouldEnterIdleFade(
        cfg: NotchConfig,
        isExpanded: Boolean,
        isDragging: Boolean,
        hasActiveMessage: Boolean,
        isScreenInteractive: Boolean,
        nowMs: Long,
        lastInteractionMs: Long,
    ): Boolean {
        if (!cfg.idleFadeEnabled) return false
        if (cfg.placementMode != NotchConfig.PLACEMENT_SIDE) return false
        if (isExpanded || isDragging || hasActiveMessage || !isScreenInteractive) return false
        val elapsed = nowMs - lastInteractionMs
        return elapsed >= resolveIdleFadeDelayMs(cfg.idleFadeDelaySec)
    }
}
