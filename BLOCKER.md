# Focentia Distraction Blocker (`BLOCKER.md`)

## 1. Overview
The Distraction Blocker inside Focus Mode lets students block distracting apps (social media, video feeds, etc.) natively on Android while keeping a consistent, responsive, local-only configuration UI across web and mobile.

### Blocking Modes
- **Mode A — Focus Session & Stopwatch Block:** Active while a Pomodoro countdown or infinite Stopwatch session runs (if `"ফোকাস সেশনে ব্লক"` / `"Block during focus sessions"` is enabled). Pausing keeps blocking active. Completing, saving, discarding, or reaching `endsAtEpochMs` stops session blocking. No unlock delay or temporary pass is allowed during a session.
- **Mode B — Always-On & Scheduled Block:** Active continuously (`alwaysOn`) or during recurring weekday/time windows (`schedules`), including midnight-crossing windows (`endMin <= startMin`, where the post-midnight tail belongs to the previous day's window). Works even when Focentia is closed or after device reboot.
  - **Unlock Delay:** Tapping `"খুলতে চাই"` / `"I want to open it"` starts a 30s (or 60s) countdown on the native block screen. Leaving/pausing resets the countdown. Reaching `0` unlocks `"এখন খুলুন"` / `"Open now"` to grant a temporary pass (1 / 5 / 10 / 15 min) for that package.
  - **Strict Mode:** Hides the unlock option during always-on/scheduled blocks and guards Focentia's own Accessibility / App Info / Uninstall confirmation screens while a strict or session block is active.

### Bilingual & Motivational Engine
- All Web UI copy, Android native `BlockActivity` copy, notification text, and 60 Glory motivational lines are available in both **Bangla (`bn`)** and **English (`en`)**, synced automatically from the app language setting (`state.lang`).
- `MotivationBag` runs a persisted Fisher–Yates shuffle-bag over `R.array.blocker_motivation_bn` / `R.array.blocker_motivation_en` so lines never repeat until the 60-line pool is exhausted and never repeat across reshuffle boundaries.

---

## 2. Three-Layer Architecture

1. **Web / React Layer (`frontend/src/features/focus/blocker/`, `frontend/src/lib/native/appBlocker.ts`):**
   - `useBlockerConfig`: Stores `BlockConfig` strictly locally in Dexie `app_preferences` (`distraction_blocker`) — **never** queued to `sync_queue` or uploaded to any server. Syncs live CSS theme tokens (`readLiveBlockTheme`) and language to native via `saveBlockConfig`.
   - `BlockerSettings`, `AppPicker`, `ScheduleEditor`, `PermissionGuide`, `BlockerSwitch`: Minimal, box-free responsive views (`max-w-[640px]` centered on `>= 900px`, single column on mobile). On non-Android platforms, controls render read-only with `"অ্যাপ ব্লক শুধু Focentia-র Android অ্যাপে কাজ করে।"`.
   - `FocusPage.tsx`, `StopwatchTimer.tsx`, `useFocusTimer.ts`: Hook session start/end/reconciliation and display quiet armed status (`"৮টি অ্যাপ ব্লক করা আছে"`).
2. **Capacitor Bridge (`FocentiaNativePlugin.kt`, `definitions.ts`, `web.ts`):**
   - Exposes `getInstalledApps`, `getAppIcon`, `saveBlockConfig`, `getBlockState`, `startSession`, `endSession`, `getBlockPermissionStatus`, `openAccessibilitySettings`, `openOverlaySettings`, `openAppDetailsSettings`, `openBatterySettings`, and `requestNotificationPermission`.
3. **Android Native Enforcement (`frontend/android/app/src/main/java/com/focentia/app/blocker/`):**
   - `BlockModels.kt` & `BlockRulesStore.kt`: Thread-safe `SharedPreferences` config + temporary pass storage.
   - `BlockEvaluator.kt`: Pure Kotlin decision engine (`shouldBlock`, `isScheduleActiveAt`, `computeNextBoundaryEpochMs`, `isAnyRuleArmed`).
   - `AppBlockAccessibilityService.kt`: Listens to `TYPE_WINDOW_STATE_CHANGED` with 400ms debounce, ignores IMEs/SystemUI/non-launchable windows, never blocks Focentia/launchers/Phone/SMS/Emergency, performs `GLOBAL_ACTION_HOME`, launches `BlockActivity`, and falls back to `TYPE_ACCESSIBILITY_OVERLAY`.
   - `BlockActivity.kt`: Native `AppCompatActivity` (no WebView) with Glory `glory_stern.webp` / `glory_calm.webp`, live session timer, and unlock delay countdown.
   - `BlockAlarmScheduler.kt`, `BlockAlarmReceiver.kt`, `BootReceiver.kt`, `KeepAliveForegroundService.kt`: Exact/inexact boundary alarms, boot/timezone restoration, and low-importance foreground status notification active only while rules are armed.

---

## 3. Permissions & Privacy Policy
- **Accessibility Service:** Earlier v1.0.0 excluded `FocentiaAccessibilityService` from release builds. Starting in v1.1.0, `AppBlockAccessibilityService` is enabled in `src/main/AndroidManifest.xml` specifically for the Distraction Blocker with `android:canRetrieveWindowContent="false"`. It never reads screen text, passwords, or messages. Any future Reels/Shorts counter will extend the service in a separate, explicit change.
- **No Cloud Telemetry for Blocked Apps:** Selected packages, schedules, and block events remain strictly on the user's device.

---

## 4. Automated Verification Commands

```bash
# 1. Frontend TypeScript & Next.js production build
cd frontend
npx tsc --noEmit
npm run build

# 2. Android JVM unit tests (JDK 21 + Gradle 8.14.3)
cd frontend/android
./gradlew testDebugUnitTest --console=plain

# 3. Signed Release APK + release.config.json sync
cd frontend
npm run apk:release
```

---

## 5. Manual Testing Checklist (Android Device / Emulator & Web)
1. **Fresh Install & Restricted Settings (Android 13+):** Install `Focentia-1.1.0.apk`, open Focus -> Distraction Blocker -> Fix permissions, confirm the Restricted Settings step appears on API 33+ and Accessibility can be enabled after App Info -> ⋮ -> Allow restricted settings.
2. **Mode A (Focus Session):** Select apps using `"জনপ্রিয় সোশ্যাল মিডিয়া বাছাই করুন"`, start a 1-minute focus session, try opening a blocked app -> `BlockActivity` appears immediately with stern Glory and NO unlock button; apps reopen normally after 1 minute.
3. **Process Kill Resilience:** Swipe Focentia away from Recents mid-session; verify blocking continues and ends on time at `endsAtEpochMs`.
4. **Mode B (Always-On & Unlock Delay):** Enable Always-on -> open blocked app -> calm Glory -> tap `"খুলতে চাই"` -> 30s countdown -> tap `"এখন খুলুন"` -> app opens for pass duration, then re-blocks upon expiry.
5. **Schedules & Midnight Crossing:** Test `now` to `now + 2 min` and a `22:00–06:00` overnight window across boundaries.
6. **Reboot Persistence:** Reboot device with Always-on or active schedule; verify blocking works without reopening Focentia.
7. **Strict Mode:** Enable Strict mode -> verify unlock button disappears and Focentia's own Accessibility/Uninstall settings pages are guarded only during an active block while Phone/SMS/general Settings remain usable.
8. **Themes, Orientation, Tablet & Font Scale:** Verify dark & light tokens match on `BlockActivity`, test portrait/landscape, tablet layout, and 130% system font scale.
9. **Web Browser:** Verify 360px, 768px, and 1280px widths in light/dark themes and BN/EN toggle, confirming controls are disabled with `"অ্যাপ ব্লক শুধু Focentia-র Android অ্যাপে কাজ করে।"` and zero console errors.
10. **Upgrade Over v1.0.0:** Install signed `Focentia-1.1.0.apk` over v1.0.0 and confirm existing user data remains intact.
