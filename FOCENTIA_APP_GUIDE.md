# Focentia App Guide

> **উদ্দেশ্য:** এই একটি নথি পড়লে নতুন developer, collaborator বা app owner যেন বুঝতে পারেন—Focentia কী, কী কী feature আছে, কোন প্রযুক্তি ব্যবহার হয়েছে, data কোথায় থাকে, app কীভাবে কাজ করে এবং Android APK release কীভাবে নিরাপদে তৈরি ও বিতরণ করা হয়।
>
> **তথ্যের উৎস:** বর্তমান source code, configuration, Android manifest, package manifest, migration এবং release metadata। এখানে যা runtime বা production-এ আলাদা করে চালিয়ে পরীক্ষা করা হয়নি, তা **NOT VERIFIED** হিসেবে বলা হয়েছে।

---

## 1. Focentia কী

Focentia একটি local-first personal productivity এবং study companion। এটি task planning, routine, notes/workspace, diary, mind capture, focus timer, learning tracker, reminder/notification, voice input, Glory AI, distraction blocker এবং account/sync সুবিধা একসঙ্গে দেয়।

একই app তিনটি পরিবেশে চলার জন্য তৈরি:

1. **Next.js web client** — browser-এ।
2. **Android APK** — একই frontend `Capacitor` দিয়ে Android WebView-এ bundle করা হয়।
3. **Server API** — cloud data, authentication, AI, encrypted sync, notification ও administration-এর জন্য।

বর্তমান configuration অনুযায়ী package identity হলো `com.focentia.app` এবং project version হলো `1.1.12` (`versionCode` `10112`)।

## 2. এক নজরে প্রযুক্তি

| অংশ | ব্যবহার করা প্রযুক্তি | কাজ |
|---|---|---|
| User interface | Next.js 16, React 19, TypeScript | app pages, components, routing, server rendering/build system |
| Styling | Tailwind CSS 4, CSS modules ও global CSS | responsive UI, theme, animation, page-specific styling |
| Android shell | Capacitor 8, Kotlin, Java, Gradle | web app-কে signed Android APK হিসেবে চালানো এবং native capability দেওয়া |
| Frontend state | React Context (`AppContext`, `AuthContext`) এবং hooks | memory-তে app state, auth lifecycle ও UI actions রাখা |
| Device persistence | Dexie 4 + IndexedDB, localStorage, sessionStorage | offline/local-first data, fast cache, temporary UI state |
| Authentication | Supabase Auth (`@supabase/supabase-js`) | account, access token/session, password/auth flows |
| Main database | PostgreSQL (`pg.Pool`) on Supabase | profile, operational data, notifications, admin/support এবং encrypted sync relay |
| Backend | Next.js Route Handlers + Express 5 | API endpoint, server-side validation, scheduler, WebSocket |
| Encryption | Browser Web Crypto, PBKDF2, AES-256-GCM | client-side encrypted cross-device sync |
| AI | Google Gemini (`@google/genai`) | Glory AI chat, planning/action assistance এবং transcription path |
| Speech-to-text | Deepgram WebSocket path, Groq batch transcription path, Gemini transcription route | live বা batch voice-to-text |
| Notifications | Capacitor Local Notifications, Web Push, VAPID, Nodemailer | local reminder, browser/device push এবং email |
| Testing/build tools | TypeScript, Next build, Gradle unit tests, custom `scripts/` | quality checks, release automation ও audits |

## 3. ব্যবহৃত ভাষা ও runtime

- **TypeScript/TSX:** frontend, Next.js API route, Express backend এবং most application logic।
- **JavaScript/MJS:** build, release, audit ও automation scripts।
- **Kotlin:** Android blocker, native Capacitor plugin, OTA/APK installer এবং Android-specific services।
- **Java:** Android `MainActivity` ও কিছু generated/test integration।
- **SQL:** Supabase/PostgreSQL schema migrations এবং Row Level Security policy।
- **CSS:** Tailwind utility classes, global CSS এবং CSS modules।
- **JSON/Groovy/XML:** release config, package config, Android Gradle build configuration এবং Android manifest/resources।

## 4. App-এর মূল structure

