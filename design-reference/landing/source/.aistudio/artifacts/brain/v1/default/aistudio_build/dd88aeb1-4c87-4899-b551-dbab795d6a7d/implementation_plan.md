# Focentia Landing Page Polish & Mascot Refresh

This plan refines five visual and interactive details across the Focentia landing page: simplifying the FAQ expand state into a clean flat layout, refreshing mascot artwork and layout balance in the AI Tutors and Download sections, removing hover movement from the Android arrow icon, and upgrading the light-mode Windows Border Beam to a continuous smoky slate-blue glow that stays even around both curved pill ends.

## User Review & Critical Decisions

> [!IMPORTANT]
> All three layout and styling choices below were confirmed during clarification and will guide the final implementation alongside every detail from your initial request.

- **Confirmed Decision 1 — Download Section Mascot Placement**: The new white orb mascot will appear to the **left of the download buttons on desktop** and **centered above the buttons on mobile**, while the previous bottom/right blue mascot is removed and the "How to install on Android" block shifts upward to keep vertical spacing balanced.
- **Confirmed Decision 2 — FAQ Separation Style**: Opened FAQ rows will stay completely **clean and borderless** with no boxed background highlight and no divider lines between questions.
- **Confirmed Decision 3 — Light-Mode Border Beam Scope & Palette**: The light-mode Border Beam update applies to the **Windows buttons** (primary Download for Windows button and header Windows button) using a **smoky slate-blue tone** that mirrors the calm atmosphere of the dark theme while staying clearly visible and consistent around both curved pill sides.

---

## 1. Overview & Core Concept

- **What It Does**: Polishes key conversion and information sections on the Focentia landing page so mascots feel cohesive, FAQ answers read cleanly without heavy card chrome, primary download buttons stay visually steady on hover, and the animated Windows border beam maintains smooth luminance in light mode.
- **Target Audience / Persona**: Students and prospective Focentia users browsing on mobile and desktop in either Light or Dark mode to explore study features, read FAQs, and download the app.
- **Key Value**: Removes visual distractions (boxy FAQ highlights, awkward empty gaps from removed mascots, fidgety arrow hover shift, and fading light-mode beam arcs) while spotlighting the new high-resolution mascot illustrations with crisp framing.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Exploring AI Tutors ("Glory and Figi, your AI tutors")**:
   - Visitors scan the feature grid and encounter the full-width AI Tutors panel.
   - Instead of two competing flanking characters, the single blue furry waving mascot sits cleanly on the **left**, paired with clear left-aligned heading and description copy on tablet/desktop (and a balanced centered stack on compact mobile screens).
2. **Converting in the Download Section ("Glory and Figi are waiting")**:
   - Below the section headline and subtitle, the single white orb mascot sits beside the `Download for Android` and `Download for Windows` buttons on desktop (and directly above the buttons on mobile).
   - Because the old lower/right blue character is removed, visitors move smoothly from the buttons straight into the tightened "How to install on Android" instructions with zero dead vertical space.
3. **Interacting with Download CTAs**:
   - Hovering over `Download for Android` (or the header `Android` action) keeps the 45-degree arrow icon completely steady—no diagonal jump or shift—while preserving existing click download feedback.
   - In Light mode, the animated Border Beam on `Download for Windows` (and header `Windows`) glides evenly around both straight edges and both semicircular pill curves in a refined smoky slate-blue glow.
4. **Reading Frequently Asked Questions**:
   - Clicking `+` smoothly rotates the icon to `×` and reveals the answer directly beneath the question text on the untouched page background—no tinted container box, no card border, and no divider lines. Clicking `×` smoothly collapses the answer back out of view.

### Visual Identity & Theme

