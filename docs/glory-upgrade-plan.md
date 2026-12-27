# Focentia — Glory AI Upgrade Implementation Plan

**Lead Agent:** Lead  
**Date:** 2026-12-26  
**Scope:** Strictly the attached *Focentia · Glory AI Upgrade* master build brief (Gemini API only, two modes: `Default` and `Max`).  
**Forbidden:** No NVIDIA / Groq / Deepgram / other AI providers in Glory, no git push/release/publish, no billing changes, no `AndroidManifest.xml` / package ID (`com.focentia.app`) / signing key changes, no edits to Diary or unrelated screens.

---

## 1. Codebase Inspection Findings (Reused Assets & Gaps)

| Area | Existing Files Found | Reuse / Action |
|---|---|---|
| Shell & Theme | `frontend/src/components/WebAppShell.tsx`, `frontend/src/app/globals.css` | Reused. Light/Dark navy-blue tokens (`#223A5E` / `#4A6C9B` / `#F3F6FB` Light, `#3A67B0` / `#8AAEE0` / `#0A0E1A` Dark). |
| Glory UI | `frontend/src/components/ai-agent/AIAgentPage.tsx`, `ai-agent.module.css`, `AIRoadmapCard.tsx`, `AIActionCard.tsx`, `InChatBlockerPicker.tsx` | Reused; composer swapped to adapted React Bits `PromptBar` (`models={[]}`, `efforts={['Default','Max']}`). |
| Glory Client & Hooks | `frontend/src/hooks/useAIAgent.ts`, `frontend/src/services/gloryClient.ts`, `frontend/src/lib/ai/gloryChatHistory.ts`, `gloryAttachments.ts`, `gloryToolExecutor.ts`, `aiActionValidator.ts`, `formatCopyText.ts`, `plannerDedupe.ts` | Reused and extended cleanly for `mode: 'default' | 'max'`, `restart`, `sources`, `pdf_offer`, persistent clickable attachment chips. |
| Server AI Router | `frontend/src/lib/server/gloryChatService.ts`, `gloryQuotaService.ts`, `gloryAttachmentService.ts`, `frontend/src/app/api/glory/*` + mirror in `backend/src/` | Replaced internally by single `generate(request)` router in `gloryRouter.ts` (Gemini only). Legacy `aiAgentService.ts`, `aiChatService.ts`, `backend/src/services/aiService.ts` kept untouched for other screens. |
| 3 Speech-to-Text Paths | (1) Active: `POST /api/transcribe` (`voiceTranscriptionService.ts` + `voiceSessionManager.ts` + `useVoiceInput.ts`); (2) Legacy unused: `POST /api/ai/transcribe`; (3) Legacy unused: `WS /api/ai/transcribe-stream` (Deepgram). | Root cause of Bangla conjunct corruption (`সৃজনশীল` → `সেভেন শীল`/`সিজন শীল`): mid-utterance pause-splitting + `gemini-3.5-flash-lite` `MINIMAL` thinking + Groq `whisper-large-v3` fallback. Glory now uses dedicated whole-utterance `useGloryVoice.ts` → `POST /api/glory/transcribe` (`gemini-3.8-flash`, separate `GEMINI_API_KEY`, NFC normalized). Other screens' mic components remain untouched. |
| PDF Section & Notes | `PdfHubPage.tsx`, `studyPagesService.ts` (`pdf_root`), `noteService.ts`, `frontend/src/lib/db.ts` (`focentia_e2ee_db_v1` v5), `localDbService.ts`, `syncService.ts` | Reused directly. Glory PDF generator writes Cover + single pages into `study_notes`/`study_pages` (`pdf_root`) OR attaches PDF blob into `attachments` + `notes`. |
| React Bits PromptBar | `https://reactbits.dev/r/PromptBar-TS-CSS.json` (`PromptBar.tsx` 902 lines + `PromptBar.css` 634 lines) | Verified contains `vec3(0.58, 0.32, 0.9)`, `sparkColor`, `defaultEffort`. Adapted into TS with theme-derived uniforms & Max-only fade-on-typing glow. |
| Installed Packages | `motion`, `@hugeicons/react`, `@hugeicons/core-free-icons`, `prismjs`, `katex`, `remark-math`, `rehype-katex`, `dompurify`, `pdf-lib`, `@google/genai` | Already installed in `frontend/package.json` — zero extra installs needed. |

