# COLOR_SYSTEM.md — Focentia Permanent Color Standard

**Status:** Mandatory Permanent Standard (Must be read before ANY UI work)
**Single Color Family:** Navy and Blue only (flat solid colors, zero gradients anywhere)
**Authoritative Definitions:**
- **Web & Capacitor CSS:** [`frontend/src/app/globals.css`](frontend/src/app/globals.css)
- **Native Android (Light):** [`frontend/android/app/src/main/res/values/colors.xml`](frontend/android/app/src/main/res/values/colors.xml)
- **Native Android (Dark):** [`frontend/android/app/src/main/res/values-night/colors.xml`](frontend/android/app/src/main/res/values-night/colors.xml)

---

## 1. General Rules
1. **All future features and updates must use these tokens.** Never introduce a new hard-coded hex/rgb/hsl/Tailwind accent color in any UI component, stylesheet, SVG, canvas, or Android view.
2. **No new hard-coded colors.** Reference the CSS variables (`var(--background)`, `var(--surface)`, etc.) in web code and `@color/ff_*` or `NotchTheme` tokens in Android native code.
3. **No gradients anywhere.** Flat solid colors only across buttons, cards, badges, tabs, progress bars, chart lines, backgrounds, illustrations, orbs, overlays, landing pages, and `/download`.
4. **No new color family without explicit owner approval.** Only the approved navy and blue family is allowed for UI chrome and accents. No green or purple as theme colors.
5. **Strict theme separation.** Light and Dark are completely separate palettes. Never reuse or fall back to a value from the other theme.
6. **Dark mode text/icon contrast rule.** In Dark mode, NEVER use `--primary` (`#3A67B0`) as text or small icon color on a dark surface (`--background` or `--surface`) because it is hard to read. Always use `--secondary-ink` (`#8AAEE0`) there.
7. **Status colors (`success`, `warning`, `danger`):** Use strictly to convey meaning (habit level, verification/success state, warning, error, delete). Never use status colors as decoration.

---

## 2. Official Palettes

### Light Palette
| Token | Hex | Android Resource | Usage |
|---|---|---|---|
| `--background` | `#F3F6FB` | `@color/ff_background` | Page background |
| `--surface` | `#FFFFFF` | `@color/ff_surface` | Cards, sheets, dialogs, menus, popovers, inputs |
| `--surface-muted` | `#F7FAFE` | `@color/ff_surface_muted` | Recessed/nested panels, muted table headers |
| `--border` | `#DCE5F0` | `@color/ff_border` | 1px borders, dividers, off-state toggle track |
| `--text` | `#111827` | `@color/ff_text` | Primary text and normal icons |
| `--text-muted` | `#52627A` | `@color/ff_text_muted` | Secondary text, placeholders, muted icons |
| `--primary` | `#223A5E` | `@color/ff_primary` | Main action buttons, active chips/segments, active toggles, selected calendar date, `+` button |
| `--primary-hover` | `#2E4E7B` | `@color/ff_primary_hover` | Hover state for `--primary` |
| `--on-primary` | `#FFFFFF` | `@color/ff_on_primary` | Text/icons rendered on `--primary` |
| `--primary-soft` | `#D2E0F2` | `@color/ff_primary_soft` | Segmented switch track, bottom nav bar, calendar days/months with events |
| `--secondary` | `#4A6C9B` | `@color/ff_secondary` | Focus badge, Social Time fills, completed task blocks, progress fill, graph line, checkmarks, focused input border, spinner arc |
| `--secondary-hover` | `#3F5E89` | `@color/ff_secondary_hover` | Hover state for `--secondary` |
| `--secondary-ink` | `#4A6C9B` | `@color/ff_secondary_ink` | Text links ("Show all", "Manage") and small accent icons/text |
| `--on-secondary` | `#FFFFFF` | `@color/ff_on_secondary` | Text/icons rendered on `--secondary` |
| `--secondary-soft` | `#E5EDF8` | `@color/ff_secondary_soft` | Progress bar track, empty data areas, icon box backgrounds, spinner track |
| `--success` | `#2E9B73` | `@color/ff_success` | Semantic success / low habit risk only |
| `--warning` | `#D99A32` | `@color/ff_warning` | Semantic warning / moderate habit risk only |
| `--danger` | `#D95C68` | `@color/ff_danger` | Semantic error / destructive actions / high habit risk only |

