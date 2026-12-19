package com.focentia.app.notch

import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Pure, JVM-testable geometry and idle-fade logic for Focentia Notch v2:
 * - Unified size scaling (40..64 dp, default 48 dp -> ~0.83x..1.33x)
 * - Camera-hugging Top Notch placement around DisplayCutout (Image 6)
 * - Side Ball 4-edge snapping (left, right, top, bottom) inside safe areas
 * - Fixed 10-second silent idle auto-fade
 * - Lengthwise pill stretch direction away from the docked edge
 */
object NotchSideGeometry {

    const val MIN_SIZE_DP = NotchConfig.MIN_SIZE_DP      // 40 dp
    const val DEFAULT_SIZE_DP = NotchConfig.DEFAULT_SIZE_DP // 48 dp
    const val MAX_SIZE_DP = NotchConfig.MAX_SIZE_DP      // 64 dp

    const val IDLE_FADE_DELAY_MS = 10_000L
    const val RESTING_ALPHA = 0.40f
    const val EDGE_MARGIN_DP = 4
    const val CORNER_CLEARANCE_DP = 24
    const val ANIM_DURATION_MS = 280L

    data class SafeRect(
        val left: Int,
        val top: Int,
        val right: Int,
        val bottom: Int,
    ) {
        val width: Int get() = (right - left).coerceAtLeast(1)
        val height: Int get() = (bottom - top).coerceAtLeast(1)
    }

    data class SnapResult(
        val edge: String,
        val offsetPercent: Int,
        val targetX: Int,
        val targetY: Int,
    )

    data class CameraCutoutSpec(
        val hasCutout: Boolean,
        val leftPx: Int,
        val topPx: Int,
        val rightPx: Int,
        val bottomPx: Int,
    ) {
        val widthPx: Int get() = (rightPx - leftPx).coerceAtLeast(0)
        val heightPx: Int get() = (bottomPx - topPx).coerceAtLeast(0)
        val centerXPx: Int get() = (leftPx + rightPx) / 2
        val centerYPx: Int get() = (topPx + bottomPx) / 2
    }

    data class TopNotchPlacement(
        val usesCutout: Boolean,
        val yPx: Int,
        val pillHeightPx: Int,
        val cameraSpacerWidthPx: Int,
        val glorySizePx: Int,
        val textSp: Float,
    )

    enum class StretchDirection {
        GROW_LEFT,
        GROW_RIGHT,
    }

    fun sanitizeSizeDp(sizeDp: Int): Int =
        sizeDp.coerceIn(MIN_SIZE_DP, MAX_SIZE_DP)

    /**
     * Unified scale factor shared by both Top Notch and Side Ball:
     * 40dp -> 0.833x, 48dp -> 1.0x, 64dp -> 1.333x.
     */
    fun scaleFactor(sizeDp: Int): Float =
        sanitizeSizeDp(sizeDp).toFloat() / DEFAULT_SIZE_DP.toFloat()

    fun ballDiameterDp(sizeDp: Int): Int = sanitizeSizeDp(sizeDp)

    fun ballGlorySizeDp(sizeDp: Int): Int =
        (sanitizeSizeDp(sizeDp) * 0.72f).roundToInt().coerceAtLeast(26)

    /**
     * Computes camera-hugging Top Notch placement (Image 6).
     * When a real DisplayCutout exists, aligns the pill's vertical center directly with the
     * camera hole center and reserves a middle spacer so nothing is ever drawn over the camera.
     * When no cutout exists, falls back cleanly below the status bar.
     */
    fun computeTopNotchPlacement(
        sizeDp: Int,
        density: Float,
        statusBarTopPx: Int,
        cutout: CameraCutoutSpec,
    ): TopNotchPlacement {
        val d = density.coerceAtLeast(1f)
        val factor = scaleFactor(sizeDp)
        val basePillHeightPx = (34f * factor * d).roundToInt()
        val glorySizePx = (24f * factor * d).roundToInt().coerceAtLeast((20f * d).roundToInt())
        val textSp = (12.5f * factor).coerceIn(10.5f, 16.5f)

        if (cutout.hasCutout && cutout.widthPx > 0 && cutout.heightPx > 0) {
            val pillHeightPx = maxOf(basePillHeightPx, cutout.heightPx + (6f * d).roundToInt())
            val yPx = (cutout.centerYPx - pillHeightPx / 2).coerceAtLeast((2f * d).roundToInt())
            val cameraSpacerWidthPx = cutout.widthPx + (8f * d).roundToInt()
            return TopNotchPlacement(
                usesCutout = true,
                yPx = yPx,
                pillHeightPx = pillHeightPx,
                cameraSpacerWidthPx = cameraSpacerWidthPx,
                glorySizePx = glorySizePx,
                textSp = textSp,
            )
        }

        val fallbackY = maxOf(statusBarTopPx, (28f * d).roundToInt()) + (4f * d).roundToInt()
        return TopNotchPlacement(
            usesCutout = false,
            yPx = fallbackY,
            pillHeightPx = basePillHeightPx,
            cameraSpacerWidthPx = 0,
            glorySizePx = glorySizePx,
            textSp = textSp,
        )
    }