### Live Gemini Key Grounding Diagnosis (PDF p.3)
- `GLORY_GEMINI_API_KEY` and `GEMINI_API_KEY` are distinct server-only keys.
- `gemini-3.5-flash-lite`: HTTP 200 OK.
- `gemini-3.8-flash`: listed (can spike 503 high demand; requires retry-once + 60s circuit breaker).
- `gemini-4-hydrogen`: listed (needs higher timeout ~60s).
- **Google Search Grounding Result:**
  - `gemini-3.8-flash` + `google_search` → HTTP 429 `RESOURCE_EXHAUSTED` (free tier, no billing).
  - `gemini-2.5-flash-lite` + `google_search` → HTTP 404 `NOT_FOUND` (no longer available to new users).
  - **Case 3 applies on this key.** Router still checks Case 1 → Case 2 → Case 3 dynamically and responds honestly that live web search cannot be checked right now and older memory may be outdated. Billing is NOT enabled.

---

## 2. Sub-Agent Team, Ownership & Order

| Agent | Owns | Must Not Touch |
|---|---|---|
| Lead | Plan, shared types/contracts, integration, final review, `.agent/` updates | — |
| A1 AI Router | `gloryRouter.ts`, `gloryChatService.ts`, `gloryQuotaService.ts`, `gloryAttachmentService.ts`, `api/glory/upload/route.ts` + `backend/src/` mirrors | UI files |
| A2 Composer | `PromptBar.tsx`, `PromptBar.css`, `AttachmentPreviewModal.tsx`, `attachmentStorage.ts` | Router internals |
| A3 Rendering | `GloryMarkdown.tsx`, `GloryWordReveal.tsx`, `GloryCodeBlock.tsx`, `GloryCircuitBlock.tsx`, `GloryDiagramCard.tsx`, `glory-rendering.module.css` | Composer |
| A4 Voice | `api/glory/transcribe/route.ts`, `glorySpeechService.ts` (+ backend mirror + `gloryTranscribeRoutes.ts`), `useGloryVoice.ts`, `GloryDotWave.tsx`, `GloryDotWave.module.css` | Other mic screens' animation |
| A5 Learning Tools | `youtubeValidator.ts`, `gloryAudioAttachment.ts`, `gloryToolExecutor.ts`, `gloryLearningPrompts.ts` | Diary |
| A6 PDF | `gloryPdfGenerator.ts`, `GloryPdfProgressCard.tsx`, `GloryPdfProgressCard.module.css`, `api/glory/pdf-outline/route.ts` | Existing PDF behaviour |
| A7 QA/Security | `scripts/verify_glory_upgrade.ts`, build/typecheck/secret/isolation/responsive audits | Feature code (reports back) |

**Order:** Lead contracts → A1 + A2 (parallel) → A3 + A4 + A5 + A6 (parallel) → Lead integration → A7 QA/Security → Fixes → Memory & Bangla report.

---

## 3. Data Isolation Rules Affected (`FOCENTIA_DATA_ISOLATION_RULES.md`)
- Rules 1, 2, 3, 5, 6, 7, 8, 9, 10:
  - Every new attachment blob/text chip saved in Dexie `attachments` is scoped by verified `userId` or unique device guest ID.
  - Sent message metadata/sources in Dexie `messages` stay user-scoped and E2EE-synced only for signed-in users.
  - Account switch / logout aborts active Glory chat streams AND active Glory voice recordings and wipes in-memory state.
  - Diary content is never read, serialized, searched, or sent to any model.
  - Server logs contain metadata only (model ID, thinking level, token counts, route kind, grounding case) — never message text, transcripts, or keys.

---

## 4. Requirement Checklist (IDs for Final Report)