### Dark Palette
| Token | Hex | Android Resource | Usage |
|---|---|---|---|
| `--background` | `#0A0E1A` | `@color/ff_background` | Page background |
| `--surface` | `#111827` | `@color/ff_surface` | Cards, sheets, dialogs, menus, popovers, inputs |
| `--surface-muted` | `#0F1729` | `@color/ff_surface_muted` | Recessed/nested panels, muted table headers |
| `--border` | `#1F2937` | `@color/ff_border` | 1px borders, dividers, off-state toggle track |
| `--text` | `#F5F7FA` | `@color/ff_text` | Primary text and normal icons |
| `--text-muted` | `#94A3B8` | `@color/ff_text_muted` | Secondary text, placeholders, muted icons |
| `--primary` | `#3A67B0` | `@color/ff_primary` | Main action buttons, active chips/segments, active toggles, selected calendar date, `+` button |
| `--primary-hover` | `#335C9E` | `@color/ff_primary_hover` | Hover state for `--primary` |
| `--on-primary` | `#FFFFFF` | `@color/ff_on_primary` | Text/icons rendered on `--primary` |
| `--primary-soft` | `#1B2A44` | `@color/ff_primary_soft` | Segmented switch track, bottom nav bar, calendar days/months with events |
| `--secondary` | `#8AAEE0` | `@color/ff_secondary` | Focus badge, Social Time fills, completed task blocks, progress fill, graph line, checkmarks, focused input border, spinner arc |
| `--secondary-hover` | `#A3C0E8` | `@color/ff_secondary_hover` | Hover state for `--secondary` |
| `--secondary-ink` | `#8AAEE0` | `@color/ff_secondary_ink` | Text links ("Show all", "Manage") and small accent icons/text (required on dark surfaces instead of `--primary`) |
| `--on-secondary` | `#0F1A2E` | `@color/ff_on_secondary` | Text/icons rendered on `--secondary` |
| `--secondary-soft` | `#1E2A3F` | `@color/ff_secondary_soft` | Progress bar track, empty data areas, icon box backgrounds, spinner track |
| `--success` | `#22C55E` | `@color/ff_success` | Semantic success / low habit risk only |
| `--warning` | `#F59E0B` | `@color/ff_warning` | Semantic warning / moderate habit risk only |
| `--danger` | `#EF4444` | `@color/ff_danger` | Semantic error / destructive actions / high habit risk only |

---

## 3. Exact Component Mapping (Both Themes)
1. **Page background:** `--background`
2. **Cards, sheets, dialogs, menus, popovers:** `--surface` with a `1px` `--border`
3. **Main buttons** (`+ New Note`, `+ New Diary`, `+ New PDF`, `+ New Event`, `Save`, `Confirm`, `Start`): `--primary` fill, `--on-primary` text
4. **Category chips:** Selected (e.g., `"All"`) = `--primary` fill, `--on-primary` text; Unselected (e.g., `"Study"`) = `--surface` fill, `--border`, `--text`
5. **Segmented switches** (`Monthly/Yearly`, `Today/Weekly/Monthly`, etc.): track `--primary-soft`; selected segment `--primary` with `--on-primary`; unselected segment `transparent` with `--text`
6. **Focus badge, Social Time circle fills, completed task blocks, progress bar fill, graph line, check marks:** `--secondary`; text/icons on a `--secondary` fill = `--on-secondary`
7. **Progress bar track and empty data areas:** `--secondary-soft`
8. **Text links** (`"Show all"`, `"Manage"`): `--secondary-ink`
9. **Bottom navigation:** bar `--primary-soft`; active item is a `--surface` pill with `--text`; inactive items `--text`
10. **Round `"+"` button:** `--primary` fill, `--on-primary` icon in both themes
11. **Icons & Icon boxes:** normal icons = `--text` or `--text-muted`; icon boxes = `--secondary-soft` with `--secondary-ink` icon
12. **Inputs and search:** `--surface`, `--border`, `--text`; placeholder `--text-muted`; focus border `--secondary`; keep only one box
13. **Calendar:** selected date `--primary` with `--on-primary`; days or months with events `--primary-soft` with `--text`
14. **Toggles:** on = `--primary`; off = `--border`
15. **Loading spinner:** ring track `--secondary-soft`, moving arc `--secondary`

---

## 4. Permitted Exceptions (Do Not Flag as Violations)
- **User-chosen content colors:** note editor color/highlight swatches (`BlockEditor.tsx`), physical diary cover themes (`diaryThemes.ts`), and fullscreen PDF highlighter/pen ink swatches (`FullscreenPageReader.tsx`).
- **A4 printable / PDF paper sheets:** clean white paper (`#FFFFFF`) and dark print ink (`#111827`) for physical readability (`printDocumentBuilder.ts`, `typedPageRenderer.ts`, `TypedPageSheet.tsx`, `StudyPdfHelper.kt`, `StudyPrintHelper.kt`).
- **Official third-party brand logos:** e.g. multi-color Google sign-in icon (`AuthIcons.tsx`).
- **Meaningful semantic status indicators:** `--success`, `--warning`, `--danger` strictly for status/risk/error/destructive meaning.
