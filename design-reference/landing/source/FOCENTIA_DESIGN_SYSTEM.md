# Focentia — Complete Design System, Architecture & Effects Documentation

> **Document Purpose:** An A-to-Z technical and visual blueprint of the **Focentia** landing website (`Focentia: plan, focus and study`). It documents every architecture pattern, library, layout grid, font, CSS token, color shade (Hex/RGB/RGBA with descriptive names), button craft recipe, active image asset, unused-image cleanup record, and a consolidated master guide to the **Navbar** and **all visual/particle/motion effects**.

---

## 1. Project Overview, Tech Stack & Architecture Pattern

### 1.1 Identity & Aesthetic Philosophy
- **Brand:** Focentia (`Focentia: plan, focus and study`)
- **Theme Tone:** *Calm Precision* — airy ice-blue light mode (`#F3F6FB`) paired with deep midnight-navy dark mode (`#0A0E1A`), anchored by soft glassmorphism, restrained slate-blue accents, crisp typography, and subtle interactive particle physics that react naturally to both mouse and touch input.
- **Design Pattern Followed:**
  1. **Layered Spatial Depth (Z-Axis Stack):** Transparent/frosted interactive canvas layers (`WaveField`, `DotGrid`, `SwarmCursor`) always sit at `z-0` with `pointer-events: none`, while readable UI content sits cleanly above at `z-10`, and fixed chrome/overlays sit at `z-50` (`Navbar`) and `z-[60]` (mobile slide-in drawer).
  2. **Restrained Surface Hierarchy:** Static content cards (`.feature-panel`) intentionally have *no* hover lift, *no* hover shadow change, and *no* icon animation, so all visual energy flows into the primary CTAs and background particle fields.
  3. **Banded Canvas Rhythm:** Rather than one heavy full-page shader, the landing page alternates lightweight, purpose-built interactive layers per section:
     - Hero -> 2D Canvas dotted 3D wave hills (`WaveField`)
     - Middle band (`#about` + `#how`) -> Shared WebGL2 spring-coupled `DotGrid`
     - Download band (`#download`) -> WebGL2 fluid-field `SwarmCursor`
     - Lower band (Install + `#permissions` + `#faq`) -> Shared WebGL2 `DotGrid` (`fade={0.4}`)
     - Footer -> Interactive 2D Canvas dot-matrix wordmark (`FooterWordmark`)
  4. **Theme-First CSS Custom Properties:** Every semantic color flips automatically via `.dark` class toggling on `<html>` (`localStorage.theme`), synchronized before first paint via an inline `<script>` in `app/layout.tsx` to avoid theme flash.
  5. **Progressive Motion & Reduced-Motion Compliance:** Every animation (CSS keyframes, View Transitions, Canvas loops, WebGL2 physics, scroll timelines) checks `prefers-reduced-motion: reduce` and falls back to crisp static states.
  6. **Server-First App Router with Leaf Client Components:** Route files (`app/page.tsx`, `app/privacy/page.tsx`, `app/terms/page.tsx`, `app/permissions/page.tsx`) are Server Components; heavy WebGL2 components (`DotGrid`, `SwarmCursor`) are lazily loaded via `next/dynamic(..., { ssr: false })`.
  7. **Centralized Bilingual Content & Pure Testable Logic:** All copy lives as `[English, Bangla]` tuples inside `lib/content.ts` (currently rendering English index `[0]`), site links/versioning live in `lib/siteConfig.ts`, and pure calculations live in `lib/landingLogic.ts` (with tests in `lib/landingLogic.test.ts`).

### 1.2 Tech Stack & Dependencies (`package.json`)

| Package | Version | Role in Design / App |
| :--- | :--- | :--- |
| `next` | `15.4.9` | App Router framework, `next/font/google`, `next/image`, `next/dynamic`, `next/og` |
| `react` / `react-dom` | `19.2.1` | Core UI runtime, `flushSync`, `useSyncExternalStore` |
| `typescript` | `5.9.3` | Strict static typing |
| `tailwindcss` / `@tailwindcss/postcss` | `4.1.11` | Tailwind CSS v4 with `@custom-variant dark (&:where(.dark, .dark *));` |
| `lucide-react` | `0.553.0` | All UI, feature, and permission line icons |
| `motion` | `12.23.24` | Mobile navigation drawer slide-in & backdrop `AnimatePresence` transitions |
| `border-beam` | `1.4.1` | Animated perimeter beam around the **Windows** glass pill button (Navbar & CTAs) |
| `clsx` + `tailwind-merge` | `2.1.1` / `3.3.1` | Class composition helper (`lib/utils.ts` -> `cn()`) |
| `class-variance-authority` | `0.7.1` | Installed variant utility |
| `three` / `@react-three/fiber` / `@types/three` | `0.188.0` / `9.8.2` | Installed 3D packages (live page currently uses custom zero-dependency WebGL2 GLSL ES 3.00 shaders in `DotGrid` & `SwarmCursor`) |
| `@google/genai` | `2.4.0` | Platform dependency (unused in static landing UI) |
| `@hookform/resolvers` | `5.2.1` | Installed form utility |
| `tw-animate-css` | `1.4.0` | Installed dev animation utility |

### 1.3 Clean Project File Structure

