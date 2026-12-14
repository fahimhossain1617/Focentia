# Focentia — কোডবেস আর্কিটেকচার

> এই নথি 12 ডিসেম্বর 2026-এ repository-র source, configuration, migrations এবং native source scan করে তৈরি। এটি কোনো feature অনুমান করে না। Runtime/production-এ আলাদা করে চালিয়ে যাচাই করা হয়নি, তাই ওই দিকগুলো **NOT VERIFIED**।

## 1. সারসংক্ষেপ

Focentia একটি **local-first** productivity application। একই React/Next.js client web-এ এবং Capacitor-এর মাধ্যমে Android APK-তে চলে। ব্যবহারকারীর দৈনন্দিন domain data আগে browser/device-এর Dexie IndexedDB-তে থাকে। authenticated ব্যবহারকারীর পরিবর্তন একটি sync queue-তে যায়; client-side AES-256-GCM encryption-এর পরে ciphertext হিসেবে server API হয়ে PostgreSQL-এ relay হয়। Guest data cloud sync করে না।

কোডে দুইটি HTTP backend আছে:

- `frontend/src/app/api/[...path]/route.ts` হলো Next.js catch-all Route Handler; Vercel/Next runtime-এর API surface।
- `backend/src/server.ts` হলো আলাদা Express service; এতে API route modules, WebSocket speech stream এবং scheduled-notification worker আছে।
- `frontend/src/lib/apiClient.ts` token যোগ করে request পাঠায়। Browser-এ configured primary backend ব্যর্থ হলে relative Next.js `/api`-তে fallback করে; Capacitor native runtime-এ relative fallback করে না।

## 2. High-Level System Architecture

```mermaid
flowchart TD
  U[ব্যবহারকারী] --> UI[React UI\nNext.js App Router]
  UI --> CTX[AuthContext + AppContext\nReact state]
  UI --> NATIVE[Capacitor bridge\nAndroid-only capabilities]
  CTX --> DEXIE[Dexie IndexedDB\nfocentia_e2ee_db_v1]
  CTX --> LS[localStorage / sessionStorage\nfast cache, UI preferences, legacy state]
  DEXIE --> Q[sync_queue]
  Q --> ENC[Web Crypto\nAES-256-GCM encryption]
  ENC --> API[fetchBackend\nBearer JWT]
  API --> NEXT[Next.js API\n/api/[...path]]
  API --> EXPRESS[Express API :5000\n+WebSocket ASR]
  NEXT --> AUTH[Supabase Auth]
  EXPRESS --> AUTH
  NEXT --> PG[(Supabase PostgreSQL)]
  EXPRESS --> PG
  NEXT --> GEMINI[Google Gemini]
  EXPRESS --> GEMINI
  EXPRESS --> GROQ[Groq Whisper batch STT]
  EXPRESS --> DEEPGRAM[Deepgram WebSocket STT]
  NEXT --> PUSH[Web Push / SMTP]
  EXPRESS --> PUSH
  NATIVE --> ANDROID[Android blocker, local notifications, OTA/APK installer]
  PG -->|encrypted sync records| NEXT
  NEXT -->|ciphertext pull| ENC
  ENC --> DEXIE
```

## 3. End-to-end workflow

### 3.1 অ্যাপ চালু, পরিচয় ও local hydration

`WebAppShell` UI shell render করে। `AuthContext` Supabase session ও remembered account দেখে lifecycle ঠিক করে; `AppContext` legacy state migrate/hydrate করে।

```mermaid
sequenceDiagram
  participant U as ব্যবহারকারী
  participant W as WebAppShell
  participant A as AuthContext
  participant S as Supabase Auth
  participant C as AppContext
  participant L as Dexie / browser storage
  participant Y as SyncEngine
  participant R as API relay

  U->>W: অ্যাপ খোলে
  W->>A: useAuth()
  A->>S: getSession() / auth-state listener
  S-->>A: authenticated user বা no session
  A-->>C: active user অথবা guest lifecycle
  C->>L: legacy localStorage migration ও user-scoped load
  L-->>C: local state, preferences, records
  C-->>W: hydrated AppState render
  alt authenticated এবং online
    C->>Y: syncNow(userId)
    Y->>R: encrypted push, তারপর pull
    R-->>Y: remote ciphertext
    Y->>L: local decrypt/merge
    Y-->>C: pull event
    C->>L: refreshed state reload
  else guest
    C->>L: শুধু device-local persistence
  end
```

