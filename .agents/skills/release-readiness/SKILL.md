---
name: release-readiness
description: >-
  Use this skill when preparing or auditing a Focentia web, OTA, or Android APK
  release—checking builds, tests, secrets, APK_DISTRIBUTION_RULES.md compliance,
  version sync, and deployment risks.
---

# Release Readiness

Audit all technical, security, and distribution gates before any Focentia release or `git push`.

## When to Use
- Preparing an Android APK release (`npm run apk:release`), OTA bundle, or Vercel production deploy.
- Verifying compliance with `APK_DISTRIBUTION_RULES.md` and `PROJECT_RULES.md`.

## Checklist
1. **Mandatory Rulebook Check:** Read `APK_DISTRIBUTION_RULES.md` and verify all 6 permanent rules + 9-step update checklist.
2. **Version & Metadata Sync:** Run `npm run version:check` to confirm `version.config.json`, `frontend/package.json`, `version.json`, and `release.config.json` match.
3. **Build & Static Checks:**
   - `npx --prefix frontend tsc --project frontend/tsconfig.json --noEmit`
   - `npx --prefix backend tsc --project backend/tsconfig.json --noEmit`
   - `npm run build --prefix backend` and `npm run build --prefix frontend`
4. **Security & Secret Scan:**
   - Confirm zero secrets (`GROQ_API_KEY`, `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, keystores) in tracked git files, `frontend/out/`, or APK assets.
5. **Android APK & Manifest Gate (if APK release):**
   - Package ID `com.focentia.app`, release keystore signer `7b8a2b0dabbadc95f786147b97fd6cb7135721e5bf58908999406b4a5d510ab6`.
   - Inspect `AndroidManifest.xml` & `aapt dump permissions` against the Owner-Approved Permissions Register (zero unapproved risky permissions).
6. **Live Verification Plan:** Note post-deploy `curl -I` MIME/header checks (`application/vnd.android.package-archive`, `no-cache` on `version.json`) and ADB/device OTA popup test.

## Safety Restrictions
- **Never commit, `git push`, publish, or deploy without explicit owner authorization.**
- Mark any unexecuted device or production check as `NOT VERIFIED`.