```text
/
├── app/
│   ├── globals.css              # Tailwind v4 setup, theme variables, typography, glass & CTA recipes, keyframes
│   ├── layout.tsx               # Root layout, Google Fonts, SEO metadata, JSON-LD, theme-init script, TouchPointerBridge, SiteProvider
│   ├── opengraph-image.tsx      # Dynamic 1200x630 OpenGraph PNG generator using /public/logo-navy.png
│   ├── page.tsx                 # Main landing page assembly
│   ├── permissions/page.tsx     # Dedicated single-column Permissions page
│   ├── privacy/page.tsx         # Privacy Policy page
│   └── terms/page.tsx           # Terms & Conditions page
├── components/
│   ├── Navbar.tsx               # Fixed scroll-hiding header + desktop CTAs + mobile slide-in drawer
│   ├── HeroSection.tsx          # Hero section + WaveField + headline + PlatformButtons
│   ├── MiddleBandSection.tsx    # Shared DotGrid band: About Bento Grid + AI Tutor mascot + How-It-Works scroll timeline
│   ├── DownloadSection.tsx      # SwarmCursor band + Glory mascot + PlatformButtons + exported InstallInstructions
│   ├── DotGridBand.tsx          # Reusable WebGL2 DotGrid wrapper for lower sections
│   ├── PermissionsList.tsx      # Borderless 2-column (or 1-column) Android permissions breakdown
│   ├── QuestionsSection.tsx     # Animated CSS grid-row FAQ accordion
│   ├── Footer.tsx               # 4-column footer + interactive dot-matrix FooterWordmark
│   ├── PlatformButtons.tsx      # Android droplet CTA, Windows BorderBeam glass pill, buildBrandBeamCss, SHA-256 popover
│   ├── LegalDocView.tsx         # Shared layout for /privacy and /terms
│   ├── SiteProvider.tsx         # React context managing light/dark theme & localStorage persistence
│   ├── TouchPointerBridge.tsx   # Passive global touch -> PointerEvent bridge for mobile pointer effects
│   ├── reactbits/
│   │   ├── DotGrid.jsx/.css/.d.ts       # Custom WebGL2 GLSL ES 3.00 spring-coupled dot grid shader
│   │   └── SwarmCursor.jsx/.css/.d.ts   # Custom WebGL2 GLSL ES 3.00 Eulerian fluid-field particle swarm shader
│   └── ui/
│       ├── AnimatedThemeToggler.tsx     # View Transitions API circular reveal theme switch
│       ├── BorderBeam.tsx               # Local SVG dash-based BorderBeam component (standby; live CTAs use npm `border-beam`)
│       ├── FooterWordmark.tsx           # 2D Canvas dot-matrix "FOCENTIA" wordmark with smoke/swirl physics
│       ├── RippleButton.tsx             # Radial ink ripple button wrapper
│       ├── WaveField.tsx                # Hero 2D Canvas dual 3D-style dotted wave terrain
│       └── effects.css                  # CSS for local .beam, .ripple-btn, .theme-toggle & view-transition rules
├── hooks/
│   ├── useHideOnScroll.ts       # Clamped scroll-delta hook driving smooth Navbar hide/reveal
│   └── use-mobile.ts            # Responsive breakpoint helper (<768px)
├── lib/
│   ├── content.ts               # All website copy as [English, Bangla] pairs
│   ├── landingLogic.ts          # Pure logic helpers (theme, magnetic offset, SHA check, timeline progress, logo src)
│   ├── landingLogic.test.ts     # Unit tests for landingLogic
│   ├── siteConfig.ts            # Release URLs, version (1.1.44), APK size (15.23 MB), SHA placeholder, contact email
│   └── utils.ts                 # cn() helper (clsx + tailwind-merge)
├── public/
│   ├── logo-navy.png            # Active Light-mode logo, favicon, Apple touch icon, OG image
│   ├── logo-white.png           # Active Dark-mode logo
│   └── assets/aistudio/
│       ├── 1003597341_1798227289184713_bd2f9917.png   # Active Blue waving mascot (About / AI tutor card)
│       └── 523032969_1798227993989785_fe17b65a.png    # Active White orb mascot "Glory" (Download section)
└── FOCENTIA_DESIGN_SYSTEM.md    # This document
```

---

## 2. Complete Color System & Every Color Shade (A to Z)

### 2.1 Core Light Mode Semantic Palette (`:root` in `app/globals.css`)

| CSS Variable | Hex | RGB | Descriptive Color Name | Where Used |
| :--- | :--- | :--- | :--- | :--- |
| `--bg` | `#F3F6FB` | `rgb(243, 246, 251)` | Ice Mist Blue | Page background, footer, navbar scrolled scrim, OpenGraph canvas, mobile drawer, SHA code box |
| `--surface` | `#FFFFFF` | `rgb(255, 255, 255)` | Pure White | Feature panels, timeline circles, SHA popover, glass base (mixed at 55%) |
| `--border` | `#DCE5F0` | `rgb(220, 229, 240)` | Frost Slate Border | Panel borders, timeline track, mobile drawer/menu borders, theme toggle ring, legal dividers |
| `--text` | `#111827` | `rgb(17, 24, 39)` | Midnight Charcoal | Headings, primary copy, active nav links, Windows button text, OpenGraph title |
| `--muted` | `#52627A` | `rgb(82, 98, 122)` | Cool Slate Grey | Subheadings, descriptions, nav links, footer links, version metadata |
| `--primary` | `#223A5E` | `rgb(34, 58, 94)` | Focentia Deep Navy | Brand anchor, feature icons (light), timeline step numbers, legal mail link, glass shadow base, FooterWordmark ink |
| `--on-primary` | `#FFFFFF` | `rgb(255, 255, 255)` | Pure White | Foreground text/icons on primary dark surfaces |
| `--primary-soft` | `#D2E0F2` | `rgb(210, 224, 242)` | Sky Glacier Tint | Mascot radial glow, Windows button ripple, hover pill tint in mobile drawer |
| `--secondary` | `#4A6C9B` | `rgb(74, 108, 155)` | Steel Harbor Blue | Focus rings, timeline fill progress, FAQ plus icon, permission icons, Android tag, info icon, focus outlines |
| `--on-secondary` | `#FFFFFF` | `rgb(255, 255, 255)` | Pure White | Foreground contrast on secondary |
| `--secondary-soft` | `#E5EDF8` | `rgb(229, 237, 248)` | Cloud Powder Blue | Soft secondary highlight token |

### 2.2 Core Dark Mode Semantic Palette (`.dark` in `app/globals.css`)

