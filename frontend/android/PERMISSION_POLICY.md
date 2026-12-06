# Focentia Android Permission Policy

## Release Build (`src/main/AndroidManifest.xml` — v1.1.0+)
Only permissions actively used by the distributed release APK are declared:
- `INTERNET` — Cloud sync, account auth, and Glory AI API calls.
- `RECORD_AUDIO` — Native Bangla/English voice dictation (`@capacitor-community/speech-recognition`).
- `POST_NOTIFICATIONS` — Study & task reminders plus Distraction Blocker status notification.
- `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `SCHEDULE_EXACT_ALARM` — Reliable exact-time study reminders and Distraction Blocker schedule/session boundary alarms across idle and device reboots.
- `SYSTEM_ALERT_WINDOW` — Optional fallback display-over-other-apps support for the Distraction Blocker.
- `FOREGROUND_SERVICE` & `FOREGROUND_SERVICE_SPECIAL_USE` (`focus_app_blocking`) — Runs `KeepAliveForegroundService` only while a Distraction Blocker rule or session is armed.
- `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` — Keeps scheduled app blocks reliable in the background across OEM battery savers.
- `QUERY_ALL_PACKAGES` — Lists launchable user apps in the local AppPicker for direct APK distribution; app lists and blocked rules never leave the device.

## Debug-Only Future Permissions (`src/debug/AndroidManifest.xml`)
Sensitive permissions for unimplemented native stub features remain excluded from the distributed release APK and kept only in `src/debug/AndroidManifest.xml`:
- `PACKAGE_USAGE_STATS` (Focus Mode usage stats)
- `ACCESS_NOTIFICATION_POLICY` (Focus Mode Do Not Disturb)

## Accessibility Service Policy (`AppBlockAccessibilityService`)
- In v1.0.0, the placeholder `FocentiaAccessibilityService` was intentionally excluded from release builds because distraction blocking was not yet implemented.
- Starting in v1.1.0, `com.focentia.app.blocker.AppBlockAccessibilityService` is included in `src/main/AndroidManifest.xml` for the **Distraction Blocker** feature, paired with an in-app step-by-step `PermissionGuide` disclosure before opening Android Accessibility Settings.
- **Strict privacy constraint:** `res/xml/block_accessibility_config.xml` enforces `android:canRetrieveWindowContent="false"`. The service only inspects `event.packageName` (and never reads screen node trees, text inputs, passwords, or messages, except checking the package/title of Focentia's own Settings/Uninstall entry during active strict/session anti-tamper protection).
- The legacy placeholder `FocentiaAccessibilityService` remains kept out of the release manifest; any future Reels/Shorts counter will extend `AppBlockAccessibilityService` in a separate, explicit change.
