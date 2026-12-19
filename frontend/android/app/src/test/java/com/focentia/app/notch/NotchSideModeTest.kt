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
        // Active message / expanded / dragging / Top mode -> never fade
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
        assertFalse(
            NotchSideGeometry.shouldEnterIdleFade(
                placementMode = NotchConfig.PLACEMENT_TOP,
                isExpanded = false,
                isDragging = false,
                hasActiveMessage = false,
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
    fun cameraHuggingTopNotchReservesCameraZoneAndUsesLowerOffset() {
        val cutout = NotchSideGeometry.CameraCutoutSpec(
            hasCutout = true,
            leftPx = 500,
            topPx = 24,
            rightPx = 580,
            bottomPx = 104,
        )
        val withCutout = NotchSideGeometry.computeTopNotchPlacement(
            sizeDp = 48,
            density = 3f,
            statusBarTopPx = 108,
            cutout = cutout,
        )
        assertTrue(withCutout.usesCutout)
        assertTrue(withCutout.cameraSpacerWidthPx >= cutout.widthPx + 48)
        val pillCenterY = withCutout.yPx + withCutout.pillHeightPx / 2
        assertTrue(kotlin.math.abs(pillCenterY - cutout.centerYPx - 12) <= 2)

        val noCutout = NotchSideGeometry.computeTopNotchPlacement(
            sizeDp = 48,
            density = 3f,
            statusBarTopPx = 90,
            cutout = NotchSideGeometry.CameraCutoutSpec(false, 0, 0, 0, 0),
        )
        assertFalse(noCutout.usesCutout)
        assertEquals(0, noCutout.cameraSpacerWidthPx)
        // Fixed 15dp top offset without cutout (never derived from statusBarTopPx).
        assertEquals(45, noCutout.yPx)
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
            put("placementMode", "side")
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
}