| CSS Variable | Hex | RGB | Descriptive Color Name | Where Used |
| :--- | :--- | :--- | :--- | :--- |
| `--bg` | `#0A0E1A` | `rgb(10, 14, 26)` | Obsidian Midnight | Page background, footer, navbar scrolled scrim, mobile drawer, SHA code box |
| `--surface` | `#111827` | `rgb(17, 24, 39)` | Deep Slate Ink | Feature panels, timeline circles, SHA popover, glass base (mixed at 55%) |
| `--border` | `#1F2937` | `rgb(31, 41, 55)` | Charcoal Steel | Panel borders, timeline track, mobile drawer/menu borders, DotGrid/Wordmark faint dots |
| `--text` | `#F5F7FA` | `rgb(245, 247, 250)` | Snow Alabaster | Headings, primary copy, navbar/footer text, Windows CTA text |
| `--muted` | `#94A3B8` | `rgb(148, 163, 184)` | Cool Pewter Grey | Body copy, subtitles, nav/footer links, metadata |
| `--primary` | `#3A67B0` | `rgb(58, 103, 176)` | Cobalt Royal Blue | Brand primary accent, beam strokes, CTA glow |
| `--on-primary` | `#FFFFFF` | `rgb(255, 255, 255)` | Pure White | Contrast text on primary |
| `--primary-soft` | `#1B2A44` | `rgb(27, 42, 68)` | Dusk Navy Tint | Mascot radial glow, subtle hover washes |
| `--secondary` | `#8AAEE0` | `rgb(138, 174, 224)` | Periwinkle Sky | Feature icons (dark), focus rings, active dots, timeline fill, SwarmCursor primary, Android ripple |
| `--on-secondary` | `#0F1A2E` | `rgb(15, 26, 46)` | Deep Abyssal Navy | Contrast text on light secondary |
| `--secondary-soft` | `#1E2A3F` | `rgb(30, 42, 63)` | Twilight Slate | Soft secondary surface tint |

### 2.3 Interactive Canvas & Particle Color Palettes

#### Hero `WaveField` (`components/ui/WaveField.tsx`) — Smoothstep-Interpolated 4-Stop Palettes
| Theme | Stop 1 | Stop 2 | Stop 3 | Stop 4 |
| :--- | :--- | :--- | :--- | :--- |
| **Light** | `#1D4ED8` *(Vivid Royal Blue)* | `#0284C7` *(Cerulean Azure)* | `#4F46E5` *(Indigo Pulse)* | `#0E7490` *(Deep Teal Cyan)* |
| **Dark** | `#60A5FA` *(Luminous Sky Blue)* | `#22D3EE` *(Electric Cyan)* | `#818CF8` *(Soft Periwinkle Indigo)* | `#E0F2FE` *(Ice Halo Blue)* |

#### WebGL2 `DotGrid` (`components/MiddleBandSection.tsx` & `components/DotGridBand.tsx`)
| Theme | `baseColor` | Descriptive Name | `activeColor` | Descriptive Name |
| :--- | :--- | :--- | :--- | :--- |
| **Light** | `#C4D2E6` | Pale Periwinkle Mist | `#3A67B0` | Cobalt Royal Blue |
| **Dark** | `#1F2937` | Charcoal Steel | `#8AAEE0` | Periwinkle Sky |
| *(Component Default)* | `#3a3446` | Dusty Plum Slate *(overridden)* | `#ffffff` | Pure White *(overridden)* |

#### WebGL2 `SwarmCursor` (`components/DownloadSection.tsx`)
| Theme | `color` | Descriptive Name | `accentColor` | Descriptive Name |
| :--- | :--- | :--- | :--- | :--- |
| **Light** | `#4A6C9B` | Steel Harbor Blue | `#3A67B0` | Cobalt Royal Blue |
| **Dark** | `#8AAEE0` | Periwinkle Sky | `#D2E0F2` | Sky Glacier Tint |
| *(Component Fallback)* | `#18181b` | Zinc Black *(lightMode)* | `#ffffff` | Pure White *(darkMode)* |

#### 2D Canvas `FooterWordmark` (`components/ui/FooterWordmark.tsx`)
| Theme | `ink` (Letters) | `faint` (Background Grid) | `hot` (Displaced/Excited Dots) |
| :--- | :--- | :--- | :--- |
| **Light** | `#223A5E` *(Focentia Deep Navy)* | `#C4D2E6` *(Pale Periwinkle Mist)* | `#3A67B0` *(Cobalt Royal Blue)* |
| **Dark** | `#D2E0F2` *(Sky Glacier Tint)* | `#1F2937` *(Charcoal Steel)* | `#8AAEE0` *(Periwinkle Sky)* |

### 2.4 Android Glassmorphic Droplet CTA Shades (`.android-glass-cta` in `app/globals.css`)

**Light Mode Layer Stack (Top to Bottom):**
- Text color: `#FFFFFF` *(Pure White)*
- Base background color: `#13223A` *(Deep Ink Navy)*
- Top specular sheen gradient: `rgba(255, 255, 255, 0.22)` (0%) -> `rgba(255, 255, 255, 0.06)` (28%) -> `rgba(255, 255, 255, 0.0)` (52%)
- Bottom-right Focentia blue glow radial (`68% 82% at 72% 108%`): `rgba(92, 152, 246, 0.90)` *(Electric Cerulean Glow)* -> `rgba(58, 103, 176, 0.46)` *(Cobalt Royal)* -> `transparent`
- Bottom-left soft blue glow radial (`64% 72% at 22% 104%`): `rgba(138, 174, 224, 0.48)` *(Periwinkle Sky)* -> `rgba(58, 103, 176, 0.16)` -> `transparent`
- Body vertical gradient: `rgba(28, 48, 82, 0.88)` *(Twilight Navy)* -> `rgba(16, 30, 54, 0.94)` *(Abyssal Indigo)*
- Border (`1px solid`): `rgba(158, 192, 238, 0.38)` *(Glacier Edge Blue)*
- Shadows:
  - Top inner rim: `inset 0 1.5px 1px rgba(255, 255, 255, 0.42)`
  - Bottom inner bright lip: `inset 0 -1px 0.75px rgba(214, 232, 255, 0.78)` *(Frost Ice Rim)*
  - Bottom inner blue wash: `inset 0 -6px 14px -4px rgba(84, 148, 245, 0.56)` *(Azure Inner Glow)*
  - Outer drop shadow: `0 12px 28px -12px rgba(34, 58, 94, 0.48)` *(Focentia Navy Shadow)*

**Dark Mode Overrides:**
- Base background color: `rgba(11, 17, 30, 0.82)` *(Obsidian Glass Navy)*
- Top sheen: `rgba(255, 255, 255, 0.22)` -> `0.05` (26%) -> `0.0` (50%)
- Bottom-right glow: `rgba(96, 158, 252, 0.88)` -> `rgba(58, 103, 176, 0.42)` -> `transparent`
- Bottom-left glow: `rgba(138, 174, 224, 0.46)` -> `rgba(58, 103, 176, 0.16)` -> `transparent`
- Body gradient: `rgba(22, 31, 48, 0.82)` -> `rgba(10, 15, 28, 0.90)`
- Border: `rgba(156, 190, 236, 0.30)`
- Shadows:
  - Top inner rim: `rgba(255, 255, 255, 0.34)`
  - Bottom inner lip: `rgba(210, 230, 255, 0.74)`
  - Bottom inner blue wash: `rgba(88, 150, 248, 0.54)`
  - Outer drop shadow: `0 12px 30px -10px rgba(42, 86, 162, 0.52)` *(Sapphire Halo)*