```text
ব্যবহারকারী
  ↓
React components ও pages
  ↓
AppContext / AuthContext / hooks
  ↓
Domain services ও repositories
  ↓                    ↓
Dexie IndexedDB      API client
(device-local)        ↓
                  Next.js API অথবা Express API
                         ↓
         Supabase Auth / PostgreSQL / Gemini / STT providers
```

### মূল entry points

| File/folder | ভূমিকা |
|---|---|
| `frontend/src/app/page.tsx` | public root page; `RootRouteGate` ব্যবহার করে। |
| `frontend/src/app/app/page.tsx` | authenticated/app UI shell হিসেবে `WebAppShell` render করে। |
| `frontend/src/components/WebAppShell.tsx` | active page অনুযায়ী Dashboard, Planner, Focus, Learning, Glory AI ইত্যাদি component দেখায়। |
| `frontend/src/context/AppContext.tsx` | main in-memory state, local hydration, feature action এবং persistence orchestration। |
| `frontend/src/context/AuthContext.tsx` | Supabase session, guest/authenticated lifecycle, account switching ও guest migration। |
| `frontend/src/lib/apiClient.ts` | JWT-aware API request এবং Express-to-Next fallback strategy। |
| `frontend/src/app/api/[...path]/route.ts` | Next.js-এর বড় catch-all API surface। |
| `backend/src/server.ts` | Express service, REST route modules, WebSocket stream এবং notification scheduler। |
| `frontend/android/` | Capacitor Android project এবং native implementation। |

## 5. কোন কোন feature আছে এবং কীভাবে কাজ করে

### 5.1 Dashboard ও daily planning

`DashboardPage.tsx` আজকের কাজ, summary এবং daily workflow UI দেয়। `useDailyPlan` hook task/reminder-oriented daily planning logic চালায়। `AppContext`-এর `tasks`, focus data এবং learning data দিয়ে dashboard render হয়।

**মূল flow:** user dashboard খোলে → local Dexie থেকে hydrated state পাওয়া যায় → online authenticated হলে background sync হতে পারে → component নতুন state দিয়ে render হয়।

### 5.2 Task, planner ও routine templates

Planner-এর UI `PlannerPage.tsx`; quick/add/edit UI-র জন্য `AddTaskModal.tsx`, `RoutineLibraryModal.tsx`, `ImportRoutineModal.tsx` ইত্যাদি আছে। `taskService.ts`, `taskRepository.ts` এবং `localDb` task ও routine template নিয়ে কাজ করে।

- কাজ তৈরি, edit, complete বা delete করা যায়।
- routine template দিয়ে পুনরাবৃত্ত daily structure ব্যবহার করা যায়।
- local record authenticated user হলে sync queue-তে যুক্ত হয়।
- sync engine ciphertext push/pull করে; অন্য device-এ decrypt করে local store-এ merge করে।

### 5.3 Workspace notes ও shared notes

`WorkspacePage.tsx`, `NoteEditorView.tsx` এবং `components/workspace/` note editing UI দেয়। Notes-এ blocks, formatting, links এবং attachment-related UI আছে।

- local note data Dexie `notes` store-এ থাকে।
- `attachments` store আলাদা আছে।
- `notes/shared/:id` path এবং `SharedNoteStandaloneView.tsx` read-only shared-note view support করে।
- server-side shared note persistence-এর জন্য `shared_notes` database access code আছে।

### 5.4 My Mind / mind capture

`MyMindPage.tsx` এবং `components/mymind/` দ্রুত idea/thought capture ও review interface দেয়। `mindService.ts` ও Dexie `mind_items` store ব্যবহার করা হয়। User idea create/delete করলে UI state আগে update হয়, পরে authenticated sync flow চলতে পারে।

### 5.5 Personal diary

`components/diary/`-তে home, topic, entry editor, search, table of contents এবং voice input UI আছে। `diaryStorageService.ts` domain helper দেয়; `diaryDbService.ts` local persistence-এর সঙ্গে যুক্ত।

- diary topic তৈরি করা যায়।
- topic-এর ভেতরে dated entry create/edit/delete করা যায়।
- search UI আছে।
- diary data Dexie `diary_topics` ও `diary_entries` stores-এ user scope-এ থাকে।

### 5.6 Focus timer ও session tracking

