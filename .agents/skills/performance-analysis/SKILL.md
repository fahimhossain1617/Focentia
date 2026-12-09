---
name: performance-analysis
description: >-
  Use this skill when investigating slow renders, duplicate network requests,
  heavy Next.js/Capacitor bundles, large OTA zips, or inefficient database
  queries in Focentia.
---

# Performance Analysis

Identify real bottlenecks using evidence before recommending targeted optimizations.

## When to Use
- Investigating UI lag, excessive re-renders, slow page hydration, large APK/bundle sizes, or slow API/SQL responses.

## Workflow
1. **Define the Bottleneck:** Specify the slow path (e.g., Frame-0 launch, `AppContext` hydration, `/api/[...path]` query, or `next build` chunk size).
2. **Inspect & Measure:**
   - **Frontend Rendering:** Check `AppContext` / `AuthContext` memoization, `useEffect` dependency loops, and heavy client-only imports.
   - **Network & Sync:** Check for duplicate fetches in `apiClient.ts`, unbatched `syncService` calls, or missing AbortControllers.
   - **Bundle & APK:** Inspect `next build` route output and verify `downloads/` and `splash-frames/` are excluded from Capacitor `out/` and `bundle.zip`.
   - **Database:** Inspect `pg.Pool` query patterns, missing indexes, or unpaginated reads.
3. **Recommend Targeted Improvements:** Propose measurable changes with minimal risk to correctness.

## Safety Restrictions
- **Measure first:** Do not apply speculative micro-optimizations or claim performance gains without before/after evidence.
