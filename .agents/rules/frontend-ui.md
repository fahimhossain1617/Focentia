---
trigger: glob
globs: "frontend/src/**/*.{ts,tsx,css}"
description: Frontend UI, bilingual (bn/en) support, responsive layout, accessibility, and Capacitor WebView standards.
---

# Frontend & UI Standards

1. **Design System Consistency:** Use existing CSS theme tokens (`--color-*`), typography (`GeistSans`, `Instrument Serif`, `Noto Sans Bengali`, `JetBrains Mono`), and existing component primitives.
2. **No Unrequested Redesigns:** Preserve existing layouts, user flows, and visual hierarchy unless a UI change is explicitly requested.
3. **Bilingual & Responsive:** Support both Bangla (`bn`) and English (`en`) copy cleanly without text overflow on narrow mobile viewports (`360px`+) or desktop (`1280px`+).
4. **Accessibility & Motion:** Maintain semantic HTML, keyboard focusability, contrast, and `prefers-reduced-motion` compliance.
5. **Capacitor & Web Parity:** Ensure components work inside both Next.js SSR/web and `CAPACITOR_BUILD=true` static export (guard native-only plugins via `Capacitor.isNativePlatform()`).
