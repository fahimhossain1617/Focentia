# Focentia Reels Counter & App Usage Time — Master Specification & Compliance Rules

**Status:** Approved with Owner Amendments (2026-12-15) — Branch `feat/reels-counter`  
**Product:** Focentia (`com.focentia.app`)  
**Scope:** Android (Kotlin) + Capacitor + Next.js (Settings UI, Sync, Public Copy)  
**Authoritative Companion Rulebooks:** `AGENTS.md`, `APK_DISTRIBUTION_RULES.md`, `PROJECT_RULES.md`, `RELEASE_RULES.md`, `LIGHTWEIGHT_RULES.md`

> **Execution Rule:** Work on a new branch (`feat/reels-counter`) from stable `main`. No push, deploy, or version bump without explicit owner approval. Build strictly one phase at a time, and follow every rule in this file. Before Phase 5 begins, present the Dexie migration plan to the owner for approval.

---

## 1. Feature Overview

We are building two complementary capabilities:

### A. Reels Counter (Android `reels` flavor only)
Tracks how many Reels/Shorts the user watches and the estimated watch duration, per platform, per local calendar day (`YYYY-MM-DD`):

| Canonical Platform Key | Target Android Package Names |
|---|---|
| `facebook` | `com.facebook.katana`, `com.facebook.lite` |
| `instagram` | `com.instagram.android` |
| `youtube` | `com.google.android.youtube` |
| `tiktok` | `com.zhiliaoapp.musically`, `com.ss.android.ugc.trill` |

- Package variants of the same platform (e.g., Facebook + Facebook Lite, or TikTok global + Asia/Trill) MUST be aggregated and displayed as a single platform.

### B. App Usage Time (Layer A — Main APK and `reels` flavor)
Tracks daily foreground usage time (`totalAppTimeMs`) for the 4 tracked platforms above, plus `otherSocialMediaTimeMs` for other social media apps.
- Uses `UsageStatsManager` (`PACKAGE_USAGE_STATS`, already owner-approved in `AndroidManifest.xml`).
- Does NOT require Accessibility Service, so it ships in both the main APK (`com.focentia.app`) and the `reels` flavor.
- **Strict Blocker Isolation:** The `"App Usage Time"` toggle MUST NOT affect the Distraction Blocker (`FocentiaBlockerService`, its config, schedules, focus mode, or always-block rules) in any way.

---

## 2. Privacy & Data Boundaries (Non-Negotiable)

1. **On-device detection only:** All Reel/Short detection runs locally on the Android device.
2. **Zero content access:**
   - NEVER read screen text, video captions, titles, usernames, comments, view IDs, or accessibility node trees.
   - NEVER access `event.text`, `event.contentDescription`, or `event.source` (nor `getRootInActiveWindow()`).
3. **Zero screen capture:** NEVER take screenshots or record the screen. No screenshot, video frame, or Reel content is ever captured or sent to any server.
4. **Local-first persistence:** Counts and durations are always persisted to local on-device storage first.
5. **Guest mode:** All data remains strictly on the device; nothing is synced to any server.
6. **Authenticated mode (E2EE sync):**
   - Only **daily aggregates** (`date`, `deviceId`, `platform`, `reelsCount`, `reelsTimeMs`, `totalAppTimeMs`, `otherSocialMediaTimeMs`) sync through Focentia's **existing** client-side AES-256-GCM encryption and sync pipeline (`localDbService.ts` / `lib/sync.ts` -> `/api/sync/push|pull`).
   - NEVER sync raw accessibility events, individual swipe timestamps, package-level raw event logs, or plaintext payloads.
7. **Web fallback:** On the web build (non-Android / non-Capacitor), display:
   `"Reels Counter: Unavailable (Android App Only)"` (localized appropriately in Bangla when Bangla is selected).

---

## 3. Accessibility Service Architecture & Constraints (`ReelsCounterService`)

1. **Strict separation:** Create a completely **SEPARATE** `AccessibilityService` named `ReelsCounterService` (in its own package, e.g., `com.focentia.app.reels`). Do NOT merge it with `FocentiaBlockerService` or any Distraction Blocker code.
2. **Minimal XML configuration (`reels_counter_service_config.xml`):**
   - `android:accessibilityEventTypes="typeViewScrolled|typeWindowStateChanged"`
   - `android:canRetrieveWindowContent="false"`
   - `android:packageNames="com.facebook.katana,com.facebook.lite,com.instagram.android,com.google.android.youtube,com.zhiliaoapp.musically,com.ss.android.ugc.trill"`
   - Do NOT set `android:isAccessibilityTool="true"` (Focentia is not a disability/accessibility tool).
   - Do NOT request `flagRetrieveInteractiveWindows`, `flagReportViewIds`, or `canPerformGestures`.
