# Focentia — Social Time (Drop Reels Accessibility) Implementation Plan

**Date:** 2026-12-15  
**Target Release:** `1.1.18` (`versionCode: 10118`)  
**Package ID:** `com.focentia.app` (locked)  
**Signing Key:** Release keystore (`7b8a2b0dabbadc95f786147b97fd6cb7135721e5bf58908999406b4a5d510ab6`, locked)  
**Policy Goal:** Eliminate `BIND_ACCESSIBILITY_SERVICE` completely so Google Play Protect never hard-blocks Focentia APKs, and replace Reels Counter with **Social Time** (`সোশ্যাল টাইম`) powered exclusively by Android `UsageEvents` (`PACKAGE_USAGE_STATS`) and the existing Focentia Notch overlay (`SYSTEM_ALERT_WINDOW`).

---

## PART 0 — Archive & Complete Removal of Reels Counting / Accessibility

### 0.1 Git Archive Before Deletion
1. From clean `main` (`HEAD` at `1.1.17`), create:
   - Branch: `archive/reels-accessibility`
   - Annotated tag: `archive/reels-accessibility`
2. Push both branch and tag to `origin` so the legacy Accessibility reels counter code is permanently preserved.
3. Create working branch `feat/social-time` from `main` for all edits, then merge into `main` at Part 6.

### 0.2 Code, Manifest, Config & Asset Removal
- **Delete Kotlin Accessibility & Reels files:**
  - `frontend/android/app/src/main/java/com/focentia/app/reels/ReelsCounterService.kt`
  - `frontend/android/app/src/main/java/com/focentia/app/reels/ReelsContainerSignatures.kt`
  - `frontend/android/app/src/main/java/com/focentia/app/reels/ReelsPlatformRules.kt`
  - `frontend/android/app/src/main/java/com/focentia/app/reels/ReelsWatchSessionTracker.kt`
  - `frontend/android/app/src/test/java/com/focentia/app/reels/ReelsCounterEngineTest.kt`
  - `frontend/android/app/src/main/res/xml/reels_counter_service_config.xml`
  - `frontend/android/app/src/main/java/com/focentia/app/usage/ReelsLiveState.kt`
  - `frontend/android/app/src/main/java/com/focentia/app/usage/ReelsUsagePlugin.kt`
  - `frontend/android/app/src/main/java/com/focentia/app/notch/NotchReelsMoodEngine.kt`
  - `frontend/android/app/src/test/java/com/focentia/app/notch/NotchReelsMoodEngineTest.kt`
- **Delete Frontend Reels files & replace with `frontend/src/features/social-time/`:**
  - Remove `frontend/src/features/reels-counter/*`
  - Remove `scripts/test_glory_reels_mood.ts`, `scripts/test_reels_sync_and_dexie.ts` (replace with Social Time test suites)
  - Remove `reels_diag.log` and obsolete reels docs (`docs/reels-counter.md`, `docs/reels-counter-public-copy.md`, `docs/REELS_COUNTER_IMPLEMENTATION_PLAN.md`, `docs/SINGLE_APK_REELS_MERGE_PLAN.md`)
- **Clean Manifest, Gradle, Strings & Native Plugin:**
  - Remove `<service android:name="com.focentia.app.reels.ReelsCounterService" ...>` from `frontend/android/app/src/main/AndroidManifest.xml`.
  - Remove `buildConfigField "boolean", "REELS_COUNTER_ENABLED", "true"` from `frontend/android/app/build.gradle`. Confirm zero product flavors or `-reels` scripts exist.
  - Remove `reels_counter_service_label`, `reels_counter_service_description`, and unused `accessibility_service_description` from `res/values/strings.xml` and `res/values-bn/strings.xml`.
  - Clean `FocentiaNativePlugin.kt`: remove `reelsLiveListener`, `isAccessibilityEnabled`, `openAccessibilitySettings`, `getTodayStats`, `getStats` (reels bridge methods); keep Blocker + Google Sign-In + OTA intact.
  - Replace `ReelsUsagePlugin` registration in `MainActivity.java` with `SocialTimePlugin`.
- **Harden Release Gate (`frontend/scripts/build_apk_release.mjs` & `sync_release_config.mjs`):**
  - Re-add `android.permission.BIND_ACCESSIBILITY_SERVICE` and `AccessibilityService` to `forbiddenReleasePerms` / `forbiddenManifestPatterns` so any future Accessibility declaration aborts the build.
  - Remove `BIND_ACCESSIBILITY_SERVICE` from `KNOWN_PERMISSIONS` in `sync_release_config.mjs`; update `PACKAGE_USAGE_STATS` and `SYSTEM_ALERT_WINDOW` copy to reflect Distraction Blocker + Social Time + Notch.
