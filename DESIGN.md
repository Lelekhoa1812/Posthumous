# Design system — Posthumous

**Candlelight at dusk** (owner decision, December 2026). The product feels warm, reverent, and spiritual. It never reads as a clinical archive or a tech demo.

Supersedes the old **registry ledger** world (lunar grey, Source Serif / Source Sans, catalogue teal, “never sentimental”). Tokens live in `apps/web/src/styles/tokens.css`. The public landing uses a fixed palette in `apps/web/src/app/landing.css` so dusk and ivory stay stable when the OS toggles light/dark.

Research rationale: `research_notes/Spiritual memorial landing design/`. Photography rules: `apps/web/public/landing/CREDITS.md`.

---

## 1. Purpose and feeling

Posthumous is a private family memorial. Families keep recordings and stories they approve. The memorial answers in a labelled remembrance of a person’s voice.

The design should feel like candlelight at dusk: quiet water, paper lanterns, moonlight on ripples, warm ivory pages between night bands.

**Reach for**

- Warmth, dignity, continuity of memory, honest AI labelling.
- Bilingual EN (en-AU) and VI (vi-VN) on the landing and in product copy.
- One clear idea per screen. Large type. Generous space.

**Avoid**

- Registry, ledger, audit, citation, or “evidence workspace” language in family-facing UI.
- Cold grey voids, neon accents, festive vermilion, or catalogue teal.
- Copy that claims the person is present, watching, or “back”.
- Synthetic avatar video (ADR 0005: off). No face that pretends to be live speech.
- Clinical dashboards, dense status codes, or SNR/PCM/WAV in headlines.

**Product invariants that shape UI**

- Every voice playback carries an AI label (landing chip, app talk room chip, voice preview).
- Captions accompany spoken answers where playback exists.
- No arbitrary-text voice endpoint for listeners.
- Unknown family history stays unknown in copy and in answers.
- Synthetic avatar stays off; enforce server-side.

---

## 2. Palette

### Global tokens (`tokens.css`)

Day mode defaults to warm ivory paper and candle-amber actions. Night range (`--ph-night` … `--ph-ember`) supports dusk bands and the listening room. `prefers-color-scheme: dark` remaps paper, ink, accent, and status soft fills.

File header documents WCAG 2.2 pairs: ink on paper 14.6:1, muted on paper 6.1:1, white on accent 5.4:1, gold on night 10.2:1.

**Light (`:root`)**

| Token | Hex | Role |
|---|---|---|
| `--ph-paper` | `#f8f3ea` | Page ground |
| `--ph-surface` | `#fffcf6` | Panels |
| `--ph-raised` | `#ffffff` | Raised panels |
| `--ph-sunk` | `#f1e9dc` | Inset wells |
| `--ph-ink` | `#241e2e` | Primary text |
| `--ph-muted` | `#5f566a` | Secondary text |
| `--ph-faint` | `#8c8494` | Tertiary |
| `--ph-line` | `#e6dccb` | Hairlines |
| `--ph-line-strong` | `#cfc2ab` | Strong dividers |
| `--ph-accent` | `#9a5b14` | Links, primary buttons, focus ring (outer) |
| `--ph-accent-strong` | `#7a4610` | Accent hover |
| `--ph-accent-soft` | `#f7e8d0` | Soft accent wash |
| `--ph-accent-ink` | `#ffffff` | Text on accent fill |
| `--ph-gold` | `#e9b65c` | Decorative gold, night highlights |
| `--ph-gold-soft` | `#f2c46d` | Softer gold |
| `--ph-night` | `#1b1730` | Night ground |
| `--ph-night-2` | `#262040` | Night surface |
| `--ph-dusk` | `#3e2f55` | Dusk plum |
| `--ph-ember` | `#6e4258` | Ember rose |
| `--ph-night-ink` | `#f6efe2` | Text on night |
| `--ph-night-muted` | `#c3b8cf` | Muted on night |
| `--ph-night-line` | `rgba(246, 239, 226, 0.14)` | Lines on night |

**Dark (`prefers-color-scheme: dark`)** — paper `#15121f`, ink `#f3ecdf`, accent flips to candle gold `#e9b65c` with dark accent ink `#1b1730`. Night tokens are unchanged; status colours lighten for dark ground.