3. **Observe-only:** The service strictly observes scroll and window state events. It MUST NOT perform clicks, gestures, overlays, navigation actions, or system settings changes.
4. **App-exit detection:** If `typeWindowStateChanged` scoped to the 6 target packages alone cannot reliably detect leaving a target app (e.g., returning to home screen or switching to another app), use `UsageStatsManager` (`PACKAGE_USAGE_STATS`) to detect foreground departure. **NEVER widen `packageNames`** in the Accessibility Service configuration.
5. **Immediate stop when disabled:** If the user turns Reels Counter off in-app (or disables a specific platform), the service must stop recording immediately, even if the Android Accessibility permission remains enabled in system settings.

---

## 4. Play Protect, Gradle Flavors & Distribution Rules

> **Mandatory Play Protect Protection (for EVERY update):** The current public APK is NOT blocked by Play Protect — keep it that way:
> 1. **Never** add an Accessibility Service or any new sensitive permission to the main public APK (`com.focentia.app`).
> 2. **Before any release**, compare the new APK's permissions, services, package ID, and signing certificate against the current public release. If **anything** differs, STOP and ask the owner.
> 3. **Release-signed builds only.** Zero obfuscation tricks, hidden downloads, dynamic code loading, or other Play Protect evasion.
> 4. **Real-phone Play Protect gate:** Before publishing, the owner will install the new APK from the download link on a real phone with Google Play Protect ON. If Play Protect warns or blocks, **do not publish**.

1. **Main release APK (`com.focentia.app`) stays Accessibility-free:**
   - The main public release APK MUST NOT declare any `AccessibilityService` or `BIND_ACCESSIBILITY_SERVICE`.
   - Keep the existing Distraction Blocker architecture (`PACKAGE_USAGE_STATS` + `SYSTEM_ALERT_WINDOW` + `FOREGROUND_SERVICE_SPECIAL_USE`).
2. **Separate Gradle product flavor (`reels`):**
   - Put `ReelsCounterService`, its manifest entry, and its XML config exclusively inside a separate Gradle product flavor (`reels`) with its own `applicationIdSuffix` (`.reels` -> `com.focentia.app.reels`) for testing alongside the main app.
   - The main flavor (`standard`) retains the permanently locked `applicationId "com.focentia.app"`.
   - Verify and report how Google Sign-In, deep links, and E2EE sync behave on `com.focentia.app.reels`.
3. **Manifest & permission verification:**
   - Verify BOTH compiled APK manifests (`standard` and `reels`) with `aapt dump permissions` and `aapt dump xmltree ... AndroidManifest.xml` (or merged manifest inspection), and report the exact permissions of each APK to the owner.
4. **Zero Play Protect evasion:**
   - NEVER obfuscate permissions, use hidden downloads, load dynamic code/DEX, or instruct users to disable Google Play Protect.
5. **Signing & forbidden permissions:**
   - Release builds MUST be signed with the owner's release keystore (`7b8a2b0dabbadc95f786147b97fd6cb7135721e5bf58908999406b4a5d510ab6`).
   - NEVER ship debug APKs (debug builds are strictly for local developer/owner phone diagnostics in Phase 1 and never hosted/distributed).
   - NEVER add SMS (`READ_SMS`, `RECEIVE_SMS`, `SEND_SMS`), Call Log, Notification Listener (`BIND_NOTIFICATION_LISTENER_SERVICE`), Device Admin (`BIND_DEVICE_ADMIN`), or `QUERY_ALL_PACKAGES` permissions.
6. **Honest Play Protect messaging:**
   - NEVER claim the app is "Play Protect safe". Explicitly acknowledge that a sideloaded APK declaring an Accessibility Service may still be flagged or blocked by Google Play Protect.
7. **Lightweight & Battery compliance (`LIGHTWEIGHT_RULES.md`):**
   - Measure signed release APK size before and after changes; stop for owner approval if increase exceeds `1 MiB`.
   - Avoid background polling loops for App Usage Time; compute usage stats on-demand (when Settings/Stats screen loads or sync triggers) and keep `ReelsCounterService` purely event-driven with clean teardown on `ACTION_SCREEN_OFF` and service destroy.

---

## 5. User Consent & Disclosure Requirements

Before opening either Android **Accessibility Settings** or **Usage Access Settings**, display a full-screen disclosure modal/screen containing:

