# Focentia Reels Counter, Permissions & Glory Notch — Implementation Plan

**Branch:** `feat/reels-counter-v2`  
**Target Version:** `1.1.16` (`versionCode: 10116`)  
**Package ID (both variants):** `com.focentia.app` (signed with locked release keystore `7b8a2b0dabbadc95f786147b97fd6cb7135721e5bf58908999406b4a5d510ab6`)

---

## 1. Scope & Architecture Overview

- **Protected Systems (Untouched):** `FocentiaBlockerService.kt`, `BlockerStore.kt`, `AuthContext.tsx`, `AppContext.tsx`, `supabase/migrations/*`, `cryptoSyncService.ts`.
- **Two Signed Release Variants (same `applicationId = com.focentia.app`):**
  - `standard` (`Focentia-1.1.16.apk`): Zero `BIND_ACCESSIBILITY_SERVICE`, Play Protect safe, App Usage Time active, Reels Counter shows "Not available in this version".
  - `reels` (`Focentia-1.1.16-reels.apk`): Includes `ReelsCounterService` (`src/reels/`), minimal XML config, zero text/content reading, live Notch integration.

---

## 2. Part 1 — UI Fixes (`Settings -> Reels Counter`)

1. **`frontend/src/features/reels-counter/ReelsConsentModal.tsx`:**
   - Render via `createPortal(..., document.body)` at `z-[9999]` so it always sits above the floating bottom navigation, "+" button, and notch.
   - Replace broken/non-existent CSS tokens (`--color-bg-primary`, `--color-bg-tertiary`) with valid tokens from `globals.css` (`--color-bg-elevated`, `--color-surface`, `--color-background`, `--color-border`, `--color-foreground`, `--color-muted-foreground`, `--color-accent`).
   - Flex column layout: fixed header + scrollable body + sticky footer with `--safe-area-top` and `--safe-area-bottom` padding.
   - Single rounded bordered box containing plain numbered sections (`1. Why this permission is needed`, `2. What is NOT accessed`, `3. Where your data is stored`) with **zero icons**.
   - Plain text Privacy Policy link below the box.
   - Stacked full-width buttons in sticky footer: primary `"I Agree & Continue"`, secondary `"Not now"`.
   - Full bilingual support: English default + native Bangladeshi Bangla ("তুমি" tone).
   - Identical modal style for both `usage_access` and `accessibility` disclosures.

2. **`frontend/src/features/reels-counter/ReelsCounterSettingsPage.tsx`:**
   - Remove the "Refresh" button completely.
   - Remove decorative icons (`Film`, `Clock`, `CheckCircle2`, `ShieldAlert`, `ExternalLink`, `Info`, `FileText`, `Trash2`, `RefreshCw`, `Smartphone`). Keep only toggles, plain text, and status text (`Active`, `Granted`, `Not enabled`).
   - Replace "System settings" icon link with a plain text link/button.
   - Add inline `"Enable"` action when permission is missing, plus OEM service-killed recovery banner when `reelsCounterEnabled` was active and Accessibility got disabled externally.
   - Add Android 13+ "Restricted setting" plain-text step-by-step guide (no box, divider lines, matching `SetupSheet.tsx`, with "Open App info" button, following theme and language).
   - Stats cards (`Today` / `Last 7 Days`):
     - Top summary: `Total Social Media Time` and `Total Reels / Shorts`; show `Reels time` only when `reelsCounterSupported` is true.
     - Per-platform cards (Facebook, Instagram, YouTube, TikTok): platform title, line 1 `Total app time: Xm`, line 2 `Reels watched: N` (no "Not available" text when active; keep "Not available" on `standard` flavor/web).
     - Hide `"No activity recorded yet"` whenever `activeSummary.hasAnyData` is true.

3. **`frontend/src/features/reels-counter/useReelsCounterData.ts` & `reelsBridge.ts`:**
   - Subscribe to native `onCounterUpdate` event for instant live updates.
   - Add a light 15-second refresh interval strictly while `document.visibilityState === "visible"`.
   - Auto-refresh on mount, window focus, visibility change, and Capacitor resume.

---

## 3. Part 2 — Native Counting Logic (Kotlin, On-Device)

1. **`UsageStore.kt` & `UsageModels.kt`:**
   - Local-day (`YYYY-MM-DD`) per-platform storage (`totalAppTimeMs`, `reelsCount`, `reelsTimeMs`), strictly increment/merge, never overwrite.
   - Track `wasAccessibilityEnabled` (for OEM kill detection) and daily notified usage-toast milestones (`date::platform::minutes`) so 20m/40m/60m toasts never repeat on the same day.
   - Add `ReelsLiveState.kt` in `com.focentia.app.usage` to hold live foreground reels context (`activePlatform`, `activePlatformCountToday`, `totalReelsToday`, `totalSocialTimeTodayMs`, `lastReelElapsedMs`, listener callbacks) shared safely between `ReelsCounterService`, `ReelsUsagePlugin`, `FocentiaNativePlugin`, and `NotchOverlayManager`.

