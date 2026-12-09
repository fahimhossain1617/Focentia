---
name: database-api-review
description: >-
  Use this skill when reviewing PostgreSQL queries, Supabase migrations,
  IndexedDB/Dexie stores, E2EE sync payloads, or REST/WebSocket API endpoints in
  frontend/src/app/api or backend/src.
---

# Database & API Review

Review data access patterns, API contracts, authorization boundaries, and migration safety.

## When to Use
- Adding or modifying endpoints in `frontend/src/app/api/[...path]/route.ts`, dedicated Next.js routes, or `backend/src/routes/`.
- Reviewing `pg.Pool` SQL queries, `supabase/migrations/`, or `localDbService.ts`.

## Review Checklist
1. **API Contract & Validation:**
   - Matches `.agent/API_CONTRACTS.md` (status codes, JSON structure, error format).
   - Strict server-side validation of types, lengths, and upload limits.
   - Consistent behavior between Next.js catch-all route and Express companion routes where shared.
2. **Auth & User Isolation:**
   - Token verified via `supabase.auth.getUser(token)`.
   - Every user-owned query includes `WHERE user_id = $1` with parameterized placeholders (`$1`, `$2`).
   - Supervisor endpoints gated by `user_roles` RBAC and blocked from personal tables.
3. **Query Efficiency & Pagination:**
   - Avoids N+1 queries, unbounded `SELECT *`, or missing limits/pagination on list endpoints.
4. **Migration & Local-First Safety:**
   - Historical migrations (`001`–`024`) untouched.
   - New schema changes use sequential `025_*.sql` only when explicitly approved.
   - Dexie `focusforge_local_v3` stores and `sync_queue` E2EE payloads remain backwards-compatible.

## Safety Restrictions
- **Never apply destructive migrations (`DROP`, `TRUNCATE`) or alter historical migrations.**