`FocusPage.tsx`, `StopwatchTimer.tsx`, `useFocusTimer.ts` এবং `focusDbService.ts` focus flow গঠন করে। Session history `focus_sessions`-এ রাখা হয়।

- user timer/focus session শুরু ও শেষ করতে পারে।
- session-সংক্রান্ত distraction logging API paths আছে।
- `AppContext` navigation lock রাখতে পারে, যাতে active focus flow চলাকালে নির্দিষ্ট navigation intercept করা যায়।
- timer history-র কিছু lightweight UI data `localStorage`-তেও আছে।

### 5.7 Android Distraction Blocker

এটি web UI-এর বাইরে বাস্তব Android native feature। Web side: `frontend/src/features/focus/blocker/`। Native side: `FocentiaBlockerService.kt`, `BlockActivity.kt`, `BlockEngine.kt`, `InstalledAppsProvider.kt`, `BlockerStore.kt` এবং custom `FocentiaNativePlugin.kt`।

ব্যবহারকারী blocked app, focus mode বা schedule configure করেন → Capacitor bridge native plugin-এ config পাঠায় → Android foreground service foreground app transition পর্যবেক্ষণ করে → blocked app খোলা হলে overlay/block screen দেখায়।

এই feature চালুর জন্য Usage Access, overlay এবং unrestricted battery settings optional setup flow-তে নেওয়া হয়। এটি screen text, message বা password পড়ার capability হিসেবে code-এ বর্ণিত নয়; foreground app identity দিয়ে block decision নেওয়ার উদ্দেশ্য দেখা যায়।

### 5.8 Learning Hub

`LearningHubPage.tsx`, `learningDbService.ts` এবং Dexie `learning_folders`/`learning_logs` দিয়ে skill/folder ও practice log track করা হয়। Learning record local-first; authenticated account-এ encrypted sync flow-তে যায়।

### 5.9 Glory AI

`AIAgentPage.tsx`, `useAIAgent.ts`, `aiAgentService.ts`, `AIActionCard.tsx` এবং server AI services এই feature-এর অংশ।

AI flow:

1. User message লেখেন বা voice input দেন।
2. `aiAgentService` JWT-সহ AI API call করে।
3. server-side AI service input/context sanitize করে Gemini-তে request পাঠায়।
4. response text এবং action proposal ফিরতে পারে।
5. UI response/action card দেখায়।
6. action execute হলে allow-listed validator (`aiActionValidator`) দিয়ে যাচাই করে AppContext action apply হয়।

AI session/message/memory-এর জন্য Dexie stores আছে (`ai_sessions`, `ai_messages`, `ai_memory`)। Server-side AI chat/session persistence-এর কিছু code path-ও আছে; কোন deployment pathটি live-এ primary, তা **NOT VERIFIED**।

### 5.10 Voice typing ও speech-to-text

Voice-related hooks: `useContinuousSpeech`, `useSpeechRecognition`, `useVoiceToText`, `useVoiceIntoEditor`। `voiceSessionManager.ts`, `transcriptReconciler.ts`, `voiceEditingController.ts` audio transcript normalize করে editor-এ বসাতে সাহায্য করে।

কোডে তিনটি transcription integration আছে:

- Express WebSocket `/api/ai/transcribe-stream` → Deepgram streaming path।
- Express `/api/transcribe` → Groq transcription endpoint।
- Next `/api/ai/transcribe` → Gemini multimodal transcription path।

কোন পরিস্থিতিতে কোন fallback active হয় তা production execution ছাড়া নিশ্চিত নয়: **NOT VERIFIED**।

### 5.11 Notification, reminder ও review

Notification system-এ in-app notification center, browser/Web Push, Android local notification এবং backend scheduled reminder path আছে।

- `localNotificationScheduler.ts` device-local scheduled notification manage করে।
- `reminderSyncService.ts` authenticated reminder schedule cloud queue-তে sync করে।
- Express server startup-এর পরে প্রতি 60 সেকেন্ডে notification scheduler চালু করে।
- Web Push subscription এবং notification settings API paths আছে।
- `ReviewModal` ও `useReviewPrompt` smart feedback/review flow চালায়।

### 5.12 Authentication, guest mode ও profiles

