# Project Baseline Report — Focentia

**Recorded:** December 8, 2026  
**Scope:** Non-destructive Phase 0 baseline prior to Antigravity Rules, Skills, and Workflow setup.

---

## 1. Verified Workspace Identity & Stack

- **Product:** Focentia (`focusforge-workspace` v`1.1.5`, Android `com.focentia.app`, `versionCode=10105`)
- **Frontend:** Next.js `16.5.1`, React `19.2.8`, TypeScript `5`, Tailwind CSS `v4`, Dexie `4.4.6`, Capacitor `8.6.3` (`frontend/android/`)
- **Backend:** Next.js Serverless API (`frontend/src/app/api/[...path]/route.ts`, `/api/transcribe`) + Express `5.2.1` (`backend/src/server.ts`, WebSocket ASR)
- **Database & Auth:** Supabase PostgreSQL (`pg` `8.23.0`, `@supabase/supabase-js` `2.115.0`), 24 migrations (`supabase/migrations/001`–`024`)
- **AI & Speech:** `@google/genai` `2.21.0`, `@google/generative-ai` `0.24.1`, Groq Whisper (`whisper-large-v3` via `/api/transcribe`)

---

## 2. Baseline Health Checks

| Check | Command | Result | Notes |
| :--- | :--- | :--- | :--- |
| **Version Sync** | `npm run version:check` | **PASS** (exit 0) | Matches `v1.1.5` (`versionCode=10105`, APK `63.1 MB`, SHA-256 `78a00e3be58b...`) |
| **Frontend Typecheck** | `npx --prefix frontend tsc --project frontend/tsconfig.json --noEmit` | **PASS** (exit 0) | Zero TypeScript errors |
| **Backend Typecheck** | `npx --prefix backend tsc --project backend/tsconfig.json --noEmit` | **PASS** (exit 0) | Zero TypeScript errors |
| **Frontend ESLint** | `npm run lint --prefix frontend` | **FAIL** (exit 1) | `18,326` problems (`278` errors, `18,048` warnings) — pre-existing; `frontend/eslint.config.mjs` does not ignore `android/**` build intermediates, plus `no-explicit-any` / `no-unused-vars` warnings in `src/` |
| **Backend `npm test`** | `backend/package.json` `test` script | **NOT CONFIGURED** | Placeholder script (`exit 1`); real verification uses `scripts/` and `backend/scripts/` |
| **Working Tree** | `git status --short` | `M .vscode/settings.json` | Pre-existing local IDE setting modification |

---

## 3. Existing Control & Memory System Preserved

- Root instructions: `AGENTS.md`, `APK_DISTRIBUTION_RULES.md`, `PROJECT_RULES.md`, `CLAUDE.md`
- Project memory: `.agent/` (`PROJECT_CONTEXT.md`, `SYSTEM_ARCHITECTURE.md`, `CURRENT_STATE.md`, `FEATURES.md`, `DECISIONS.md`, `API_CONTRACTS.md`, `CAPABILITY_REGISTRY.md`, `APK_DISTRIBUTION_AND_UPDATE_RULES.md`, `VERIFICATION_CHECKLIST.md`)
