# RELEASE_RULES.md — Focentia Permanent Android Release Engineering Rules

**App Name:** Focentia  
**Package ID (`applicationId` / Capacitor `appId`):** `com.focentia.app`  
**Platform:** Capacitor 8 Android App (`frontend/` = Next.js, `backend/` = Express, hosted on Vercel at `https://focentia.vercel.app`)  
**Companion Rulebooks:** [`APK_DISTRIBUTION_RULES.md`](./APK_DISTRIBUTION_RULES.md), [`PROJECT_RULES.md`](./PROJECT_RULES.md), [`.agent/APK_DISTRIBUTION_AND_UPDATE_RULES.md`](./.agent/APK_DISTRIBUTION_AND_UPDATE_RULES.md)

---

## STEP 1 — Package Identity & Target SDK
- `applicationId` in `frontend/android/app/build.gradle` and `appId` in `frontend/capacitor.config.ts` MUST stay permanently locked to `com.focentia.app`. Never change it.
- Increase `versionCode` (integer, always strictly higher than the previous release) and `versionName` properly from the single source of truth (`version.config.json` -> `frontend/android/app/build.gradle`).
- Keep `targetSdkVersion` at the current recommended Android SDK level (`36` / Android 16 in `frontend/android/variables.gradle`) and verify the app compiles and builds cleanly against it.

## STEP 2 — Release Signing (Own Keystore)
- Always build a **RELEASE APK** (`assembleRelease` via `npm run apk:release --prefix frontend`), never a debug APK (`CN=Android Debug`).
- Sign exclusively with the owner's private release keystore outside the git repo (`%USERPROFILE%\.focentia-keystore\focentia-release.jks`, RSA 4096, 25+ years validity).
- Read keystore path and credentials strictly from `frontend/android/keystore.properties` or environment variables. **NEVER** commit keystores or passwords to Git (`*.jks`, `*.keystore`, `keystore.properties`, `keystore-credentials.txt`, `*service-account*.json` in `.gitignore`). Never print passwords in logs.
- Use the **SAME** keystore for every future update (locked SHA-256 certificate digest: `7b8a2b0dabbadc95f786147b97fd6cb7135721e5bf58908999406b4a5d510ab6`). A different key breaks updates for all existing users.
- Verify every built APK with `apksigner verify --verbose --print-certs` confirming v2 + v3 signing and matching certificate SHA-256.

## STEP 3 — Permissions Audit
- Inspect every permission in `frontend/android/app/src/main/AndroidManifest.xml`, the merged release manifest (`processReleaseMainManifest/AndroidManifest.xml`), and `aapt dump permissions` on the compiled release APK.
- Remove anything not required by shipped core features.
- **Forbidden unless explicitly owner-approved:** SMS (`READ_SMS`, `RECEIVE_SMS`, `SEND_SMS`), Call Log (`READ_CALL_LOG`, `WRITE_CALL_LOG`, `PROCESS_OUTGOING_CALLS`), Device Admin (`BIND_DEVICE_ADMIN`), `BIND_ACCESSIBILITY_SERVICE`, `QUERY_ALL_PACKAGES`, `ACCESS_NOTIFICATION_POLICY`, and `<uses-permission android:name="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE" />`.
- Note on owner-approved special declarations (see `APK_DISTRIBUTION_RULES.md` Rule 5, updated December 15, 2026): `PACKAGE_USAGE_STATS`, `SYSTEM_ALERT_WINDOW`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`, `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, and `REQUEST_INSTALL_PACKAGES` are owner-approved for Distraction Blocker, Focentia Notch, and In-App APK Auto-Update. `MediaSessionListenerService` (`android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE"` on `<service>` only, empty notification callbacks, zero content read/stored/sent, optional and off by default with disclosure) is an owner-approved exception solely for Focentia Notch Music Mode. All special permissions are requested at runtime only with clear explanation/disclosure screens, never silently.
- Document a plain one-line reason (English + Bangla) for every permission on `/download`.

