# Focentia Android Permission Policy

## Release Build (`src/main/AndroidManifest.xml` — Owner-Approved Policy, Updated December 15, 2026)
Only minimal permissions required for core functionality and explicitly approved by the owner (see `APK_DISTRIBUTION_RULES.md` Rule 5) are permitted in the distributed direct-download release APK:
- `INTERNET` — Cloud sync, account auth, Glory AI API calls, and update checks.
- `RECORD_AUDIO` & `MODIFY_AUDIO_SETTINGS` — Native/WebView voice dictation when user taps the mic.
- `POST_NOTIFICATIONS` — Study & task reminders, plus ongoing Notch/Blocker service notices.
- `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `SCHEDULE_EXACT_ALARM` — Exact-time reminders, haptic feedback, and post-reboot restoration.
- **Owner-Approved Special Declarations:**
  - `PACKAGE_USAGE_STATS` — Distraction Blocker foreground package detection (`UsageStatsManager` only; never reads screen text, messages, or passwords).
  - `SYSTEM_ALERT_WINDOW` — Displays Distraction Blocker overlay and Focentia Notch floating overlay (`TYPE_APPLICATION_OVERLAY`).
  - `FOREGROUND_SERVICE` & `FOREGROUND_SERVICE_SPECIAL_USE` — Runs `FocentiaBlockerService` and `NotchService` reliably when enabled.
  - `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` — Keeps Distraction Blocker alive during Focus sessions and schedules.
  - `REQUEST_INSTALL_PACKAGES` — Enables In-App APK Auto-Update installation via `FileProvider` after full SHA-256 verification.
  - `MediaSessionListenerService` (`android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE"` on the `<service>` attribute ONLY — NOT in `<uses-permission>`) — Owner-approved exception (December 15, 2026) solely so `MediaSessionManager.getActiveSessions()` works for optional Music in Notch. `onNotificationPosted` and `onNotificationRemoved` are empty; zero notification contents are read, stored, or sent; optional, off by default, with explicit disclosure before enabling.

## Strictly Forbidden in Direct-Download Release APKs
The following MUST NEVER appear in `src/main/AndroidManifest.xml` or the compiled release APK:
- `<uses-permission android:name="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE" />`
- `BIND_ACCESSIBILITY_SERVICE`, `BIND_DEVICE_ADMIN`
- `READ_SMS`, `RECEIVE_SMS`, `SEND_SMS`, `READ_CALL_LOG`, `WRITE_CALL_LOG`, `PROCESS_OUTGOING_CALLS`
- `QUERY_ALL_PACKAGES`, `ACCESS_NOTIFICATION_POLICY`

`frontend/scripts/build_apk_release.mjs` automatically inspects `aapt dump permissions` and the merged release `AndroidManifest.xml` and aborts the build if any forbidden permission or unapproved service is detected.