**AI voice label (app)**

| Token | Light | Dark |
|---|---|---|
| `--ph-ai-rail` | `#2a2342` | `#2e2638` |
| `--ph-ai-ink` | `#f2c46d` | `#f2c46d` |

Accent warmth stays separate from the honesty label. Do not recolour the AI chip with `--ph-accent`.

**Status (real outcomes only — never decorative red)**

| Token | Light | Dark (text token) |
|---|---|---|
| `--ph-ok` | `#3f6b4e` | `#8cc29f` |
| `--ph-warn` | `#8f5f17` | `#e3b15f` |
| `--ph-danger` | `#9b3b36` | `#e8958d` |
| `--ph-neutral` | `#5f566a` | (inherits muted) |

Each status has `--ph-*-soft` wash and `--ph-*-ink` for fills.

### Landing palette (`landing.css`, scope `.lp`)

Fixed regardless of OS scheme. Ivory sections alternate with night bands.

| Token | Hex | Role |
|---|---|---|
| `--lp-night` | `#15122a` | Hero, footer, close |
| `--lp-night-2` | `#221c3a` | Night gradient end |
| `--lp-dusk` | `#3b2c52` | Room card gradient |
| `--lp-ivory` | `#f8f3ea` | Light sections |
| `--lp-ivory-2` | `#f1e8da` | Story band |
| `--lp-ink` | `#241e2e` | Text on ivory |
| `--lp-muted` | `#5f566a` | Secondary on ivory |
| `--lp-line` | `#e3d7c3` | Rules on ivory |
| `--lp-amber` | `#9a5b14` | Step numbers, icons |
| `--lp-gold` | `#e9b65c` | Focus, flames, CTAs |
| `--lp-gold-soft` | `#f6d495` | Eyebrow, labels on night |
| `--lp-moon` | `#f6efe2` | Hero text |
| `--lp-moon-muted` | `#c9bfd4` | Hero secondary |

Landing primary CTA uses gradient `#f8d48f` → `#e6aa4f` (class `lp-btn-glow`), not the flat app accent.

`layout.tsx` sets `themeColor` to `#f5f1e8` (close to paper, not identical to `--ph-paper`).

---

## 3. Typography

Loaded in `apps/web/src/app/layout.tsx`:

| Role | Family | CSS variable | Use |
|---|---|---|---|
| Display | Newsreader (latin + vietnamese, normal + italic) | `--font-display` | Headlines, quotes, step numbers on landing |
| Text | Hanken Grotesk (latin + vietnamese) | `--font-text` | Body, UI, buttons, AI chip on landing |
| Code only | JetBrains Mono | `--font-mono` | IDs, timestamps, status pills — not marketing leads |

Stacks: `--ph-font-display`, `--ph-font-sans`, `--ph-font-mono` in `tokens.css`.

**Scale (`tokens.css`)**

| Token | Size |
|---|---|
| `--ph-text-xs` | 0.75rem |
| `--ph-text-sm` | 0.875rem |
| `--ph-text-md` | 1rem |
| `--ph-text-lg` | 1.125rem |
| `--ph-text-xl` | 1.375rem |
| `--ph-text-2xl` | 1.75rem |
| `--ph-text-3xl` | 2.25rem |
| `--ph-text-4xl` | 3rem |

**App shell:** `body` is 1rem / line-height 1.5 (`globals.css`). Headings use display at weight 500.

**Landing:** hero title `clamp(3rem, 7.4vw, 6.6rem)` / 0.98; section `lp-h2` up to 3.7rem; leads 1.05–1.22rem with line-height 1.6–1.7. Vietnamese display moments set `lang="vi"` on caption and language title.

**Vietnamese diacritics rule:** stacked tones need extra line box. Use line-height ≥ 1.6 on Vietnamese body and captions (landing leads, `lp-caption`, review card body 1.62). Do not tighten Vietnamese below 1.45. Prefer sentence case for AI labels; avoid all-caps with Vietnamese.

Research recommended Be Vietnam Pro at 18px/30px body. The shipped stack uses Hanken Grotesk at 16px/1.5 in app and slightly larger leads on landing. Both families include a Vietnamese subset via Google Fonts.

---

## 4. Layout and spacing

### App and auth