2. **`src/reels/` (`ReelsContainerSignatures.kt`, `ReelsPlatformRules.kt`, `ReelsWatchSessionTracker.kt`, `ReelsCounterService.kt`, `reels_counter_service_config.xml`):**
   - `reels_counter_service_config.xml`: `notificationTimeout="100"`, `canPerformGestures="false"`, `canRetrieveWindowContent="false"`, `packageNames` restricted to the 6 packages (`com.facebook.katana`, `com.facebook.lite`, `com.instagram.android`, `com.google.android.youtube`, `com.zhiliaoapp.musically`, `com.ss.android.ugc.trill`), `eventTypes="typeViewScrolled|typeWindowStateChanged"`.
   - `ReelsContainerSignatures.kt`: single config object holding per-app pager class/signature hints and verification status (honestly marking unverified signatures when no physical device is attached for `uiautomator dump`).
   - `ReelsPlatformRules.kt`: layered detection for all 4 platforms (Facebook, Instagram, YouTube Shorts, TikTok), `700ms` debounce, minimum scroll delta filter, count first reel on entering reels pager, forward-only swipe counting, ignore comments/feed/pull-to-refresh. Structured debug logs under tag `FocentiaReels` with zero screen text/content.
   - `ReelsWatchSessionTracker.kt`: use `elapsedRealtimeMs` for durations (safe against clock/timezone changes) and `wallMs` + `TimeZone` for local midnight splitting; persist immediately on every count/exit; zero polling loops in `ReelsCounterService`.

3. **Capacitor Bridge (`ReelsUsagePlugin.kt` & `FocentiaNativePlugin.kt`):**
   - Expose `getTodayStats()`, `getStats({ range })`, `isAccessibilityEnabled()`, `openAccessibilitySettings()`, `openAppInfo()`, and `onCounterUpdate` event.

---

## 4. Part 3 — Permissions & Packaging

1. **Direct Deep-Link & Auto-Return:**
   - `openUsageAccessSettings()` deep-links to `package:com.focentia.app`.
   - `openAccessibilitySettings()` passes `:settings:fragment_args_key` for `ReelsCounterService` when supported.
   - Bounded, lightweight permission-grant watcher (max 90s, cancelled immediately on grant/resume) brings `MainActivity` back to front automatically once granted.
2. **Packaging:**
   - Remove `applicationIdSuffix ".reels"` from `frontend/android/app/build.gradle` so both `standard` and `reels` flavors use `com.focentia.app`.
   - Extend release scripts to build and sign both `Focentia-1.1.16.apk` (`standardRelease`) and `Focentia-1.1.16-reels.apk` (`reelsRelease`), verifying both with `apksigner` and `aapt dump permissions` / `aapt dump badging`.
   - Update `APK_DISTRIBUTION_RULES.md`, `PROJECT_RULES.md`, and `LIGHTWEIGHT_RULES.md` with the documented `reels`-variant exception and APK size numbers.

---

## 5. Part 4 — Notch (Glory) Display

1. **Pure TypeScript Mood Engine (`frontend/src/features/reels-counter/gloryReelsMood.ts`):**
   - Inputs: `(totalReelsToday, perPlatformReels, totalSocialTimeTodayMs)` + state (last mood, last message, last message time, last tier/milestone, lang).
   - Tiers: `0-9` (normal/happy, no msg), `10-19` (curious, no msg), `20-29` (sad + 1 short msg), `30-39` (rotating sad/worried/side-eye, no repeat + msg), `40-59` (stern/annoyed + msg), `60+` (cute angry + msg); social time `>60m` (worried/sad + msg), `>120m` (cute angry + msg).
   - 3–4 caring elder-brother Glory messages per tier in EN & native Bangladeshi BN, non-repeating pool, 4s display, 2-minute cooldown, re-trigger only on new tier or every +10 reels.
2. **Native Kotlin Mirror (`NotchReelsMoodEngine.kt`) + `NotchGloryView.kt` + `NotchOverlayManager.kt`:**
   - Add `WORRIED`, `SIDE_EYE`, `STERN`, `CUTE_ANGRY` expressions to `NotchGloryMood` & `NotchGloryView.kt` with eased 360ms cross-fade transition, blinking, idle micro-motion, and reduced-motion/screen-off respect.
   - Show live compact platform badge on right side of Glory pill (`FB 1`, `INSTA 3`, `YT 5`, `TIK 7`) with subtle tick animation; hide ~3 seconds after leaving reels.
   - Show cumulative social app time toasts at 20-minute intervals (`20m`, `40m`, `60m`...), e.g. `"Facebook: 20m today"`, never repeating the same threshold twice in one day.

---

## 6. Part 5 & Verification

- Keep Dexie + E2EE sync strictly daily-totals-only; guest mode 100% local; "Delete all reels data" clears native + Dexie.
- Unit tests (TypeScript + Kotlin JUnit):
  - Glory mood tiers, rotation, non-repeat, cooldown, social-time overrides, EN/BN pools.
  - Reels rules: all 4 platforms, first-reel count, forward-only, 700ms debounce, comment/feed rejection.
  - Watch session tracker: `elapsedRealtime` durations, midnight rollover, timezone change, increment-merge across sessions.
  - Existing regression tests: `BlockEngineTest`, `NotchEngineTest`, `OtaUpdateManagerTest`, `AppUsageCalculatorTest`, `test_reels_sync_and_dexie.ts`.
- Builds & Audits:
  - `npm run lint --prefix frontend`, `npx tsc --noEmit`, `npm run build --prefix frontend`, `npm run build:android --prefix frontend`.
  - Gradle `:app:testStandardReleaseUnitTest`, `:app:testReelsReleaseUnitTest`, `:app:assembleStandardRelease`, `:app:assembleReelsRelease`.
  - `apksigner verify` + `aapt dump permissions` + `aapt dump badging` + exact byte-size comparison for both APKs.
  - Do NOT push or deploy.