### 3.2 Task/notes/diary/focus/learning/mind data পরিবর্তন ও cross-device sync

এগুলোর জন্য `AppContext`-এর actions এবং repository/service layer Dexie store update করে। `localDb.put`, `bulkPut` বা `softDelete` authenticated record-এর জন্য queue item লেখে; sync engine Last-Write-Wins (`updatedAt`) merge ব্যবহার করে।

```mermaid
sequenceDiagram
  participant U as ব্যবহারকারী
  participant P as Feature page/component
  participant C as AppContext
  participant D as localDb + Dexie
  participant Q as sync_queue
  participant E as SyncEngine / Web Crypto
  participant API as /api/sync
  participant DB as PostgreSQL

  U->>P: create/update/delete action
  P->>C: context action
  C->>D: user-scoped put / softDelete
  D->>Q: dirty item enqueue (guest নয়)
  D-->>C: local record
  C-->>P: React state update ও UI re-render
  alt authenticated, unlocked, online
    C->>E: scheduleSync / syncNow
    E->>D: queued record read
    E->>E: AES-256-GCM encrypt
    E->>API: POST /api/sync/push ciphertext batch
    API->>DB: encrypted_sync_records upsert
    DB-->>API: acknowledgement
    API-->>E: success
    E->>Q: acknowledged queue item delete
    E->>API: POST /api/sync/pull lastSyncTime
    API-->>E: remote ciphertext records
    E->>E: client-side decrypt + updatedAt conflict resolution
    E->>D: local record/tombstone merge
  end
```

### 3.3 Glory AI chat ও action proposal

`AIAgentPage`/`useAIAgent` থেকে `aiAgentService.sendAgentMessage` request যায়। Server-side AI chat service Gemini call, token tracking এবং tool/action validation-এর সঙ্গে যুক্ত। UI-তে action card দেখা গেলে client-side validator-ও অনুমোদিত action filter করে।

```mermaid
sequenceDiagram
  participant U as ব্যবহারকারী
  participant UI as AIAgentPage
  participant CL as aiAgentService
  participant API as /api/ai/agent/chat
  participant AI as aiChatService + Gemini
  participant DB as PostgreSQL
  participant AC as AppContext

  U->>UI: message পাঠায়
  UI->>CL: sendAgentMessage()
  CL->>API: JWT-সহ chat payload
  API->>DB: session/message/token state read/write
  API->>AI: sanitized context ও prompt
  AI->>AI: Gemini response/tool proposal
  AI-->>API: answer + action metadata
  API->>DB: message/history/token usage persist
  API-->>CL: response
  CL-->>UI: assistant text/action card render
  opt ব্যবহারকারী action confirm করে
    UI->>AC: validated context action
    AC-->>UI: local state re-render
  end
```

### 3.4 Voice dictation

Continuous speech hook WebSocket endpoint ব্যবহার করতে পারে; Express WebSocket service Deepgram-এ proxy করে। Batch transcription route Groq-এর transcription API ব্যবহার করে; Next-এর dedicated `/api/ai/transcribe` route Gemini multimodal transcription করে। কোন path runtime-এ নির্বাচিত হচ্ছে তা **NOT VERIFIED**।

```mermaid
sequenceDiagram
  participant U as ব্যবহারকারী
  participant UI as Voice UI / hooks
  participant V as VoiceSessionManager
  participant WS as Express WebSocket
  participant STT as Deepgram অথবা Groq/Gemini
  participant T as TranscriptReconciler
  participant E as Editor / App state

  U->>UI: microphone শুরু করে
  UI->>V: session start ও audio chunks
  alt continuous stream
    V->>WS: /api/ai/transcribe-stream WebSocket
    WS->>STT: audio stream
    STT-->>WS: interim/final transcript
    WS-->>V: transcript events
  else batch fallback
    UI->>STT: POST transcription route with audio blob
  end
  V->>T: normalize/deduplicate transcript
  T-->>E: edited text/state update
  E-->>UI: transcript render
```

## 4. Directory ও module breakdown

