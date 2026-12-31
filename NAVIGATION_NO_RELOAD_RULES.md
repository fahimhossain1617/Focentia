# NAVIGATION_NO_RELOAD_RULES.md — Permanent In-App Navigation & No-Reload Rules

**Status:** Mandatory Permanent Rulebook (Read before EVERY future change)  
**Scope:** All screens, modals, bottom sheets, drawers, menus, onboarding/auth flows, and Android/Capacitor back handling in Focentia.

---

## 1. Real Root Causes Found (Evidence)

1. **Next.js App Router `__NA` State Stripping (`window.location.reload()` on `popstate`):**
   - Next.js `16.5.1` (`frontend/node_modules/next/dist/client/components/app-router.js:67-70`) inspects `event.state` on every `popstate` event: if `state` is non-null and `!state.__NA`, Next.js executes `window.location.reload()`.
   - Previously, `AppContext.tsx` (`replaceState({ page: initialPage })` and `pushState({ page })`), `OnboardingFlow.tsx` (`pushState({ focentiaSavedAccountsSheet: true })`), `SettingsPage.tsx` (`pushState({ page: "settings", subView: "settings-detail", ... })` and `replaceState`), `NotchSyncController.tsx`, and `RootRouteGate.tsx` wrote `window.history.state` without preserving `__NA: true` and `__PRIVATE_NEXTJS_INTERNALS_TREE`.
   - Every `window.history.back()` (closing Saved Accounts, closing the `+` menu, closing modals/sheets, or pressing Android Back) triggered `popstate` on a non-`__NA` state -> full WebView `window.location.reload()`. On uncompleted onboarding, reloading reset the user to the first onboarding screen (`start`).

2. **Async `window.history.back()` Race & Orphaned Subview Entries:**
   - Closing an overlay manually (`remove(token)`) called `window.history.back()` asynchronously, which could execute *after* a rapid `navigateTo(nextPage)` `pushState`, popping the newly opened screen back to the previous screen.
   - Navigating while an overlay/menu (like `+` menu) was open left orphaned subview entries in `window.history`.

3. **Stale Async Loads & Background Hydration Overwriting `activePage`:**
   - `AppContext.tsx` `loadUserData` captured `initialActivePage` before `await Promise.all(...)` and wrote it back into state on completion, overwriting `activePage` if the user had already switched tabs.
   - Async loaders in `LearningHubPage.tsx` and `PdfHubPage.tsx` lacked monotonic request-generation checks to ignore stale responses after fast switches.

---

## 2. Mandatory Rules for Every Future Update

1. **Use ONLY the shared navigation & back-stack manager (`backNavigationStack` / `useSubViewBack` / `AppContext.navigateTo`):**
   - Never call raw `window.history.pushState`, `window.history.replaceState`, or `window.history.back()` in components, pages, or feature controllers.
   - Every history mutation in `backNavigationStack` must preserve Next.js `__NA: true` and `__PRIVATE_NEXTJS_INTERNALS_TREE` (and never push a non-`__NA` state object).

2. **Never use `window.location` or `window.location.reload()` for in-app navigation:**
   - Never use `window.location.href`, `window.location.replace`, `window.location.assign`, `window.location.reload()`, or `<a href>` for switching screens, closing sheets, or recovering from normal UI state.
   - `window.location.reload()` is reserved strictly for fatal unrecoverable chunk/error boundaries or explicit user-triggered web OTA restarts.

3. **Closing an overlay NEVER changes the route or reloads the app:**
   - Closing a sheet, dialog, popup, drawer, or the `+` menu only closes that top-most overlay (`LIFO`).
   - Back closes the top-most overlay first, then steps back one screen, and exits the app ONLY from Home (`today`).

4. **Outdated loads NEVER navigate or overwrite state ("Last Tap Wins"):**
   - Every async feature load, auth transition, or timer must check a monotonic generation/navigation token (`backNavigationStack.beginNavigation` / `isCurrentNavigation` or local `genRef`) before calling `setState` or navigating.
   - Background sync/hydration (`loadUserData`) must never overwrite the user's current `activePage`.

5. **No screen loads twice:**
   - Do not duplicate mount fetches or reset `activePage` on background auth/sync events. Keep visited primary tabs mounted and restore scroll position, typed text, and onboarding step across minimize/resume (never storing passwords or OTP codes).

6. **Mandatory Pre-Release Test List:**
   Every new screen, sheet, popup, or navigation change MUST be tested on all of the following before release:
   - Open and close unused (tap outside, X button, swipe, hardware Back) -> zero reload, zero route change.
   - Switch away quickly to another feature -> no double-load, no jump back.
   - Tap two features fast -> last tap wins; older load never overwrites or redirects.
   - Press Android Back -> closes top overlay -> goes back one screen -> exits only from Home.
   - Minimize app and return -> preserves screen, onboarding step, typed text, scroll position, and tab.
   - Test on slow network and offline.