1. **Why the permission is needed** (clear explanation of what the feature does).
2. **What is NOT accessed** (explicitly state: no screen text, no videos, no messages, no captions, no usernames, no screenshots).
3. **Where data is stored** (stored locally on the device; if logged in, only daily totals sync encrypted with end-to-end encryption).
4. **Explicit action buttons:**
   - `"I Agree & Continue"` (only tapping this opens the Android system settings screen)
   - `"Not now"` (dismisses without opening system settings)
5. **User control & deletion:**
   - Provide an in-app toggle to turn the feature off immediately (with a note + link explaining that the Android system permission itself can only be revoked in Android System Settings).
   - Provide a `"Delete Reels Counter data"` action with a confirmation dialog that deletes local data and, for logged-in users, also deletes/tombstones synced records.

---

## 6. Detection Logic & Engineering Phases

### Phase 1: Diagnostic Build (Mandatory Before Counter Logic)
- Build a **debug-only** diagnostic version (in the `reels` flavor) that logs **ONLY** these metadata fields from `AccessibilityEvent`:
  - `packageName`
  - `eventType`
  - `className`
  - `fromIndex`
  - `toIndex`
  - `itemCount`
  - `scrollDeltaY` (guarded with `Build.VERSION.SDK_INT >= Build.VERSION_CODES.P`, i.e., API 28+; log `null`/`N/A` on API 24–27)
  - `eventTime`
- **NEVER log** `text`, `contentDescription`, `source`, window titles, or any user content even in debug builds.
- The owner will test on a real phone across all scenarios:
  - Reels/Shorts swipes (fast and slow)
  - Normal home feed scrolling
  - Comments drawer scrolling
  - Search results scrolling
  - Profile grid scrolling
- Define per-platform counting heuristics strictly from these real-device logs. **Never assume or hardcode an unverified heuristic.**

### Phase 2: Counting Heuristics (Confirmed by Phase 1 Logs)
- **Starting hypothesis (to be validated/revised from Phase 1 logs):**
  - A full-screen vertical pager displays a single item at a time (`toIndex == fromIndex` when settled, briefly differing by 1 during a swipe transition), and a valid Reel swipe changes the settled `fromIndex`.
- **Rules:**
  - Count only when the settled index changes to a new item.
  - Comment scrolling and normal feed scrolling MUST NOT increment the counter (this applies equally to TikTok, Facebook, Instagram, and YouTube).
  - Ignore duplicate events emitted for the same settled index.
  - Start debounce/cooldown around **500 ms** and tune based on Phase 1 logs (do NOT use a long 1.5–2s cooldown that drops fast swipes).
  - **Honesty rule:** If any platform cannot be reliably distinguished from normal feed/comments without reading screen content, **STOP and report to the owner**. Mark that platform as `"Not supported"` in the UI rather than displaying a guessed count.

### Reels Watch Time Estimation
- **Session start:** Begin a Reels watch session on a confirmed Reels swipe.
- **Session continuation:** Keep the session active as long as subsequent confirmed swipes arrive within **45 seconds** of the previous swipe.
- **Session end:** End the session on any of:
  1. App switch (leaving the platform package)
  2. Screen off (`Intent.ACTION_SCREEN_OFF` broadcast receiver)
  3. **45 seconds** of idle time without a swipe
- **Idle gap exclusion:** Do NOT add the 45-second idle gap after the last swipe to `reelsTimeMs`.
- **Crash/kill resilience:** Persist accumulated progress periodically (e.g., on swipe / checkpoint) so an OS-killed service loses minimal data.
- **Midnight splitting:** If an active session crosses local midnight (`00:00`), split the duration cleanly between the previous date (`YYYY-MM-DD`) and the new date.
- **UI labeling:** Always label Reels watch time as **"estimated"** (because the first video before the first swipe and single videos watched longer than 45 seconds without swiping may not be captured).

### App Usage Time (Layer A)
- Use `UsageStatsManager.queryEvents(startOfDayMs, endOfDayMs)` and pair foreground (`ACTIVITY_RESUMED` / `MOVE_TO_FOREGROUND`) and background (`ACTIVITY_PAUSED` / `MOVE_TO_BACKGROUND` / `ACTIVITY_STOPPED`) events for the exact local calendar day (`00:00:00.000` to `23:59:59.999` or `now`).
- Do NOT rely solely on `queryUsageStats()` (`totalTimeInForeground`) interval buckets, which can bleed across midnight boundaries or lag.
- Include this in both the main APK (`standard`) and the `reels` flavor.

---

## 7. Data Schema