| অবস্থান | কোডে পাওয়া দায়িত্ব |
|---|---|
| `frontend/src/app/` | Next.js App Router pages, layouts, public/legal/download routes, admin/supervisor UI এবং API Route Handlers। `/app` মূল shell mount করে; root route gate ব্যবহার করে। |
| `frontend/src/components/` | পৃষ্ঠা UI, navigation, onboarding, authentication modals, diary, workspace notes, planner, focus, AI agent, notification, update ও shared UI primitives। `WebAppShell.tsx` active page switch করে। |
| `frontend/src/context/` | `AuthContext.tsx` auth lifecycle, guest transition ও account switching; `AppContext.tsx` domain `AppState`, persistence hydration ও feature actions; `AdminAuthContext.tsx` admin identity state। |
| `frontend/src/hooks/` | UI-facing orchestration: daily plan, sync/encryption, AI, timers, voice, notifications, translations ও update checks। |
| `frontend/src/services/` | domain services: auth, task, notes, mind, diary, focus, learning, notification/reminder, AI agent/memory, telemetry, local DB এবং sync/crypto facade। |
| `frontend/src/lib/` | shared low-level building blocks: Dexie schema (`db.ts`), sync engine (`sync.ts`), Web Crypto (`crypto.ts`), API client/failover, Supabase client, repositories ও local migration। |
| `frontend/src/lib/server/` | Next Route Handler-এর server-only DB, AI, validation, admin, mail, scheduler, web-push ও rate-limit services। |
| `frontend/src/features/focus/blocker/` | web UI/state for the Android distraction blocker, schedules ও setup flow। |
| `frontend/src/plugins/focentia-native/` | TypeScript interface/registerPlugin wrapper এবং web fallback for `FocentiaNative` Capacitor plugin। |
| `frontend/android/` | Capacitor Android shell, Kotlin blocker overlay/service, boot receiver, native notifications, OTA/APK installer ও Android resources/tests। |
| `backend/src/` | Express 5 app, JWT middleware, domain route modules, PostgreSQL/AI/mail/push/scheduler services এবং WebSocket transcription proxy। |
| `supabase/migrations/` | SQL schema history: profiles, tasks, notes, sync, diary, focus, learning, AI, onboarding, notification, E2EE keys, shared notes ও admin-control tables/policies। |
| `supabase/functions/` | Supabase Edge Function source for `ai-agent` এবং `send-push`। |
| `scripts/` | release/version/APK tooling, audits, load tests এবং focused verification scripts। |
| `docs/`, `.agent/`, `.agents/` | engineering documentation, project memory, permanent rules এবং task-specific skills/rules। |
| `legacy/` | পুরোনো static HTML/CSS/JS implementation; current Next.js client path থেকে আলাদা। |
| `nginx/`, `docker-compose*.yml` | container/reverse-proxy deployment support। |
| `backups/`, `scratch/` | repository-তে থাকা non-primary backup/work areas; এই architecture-এর executable source-of-truth নয়। |

## 5. Route ও backend boundary

### Next.js API

`frontend/src/app/api/[...path]/route.ts` GET/POST/PATCH/DELETE দিয়ে নিচের path families handle করে: auth pre-signup/OTP/reset, user profile/cloud state/avatar/account/guest migration, encrypted sync ও crypto keys, tasks/routines, notes/shared notes, mind, diary, focus, learning, AI chat/sessions/tokens/transcription, reviews, notifications/reminders/push, support, supervisor এবং admin delegation।

Dedicated route handlers হলো `api/ai/transcribe`, `api/transcribe`, `api/contact`, এবং `api/cron/maintenance`।

### Express API

`backend/src/server.ts` `/api/sync`, `/api/transcribe`, `/api/ai`, `/api/mind`, `/api/diary`, `/api/focus`, `/api/learning`, `/api/tasks`, `/api/notes`, `/api/user`, `/api/notifications`, `/api/reviews`, এবং `/api/supervisor` mount করে। একই process `/api/ai/transcribe-stream` WebSocket endpoint ও প্রতি 60 সেকেন্ডে notification scheduler চালু করে।

দুই backend-এর endpoint coverage সম্পূর্ণ সমান কি না এবং production routing কোনটি ব্যবহার করে, তা code scan-এ নিশ্চিত করা যায়নি: **NOT VERIFIED**।

## 6. Data ও state strategy

### Device-local data

