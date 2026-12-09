# Architecture Overview — Focentia

> Authoritative deep reference remains in `.agent/SYSTEM_ARCHITECTURE.md`. This document provides a concise visual map for fast onboarding.

## System Topology

```mermaid
flowchart LR
  subgraph Client["Focentia Client (Next.js 16 + React 19)"]
    UI["Pages & UI Components"]
    Ctx["AuthContext & AppContext"]
    Dexie["Dexie IndexedDB (focusforge_local_v3)"]
    Crypto["cryptoSyncService (AES-256-GCM)"]
    Cap["Capacitor 8 Bridge (com.focentia.app)"]
  end

  subgraph Backend["Dual Backend Layer"]
    NextAPI["Next.js /api/[...path] & /api/transcribe"]
    Express["Express 5.2 (:5000) + WS ASR"]
  end

  subgraph External["External & Data Services"]
    Supa["Supabase Auth & PostgreSQL (pg.Pool)"]
    Gemini["Google Gemini (@google/genai)"]
    Groq["Groq Whisper (whisper-large-v3)"]
    SMTP["Nodemailer SMTP"]
  end

  UI --> Ctx
  Ctx --> Dexie
  Dexie --> Crypto
  UI --> Cap
  Ctx -->|"apiClient.ts (Express -> Next.js failover)"| Express
  Ctx --> NextAPI
  Express --> Supa
  NextAPI --> Supa
  NextAPI --> Gemini
  NextAPI --> Groq
  NextAPI --> SMTP
  Express --> Gemini
  Express --> Groq
```

## Key Architectural Boundaries

1. **Local-First & Zero-Knowledge E2EE:** Writes commit to IndexedDB (`localDbService.ts`) first, queue into `sync_queue`, encrypt via `cryptoSyncService.ts` (PBKDF2 + AES-256-GCM), and relay opaque ciphertext via `/api/sync/push` and `/api/sync/pull`.
2. **App-Only Distribution:** Public web app routes redirect to `/download` (`https://focentia.vercel.app/download`). The APK (`com.focentia.app`) bundles `frontend/out/` (`CAPACITOR_BUILD=true`) and calls Vercel `/api/*` over HTTPS.
3. **High-Risk Files (Extra Review Required):**
   - `frontend/src/context/AppContext.tsx` & `AuthContext.tsx`
   - `frontend/src/app/api/[...path]/route.ts`
   - `frontend/src/lib/server/db.ts` & `backend/src/services/db.ts`
   - `frontend/src/services/localDbService.ts`, `syncService.ts`, `cryptoSyncService.ts`
   - `supabase/migrations/` (`001`–`024`, immutable)
