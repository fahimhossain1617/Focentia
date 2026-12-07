# APK_DISTRIBUTION_AND_UPDATE_RULES.md — Permanent Release, Signing & Play Protect Safety Protocol

**Status:** Mandatory Permanent Project Rule  
**Applies To:** Every future APK release, OTA web-bundle update, and `/download` page update for **Focentia**.

---

## 1. The 6 Non-Negotiable Direct APK Distribution Rules

Every release build (`npm run apk:release`) and every future update MUST obey all 6 rules below without exception:

### Rule 1 — Official HTTPS Download Page
- Distribute the APK exclusively from our own HTTPS website: `https://focentia.vercel.app/download` (with direct APK link `/downloads/Focentia-<version>.apk`).
- Never host release APKs on untrusted third-party file-sharing links.

### Rule 2 — Proper Release Keystore Signing (Never Debug)
- Always build a signed **release APK** (`assembleRelease` via `npm run apk:release --prefix frontend`) signed with our private release keystore (`%USERPROFILE%\.focentia-keystore\focentia-release.jks`, referenced via git-ignored `frontend/android/keystore.properties`).
- Never distribute `app-debug.apk` or an APK signed with `CN=Android Debug`.
- Never commit `*.jks`, `*.keystore`, or `keystore.properties` to Git.

### Rule 3 — Immutable Package Identity & Signing Certificate
- `applicationId` MUST stay permanently locked to: `com.focentia.app`.
- The release signing certificate SHA-256 fingerprint MUST stay permanently locked to:
  `7b8a2b0dabbadc95f786147b97fd6cb7135721e5bf58908999406b4a5d510ab6`
- Changing either the package name or keystore breaks seamless upgrades for all existing users and hurts Play Protect reputation.

### Rule 4 — HTTPS + Correct APK MIME Headers
- Serve all `/downloads/Focentia-*.apk` files strictly over HTTPS with headers configured in `frontend/next.config.ts`:
  - `Content-Type: application/vnd.android.package-archive`
  - `Content-Disposition: attachment; filename="Focentia-<version>.apk"`
  - `X-Content-Type-Options: nosniff`
- Keep `/downloads/*` and `/download` bypassed in `frontend/public/sw.js` so the Service Worker never corrupts APK downloads.

### Rule 5 — Release APK Permissions & Play Protect Policy (Updated per v1.1.2 Distraction Blocker v2)
- **WHY:** Google Play Protect Enhanced Fraud Protection can flag sideloaded APKs declaring `BIND_ACCESSIBILITY_SERVICE`, `SYSTEM_ALERT_WINDOW`, `QUERY_ALL_PACKAGES`, `PACKAGE_USAGE_STATS`, `REQUEST_INSTALL_PACKAGES`, `BIND_NOTIFICATION_LISTENER_SERVICE`, or `BIND_DEVICE_ADMIN`.
- **PERMITTED release permissions & services (per v1.1.2):**
  - `android.permission.INTERNET`
  - `android.permission.RECORD_AUDIO`
  - `android.permission.POST_NOTIFICATIONS`
  - `android.permission.VIBRATE`
  - `android.permission.RECEIVE_BOOT_COMPLETED`
  - `android.permission.WAKE_LOCK`
  - `android.permission.SCHEDULE_EXACT_ALARM`
  - `android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` (recommended keep-alive for Distraction Blocker)
  - `FocentiaBlockerService` (`BIND_ACCESSIBILITY_SERVICE`, `canRetrieveWindowContent="false"`, package name only, using `TYPE_ACCESSIBILITY_OVERLAY` without `SYSTEM_ALERT_WINDOW` and `<queries>` LAUNCHER without `QUERY_ALL_PACKAGES`)
- **STRICTLY FORBIDDEN in `src/main/AndroidManifest.xml` & release APK:**
  - `SYSTEM_ALERT_WINDOW`, `QUERY_ALL_PACKAGES`, `PACKAGE_USAGE_STATS`, `ACCESS_NOTIFICATION_POLICY`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`, `READ_SMS`/`RECEIVE_SMS`/`SEND_SMS`, `READ_CALL_LOG`/`WRITE_CALL_LOG`, `REQUEST_INSTALL_PACKAGES`, `BIND_NOTIFICATION_LISTENER_SERVICE`, `BIND_DEVICE_ADMIN`.
  - `frontend/scripts/build_apk_release.mjs` automatically checks `aapt dump permissions` and the merged release `AndroidManifest.xml` and **fails the build** if any forbidden permission or service is present.

### Rule 6 — Transparent `/download` Page Metadata
- `frontend/src/config/release.config.json` (synced automatically via `npm run release:sync --prefix frontend` during `apk:release`) and `/download` MUST always clearly display (in both Bangla and English):
  1. App name (`Focentia`)
  2. Version (`1.x.y`)
  3. Exact file size (`MB`)
  4. What the app does
  5. Exact required permissions (matching `aapt dump permissions` of the actual release APK — zero hidden or stale permissions)
  6. Exact SHA-256 checksum & signer certificate fingerprint
  7. Clear step-by-step installation instructions

---

## 2. Future Update Workflow (OTA vs. New APK)

1. **Standard UI / Feature / Bugfix Updates (99% of updates — NO new APK needed):**
   - Run `npm run release` (bumps version, commits, creates `vX.Y.Z` tag, pushes to GitHub).
   - `.github/workflows/release.yml` automatically builds `bundle.zip` + `version.json` and publishes via GitHub Releases.
   - Installed apps update automatically inside the app with real progress bar, SHA-256 verification, and 10-second rollback safety — **without triggering Android APK installation or Play Protect re-scans**.
2. **Native Shell / APK Updates (only when Kotlin, Capacitor plugins, or Android SDK change):**
   - Verify `src/main/AndroidManifest.xml` contains **zero** forbidden permissions (Rule 5).
   - Run `npm run apk:release --prefix frontend` (runs `apksigner`, `aapt` forbidden-permission gate, merged-manifest Accessibility/NotificationListener/DeviceAdmin gate, SHA-256 generation, and `release:sync`).
   - Verify `frontend/src/config/release.config.json` lists only the clean permissions and exact SHA-256.
   - Commit & push to `main` so `https://focentia.vercel.app/download` serves the new APK with `application/vnd.android.package-archive`.
   - If the new OTA bundle requires the new native APK, bump `minNativeVersion` in `ota.config.json`.
