# Focentia Hero Wave, Button Iconography & Touch Parity Plan

This plan refines Focentia's hero particle wave to match the fluid, multi-color ribbon motion of the reference video across both Dark and Light themes, cleans up button iconography across the Navbar, Hero, and Download sections, and brings full finger-follow touch parity to all interactive canvas sections on mobile and tablet devices.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> Your confirmed preferences from our quick review are locked in below. Approve this plan whenever you are ready for implementation, or let me know if you want any adjustments before I update the code.

- **Confirmed Decision 1 — Navbar & CTA Button Consistency**: Remove the smartphone and monitor icons from all Android and Windows download buttons across the Hero section, Download section, and desktop Navbar.
- **Confirmed Decision 2 — Diagonal Arrow Placement**: Place a single clean 45-degree diagonal arrow (`↗`) on the **right side after the text** for `Download for Android ↗` (and desktop Navbar `Android ↗`), integrated directly into the button typography without an extraneous circle wrapper. `Download for Windows` (and Navbar `Windows`) stay clean, text-only inside their animated glass beam borders.
- **Confirmed Decision 3 — Light Theme Wave Color Mood**: Give Light Theme its own dedicated, eye-soothing shifting palette cycling smoothly through **calm sapphire blue, soft violet, and ocean teal** tuned specifically for the bright `#F3F6FB` canvas.

---

## 1. Overview & Core Concept

- **What It Does**: Elevates Focentia's visual polish and tactile responsiveness across every screen size—transforming the hero particle field into an organic, color-shifting 3D ribbon wave with gentle continuous presence beneath the buttons, streamlining CTA button iconography, and ensuring every interactive canvas responds to finger drag and scroll on phones and tablets just as smoothly as a mouse on desktop.
- **Target Audience / Persona**: Students and learners visiting Focentia on phones, tablets, and laptops in either Dark or Light mode who expect calm, responsive, distraction-free craftsmanship from first glance down to the footer.
- **Key Value**: Removes the abrupt empty hole beneath the hero buttons, makes Light Mode feel just as refined and alive as Dark Mode, simplifies primary CTA scannability, and unlocks the full interactive character of the landing page on touch devices without ever interfering with native page scrolling.

---

## 2. User Experience & Visual Design

### Key User Flows
1. **Hero Arrival & Theme Toggle (Dark & Light)**: Visitors see a continuous, fluid 3D dotted cloth sweeping organically edge-to-edge across the hero—rising into graceful crests along both sides and dipping softly through the center so faint, gentle particles remain naturally visible behind and below the download buttons without obscuring text. With every undulating movement, colors glide smoothly across a rich, eye-soothing spectrum tailored to the active theme.
2. **Streamlined Download CTAs (Navbar, Hero & Download)**: Visitors scan a crisp hierarchy—`Download for Android ↗` (asymmetric dark-glass droplet CTA with subtle hover/click arrow glide and confirmation check) paired alongside clean text-only `Download for Windows` inside its animated glass beam border, mirrored in the desktop Navbar (`Android ↗` and `Windows`).
3. **Touch-Native Interactive Exploration (Mobile, Tablet & Desktop)**:
   - Dragging a finger or scrolling through *"One app for your whole study day"* smoothly pulls and illuminates the interactive dot grid along the finger's path, while a crisp tap still triggers the radial shockwave pulse.
   - Moving a finger through *"Glory and Figi are waiting"* wakes the floating particle swarm so it gathers, swirls, and flows naturally around the touch point across phones, tablets, and laptops.
   - Swiping across the dotted `FOCENTIA` footer signature swirls and scatters the dots like smoke smoothly on touchscreens just like desktop cursor movement.

