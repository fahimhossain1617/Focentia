package com.focentia.app.notch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.roundToInt

class NotchCompactSizingTest {

    @Test
    fun default412dpPhoneWithCutoutIsCompactAndUnderHardCap() {
        val density = 2.625f // 412dp -> 1080px
        val screenWidthPx = (412f * density).roundToInt()
        val cutout = NotchSideGeometry.CameraCutoutSpec(
            hasCutout = true,
            leftPx = screenWidthPx / 2 - (12f * density).roundToInt(),
            topPx = (8f * density).roundToInt(),
            rightPx = screenWidthPx / 2 + (12f * density).roundToInt(),
            bottomPx = (32f * density).roundToInt(), // 24dp cutout height
        )

        val place = NotchSideGeometry.computeTopNotchPlacement(
            sizeDp = NotchConfig.DEFAULT_SIZE_DP,
            density = density,
            statusBarTopPx = (44f * density).roundToInt(), // Android 13 bigger inset
            cutout = cutout,
            screenWidthPx = screenWidthPx,
        )

        val heightDp = place.pillHeightPx / density
        val widthDp = place.pillWidthPx / density
        val gloryDp = place.glorySizePx / density

        assertTrue(place.usesCutout)
        assertTrue("Expected compact height 32..38dp, got $heightDp", heightDp in 32f..38f)
        assertTrue("Expected hard cap <= 40dp, got $heightDp", heightDp <= 40.5f)
        assertTrue("Expected height <= cutout+10dp (34dp), got $heightDp", heightDp <= 34.5f)
        assertTrue("Expected width ~40% (155..175dp), got $widthDp", widthDp in 155f..175f)
        assertTrue("Expected Glory ~75% of pill height, got $gloryDp vs $heightDp", gloryDp in (heightDp * 0.65f)..(heightDp * 0.85f))
        assertTrue("Expected text 13..14sp, got ${place.textSp}", place.textSp in 13.0f..14.0f)
    }

    @Test
    fun largeStatusBarInsetAndMaxSliderNeverExceeds40dpHardCap() {
        val densities = listOf(2.0f, 2.625f, 3.0f, 3.5f) // API 33/34/35 & large display scaling
        val statusBarInDps = listOf(24, 36, 48, 60)

        for (d in densities) {
            val screenWidthPx = (412f * d).roundToInt()
            for (sbDp in statusBarInDps) {
                val placeNoCutout = NotchSideGeometry.computeTopNotchPlacement(
                    sizeDp = NotchConfig.MAX_SIZE_DP,
                    density = d,
                    statusBarTopPx = (sbDp * d).roundToInt(),
                    cutout = NotchSideGeometry.CameraCutoutSpec(false, 0, 0, 0, 0),
                    screenWidthPx = screenWidthPx,
                )
                val heightDp = placeNoCutout.pillHeightPx / d
                val topOffsetDp = placeNoCutout.yPx / d
                assertTrue("Hard cap violated at density=$d sb=$sbDp: $heightDp", heightDp <= 40.5f)
                assertEquals("No-cutout top offset must stay fixed at 15dp", 15f, topOffsetDp, 1.0f)
            }
        }
    }

    @Test
    fun oversizedCutoutStillRespects40dpHardCap() {
        val density = 3.0f
        val tallCutout = NotchSideGeometry.CameraCutoutSpec(
            hasCutout = true,
            leftPx = 500,
            topPx = 0,
            rightPx = 580,
            bottomPx = (52f * density).roundToInt(), // OEM oversized bounding rect
        )
        val place = NotchSideGeometry.computeTopNotchPlacement(
            sizeDp = NotchConfig.DEFAULT_SIZE_DP,
            density = density,
            statusBarTopPx = (52f * density).roundToInt(),
            cutout = tallCutout,
            screenWidthPx = (412f * density).roundToInt(),
        )
        val heightDp = place.pillHeightPx / density
        assertTrue("Oversized cutout must not exceed 40dp cap: $heightDp", heightDp <= 40.5f)
    }
}