| স্থান | কোডে পাওয়া data/উদ্দেশ্য |
|---|---|
| Dexie IndexedDB `focentia_e2ee_db_v1` | user-scoped tasks, routine templates, notes, attachments, mind items, diary topics/entries, focus sessions, learning folders/logs, AI sessions/messages/memory, app preferences/state, sync queue এবং crypto metadata। Composite `localKey` হলো `userId::recordId`। |
| `localStorage` | fast app-state cache, theme/language, device ID, sync timestamp, remembered-account/UX flags, local reminder fallback, recovery-key values এবং কিছু legacy data। |
| `sessionStorage` | active page, guest temporary state, reset/session UX flags, transient navigation state। |
| legacy IndexedDB `focusforge_local_db` | `indexedDBStorage.ts` backward-compatibility state backup/migration-এর জন্য ব্যবহার করে। |
| Android native storage/services | blocker configuration/focus state, native local notifications, OTA staging এবং APK installation support। |

Guest mode Dexie, localStorage এবং sessionStorage-তে local-only state রাখে; `sync_queue`-তে guest record add হয় না। Login/signup-এর পরে `migrateGuestRecordsToUser` guest-owned Dexie records authenticated user ID-তে copy করে এবং migration সম্পূর্ণ হলে guest data clear করার flow আছে।

### Cloud/backend data

| গন্তব্য | কোডে পাওয়া data/উদ্দেশ্য |
|---|---|
| Supabase Auth | session/JWT এবং identity operations। |
| Supabase PostgreSQL | profile, task/note/diary/focus/learning/mind domain tables; AI chat/token state; notifications/reminders/push subscriptions; reviews/support/supervisor/admin data; cloud/onboarding state; key metadata। |
| `encrypted_sync_records` | E2EE sync-এর opaque ciphertext, IV, collection, version, timestamps ও tombstone metadata। Plain record payload sync relay-তে পাঠানোর আগে client-side encrypt হয়। |
| Google Gemini | AI chat, AI actions/tools এবং Gemini transcription route-এর model request context। |
| Groq | Express batch transcription route-এ audio transcription। |
| Deepgram | Express WebSocket speech streaming proxy-তে configured হলে stream transcription। |
| Web Push / SMTP | notification push এবং email service। |

### State ownership ও isolation

- UI state-এর প্রধান in-memory owner `AppContext`; UI components `useAppContext()` দিয়ে actions/state নেয়।
- identity/session state `AuthContext`; HTTP client Supabase session থেকে `Authorization: Bearer` যোগ করে।
- Dexie records এবং sync queue `userId` দিয়ে partition করা; API implementation user JWT থেকে user identity যাচাই করার চেষ্টা করে এবং server DB queries-তে user scope ব্যবহার করে।
- Remote sync conflict merge `updatedAt` ভিত্তিক Last-Write-Wins; soft deletion tombstone হিসেবে sync হয়।

## 7. External integrations এবং native boundary

- **Supabase:** Auth client (`frontend/src/lib/supabaseClient.ts`), server auth checks এবং PostgreSQL connection pools।
- **Google Gemini:** `@google/genai`; frontend/Next ও Express-এর AI service paths-এ ব্যবহৃত।
- **Groq/Deepgram:** transcription routes/stream service-এ।
- **Web Push, SMTP/Nodemailer:** notification ও email services-এ।
- **Capacitor:** Android shell থেকে local notification, haptics, speech recognition, status/splash/keyboard এবং custom `FocentiaNative` bridge নেয়।
- **FocentiaNative Android plugin:** app blocker permission/status, installed apps, overlay/blocker state, OTA manifest/bundle, verified APK download/install operations expose করে।

## 8. গুরুত্বপূর্ণ বাস্তব সীমা

- এই document source scan-এর ফল; database instance, environment values, Supabase policy deployment, provider credentials, WebSocket/STT availability এবং production traffic চালিয়ে পরীক্ষা করা হয়নি। **NOT VERIFIED**।
- `ARCHITECTURE.md`-এ `.env` বা কোনো secret value ইচ্ছাকৃতভাবে নেই।
- source-এ legacy/browser cache compatibility layer এবং current Dexie layer দুটিই আছে; এগুলো একত্রে local persistence flow-এর অংশ, তবে runtime-এ কোন পুরোনো data path এখনও ব্যবহৃত হচ্ছে তা **NOT VERIFIED**।
