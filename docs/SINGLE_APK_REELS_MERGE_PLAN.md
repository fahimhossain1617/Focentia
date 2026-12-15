# Focentia Single-APK Reels Merge — Implementation Plan

**Branch:** `feat/reels-counter-v2` -> `main`  
**Rollback Tag:** `pre-reels-merge` (points to `0d99107`)  
**Target Version:** `1.1.17` (`versionCode: 10117`)  
**Package ID:** `com.focentia.app` (signed with locked release keystore `7b8a2b0dabbadc95f786147b97fd6cb7135721e5bf58908999406b4a5d510ab6`)

## Steps

1. **Android Source & Manifest Consolidation:**
   - Move `ReelsContainerSignatures.kt`, `ReelsCounterService.kt`, `ReelsPlatformRules.kt`, and `ReelsWatchSessionTracker.kt` from `src/reels/java/...` to `src/main/java/...`.
   - Move `reels_counter_service_config.xml` to `src/main/res/xml/` and `ReelsCounterEngineTest.kt` to `src/test/java/com/focentia/app/reels/`.
   - Merge `reels_counter_service_label` & `reels_counter_service_description` into `src/main/res/values/strings.xml` (and Bangla translation into `values-bn/strings.xml`).
   - Add `ReelsCounterService` (`android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE"`, minimal XML config, `canPerformGestures="false"`, `canRetrieveWindowContent="false"`, 6 social packages only) to `src/main/AndroidManifest.xml`.
   - Remove `src/reels/` and `src/testReels/`.
   - Remove `productFlavors` (`standard` / `reels`) from `frontend/android/app/build.gradle` and set `REELS_COUNTER_ENABLED = true` in `defaultConfig`.

2. **Frontend Native-Always Behavior:**
   - Remove `"Not available in this version"` / `"এই ভার্সনে নেই"` UI branches on native Android in `ReelsCounterSettingsPage.tsx`, `useReelsCounterData.ts`, and `types.ts`.
   - Preserve `"Not available"` fallback strictly when running in non-native web browsers (`!isAndroid`).

3. **Rules & Build Scripts:**
   - Update `PROJECT_RULES.md`, `APK_DISTRIBUTION_RULES.md`, and `LIGHTWEIGHT_RULES.md` for the single-APK architecture and documented minimal Accessibility exception.
   - Update `build_apk_release.mjs` (`assembleRelease` -> `Focentia-<version>.apk`) and `build_apk_debug.mjs` (`assembleDebug`).
   - Retire `build_apk_reels.mjs`, `release-reels-manifest.json`, `-reels.apk`, and `apk:reels` / `apk:all` scripts.
   - Bump `version.config.json` to `1.1.17` (`10117`) and sync `version.json`, `release.config.json`, `release-manifest.json`, `package.json`, and `config.ts`.

4. **Verification, Git Merge & Live Verification:**
   - Run TypeScript unit tests, Gradle `testReleaseUnitTest`, `tsc --noEmit`, ESLint, `npm run build --prefix frontend`, and `npm run apk:release --prefix frontend`.
   - Audit compiled APK via `apksigner verify`, `aapt dump permissions`, `aapt dump badging`, and `aapt dump xmltree`.
   - Commit on `feat/reels-counter-v2`, merge into `main`, push `origin main`, and verify live `/download`, `/version.json`, and `/downloads/Focentia-1.1.17.apk` SHA-256 & headers.