- **Aesthetic Direction**: Calm, distraction-free student productivity landing page with soft architectural surfaces, generous whitespace, and restrained motion.
- **Color Palette & Mood**: Preserves Focentia's existing dual-theme semantic palette (`--bg`, `--surface`, `--border`, `--text`, `--muted`, `--primary`, `--secondary`, `--primary-soft`). In Light mode, the Windows Border Beam uses smoky cool slate-blue layers (`#223A5E` core, `#3A5C8E` mid-glow, `#4A6C9B` smoky tail) so it reads clearly against the `#F3F6FB` canvas and frosted glass button surface without harsh black bloom artifacts. Dark mode styling remains unchanged.
- **Typography & Hierarchy**: Retains the existing display and body font pairing, heading sizes, and line-heights; FAQ questions stay bold and legible against the flat canvas while revealed answers sit quietly below in `--muted`.
- **Component Styling & Layout**:
  - **Tight Transparent-Canvas Mascot Framing**: Both attached mascot PNGs sit inside vertical 9:16 transparent canvases with substantial empty top/bottom padding. Each mascot will be framed inside a proportioned crop window aligned to its true artwork center so the characters sit naturally at crisp visual scale without invisible empty margins pushing surrounding text or buttons apart.
  - **Asymmetric Feature Harmony**: The AI Tutors feature card transitions from a 3-column symmetrical clamp to an asymmetric 2-zone composition (`[Blue Waving Mascot] — [Heading + Copy]`) matching the visual rhythm of the surrounding feature grid.

### Interactive Feedback & Motion

- **FAQ Accordion**: Smooth 280ms CSS grid-row reveal (`0fr` ↔ `1fr`) paired with a 45° icon rotation (`+` ↔ `×`) and zero background-color flashing. Full `prefers-reduced-motion` support preserved.
- **Android CTA Arrow**: Hover translation disabled (`0px` shift on hover); existing tap scale and download confirmation transition remain intact.
- **Mascot Motion**: Preserves the subtle breathing float and one-time slide-in entrance on the Download section white mascot, respecting `prefers-reduced-motion`.
- **Border Beam**: Continuous 3.1s linear orbit around the pill perimeter with uniform brightness and thickness across both straight edges and left/right arcs in Light mode.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Tight Viewport Framing for Attached Transparent PNGs**
  - *Chosen Approach*: Frame the attached 9:16 transparent mascot PNGs using focused aspect-ratio containers (`aspect-[5/6]` for the blue waving mascot, `aspect-square` for the white orb mascot) with centered `object-cover` focal positioning rather than raw full-canvas scaling.
  - *Why*: Both raw PNGs contain 45%–60% empty transparent vertical space around the character. Uncropped rendering would make the mascots appear tiny while injecting unwanted vertical gaps above and below the artwork.
  - *Alternatives Considered*: Editing/re-saving binary PNG files externally (unnecessary when clean deterministic framing preserves the original attached assets directly).

- **Decision 2 — Full-Perimeter Conic & Bloom Override for Light-Mode Border Beam**
  - *Chosen Approach*: Replace the patchy top/bottom radial-gradient stops and default black light-mode bloom inside the beam stylesheet with a continuous full-perimeter smoky slate-blue stroke base, wider soft mask feathering, and a matching smoky slate-blue bloom layer.
  - *Why*: On wide pill buttons (`~240px × 58px`), angular conic sweeps cross the far left/right semicircular curves much faster than the top/bottom edges. Previously, missing radial fills on the sides plus the library's dark `rgba(0,0,0)` light-mode bloom and low `0.72` opacity caused the beam to pinch and nearly disappear on both curves. A continuous smoky slate-blue base and calibrated feathering keep the glow steady around every degree of the orbit.
  - *Alternatives Considered*: Swapping out the BorderBeam package for a custom SVG stroke animation (rejected to preserve the exact existing dark-mode aesthetic and smooth `border-beam` architecture).

- **Decision 3 — Consistent Hover-Free Android Arrow Across Hero, Download & Header**
  - *Chosen Approach*: Remove the hover translation classes from the 45-degree `ArrowUpRight` icon in both the main platform CTA component and the desktop header Android button.
  - *Why*: Ensures consistent tactile restraint everywhere the Android 45-degree arrow appears.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Diagram

