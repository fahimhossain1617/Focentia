---
name: project-analysis
description: >-
  Use this skill when the user asks to analyze, understand, map, or audit the
  structure, data flow, dependencies, or risks of an unfamiliar module or the
  Focentia codebase before making any edits.
---

# Project Analysis

Analyze the existing codebase thoroughly before proposing or implementing changes.

## When to Use
- Onboarding onto a module (`frontend/src`, `backend/src`, `frontend/android`, `scripts`).
- Tracing end-to-end data flow (UI -> Dexie/Sync -> API -> PostgreSQL).
- Assessing impact and risks before a feature or refactor.

## Workflow
1. **Check Project Memory First:** Read `.agent/SYSTEM_ARCHITECTURE.md`, `.agent/CURRENT_STATE.md`, and `.agent/API_CONTRACTS.md` (if API-related) before scanning source files.
2. **Locate Relevant Files:** Search targeted symbols/routes (`rg` / `Get-ChildItem`) rather than reading whole directories.
3. **Trace Data Flow & Boundaries:**
   - Frontend state (`AuthContext`, `AppContext`, `services/`, `hooks/`).
   - Dual backend (`frontend/src/app/api/[...path]/route.ts`, dedicated Next.js routes, `backend/src/routes/`).
   - Persistence (`localDbService.ts` IndexedDB stores, `cryptoSyncService.ts`, `pg.Pool` queries).
   - Native Android bridge (`FocentiaNativePlugin.kt`, `frontend/src/plugins/focentia-native/`).
4. **Identify Reusable Assets & Risks:** Note existing utilities/components to reuse and any high-risk subsystems touched.
5. **Deliver Report:** Summarize architecture, relevant files (with paths/symbols), data flow, dependencies, and risks.

## Failure Handling & Safety
- **Read-Only:** Do NOT modify application code, schemas, or configs during analysis.
- **No Guessing:** Mark unverified runtime behavior as `NOT VERIFIED` instead of assuming.
