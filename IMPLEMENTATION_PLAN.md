# Focentia Implementation Plan — Distribution Rules, In-App Update Fix, Full Verification & Distraction Blocker Audit

**Prepared:** December 7, 2026  
**Working Method:** Read-first audit complete -> Implementation Plan approved by owner -> Execute strictly step-by-step with real verification before moving to the next step.

## Owner Decisions Recorded (December 7, 2026)

1. **Q1 = Option A (`REQUEST_INSTALL_PACKAGES` + `FileProvider`):** Approved in-app APK streaming download, SHA-256 verification, and launching the Android update installer intent directly inside the app.
2. **Q2 = Yes to Both:** Approved keeping `FocentiaBlockerService` (`BIND_ACCESSIBILITY_SERVICE`, `canRetrieveWindowContent="false"`) and `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, and keeping Schedule & Always Block modes alongside Focus mode.
3. **Q3 = Option A + 4 Bug Fixes:** Approved full-screen block view with Glory's rotating motivational warning messages, plus fixing all 4 Distraction Blocker bugs (Pause/Resume sync, Incoming Phone Call `incallui` + `AudioManager` protection, 300ms debounce fix, and Timer expiry & reboot notification sync).

---

## Section 1 — Filled Blanks (Verified Directly from Code & Live Servers)

- **Real APK hosting path/URL:**
  - Local build output path: `frontend/public/downloads/Focentia-<version>.apk` (currently `frontend/public/downloads/Focentia-1.1.2.apk`, `67,798,668` bytes / `64.66 MB`).
  - Live direct APK URL: `https://focentia.vercel.app/downloads/Focentia-1.1.2.apk` (live HTTP `200`, `Content-Type: application/vnd.android.package-archive`, `Content-Disposition: attachment; filename="Focentia-1.1.2.apk"`).
  - Official download landing page: `https://focentia.vercel.app/download`.
- **Current `versionCode` and `versionName`:**
  - Active release (`frontend/package.json` + `frontend/android/app/build.gradle`): `versionName = "1.1.2"`, `versionCode = 10102` (computed via `major * 10000 + minor * 100 + patch`).
  - **Current version divergence found across files:**
    - Root `package.json`: `"1.1.1"`
    - `frontend/src/config.ts`: `APP_VERSION` fallback `"1.1.1"`
    - `ota.config.json`: `minNativeVersion` `"1.1.0"`
    - Live GitHub `ota-latest/version.json`: `"1.1.1"` (`buildNumber: 10101`)
    - Live Vercel `https://focentia.vercel.app/downloads/release-manifest.json`: `"1.1.2"` (`versionCode: 10102`)
    - Live Vercel `https://focentia.vercel.app/version.json`: HTTP `404` (missing)
- **Release keystore path (never in GitHub):**
  - `C:\Users\fahim\.focentia-keystore\focentia-release.jks` (`%USERPROFILE%\.focentia-keystore\focentia-release.jks`), referenced by git-ignored `frontend/android/keystore.properties`.
  - Root `.gitignore` excludes `*.jks`, `*.keystore`, `keystore.properties`, `keystore-credentials.txt`.
  - Verified Release Signer Certificate SHA-256: `7b8a2b0dabbadc95f786147b97fd6cb7135721e5bf58908999406b4a5d510ab6`.
  - **Owner reminder:** Keep an encrypted/offline backup of `C:\Users\fahim\.focentia-keystore\focentia-release.jks` and its passwords; losing it makes seamless updates over installed APKs impossible.
- **Files where the current update-check code lives:**
  - Frontend update state machine & version check: `frontend/src/services/update/UpdateService.ts`
  - React hook & popup UI: `frontend/src/hooks/useUpdate.ts`, `frontend/src/components/update/UpdatePopup.tsx` (mounted in `frontend/src/components/WebAppShell.tsx`), `frontend/src/components/update/UpdateNavButton.tsx`
  - Android native OTA manager & Capacitor bridge: `frontend/android/app/src/main/java/com/focentia/app/ota/OtaUpdateManager.kt`, `frontend/android/app/src/main/java/com/focentia/app/FocentiaNativePlugin.kt`, `frontend/android/app/src/main/java/com/focentia/app/MainActivity.java`
  - Capacitor plugin TypeScript contract & web fallback: `frontend/src/plugins/focentia-native/definitions.ts`, `frontend/src/plugins/focentia-native/web.ts`