- **Update Rulebooks:**
  - `PROJECT_RULES.md`, `APK_DISTRIBUTION_RULES.md`, `RELEASE_RULES.md`, `LIGHTWEIGHT_RULES.md`: explicitly state *"No Accessibility service in any build. Social Time uses Usage Access and overlay only."*

### 0.3 Backward-Compatible Storage & User-Facing Renames
- Keep Dexie store name `reels_daily_usage` (schema v2) so existing local IndexedDB records and existing cloud E2EE ciphertext records decode cleanly without migration loss.
- Both `UsageStore.kt` (Android SharedPreferences `focentia_reels_usage_prefs`) and `socialTimeSyncService.ts` read `totalTimeMs` with fallback to legacy `totalAppTimeMs`, read `openCount` (default `0`), and safely ignore/drop legacy `reelsCount` and `reelsTimeMs`.
- Rename user-facing Settings entry, subItem (`"social-time"`), titles, and copy to **Social Time** (`সোশ্যাল টাইম`) with subtitle `"Your daily time in social media apps."` / `"সোশ্যাল মিডিয়া অ্যাপে তোমার প্রতিদিনের সময়।"`.

---

## PART 1 — 100% Accurate Time + Open Count Engine (`UsageEvents` Single Source of Truth)

### 1.1 Event Model & Pure Calculator (`AppUsageCalculator.kt`)
- Single constant: `const val DAY_RESET_HOUR = 0`, `const val SESSION_MERGE_GAP_MS = 15_000L`.
- Structured `RawUsageEvent(packageName, className, timestampMs, kind)` supporting:
  - `ACTIVITY_RESUMED` (API 29+) / `MOVE_TO_FOREGROUND`
  - `ACTIVITY_PAUSED` (API 29+) / `MOVE_TO_BACKGROUND`
  - `ACTIVITY_STOPPED`
  - `SCREEN_INTERACTIVE`
  - `SCREEN_NON_INTERACTIVE`
  - `KEYGUARD_SHOWN`
  - `KEYGUARD_HIDDEN`
  - `DEVICE_SHUTDOWN`
  - `DEVICE_STARTUP`
- **Deterministic reconstruction rules:**
  1. Sort stably by `timestampMs` with deterministic same-timestamp tie-breaking; deduplicate consecutive identical events.
  2. Track `resumedActivitiesByPkg: MutableMap<String, MutableSet<String>>` so overlapping activities of the same package (share sheet, in-app viewer, internal browser) keep the package continuously foreground without double-counting or creating false gaps/opens.
  3. On `SCREEN_NON_INTERACTIVE` or `KEYGUARD_SHOWN`: immediately close the open foreground interval at that timestamp while remembering the resumed activity set.
  4. On `SCREEN_INTERACTIVE` / `KEYGUARD_HIDDEN`: when screen is both interactive and unlocked, reopen the interval ONLY if a package's activity set is still resumed (was not paused/stopped while locked).
  5. On another non-transient package resuming: close the previously foreground package at that timestamp (handles missing pause events and app crashes).
  6. On `ACTIVITY_STOPPED`: remove matching activity (or close package if activity key unknown) to recover from missing `ACTIVITY_PAUSED`.
  7. On `DEVICE_SHUTDOWN`: close active interval at shutdown timestamp and clear resumed set. On `DEVICE_STARTUP`: if an interval was left open without shutdown (sudden power loss), discard the offline reboot gap rather than counting powered-off hours.
  8. Multi-window / PiP: documented behavior — tracks only while the package is actively resumed in `UsageEvents`; when focus shifts to another package, the prior package interval closes at that timestamp so time is never double-counted across simultaneous windows.
  9. Midnight clipping: compute `[dayStartMs, dayEndMs]` in `TimeZone` using `DAY_RESET_HOUR = 0` via `Calendar` (handles 23h/25h DST days and timezone shifts). Clip every interval to `[dayStartMs, dayEndMs]`; discard 0-length intervals (`end <= start`).
  10. Session merging & open count: per package, merge consecutive clipped intervals where `next.startMs - prev.endMs <= SESSION_MERGE_GAP_MS` (15s). Duration sums only active interval time (never counts the gap); `openCount` counts merged sessions; `longestSessionMs` tracks max active duration of any merged session; `sessions` stores `List<UsageSessionInterval(startMs, endMs, activeDurationMs)>`.
  11. Map packages via `SocialPlatformRegistry`:
      - `facebook`: `com.facebook.katana`, `com.facebook.lite`
      - `instagram`: `com.instagram.android`
      - `youtube`: `com.google.android.youtube`
      - `tiktok`: `com.zhiliaoapp.musically`, `com.ss.android.ugc.trill`
      - `otherSocial`: existing `OTHER_SOCIAL_PACKAGES` (tracks both `otherSocialMediaTimeMs` and `otherSocialMediaOpenCount` cleanly).
  12. Live session support: returns `ActiveForegroundSession` (package, platform, sessionStartWallMs, priorSessionActiveMs, segmentStartWallMs) when an interval is open at `dayEndMs` and screen is interactive & unlocked.

