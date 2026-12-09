---
name: testing-qa
description: >-
  Use this skill when designing test cases, running typechecks, builds, or
  automated test scripts, and verifying normal, edge, failure, and regression
  scenarios in Focentia.
---

# Testing & Quality Assurance

Verify behavior using Focentia's multi-level verification standard and report only observed results.

## When to Use
- Verifying any code change, bug fix, API endpoint, or release candidate.
- Designing or running unit, integration, or UI/API checks.

## Verification Workflow
1. **Level 0–1 (Scope & Static):** Check `git status` / `git diff` and inspect syntax/imports.
2. **Level 2 (Typecheck & Build):**
   - `npx --prefix frontend tsc --project frontend/tsconfig.json --noEmit`
   - `npx --prefix backend tsc --project backend/tsconfig.json --noEmit`
   - `npm run build --prefix backend` and/or `npm run build --prefix frontend`
   - `npm run lint --prefix frontend` (note pre-existing baseline warnings/android-intermediates if unignored)
   - `npm run version:check`
3. **Level 3 (Automated Scripts):** Run applicable scripts from `.agent/VERIFICATION_CHECKLIST.md`:
   - `npx ts-node scripts/test_auth_isolation.ts`
   - `node frontend/test_backend_integration.js`
   - `node backend/scripts/verify-all-backend.js`
   - Android JVM tests: `gradlew testDebugUnitTest` inside `frontend/android/`
4. **Level 4–5 (Feature & Regression):** Exercise normal, edge, and failure cases (auth boundaries, offline Dexie persistence, adjacent pages).
5. **Report Accurately:** Use `VERIFIED`, `IMPLEMENTED — NOT VERIFIED`, `PARTIAL`, `BROKEN`, or `BLOCKED`. Explicitly list any checks not executed as `NOT VERIFIED: <reason>`.

## Safety Restrictions
- Never fabricate test results or mark unexecuted checks as passed.
- Never run destructive tests against production databases.
