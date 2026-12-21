package com.focentia.app.notch

import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Pure, JVM-testable geometry and idle-fade logic for Focentia Notch v2:
 * - Unified size scaling (40..64 dp, default 48 dp -> ~0.83x..1.33x)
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

    enum class StretchDirection {
        GROW_LEFT,
        GROW_RIGHT,
    }

    fun sanitizeSizeDp(sizeDp: Int): Int =
        sizeDp.coerceIn(MIN_SIZE_DP, MAX_SIZE_DP)

    /** 40dp -> 0.833x, 48dp -> 1.0x, 64dp -> 1.333x. */
    fun scaleFactor(sizeDp: Int): Float =
        sanitizeSizeDp(sizeDp).toFloat() / DEFAULT_SIZE_DP.toFloat()

    fun ballDiameterDp(sizeDp: Int): Int = sanitizeSizeDp(sizeDp)

    fun ballGlorySizeDp(sizeDp: Int): Int =
        (sanitizeSizeDp(sizeDp) * 0.72f).roundToInt().coerceAtLeast(26)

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

    data class SideBubbleWindowBounds(
        val winX: Int,
        val winY: Int,
        val winWidth: Int,
        val winHeight: Int,
        val ballLocalX: Int,
        val ballLocalY: Int,
        val bubbleLocalX: Int,
        val bubbleLocalY: Int,
        val bubbleOnInnerSide: Boolean,
    )

    /**
     * Computes exact WindowManager bounds and child offsets for the Side Notch ball
     * plus its optional adjacent message bubble on ALL 4 docked edges (left, right, top, bottom).
     * The bubble always opens toward the inner side of the screen (away from the docked edge),
     * and the ball stays anchored at its exact (ballX, ballY) coordinate without clipping.
     */
    fun resolveSideBubbleWindowBounds(
        edge: String,
        ballX: Int,
        ballY: Int,
        ballPx: Int,
        showingBubble: Boolean,
        bubbleWidth: Int,
        bubbleHeight: Int,
        gapPx: Int,
        safe: SafeRect,
        screenWidthPx: Int,
        edgeMarginPx: Int,
    ): SideBubbleWindowBounds {
        if (!showingBubble || bubbleWidth <= 0 || bubbleHeight <= 0) {
            return SideBubbleWindowBounds(
                winX = ballX,
                winY = ballY,
                winWidth = ballPx,
                winHeight = ballPx,
                ballLocalX = 0,
                ballLocalY = 0,
                bubbleLocalX = 0,
                bubbleLocalY = 0,
                bubbleOnInnerSide = true,
            )
        }

        return when (NotchJsonCodec.sanitizeBallEdge(edge)) {
            NotchConfig.EDGE_LEFT -> {
                val winH = maxOf(ballPx, bubbleHeight)
                val maxY = (safe.bottom + ballPx - winH).coerceAtLeast(safe.top)
                val winY = (ballY - (winH - ballPx) / 2).coerceIn(safe.top, maxY)
                SideBubbleWindowBounds(
                    winX = ballX,
                    winY = winY,
                    winWidth = ballPx + gapPx + bubbleWidth,
                    winHeight = winH,
                    ballLocalX = 0,
                    ballLocalY = (ballY - winY).coerceIn(0, winH - ballPx),
                    bubbleLocalX = ballPx + gapPx,
                    bubbleLocalY = ((winH - bubbleHeight) / 2).coerceAtLeast(0),
                    bubbleOnInnerSide = true,
                )
            }
            NotchConfig.EDGE_RIGHT -> {
                val winH = maxOf(ballPx, bubbleHeight)
                val maxY = (safe.bottom + ballPx - winH).coerceAtLeast(safe.top)
                val winY = (ballY - (winH - ballPx) / 2).coerceIn(safe.top, maxY)
                val winW = ballPx + gapPx + bubbleWidth
                val winX = (ballX - gapPx - bubbleWidth).coerceAtLeast(edgeMarginPx)
                SideBubbleWindowBounds(
                    winX = winX,
                    winY = winY,
                    winWidth = winW,
                    winHeight = winH,
                    ballLocalX = (ballX - winX).coerceIn(0, winW - ballPx),
                    ballLocalY = (ballY - winY).coerceIn(0, winH - ballPx),
                    bubbleLocalX = 0,
                    bubbleLocalY = ((winH - bubbleHeight) / 2).coerceAtLeast(0),
                    bubbleOnInnerSide = true,
                )
            }
            NotchConfig.EDGE_TOP -> {
                // Inner side is BELOW the ball
                val winW = maxOf(ballPx, bubbleWidth)
                val maxWinX = (screenWidthPx - edgeMarginPx - winW).coerceAtLeast(edgeMarginPx)
                val winX = (ballX - (winW - ballPx) / 2).coerceIn(edgeMarginPx, maxWinX)
                val winH = ballPx + gapPx + bubbleHeight
                SideBubbleWindowBounds(
                    winX = winX,
                    winY = ballY,
                    winWidth = winW,
                    winHeight = winH,
                    ballLocalX = (ballX - winX).coerceIn(0, winW - ballPx),
                    ballLocalY = 0,
                    bubbleLocalX = ((winW - bubbleWidth) / 2).coerceAtLeast(0),
                    bubbleLocalY = ballPx + gapPx,
                    bubbleOnInnerSide = true,
                )
            }
            else -> {
                // EDGE_BOTTOM: Inner side is ABOVE the ball
                val winW = maxOf(ballPx, bubbleWidth)
                val maxWinX = (screenWidthPx - edgeMarginPx - winW).coerceAtLeast(edgeMarginPx)
                val winX = (ballX - (winW - ballPx) / 2).coerceIn(edgeMarginPx, maxWinX)
                val winH = ballPx + gapPx + bubbleHeight
                val winY = (ballY - gapPx - bubbleHeight).coerceAtLeast(safe.top)
                SideBubbleWindowBounds(
                    winX = winX,
                    winY = winY,
                    winWidth = winW,
                    winHeight = winH,
                    ballLocalX = (ballX - winX).coerceIn(0, winW - ballPx),
                    ballLocalY = (ballY - winY).coerceIn(0, winH - ballPx),
                    bubbleLocalX = ((winW - bubbleWidth) / 2).coerceAtLeast(0),
                    bubbleLocalY = 0,
                    bubbleOnInnerSide = true,
                )
            }
        }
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