- Spacing scale: `--ph-space-1` (0.25rem) through `--ph-space-24` (6rem).
- Radii: `--ph-r-sm` 8px fields, `--ph-r-md` 12px cards, `--ph-r-lg` 18px, `--ph-r-xl` 28px, `--ph-r-pill` 999px.
- Shadows: `--ph-shadow-card`, `--ph-shadow-raised`, `--ph-glow` (gold ring for emphasis).
- Auth card: max width 28rem, padding 1.5rem (`ph-auth-card`).

### Landing

| Token / rule | Value |
|---|---|
| Container | `min(1240px, 100% - 2 * gutter)` via `.lp-wrap` |
| Gutter | `clamp(20px, 5vw, 72px)` |
| Section padding | `clamp(88px, 11vw, 168px)` vertical |
| Hero | `min-height: max(100svh, 680px)`; copy max-width 640px |
| Split sections | Two columns until 900px, then single column |
| Photo radii | 28px; tall 4/5, wide 5/4 (4/3 on narrow) |

**One idea per screen:** hero = voice promise + lantern ritual; how = three steps; story = memory quote; listen = AI-labelled room; privacy = three promises; language = bilingual moment + reviews; close = single CTA.

---

## 5. Components

### App UI (`apps/web/src/components/ui/`)

- **Button** — variants primary, secondary, ghost, danger; min-height 44px; pill radius. Primary is the candle glow: gold gradient `#f8d48f → #e6aa4f`, ink `#2a1d0c`, soft amber shadow. It reads the same on ivory and on night. A disabled primary is a calm paper tone (`#efe4d2`, ink `#6f6254`), never a faded gold, and a one-line reason sits above it. One primary per screen; other actions are ghost text buttons.
- **StatusPill** — sans 13px, weight 600, leading dot. One short human phrase. Never monospace.
- **Field** — label, hint, error; `aria-describedby` wiring.
- **Card, Tabs, Dialog, Toast, EmptyState, ErrorState, Skeleton** — use global tokens.

### App shell and memorial pages (`apps/web/src/components/app/`)

- **Night rail** — dusk gradient `#1b1730 → #221c3a`, 248px wide, wordmark only. The rail redefines the colour tokens locally, so child controls turn light without props. The active item is gold text with a glowing gold dot, no filled bar. The foot holds the EN / VI pill and a ghost Sign out. Visitors do not see the voice section.
- **Monogram** — a dusk orb. A deceased person gets a candle flame with a slow sway and a breathing halo, never initials. A living person's own memorial shows initials. The rail keeps small 30px initials.
- **Home cards** — a 240px starry dusk band holding the flame, the italic kind and the name. The ivory foot holds one status sentence (`memorialStatus`). No dates, no twin pills, no empty "new" card.
- **Memorial hero** — a night card, two columns (flame, then one text column). Italic kind, the name in Newsreader at line-height 1.22, one lead, one status sentence and exactly one primary action on its own row. It collapses by container width, not viewport width.
- **Step path** — a quiet vertical list, not cards. A finished step shows a lit candle. The next step has a gold ring and no button (the hero holds the action). Later steps are dimmed; no counters, no "Coming soon" pills.
- **Talk room** — the room is the page: a night panel the height of the viewport. Flame, the name as the only title, one state line, the AI chip with the full sentence ("AI voice · made from family recordings"), seven still bars, an empty caption area and one notice. No microphone until talk can work.

### Landing buttons (`.lp-btn`)

- Pill radius, min-height 44px (38px nav CTA below 720px — known gap).
- `lp-btn-glow` primary; `lp-btn-ghost` on night with blur.
- Focus: 2px solid `--lp-gold`, offset 3px.

### Listening room (`.lp-room`)

Night band `.lp-talk` with radial gold and ember washes. Card: frosted dusk gradient, 32px radius, gold rim glow.

- **Portrait** — initial in gold gradient circle; breathe animation.
- **AI chip** — `lp-ai-chip`: sentence-case label from i18n (`talkAi`: “AI voice · made from family recordings”).
- **Waveform** — 36 bars, decorative (`aria-hidden`); gold gradient.
- **Captions** — Vietnamese `lp-caption` with English `lp-caption-sub` (models bilingual playback).
- **Controls** — pause, captions, speed; decorative in the demo (`aria-hidden`).