    /**
     * Safe area rectangle where the Side Ball's top-left corner may sit.
     * Stays clear of status bar, camera cutout, gesture nav bar, rounded corners, and 4dp edge margin.
     */
    fun computeSafeBallRect(
        screenWidthPx: Int,
        screenHeightPx: Int,
        statusBarTopPx: Int,
        cutoutTopPx: Int,
        navBarBottomPx: Int,
        ballSizePx: Int,
        edgeMarginPx: Int,
    ): SafeRect {
        val left = edgeMarginPx
        val right = (screenWidthPx - edgeMarginPx - ballSizePx).coerceAtLeast(left)
        val top = maxOf(statusBarTopPx, cutoutTopPx) + edgeMarginPx
        val bottom = (screenHeightPx - navBarBottomPx - edgeMarginPx - ballSizePx).coerceAtLeast(top)
        return SafeRect(left = left, top = top, right = right, bottom = bottom)
    }

    /**
     * Snaps a released ball position (top-left x, y) to the nearest of the 4 screen edges
     * (left, right, top, bottom). Never stays in the middle of the screen.
     */
    fun resolveSnapEdge(
        xPx: Int,
        yPx: Int,
        safe: SafeRect,
    ): SnapResult {
        val clampedX = xPx.coerceIn(safe.left, safe.right)
        val clampedY = yPx.coerceIn(safe.top, safe.bottom)

        val distLeft = abs(clampedX - safe.left)
        val distRight = abs(safe.right - clampedX)
        val distTop = abs(clampedY - safe.top)
        val distBottom = abs(safe.bottom - clampedY)

        val minDist = minOf(distLeft, distRight, distTop, distBottom)
        return when (minDist) {
            distLeft -> {
                val pct = (((clampedY - safe.top).toFloat() / safe.height.toFloat()) * 100f)
                    .roundToInt().coerceIn(0, 100)
                SnapResult(NotchConfig.EDGE_LEFT, pct, safe.left, clampedY)
            }
            distRight -> {
                val pct = (((clampedY - safe.top).toFloat() / safe.height.toFloat()) * 100f)
                    .roundToInt().coerceIn(0, 100)
                SnapResult(NotchConfig.EDGE_RIGHT, pct, safe.right, clampedY)
            }
            distTop -> {
                val pct = (((clampedX - safe.left).toFloat() / safe.width.toFloat()) * 100f)
                    .roundToInt().coerceIn(0, 100)
                SnapResult(NotchConfig.EDGE_TOP, pct, clampedX, safe.top)
            }
            else -> {
                val pct = (((clampedX - safe.left).toFloat() / safe.width.toFloat()) * 100f)
                    .roundToInt().coerceIn(0, 100)
                SnapResult(NotchConfig.EDGE_BOTTOM, pct, clampedX, safe.bottom)
            }
        }
    }

    /**
     * Restores exact (x, y) coordinates from persisted (edge, offsetPercent) inside the current safe area.
     */
    fun positionForEdgeAndPercent(
        edge: String,
        offsetPercent: Int,
        safe: SafeRect,
    ): Pair<Int, Int> {
        val p = offsetPercent.coerceIn(0, 100) / 100f
        return when (NotchJsonCodec.sanitizeBallEdge(edge)) {
            NotchConfig.EDGE_LEFT -> safe.left to (safe.top + (safe.height * p).roundToInt()).coerceIn(safe.top, safe.bottom)
            NotchConfig.EDGE_TOP -> (safe.left + (safe.width * p).roundToInt()).coerceIn(safe.left, safe.right) to safe.top
            NotchConfig.EDGE_BOTTOM -> (safe.left + (safe.width * p).roundToInt()).coerceIn(safe.left, safe.right) to safe.bottom
            else -> safe.right to (safe.top + (safe.height * p).roundToInt()).coerceIn(safe.top, safe.bottom)
        }
    }

    /**
     * Determines which direction the Side Ball stretches lengthwise for Glory messages:
     * - Left edge -> grows right
     * - Right edge -> grows left
     * - Top or bottom edge -> grows horizontally toward the side with more room
     */
    fun resolveStretchDirection(
        edge: String,
        offsetPercent: Int,
    ): StretchDirection = when (NotchJsonCodec.sanitizeBallEdge(edge)) {
        NotchConfig.EDGE_LEFT -> StretchDirection.GROW_RIGHT
        NotchConfig.EDGE_RIGHT -> StretchDirection.GROW_LEFT
        else -> if (offsetPercent <= 50) StretchDirection.GROW_RIGHT else StretchDirection.GROW_LEFT
    }

    /**
     * Fixed 10-second silent idle fade rule (Section 6.2).
     */
    fun shouldEnterIdleFade(
        placementMode: String,
        isExpanded: Boolean,
        isDragging: Boolean,
        hasActiveMessage: Boolean,
        isScreenInteractive: Boolean,
        nowMs: Long,
        lastInteractionMs: Long,
    ): Boolean {
        if (placementMode != NotchConfig.PLACEMENT_SIDE) return false
        if (isExpanded || isDragging || hasActiveMessage || !isScreenInteractive) return false
        return (nowMs - lastInteractionMs) >= IDLE_FADE_DELAY_MS
    }
}