- **Backend deployment architecture:**
  - In production, **ONLY Vercel Serverless API** (`https://focentia.vercel.app/api/...` handled by `frontend/src/app/api/[...path]/route.ts`) is live (`frontend/.env.local` has `NEXT_PUBLIC_BACKEND_URL=""`, `frontend/src/lib/backendUrl.ts` defaults native APK calls to `https://focentia.vercel.app`).
  - The standalone Express backend in `backend/src/server.ts` (port `5000`) is local/Docker-only and is not deployed on a separate production server.

---

## Section 2 — Root-Cause Diagnosis of Broken In-App Update Flow (Part 2)

Tracing the full chain from `git push` -> Vercel/GitHub -> `UpdateService.ts` -> Android install revealed **5 concrete broken links**:

1. **Broken Link 1 — `git push` deploys to Vercel, but `UpdateService.ts` never checks Vercel:**
   - Pushing to `main` deploys `focentia.vercel.app` (which updated `/downloads/Focentia-1.1.2.apk` and `/downloads/release-manifest.json`), **but** `UpdateService.ts` (lines 653–668) ONLY fetches from GitHub (`github.com/.../releases/latest/download/version.json`, `raw.githubusercontent.com/.../ota-latest/version.json`, and `api.github.com/repos/.../releases/latest`).
   - `.github/workflows/release.yml` only triggers on `v*.*.*` git tags (`git push origin vX.Y.Z`), NOT on normal pushes to `main`. Because no `v1.1.2` tag was pushed, GitHub's `ota-latest/version.json` stayed stuck at `"version": "1.1.1"` (`buildNumber: 10101`). Meanwhile `https://focentia.vercel.app/version.json` returns `404`.
2. **Broken Link 2 — 6-Hour Foreground Resume Throttle + CDN Caching:**
   - `UpdateService.ts` (lines 461–469) throttles foreground `appStateChange` and `visibilitychange` checks with `if (now - p.lastCheckTime >= CHECK_INTERVAL_MS)` where `CHECK_INTERVAL_MS = 6 hours`. If you opened the app before pushing, returning the app to the foreground within 6 hours skips the update check completely.
   - Additionally, `raw.githubusercontent.com` serves `version.json` with `Cache-Control: max-age=300` (5-minute CDN cache).
3. **Broken Link 3 — `versionCode` Comparison Mismatch & Stale `minNativeVersion`:**
   - `UpdateService.ts` compares against `installedBuildNumber` (`activeBuildNumber`, which represents an OTA web bundle) instead of explicitly checking the installed APK's real Gradle `versionCode` (`nativeBuildNumber` from `PackageInfoCompat.getLongVersionCode(pInfo)` in `OtaUpdateManager.kt`).
   - `ota.config.json` still had `minNativeVersion: "1.1.0"`, so even when `1.1.2` changed native Kotlin code (`FocentiaBlockerService` / Distraction Blocker v2), the manifest did not flag a required native APK update.
4. **Broken Link 4 — No Native APK Download + `FileProvider` Install Intent:**
   - When `requiresNewApk` is true, `UpdatePopup.tsx` calls `openApkDownload()`, which in `UpdateService.ts` (lines 1148–1153) only runs `window.open(url, "_blank", "noopener,noreferrer")` pointing to `/download` (not direct in-app APK download + Android package installer intent).
   - `frontend/android/app/src/main/res/xml/file_paths.xml` only maps `my_images` / `my_cache_images` (no dedicated `apk-updates` path), and `REQUEST_INSTALL_PACKAGES` is currently absent from `AndroidManifest.xml` and blocked by `frontend/scripts/build_apk_release.mjs`.
5. **Broken Link 5 — Version Divergence Across 5 Files:**
   - Version numbers live separately in `frontend/package.json` (`1.1.2`), root `package.json` (`1.1.1`), `frontend/src/config.ts` (`1.1.1`), `ota.config.json` (`1.1.0`), `release.config.json`, and GitHub `version.json` (`1.1.1`).