**Hover State (Both Modes):**
- `filter: brightness(1.06)`
- Top inner rim: `rgba(255, 255, 255, 0.46)`
- Bottom inner lip: `rgba(226, 240, 255, 0.88)`
- Bottom inner wash: `rgba(96, 158, 252, 0.66)`
- Outer drop shadow: `0 14px 32px -10px rgba(58, 103, 176, 0.58)`

**Click Ripple Color:** `#8AAEE0` *(Periwinkle Sky)*

### 2.5 Windows Glass Pill & `BorderBeam` Shades (`buildBrandBeamCss` in `components/PlatformButtons.tsx`)

**Glass Surface (`.glass-surface` in `app/globals.css`):**
- Background: `color-mix(in srgb, var(--surface) 55%, transparent)`
- Border: `1px solid color-mix(in srgb, var(--border) 80%, transparent)`
- Light shadow: `inset 0 1px 0 color-mix(in srgb, #ffffff 42%, transparent), 0 12px 32px -14px color-mix(in srgb, #223A5E 20%, transparent)`
- Dark shadow: `inset 0 1px 0 color-mix(in srgb, #ffffff 10%, transparent), 0 14px 36px -14px color-mix(in srgb, #000000 58%, transparent)`
- Click ripple color: `#D2E0F2` *(Sky Glacier Tint)*

**BorderBeam — Dark Mode:**
- Radial stroke lights: `rgb(138, 174, 224)` *(Periwinkle Sky)*, `rgb(58, 103, 176)` *(Cobalt Royal)*, `rgb(96, 165, 250)` *(Luminous Sky Blue)*, `rgb(210, 224, 242)` *(Sky Glacier)*, `rgb(74, 108, 155)` *(Steel Harbor)*
- Inner glow radials: same palette at `0.34–0.42` opacity
- Conic traveling highlight: `rgba(210, 224, 242, 0.16)` -> `0.55` -> `rgba(245, 247, 250, 0.82)` *(peak white-blue glint)* -> `rgba(210, 224, 242, 0.55)` -> `rgba(138, 174, 224, 0.18)`

**BorderBeam — Light Mode (Smoky Slate-Blue Full Perimeter):**
- Conic traveling highlight: `rgba(108, 134, 170, 0.24)` -> `rgba(74, 108, 155, 0.62)` -> `rgba(44, 72, 114, 0.92)` -> `rgba(34, 58, 94, 0.98)` *(deepest navy peak)* -> `rgba(58, 92, 142, 0.88)` -> `rgba(86, 118, 162, 0.54)` -> `rgba(124, 148, 182, 0.20)`
- Perimeter base (`135deg`): `rgba(84, 114, 156, 0.52)` -> `rgba(114, 140, 178, 0.42)` -> `rgba(62, 92, 136, 0.54)`
- Arc feather mask: `rgba(255, 255, 255, 0.18)` -> `0.55` -> `white` -> `0.5` -> `0.14`
- Smoky outer bloom (`blur(6px)`): `rgba(104, 134, 176, 0.14)` -> `rgba(74, 108, 155, 0.36)` -> `rgba(46, 76, 120, 0.58)` -> `rgba(74, 108, 155, 0.34)` -> `rgba(104, 134, 176, 0.12)`
- Inner wash (`135deg`, opacity `0.22`): `rgba(84, 114, 156, 0.26)` -> `rgba(138, 174, 224, 0.22)` -> `rgba(58, 92, 142, 0.26)` + `inset 0 0 6px 1px rgba(74, 108, 155, 0.14)`

### 2.6 Miscellaneous Overlay, Shadow & Mascot Shades
- **Mobile Drawer Backdrop:** `bg-black/45` (`rgba(0, 0, 0, 0.45)`) + `backdrop-blur-[3px]`
- **Mobile Drawer Edge Shadow:** `-16px 0 40px -14px rgba(0, 0, 0, 0.4)`
- **SHA-256 Popover Shadow:** `0 18px 40px -14px rgba(10, 14, 26, 0.35)`
- **Mascot Radial Halo (`.mascot-glow`):** `radial-gradient(circle at center, var(--primary-soft) 0%, transparent 70%)`
- **Mascot Contact Shadow (`.mascot-shadow`):** Light `color-mix(in srgb, var(--primary) 22%, transparent)` | Dark `color-mix(in srgb, #000000 55%, transparent)`
- **Scrolled Navbar Scrim:** Light `color-mix(in srgb, #F3F6FB 80%, transparent)` | Dark `color-mix(in srgb, #0A0E1A 80%, transparent)`

### 2.7 Master Hex Color Reference Table (Every Hex in Codebase)

