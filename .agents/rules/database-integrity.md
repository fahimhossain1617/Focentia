---
trigger: glob
globs: "{supabase/migrations/**/*.sql,frontend/src/lib/server/**/*.ts,backend/src/services/db.ts,frontend/src/services/localDbService.ts}"
description: Database safety, immutable Supabase migrations, parameterized SQL, and IndexedDB integrity rules.
---

# Database & Data Integrity Rules

1. **Immutable Migrations:** Existing migrations in `supabase/migrations/` (`001`–`024`) are permanent and immutable. Never edit, delete, or reorder historical migrations.
2. **Schema Changes Require Approval:** Never create or run new migrations unless explicitly requested by the owner. New changes must use the next sequential number (e.g. `025_<name>.sql`).
3. **Parameterized Queries & Isolation:** Always use parameterized SQL (`$1`, `$2`, ...) via `pg.Pool` and scope user tables with `WHERE user_id = $1`.
4. **Local-First IndexedDB Integrity:** Preserve `focusforge_local_v3` store schemas and per-user isolation keys in `localDbService.ts` and `syncService.ts`.
5. **No Destructive Operations:** Never run `DROP`, `TRUNCATE`, or unscoped `DELETE` commands.