### Lantern form (hero, live WebGL only)

Glass panel: name input max 40 chars, submit releases instanced lantern. Hint uses `aria-live="polite"`. A **Pause motion** toggle (`aria-pressed`) stops the frame loop (WCAG 2.2.2). Releasing a lantern resumes motion. A lost WebGL context returns the hero to the poster.

### Review marquee (`review-marquee.tsx`)

Illustrative family stories (not real customers yet). Horizontal scroll ~84s; pauses on hover/focus. Reduced motion: static horizontal scroll-snap row, clone track hidden. Cards 368px (300px mobile), ivory `#fffcf6`, gold stars.

### Locale toggle (`landing-locale.tsx`)

Pill EN | VI; `aria-pressed`; cookie + `router.refresh()`; sets `document.documentElement.lang`.

### Status wording (app)

Use `StatusPill` tones ok / warn / danger / neutral / ai. Plain language. No lifecycle jargon in family views.

---

## 6. Motion and the lantern scene

### CSS motion (`landing.css` + `tokens.css`)

| Token | Value |
|---|---|
| `--ph-ease` | `cubic-bezier(0.22, 0.61, 0.36, 1)` |
| `--ph-ease-soft` | `cubic-bezier(0.33, 0, 0.15, 1)` |
| `--ph-dur` | 180ms |
| `--ph-dur-slow` | 600ms |

Entrances: `lp-rise` (opacity, 18px lift, blur) with stagger `--d` on hero copy. Flame, live dot, portrait breathe, wave bars — infinite loops. Photo hover scale 1.03 over 1.6s.

`prefers-reduced-motion: reduce` in `tokens.css` collapses transitions to 0.01ms. Landing disables hero entrances, flames, waves, marquee animation, and photo transitions.

### WebGL hero (`lantern-scene.tsx`, `lantern-hero.tsx`)

**Stack:** `@react-three/fiber` + custom shaders (no drei in scene). Dynamic import `ssr: false`.

**Visual layers**

- Sky sphere: dusk gradient, horizon ember glow, moon disc + halo, star field with twinkle.
- Water plane: ripples, fresnel, moonlit streak, distance haze.
- Instanced lanterns: paper shader with flicker; additive glow planes; stretched mirror glow on water.
- User releases: up to 6 named lanterns; italic gold DOM labels track projected position (`aria-hidden`).

**Interaction**

- Pointer parallax moves camera; wind follows horizontal pointer.
- Click water releases unnamed lantern; form calls `release(name)`.
- One third of lanterns drift on water; others rise and respawn.

**Performance**

- Desktop/coarse pointer off: 48 instances; phone or coarse pointer: 26.
- DPR `[1, 1.75]` desktop, `[1, 1.5]` low power; antialias off on low power.
- `frameloop`: `always` when intersecting viewport and tab visible; `never` when off-screen or hidden tab.
- Delta clamp 0.05s per frame.

**First paint**

- `hero-poster.jpg` is LCP and reduced-motion fallback (`landing.css` gradient under image).
- Poster regenerated by `scripts/ui/poster.mjs` from live scene (1920×1080 capture, JPEG quality ~72).
- After 350ms, if WebGL exists and reduced-motion is false, scene loads; on first frame, poster fades out (`data-mode="live"`).
- Reduced motion or no WebGL: poster only; lantern form hidden.

---

## 7. Imagery

**Source:** Pexels only on current landing (`CREDITS.md`). Licence allows commercial use; attribution not required; identifiable people must not appear in a bad light.

| File | Use | Alt rule |
|---|---|---|
| `album.jpg` | How section | Describe hands and album |
| `kitchen.jpg` | Story section | Grandmother and grandchild cooking |
| `hands.jpg` | Privacy section | Elder and child hands |
| `river.jpg` | Close CTA background | **Currently empty alt** — add descriptive alt or mark decorative |
| `hero-poster.jpg` | Hero fallback | Decorative (`aria-hidden` on backdrop) |

Unused in page but credited: `candles.jpg`, `recorder.jpg`, `tea.jpg`.

**Grade:** Warm, soft contrast; rounded 28px frames; hover scale only when motion allowed.

**Rules**

- No faces that imply suffering or loss beside cruel copy.
- No stock that suggests the product endorses a pictured person.
- Alt text names the gentle action, not death.

