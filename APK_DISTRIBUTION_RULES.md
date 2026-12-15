# APK_DISTRIBUTION_RULES.md — Permanent APK Distribution, Signing & Update Rules

**Status:** Mandatory Permanent Rulebook  
**App Name:** Focentia  
**Package Name:** `com.focentia.app`  
**Owner Approval Required:** Before ANY task, update, or `git push`, read this file fully and follow every rule in it. If any rule ever needs to be broken or modified, you MUST obtain explicit permission from the owner first.

---

## Permanent APK Distribution Rules

1. **Download from our own HTTPS website.**
   - The APK is downloaded only from the `/download` page of our own HTTPS site (`https://focentia.vercel.app/download`), with a direct APK file link (`https://focentia.vercel.app/downloads/Focentia-<version>.apk`).
   - Never host or distribute Focentia APKs through third-party file-sharing links.

2. **Proper release signing.**
   - Never ship a debug build (`app-debug.apk` or any APK signed with `CN=Android Debug`).
   - Always build a release APK and sign it with our own release keystore (`npm run apk:release`).
   - Keystore location: `%USERPROFILE%\.focentia-keystore\focentia-release.jks` (referenced by `frontend/android/keystore.properties`).
   - Never push the keystore or its passwords to GitHub (keep `*.jks`, `*.keystore`, `keystore.properties`, `keystore-credentials.txt`, and `*service-account*.json` in `.gitignore`).
   - If the keystore is lost, updates over existing installed apps become impossible — always remind the owner to keep an offline/encrypted backup of the keystore and its passwords.

3. **Fixed package identity.**
   - The package name is always `com.focentia.app`.
   - The release signing certificate SHA-256 fingerprint is permanently locked to:
     `7b8a2b0dabbadc95f786147b97fd6cb7135721e5bf58908999406b4a5d510ab6`
   - Once released, the package name and the signing key must never change.

4. **HTTPS + correct MIME type.**
   - The server must serve the APK with `Content-Type: application/vnd.android.package-archive`, over HTTPS only (alongside `Content-Disposition: attachment; filename="Focentia-<version>.apk"` and `X-Content-Type-Options: nosniff`).
   - Configure this in Vercel / Next.js (`frontend/next.config.ts` or `vercel.json`) and bypass `/downloads/*`, `/download`, and `/version.json` in `frontend/public/sw.js`.
   - After every deploy, verify the real live URL with `curl -I` (or `curl.exe -I`).