**Important One-Time Transition Note for Phones Already on `v1.1.1` / `v1.1.2`:**
- Existing phones already running `v1.1.1` or `v1.1.2` have the old `UpdateService.ts` code baked in, which checks GitHub `ota-latest/version.json` and opens `apkUrl` in the browser.
- Therefore, when we ship `v1.1.3`, we will **also** publish a one-time bridge `version.json` on GitHub (`v1.1.3` with `minNativeVersion: "1.1.3"` and `apkUrl: "https://focentia.vercel.app/downloads/Focentia-1.1.3.apk"`). That makes existing phones show the popup to upgrade to `v1.1.3`, and from `v1.1.3` -> `v1.1.4+` every future push/release will use `https://focentia.vercel.app/version.json` (`Cache-Control: no-cache, no-store, must-revalidate, max-age=0`) and the fixed in-app update flow directly.

---

## Section 3 — Distraction Blocker Audit & Permission Conflicts (Part 4 & Rule 5)

### A. Current `AndroidManifest.xml` & Compiled APK Permissions (8 Permissions + 1 Service)
Verified directly from `frontend/android/app/src/main/AndroidManifest.xml`, `frontend/src/data/release-manifest.json`, and `frontend/src/config/release.config.json`:
1. `android.permission.INTERNET` (Network sync, auth, AI, update checks)
2. `android.permission.RECORD_AUDIO` (Bangla/English voice dictation)
3. `android.permission.POST_NOTIFICATIONS` (Focus/task notifications)
4. `android.permission.VIBRATE` (Timer completion haptic)
5. `android.permission.RECEIVE_BOOT_COMPLETED` (Restore reminders & blocker awareness on reboot)
6. `android.permission.WAKE_LOCK` (Reliable alarm delivery)
7. `android.permission.SCHEDULE_EXACT_ALARM` (Exact-minute reminders)
8. `android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` (**Special/Battery keep-alive** — prevents OEM battery killers from killing Distraction Blocker)
9. `FocentiaBlockerService` with `android.permission.BIND_ACCESSIBILITY_SERVICE` (`canRetrieveWindowContent="false"`, `typeWindowStateChanged`, `<queries>` LAUNCHER visibility — uses `TYPE_ACCESSIBILITY_OVERLAY` so `SYSTEM_ALERT_WINDOW`, `PACKAGE_USAGE_STATS`, and `QUERY_ALL_PACKAGES` are **NOT** declared).

