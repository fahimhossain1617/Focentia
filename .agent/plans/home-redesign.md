# Home Dashboard Redesign — Implementation Plan

**Date:** 2026-12-19
**Scope:** Full redesign of the Focentia Home page (`DashboardPage`), central performance stats & data layer, native Android phone-time/other-apps/blocked-time usage aggregation, bilingual EN/BN support, Light & Dark theme compliance, responsive phone/tablet/PC layout, and unit + localhost verification.
**Constraints:** No version bump, no APK build, no git push, no new permissions, no heavy dependencies, no changes to behavior outside Home (except additive blocked-time/phone-time read/log support).

---

## 1. Architectural Layer Breakdown

| Layer | Files to Create / Modify | Purpose |
| :--- | :--- | :--- |
| **Central Stats Module (Pure + Reactive)** | `frontend/src/lib/performance/types.ts` (new)<br>`frontend/src/lib/performance/constants.ts` (new)<br>`frontend/src/lib/performance/dateRanges.ts` (new)<br>`frontend/src/lib/performance/calculations.ts` (new)<br>`frontend/src/lib/performance/blockedTimeStore.ts` (new)<br>`frontend/src/lib/performance/usePerformanceStats.ts` (new)<br>`frontend/src/lib/performance/index.ts` (new) | Single source of truth for day/week/month range building (device-local TZ, Sun–Sat week, calendar month W1–W5), duration formatting (`0m`, `<1m`, `1h 05m`), task completion/missed counts, distraction aggregation, Social Time circle ratios & habit score reuse, blocked-time interval merging & 90-day pruning, overall performance score (0–100, null on empty day), midnight & foreground refresh, and reactive Dexie/AppContext reads. |
| **Dexie / Local-First + E2EE Storage** | `frontend/src/lib/db.ts` (modify)<br>`frontend/src/services/localDbService.ts` (modify)<br>`frontend/src/features/social-time/types.ts` (modify)<br>`frontend/src/features/social-time/socialTimeSyncService.ts` (modify)<br>`frontend/src/features/social-time/socialTimeBridge.ts` (modify) | Add optional `totalPhoneTimeMs` and `otherApps` daily summary fields to `DailyUsageRecord` / `DexieSocialDailyUsage` (backward compatible) and add Dexie v4 additive store `blocked_daily_usage` (per-user `userId::date::deviceId`, E2EE synced for authenticated users, local-only for guests, 62+ days retained, pruned >90 days). |
| **Android Native Usage & Blocker Read/Log** | `frontend/android/app/src/main/java/com/focentia/app/usage/UsageModels.kt` (modify)<br>`frontend/android/app/src/main/java/com/focentia/app/usage/AppUsageCalculator.kt` (modify)<br>`frontend/android/app/src/main/java/com/focentia/app/usage/AppUsageReader.kt` (modify)<br>`frontend/android/app/src/main/java/com/focentia/app/usage/UsageStore.kt` (modify)<br>`frontend/android/app/src/main/java/com/focentia/app/usage/SocialTimePlugin.kt` (modify)<br>`frontend/android/app/src/main/java/com/focentia/app/blocker/BlockedTimeCalculator.kt` (new)<br>`frontend/android/app/src/main/java/com/focentia/app/blocker/BlockerStore.kt` (modify)<br>`frontend/android/app/src/main/java/com/focentia/app/FocentiaNativePlugin.kt` (modify)<br>`frontend/src/plugins/focentia-native/definitions.ts` (modify)<br>`frontend/src/plugins/focentia-native/web.ts` (modify) | Extend `AppUsageCalculator` to compute exact merged `totalPhoneTimeMs` across all non-system/interactive foreground intervals (clamped to local midnight, excluding screen-off/locked/reboot gaps) and `otherApps` per-package durations (excluding the 4 canonical social platforms, merging `otherSocial` into `otherApps`). Raise native history retention from 30 to 90 days (62+ days guaranteed). Add read-only blocked-time interval calculator (`BlockedTimeCalculator.kt`) computing active focus/schedule/always-block windows minus 5-minute temp passes without altering blocking behavior. Zero new permissions. |
| **Home UI Components** | `frontend/src/components/dashboard/DateCapsule.tsx` (new)<br>`frontend/src/components/dashboard/PerformanceCard.tsx` (new)<br>`frontend/src/components/dashboard/PerformanceModeMenu.tsx` (new)<br>`frontend/src/components/dashboard/FocusScallopedBadge.tsx` (new)<br>`frontend/src/components/dashboard/TaskBlocksGrid.tsx` (new)<br>`frontend/src/components/dashboard/SocialTimeCircles.tsx` (new)<br>`frontend/src/components/dashboard/PerformanceLineGraph.tsx` (new)<br>`frontend/src/components/dashboard/home-dashboard.module.css` (new)<br>`frontend/src/components/pages/DashboardPage.tsx` (modify) | Remove duplicate `UpdateNavButton` from greeting row. Reorder Home: Tasks (+ DateCapsule) → Notes & Files → Time Log → Performance (delete old Today's Focus card). Implement calm ⋮ morphing segmented pill (`Today | Weekly | Monthly`), SVG scalloped Focus badge, comfortable-size Task blocks, Missed & Distractions tiles + text list, relative-fill Social Time circles + details + Social Habit bar, exact Phone Time + Other Apps list, Blocked Apps plain text lines at bottom, and custom SVG monotone cubic Bézier gradient line graph with glowing markers & best-day/week highlight. Responsive phone (360–430px) and tablet/PC (≥768px, max-w ~1100px) with generous bottom padding above floating nav. |
| **Unit Tests** | `scripts/test_performance_stats.ts` (new)<br>`frontend/android/app/src/test/java/com/focentia/app/usage/AppUsageCalculatorTest.kt` (extend)<br>`frontend/android/app/src/test/java/com/focentia/app/blocker/BlockedTimeCalculatorTest.kt` (new) | 100% unit tests for range building (28/29/30/31-day months, cross-month weeks, Asia/Dhaka UTC+6, DST timezone), duration formatting, empty/zero-platform handling, focus session crossing midnight, late task completion, score formula & redistribution, blocked-time overlap & temp-pass subtraction, and native phone-time/other-apps merging. |

---

## 2. Existing Data vs New Data

- **Already Exists (Reused):**
  - `state.tasks`, `state.timeBlocks` (task completion, schedule times, missed status)
  - `state.focusSessions` (focus minutes, break minutes, distraction entries with text)
  - `state.notes` (`showOnDashboard` folders), `state.learningFolders`, `state.learningLogs`
  - `SocialTime` native plugin + `AppUsageCalculator.kt` + `socialHabitScore.ts` + `reels_daily_usage` Dexie store
  - `BlockerConfig`, `FocusState`, `InstalledAppsProvider`
- **Must Be Added:**
  - `totalPhoneTimeMs` & `otherApps` daily totals derived directly from `AppUsageCalculator.kt` (already has `rawIntervalsByPkg` for all packages!)
  - `blocked_daily_usage` Dexie v4 store + `BlockedTimeCalculator.kt` for per-app blocked minutes (recording from now forward, 90-day retention, E2EE synced for logged-in users, local-only for guests)
  - 62–90 day history retention in `UsageStore.kt` / `AppUsageReader.kt` and `reels_daily_usage`

---

## 3. Key Risks & Mitigations

1. **Duplicate phone-time counting:** Solved by flattening all foreground intervals across all packages in `AppUsageCalculator.kt` and merging overlapping intervals before summing, already clipped to `[dayStartMs, dayEndMs]` and closed on screen-off/lock/shutdown.
2. **DST / timezone / midnight drift:** Solved by strictly using local `Date(y, m, d)` / `Calendar` with local midnight and never `toISOString().slice(0, 10)` for date keys.
3. **Dexie schema regression:** Version 4 is strictly additive (`blocked_daily_usage` added while keeping all v1–v3 stores and indexes identical).
4. **Layout shift on ⋮ menu open/close:** Solved by reserving container dimensions and animating only `transform` and `opacity` with `cubic-bezier(.2,.8,.2,1)` and `prefers-reduced-motion` instant swap.
5. **Battery / APK size:** Zero new npm or Gradle dependencies; all visuals are pure SVG/CSS/React; live timer runs at 30s interval and pauses when `document.visibilityState !== "visible"`.
