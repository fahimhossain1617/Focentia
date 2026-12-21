package com.focentia.app.notch

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.roundToInt

class NotchSideModeTest {

    private val safeRect = NotchSideGeometry.computeSafeBallRect(
        screenWidthPx = 1080,
        screenHeightPx = 2400,
        statusBarTopPx = 90,
        cutoutTopPx = 110,
        navBarBottomPx = 120,
        ballSizePx = 144,
        edgeMarginPx = 12,
    )

    @Test
    fun safeBallRectClampsInsideStatusCutoutAndNavBar() {
        assertEquals(12, safeRect.left)
        assertEquals(122, safeRect.top)
        assertEquals(924, safeRect.right)
        assertEquals(2124, safeRect.bottom)
    }

    @Test
    fun resolveSnapEdgeSnapsToNearestOfFourEdges() {
        // Near left
        val leftSnap = NotchSideGeometry.resolveSnapEdge(140, 1000, safeRect)
        assertEquals(NotchConfig.EDGE_LEFT, leftSnap.edge)
        assertEquals(safeRect.left, leftSnap.targetX)

        // Near right
        val rightSnap = NotchSideGeometry.resolveSnapEdge(820, 1000, safeRect)
        assertEquals(NotchConfig.EDGE_RIGHT, rightSnap.edge)
        assertEquals(safeRect.right, rightSnap.targetX)

        // Near top
        val topSnap = NotchSideGeometry.resolveSnapEdge(520, 160, safeRect)
        assertEquals(NotchConfig.EDGE_TOP, topSnap.edge)
        assertEquals(safeRect.top, topSnap.targetY)

        // Near bottom
        val bottomSnap = NotchSideGeometry.resolveSnapEdge(520, 2080, safeRect)
        assertEquals(NotchConfig.EDGE_BOTTOM, bottomSnap.edge)
        assertEquals(safeRect.bottom, bottomSnap.targetY)
    }

    @Test
    fun fixedTenSecondIdleFadeTiming() {
        assertEquals(10_000L, NotchSideGeometry.IDLE_FADE_DELAY_MS)

        // Before 10s -> false
        assertFalse(
            NotchSideGeometry.shouldEnterIdleFade(
                placementMode = NotchConfig.PLACEMENT_SIDE,
                isExpanded = false,
                isDragging = false,
                hasActiveMessage = false,
                isScreenInteractive = true,
                nowMs = 9_999L,
                lastInteractionMs = 0L,
            )
        )
        // At 10s -> true
        assertTrue(
            NotchSideGeometry.shouldEnterIdleFade(
                placementMode = NotchConfig.PLACEMENT_SIDE,
                isExpanded = false,
                isDragging = false,
                hasActiveMessage = false,
                isScreenInteractive = true,
                nowMs = 10_000L,
                lastInteractionMs = 0L,
            )
        )
        // Active message / expanded / dragging -> never fade
        assertFalse(
            NotchSideGeometry.shouldEnterIdleFade(
                placementMode = NotchConfig.PLACEMENT_SIDE,
                isExpanded = false,
                isDragging = false,
                hasActiveMessage = true,
                isScreenInteractive = true,
                nowMs = 25_000L,
                lastInteractionMs = 0L,
            )
        )
    }

    @Test
    fun sizeScalingClampsWithinFortyToSixtyFourDp() {
        assertEquals(40, NotchSideGeometry.sanitizeSizeDp(20))
        assertEquals(48, NotchSideGeometry.sanitizeSizeDp(48))
        assertEquals(64, NotchSideGeometry.sanitizeSizeDp(120))
        assertEquals(1.0f, NotchSideGeometry.scaleFactor(48), 0.001f)
        assertTrue(NotchSideGeometry.scaleFactor(40) in 0.80f..0.86f)
        assertTrue(NotchSideGeometry.scaleFactor(64) in 1.30f..1.36f)
    }