**Rule 5 Conflict Check (Needs Explicit Owner Approval):**
- Under Part 1 Rule 5, `BIND_ACCESSIBILITY_SERVICE` (and optionally `REQUEST_INSTALL_PACKAGES` for Part 2 #5) are special permissions requiring explicit owner approval.
- Currently `SYSTEM_ALERT_WINDOW`, `QUERY_ALL_PACKAGES`, `PACKAGE_USAGE_STATS`, `FOREGROUND_SERVICE*`, `READ_SMS`, `READ_CALL_LOG`, `BIND_NOTIFICATION_LISTENER_SERVICE`, and `BIND_DEVICE_ADMIN` are **NOT** present.

### B. Real Bugs & Edge-Case Gaps Found in Distraction Blocker Code
1. **Pause / Resume Bug (`FocusPage.tsx` & `StopwatchTimer.tsx`):**
   - `handleConfirmPause()` (`FocusPage.tsx:534`) and `StopwatchTimer.handlePause()` (`StopwatchTimer.tsx:325`) do **not** call `blocker.syncFocusStop()`, so selected apps stay blocked while Focus is paused.
   - Also, resuming Focus (`timer.start()`) does **not** re-sync the shifted `endsAtMillis` to native (`BlockerStore`), so native blocking expires too early by the paused duration.
2. **Incoming Phone Call Edge Case (`InstalledAppsProvider.kt` & `FocentiaBlockerService.kt`):**
   - `InstalledAppsProvider.getSafePackages()` adds `defaultDialerPackage` and `ACTION_DIAL`, but separate OEM in-call UI packages (`com.android.incallui`, `com.samsung.android.incallui`, `com.google.android.dialer`, `InCallService` packages) are not in `STATIC_SAFE_PACKAGES`.
   - Worse, if a block overlay is already displayed when an incoming call arrives via heads-up notification (`com.android.systemui` is ignored by `isTransientSystemPackage`), the overlay stays on top unless dismissed! Fix: add `incallui` + resolved `InCallService` packages to `getSafePackages()` and automatically `removeOverlay()` in `FocentiaBlockerService` when `AudioManager.mode` is `MODE_RINGTONE`, `MODE_IN_CALL`, or `MODE_IN_COMMUNICATION`.
3. **300ms Debounce Re-Open Gap (`FocentiaBlockerService.kt:193`):**
   - `DEBOUNCE_MS` (300ms) can skip re-showing the block screen if `overlayView == null` (after closing/Home) and the user re-taps the blocked app within 300ms. Fix: only debounce when `overlayView != null && overlayPkg == pkg`.
4. **Timer Finish Notification & Reboot Sync (`FocusNotificationHelper.kt` & `FocentiaBlockerService.kt`):**
   - When a Focus timer finishes (`endsAtMillis` reached) while Focentia is closed or backgrounded and no blocked app is opened, `FocusNotificationHelper`'s ongoing notification (`"ফোকাস চলছে • X টি অ্যাপ ব্লকড"`) stays visible until a new accessibility event fires.
   - `onServiceConnected()` does not call `FocusNotificationHelper.sync(this, store.loadConfig(), store.loadFocusState())` after device reboot.
   - Fix: schedule a `mainHandler` / `AlarmManager` expiry cleanup at `endsAtMillis` and call `FocusNotificationHelper.sync` in `onServiceConnected()`.
5. **Glory Warning Style Confirmation:**
   - Currently `BlockScreenViewFactory.kt` displays a full-screen opaque block view with Glory (`glory_stern` / `glory_calm`) and one static line (`"ফোকাস চলছে — পড়ায় মন দাও 💪"`), rather than a top notch banner or rotating Glory motivational lines. Owner approval needed on preferred warning style.

---

## Section 4 — Ordered Step-by-Step Implementation Plan

Each step below will be executed **one at a time**, fully verified before advancing, and reported in simple Bangla.

### Step 1 — [x] VERIFIED — Create Permanent Rules File & Update Agent Guardrails (`PART 1` + `PART 5`)
- **Files to create/update:**
  - `APK_DISTRIBUTION_RULES.md` (new, project root) — exact 6 permanent rules from Part 1 + the 9-step "Every update checklist" from Part 5.
  - `AGENTS.md` (update top rule) — add explicit instruction: *"Before ANY task, update, or git push, read `APK_DISTRIBUTION_RULES.md` fully and follow every rule in it."*
  - `.agent/APK_DISTRIBUTION_AND_UPDATE_RULES.md` — align with `APK_DISTRIBUTION_RULES.md` (including owner-approved permissions and 9-step checklist) so `.agent/` docs never contradict root rules.
- **What could break:** Nothing in app runtime; must ensure `.gitignore` protections (`*.jks`, `*.keystore`, `keystore.properties`, `keystore-credentials.txt`) remain untouched.
- **Verification:**
  - Read `APK_DISTRIBUTION_RULES.md`, `AGENTS.md`, and `.agent/APK_DISTRIBUTION_AND_UPDATE_RULES.md` in full to verify exact wording and completeness.
  - Run `git status` and verify `.gitignore` coverage (`git check-ignore -v frontend/android/keystore.properties`).

### Step 2 — [x] VERIFIED — Single Source of Truth Versioning, `public/version.json` & Auto-Synced `/download` Page (`PART 1 Rule 6` + `PART 2 #1, #2, #7`)
- **Files to create/update:**
  - `version.config.json` (new, project root) — single source of truth holding `versionName`, `versionCode`, `minNativeVersion`, `mandatory`, `apkBaseUrl`, `releaseNotes`.
  - `scripts/sync_version.mjs` (new) — reads `version.config.json` (and built APK if present) and atomically updates:
    1. `package.json` (`version`)
    2. `frontend/package.json` (`version`)
    3. `frontend/src/config.ts` (`APP_VERSION`)
    4. `ota.config.json` (`minNativeVersion`, `mandatory`)
    5. `frontend/public/version.json` (`latestVersion`, `version`, `versionCode`, `buildNumber`, `minNativeVersion`, `apkUrl`, `bundleUrl`, `sha256`, `sizeBytes`, `releaseNotes`, `mandatory`, `releasedAt`)
    6. `frontend/src/config/release.config.json` + `frontend/src/data/release-manifest.json` + `frontend/public/downloads/release-manifest.json`
  - `frontend/android/app/build.gradle` — read `versionName` and `versionCode` directly from `version.config.json` (with fallback to `frontend/package.json`).
  - `frontend/scripts/build_apk_release.mjs` & `frontend/scripts/sync_release_config.mjs` — automatically calculate exact APK `sizeBytes` and `sha256`, enforce `AndroidManifest.xml` + `aapt` permission gate, and write `version.json` + `release.config.json` + `release-manifest.json` together.
  - `frontend/next.config.ts` — add strict `Cache-Control: no-cache, no-store, must-revalidate, max-age=0` + `Access-Control-Allow-Origin: *` headers for `/version.json` alongside existing `/downloads/Focentia-*.apk` headers (`Content-Type: application/vnd.android.package-archive`, `Content-Disposition: attachment; filename=":apkFile"`).
  - `frontend/public/sw.js` — bypass `/version.json` alongside `/downloads/` and `/download` so Service Worker never serves stale version data.
  - `frontend/src/app/download/DownloadLanding.tsx` & `i18n.ts` — confirm all 6 Rule 6 items (App name, Version, File size, what the app does, Required permissions + reasons, SHA-256 checksum, Unknown-sources install steps) render automatically from `release.config.json`.
- **What could break:**
  - Static Capacitor export (`build_capacitor.mjs`) bundles `frontend/public/*`; ensure `public/downloads/` continues to be stashed so APKs never bloat themselves, while `version.json` is excluded or ignored safely.
  - `DownloadLanding.tsx` / `next.config.ts` header matching on `:apkFile` must keep working on Vercel.
- **Verification:**
  - Run `node scripts/sync_version.mjs --check` (verify all version files match 100%).
  - Run `npx --prefix frontend tsc --noEmit` and `npm run build --prefix frontend`.
  - Start local `next start` server and run `curl.exe -I` / `Invoke-WebRequest` against `/version.json`, `/download`, and `/downloads/Focentia-1.1.2.apk` to verify HTTP `200`, `no-cache` headers on `/version.json`, and `application/vnd.android.package-archive` on the APK.

### Step 3 — [x] VERIFIED — Fix In-App Update Popup, Foreground Checks & APK Update Install Flow (`PART 2 #3, #4, #5, #6`)
- **Files to create/update:**
  - `frontend/src/services/update/UpdateService.ts`:
    - Primary manifest endpoint: `https://focentia.vercel.app/version.json?t=${ts}` (with `cache: "no-store"`), plus fallback to GitHub `ota-latest` / Releases.
    - Check on app launch AND whenever returning to foreground (`appStateChange` / `visibilitychange`) with a short 30-second anti-spam debounce instead of 6 hours!
    - Compare installed APK's real Gradle `versionCode` (`nativeBuildNumber` from `PackageInfoCompat.getLongVersionCode`) directly against server `versionCode`, AND compare `activeBuildNumber` for web/OTA updates.
    - Support both `latestVersion` / `versionCode` and `version` / `buildNumber` in `normalizeManifest`.
    - When server `versionCode > nativeBuildNumber` (or `minNativeVersion > nativeVersion`), show the update popup (`requiresNewApk = true`). On tap, follow owner's chosen install mode (Option A: native streaming APK download + SHA-256 verification + `FileProvider` install intent; OR Option B: direct HTTPS APK download link).
  - `frontend/src/components/update/UpdatePopup.tsx`:
    - Show real progress bar & percentage during APK download (if Option A), clear Bangla status/error messages (including `"Unknown sources"` permission prompt guidance if blocked on Android 8+), and clean single-tap action.
  - `frontend/src/plugins/focentia-native/definitions.ts` & `web.ts`, `FocentiaNativePlugin.kt`:
    - Add `downloadAndInstallApk({ apkUrl, sha256, versionName, versionCode, sizeBytes })` + `canRequestPackageInstalls()` / `openInstallUnknownAppsSettings()` (if Option A is approved) and emit `otaProgress` / `apkDownloadProgress`.
  - `frontend/android/app/src/main/java/com/focentia/app/ota/ApkUpdateInstaller.kt` (if Option A is approved) & `res/xml/file_paths.xml` & `AndroidManifest.xml` & `build_apk_release.mjs`.
  - `scripts/verify_ota_update_system.ts` & `frontend/android/app/src/test/java/com/focentia/app/ota/OtaUpdateManagerTest.kt`:
    - Add unit tests for `versionCode` comparison, `version.json` normalization, foreground resume re-check, and SHA-256 verification.
- **What could break:**
  - Installing an APK with mismatched signing cert or lower `versionCode` (Android rejects with `INSTALL_FAILED_UPDATE_INCOMPATIBLE` / `INSTALL_FAILED_VERSION_DOWNGRADE`). Prevented by `build_apk_release.mjs` signer SHA-256 assertion + monotonic `versionCode`.
  - Downloading corrupt/partial APK on flaky mobile data. Prevented by writing to `.part`, full SHA-256 check before renaming to `.apk` and firing `ACTION_VIEW` `FileProvider` intent.
- **Verification:**
  - Run `gradlew.bat testDebugUnitTest compileReleaseKotlin` (Android JVM tests + Kotlin compile).
  - Run `npx --prefix frontend tsc --noEmit` and `npx tsx scripts/verify_ota_update_system.ts`.

### Step 4 — [x] VERIFIED — Distraction Blocker Fixes & Edge-Case Hardening (`PART 4`)
- **Files to update:**
  - `frontend/src/components/pages/FocusPage.tsx` & `frontend/src/components/focus/StopwatchTimer.tsx`:
    - Call `blocker.syncFocusStop()` when Focus or Stopwatch is paused, and re-call `blocker.syncFocusStart(...)` with updated `endsAtMillis` (or elapsed `startedAtMillis`) when resumed.
    - Ensure Focus timer completion, early exit, break start/skip, and logout/account switch always synchronize blocker state cleanly.
  - `frontend/android/app/src/main/java/com/focentia/app/blocker/InstalledAppsProvider.kt` & `AndroidManifest.xml`:
    - Add OEM in-call UI packages (`com.android.incallui`, `com.samsung.android.incallui`, `com.google.android.dialer`, `com.android.server.telecom`) and resolved `InCallService` packages to `getSafePackages()`.
  - `frontend/android/app/src/main/java/com/focentia/app/FocentiaBlockerService.kt`:
    - Check `AudioManager.mode` (`MODE_RINGTONE`, `MODE_IN_CALL`, `MODE_IN_COMMUNICATION`) before blocking and inside watchdog so incoming/active phone calls immediately clear any block overlay.
    - Fix 300ms debounce so it only skips re-rendering when the overlay is already visible for the same package (`overlayView != null && overlayPkg == pkg`).
    - Re-sync `FocusNotificationHelper` inside `onServiceConnected()` (post-reboot persistence) and schedule exact-time cleanup when `endsAtMillis` expires.
  - `frontend/android/app/src/main/java/com/focentia/app/blocker/BlockScreenViewFactory.kt`:
    - Add Glory warning enhancement according to owner's choice in Question 3 (e.g., rotating Bangla Glory motivational warnings / optional notch-style warning behavior).
  - `frontend/android/app/src/test/java/com/focentia/app/blocker/BlockEngineTest.kt`:
    - Add tests for `com.focentia.app` self-exclusion, incoming call / safe-list exclusion, focus expiry, break unblock, and outside-focus non-blocking.
- **What could break:**
  - Focus timer/stopwatch pause/resume flows or `BlockEngine` schedule evaluation. Mitigated by unit tests and `tsc` + Next.js build checks.
- **Verification:**
  - Run `gradlew.bat testDebugUnitTest compileReleaseKotlin`, `npx --prefix frontend tsc --noEmit`, `npm run build --prefix frontend`.

### Step 5 — [x] VERIFIED — Production-Level Verification of Every Built Feature (`PART 3`)
- **Scope:** Inventory every feature across Focentia (Auth, Pre-verification OTP, Password Reset, Multi-Account & Guest Migration, Dashboard, Planner & Routines, Focus & Stopwatch, Distraction Blocker, In-App Update, Notes/Workspace & Shared Notes, Mind Space, Personal Diary, Learning Hub, Voice/STT & Cloud Fallback, Notifications & Web Push, Local Dexie & E2EE Sync, Glory AI & Quotas, Admin Control Center, Supervisor Portal, `/download` page) and verify each with real executions:
  - Production builds: `npm run build --prefix backend` (exit 0), `npm run build --prefix frontend` (exit 0, 44/44 pages), `tsc -p frontend/tsconfig.json --noEmit` (exit 0)
  - Android Gradle JVM tests: `gradlew.bat testDebugUnitTest --no-daemon` (`gradle-wrapper.properties` restored to `8.14.3` — 24/24 passed: `BlockEngineTest` 15/15, `OtaUpdateManagerTest` 8/8, `ExampleUnitTest` 1/1)
  - Automated suites & DB persistence: `test_auth_isolation` (20/20), `test_e2ee_crypto_and_sync` (22/22), `verify_automatic_cross_device_sync` (15/15), `test_deletion_permanence` (pass), `verify_router_glory` (pass), `verify_token_allocation` (pass), `test_voice_system` (12/12), `test_continuous_speech` (pass), `audit_bundle_secrets` (6/6), `verify_ota_update_system` (8/8 groups), `verify_production_readiness` (35/35), `verify_offline_sync` (pass), `test_shared_notes` (DB pass), `test_pre_verification_e2e` (DB pass), `audit_notification_system` (33/33 DB+VAPID), `verify_admin_security_matrix` (20/20), `verify_admin_functional_deep` (18/18), `test_admin_db_security` (15/15), `test_admin_e2e_pipeline` (10/10), `verify-ai-backend-db` (14/14), `verify-all-backend` (15/22 pass; 7 Gemini AI calls failed with 401 `ACCOUNT_STATE_INVALID`)
  - Live local Next.js (`verify_routes_runtime` 9/9, `/version.json` 200 no-cache, `/downloads/Focentia-1.1.2.apk` `application/vnd.android.package-archive`, `/api/admin/me` 401) & live Vercel (`https://focentia.vercel.app` `/`, `/app`, `/download`, `/downloads/Focentia-1.1.2.apk` HEAD 200, `/api/flags/public` 200, `/api/admin/me` 401, `/api/ai/tokens` 200, `/api/ai/parse-task` 500 due to live Gemini key `401 ACCOUNT_STATE_INVALID`)
  - `adb devices -l` = 0 connected devices/emulators (physical-device UI/Android permission flows honestly marked `❓` with test instructions for owner)
- **Files touched in Step 5:** Restored `frontend/android/gradle/wrapper/gradle-wrapper.properties` back to `gradle-8.14.3-bin.zip` (an external update at `10:10:54` had bumped it to `9.7.1`, breaking AGP `8.13.0`). No other code modified.

### Step 6 — [x] VERIFIED — Signed Release APK (`v1.1.3`), GitHub + Vercel Deploy & Live End-to-End Verification (`PART 5`)
- **Scope:** Execute the 9-step "Every update checklist":
  1. Read `APK_DISTRIBUTION_RULES.md`.
  2. Bump `version.config.json` to `1.1.3` (`versionCode: 10103`), run `node scripts/sync_version.mjs`.
  3. Build signed release APK (`npm run apk:release --prefix frontend`).
  4. Inspect `AndroidManifest.xml` and `aapt dump permissions` output and report exact permission list to owner.
  5. Verify auto-calculated SHA-256 & file size in `frontend/public/version.json` and `frontend/src/config/release.config.json`.
  6. Update `.agent/CURRENT_STATE.md`, `.agent/FEATURES.md`, `.agent/DECISIONS.md`.
  7. Push to `main` (and bridge tag `v1.1.3` if needed for old `1.1.1`/`1.1.2` phones) so Vercel deploys `https://focentia.vercel.app`.
  8. Verify live URLs with `curl.exe -I` and `GET`:
     - `https://focentia.vercel.app/downloads/Focentia-1.1.3.apk` (`200`, `Content-Type: application/vnd.android.package-archive`, matching `Content-Length` & SHA-256)
     - `https://focentia.vercel.app/version.json` (`200`, `no-cache` headers, `versionCode: 10103`)
     - `https://focentia.vercel.app/download` (`200`, displays `1.1.3`, size, SHA-256, permissions)
  9. Confirm update popup behavior (via emulator/ADB if connected, or provide exact verification steps for the owner's phone) and deliver the final Bangla summary report.
