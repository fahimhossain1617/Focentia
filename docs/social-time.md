# Social Time (`সোশ্যাল টাইম`) — Architecture & Behavior Reference

**Status:** Active (v1.1.18+)  
**Permissions Used:** Android Usage Access (`PACKAGE_USAGE_STATS`) + Display over other apps (`SYSTEM_ALERT_WINDOW`, shared with Focentia Notch & Distraction Blocker).  
**Accessibility Policy:** **ZERO Accessibility service in any build.** Social Time uses Usage Access and overlay only.

---

## 1. Accurate Usage Calculation (`AppUsageCalculator.kt` + `SocialUsageEngine.kt`)

- **Single Source of Truth:** Raw `UsageStatsManager.queryEvents` (never `queryUsageStats` buckets).
- **Idempotent Recomputation:** Recomputes daily totals from local midnight (`DAY_RESET_HOUR = 0`) in the device timezone. Never accumulates incrementally (`+=`), so drift and double counting cannot occur.
- **Overlapping Activities:** Tracks active resumed activity sets per package (`className`), so opening an in-app share sheet or viewer inside the same package never double-counts or splits an open.
- **Screen Off & Lock/Unlock:** Closes the active interval immediately on `SCREEN_NON_INTERACTIVE` or `KEYGUARD_SHOWN`, and reopens on `SCREEN_INTERACTIVE` / `KEYGUARD_HIDDEN` only if the package is still resumed.
- **Session Merging & Open Count:** Consecutive foreground intervals of the same package separated by `<= 15 seconds` (`SESSION_MERGE_GAP_MS = 15_000L`) merge into one open. Only active foreground duration is counted (the gap itself is never counted as usage).
- **Midnight Crossing, Timezone, DST, Reboots & Missing Pauses:**
  - Intervals crossing local midnight are clipped and split accurately across both days.
  - `Calendar(timeZone)` handles 23h/25h DST days and timezone changes.
  - `DEVICE_SHUTDOWN` closes active intervals; `DEVICE_STARTUP` without shutdown discards the offline reboot gap.
  - Missing `ACTIVITY_PAUSED` events are recovered via another package's `ACTIVITY_RESUMED` or `ACTIVITY_STOPPED`.
- **Multi-Window / Picture-in-Picture Behavior:** Counts only while a package is actively resumed in `UsageEvents`. When focus moves to another package (`ACTIVITY_RESUMED`), the previous package interval closes at that exact timestamp so time is never double-counted across split-screen or PiP windows.
- **Live Values:** Both Kotlin Notch (`NotchOverlayManager`) and the Social Time page (`SocialTimePlugin`) read from `SocialUsageEngine`, adding `(SystemClock.elapsedRealtime() - anchorElapsedMs)` to cached closed totals so both views always show identical numbers.
- **Diagnostics:** Structured `adb logcat -s FocentiaUsage` logs show per-recompute totals, active session, and trigger reason.

## 2. Social Habit Score (`socialHabitScore.ts`)

Pure, reusable function (designed to move into Home Dashboard Performance later):
- `timeScore = clamp(totalMinutes / 180, 0, 1) * 60`
- `openScore = clamp(totalOpens / 40, 0, 1) * 40`
- `score = timeScore + openScore`
- `Low`: `< 35`, `Moderate`: `35..65`, `High`: `> 65`
- For Last 7 Days, evaluates using the daily average across the 7-day window.

## 3. Notch Feedback, Water Reminder, Idle Tips & Enlarged Sizing

- **Open / Reopen Banner:** Shown within ~1s of opening Facebook, Instagram, YouTube, or TikTok (~4s), then collapses to a minute-boundary badge (`FB 12m`, `INSTA 5m`, `YT 8m`, `TIK 4m`).
- **Continuous Session Break Milestones:** `5, 15, 30, 45, 60, 90, 120` minutes, then every `+30m` (once per session, showing daily total for that app).
- **Daily Total Milestones:** `30, 60, 120, 180` minutes across all social apps (once per day, persisted across restarts).
- **Water Reminder:** Every 10 minutes of screen-on time (persisted across restarts), with Glory's `DRINKING` face. Suppressed during Focus Timer, block screen, screen off, or within 2m of any other message. Tapping while shown dismisses it and resets the 10-minute counter.
- **Idle Tips:** Random 5–10m interval (~4.5s display), then returns to a message-free pill where Glory plays naturally inside pill bounds. Suppressed during Focus/Timer, block screen, social apps, screen off, late night (11pm–5am), or within 3m of another message.
- **Enlarged Pill Presets (`NotchPillDimensions`):**
  - `low`: `32dp` H × `96dp` idle min W (`128dp` active), Glory `24dp`, Text `12.0sp`
  - `small` (default): `36dp` H × `112dp` idle min W (`148dp` active), Glory `27dp`, Text `12.8sp`
  - `medium`: `41dp` H × `128dp` idle min W (`168dp` active), Glory `31dp`, Text `13.8sp`
  - `high`: `46dp` H × `146dp` idle min W (`190dp` active), Glory `35dp`, Text `14.8sp`