`AuthContext` lifecycle state (`INITIALIZING`, guest/authenticated/switching/sign-out related states) ধরে রাখে। Supabase access token API client-এ যায়।

- signup verification OTP flow আছে।
- password reset OTP flow আছে।
- profile, avatar এবং account deletion endpoints আছে।
- guest user offline-এ app ব্যবহার করতে পারে।
- পরে login/signup করলে guest Dexie records authenticated user-এ migrate করার flow আছে; migration সফল না হলে guest data clear না করার safeguard দেখা যায়।
- multi-account/remembered-account support services আছে।

### 5.13 Settings, themes, language ও onboarding

`SettingsPage.tsx`, `OnboardingModal.tsx`, `PreHydrationScripts.tsx` এবং i18n files এই অংশে আছে।

- বাংলা/English user interface state আছে।
- light/dark/system theme state আছে।
- first-load flash কমাতে theme/language localStorage থেকে pre-hydration সময়ে apply করা হয়।
- onboarding completion local state এবং authenticated user-এর onboarding server state—দুই জায়গায় handle করা হয়।

### 5.14 Updates ও APK installation

`UpdateService.ts`, `UpdatePopup.tsx`, Android `ApkUpdateInstaller.kt` এবং `FocentiaNativePlugin.kt` update-related code।

App release metadata/version manifest fetch করতে পারে → নতুন APK পেলে download করতে পারে → expected SHA-256 ও size মিলিয়ে verify করে → Android `FileProvider` দিয়ে installer launch করতে পারে। APK installer permission লাগলে settings flow আছে। Real device-এ current version-এর update flow চালিয়ে এই মুহূর্তে যাচাই করা হয়নি: **NOT VERIFIED**।

### 5.15 Admin ও supervisor capabilities

দুই ধরনের operational UI আছে:

- `frontend/src/app/supervisor/` এবং `backend/src/routes/supervisorRoutes.ts`: support ticket, reply, audit-log, role-based supervisor operation।
- `frontend/src/app/admin/` ও `components/admin/`: overview, analytics, users, guests, feedback, issues, performance, security, sync health, releases, feature flags, privacy requests এবং AI usage UI।

Admin API guards/telemetry services এবং `033_admin_control_center.sql` migration code-এ আছে। Live authorization/data availability **NOT VERIFIED**।

## 6. Data কীভাবে রাখা হয়

### Local-first layer

প্রধান device database হলো Dexie IndexedDB database: `focentia_e2ee_db_v1`। এতে নিচের stores আছে:

`tasks`, `routine_templates`, `notes`, `attachments`, `mind_items`, `diary_topics`, `diary_entries`, `focus_sessions`, `learning_folders`, `learning_logs`, `ai_sessions`, `ai_messages`, `ai_memory`, `app_preferences`, `app_state`, `sync_queue`, `crypto_metadata`।

প্রতিটি user-scoped record-এ composite local key ব্যবহৃত হয়:

```text
userId::recordId
```

এই isolation-এর কারণে একই device-এ আলাদা account-এর local records আলাদা থাকে।

### Browser storage-এর কাজ

| Storage | বাস্তব ব্যবহার |
|---|---|
| `localStorage` | fast state cache, theme, language, device ID, UI preference, legacy compatibility এবং কিছু recovery-key/notification data |
| `sessionStorage` | active page, temporary guest data, reset/navigation UI state |
| legacy IndexedDB | backward-compatible state backup/migration utility |
| Dexie IndexedDB | primary structured local data store |

## 7. Encrypted cross-device sync কীভাবে কাজ করে

Authenticated user-এর record পরিবর্তিত হলে `localDb` সেই record আগে local Dexie store-এ লেখে, তারপর `sync_queue`-তে dirty item লেখে। Guest user-এর জন্য queue item তৈরি হয় না।

```text
UI action
  → AppContext/service
  → Dexie local write
  → sync_queue
  → master key পাওয়া/derive
  → AES-256-GCM encrypt
  → POST /api/sync/push
  → PostgreSQL encrypted_sync_records
  → অন্য device POST /api/sync/pull
  → local decrypt + updatedAt-based merge
```