```
┌──────────────────────────────────────────────────────────────────────────┐
│                         Focentia Landing Page                            │
│                    (Theme Context: Light / Dark Mode)                    │
└──────┬──────────────────────┬───────────────────────┬────────────────────┘
       │                      │                       │
       ▼                      ▼                       ▼
┌──────────────┐    ┌───────────────────┐   ┌──────────────────────────────┐
│  Top Navbar  │    │  Middle Feature   │   │       Download Section       │
│  ──────────  │    │  Band (AI Tutors) │   │  ──────────────────────────  │
│ • Android    │    │ • Left: Blue      │   │  Desktop: [White Orb] [CTAs] │
│   (static    │    │   Waving Mascot   │   │  Mobile:  [White Orb]        │
│   45° arrow) │    │   (framed 5:6)    │   │           [CTAs]             │
│ • Windows    │    │ • Right: Title &  │   │  Tightened gap ↓             │
│   (Light     │    │   Tutor Copy      │   │  [How to Install on Android] │
│   Smoky Beam)│    │ • Old 2 mascots   │   └──────────────┬───────────────┘
└──────┬───────┘    │   removed         │                  │
       │            └───────────────────┘                  │
       └──────────────────────┐  ┌─────────────────────────┘
                              ▼  ▼
               ┌────────────────────────────────┐      ┌───────────────────┐
               │    Shared Platform CTA &       │      │   FAQ Accordion   │
               │    Border Beam Styling Engine  │      │   ─────────────   │
               │  ────────────────────────────  │      │ • Transparent bg  │
               │ • Android CTA: static 45° icon │      │   (open & closed) │
               │ • Windows CTA: Smoky Slate-    │      │ • Borderless list │
               │   Blue Light-Mode Beam +       │      │ • Smooth grid-row │
               │   even curved-arc luminance    │      │   reveal + / ×    │
               └────────────────────────────────┘      └───────────────────┘
```

### Data Model & State

- **Theme State**: Consumes the existing site theme context (`light` | `dark`) to dynamically generate the Border Beam CSS rules without duplicating markup.
- **Static Copy & Assets**: All English/Bangla copy stays unchanged in the shared content dictionary. New local workspace assets (`/assets/aistudio/1003597341_1798227289184713_bd2f9917.png` for the AI Tutors card and `/assets/aistudio/523032969_1798227993989785_fe17b65a.png` for the Download section) are rendered directly via Next.js `<Image>` with `referrerPolicy="no-referrer"`.

### Interactive Component & State Mapping

- **FAQ Item Toggle State (`expanded`, `domOpen`)**:
  - Clicking `<summary>` toggles `expanded` and manages timed DOM collapse (`280ms`, instant under `prefers-reduced-motion`).
  - Container background remains strictly `transparent` across both `expanded=false` and `expanded=true`; no box fill or border toggles occur.
- **Download Section Entrance & Responsive Layout (`entered`, `reducedMotion`)**:
  - Single-mascot + buttons flex/grid wrapper adapts cleanly from vertical mobile stack (`White Mascot → Platform Buttons`) to balanced horizontal desktop pairing (`[White Mascot] [Platform Buttons]`), with tightened top margin on the install guide directly below.
- **Android CTA Interaction State (`phase`: `'idle' | 'drop' | 'check'`)**:
  - Idle `ArrowUpRight` icon has zero hover transform classes; click still triggers the APK download and confirmation check phase cleanly.
- **Windows Border Beam Style Generation (`buildBrandBeamCss(isDark)`)**:
  - When `isDark === false`, outputs unified smoky slate-blue CSS rules targeting `[data-beam]::after`, `[data-beam]::before`, and `[data-beam-bloom]` with continuous edge coverage and even light-mode curve visibility across both pill sizes (`sm` in header, `md` in hero/download).
