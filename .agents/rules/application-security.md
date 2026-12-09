---
trigger: always_on
description: Mandatory security boundaries for secrets, keystores, authentication, user data isolation, and input validation.
---

# Application Security Rules

1. **Protect Secrets & Keystores:**
   - Never expose, log, or commit `.env*` values, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `SMTP_PASS`, `*.jks`, `*.keystore`, or `keystore.properties`.
   - Never bundle server-only secrets into `NEXT_PUBLIC_*` or Capacitor static `out/` assets.
2. **Enforce Auth & Data Isolation:**
   - Never trust client-supplied `user_id` without validating the Supabase JWT (`supabase.auth.getUser(token)`) on authenticated routes.
   - All user-scoped SQL queries must enforce `WHERE user_id = $1`.
   - Preserve Guest-to-Authenticated one-way migration and multi-account memory/key wiping on account switch.
3. **Validate Untrusted Inputs:**
   - Validate request bodies, query params, file sizes/types, and AI tool actions (`aiActionValidator.ts`) server-side. Client-side validation alone is never sufficient.
4. **Android Release Safety:**
   - Obey `APK_DISTRIBUTION_RULES.md`: never add unapproved risky permissions or ship debug-signed APKs.
5. **Honest Security Posture:** Never claim an application or endpoint is "100% secure."