    @Test
    fun sideBallUsesUniformDiameterAndSeventyTwoPercentGloryAtEverySliderValue() {
        listOf(40, 48, 64).forEach { sizeDp ->
            assertEquals(sizeDp, NotchSideGeometry.ballDiameterDp(sizeDp))
            assertEquals((sizeDp * 0.72f).roundToInt(), NotchSideGeometry.ballGlorySizeDp(sizeDp))
        }
    }

    @Test
    fun stretchDirectionGrowsAwayFromEdge() {
        assertEquals(
            NotchSideGeometry.StretchDirection.GROW_RIGHT,
            NotchSideGeometry.resolveStretchDirection(NotchConfig.EDGE_LEFT, 50)
        )
        assertEquals(
            NotchSideGeometry.StretchDirection.GROW_LEFT,
            NotchSideGeometry.resolveStretchDirection(NotchConfig.EDGE_RIGHT, 50)
        )
        assertEquals(
            NotchSideGeometry.StretchDirection.GROW_RIGHT,
            NotchSideGeometry.resolveStretchDirection(NotchConfig.EDGE_TOP, 25)
        )
        assertEquals(
            NotchSideGeometry.StretchDirection.GROW_LEFT,
            NotchSideGeometry.resolveStretchDirection(NotchConfig.EDGE_BOTTOM, 75)
        )
    }

    @Test
    fun legacyV1SettingsMigrateSafelyAndForceTogglesOn() {
        val v1Json = JSONObject().apply {
            put("enabled", true)
            // v1.1.35 users may have selected the retired Android Top Notch.
            put("placementMode", "top")
            put("displayStyle", "button_only")
            put("sideDock", "left")
            put("sideVerticalPercent", 65)
            put("idleFadeEnabled", false)
            put("idleFadeDelaySec", 15)
            put("pillSize", "high")
            put("showGlory", false)
            put("gloryMovement", false)
            put("showTasks", false)
            put("showFocusTimer", false)
        }
        val migrated = NotchJsonCodec.configFromJson(v1Json)
        assertTrue(migrated.enabled)
        assertEquals(NotchConfig.PLACEMENT_SIDE, migrated.placementMode)
        assertEquals(NotchConfig.EDGE_LEFT, migrated.ballEdge)
        assertEquals(65, migrated.ballOffsetPercent)
        assertEquals(60, migrated.sizeScale)
        // All four removed toggles are permanently ON
        assertTrue(migrated.showGlory)
        assertTrue(migrated.gloryMovement)
        assertTrue(migrated.showTasks)
        assertTrue(migrated.showFocusTimer)
    }

    @Test
    fun androidConfigAlwaysSerializesAndRestoresSideNotchOnly() {
        val legacyTop = JSONObject().apply {
            put("enabled", false)
            put("placementMode", "top")
            put("ballEdge", "left")
            put("ballOffsetPercent", 72)
            put("sizeScale", 56)
            put("weatherCity", "Cumilla")
        }

        val migrated = NotchJsonCodec.configFromJson(legacyTop)
        assertEquals(NotchConfig.PLACEMENT_SIDE, migrated.placementMode)
        assertEquals(NotchConfig.EDGE_LEFT, migrated.ballEdge)
        assertEquals(72, migrated.ballOffsetPercent)
        assertEquals(56, migrated.sizeScale)
        assertEquals("Cumilla", migrated.weatherCity)
        assertEquals(
            NotchConfig.PLACEMENT_SIDE,
            NotchJsonCodec.configToJson(migrated).getString("placementMode"),
        )
    }

    @Test
    fun sideMessageQueueShowsOneMessageAtATimeAndRestoresQueuedMessage() {
        val queue = NotchMessageQueue()
        val now = 10_000L
        queue.enqueue(
            NotchMessageQueue.MessageItem(
                id = "water",
                text = "Drink water.",
                mood = NotchGloryMood.DRINKING,
                enqueuedAtMs = now,
            ),
            nowMs = now,
        )
        queue.enqueue(
            NotchMessageQueue.MessageItem(
                id = "tip",
                text = "One small task now.",
                mood = NotchGloryMood.ENCOURAGING,
                enqueuedAtMs = now + 1,
            ),
            nowMs = now + 1,
        )

        val water = queue.activeDisplay()
        assertEquals("water", water?.item?.id)
        assertEquals(1, queue.pendingCount())
        val tip = queue.tick(water!!.holdUntilMs)
        assertEquals("tip", tip?.item?.id)
        assertEquals(0, queue.pendingCount())
    }

