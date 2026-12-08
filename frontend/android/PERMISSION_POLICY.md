# Focentia Android Permission Policy

## Release Build (`src/main/AndroidManifest.xml` — Owner-Approved Policy)
Only minimal permissions required for core functionality and explicitly approved by the owner (see `APK_DISTRIBUTION_RULES.md` Rule 5) are permitted in the distributed direct-download release APK:
- `INTERNET` — Cloud sync, account auth, Glory AI API calls, and update checks.
- `RECORD_AUDIO` — Native Bangla/English voice dictation (`@capacitor-community/speech-recognition`).
- `POST_NOTIFICATIONS` — Study & task reminders.
- `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `SCHEDULE_EXACT_ALARM` — Added automatically by `@capacitor/haptics` and `@capacitor/local-notifications` for exact-time reminders across reboots.
- **Owner-Approved Special Declarations (Approved December 7, 2026):**
  - `FocentiaBlockerService` (`BIND_ACCESSIBILITY_SERVICE`, `android:canRetrieveWindowContent="false"`, `TYPE_ACCESSIBILITY_OVERLAY`) — Distraction Blocker (inspects foreground `packageName` only; never reads screen text, messages, or passwords).
  - `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` — Keeps Distraction Blocker alive during Focus sessions and schedules.
  - `REQUEST_INSTALL_PACKAGES` — Enables In-App APK Auto-Update installation via `FileProvider` after full SHA-256 verification.

## Strictly Forbidden in Direct-Download Release APKs
The following MUST NEVER appear in `src/main/AndroidManifest.xml` or the compiled release APK:
- `BIND_NOTIFICATION_LISTENER_SERVICE`, `BIND_DEVICE_ADMIN`
- `READ_SMS`, `RECEIVE_SMS`, `SEND_SMS`, `READ_CALL_LOG`, `WRITE_CALL_LOG`, `PROCESS_OUTGOING_CALLS`
- `SYSTEM_ALERT_WINDOW`, `QUERY_ALL_PACKAGES`, `PACKAGE_USAGE_STATS`, `ACCESS_NOTIFICATION_POLICY`
- `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`

`frontend/scripts/build_apk_release.mjs` automatically inspects `aapt dump permissions` and the merged release `AndroidManifest.xml` and aborts the build if any forbidden permission or service is detected.
