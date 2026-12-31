# PROJECT_RULES.md — Focentia Permanent Engineering & Release Rules

**Status:** Mandatory Permanent Rulebook (Read before EVERY future task)  
**App Name:** Focentia  
**Package ID:** `com.focentia.app`  
**Platform Strategy:** **APP-ONLY** (Public web app is shut down; public site serves only landing page, `/download`, and legal pages).

**Companion lightweight policy:** Read [`LIGHTWEIGHT_RULES.md`](./LIGHTWEIGHT_RULES.md) before every task that changes Android packaging, dependencies, bundled assets, background work, timers, notifications, or animations.  
**Color standard (MANDATORY before ANY UI work):** Read [`COLOR_SYSTEM.md`](./COLOR_SYSTEM.md) before ANY UI work — all future features and updates must use the defined Light/Dark tokens with no new hard-coded colors, no gradients, and no new color family without explicit owner approval.  
**Data isolation standard (MANDATORY before ANY task touching user data):** Read [`FOCENTIA_DATA_ISOLATION_RULES.md`](./FOCENTIA_DATA_ISOLATION_RULES.md) first before every task touching user data (including every AI feature update), follow every rule in it, and report which rules it affects.  
**Navigation & no-reload standard (MANDATORY before EVERY change):** Read [`NAVIGATION_NO_RELOAD_RULES.md`](./NAVIGATION_NO_RELOAD_RULES.md) before every change so no screen, sheet, menu, or back action ever triggers a reload, double-load, or jump-back.

---

## 1. Strict Engineering Rules
1. **Never guess.** Read the actual code and configuration files before making claims. Cite exact file paths and line numbers as evidence.
2. **Verify with real builds and tests.** Never claim "fixed" or "verified" without concrete proof (command logs, screenshots, build output). If something cannot be tested in the current environment, explicitly mark it **`NOT VERIFIED`**.
3. **Bumping version numbers is not a fix.** Only bump versions when releasing a real verified change.
4. **Never change the package ID or signing keystore.** `com.focentia.app` and the release signing keystore (`7b8a2b0dabbadc95f786147b97fd6cb7135721e5bf58908999406b4a5d510ab6`) are permanently locked. Never print or commit secrets, keystores, passwords, or `.env` values.
5. **Work on a new git branch.** Never push or deploy to production without explicit owner approval.
6. **Protect existing data & features.** Never break existing user accounts, database schemas, guest data migration, or encrypted user data.
7. **Language:** Reply to the owner in simple Bangla.
8. **Feature Skeletons:** Every new feature or page must have its own matching skeleton (`frontend/src/components/ui/skeleton/pages/*` + `PageSkeleton.tsx`) copying its real layout with zero layout jump.
9. **One Shared Spinner:** Only the shared main spinner (`frontend/src/components/ui/Spinner.tsx`) may be used for loading spinners anywhere in the app. Do not introduce `Loader2` or custom `animate-spin` spinners.

---

## 2. App-Only Architecture Rules
- Focentia is distributed exclusively as an Android APK (`com.focentia.app`) downloaded from our `/download` page.
- Public web routes (`/app`, `/admin`, `/login`, `/signup`, `/verify`, demo routes, etc.) redirect to `/download` on the public website, while preserving:
  - Landing page (`/`), `/download`, `/privacy`, `/terms`
  - Backend/API routes (`/api/*`), `/version.json`, `/downloads/*`
  - Auth verification / password reset callback flows if email links depend on them
  - Shared frontend source code used by `CAPACITOR_BUILD=true` (`output: "export"`) to bundle inside the APK.
- No PWA install prompts, "Open Web App" links, or active Service Worker caching on the public site.

---

## 3. Release & Distribution Rules (See also `APK_DISTRIBUTION_RULES.md`)
1. **HTTPS download page:** APK is hosted and downloaded only from `https://focentia.vercel.app/download` (`https://focentia.vercel.app/downloads/Focentia-<version>.apk`).
2. **Release signing with the same key:** Always build signed release APKs via `npm run apk:release` using `%USERPROFILE%\.focentia-keystore\focentia-release.jks` (SHA-256: `7b8a2b0dabbadc95f786147b97fd6cb7135721e5bf58908999406b4a5d510ab6`). Never ship debug builds.
3. **Fixed package ID:** Always `com.focentia.app`.
4. **Correct APK MIME type:** Serve `.apk` files over HTTPS with `Content-Type: application/vnd.android.package-archive`, `Content-Disposition: attachment`, and `X-Content-Type-Options: nosniff`.
5. **Minimal risky permissions:** Only owner-approved permissions registered in `APK_DISTRIBUTION_RULES.md` (Rule 5) are allowed. Inspect `AndroidManifest.xml` and `aapt dump permissions` before every release. **No Accessibility service in any build. Social Time uses Usage Access and overlay only.** Focentia ships as a **single signed APK** (`Focentia-<version>.apk`, `com.focentia.app`).
6. **Version info & SHA-256 on `/download`:** Automatically sync `versionName`, `versionCode`, file size (MB), and APK SHA-256 into `frontend/public/version.json` and `frontend/src/config/release.config.json` on every release.
