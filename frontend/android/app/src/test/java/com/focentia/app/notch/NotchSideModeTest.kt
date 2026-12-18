package com.focentia.app.notch

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NotchSideModeTest {

    @Test
    fun resolveSnapSideAlwaysSnapsToNearestEdge() {
        assertEquals(NotchConfig.DOCK_LEFT, NotchSideGeometry.resolveSnapSide(100f, 1080))
        assertEquals(NotchConfig.DOCK_LEFT, NotchSideGeometry.resolveSnapSide(539f, 1080))
        assertEquals(NotchConfig.DOCK_RIGHT, NotchSideGeometry.resolveSnapSide(540f, 1080))
        assertEquals(NotchConfig.DOCK_RIGHT, NotchSideGeometry.resolveSnapSide(950f, 1080))
    }

    @Test
    fun safeVerticalBoundsClampsAboveStatusAndBelowNavBar() {
        val bounds = NotchSideGeometry.computeSafeVerticalBounds(
            screenHeightPx = 2400,
            statusBarTopPx = 90,
            cutoutTopPx = 110,
            navBarBottomPx = 120,
            buttonHeightPx = 160,
            topExtraPx = 30,
            bottomExtraPx = 60,
        )
        assertEquals(140, bounds.minY)
        assertEquals(2060, bounds.maxY)
        assertEquals(140, NotchSideGeometry.clampY(-50, bounds))
        assertEquals(2060, NotchSideGeometry.clampY(2390, bounds))
        assertEquals(140, NotchSideGeometry.percentToY(0, bounds))
        assertEquals(2060, NotchSideGeometry.percentToY(100, bounds))
        assertEquals(50, NotchSideGeometry.yToPercent(1100, bounds))
    }

    @Test
    fun idleFadeRespectsDelayAndActiveStates() {
        val sideCfg = NotchConfig(
            enabled = true,
            placementMode = NotchConfig.PLACEMENT_SIDE,
            idleFadeEnabled = true,
            idleFadeDelaySec = 12,
        )
        assertEquals(12_000L, NotchSideGeometry.resolveIdleFadeDelayMs(12))
        assertEquals(8_000L, NotchSideGeometry.resolveIdleFadeDelayMs(8))
        assertEquals(15_000L, NotchSideGeometry.resolveIdleFadeDelayMs(15))
        assertEquals(12_000L, NotchSideGeometry.resolveIdleFadeDelayMs(999))

        // Before 12s -> false
        assertFalse(
            NotchSideGeometry.shouldEnterIdleFade(
                cfg = sideCfg,
                isExpanded = false,
                isDragging = false,
                hasActiveMessage = false,
                isScreenInteractive = true,
                nowMs = 11_500L,
                lastInteractionMs = 0L,
            )
        )
        // At 12s -> true
        assertTrue(
            NotchSideGeometry.shouldEnterIdleFade(
                cfg = sideCfg,
                isExpanded = false,
                isDragging = false,
                hasActiveMessage = false,
                isScreenInteractive = true,
                nowMs = 12_000L,
                lastInteractionMs = 0L,
            )
        )
        // Active message -> never fade
        assertFalse(
            NotchSideGeometry.shouldEnterIdleFade(
                cfg = sideCfg,
                isExpanded = false,
                isDragging = false,
                hasActiveMessage = true,
                isScreenInteractive = true,
                nowMs = 30_000L,
                lastInteractionMs = 0L,
            )
        )
        // Expanded or dragging -> never fade
        assertFalse(
            NotchSideGeometry.shouldEnterIdleFade(
                cfg = sideCfg,
                isExpanded = true,
                isDragging = false,
                hasActiveMessage = false,
                isScreenInteractive = true,
                nowMs = 30_000L,
                lastInteractionMs = 0L,
            )
        )
        // Top mode -> never fade
        assertFalse(
            NotchSideGeometry.shouldEnterIdleFade(
                cfg = sideCfg.copy(placementMode = NotchConfig.PLACEMENT_TOP),
                isExpanded = false,
                isDragging = false,
                hasActiveMessage = false,
                isScreenInteractive = true,
                nowMs = 30_000L,
                lastInteractionMs = 0L,
            )
        )
    }

    @Test
    fun configJsonRoundTripAndLegacyDefaults() {
        val legacyJson = JSONObject().apply {
            put("enabled", true)
            put("pillSize", "medium")
        }
        val fromLegacy = NotchJsonCodec.configFromJson(legacyJson)
        assertEquals(NotchConfig.PLACEMENT_TOP, fromLegacy.placementMode)
        assertEquals(NotchConfig.STYLE_FULL, fromLegacy.displayStyle)
        assertEquals(NotchConfig.DOCK_RIGHT, fromLegacy.sideDock)
        assertEquals(38, fromLegacy.sideVerticalPercent)
        assertTrue(fromLegacy.idleFadeEnabled)
        assertEquals(12, fromLegacy.idleFadeDelaySec)

        val custom = NotchConfig(
            enabled = true,
            placementMode = NotchConfig.PLACEMENT_SIDE,
            displayStyle = NotchConfig.STYLE_BUTTON_ONLY,
            sideDock = NotchConfig.DOCK_LEFT,
            sideVerticalPercent = 72,
            idleFadeEnabled = false,
            idleFadeDelaySec = 15,
        )
        val roundTripped = NotchJsonCodec.configFromJson(NotchJsonCodec.configToJson(custom))
        assertEquals(NotchConfig.PLACEMENT_SIDE, roundTripped.placementMode)
        assertEquals(NotchConfig.STYLE_BUTTON_ONLY, roundTripped.displayStyle)
        assertEquals(NotchConfig.DOCK_LEFT, roundTripped.sideDock)
        assertEquals(72, roundTripped.sideVerticalPercent)
        assertFalse(roundTripped.idleFadeEnabled)
        assertEquals(15, roundTripped.idleFadeDelaySec)
    }

    @Test
    fun buttonSizesStayWithinErgonomicRange() {
        assertEquals(40, NotchSideGeometry.buttonSizeDp(NotchConfig.PILL_SIZE_LOW))
        assertEquals(44, NotchSideGeometry.buttonSizeDp(NotchConfig.PILL_SIZE_SMALL))
        assertEquals(48, NotchSideGeometry.buttonSizeDp(NotchConfig.PILL_SIZE_MEDIUM))
        assertEquals(52, NotchSideGeometry.buttonSizeDp(NotchConfig.PILL_SIZE_HIGH))
    }
}