### Lead & Architecture
- `LEAD-01`: Codebase inspected & existing assets reused (no duplicate features)
- `LEAD-02`: `docs/glory-upgrade-plan.md` written before feature edits
- `LEAD-03`: Shared contracts (`GloryMode`, `GloryAttachmentInput`, `GloryComposerAttachment`, `GloryEvent`, `DiagramSpec`, `PdfJob`) updated in frontend & backend
- `LEAD-04`: Privacy policy free-tier data usage note documented in final report

### A1 — AI Router (Gemini Only)
- `A1-01`: Gemini-only SDK (`@google/genai`); zero NVIDIA/Groq/Deepgram in Glory paths
- `A1-02`: Single `generate(request) → AsyncGenerator<GloryEvent>` function; app never names a model
- `A1-03`: Model IDs in env vars + lazy start-up model list discovery with fallback
- `A1-04`: Deterministic code-rule routing (titles/simple → 3.5-flash-lite, normal/study/image/PDF/actions → 3.8-flash, Max → 4-hydrogen, audio/YouTube → 3.8-flash, current facts → grounded route)
- `A1-05`: Retry once with backoff + 60s circuit breaker per failing model
- `A1-06`: Clean `restart` event before fallback stream so two answers never join
- `A1-07`: Friendly `'back again later'` message when all models limited (no raw error / endless loader)
- `A1-08`: `thinkingLevel` only (no `thinkingBudget`); never `'minimal'` to 3.8 Flash or 4 Hydrogen
- `A1-09`: Server-only `GLORY_GEMINI_API_KEY`; speech key separate `GEMINI_API_KEY`; never `NEXT_PUBLIC_`, never logged
- `A1-10`: Today's date (`Asia/Dhaka`) in every system instruction
- `A1-11`: Google Search grounding route (Case 1 → Case 2 → Case 3 honest fallback; zero hard-coded facts)
- `A1-12`: Honest uncertainty instruction; never invent facts/links/file contents/action results; user language priority

### Modes (A1 + A2)
- `MODE-01`: Only two modes (`Default`, `Max`); zero trace of `Deep` or 3-step slider
- `MODE-02`: App starts in `Default`; `Max` persists per chat; new chat starts in `Default`
- `MODE-03`: Switch changes real server request (`modelId`, `thinkingLevel`, context, method)
- `MODE-04`: Metadata-only logs (`modelId`, `thinkingLevel`, token counts — never message text)
- `MODE-05`: Guest 10,000 tokens/day limit includes `thoughtsTokens` and offers Default when Max cannot run

### A2 — Composer (`PromptBar`)
- `A2-01`: Official React Bits `PromptBar` converted to TypeScript keeping CSS structure
- `A2-02`: `models={[]}`, `efforts={['Default','Max']}`, `defaultEffort='Default'`
- `A2-03`: Light & Dark navy-blue tokens only; shader violet uniforms replaced with theme-derived uniforms (no purple/green)
- `A2-04`: Colour glow only in `Max`; plain composer in `Default`
- `A2-05`: Max glow fades out immediately when user starts typing & fades back when box is empty
- `A2-06`: Structured attachment objects (`id, kind, name, size, mime, thumbnail, blobRef, uploadProgress, error`)
- `A2-07`: Plus menu: Camera, Photos, PDF/Files, Audio, Drive link, YouTube link, Create PDF
- `A2-08`: Send ↔ Stop morph; Stop genuinely aborts request
- `A2-09`: WebGL stops when hidden, respects reduced motion, static CSS glow fallback if WebGL2 missing
- `A2-10`: >500 words pasted/typed becomes `.txt` file chip (full text preserved, zero truncation)
- `A2-11`: Clickable previews (text read-only popup + copy + `×`, PDF viewer with scroll, larger image); `Esc` & Android Back close; sent chips clickable after reload

### A3 — Answer Rendering
- `A3-01`: Word-by-word reveal (`opacity 0→1`, `blur 6px→0`, ~250ms, caret) on all Glory text replies including instant local replies
- `A3-02`: Whitespace-only split (never breaks Bangla conjuncts)
- `A3-03`: Adaptive pacing keeps up with stream; never replays on reopening old chats / re-renders
- `A3-04`: Smooth 180–300ms ease across Glory area; honour reduced motion
- `A3-05`: Framed code blocks (file icon + sensible filename, plain language label, no dropdown, copy icon → tick, exact indentation, PrismJS highlights, internal scroll)
- `A3-06`: KaTeX stacked equations (`katex.min.css` imported; no raw LaTeX)
- `A3-07`: Sanitized SVG circuits in same framed block (no scripts/events/external links; fallback source + note on invalid)
- `A3-08`: Validated JSON React SVG visual maps (`tree`, `converging`, `roadmap`), responsive portrait on phone (`360px`) / wide on desktop, pinch/zoom + fullscreen, memory trick & follow-up offer

