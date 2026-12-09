---
name: frontend-ui-review
description: >-
  Use this skill when reviewing Next.js/React components, CSS modules, Tailwind
  layouts, responsive behavior, accessibility, or bilingual (Bangla/English) UI
  changes in Focentia.
---

# Frontend & UI Review

Review UI implementations for consistency, responsiveness, accessibility, and adherence to Focentia's design system.

## When to Use
- Inspecting new or modified pages/components under `frontend/src/app/` or `frontend/src/components/`.
- Checking `/download`, `WebAppShell`, or mobile Capacitor WebView layouts.

## Review Checklist
1. **Design Tokens & Visual Consistency:** Uses existing CSS variables (`--color-*`), typography (`GeistSans`, `Instrument Serif`, `Noto Sans Bengali`, `JetBrains Mono`), and spacing without introducing off-brand styles.
2. **Responsive Behavior:** Verified across narrow mobile (`360px`), tablet (`768px`), and desktop (`1280px`) without header collisions, text truncation, or horizontal overflow.
3. **Bilingual Parity (`bn` / `en`):** Both Bangla and English strings fit cleanly and match `release.config.json` / i18n conventions.
4. **Accessibility:** Semantic headings/buttons, keyboard navigation, contrast, `aria-*` attributes where needed, and `prefers-reduced-motion` support.
5. **Component Reuse & Complexity:** Reuses existing UI primitives; avoids unnecessary wrappers or unrequested full-page redesigns.
6. **Capacitor Compatibility:** Native-only features guarded with `Capacitor.isNativePlatform()`.

## Expected Output
Structured findings (Severity, File/Location, Issue, Impact, Recommendation) plus a note on whether live browser/device visual QA was performed or remains `NOT VERIFIED`.