`cryptoSyncService.ts` এবং `lib/crypto.ts` PBKDF2 + AES-256-GCM flow implement করে। Sync engine offline, locked, syncing, synced এবং failure status track করে; network ফিরে এলে retry/backoff flow আছে। Deletion tombstone (`isDeleted`) হিসেবে sync হতে পারে, যেন অন্য device-এও deletion apply করা যায়।

Server sync relay ciphertext, IV, collection/version/timestamp metadata পায়; plaintext record content sync payload হিসেবে দেওয়ার উদ্দেশ্য code-এ নেই। End-to-end cryptographic implementation server/runtime-এ audit করে যাচাই করা হয়নি: **NOT VERIFIED**।

## 8. Backend ও API কীভাবে সাজানো

### Next.js Route Handlers

`frontend/src/app/api/[...path]/route.ts` হলো main catch-all handler। এটি auth/OTP, profile, tasks, notes, mind, diary, focus, learning, sync, crypto keys, AI, voice, notifications, reminders, reviews, support, supervisor এবং admin-related paths dispatch করে। আলাদা dedicated handlersও আছে: `api/ai/transcribe`, `api/transcribe`, `api/contact`, `api/cron/maintenance`।

### Express backend

`backend/src/server.ts` Express 5 service চালায় এবং `/api/sync`, `/api/transcribe`, `/api/ai`, `/api/mind`, `/api/diary`, `/api/focus`, `/api/learning`, `/api/tasks`, `/api/notes`, `/api/user`, `/api/notifications`, `/api/reviews`, `/api/supervisor` route modules mount করে।

Express service WebSocket transcription stream চালায় এবং notification scheduler শুরু করে। CORS, Helmet, JSON body parsing, logging এবং error middleware আছে।

### API client failover

`fetchBackend` Supabase session থেকে Bearer token যোগ করে। Configured backend request ব্যর্থ হলে browser environment-এ relative Next.js `/api` call চেষ্টা করে। Native Capacitor app-এ relative fallback নেই, কারণ সেখানে embedded static export-এর পাশে Next server থাকে না; configured/production API base লাগবে।

## 9. Database ও authentication

- Supabase Auth account/session provider।
- PostgreSQL connection `pg.Pool` দিয়ে Next server services এবং Express service থেকে করা হয়।
- `supabase/migrations/` schema history ধরে। সেখানে profiles, productivity domain tables, encrypted sync, notification/reminder, AI, push subscription, shared notes, privacy, admin/control-center tables ও RLS policies আছে।
- protected API request-এ user JWT যাচাই করার middleware/helper আছে; user-scoped query-তে user ID constraint ব্যবহার করার design দেখা যায়।
- Supervisor/admin flow-তে role/permission guard আছে।

## 10. Design ও architectural patterns

এগুলো code-এ দেখা বাস্তব সংগঠন; সবকিছু আনুষ্ঠানিকভাবে নামকরণ করা pattern নয়, তবে নিম্নের pattern-গুলোর সঙ্গে সামঞ্জস্যপূর্ণ।

| Pattern | কোডে কীভাবে দেখা যায় |
|---|---|
| Component composition | ছোট React component মিলিয়ে page তৈরি: diary, workspace, planner, AI, navigation ও UI primitives। |
| Context-based state management | `AppContext` domain state/actions এবং `AuthContext` identity/session state আলাদা করে। |
| Service layer | `taskService`, `noteService`, `authService`, `aiAgentService`, `notificationService` ইত্যাদি UI থেকে business/network logic আলাদা রাখে। |
| Repository pattern | `frontend/src/lib/repositories/`-এ task, note, diary, focus, learning, mind, routine, settings-এর storage boundary আছে। |
| Local-first architecture | UI mutation আগে local Dexie-তে persist হয়; network sync পরে হয়। |
| Queue-based synchronization | `sync_queue` dirty-record tracking করে; acknowledged হলে queue entry clear হয়। |
| Encryption boundary | sync record client-side encrypt/decrypt; API relay encrypted payload handle করে। |
| Adapter/bridge | Capacitor plugin wrapper (`FocentiaNative`) web TypeScript ও Android Kotlin capability যুক্ত করে। |
| Strategy/fallback | `fetchBackend` primary/fallback API transport নেয়; voice features-এ একাধিক STT integration আছে। |
| Route-module organization | Express domain-wise route files এবং Next catch-all dispatcher API surface সংগঠিত করে। |
| Background worker | Express notification scheduler interval-এ due reminder processing করে। |

