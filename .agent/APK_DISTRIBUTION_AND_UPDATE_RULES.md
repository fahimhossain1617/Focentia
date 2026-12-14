# APK_DISTRIBUTION_AND_UPDATE_RULES.md — Companion Reference to `APK_DISTRIBUTION_RULES.md`

**Status:** Mandatory Permanent Project Rule  
**Authoritative Root Rulebook:** [`APK_DISTRIBUTION_RULES.md`](../APK_DISTRIBUTION_RULES.md) *(Read `APK_DISTRIBUTION_RULES.md` fully before ANY task, update, or `git push`.)*  
**Applies To:** Every future APK release, OTA web-bundle update, `version.json`, and `/download` page update for **Focentia**.

---

## 1. The 6 Non-Negotiable Direct APK Distribution Rules

Every release build (`npm run apk:release`) and every future update MUST obey all 6 rules in `APK_DISTRIBUTION_RULES.md` without exception:

### Rule 1 — Official HTTPS Download Page
- Distribute the APK exclusively from our own HTTPS website: `https://focentia.vercel.app/download` (with direct APK link `/downloads/Focentia-<version>.apk`).
- Never host release APKs on untrusted third-party file-sharing links.

### Rule 2 — Proper Release Keystore Signing (Never Debug)
- Always build a signed **release APK** (`assembleRelease` via `npm run apk:release --prefix frontend`) signed with our private release keystore (`%USERPROFILE%\.focentia-keystore\focentia-release.jks`, referenced via git-ignored `frontend/android/keystore.properties`).
- Never distribute `app-debug.apk` or an APK signed with `CN=Android Debug`.
- Never commit `*.jks`, `*.keystore`, `keystore.properties`, `keystore-credentials.txt`, or `*service-account*.json` to Git.
- Always remind the owner to keep a safe backup of the keystore and passwords.

### Rule 3 — Immutable Package Identity & Signing Certificate
- `applicationId` MUST stay permanently locked to: `com.focentia.app`.
- The release signing certificate SHA-256 fingerprint MUST stay permanently locked to:
  `7b8a2b0dabbadc95f786147b97fd6cb7135721e5bf58908999406b4a5d510ab6`
- Changing either the package name or keystore breaks seamless upgrades for all existing users.

### Rule 4 — HTTPS + Correct APK MIME Headers
- Serve all `/downloads/Focentia-*.apk` files strictly over HTTPS with headers configured in `frontend/next.config.ts`:
  - `Content-Type: application/vnd.android.package-archive`
  - `Content-Disposition: attachment; filename="Focentia-<version>.apk"`
  - `X-Content-Type-Options: nosniff`
- Keep `/downloads/*`, `/download`, and `/version.json` bypassed in `frontend/public/sw.js` so the Service Worker never corrupts APK downloads or serves stale `version.json` data.
- Serve `https://focentia.vercel.app/version.json` with `Cache-Control: no-cache, no-store, must-revalidate, max-age=0`.
- Verify live headers on every deploy with `curl -I`.

### Rule 5 — Permissions & Owner-Approved Special Declarations (Updated December 15, 2026)
- **STRICTLY FORBIDDEN in `src/main/AndroidManifest.xml` & release APK:**
  - `READ_SMS`, `RECEIVE_SMS`, `SEND_SMS`, `READ_CALL_LOG`, `WRITE_CALL_LOG`, `PROCESS_OUTGOING_CALLS`, `BIND_DEVICE_ADMIN`, `BIND_ACCESSIBILITY_SERVICE`, `QUERY_ALL_PACKAGES`, `ACCESS_NOTIFICATION_POLICY`, and `<uses-permission android:name="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE" />`.
- **PERMITTED release permissions & services (Explicitly Approved by Owner):**
  - Standard: `INTERNET`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `POST_NOTIFICATIONS`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `SCHEDULE_EXACT_ALARM`.
  - Owner-Approved Special Declarations:
    1. `android.permission.PACKAGE_USAGE_STATS` — Distraction Blocker foreground package detection (`UsageStatsManager`).
    2. `android.permission.SYSTEM_ALERT_WINDOW` — Distraction Blocker and Focentia Notch overlays (`TYPE_APPLICATION_OVERLAY`).
    3. `android.permission.FOREGROUND_SERVICE` & `android.permission.FOREGROUND_SERVICE_SPECIAL_USE` — `FocentiaBlockerService` & `NotchService`.
    4. `android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` — Distraction Blocker keep-alive.
    5. `android.permission.REQUEST_INSTALL_PACKAGES` — In-App APK Auto-Update via `FileProvider` after SHA-256 verification.
    6. `MediaSessionListenerService` (`android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE"` on `<service>` ONLY) — Owner-approved exception (December 15, 2026) for optional Music in Notch (`onNotificationPosted`/`onNotificationRemoved` empty, zero notification content read/stored/sent, off by default with disclosure).
- Before every build, inspect `frontend/android/app/src/main/AndroidManifest.xml` and `aapt dump permissions` and report the exact list to the owner. `frontend/scripts/build_apk_release.mjs` fails the build if any forbidden permission or unapproved service appears.

### Rule 6 — Transparent `/download` Page Metadata & Automatic Sync
- `frontend/src/config/release.config.json` and `frontend/public/version.json` MUST be updated automatically on every build/release from the single version source and computed directly from the final APK (exact Version, File size, SHA-256, permissions, and installation instructions including "Unknown sources").
- Never write stale hand-edited values.

---

## 2. Every Update Checklist (Mandatory 9-Step Workflow)

1. Read `APK_DISTRIBUTION_RULES.md` fully.
2. Bump `versionCode` / `versionName` from the single source of truth.
3. Build the signed APK with the release keystore (`npm run apk:release --prefix frontend`).
4. Inspect the manifest permission list (`AndroidManifest.xml` + `aapt dump permissions`) and report to the owner.
5. Calculate the APK's SHA-256 and file size automatically and write them into `version.json` and the `/download` page (`frontend/src/config/release.config.json`).
6. Push and deploy.
7. After deploy, verify on the real live URL (`https://focentia.vercel.app`): the APK downloads, MIME type is `application/vnd.android.package-archive`, and `version.json` returns the new values.
8. Confirm the update popup appears from the previous version (test directly if possible; otherwise tell the owner exactly what to test).
9. Give the owner a short Bangla report: what changed, what was verified, and what is left.
