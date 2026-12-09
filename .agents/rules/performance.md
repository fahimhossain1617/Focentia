---
trigger: model_decision
description: Performance guidelines for React rendering, API request deduplication, SQL queries, and Capacitor/Next.js bundle size.
---

# Performance & Optimization Rules

1. **Measure First:** Identify the actual bottleneck before optimizing; avoid premature micro-optimizations.
2. **React & Context Efficiency:** Avoid unnecessary re-renders in `AppContext` consumers, stabilize callbacks/memos where needed, and avoid heavy work on the main thread during frame-0 launch.
3. **Network & Sync Discipline:** Avoid duplicate API calls, respect `apiClient.ts` timeouts/failover, and batch IndexedDB/sync queue operations cleanly.
4. **Bundle & APK Size:** Keep `downloads/` and `splash-frames/` excluded from Capacitor static exports and `bundle.zip` OTA packages. Monitor `next build` route sizes when adding client libraries.