### 1.2 Shared Coordinator & Battery-Friendly Live Refresh (`SocialUsageEngine.kt` + `AppUsageReader.kt`)
- `SocialUsageEngine` is the single shared source of truth for BOTH `NotchOverlayManager` and `SocialTimePlugin`:
  - Stores last recomputed `DailyUsageRecord` (closed totals) + `ActiveSessionAnchor` (anchored with `SystemClock.elapsedRealtime()`).
  - Live time = `closedTotalMs + (elapsedRealtime() - anchorElapsedMs)`.
  - Guarantees Notch and Social Time page always show identical values.
- **Recompute triggers (zero extra polling loops, zero wake locks, zero new foreground services):**
  1. Foreground package transition hint from `FocentiaBlockerService` (when Blocker is running) or lightweight tail check inside `NotchOverlayManager`'s existing screen-on ticker (~1s cadence strictly when Notch is visible & screen is on and Blocker hasn't reported a fresh hint).
  2. `ACTION_SCREEN_ON` / `ACTION_USER_PRESENT` / `ACTION_DATE_CHANGED` / `ACTION_TIME_CHANGED` / `ACTION_TIMEZONE_CHANGED` in `NotchService`.
  3. Social Time page open / focus (`SocialTimePlugin.getTodayStats` / `getDailyUsage`).
  4. Full reconciliation every 3 minutes (`RECONCILE_INTERVAL_MS = 180_000L`) strictly while screen is on.
- **Idempotent cache:** For today (and past days with OS `UsageEvents` retention), recomputed values replace cache cleanly (no incremental `+=` drift). For older days beyond OS `UsageEvents` retention (0 events returned by Android), persisted historical totals are preserved.
- **Structured Diagnostics:** Tag `FocentiaUsage` logging package, interval, active duration, opens, and trigger reason.

### 1.3 Sync Privacy Boundary
- Only daily totals per platform `{ date, deviceId, platforms: { facebook: { totalTimeMs, openCount }, ... }, otherSocialMediaTimeMs, otherSocialMediaOpenCount }` enter Dexie `reels_daily_usage` and E2EE `sync_queue` (authenticated users only; guests remain strictly local).
- Raw `UsageEvents` and session start/end timestamps never leave the device.

---

## PART 2 — Settings -> Social Time Page & Reusable Social Habit Score

### 2.1 Reusable Social Habit Score (`frontend/src/features/social-time/socialHabitScore.ts`)
- Constants in ONE file:
  - `TIME_MAX_MINUTES = 180`, `TIME_WEIGHT = 60`
  - `OPENS_MAX_COUNT = 40`, `OPENS_WEIGHT = 40`
  - `LOW_MAX = 35` (`< 35` = Low), `HIGH_MIN = 65` (`35..65` = Moderate, `> 65` = High)
- Formula:
  - `timeScore = clamp(totalMinutes / 180, 0, 1) * 60`
  - `openScore = clamp(totalOpens / 40, 0, 1) * 40`
  - `score = timeScore + openScore`
- For `7d`, computes using daily average across the 7-day window.
- Pure, dependency-free export so Home Dashboard Performance can import it directly later.
- Never uses the word `"addiction"`.

### 2.2 Social Time Settings Page (`frontend/src/features/social-time/SocialTimeSettingsPage.tsx`)
- Clean minimal layout (no Refresh button, minimal icons, plain text, Light/Dark theme, English default, native Bangla).
- Subtitle: `"Your daily time in social media apps."` / `"সোশ্যাল মিডিয়া অ্যাপে তোমার প্রতিদিনের সময়।"`.
- Controls:
  - Master toggle: **Social Time** on/off (disables all tracking & social notch messages immediately).
  - Usage Access status line + `"System settings"` / `"Enable"` text link + Usage Access disclosure modal (`SocialTimeConsentModal.tsx`, plain text box, no icons, non-overlapping buttons).
  - Per-platform toggles (Facebook, Instagram, YouTube, TikTok).
  - Notch behavior toggles: **Notch tips** on/off and **Water reminder** on/off.