### Visual Identity & Theme
- **Aesthetic Direction**: Calm, tactile, studio-crafted productivity brand—fluid organic motion paired with crisp typographic restraint and zero visual clutter.
- **Color Palette & Mood**:
  - *Dark Mode (`--bg: #0A0E1A`)*: Expressive yet eye-soothing multi-hue wave spectrum smoothly drifting with every crest across luminous violet-indigo, Focentia royal/sky blue, serene aqua-teal, soft glacier mist, and gentle orchid accents.
  - *Light Mode (`--bg: #F3F6FB`)*: Dedicated high-clarity Light Theme spectrum smoothly cycling through calm sapphire blue, soft periwinkle-violet, ocean cerulean, and tranquil sea-teal, calibrated with crisp premultiplied alpha so waves read distinctly without looking muddy or washed out.
  - *Surface Discipline*: Preserves the 60-30-10 neutral canvas, structural hairline surfaces, unboxed metadata (`Version · Size · Android 7.0+`), and existing dual-theme CSS variables.
- **Typography & Hierarchy**: Retains the established geometric display/body pairing, balanced two-line hero headline (`Put your phone down / Pick your day up`), single-line `whitespace-nowrap` controls, and tabular numerals on version metadata.
- **Component Styling & Layout**: Preserves the asymmetric droplet geometry on Android CTAs (`30px 9px 30px 30px` on Hero/Download, compact radius on Navbar), BorderBeam glass pill on Windows CTAs, responsive mobile stacking (`Glory → CTAs → Figi`), and `≥ 44px` mobile touch targets.

### Interactive Feedback & Motion
- **Button Micro-Interactions**: Hovering `Download for Android ↗` gently nudges the 45-degree arrow diagonally (`translate(2px, -2px)` within 180ms); clicking transitions smoothly to a confirmation check mark while starting the download.
- **Scroll-Safe Touch Physics**: All touch listeners are strictly passive (`{ passive: true }`), ensuring zero scroll jank or gesture hijacking while delivering continuous velocity-tracked motion.
- **Accessibility**: Full `prefers-reduced-motion` compliance—pausing continuous wave, swarm, and smoke simulations gracefully when reduced motion is preferred.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Continuous Soft Center Presence vs. Hard Cutout**
  - *Chosen Approach*: Replace the zero-opacity lower-middle cutout behind and below the hero buttons with a gentle, naturally feathered softness floor (~18–26% soft-focus particle presence) paired with a lighter center depth haze.
  - *Why*: Eliminates the jarring artificial void visible in the current screenshot while keeping the subtitle, buttons, and version metadata cleanly legible at WCAG AA contrast.
  - *Alternatives Considered*: Leaving the center completely blank (feels cut off and disconnected) or running full-brightness sharp dots behind buttons (hurts text legibility).

- **Decision 2 — Sweeping Reference Ribbon Silhouette & Dual-Theme Color Drift**
  - *Chosen Approach*: Re-sculpt the 3D wave displacement away from rigid circular swirl toward a continuous sweeping cloth ribbon inspired by the reference video—anchored flush beyond both left and right viewport edges—and drive color transitions continuously from both wave elevation and traveling phase across dedicated Dark and Light palettes.
  - *Why*: Produces noticeable, soothing multi-color evolution on every wave motion while guaranteeing zero side-edge gaps on ultrawide, laptop, tablet, and phone screens.
  - *Alternatives Considered*: Reusing dark-mode colors with lowered opacity on light mode (causes dull, muddy appearance on light backgrounds).