## 11. Android APK কীভাবে তৈরি হয়

### Build path

```text
Next.js frontend build
  → CAPACITOR_BUILD=true static export (`out`)
  → Capacitor Android sync
  → Gradle release build
  → release keystore signing
  → APK checksum/size/version metadata sync
  → HTTPS `/download` page distribution
```

- `frontend/next.config.ts`-তে `CAPACITOR_BUILD=true` হলে `output: "export"` হয়।
- `frontend/capacitor.config.ts` Android app ID `com.focentia.app`, web directory `out`, এবং HTTPS Android scheme define করে।
- `frontend/android/app/build.gradle` `version.config.json` থেকে version নেয়।
- release build-এ keystore না থাকলে Gradle build fail করার safeguard আছে; তাই unsigned/debug-signed release বানানোর পথ ইচ্ছাকৃতভাবে রোধ করা হয়েছে।
- official build command: `npm run apk:release --prefix frontend`।

### APK integrity ও update safety

বর্তমান release metadata অনুযায়ী:

- APK: `Focentia-1.1.12.apk`
- SHA-256: `dcf8ca1515cc6121779e67fd15546e9f2abfe56f01f2b70fe5467fa829130552`
- Release signing certificate SHA-256: `7b8a2b0dabbadc95f786147b97fd6cb7135721e5bf58908999406b4a5d510ab6`
- Download endpoint: own HTTPS `/download` ও `/downloads/...apk`

`next.config.ts` APK download-এর জন্য APK MIME type, attachment disposition এবং `nosniff` header configure করে। Android in-app update code download-এর পরে SHA-256 verify করে install intent খোলে।

### Play Protect ও permission safety-এর বাস্তব অর্থ

কোনো APK-কে “Play Protect থেকে পুরোপুরি guaranteed safe” বলা যায় না—চূড়ান্ত decision Google/Android-এর। কিন্তু codebase-এ risk কমানোর জন্য নিচের controls আছে:

1. স্থায়ী package ID ও একই release signing certificate ব্যবহার।
2. debug APK নয়, signed release APK তৈরি।
3. HTTPS-only own download source এবং checksum প্রকাশ।
4. in-app update-এর আগে SHA-256 verification।
5. `QUERY_ALL_PACKAGES`, SMS, Call Log, Accessibility Service, notification interception, Device Admin-এর মতো নিষিদ্ধ/অননুমোদিত permission manifest-এ নেই।
6. Android blocker-এর জন্য প্রয়োজনীয় special permission-এর উদ্দেশ্য `/download` metadata-তে বর্ণিত।
7. release-এর আগে manifest ও compiled APK permission audit করার project rule আছে।

### Permission reconciliation note

বর্তমান `AndroidManifest.xml`-এ সরাসরি পাওয়া permissions হলো Internet, microphone/audio settings, notification, boot receiver, battery optimization request, package installation, Usage Access, overlay এবং foreground-service permissions।

কিন্তু `frontend/src/config/release.config.json`-এ `VIBRATE`, `WAKE_LOCK` এবং `SCHEDULE_EXACT_ALARM`-ও permission list-এ আছে; এগুলো current manifest-এ পাওয়া যায়নি। পরের release-এর আগে manifest, compiled APK (`aapt dump permissions`) এবং download metadata মিলিয়ে নেওয়া আবশ্যক। এটি documentation discrepancy; এই guide কোনো permission পরিবর্তন করেনি।

## 12. Security ও privacy controls

- user data device-এ আগে থাকে; authenticated sync ciphertext relay ব্যবহার করে।
- API request-এ Supabase access token ব্যবহার হয়।
- server-side API validation/rate-limiting helpers আছে।
- AI input/context sanitize করার code আছে, যেন সম্ভাব্য token/password/API-key pattern provider-এ না যায়।
- app-এর API/route layer user identity ও admin/supervisor role আলাদা রাখার চেষ্টা করে।
- release secret/keystore source control-এ রাখা নিষিদ্ধ।

এগুলো code-based control। পূর্ণ penetration test, live configuration audit অথবা external compliance certification এই নথির অংশ নয়: **NOT VERIFIED**।

