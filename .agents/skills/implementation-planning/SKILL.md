---
name: implementation-planning
description: >-
  Use this skill when preparing a structured implementation plan before writing
  code for a new feature, bug fix, or multi-file change in Focentia.
---

# Implementation Planning

Produce a scoped, risk-aware implementation plan before modifying any code.

## When to Use
- Starting any non-trivial feature, API change, UI update, or native Android change.
- Whenever multiple files or high-risk subsystems are involved.

## Workflow
1. **Clarify Scope:** Define what must change, what must remain unchanged, and what is explicitly out of scope.
2. **Inspect Targets:** Read the exact files, callers, and `.agent/` docs (`.agent/SYSTEM_ARCHITECTURE.md`, `.agent/API_CONTRACTS.md`) involved.
3. **Design Minimal Diff:**
   - List exact files to modify/create.
   - Reuse existing services (`apiClient.ts`, `localDbService.ts`, `voiceSessionManager.ts`, etc.).
   - Check Capacitor (`CAPACITOR_BUILD=true`) and dual-backend parity if applicable.
4. **Assess Risks & Edge Cases:**
   - Auth/session boundaries, guest migration, `user_id = $1` isolation.
   - Offline/IndexedDB behavior, E2EE sync queue, and regression chains.
5. **Define Acceptance & Verification:** Specify exact commands (`tsc --noEmit`, `next build`, tests, runtime checks) required to prove completion.

## Expected Output
A concise plan with: Objective, Affected Files, Step-by-Step Changes, Dependencies, Risks/Edge Cases, Acceptance Criteria, and Verification Plan.

## Failure Handling & Safety
- If a required file lies outside the user's requested scope or requires a schema/dependency change, **stop and ask** before planning edits there.
- Do not modify code during planning.