### A4 — Voice & Dot-Wave
- `A4-01`: Whole-utterance capture + Gemini-only server transcription (`GEMINI_API_KEY`, `gemini-3.8-flash`), NFC normalized, standard Bangla + English kept in English; 3 speech paths documented
- `A4-02`: Live conjunct test reported for sentence + 8 target words
- `A4-03`: Dotted equaliser wave along composer bottom edge ONLY inside Glory AI, theme blue shades, moves with real mic volume
- `A4-04`: No live typing while speaking; `'Listening…'`, Stop, Cancel; Cancel discards audio; mic released on stop/cancel/page exit

### A5 — Learning Features
- `A5-01`: Single public YouTube video URL validator (rejects playlists) + structured timestamped teaching breakdown + honest error handling
- `A5-02`: Lecture audio upload via Gemini Files API + point-by-point notes + unclear markers + Save as Note/PDF offer
- `A5-03`: Coding tutor progression (`idea → example → line-by-line → mistakes → practice → check`; complete files)
- `A5-04`: App actions via `aiActionValidator` in all sections except Diary; destructive confirmation; no duplicate planner tasks; open-result button
- `A5-05`: Diary content strictly never read or sent

### A6 — PDF Creation
- `A6-01`: Two-button destination prompt (`Notes & Files` / `PDF section`) before saving; saves only where chosen
- `A6-02`: `PDF section` saves cover page + single pages via `studyPagesService` (`pdf_root`); `Notes & Files` attaches real PDF blob + note
- `A6-03`: Browser text shaping + embedded `Noto Sans Bengali` WOFF2 (crisp Bangla conjuncts, math, code, diagrams, A4 portrait / landscape when needed)
- `A6-04`: Real milestone progress card with blurred preview → navy-blue scan line sharpen → pill & thin bar → resolved preview (pill fades); Retry at real % on failure; never 100% before save

### A7 — QA & Security
- `A7-01`: Forced 429/timeout fallback test & no non-Gemini AI provider in new Glory code
- `A7-02`: Default vs Max server metadata logs verified (no message text)
- `A7-03`: 501-word paste chip + popup copy/close + Max glow fades on typing
- `A7-04`: Bangla reveal intact, code copy exact, math stacked, maps fit 360px & desktop
- `A7-05`: Conjunct list results reported; dot-wave only in Glory
- `A7-06`: Current facts (Prime Minister + 2 others) tested & results pasted
- `A7-07`: Real YouTube video + real audio + bad/playlist link tested
- `A7-08`: Both PDF destinations + real progress + Bangla intact in file
- `A7-09`: Zero key leak in client bundle; Diary never sent; per-user isolation verified
- `A7-10`: Typecheck, backend build, frontend build, Light & Dark, Phone (360px) & Laptop (1280px)

---

## 5. Risks & Mitigations
- **Transient HTTP 503 on `gemini-3.8-flash`:** Mitigated by retry-once + 60s circuit breaker + clean fallback to `gemini-3.5-flash-lite` with `restart` event.
- **High latency on `gemini-4-hydrogen`:** Mitigated by 60s attempt timeout and clear status indicator.
- **No billing for Gemini 3.8 Search Grounding:** Mitigated by honest Case 3 fallback (never hallucinating stale facts as current) and transparent note in final report.
- **SVG `foreignObject` font tainting in PDF rasterization:** Mitigated by embedding `NotoSansBengali-Variable.woff2` as inline base64 `@font-face` data URL and verifying rendered PDF canvas output in browser.
- **Capacitor static export compatibility:** All client files use `"use client"` + `resolveApiUrl` + zero `node:*` imports.