| Hex | Name | Category |
| :--- | :--- | :--- |
| `#000000` | Pure Black | Dark shadows & glass/mascot shadow mixing |
| `#0284C7` | Cerulean Azure | WaveField (Light) |
| `#0A0E1A` | Obsidian Midnight | Dark `--bg` & Navbar scrim |
| `#0E7490` | Deep Teal Cyan | WaveField (Light) |
| `#0F1A2E` | Deep Abyssal Navy | Dark `--on-secondary` |
| `#111827` | Midnight Charcoal / Deep Slate Ink | Light `--text` & Dark `--surface` |
| `#13223A` | Deep Ink Navy | Android CTA base (Light) |
| `#18181b` | Zinc Black | SwarmCursor internal fallback (`lightMode`) |
| `#1B2A44` | Dusk Navy Tint | Dark `--primary-soft` |
| `#1D4ED8` | Vivid Royal Blue | WaveField (Light) |
| `#1E2A3F` | Twilight Slate | Dark `--secondary-soft` |
| `#1F2937` | Charcoal Steel | Dark `--border`, Dark DotGrid/Wordmark faint dots |
| `#223A5E` | Focentia Deep Navy | Light `--primary`, FooterWordmark ink (Light), Glass shadow |
| `#22D3EE` | Electric Cyan | WaveField (Dark) |
| `#3a3446` | Dusty Plum Slate | DotGrid internal default (overridden by props) |
| `#3A67B0` | Cobalt Royal Blue | Dark `--primary`, Light active DotGrid/Wordmark/Swarm accent |
| `#4A6C9B` | Steel Harbor Blue | Light `--secondary`, Light SwarmCursor base, local SVG `.beam-line` |
| `#4F46E5` | Indigo Pulse | WaveField (Light) |
| `#52627A` | Cool Slate Grey | Light `--muted` |
| `#60A5FA` | Luminous Sky Blue | WaveField (Dark) |
| `#818CF8` | Soft Periwinkle Indigo | WaveField (Dark) |
| `#8AAEE0` | Periwinkle Sky | Dark `--secondary`, Dark DotGrid/Swarm/Wordmark hot, Android ripple |
| `#94A3B8` | Cool Pewter Grey | Dark `--muted` |
| `#C4D2E6` | Pale Periwinkle Mist | Light DotGrid base & Light FooterWordmark faint dots |
| `#D2E0F2` | Sky Glacier Tint | Light `--primary-soft`, Dark Swarm accent/Wordmark ink, Windows ripple |
| `#DCE5F0` | Frost Slate Border | Light `--border` |
| `#E0F2FE` | Ice Halo Blue | WaveField (Dark) |
| `#E5EDF8` | Cloud Powder Blue | Light `--secondary-soft` |
| `#F3F6FB` | Ice Mist Blue | Light `--bg`, Navbar scrim, OpenGraph bg |
| `#F5F7FA` | Snow Alabaster | Dark `--text` |
| `#FFFFFF` / `#ffffff` / `#fff` | Pure White | Light `--surface`, `--on-primary`, `--on-secondary`, sheen/mask stops |

---

## 3. Typography, Spacing, Grid & Responsive System

### 3.1 Font Pairing (`app/layout.tsx` via `next/font/google`)
- **Display / Headings (`--font-display`):** `Bricolage Grotesque` — subsets: `latin`, weights: `600`, `700`, `display: swap`.
  - Applied via `--font-heading-active`, `.font-heading`, `.hero-headline`, `.section-title`.
  - Tracking: `-0.03em` | Line-height: `1.02` | `text-wrap: balance`.
- **Body / UI (`--font-body`):** `Instrument Sans` — subsets: `latin`, weights: `400`, `500`, `600`, `display: swap`.
  - Applied via `--font-body-active`, `body { font-size: 17px; line-height: 1.6; }`.
  - Font smoothing: `-webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;`.
- **Monospace:** System `font-mono` used exclusively for SHA-256 verification checksums.

### 3.2 Fluid Type Scale
- **Hero Headline (`.hero-headline`):**
  - Mobile (`<768px`): `clamp(1.75rem, 7.6vw, 2.55rem)` (`font-weight: 700`)
  - Desktop (`>=768px`): `clamp(2.35rem, 6.8vw, 5.5rem)` (`font-weight: 700`)
- **Section Title (`.section-title`):** `clamp(1.85rem, 4vw, 3.2rem)` (`font-weight: 700`)
- **Card / Step Headings:** `18px–22px` (`font-weight: 600`)
- **Body / Subcopy:** `15px–17px` | **Metadata / Badges:** `12px–13.5px` (`tabular-nums` on version/step numbers)

### 3.3 Container, Rhythm & Safe Areas (`app/globals.css`)
- **`.container-main`:** `max-width: 1160px`, centered, horizontal padding `max(20px, env(safe-area-inset-left/right, 0px))`.
- **`.section-space`:** `48px` vertical padding mobile, `72px` desktop, `scroll-margin-top: 90px`.
- **`.section-space-flush-top`:** `0px` top, `48px` bottom mobile / `72px` bottom desktop (used where consecutive sections share the same DotGrid surface).
- **Legal/Single-Column Measure:** `max-width: 720px` centered (`LegalDocView`, `PermissionsList` standalone, `QuestionsSection`).
- **Focused Narrow Measure:** `max-width: 560px` centered (`How it works` timeline, `InstallInstructions`).
- **Viewport Config (`app/layout.tsx`):** `width: 'device-width', initialScale: 1, viewportFit: 'cover'`.
- **Overflow Control:** `overflow-x: clip` on `html`, `body`, `footer`, and DotGrid band wrappers (preserves sticky/fixed behavior without horizontal scrollbars).

### 3.4 Responsive Breakpoints & Tiering
- `<640px` (Mobile): Single-column layouts, smaller `WaveField` top-right patch, `DotGrid` gap `32px` + `dpr: 1`, `SwarmCursor` count `96` / spread `96` / size `2.1` / `dpr: 1`, `44px` minimum header touch targets, hamburger menu + slide-in drawer, stacked CTA buttons.
- `640px–767px` (`sm`): Horizontal CTA row with absolutely positioned version meta below Android button so both pills sit level.
- `768px–1023px` (`md`): Dual-side `WaveField` hills, desktop inline nav + dual CTAs replace mobile drawer, 6-column Bento feature grid activates, 2-column permissions list, `SwarmCursor` count `128` / spread `110`.
- `1024px–1279px` (`lg`): Download section arranges Glory mascot horizontally beside `PlatformButtons`, `SwarmCursor` count `160` / spread `120` / size `2.2`, `FooterWordmark` increases max height up to `270px` & dot gap `9px`.

### 3.5 Features Bento Grid Span Map (`components/MiddleBandSection.tsx`)
Grid: `grid-cols-1 md:grid-cols-6 gap-5`

| Index | Feature | Icon (`lucide-react`) | Desktop Span | Special Treatment |
| :--- | :--- | :--- | :--- | :--- |
| `0` | Daily planner | `CalendarCheck` | `md:col-span-4` | Wide lead card |
| `1` | Focus timer | `Timer` | `md:col-span-2` | Standard card |
| `2` | Notes and diary | `NotebookPen` | `md:col-span-2` | Standard card |
| `3` | Mind space | `BrainCircuit` | `md:col-span-2` | Standard card |
| `4` | Learning hub | `GraduationCap` | `md:col-span-2` | Standard card |
| `5` | Glory and Figi, your AI tutors | `Sparkles` | `md:col-span-6` | Full-width banner card with blue waving mascot (`1003597341_1798227289184713_bd2f9917.png`) + radial `.mascot-glow` |
| `6` | Distraction Blocker | `ShieldCheck` | `md:col-span-2` | Shows subtle `"Android"` text tag (`text-[var(--secondary)]`) |
| `7` | Social Time | `ChartNoAxesColumn` | `md:col-span-2` | Shows `"Android"` tag |
| `8` | Side Notch | `PanelRight` | `md:col-span-2` | Shows `"Android"` tag |

