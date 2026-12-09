---
name: security-audit
description: >-
  Use this skill when auditing Focentia frontend, backend, API routes, database
  queries, local storage/E2EE, Android manifest/APK, or deployment configs for
  security vulnerabilities.
---

# Security Audit

Conduct a defensive security review across Focentia's web, API, database, and Android layers.

## When to Use
- Auditing auth, RBAC, API endpoints, E2EE sync, file uploads, or Android permissions.
- Checking for secret leaks before a release or after adding new integrations.

## Audit Checklist
1. **Authentication & Authorization:**
   - JWT validation via `supabase.auth.getUser(token)`; no trusting raw `x-user-id` or body `user_id`.
   - IDOR & Isolation: Every SQL query on user data enforces `WHERE user_id = $1`; Supervisor RBAC (`user_roles`) cannot read personal user tables.
   - Guest/Multi-Account Isolation: Key wiping on account switch (`AuthContext`), one-way guest migration.
2. **Input Validation & Injection:**
   - Parameterized SQL (`$1`, `$2`), no string-interpolated queries.
   - XSS/HTML sanitization (`dompurify`), AI tool validation (`aiActionValidator.ts`), upload size/MIME limits (e.g., 4 MB on `/api/transcribe`).
   - SSRF, CSRF, and rate limiting on auth/AI/public endpoints.
3. **Secrets & Client Bundles:**
   - No server keys (`SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `SMTP_PASS`) in `NEXT_PUBLIC_*`, `frontend/out/`, or APK assets.
   - Keystore files (`*.jks`, `keystore.properties`) excluded from git.
4. **Headers, CORS & Android:**
   - Security headers in `frontend/next.config.ts` (`X-Frame-Options`, `nosniff`, `HSTS`, `Permissions-Policy`), Capacitor CORS origins, and `APK_DISTRIBUTION_RULES.md` Rule 5 permission compliance.
5. **Dependencies & Configs:** Review `package.json` overrides and `.env.example` hygiene.

## Expected Output
Findings classified by severity (`Critical`, `High`, `Medium`, `Low`) with file/line references, impact, and practical remediation.

## Failure Handling & Safety
- **Never claim the application is completely secure.**
- Do NOT run destructive tests, exploit real users, or print secret values.
