# Calm & Eye-Soothing DotGrid Particle Motion

This plan softens the background dot-grid particle animation across the middle and lower sections of the Focentia landing page so clicks produce a subtle, slow, eye-soothing ripple without any jarring shake, and disables click shockwaves entirely inside the Frequently Asked Questions section while keeping gentle cursor-following movement intact.

## User Review & Critical Decisions

> [!IMPORTANT]
> Both preferences below were confirmed during clarification and will govern the final update alongside the existing Hero Swarm and layout structure (left untouched).

- **Confirmed Decision 1 — Global Click Ripple Feel**: Across all DotGrid-backed sections (*One app for your whole study day*, *How it works*, *How to install on Android*, and *Permissions*), clicking will trigger a **very soft, slow, and gentle ripple with zero shaking or harsh recoil**.
- **Confirmed Decision 2 — FAQ Section Behavior**: Inside **Frequently Asked Questions (`#faq`)**, clicking `+` or any question row will trigger **zero click shockwave**, while keeping the exact same soft, smooth ambient response when moving the cursor or scrolling.

---

## 1. Overview & Core Concept

- **What It Does**: Replaces the aggressive, bouncy click shockwave in the background dot-grid physics with calm, heavily damped motion, and filters out click/tap shock triggers inside the FAQ area.
- **Target Audience / Persona**: Students reading study features, installation steps, permissions, and FAQs in either Light or Dark mode who want a restful, distraction-free experience.
- **Key Value**: Keeps the interactive personality of the background particles while eliminating visually jarring jolts when clicking links, buttons, or expanding FAQ answers.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Browsing Features & How It Works**:
   - Moving the cursor across *"One app for your whole study day"* and *"How it works"* gently nudges nearby dots with a smooth, calm trail.
   - Clicking anywhere produces a soft, unhurried concentric ripple that expands slowly, stays low in amplitude, and settles back cleanly with no oscillating shake.
2. **Reading Install Steps & Permissions**:
   - Identical calm physics apply across *"How to install on Android"* and *"Why Focentia asks for permission"*, creating one unified, restful rhythm from top to bottom.
3. **Expanding & Collapsing FAQs**:
   - Clicking `+` or a question title expands/collapses the answer with zero dot-grid jolt or blast under the cursor.
   - Gliding the cursor or scrolling gently across the FAQ area keeps the dots subtly alive in the exact same way as normal hovering.

### Visual Identity & Theme

- **Aesthetic Direction**: Calm, quiet, eye-soothing productivity atmosphere—micro-motion stays strictly in the background and never competes with reading or clicks.
- **Color Palette & Mood**: Keeps existing Light (`#C4D2E6` base / `#3A67B0` active) and Dark (`#1F2937` base / `#8AAEE0` active) colors unchanged; lowers glow intensity and dot swelling slightly so ripples whisper instead of flash.
- **Typography & Layout**: Zero changes to typography, spacing, section layout, or the Hero/Download `SwarmCursor` animations.

### Interactive Feedback & Motion

- **Soft Damped Ripple Tuning** (replacing the harsh defaults):
  - **Click shock strength**: Reduced dramatically (`3` → `0.65`) for a gentle, delicate displacement.
  - **Click shock travel speed**: Slowed from abrupt (`650 px/s`) to calm and readable (`240 px/s`) via a configurable speed parameter.
  - **Shock radius**: Tightened (`320px` → `220px`) so clicks stay local instead of splashing across the viewport.
  - **Shaking / bounce**: Heavily damped (`0.6` → `0.15`) so dots glide out once and settle back smoothly without vibrating.
  - **Return duration & coupling**: Slightly lengthened settle (`0.8s` → `1.15s`) with softer neighbor coupling (`0.4` → `0.18`).
  - **Hover swell, stretch & glow**: Softened (`swell: 0.35`, `stretch: 0.2`, `glow: 0.25`, `strength: 0.75`) so movement stays fluid and easy on the eyes.
- **Reduced Motion**: Existing `prefers-reduced-motion` safeguards remain fully active.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Configurable Shock Speed & Target Exclusion in DotGrid**
  - *Chosen Approach*: Extend the shared `DotGrid` engine with two optional props: a calm shockwave travel speed (`shockSpeed`) and a DOM selector exclusion (`ignoreClickSelector`) applied to both mouse `pointerdown` and touch tap (`touchend`) shock triggers.
  - *Why*: Eliminates the root cause cleanly—global window listeners previously fired intense 650 px/s shockwaves even on FAQ clicks—without tearing apart the seamless continuous background canvas behind Install, Permissions, and FAQ.
  - *Alternatives Considered*: Removing `DotGrid` entirely behind `#faq` (rejected because it would break the continuous background particles and drop smooth cursor hover movement that the user explicitly asked to keep).

- **Decision 2 — Shared Calm Physics Preset**
  - *Chosen Approach*: Apply the exact same tuned soothing parameters to both the middle band (*One app for your whole study day* & *How it works*) and the lower band (*How to install*, *Permissions*, & *FAQ*).
  - *Why*: Prevents jarring differences in feel as visitors scroll down the page and keeps maintenance centralized.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Diagram

```
┌──────────────────────────────────────────────────────────────────────┐
│                       Focentia Landing Page                          │
└────────┬──────────────────────────────┬──────────────────────────────┘
         │                              │
         ▼                              ▼
┌─────────────────────┐      ┌─────────────────────────────────────────┐
│  Middle Feature &   │      │        Lower Particle Band              │
│  How It Works Band  │      │  • How to install on Android            │
│  (DotGrid: Calm     │      │  • Permissions                          │
│   Click Ripple)     │      │  • FAQ (#faq — Click Shock Ignored,     │
│                     │      │    Smooth Cursor Movement Preserved)    │
└────────┬────────────┘      └────────────────────┬────────────────────┘
         │                                        │
         └───────────────────┬────────────────────┘
                             ▼
            ┌────────────────────────────────────┐
            │     Shared DotGrid WebGL Engine    │
            │  ────────────────────────────────  │
            │ • Configurable slow shockSpeed     │
            │ • Soft overdamped physics preset   │
            │ • ignoreClickSelector filter on    │
            │   both pointerdown & touch taps    │
            │ • Full ambient hover / scroll      │
            │   tracking unchanged               │
            └────────────────────────────────────┘
```

### Data Model & State

- **Engine Settings**: All new tuning knobs (`shockSpeed`, `ignoreClickSelector`) live cleanly inside the existing `settingsRef` inside `DotGrid`, ensuring zero React re-renders during pointer moves or clicks.
- **Touch Target Tracking**: Stores the originating DOM target on `touchstart` so touch taps inside `#faq` follow the exact same exclusion rule as mouse clicks.

### Interactive Component & State Mapping

- **Click / Tap Outside `#faq`**: Fires a gentle, slow (`240 px/s`), low-amplitude (`0.65`), overdamped (`bounce: 0.15`) ripple that glides smoothly and settles cleanly with no shaking.
- **Click / Tap Inside `#faq`**: `ignoreClickSelector="#faq"` intercepts the shock trigger on both `pointerdown` and `touchend`; FAQ expand/collapse runs calmly with zero particle jolt.
- **Cursor Move / Scroll Anywhere (Including `#faq`)**: Smooth ambient proximity drift continues seamlessly across every DotGrid-backed section.