5. **No unnecessary risky permissions.**
   - Never include SMS (`READ_SMS`, `RECEIVE_SMS`, `SEND_SMS`), Call Log (`READ_CALL_LOG`, `WRITE_CALL_LOG`, `PROCESS_OUTGOING_CALLS`), Device Admin (`BIND_DEVICE_ADMIN`), `BIND_ACCESSIBILITY_SERVICE`, `BIND_NOTIFICATION_LISTENER_SERVICE`, `QUERY_ALL_PACKAGES`, or `ACCESS_NOTIFICATION_POLICY` (strictly no notification interception).
   - Special permissions are allowed ONLY if a core feature truly requires it AND the owner explicitly approves it.
   - Before every build, inspect the permission list in `frontend/android/app/src/main/AndroidManifest.xml` (and `aapt dump permissions` on the compiled release APK) and tell the owner exactly what is in it.

   **Owner-Approved Permissions Register (Updated December 15, 2026):**
   - *Standard Permissions:*
     - `android.permission.INTERNET` — Encrypted sync, authentication, Glory AI, and update checks.
     - `android.permission.RECORD_AUDIO` — Voice dictation when the user taps the mic.
     - `android.permission.MODIFY_AUDIO_SETTINGS` — Audio routing/capture inside Capacitor WebView for Groq Whisper voice dictation (owner-approved December 8, 2026).
     - `android.permission.POST_NOTIFICATIONS` — Study session, task, reminder, and ongoing Notch/Blocker service notifications.
     - `android.permission.VIBRATE` — Gentle haptic feedback on timer completion.
     - `android.permission.RECEIVE_BOOT_COMPLETED` — Restores reminders, blocker, and Notch state after device restart.
     - `android.permission.WAKE_LOCK` — Reliable scheduled alarm delivery.
     - `android.permission.SCHEDULE_EXACT_ALARM` — Exact-minute task and study reminders.
   - *Owner-Approved Special Permissions / Services (Updated December 15, 2026):*
     - `android.permission.PACKAGE_USAGE_STATS` — Core Distraction Blocker (Focus Mode, Schedules, Always Block). Reads only foreground package transitions via `UsageStatsManager`; never reads screen text, messages, or passwords.
     - `android.permission.SYSTEM_ALERT_WINDOW` — Displays the Distraction Blocker overlay and Focentia Notch floating overlay (`TYPE_APPLICATION_OVERLAY`).
     - `android.permission.FOREGROUND_SERVICE` & `android.permission.FOREGROUND_SERVICE_SPECIAL_USE` — Keeps `FocentiaBlockerService` and `NotchService` running reliably when enabled.
     - `android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` — Prevents Android/OEM battery savers from killing Distraction Blocker during active Focus sessions or schedules.
     - `android.permission.REQUEST_INSTALL_PACKAGES` — Enables In-App APK Auto-Update installation via `FileProvider` after full SHA-256 verification.
   - *Owner-Approved Single-APK Deliberate Exception (Updated December 15, 2026):*
     - `BIND_ACCESSIBILITY_SERVICE` (`com.focentia.app.reels.ReelsCounterService`) is included in the **single unified release APK** (`Focentia-<version>.apk`, package ID `com.focentia.app`, same release keystore) strictly for on-device Reels/Shorts counting.
     - Strict minimal XML config (`frontend/android/app/src/main/res/xml/reels_counter_service_config.xml`): restricted via `android:packageNames` to the 6 target social packages (`com.facebook.katana`, `com.facebook.lite`, `com.instagram.android`, `com.google.android.youtube`, `com.zhiliaoapp.musically`, `com.ss.android.ugc.trill`), `canRetrieveWindowContent="false"`, `canPerformGestures="false"`, `notificationTimeout="100"`, zero text/contentDescription reading, zero polling loops, zero wake locks.
     - Remains inactive until the user explicitly turns on Reels Counter and accepts the prominent disclosure sheet. Distraction Blocker (`FocentiaBlockerService`) remains completely separate and never depends on Accessibility.

6. **The download page must clearly show:**
   - App name (`Focentia`)
   - Version (`1.x.y`)
   - File size (`MB`)
   - What the app does
   - Required permissions (with a clear reason for each, matching the actual APK)
   - SHA-256 checksum (and signing certificate fingerprint)
   - Installation instructions (including how to allow "Unknown sources")
   - **On every new release, Version, File size, and SHA-256 must be calculated automatically from the new APK and written to the page (`frontend/src/config/release.config.json` and `frontend/public/version.json`).** No hand-written stale values.

---

## Every update checklist

Follow every step below in order before and after every update or GitHub push:

1. Read `APK_DISTRIBUTION_RULES.md` fully.
2. Bump `versionCode` / `versionName` from the single source of truth.
3. Build the signed APK with the release keystore (`npm run apk:release --prefix frontend`).
4. Inspect the manifest permission list (`frontend/android/app/src/main/AndroidManifest.xml` + `aapt dump permissions`) and report it to the owner.
5. Calculate the APK's SHA-256 and file size automatically and write them into `version.json` and the `/download` page config (`frontend/src/config/release.config.json`).
6. Push and deploy (`git push origin main`).
7. After deploy, verify on the real live URL (`https://focentia.vercel.app`): the APK downloads, the MIME type is `application/vnd.android.package-archive` (`curl -I`), and `version.json` returns the new values with no-cache headers.
8. Confirm the update popup appears from the previous version (test directly via `adb`/device if possible; otherwise tell the owner exactly what to test on their phone).
9. Give the owner a short report in simple Bangla: what changed, what was verified, and what is left.
