---
trigger: model_decision
description: Verification standards, build/typecheck commands, test execution, and evidence-based reporting rules.
---

# Testing & Quality Assurance Rules

1. **Run Applicable Checks:** After code changes, run `npx --prefix frontend tsc --project frontend/tsconfig.json --noEmit`, `npx --prefix backend tsc --project backend/tsconfig.json --noEmit`, and relevant build/test scripts (`npm run version:check`, `scripts/*.js|ts`, or `gradlew testDebugUnitTest`).
2. **Verify Edge & Failure Cases:** Test normal flows, empty/invalid inputs, auth boundaries, and regression paths for adjacent features.
3. **No Fabricated Results:** Never report unexecuted tests as passed. If a check (e.g., physical phone runtime or live Vercel production) cannot run, explicitly mark it `NOT VERIFIED` with the reason.
4. **Use Official Completion Statuses:** Report exactly one of `VERIFIED`, `IMPLEMENTED — NOT VERIFIED`, `PARTIAL`, `BROKEN`, or `BLOCKED` per `.agent/VERIFICATION_CHECKLIST.md`.
