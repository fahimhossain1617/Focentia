# Focentia Android Permission Policy

## Release Build (`src/main/AndroidManifest.xml`)
Only permissions actively used by the distributed release APK are declared:
- `INTERNET` — Cloud sync, account auth, and Glory AI API calls.
- `RECORD_AUDIO` — Native Bangla/English voice dictation (`@capacitor-community/speech-recognition`).
- `POST_NOTIFICATIONS` — Study & task reminders (`@capacitor/local-notifications`).
- Plugin-merged reminder/vibration helpers (`VIBRATE`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `SCHEDULE_EXACT_ALARM`) from `@capacitor/local-notifications` so scheduled study reminders survive idle/reboot states.

## Debug-Only Future Permissions (`src/debug/AndroidManifest.xml`)
Sensitive permissions for unimplemented native stub features are excluded from the distributed release APK and kept only in `src/debug/AndroidManifest.xml`:
- `SYSTEM_ALERT_WINDOW` (floating Glory overlay)
- `PACKAGE_USAGE_STATS` (Focus Mode distracting app detection)
- `ACCESS_NOTIFICATION_POLICY` (Focus Mode Do Not Disturb)
- `FOREGROUND_SERVICE` & `FOREGROUND_SERVICE_SPECIAL_USE`

## `FocentiaAccessibilityService` Policy
`FocentiaAccessibilityService.kt` and `res/xml/accessibility_service_config.xml` remain in the repository for future development, but the `<service>` declaration is removed from `src/main/AndroidManifest.xml`.
**Rule:** To re-enable for the reels counter feature, add the `<service>` declaration back in a separate build variant (e.g., `full` flavor or dedicated branch) alongside a prominent in-app disclosure and explicit user opt-in before redirecting to Android Accessibility Settings.