- **Decision 3 — Native Passive Touch Tracking & Adaptive Mobile Swarm**
  - *Chosen Approach*: Wire deduplicated passive touch tracking (`touchstart`, `touchmove`, `touchend`, `touchcancel`) directly into the interactive canvases (Hero wave wake, DotGrid, SwarmCursor, and FooterWordmark), distinguish quick taps from scroll-drags so swiping produces smooth follow trails rather than accidental shock bursts, and enable SwarmCursor on mobile/tablet with viewport-scaled particle counts.
  - *Why*: Mobile browsers fire `pointercancel` the instant native vertical scrolling begins, which previously killed pointer-only effects mid-gesture. Passive touch listeners continue streaming smooth finger coordinates during scrolling while keeping 60fps performance on mobile GPUs.
  - *Alternatives Considered*: Using `touch-action: none` to keep `pointermove` alive (rejected because it breaks vertical page scrolling) or keeping SwarmCursor disabled on mobile (misses parity across devices).

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Diagram
```text
┌──────────────────────────────────────────────────────────────────────┐
│                         Focentia Landing App                         │
├──────────────────────────────────────────────────────────────────────┤
│  Navigation Bar                                                      │
│  ├─ Brand Wordmark + Text-Only Nav Links (Desktop / Slide Drawer)    │
│  ├─ Action Controls: [Android ↗] (Asymmetric Glass)  [Windows] (Beam)│
│  └─ Theme Switcher (Dark ⇄ Light Semantic Tokens)                    │
├──────────────────────────────────────────────────────────────────────┤
│  Hero Experience                                                     │
│  ├─ 3D WebGL Ribbon Wave Engine (Adaptive Grid + Dual-Theme Shaders) │
│  │   ├─ Sweeping Asymmetric Cloth Displacement & Edge Overscan       │
│  │   ├─ Continuous Multi-Hue Color Cycle (Dark & Light Palettes)     │
│  │   └─ Soft Center Feather Floor (Natural Presence Below Buttons)   │
│  └─ Foreground Hero Content + Platform CTAs ([Android ↗] [Windows])  │
├──────────────────────────────────────────────────────────────────────┤
│  Interactive Feature & Download Canvas Layer                         │
│  ├─ Study-Day Section ──► Interactive Dot Grid (WebGL2 Spring Mesh)  │
│  ├─ Download Section  ──► Adaptive Swarm Cursor (Mobile/Tablet/Desk) │
│  │                        + Mascots (Glory/Figi) & Platform CTAs     │
│  └─ Footer Signature  ──► Dotted Wordmark Smoke Canvas (2D Physics)  │
└──────────────────────────────────────────────────────────────────────┘
                                 ▲
                                 │ Unified Input Flow (Non-Blocking)
      ┌──────────────────────────┴──────────────────────────┐
      │ Desktop Pointer Events        Passive Touch Events  │
      │ (mouse move / hover / click)  (drag / scroll / tap) │
      └─────────────────────────────────────────────────────┘
```

### Data Model & State
- **Theme State**: Single source of truth (`'light' | 'dark'`) synced across CSS semantic tokens, WebGL uniform `uIsDark` (smoothly damped transition), `BorderBeam` styling, `DotGrid`, `SwarmCursor`, and `FooterWordmark`.
- **CTA Interaction State**: Local button feedback phase (`idle → animating → check → idle`) driving the diagonal arrow glide and download confirmation feedback without changing any product copy.
- **Adaptive Performance State**: Viewport-responsive density presets for both the hero wave mesh and the download section swarm cursor (scaling particle counts smoothly across phone, tablet, and desktop while respecting `prefers-reduced-motion`).

### Interactive Component & State Mapping
- **Hero Wave Engine**: Consumes `theme`, viewport dimensions, and smoothed pointer/touch coordinates; updates GPU uniforms each frame for sweeping wave motion, noticeable multi-color drift, soft lower-center presence, and localized touch/cursor ripples; pauses automatically when scrolled out of view.
- **Platform CTA Controls (Hero, Download, Navbar)**: Render `Download for Android ↗` / `Android ↗` with `ArrowUpRight` (and clean text-only `Download for Windows` / `Windows`), triggering APK download with tactile check-mark confirmation and optional SHA-256 verification popover.
- **Interactive Dot Grid**: Deduplicates touch vs. mouse inputs (`pointerType === 'touch'` routed exclusively through passive touch tracking), feeds continuous finger velocity into the spring-mesh solver during drag/scroll, and restricts radial shockwave pulses to crisp taps (`movement < 12px`).
- **Adaptive Swarm Cursor**: Active across phone, tablet, and desktop (disabled only when `prefers-reduced-motion: reduce`), smoothly switching between idle fade and active finger/cursor attraction with gentle touch-follow persistence during scroll and tap-only pulse feedback.
- **Footer Wordmark Canvas**: Tracks both mouse pointer and passive touch coordinates relative to canvas bounds, injecting swirl and drift velocity into nearby dots so finger movement across the footer produces the same smoke-like dispersion as desktop hover.