### Local Daily Record (keyed by local date `YYYY-MM-DD`)
```json
{
  "date": "YYYY-MM-DD",
  "platforms": {
    "facebook":  { "totalAppTimeMs": 0, "reelsTimeMs": 0, "reelsCount": 0 },
    "instagram": { "totalAppTimeMs": 0, "reelsTimeMs": 0, "reelsCount": 0 },
    "youtube":   { "totalAppTimeMs": 0, "reelsTimeMs": 0, "reelsCount": 0 },
    "tiktok":    { "totalAppTimeMs": 0, "reelsTimeMs": 0, "reelsCount": 0 }
  },
  "otherSocialMediaTimeMs": 0
}
```

### Multi-Device Sync Rule (Authenticated Users)
- Attach a stable per-device ID (`deviceId`, reusing `syncEngine.getDeviceId()` / native device UUID) to each synced daily aggregate record (e.g., record ID `${date}::${deviceId}` in the E2EE sync collection).
- When displaying Today / 7-day stats for an authenticated user with multiple phones, aggregate (sum) all non-deleted per-device records for each `YYYY-MM-DD` so two phones add up instead of overwriting each other via Last-Write-Wins.
- When the user triggers `"Delete Reels Counter data"`, clear local native + Dexie records and tombstone (`isDeleted: true`) the synced records in `sync_queue` so they are removed across devices.

---

## 8. UI Specification — `Settings → Reels Counter`

All controls and stats live in one dedicated screen opened from **Settings → Reels Counter**.
- **Do NOT add anything to the Dashboard yet.**
- Follow the app's current theme (Light / Dark) and language setting (English / Bangla).
- **Architecture separation:** Keep data fetching, storage, aggregation, and formatting logic in a dedicated service/hook module separate from the Settings UI components so the Dashboard can reuse it cleanly in a future update.

### Controls Section
1. **Reels Counter toggle** (OFF by default):
   - Turning ON displays the full-screen Consent Disclosure, then opens Android Accessibility Settings only after `"I Agree & Continue"`.
   - Turning OFF stops all Reels recording immediately and informs the user that the Android Accessibility permission itself can only be revoked in Android System Settings (with a direct link button).
2. **App Usage Time toggle**:
   - Turning ON displays the full-screen Consent Disclosure, then opens Android Usage Access Settings only after `"I Agree & Continue"`.
   - Turning OFF stops usage tracking immediately (with the same note + link to revoke Usage Access in System Settings).
   - **MUST NOT** affect the Distraction Blocker (`FocentiaBlockerService`, blocker config, schedules, or active focus sessions).
3. **Per-platform toggles:** Facebook, Instagram, YouTube, TikTok.
4. **Live permission status** for Accessibility and Usage Access, each with a button to open the corresponding Android system setting.
   - Always reflect real OS permission state: if a permission is revoked in Android settings, NEVER display the feature as active.
5. **Delete Reels Counter data** button (with confirmation modal; for logged-in users, also deletes/tombstones synced records).
6. **Privacy Policy link** opening `/privacy` (or in-app privacy section).

### Stats Section (Same Screen)
- **Today** and **Last 7 Days** views:
  - Per-platform: Reels count, estimated Reels watch time, total app time.
  - Overall total social media time (4 platforms + `otherSocialMediaTimeMs`).
- Clear states for:
  - Empty / no data yet
  - `"Permission needed"`
  - `"Not supported"` (for any platform that fails reliable non-content detection in Phase 1/2)

### Build Variant Matrix

| Build Variant | Application ID | App Usage Time (Layer A) | Reels Counter (Accessibility) |
|---|---|---|---|
| Main APK (`standard` flavor) | `com.focentia.app` | Active (with Usage Access) | Shows `"Not available in this version"` (no Accessibility Service declared) |
| Testing APK (`reels` flavor) | `com.focentia.app.reels` | Active (with Usage Access) | Full functionality (with Accessibility permission + consent) |
| Web build | N/A | Shows `"Unavailable (Android App Only)"` | Shows `"Reels Counter: Unavailable (Android App Only)"` |

---

## 9. Public Copy Requirements (Phase 6)

> **Owner Rule (Conflict 4 Resolution):** Do **NOT** publish any Reels Counter text on the public landing page (`/`), `/download`, or `/privacy` until Reels Counter actually ships in a public APK. In Phase 6, prepare/stage the copy cleanly (or keep it gated/drafted) without adding unshipped Reels Counter claims to public web pages.

When Reels Counter ships publicly, write both a **Privacy Policy** section and a **Landing Page** section in:
- Clear **English**
- Natural **Bangladeshi Bangla**

