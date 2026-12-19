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

    /** Compact phone top-notch hard bounds (Part 2). */
    const val MIN_TOP_PILL_HEIGHT_DP = 32f
    const val DEFAULT_TOP_PILL_HEIGHT_DP = 37f
    const val MAX_TOP_PILL_HEIGHT_DP = 40f
    /** The compact pill sits 4dp lower than v1.1.32 without changing its dimensions. */
    const val DEFAULT_TOP_OFFSET_DP = 15f
    const val TOP_WIDTH_FRACTION = 0.40f
    const val MIN_TOP_WIDTH_DP = 148f
    const val MAX_TOP_WIDTH_DP = 200f
    const val GLORY_HEIGHT_RATIO = 0.75f
    const val CUTOUT_HEIGHT_ALLOWANCE_DP = 10f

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
        val pillWidthPx: Int,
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
     * Computes compact camera-hugging Top Notch placement (Part 2).
     *
     * Rules:
     * - Idle/collapsed height is HARD-CAPPED at 40 dp (default ~37 dp on 412 dp phone).
     * - Never derives height from statusBarTopPx * factor (Android 13+ reports larger insets).
     * - When a DisplayCutout exists, height is also capped at `cutout.heightPx + 10 dp`
     *   and placed 4dp below the former cutout-centered position.
     * - Without a cutout, uses a fixed 36-38 dp pill placed 15 dp from the top edge.
     * - Width is ~40% of screen width (~160-168 dp on a 412 dp phone).
     * - Glory diameter is ~75% of pill height (~28 dp).
     * - Text is 13-14 sp tabular digits.
     */
    fun computeTopNotchPlacement(
        sizeDp: Int,
        density: Float,
        statusBarTopPx: Int,
        cutout: CameraCutoutSpec,
        screenWidthPx: Int = (412f * density.coerceAtLeast(1f)).roundToInt(),
    ): TopNotchPlacement {
        val d = density.coerceAtLeast(1f)
        val factor = scaleFactor(sizeDp)
        val minHeightPx = (MIN_TOP_PILL_HEIGHT_DP * d).roundToInt()
        val maxHeightPx = (MAX_TOP_PILL_HEIGHT_DP * d).roundToInt()
        val desiredHeightPx = (DEFAULT_TOP_PILL_HEIGHT_DP * factor * d)
            .roundToInt()
            .coerceIn(minHeightPx, maxHeightPx)

        val safeScreenWidthPx = screenWidthPx.coerceAtLeast((320f * d).roundToInt())
        val baseWidthPx = (safeScreenWidthPx * TOP_WIDTH_FRACTION).roundToInt()
        val pillWidthPx = (baseWidthPx * (0.92f + 0.08f * factor))
            .roundToInt()
            .coerceIn((MIN_TOP_WIDTH_DP * d).roundToInt(), (MAX_TOP_WIDTH_DP * d).roundToInt())

        val textSp = (13.5f * (0.96f + 0.04f * factor)).coerceIn(13.0f, 14.0f)

        if (cutout.hasCutout && cutout.widthPx > 0 && cutout.heightPx > 0) {
            val cutoutCapPx = cutout.heightPx + (CUTOUT_HEIGHT_ALLOWANCE_DP * d).roundToInt()
            val pillHeightPx = minOf(desiredHeightPx, maxHeightPx, cutoutCapPx).coerceAtLeast(minHeightPx)
            val glorySizePx = (pillHeightPx * GLORY_HEIGHT_RATIO)
                .roundToInt()
                .coerceIn((24f * d).roundToInt(), pillHeightPx - (6f * d).roundToInt())
            val yPx = ((cutout.centerYPx - pillHeightPx / 2) + (4f * d).roundToInt())
                .coerceAtLeast((2f * d).roundToInt())
            // Camera width plus 8dp of protected space on both sides.
            val cameraSpacerWidthPx = cutout.widthPx + (16f * d).roundToInt()
            return TopNotchPlacement(
                usesCutout = true,
                yPx = yPx,
                pillHeightPx = pillHeightPx,
                pillWidthPx = pillWidthPx,
                cameraSpacerWidthPx = cameraSpacerWidthPx,
                glorySizePx = glorySizePx,
                textSp = textSp,
            )
        }

        val pillHeightPx = desiredHeightPx.coerceIn(minHeightPx, maxHeightPx)
        val glorySizePx = (pillHeightPx * GLORY_HEIGHT_RATIO)
            .roundToInt()
            .coerceIn((24f * d).roundToInt(), pillHeightPx - (6f * d).roundToInt())
        val fallbackY = (DEFAULT_TOP_OFFSET_DP * d).roundToInt()
        return TopNotchPlacement(
            usesCutout = false,
            yPx = fallbackY,
            pillHeightPx = pillHeightPx,
            pillWidthPx = pillWidthPx,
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
