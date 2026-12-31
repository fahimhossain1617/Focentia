---
trigger: always_on
description: Core architectural boundaries, dual-backend parity, local-first storage, and App-Only distribution constraints for Focentia.
---

# Project Architecture Rules

1. **Preserve Existing Architecture:**
   - Respect the **Local-First + Zero-Knowledge E2EE Sync** model (`dexie` IndexedDB `focusforge_local_v3` -> `sync_queue` -> `cryptoSyncService.ts` -> `/api/sync/push|pull`).
   - Respect **App-Only** distribution (`com.focentia.app` Capacitor 8 APK from `/download`). Keep `CAPACITOR_BUILD=true` static export compatibility (`output: "export"`, `resolveApiUrl` via `backendUrl.ts`).
2. **Respect Module Boundaries:**
   - Frontend UI & hooks live in `frontend/src/`; Express backend in `backend/src/`; native Android Kotlin/Java in `frontend/android/app/src/main/`.
   - Reuse existing services (`apiClient.ts`, `localDbService.ts`, `authService.ts`, `voiceSessionManager.ts`) instead of creating duplicate implementations.
3. **High-Risk Subsystems:**
   - Treat `AppContext.tsx`, `AuthContext.tsx`, `frontend/src/app/api/[...path]/route.ts`, `db.ts`, `localDbService.ts`, `syncService.ts`, `cryptoSyncService.ts`, and `supabase/migrations/` as high-risk. Inspect `.agent/SYSTEM_ARCHITECTURE.md` before modifying.
4. **No Unrequested Architectural Changes:**
   - Do not introduce new state managers, ORMs, or backend frameworks without explicit owner approval.
5. **Navigation & No-Reload Standard:**
   - Read `NAVIGATION_NO_RELOAD_RULES.md` before every change; use only `backNavigationStack` / `useSubViewBack` / `AppContext.navigateTo` for in-app navigation and overlays.