Mandatory disclosures in both languages:
- Reels/Shorts are detected strictly from scroll/window metadata events only.
- Screen content, text, captions, videos, comments, and screenshots are never read, captured, or sent.
- Data is stored on the user's device first.
- For logged-in users, daily totals sync with end-to-end encryption.
- **Forbidden phrase:** Do NOT write `"data never leaves your phone"` (because logged-in users' encrypted daily totals do sync).

---

## 10. Phased Delivery Plan

| Phase | Deliverable | Gate |
|---|---|---|
| **Phase 0** | `docs/reels-counter.md` + conflict report against existing rules | Stop & wait for owner approval |
| **Phase 1** | Debug-only diagnostic build (`reels` flavor) + owner's real-phone test & log analysis | Owner tests on real phone and shares logs |
| **Phase 2** | App Usage Time (Layer A via `UsageStatsManager.queryEvents`) in main + `reels` flavors | Build + unit tests + report |
| **Phase 3** | `ReelsCounterService` + counting & watch-time engine in `reels` flavor (rules derived from Phase 1 logs) | Build + unit tests + `aapt` check + owner phone test |
| **Phase 4** | Full-screen Disclosure, `Settings → Reels Counter` UI, separated data layer, Web & Main-APK fallbacks | Typecheck + build + report |
| **Phase 5** | Encrypted E2EE sync for logged-in users (per-device daily aggregates + multi-device sum + remote delete) | **Pre-gate:** Show Dexie migration plan & get owner approval first; then build + sync verification + report |
| **Phase 6** | Privacy Policy & Landing Page copy (English + natural Bangladeshi Bangla) — **NO public page text for Reels Counter until shipped in a public APK** | Review + build |
| **Phase 7** | Unit tests, `aapt` manifest/permission/service/cert diff against current public release, APK size comparison (`LIGHTWEIGHT_RULES.md`), and owner real-phone Play Protect ON gate | Full release verification report |

### Reporting Rule After Every Phase
After each phase, report to the owner in **Bangla**:
1. What changed
2. What was tested (with real evidence)
3. What is **NOT** tested (never claim a feature works on a real phone unless it was actually tested on a real phone)

---

## 11. Conflicts Identified With Existing Project Rules (Approved Resolutions)

The following conflicts were resolved with explicit owner approval (2026-12-15):

1. **`BIND_ACCESSIBILITY_SERVICE` Prohibition (`APK_DISTRIBUTION_RULES.md` Rule 5, `RELEASE_RULES.md` Step 3, `build_apk_release.mjs` lines 130–176) — APPROVED:**
   - Keep `BIND_ACCESSIBILITY_SERVICE` **strictly forbidden** in the main public release flavor (`standard` / `com.focentia.app`), and allow it **only** in the `reels` testing flavor (`src/reels/` or `src/reelsDebug/`).

2. **Fixed Package ID vs. `reels` Flavor `applicationIdSuffix` (`APK_DISTRIBUTION_RULES.md` Rule 3, `PROJECT_RULES.md` Rules 1.4 & 3.3, `RELEASE_RULES.md` Step 1) — APPROVED:**
   - Keep `com.focentia.app` permanently locked for the main release flavor (`standard`), and use `com.focentia.app.reels` (`applicationIdSuffix ".reels"`) exclusively for the `reels` testing flavor. Update `build_apk_release.mjs` so `npm run apk:release` builds `assembleStandardRelease` and enforces all existing release guards.

3. **Phase 1 Debug-Only Diagnostic Build vs. "No Debug APKs" (`APK_DISTRIBUTION_RULES.md` Rule 2, `RELEASE_RULES.md` Step 2) — APPROVED:**
   - Phase 1's `reelsDebug` diagnostic build is strictly for the owner's local phone testing (never uploaded, hosted on `/download`, or committed to `frontend/public/downloads/`). All distributable APKs remain release-signed with the owner's keystore.

4. **Public Copy vs. Shipped Main APK Parity (`APK_DISTRIBUTION_RULES.md` Rule 6 & `RELEASE_RULES.md` Step 6) — AMENDED BY OWNER:**
   - **No Reels Counter text** may be placed on the public landing page (`/`), `/download`, or `/privacy` until Reels Counter actually ships in a public APK.

5. **High-Risk Sync & Dexie Changes (`AGENTS.md` Part 2) & APK Size/Battery Guard (`LIGHTWEIGHT_RULES.md`) — APPROVED WITH PRE-GATE:**
   - Before Phase 5 begins, present the Dexie migration plan to the owner for approval. Preserve all existing user data and account isolation, avoid background polling for usage stats, and measure before/after signed release APK sizes in Phase 7.