## STEP 4 — Build Hygiene
- `debuggable false` in `release` buildType; enable `minifyEnabled`/`shrinkResources` only when tested; strip any test/demo/debug endpoints or routes from production APK and web builds.
- Zero hard-coded secrets or API keys in the APK or frontend client bundle (`GEMINI_API_KEY`, `GROQ_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `CRON_SECRET`, `ADMIN_LOG_SALT` must remain strictly server-side).
- Run lint, TypeScript type-check, and production builds for both `frontend/` and `backend/`, plus Android unit tests; fix all errors.
- Ensure Google login stays inside the Android app via native Credential Manager (`signInWithGoogleNative` + `supabase.auth.signInWithIdToken`, no external browser jump) and ensure the Android launcher icon matches the Focentia brand icon.

## STEP 5 — Hosting the APK (Own HTTPS Site)
- Host the signed APK under `frontend/public/downloads/` so it is served from `https://focentia.vercel.app/download` and direct links (`/downloads/Focentia-<versionName>.apk` and `/downloads/focentia-v<versionName>.apk`).
- Configure HTTP response headers in `frontend/next.config.ts`:
  - `Content-Type: application/vnd.android.package-archive`
  - `Content-Disposition: attachment; filename="..."`
  - `X-Content-Type-Options: nosniff`
  - `Cache-Control: no-cache, no-store, must-revalidate, max-age=0` for `/version.json` and `/downloads/release-manifest.json`
  - `Cache-Control: public, max-age=31536000, immutable` only for versioned `.apk` filenames.
- HTTPS only (`Strict-Transport-Security`), no redirects to HTTP. Verify with `curl -I` and record real response headers.

## STEP 6 — Download Page Content (`/download`)
- Auto-generate strictly from real build artifacts (`version.config.json` -> `release-manifest.json` -> `release.config.json`, never hand-typed numbers):
  - App name (`Focentia`), version (`versionName` + `versionCode`), and release date
  - Exact file size of the APK
  - Clear 2–3 line summary of what Focentia does
  - Every required permission with its plain one-line reason (matching Step 3)
  - Exact SHA-256 checksum of the served APK file (computed after the final build, matching byte-for-byte) + signing certificate SHA-256 fingerprint
  - Bilingual (Bangla + English) installation instructions: Download -> Open file -> Allow "Install unknown apps" -> Install; Google Play Protect warning guidance (`More details` -> `Install anyway`); and how to verify the SHA-256 checksum (`sha256sum` / `Get-FileHash`)
  - Short privacy note (local-first IndexedDB storage, AES-256-GCM E2EE sync, and exact scope of what is sent to servers).

## STEP 7 — In-App Update System
- Generate/refresh `frontend/public/version.json` (`latestVersionName`, `latestVersionCode`, `latestVersion`, `versionCode`, `apkUrl`, `sha256`, `changelog` / `releaseNotes`, `minSupportedVersionCode` / `minNativeVersion`) served over HTTPS with `no-cache`.
- App compares its installed `versionCode` against `version.json` and displays `UpdatePopup`; tapping update downloads, verifies SHA-256, and launches the Android package installer (`FileProvider`) or opens the APK download.
- Verify update detection by simulating an older `versionCode` and proving `UpdatePopup` opens. Ship `version.json` in the exact same deploy as the new APK, signed with the same key and higher `versionCode`.

## STEP 8 — Production Feature Verification
- Re-verify real code paths (no stubs/placeholders) across:
  1. Distraction Blocker modes (Focus, Schedule, Always Block, Strict Mode)
  2. Focus timer & Stopwatch
  3. Notifications & exact reminders
  4. Glory AI / Tutor & Groq Whisper voice dictation
  5. Login (Email OTP, native Google Sign-In, Guest mode & account isolation)
  6. Offline / local-first IndexedDB + E2EE sync
  7. Language (English default + Bangla switch) & Theme (Light default + Dark switch)
  8. Floating glass Bottom Navigation & hardware back navigation
  9. Layout & safe-area spacing

## STEP 9 — Final Release Report
- Report in Bangla: `versionName` / `versionCode`, `applicationId`, signing certificate SHA-256, APK byte size & MB, APK SHA-256, full permission list, live URLs, `curl -I` headers, PASS / FAIL / NEEDS MANUAL ACTION table with concrete proof, and exact manual steps/commands for the owner.

---

## Non-Negotiable Permanent Invariants
1. Same package name (`com.focentia.app`) forever.
2. Same release keystore (`7b8a2b0dabbadc95f786147b97fd6cb7135721e5bf58908999406b4a5d510ab6`) forever.
3. Higher `versionCode` on every release.
4. Minimal owner-approved permissions only.
5. HTTPS + `application/vnd.android.package-archive` MIME type.
6. Checksum on `/download` and `/version.json` always matches the served APK byte-for-byte.
7. Zero secrets or keystores in Git or client bundles.