Card Surface (`.feature-panel`): `background: var(--surface); border: 1px solid var(--border); border-radius: 24px; padding: 24px;` — deliberately static (no hover elevation/border shift).

### 3.6 Permissions Icon Map (`components/PermissionsList.tsx`)
Borderless 2-column grid (`md:grid-cols-2 gap-y-[28px] md:gap-x-[56px]`). Icons (`21px`, `strokeWidth={1.6}`, `text-[var(--secondary)]`):
`Wifi`, `Mic`, `Bell`, `AlarmClock`, `Vibrate`, `ChartNoAxesColumn`, `Layers`, `ShieldCheck`, `BatteryCharging`, `RefreshCw`.

---

## 4. Button Craft & Surface Recipes

### 4.1 Asymmetric Droplet Android CTA
- **Shape System:** Distinct top-right crisp corner paired with smooth circular corners elsewhere (inspired by a water droplet / calm callout mark):
  - Hero / Download CTA (`.platform-btn-android`): `border-radius: 30px 9px 30px 30px` (`height: 58px`, `padding-inline: 26px`, `font-size: 16.5px`)
  - Navbar Desktop Pill (`.nav-btn-android`): `border-radius: 20px 7px 20px 20px` (`height: 40px`, `padding-inline: 16px`, `font-size: 13.5px`)
  - Navbar Mobile Icon (`.nav-btn-android-icon`): `border-radius: 22px 8px 22px 22px` (`44px × 44px`)
- **Surface:** `.android-glass-cta` (layered sheen + bottom blue inner radials + `backdrop-filter: blur(16px) saturate(160%)` + multi-stop inset/drop shadows).
- **Click Feedback:** `scale(0.98)` active press, `#8AAEE0` ink ripple via `RippleButton`, and 3-phase icon transition:
  1. `idle`: `ArrowUpRight`
  2. `drop` (`0–280ms`): `ArrowUpRight` flies up-right via `.anim-arrow-fly` (`translate(9px, -9px)`) while triggering hidden `<a download>` click
  3. `check` (`280–1800ms`): `Check` pops in via `.anim-check-pop` (`scale(0.5) -> 1.12 -> 1`) before resetting to `idle`

### 4.2 Windows Glass Pill CTA
- **Surface:** `.glass-surface` + `.platform-btn-web-glass` (`border-radius: 999px`, `height: 58px` / Navbar `40px`).
- **Perimeter Effect:** Wrapped in `BorderBeam` (`border-beam` npm package) with `buildBrandBeamCss(isDark)`:
  - Navbar props: `size="sm"`, `colorVariant="ocean"`, `duration={3.1}`, `borderRadius={20}`, `strength={dark ? 0.8 : 1}`, `hueRange={dark ? 10 : 4}`, `saturation={dark ? 0.95 : 1}`, `brightness={dark ? 1.2 : 1}`.
  - CTA props: `size="md"`, `borderRadius={29}`, `strength={dark ? 0.85 : 1}` (same timing/color calibration).
- **Click Feedback:** `scale(0.98)` press + `#D2E0F2` ripple.

### 4.3 SHA-256 Verification Popover
- Automatically controlled by `shouldShowShaVerify(siteConfig.apkSha256)` in `lib/landingLogic.ts` (hidden while value is empty or starts with `'PASTE'`).
- When active, renders a rounded `16px` popover below the version line with monospace SHA-256 string, copy button (switches to `Check` for `1800ms`), outside-pointerdown dismissal, and `Escape` key handler.

---

## 5. Active Image Assets Inventory & Cleanup Record

### 5.1 Active Images Kept in Repository (4 Files — 100% Referenced)

| File Path | Dimensions | Size | Format | Rendered In | Display Spec / Framing |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/public/logo-navy.png` | `855 × 1065 px` | `113.6 KB` | PNG | `app/layout.tsx` (favicon & apple icon), `app/opengraph-image.tsx` (`180×224` on `#F3F6FB`), `Navbar.tsx` & `Footer.tsx` via `getLogoSrc('light')` | Navbar: `h-[24px] sm:h-[27px] w-auto`; Footer: `h-[28px] w-auto`; `object-contain` |
| `/public/logo-white.png` | `855 × 1065 px` | `389.5 KB` | PNG | `Navbar.tsx` & `Footer.tsx` via `getLogoSrc('dark')` | Same navbar/footer sizing as light logo; `object-contain` |
| `/public/assets/aistudio/1003597341_1798227289184713_bd2f9917.png` | `1530 × 2720 px` | `6288.7 KB` | PNG | `components/MiddleBandSection.tsx` (AI Tutor bento card, `idx === 5`) | `w-[132px] sm:w-[144px] md:w-[172px] aspect-[128/156]`, `object-cover object-[50%_62%]`, backed by `.mascot-glow` |
| `/public/assets/aistudio/523032969_1798227993989785_fe17b65a.png` | `1530 × 2720 px` | `5156.0 KB` | PNG | `components/DownloadSection.tsx` (White orb mascot "Glory") | `w-[136px] sm:w-[152px] lg:w-[176px] xl:w-[192px] aspect-square`, `object-cover object-center scale-[1.16]`, `.mascot-slide` + `.mascot-breathe` + `.mascot-glow` + `.mascot-shadow` |

### 5.2 Unused Image Files Removed (539 Files Deleted)
Every image file inside `public/` that was **not** actively imported or rendered by the application has been permanently deleted:

- **26 standalone / duplicate / previously removed images deleted:**
  - `public/glory.png`
  - `public/assets/aistudio/figi_6ef468d3.webp`
  - `public/assets/aistudio/figi__1__6ef468d3.webp`
  - `public/assets/aistudio/glory_d18277ac.png`
  - `public/assets/aistudio/glory__1__d18277ac.png`
  - `public/assets/aistudio/logo-navy_1ed754fe.png` *(duplicate of active `public/logo-navy.png`)*
  - `public/assets/aistudio/logo-navy__1__1ed754fe.png` *(duplicate)*
  - `public/assets/aistudio/logo-white_e31abfe2.png` *(duplicate of active `public/logo-white.png`)*
  - `public/assets/aistudio/logo-white__1__e31abfe2.png` *(duplicate)*
  - `public/assets/aistudio/n_d_d905defa.png`
  - `public/assets/aistudio/Screenshot_2026-12-26_023937_a216a936.png`
  - `public/assets/aistudio/Screenshot_20261226-023901_AI_Studio_fa9a4410.png`
  - `public/assets/aistudio/image_0afd4c6a.png`
  - `public/assets/aistudio/image_0b2d6b99.png`
  - `public/assets/aistudio/image_1781c54e.png`
  - `public/assets/aistudio/image_1ccc0827.png`
  - `public/assets/aistudio/image_41d3f6fc.png`
  - `public/assets/aistudio/image_49474658.png`
  - `public/assets/aistudio/image_9a8868e6.png`
  - `public/assets/aistudio/image_b211417d.png`
  - `public/assets/aistudio/image_b40ed698.png`
  - `public/assets/aistudio/image_c623286d.png`
  - `public/assets/aistudio/image_d3dccc0c.png`
  - `public/assets/aistudio/image_d6a9dba2.png`
  - `public/assets/aistudio/image_de945583.png`
  - `public/assets/aistudio/image_faa3ea6b.png`
- **513 extracted video-frame JPEGs deleted:**
  - `public/assets/aistudio/frame_0001_*.jpg` through `frame_0513_*.jpg`

---

## 6. Consolidated Master Reference: Navbar & All Visual Effects

This final section groups the **Navbar** architecture and **every single particle, shader, canvas, and motion effect** in one standalone place for quick reuse.

### 6.1 Navbar Blueprint (`components/Navbar.tsx` + `hooks/useHideOnScroll.ts`)
- **Positioning & Size:** `fixed top-0 left-0 z-50 w-full`, inner `<nav>` height `64px` + `padding-top: env(safe-area-inset-top, 0px)`. Side padding scales responsively: `16px` mobile -> `24px` `sm` -> `32px` `lg` (always respecting safe-area insets).
- **Scroll Appearance (`scrollY > 8`):**
  - Top of page: `background: transparent`, `backdrop-filter: none`, `border: none`, `box-shadow: none`.
  - Scrolled: `background: color-mix(in srgb, pageBg 80%, transparent)` + `backdrop-filter: blur(14px)`.
- **Smooth Hide-on-Scroll Mechanic (`useHideOnScroll(maxOffset = 90)`):**
  - Listens to passive `scroll` events throttled via `requestAnimationFrame`.
  - Computes incremental `delta = currentY - lastY`. Resets immediately to `0` when `currentY <= 8`.
  - Otherwise clamps `offset` to `[0, 90]`.
  - Applies `transform: translateY(-${y}px)`, `opacity: Math.max(0, 1 - y / 90)`, and disables `pointerEvents` when `opacity <= 0.01`.
  - Transition: `transform 180ms linear, opacity 180ms linear, background 220ms ease, backdrop-filter 220ms ease`.
  - When mobile drawer is open, `y` is forced to `0` so the header stays visible.
- **Left Group:** Theme-aware Focentia logo (`logo-navy.png` / `logo-white.png`) + `Focentia` wordmark (`font-heading`, `17px–18.5px`, `font-bold`), plus 4 clean text-only nav links on `md+` (`What is Focentia`, `How it works`, `Download`, `Questions`) with `min-h-[44px]` and `.nav-link-item` color transition (`--muted` -> `--text`).
- **Right Group:**
  - Desktop (`md+`): Asymmetric glossy **Android** pill (`h-[40px]`, `nav-btn-android`, `ArrowUpRight`) + **Windows** frosted glass pill wrapped in `BorderBeam` (`size="sm"`, `duration={3.1}`, `borderRadius={20}`).
  - Mobile (`<768px`): Single `44×44` droplet **Android** icon download button (`nav-btn-android-icon`, `Download`).
  - Both: `AnimatedThemeToggler` (`40px` desktop, `44px` mobile).
  - Mobile only: `44×44` circular hamburger toggle (`Menu` / `X`).
- **Mobile Slide-In Drawer (`AnimatePresence` + `motion`):**
  - Overlay container `fixed inset-0 z-[60]`, backdrop `bg-black/45 backdrop-blur-[3px]` (`opacity` 0 <-> 1, `200ms`, ease `[0.16, 1, 0.3, 1]`).
  - Drawer panel `w-[min(290px,80vw)]` from right edge (`x: '100%'` <-> `0`, `260ms`, ease `[0.16, 1, 0.3, 1]`), solid `bg-[var(--bg)]`, left border `var(--border)`.
  - Contains clean text-only nav links (`min-h-[48px]`), locks `document.body.style.overflow = 'hidden'`, and closes on backdrop click, link click, or `Escape` key.

### 6.2 Complete Effects & Particle Systems Catalog

