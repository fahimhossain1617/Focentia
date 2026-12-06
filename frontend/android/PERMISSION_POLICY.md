# Focentia Android Permission Policy

## Release Build (`src/main/AndroidManifest.xml` — Strict Play-Protect-Safe Policy)
Only minimal, non-risky permissions required for core functionality are permitted in the distributed direct-download release APK:
- `INTERNET` — Cloud sync, account auth, Glory AI API calls, and GitHub OTA web-bundle updates.
- `RECORD_AUDIO` — Native Bangla/English voice dictation (`@capacitor-community/speech-recognition`).
- `POST_NOTIFICATIONS` — Study & task reminders.
- `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `SCHEDULE_EXACT_ALARM` — Added automatically by `@capacitor/haptics` and `@capacitor/local-notifications` for exact-time reminders across reboots.

## Forbidden in Direct-Download Release APKs (Moved to `src/debug/AndroidManifest.xml`)
Google Play Protect Enhanced Fraud Protection **hard-blocks** sideloaded APKs (with no "Install anyway" option) that declare `BIND_ACCESSIBILITY_SERVICE`, `READ_SMS`, `RECEIVE_SMS`, or `BIND_NOTIFICATION_LISTENER_SERVICE`, and flags high-risk overlay/package-inspection permissions. Therefore, the following MUST NEVER appear in `src/main/AndroidManifest.xml`:
- `BIND_ACCESSIBILITY_SERVICE` / `AppBlockAccessibilityService` / `FocentiaAccessibilityService`
- `BIND_NOTIFICATION_LISTENER_SERVICE` / `BIND_DEVICE_ADMIN`
- `READ_SMS`, `RECEIVE_SMS`, `SEND_SMS`, `READ_CALL_LOG`, `WRITE_CALL_LOG`, `PROCESS_OUTGOING_CALLS`
- `SYSTEM_ALERT_WINDOW`, `QUERY_ALL_PACKAGES`, `PACKAGE_USAGE_STATS`, `ACCESS_NOTIFICATION_POLICY`
- `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, `REQUEST_INSTALL_PACKAGES`
- `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`

`frontend/scripts/build_apk_release.mjs` automatically inspects `aapt dump permissions` and the merged release `AndroidManifest.xml` and aborts the build if any forbidden permission or service is detected.
