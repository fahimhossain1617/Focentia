---
trigger: glob
globs: "{backend/src/**/*.ts,frontend/src/app/api/**/*.ts}"
description: Backend and API route standards for Next.js Route Handlers and Express 5 endpoints.
---

# Backend & API Standards

1. **Dual-Backend Awareness:** Check whether an endpoint lives in `frontend/src/app/api/[...path]/route.ts`, a dedicated Next.js route (e.g. `api/transcribe/route.ts`), and/or `backend/src/routes/`. Keep shared contracts consistent.
2. **Input Validation & Auth:** Validate all payloads, enforce size limits (e.g., 4 MB max for audio uploads), and verify JWT/RBAC (`user_roles` for `/api/supervisor/*`) before data access.
3. **Rate Limiting & Safe Errors:** Apply rate limiting on public/AI/auth endpoints and return structured JSON errors without leaking stack traces, SQL, or internal keys.
4. **CORS & Headers:** Preserve Capacitor-compatible CORS headers (`https://localhost`, `capacitor://localhost`, Vercel origins) and `Cache-Control: no-store` on sensitive/manifest responses.
5. **Follow `.agent/API_CONTRACTS.md`:** Check existing contracts before changing request/response shapes.