    @Test
    fun sideBubbleOpensOnInnerSideForAllFourEdgesWithoutClipping() {
        val ballPx = 144
        val bubbleW = 360
        val bubbleH = 160
        val gap = 18

        // Left edge -> bubble to the right of ball, height expands to max(ballPx, bubbleH)
        val leftPos = NotchSideGeometry.positionForEdgeAndPercent(NotchConfig.EDGE_LEFT, 50, safeRect)
        val leftBounds = NotchSideGeometry.resolveSideBubbleWindowBounds(
            edge = NotchConfig.EDGE_LEFT,
            ballX = leftPos.first,
            ballY = leftPos.second,
            ballPx = ballPx,
            showingBubble = true,
            bubbleWidth = bubbleW,
            bubbleHeight = bubbleH,
            gapPx = gap,
            safe = safeRect,
            screenWidthPx = 1080,
            edgeMarginPx = 12,
        )
        assertTrue(leftBounds.bubbleLocalX > leftBounds.ballLocalX)
        assertEquals(ballPx + gap + bubbleW, leftBounds.winWidth)
        assertEquals(bubbleH, leftBounds.winHeight)

        // Right edge -> bubble to the left of ball
        val rightPos = NotchSideGeometry.positionForEdgeAndPercent(NotchConfig.EDGE_RIGHT, 50, safeRect)
        val rightBounds = NotchSideGeometry.resolveSideBubbleWindowBounds(
            edge = NotchConfig.EDGE_RIGHT,
            ballX = rightPos.first,
            ballY = rightPos.second,
            ballPx = ballPx,
            showingBubble = true,
            bubbleWidth = bubbleW,
            bubbleHeight = bubbleH,
            gapPx = gap,
            safe = safeRect,
            screenWidthPx = 1080,
            edgeMarginPx = 12,
        )
        assertTrue(rightBounds.bubbleLocalX < rightBounds.ballLocalX)
        assertEquals(rightPos.first, rightBounds.winX + rightBounds.ballLocalX)

        // Top edge -> bubble below ball
        val topPos = NotchSideGeometry.positionForEdgeAndPercent(NotchConfig.EDGE_TOP, 50, safeRect)
        val topBounds = NotchSideGeometry.resolveSideBubbleWindowBounds(
            edge = NotchConfig.EDGE_TOP,
            ballX = topPos.first,
            ballY = topPos.second,
            ballPx = ballPx,
            showingBubble = true,
            bubbleWidth = bubbleW,
            bubbleHeight = bubbleH,
            gapPx = gap,
            safe = safeRect,
            screenWidthPx = 1080,
            edgeMarginPx = 12,
        )
        assertTrue(topBounds.bubbleLocalY > topBounds.ballLocalY)
        assertEquals(ballPx + gap + bubbleH, topBounds.winHeight)

        // Bottom edge -> bubble above ball
        val bottomPos = NotchSideGeometry.positionForEdgeAndPercent(NotchConfig.EDGE_BOTTOM, 50, safeRect)
        val bottomBounds = NotchSideGeometry.resolveSideBubbleWindowBounds(
            edge = NotchConfig.EDGE_BOTTOM,
            ballX = bottomPos.first,
            ballY = bottomPos.second,
            ballPx = ballPx,
            showingBubble = true,
            bubbleWidth = bubbleW,
            bubbleHeight = bubbleH,
            gapPx = gap,
            safe = safeRect,
            screenWidthPx = 1080,
            edgeMarginPx = 12,
        )
        assertTrue(bottomBounds.bubbleLocalY < bottomBounds.ballLocalY)
        assertEquals(bottomPos.second, bottomBounds.winY + bottomBounds.ballLocalY)
    }
}