| # | Effect / Component | Engine / Tech | Location | Interactive Input | Exact Key Configuration |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **`WaveField`** (`components/ui/WaveField.tsx`) | HTML5 2D Canvas | Hero section background | Mouse/Touch move (via `TouchPointerBridge`) + parallax drift | Desktop (`>=768px`): dual side hills (`span = 0.37w`, `cols = span/13`, `rows = 36`, `extraCols = 8`). Mobile: single top-right crest (`span = 0.6w`, `cols = 26`, `rows = 13`). Dots swell/part/rise smoothly around cursor with Gaussian falloff `exp(-d² / 24000)`. Pauses via `IntersectionObserver`. |
| **2** | **`DotGrid`** (`components/reactbits/DotGrid.jsx`) | WebGL2 (`#version 300 es`) instanced SDF shader | `MiddleBandSection` (`fade={0.6}`) & `DotGridBand` (`fade={0.4}`) | Hover velocity wake, tap/click shockwave ring (`ignoreClickSelector="#faq"` on lower band) | `dotSize={3}`, `gap={small ? 32 : 26}`, `proximity={120}`, `opacity={0.55}`, `strength={0.75}`, `bounce={0.15}`, `tension={0.18}`, `returnDuration={1.15}`, `shockRadius={220}`, `shockStrength={0.65}`, `shockSpeed={240}`, `swell={0.35}`, `stretch={0.2}`, `glow={0.25}`, `dpr={small ? 1 : auto}`. Coupled 4-neighbor Laplacian spring mesh with `velocity`-aligned capsule stretching, anti-aliased `fwidth` SDF circles, glow halo, and smootherstep edge fade. |
| **3** | **`SwarmCursor`** (`components/reactbits/SwarmCursor.jsx`) | WebGL2 (`#version 300 es`) Eulerian 2D fluid-field particle swarm | `DownloadSection` (wraps title, Glory mascot & CTAs only) | Pointer follow, magnetic ring orbit around `a, button, [data-swarm-target]`, click radial pulse | Mobile/Tablet/Desktop counts: `96` / `128` / `160` particles; `spread`: `96` / `110` / `120`; `size`: `2.1` / `2.2` / `2.2`; `swirl={0.22}`, `tail={0.22}`, `trail={0.18}`, `wander={0.15}`, `speed={0.62}`, `depth={0.1}`, `idle="hide"`, `intro={false}`, `clickEffect="pulse"`. Uses curl vorticity confinement, 12-step Gauss-Seidel pressure projection, neighbor repulsion grid, Z-bobbing depth blur, twinkling alpha, and SDF velocity-stretched heads. |
| **4** | **`FooterWordmark`** (`components/ui/FooterWordmark.tsx`) | HTML5 2D Canvas dot-matrix physics | Footer bottom edge | Pointer & touch swipe repulsion + swirl smoke wake | Renders `"FOCENTIA"` off-screen (`weight 800`, top `68%` visible cropped at baseline, vertical stretch up to `1.22` tablet / `1.45` desktop). Samples dots at `gap = 4 / 6 / 9px` and radius `1.1 / 1.6 / 2.4px` by viewport. Cursor radius `60px` (mobile) / `75px` (desktop) applies radial push + perpendicular swirl + pointer velocity; springs home (`0.018`, damping `0.9`) and heats displaced dots to active accent color (`heat > 0.15`). |
| **5** | **`BorderBeam`** (`border-beam` pkg + `buildBrandBeamCss`) | CSS conic/radial gradient masks + animated custom property `--beam-angle-{id}` | Windows pill button (Navbar & `PlatformButtons`) | Continuous ambient animation | `duration={3.1}`, `colorVariant="ocean"`, calibrated dark luminous glow vs light smoky slate-blue perimeter with matched `blur(6px)` bloom. *(Note: `components/ui/BorderBeam.tsx` also exists in `/components/ui` as a standby pure-SVG 3-dash beam driven by `effects.css` `.beam-0/1/2`.)* |
| **6** | **`AnimatedThemeToggler`** (`components/ui/AnimatedThemeToggler.tsx`) | Web View Transitions API (`startViewTransition`) + `documentElement.animate` | Navbar right controls | Click toggle | Computes exact Euclidean distance from button center `(x, y)` to farthest screen corner, then expands `clip-path: circle(0px at x y)` -> `circle(endPx at x y)` over `600ms` with `cubic-bezier(.22, 1, .36, 1)`. Uses `flushSync` so DOM theme flips inside the snapshot. |
| **7** | **`RippleButton`** (`components/ui/RippleButton.tsx`) | React state + CSS keyframe scale fade | Android & Windows CTAs (`PlatformButtons`) | Click / keyboard activation | Spawns expanding circle (`max(w, h) * 2`) from exact pointer coordinates (or center for keyboard clicks), animates `scale(0) -> scale(1)` and `opacity: 0.45 -> 0` over `650ms ease-out`, then removes node on `onAnimationEnd`. |
| **8** | **`TouchPointerBridge`** (`components/TouchPointerBridge.tsx`) | Global passive DOM event adapter | Root `app/layout.tsx` | Touch start/move/end/cancel | Re-emits passive `TouchEvent` coordinates as synthetic `PointerEvent('pointermove' | 'pointerout')` on `window` so effects like `WaveField` smoothly track finger gestures without blocking native mobile vertical scroll. |
| **9** | **CSS Entrance & Micro-Interactions** (`app/globals.css`) | CSS Keyframes, Transitions & `IntersectionObserver` | Hero, Mascots, Timeline, FAQ, CTAs | Mount / Scroll / Click | • **Hero stagger (`.hero-enter`):** rises `16px`, `700ms cubic-bezier(0.22, 1, 0.36, 1)`, delays `0ms / 90ms / 180ms` (once only).<br>• **Mascot entrance (`.mascot-slide`):** `translateX(-36px) -> 0`, `700ms`, triggered once via `IntersectionObserver` (`threshold: 0.05`).<br>• **Mascot float (`.mascot-breathe`):** gentle `0 -> -4px -> 0` breathing loop (`5s ease-in-out infinite`).<br>• **How-It-Works Timeline:** scroll-linked `scaleY` progress anchored at `68%` viewport height (`computeTimelineProgress` & `computeSegmentProgress`).<br>• **FAQ Accordion:** smooth CSS `grid-template-rows: 0fr <-> 1fr` (`280ms cubic-bezier(0.22, 1, 0.36, 1)`) + `Plus` rotates `45deg`.<br>• **Button Icon Choreography:** `.anim-arrow-fly` (`600ms`), `.anim-check-pop` (`320ms`), `.anim-arrow-drop` (`320ms`), `.anim-globe-spin` (`600ms`). |

### 6.3 Quick Recreation Checklist (Pattern Summary)
To reproduce Focentia's exact feel in a future project:
1. Pair **`Bricolage Grotesque`** (`600/700`, `-0.03em` tracking, `1.02` leading) with **`Instrument Sans`** (`400/500/600`, `17px`, `1.6` leading).
2. Anchor light mode on **`#F3F6FB` / `#FFFFFF` / `#223A5E` / `#4A6C9B`** and dark mode on **`#0A0E1A` / `#111827` / `#3A67B0` / `#8AAEE0`**.
3. Keep content cards static and crisp (`24px` radius, `1px` border, zero hover theatrics) so attention stays on the **droplet glass primary CTA** and **ambient physics**.
4. Use **scroll-linked frosted Navbar** (`64px`, `useHideOnScroll`) + **`AnimatePresence` slide-in mobile drawer** + **View Transition circular theme reveal**.
5. Layer subtle **pointer-and-touch-reactive canvases** (`WaveField` -> `DotGrid` -> `SwarmCursor` -> `DotGrid` -> `FooterWordmark`), lazily loading WebGL2 components client-side and respecting `prefers-reduced-motion: reduce`.
