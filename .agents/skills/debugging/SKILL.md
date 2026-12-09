---
name: debugging
description: >-
  Use this skill when investigating a bug, runtime error, build failure, sync
  mismatch, or unexpected behavior to find the true root cause before applying
  the smallest safe fix.
---

# Debugging & Root Cause Analysis

Isolate the true root cause systematically instead of guessing or applying shotgun edits.

## When to Use
- Runtime exceptions, failed API requests, Capacitor bridge errors, E2EE sync issues, or build/test failures.

## Workflow
1. **Define the Symptom:** Record the exact error message, stack trace, endpoint, or reproduction steps.
2. **Reproduce Safely:** Run the smallest non-destructive command or inspect logs/browser console to confirm the failure.
3. **Trace Execution Flow:**
   - Follow the path end-to-end (UI component -> hook/service -> `apiClient.ts` failover -> Next.js `/api/*` or Express `:5000` -> `pg.Pool` / Dexie).
   - Distinguish symptoms (e.g., UI blank state) from root causes (e.g., 401 token expiry or IndexedDB schema mismatch).
4. **Identify Root Cause:** Pinpoint the exact file, condition, and state transition causing the failure.
5. **Propose & Apply Smallest Fix:** Make the minimal change required; avoid altering unrelated files to mask the error.
6. **Verify & Check Regressions:** Re-run the reproduction case, `tsc --noEmit`, and adjacent feature checks.

## Failure Handling & Safety
- If reproduction requires missing credentials, a physical Android device (`adb devices = 0`), or live production access, stop and report the exact blocker (`NOT VERIFIED`).
- Do not silence errors with empty `catch` blocks or broad `any` casts.