- Analytics section:
  - `Today` / `Last 7 Days` selector.
  - Top KPI cards: **Total social time** and **Total opens**.
  - **Social habit** card: level (`Low` / `Moderate` / `High`), numeric score bar, and plain explanation (`"Based on your time and how often you open social apps."`).
  - Per-platform cards:
    - Line 1: `Time today: 15m` (or `Time (7d): ...`)
    - Line 2: `Opened: 3 times`
    - Optional Line 3: `Longest session: 12m` (when > 0)
  - Other social card/summary when > 0.
  - Delete all data button + confirmation modal + Privacy Policy link.

---

## PART 3 — Notch Behavior, Break Milestones, Water Reminder & Idle Tips

All feedback goes exclusively through the existing `NotchOverlayManager` + `NotchGloryView` pill.

1. **Social App Open & Live Badge:**
   - Detected within ~1s of foreground entry.
   - Expands pill for ~4s with a friendly line:
     - First open today: `"Facebook - 1st time today"` (or with prior total if > 0m).
     - Re-open (respecting 15s merge gap): `"Facebook again - 2nd time today - 42m so far"` / `"আবার ফেসবুক। আজ ২য় বার।"`
   - Collapses to compact badge right of Glory: `FB 12m`, `INSTA 5m`, `YT 20m`, `TIK 3m` — updated strictly on minute boundaries (no per-second redraws).
2. **Continuous Session & Daily Total Break Milestones (Threshold Crossing):**
   - Continuous session milestones: `5, 15, 30, 45, 60, 90, 120` minutes, then every `+30m` (`150, 180, ...`). Fired once per session, including daily total for that app (e.g. `"Facebook 15m now - 1h 10m today"`).
   - Daily total across all social apps: `30, 60, 120, 180` minutes — fired once per day, persisted in `UsageStore` across restarts.
3. **Water Reminder (`NotchWaterReminderEngine.kt` / `UsageStore.kt`):**
   - Default every 10 minutes (`600_000L`) of **screen-on time** (accumulated only while `isScreenInteractive`, persisted across restarts).
   - Shows `"Drink water."` / `"একটু পানি খাও।"` (rotating short variants) with `NotchGloryMood.DRINKING`.
   - Suppressed during Focus Timer, Distraction Blocker screen, screen off, or within 2 minutes of any other message.
   - Respects Settings toggle (`waterReminderEnabled`); dismissing or showing resets the 10-minute screen-on counter.