## 13. Development ও release workflow

### Local development

```bash
npm run dev
```

Root script একই সঙ্গে backend এবং frontend development server চালায়। আলাদাভাবে build করতে:

```bash
npm run build --prefix frontend
npm run build --prefix backend
```

### Release-এর সংক্ষিপ্ত checklist

1. `APK_DISTRIBUTION_RULES.md` পড়ুন।
2. single source `version.config.json`-এ version update করুন।
3. release APK build করুন: `npm run apk:release --prefix frontend`।
4. `AndroidManifest.xml` এবং compiled APK permissions inspect করুন।
5. script দিয়ে APK SHA-256 ও size `version.json` এবং `release.config.json`-এ sync করুন।
6. own HTTPS download URL ও MIME headers production-এ পরীক্ষা করুন।
7. previous version থেকে in-app update এবং physical Android installation test করুন।

APK signing key ও তার password-এর encrypted/offline backup রাখা জরুরি। Key হারালে পুরোনো installed APK-এর উপর future update install করা সম্ভব হবে না।

## 14. গুরুত্বপূর্ণ file map

| প্রয়োজন | আগে যে file দেখবেন |
|---|---|
| পুরো UI page switch | `frontend/src/components/WebAppShell.tsx` |
| main application state | `frontend/src/context/AppContext.tsx` |
| login, logout, guest migration | `frontend/src/context/AuthContext.tsx` |
| local database schema | `frontend/src/lib/db.ts` |
| local record write/queue | `frontend/src/services/localDbService.ts` |
| encryption/sync | `frontend/src/lib/crypto.ts`, `frontend/src/lib/sync.ts`, `frontend/src/services/cryptoSyncService.ts` |
| network/API client | `frontend/src/lib/apiClient.ts`, `frontend/src/lib/backendUrl.ts` |
| Next server API | `frontend/src/app/api/[...path]/route.ts` |
| Express service | `backend/src/server.ts`, `backend/src/routes/` |
| AI | `frontend/src/services/aiAgentService.ts`, `frontend/src/lib/server/aiChatService.ts`, `backend/src/services/aiService.ts` |
| Android native bridge | `frontend/src/plugins/focentia-native/`, `frontend/android/app/src/main/java/com/focentia/app/FocentiaNativePlugin.kt` |
| Android blocker | `frontend/src/features/focus/blocker/`, `frontend/android/app/src/main/java/com/focentia/app/blocker/` |
| release/package identity | `version.config.json`, `frontend/capacitor.config.ts`, `frontend/android/app/build.gradle` |
| release rules | `APK_DISTRIBUTION_RULES.md`, `PROJECT_RULES.md`, `RELEASE_RULES.md` |

## 15. নতুন developer-এর জন্য সহজ mental model

Focentia-কে এভাবে ভাবলে সবচেয়ে সহজ:

1. **React app:** user যা দেখেন ও ব্যবহার করেন।
2. **AppContext:** app-এর এখনকার memory—tasks, notes, focus, diary, learning ইত্যাদি।
3. **Dexie:** device-এর প্রধান offline database।
4. **Sync queue + encryption:** login করা থাকলে বদলগুলো encrypted করে অন্য device-এর জন্য পাঠানোর ব্যবস্থা।
5. **API backends:** authentication, AI, relay, notification, support/admin ও cloud operation-এর server layer।
6. **Capacitor + Kotlin:** একই web app-কে Android APK বানায় এবং blocker/notification/update-এর মতো native ক্ষমতা দেয়।

কোনো নতুন feature যোগ করার সময় প্রথমে ঠিক করতে হবে সেটি কোন layer-এর: UI, context, local repository, sync/API, database, নাকি Android native layer। এরপর local-first এবং per-user isolation বজায় রাখতে হবে।

---

## সম্পর্কিত নথি

- [ARCHITECTURE.md](ARCHITECTURE.md) — Mermaid diagram-সহ architecture ও end-to-end data-flow reference।
- `APK_DISTRIBUTION_RULES.md` — APK release/signing/distribution-এর বাধ্যতামূলক নিয়ম।
- `PROJECT_RULES.md` — engineering ও app-only distribution rules।
- `.agent/API_CONTRACTS.md` — endpoint-level API reference।
