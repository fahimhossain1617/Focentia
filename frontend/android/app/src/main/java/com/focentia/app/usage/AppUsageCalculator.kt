package com.focentia.app.usage

/**
 * Pure, framework-independent event model mirrored from Android UsageEvents.Event
 * so all foreground/background pairing logic can be thoroughly unit-tested on the JVM.
 */
enum class UsageEventKind {
    FOREGROUND,
    BACKGROUND,
    SCREEN_OFF,
}

data class SimpleUsageEvent(
    val packageName: String,
    val timestampMs: Long,
    val kind: UsageEventKind,
)

data class DayUsageTotals(
    val platformTimeMs: Map<String, Long>,
    val otherSocialMediaTimeMs: Long,
)

/**
 * Pairs foreground/background UsageEvents for a single local calendar day window
 * `[dayStartMs, dayEndMs]`.
 *
 * - Never relies on `totalTimeInForeground` interval buckets.
 * - Handles sessions that started before `dayStartMs` (via bounded lookback events) by clamping
 *   their start to `dayStartMs`.
 * - Closes active foreground sessions on background event, another app entering foreground,
 *   or screen-off / keyguard / shutdown events.
 * - If a session is still open at `dayEndMs` and `closeOpenAtEnd` is true (e.g., querying Today
 *   while the screen is interactive), closes it at `dayEndMs`.
 */
object AppUsageCalculator {

    fun calculateDayUsage(
        events: List<SimpleUsageEvent>,
        dayStartMs: Long,
        dayEndMs: Long,
        enabledPlatforms: Map<String, Boolean> = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { true },
        closeOpenAtEnd: Boolean = false,
    ): DayUsageTotals {
        if (dayEndMs <= dayStartMs) {
            return DayUsageTotals(
                platformTimeMs = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { 0L },
                otherSocialMediaTimeMs = 0L,
            )
        }

        val sorted = events.sortedBy { it.timestampMs }
        val totalsByPkg = mutableMapOf<String, Long>()

        var activePkg: String? = null
        var activeStartMs = 0L

        fun closeActive(endMs: Long) {
            val pkg = activePkg ?: return
            val clampedStart = maxOf(activeStartMs, dayStartMs)
            val clampedEnd = minOf(endMs, dayEndMs)
            if (clampedEnd > clampedStart) {
                totalsByPkg[pkg] = (totalsByPkg[pkg] ?: 0L) + (clampedEnd - clampedStart)
            }
            activePkg = null
            activeStartMs = 0L
        }

        for (ev in sorted) {
            if (ev.timestampMs > dayEndMs) break

            when (ev.kind) {
                UsageEventKind.FOREGROUND -> {
                    if (activePkg == ev.packageName) {
                        // Duplicate foreground event for the same package; keep original start.
                        continue
                    }
                    if (activePkg != null) {
                        closeActive(ev.timestampMs)
                    }
                    activePkg = ev.packageName
                    activeStartMs = ev.timestampMs
                }

                UsageEventKind.BACKGROUND -> {
                    if (activePkg == ev.packageName) {
                        closeActive(ev.timestampMs)
                    }
                }

                UsageEventKind.SCREEN_OFF -> {
                    if (activePkg != null) {
                        closeActive(ev.timestampMs)
                    }
                }
            }
        }

        if (closeOpenAtEnd && activePkg != null) {
            closeActive(dayEndMs)
        }

        val platformTotals = SocialPlatformRegistry.ALL_PLATFORMS.associateWith { 0L }.toMutableMap()
        var otherSocialMs = 0L

        for ((pkg, durationMs) in totalsByPkg) {
            if (durationMs <= 0L) continue
            val canonical = SocialPlatformRegistry.platformForPackage(pkg)
            if (canonical != null) {
                if (enabledPlatforms[canonical] != false) {
                    platformTotals[canonical] = (platformTotals[canonical] ?: 0L) + durationMs
                }
            } else if (SocialPlatformRegistry.isOtherSocialPackage(pkg)) {
                otherSocialMs += durationMs
            }
        }

        return DayUsageTotals(
            platformTimeMs = platformTotals,
            otherSocialMediaTimeMs = otherSocialMs,
        )
    }
}