4. **Idle Tips (`NotchIdleTipsEngine.kt`):**
   - Random interval between **5 and 10 minutes** (`300_000L..600_000L`), shown for ~4.5 seconds, then returns to a **message-free notch** (Glory alone playing inside the pill — no filler words like `"Ready?"` or `"Calm"`).
   - Suppressed during Focus Timer, Distraction Blocker screen, screen off, active social app session, or within 3 minutes of any other message. Respects Settings toggle (`notchTipsEnabled`).
   - Weighted, time-of-day-aware mix (morning / afternoon / evening):
     - Study motivation
     - Time management
     - Today's pending Planner task (`"Finish this: {task}"`, truncated cleanly, non-repeating task rotation, only when pending tasks exist)
     - High social usage nudge (`"Less Facebook today?"` targeting top used app when today's social time >= 45m)
     - Praise after a completed focus session (within 20m of completion)
     - Water (when enabled) & posture
5. **Copy & Anti-Repetition:**
   - ~35–45 chars, simple English & natural Bangladeshi Bangla (`তুমি`), caring elder-brother Glory tone.
   - Pools of 6–8+ variants per category in both EN and BN, tracking the last 5 shown message keys so none of the last 5 repeat.

---

## PART 4 — Glory Social Moods & Natural Idle Movement

1. **Social Usage Mood Engine (`NotchSocialMoodEngine.kt` + TS `glorySocialMood.ts`):**
   - Constants in one place:
     - Session `0–4m`: `IDLE` / `CURIOUS`
     - Session `5–14m`: `WORRIED` / `CARING`
     - Session `15–29m`: `SAD` / `WORRIED`
     - Session `30–59m`: `STERN` / `SIDE_EYE`
     - Session `60+m`: `CUTE_ANGRY`
     - Daily opens: `15+` -> `SIDE_EYE`, `25+` -> `ANNOYED`, `40+` -> `CUTE_ANGRY`
     - Water -> `DRINKING`; study/time/task/posture tips -> `ENCOURAGING` / `HAPPY`; praise -> `PROUD` / `HAPPY`.
   - Rotates within tier; never repeats the same mood twice in a row.
2. **New Expressions & Smooth Face Transitions (`NotchGloryView.kt`):**
   - Add `DRINKING` (cute sipping face + mini water droplet/cup), `ANNOYED` (mild half-lidded brows + flat mouth), `ENCOURAGING` (warm bright eyes + encouraging smile), and `WINK` in matching Canvas art style.
   - Quick eased pop transition on mood/message change: `210ms` scale pop (`0.90 -> 1.05 -> 1.0` via `OvershootInterpolator`) + smooth pose interpolation, then gentle settle back to normal face when the message ends.
3. **Natural Idle Play (No Text):**
   - Weighted random behaviors with random `2–6s` pauses, never repeating the same behavior twice in a row, never a fixed loop, with high weight on sitting calmly in the center:
     - Sit & smile, blink/double-blink, eye-only left/right glance, gentle horizontal slide inside pill bounds (`translationX` clamped strictly within available pill track), rare small circle loop, head tilt, cute wink, mouth chatter, small bounce.
   - Respects system reduce-motion (`ANIMATOR_DURATION_SCALE == 0`) and `cfg.gloryMovement`; animates strictly when notch is visible and screen is on.

---

## PART 5 — Enlarged Notch Sizing (Width + Height Across All Presets)

Named constants in `NotchPillDimensions` (`NotchModels.kt`), making every preset ~35–40% wider and ~18–30% taller than v1.1.17 (`27/31/35dp`) while keeping presets clearly distinct:

| Preset | Height | Idle Width (min) | Active Min Width | Glory Face | Text Size | Horizontal Pad | Upward Safe Shift |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `low` | `32dp` | `96dp` | `128dp` | `24dp` | `12.0sp` | `14dp` | `2dp` |
| `small` (default) | `36dp` | `112dp` | `148dp` | `27dp` | `12.8sp` | `16dp` | `4dp` |
| `medium` | `41dp` | `128dp` | `168dp` | `31dp` | `13.8sp` | `18dp` | `6dp` |
| `high` (alias `large`) | `46dp` | `146dp` | `190dp` | `35dp` | `14.8sp` | `20dp` | `8dp` |

- Centered horizontally, safely inside display cutout / top safe area (never covers camera cutout or status icons), smooth center-origin expansion animation, verified in Light and Dark glass styles.
- Updated 4-preset selector + live preview in `NotchSettingsPage.tsx`.

---

## PART 6 — Verification, Release & Production Deploy

1. **Automated Tests:**
   - Kotlin JVM tests (`gradlew testDebugUnitTest`): `AppUsageCalculatorTest` (all 13+ golden scenarios), `NotchSocialMoodEngineTest`, `NotchEngineTest`, `BlockEngineTest`, `OtaUpdateManagerTest`.
   - TypeScript tests (`npx tsx scripts/test_social_time_engine.ts`): habit score, mood engine, Dexie v1->v2 + legacy `reelsCount` decode + guest isolation + multi-device merge + sanitization.
2. **Build, Lint & Manifest Audit:**
   - `npx tsc --noEmit`, `npm run lint --prefix frontend`, `npm run build --prefix frontend`, `npm run build --prefix backend`.
   - Bump `version.config.json` -> `1.1.18` (`versionCode: 10118`).
   - Run `npm run apk:release --prefix frontend` and `npm run version:check`.
   - Audit compiled APK via `apksigner verify`, `aapt dump badging`, `aapt dump permissions`, `aapt dump xmltree ... AndroidManifest.xml` confirming **ZERO Accessibility service** and **ZERO forbidden permissions**.
   - Compare APK size vs `1.1.17` (`11,469,357` bytes) and record battery notes.
   - Check ADB devices for Digital Wellbeing comparison (honestly report if no device is attached).
3. **Commit, Merge, Push & Live Verification:**
   - Commit on `feat/social-time`, merge cleanly into `main`, push `origin main`.
   - Verify live `https://focentia.vercel.app/download`, `https://focentia.vercel.app/version.json`, and `curl.exe -I` + SHA-256 check on `https://focentia.vercel.app/downloads/Focentia-1.1.18.apk`.
   - Update `.agent/` project memory and reply to owner in Bangla.