---

## 8. Words

**Tone:** Plain, warm, Australian English in en-AU. Respectful Vietnamese in vi-VN. Use the person’s name. The memorial is a remembrance; the person is not speaking now.

**Gentle verbs:** keep, sit, hear, remember, share, pause, release (lantern).

**Honesty for AI voice**

- Landing: “AI voice · made from family recordings”.
- App banner: simulation built from approved material; not the person speaking now (tighten “evidence” wording over time).
- Say when a story was never shared instead of inventing one (`storyBody` pattern).

**Banned in family-facing copy (EN and VI)**

citation, cited, cite, evidence, workspace, disclosure, subject, enrollment, sample, take, clone, replica, provenance, audit, studio; SNR, PCM, WAV in leads; stiff academic Vietnamese equivalents.

**Preferred replacements**

| Avoid | Prefer |
|---|---|
| evidence, citation | recording, story, what the family shared |
| subject | their name, or “the person” / “người đã khuất” |
| disclosure | label, honest note |
| clone / replica | remembrance, memorial voice |
| workspace | memorial, your family’s place |

**Bilingual**

- `en-AU` and `vi-VN` via cookie; landing strings in `lib/i18n/landing.ts`.
- Vietnamese headings may stand alone; English support line sits underneath when needed.
- Kinship words (ông, bà, ba, má) come from family settings, not guesses.

---

## 9. Accessibility

- **Contrast:** Token comments in `tokens.css` document passing pairs. Landing moon text uses scrim gradients (`hero-veil`) over the scene.
- **Focus:** App uses `var(--ph-focus)` (paper ring + accent). Landing uses gold 2px outline on buttons, locale, links.
- **Targets:** 44px min on app buttons and landing primary controls. Listening-room decorative controls are 40px (demo only). Mobile nav CTA drops to 38px — fix when touching that breakpoint.
- **Skip link:** `.ph-skip` on landing and app pattern.
- **Captions:** Required for real playback; listening room shows bilingual static captions in the demo.
- **Reduced motion:** Global collapse + landing-specific disables + poster-only hero + static review scroller.
- **Locale:** `html lang` from layout; `lang="vi"` on Vietnamese blocks.
- **Live regions:** Lantern hint `aria-live="polite"`; toast `role="status"`.

---

## 10. Verification

Run against a live dev server (`pnpm dev`, port 3000). Prefer Neon test data via `scripts/ui/dev-test.mjs` when capturing signed-in routes.

| Script | Purpose |
|---|---|
| `node scripts/ui/capture.mjs <round> [--only landing]` | Full-page PNGs at **1440, 1024, 768, 390**; writes `.ui-shots/<round>/` + `report.json` |
| `node scripts/ui/hero.mjs <round> [--width N]` | Hero poster vs live, named lantern release, scroll slices |
| `node scripts/ui/poster.mjs` | Regenerate `apps/web/public/landing/hero-poster.jpg` from live WebGL |

**Screenshot review (round `design-doc`, December 2026)**

- **1440:** Full-bleed lantern hero with moon, ivory “How” and “Stories” bands, night listening room with gold waveform, language section with large Vietnamese title, review marquee, night close with river photo.
- **1024 / 768:** Nav links hide by 1080px; splits stack by 900px; hero veil shifts on mobile.
- **390:** Brand word hides under 420px; lantern form pins to bottom; full-width glow CTAs; marquee cards narrow to 300px.

Console errors for landing at all four widths: none in `report.json`.

**Manual checks**

- Toggle `prefers-reduced-motion` — poster stays, marquee scrolls horizontally.
- Toggle EN/VI — copy and `lang` update.
- Tab away from hero — WebGL pauses (battery).

---

## Surfaces map

| Surface | Palette | Type | Motion |
|---|---|---|---|
| `/` landing | `.lp` fixed | Newsreader + Hanken | Hero WebGL + CSS entrances |
| `/auth/*` | `tokens.css` | Same fonts | Minimal |
| `/app/*` | `tokens.css` + dark preference | Same fonts | 180ms UI; no WebGL |

**Logo:** `PosthumousMark` beside wordmark on landing; display serif for “Posthumous”.

When tokens change, update `tokens.css` and landing constants together, rerun `poster.mjs`, then `capture.mjs` at four widths.