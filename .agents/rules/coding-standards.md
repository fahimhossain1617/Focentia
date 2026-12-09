---
trigger: model_decision
description: TypeScript coding standards, error handling, and dependency discipline for frontend and backend code.
---

# Coding Standards

1. **Strict TypeScript:** Both `frontend/tsconfig.json` and `backend/tsconfig.json` use `"strict": true`. Avoid introducing new `any` types where concrete interfaces or union types can be used.
2. **Explicit Error Handling:** Handle async/network/DB errors explicitly with meaningful status codes and safe fallback behavior; never swallow errors silently.
3. **Small, Readable Units:** Keep functions focused with shallow nesting and early returns. Avoid duplicating logic across `frontend` and `backend` where shared patterns exist.
4. **Dependency Discipline:** Do not install new npm packages or upgrade existing dependencies unless explicitly requested and justified.
5. **Preserve Documentation:** Keep existing comments and docstrings unrelated to your change intact.
