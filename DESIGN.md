# Design system — Posthumous

<!-- impeccable:design-schema 1 -->

## World

**Registry ledger** — the visual language of a reading-room archive: ledger paper, ink entries, brass indexing tabs, and rubber-stamp moderation. Calm, authoritative, never sentimental or “spiritual”.

## Modes

| Surface | Mode | Energy |
|---|---|---|
| Signed-in app (`/app/*`) | Operate | Restrained: scanability, state clarity, citation density |
| Public landing (`/`) | Persuade | Dealt dark lunar palette (taste skill); proves mechanism in hero |
| Auth (`/auth/*`) | Operate | Same tokens as app, minimal chrome |

## Colour (Operate)

| Token | Role | Value |
|---|---|---|
| `--ph-paper` | Page ground | `#F3F1EC` |
| `--ph-surface` | Panels, fields | `#FFFFFF` |
| `--ph-ink` | Primary text | `#1A1814` |
| `--ph-muted` | Secondary | `#5C574F` |
| `--ph-line` | Hairlines | `#D8D3C8` |
| `--ph-accent` | Links, focus ring | `#2F5C62` (catalogue ink) |
| `--ph-stamp` | Warnings, AI simulation rail | `#6B4428` |
| `--ph-ai-rail` | AI disclosure background | `#E8EEF0` |
| `--ph-ai-ink` | AI disclosure text | `#1E3A40` |
| `--ph-ok` | Approved / active | `#2D6A4F` |
| `--ph-warn` | Pending / dispute | `#9A6B2F` |
| `--ph-danger` | Blocked / error | `#8B2E2E` |

Dark preference: invert paper/surface/ink coherently; AI rail stays distinct.

## Typography (Operate)

- **Display / headings:** Source Serif 4 (`next/font/google`), optical size for calm authority.
- **UI / body:** Source Sans 3, 400/500/600.
- **Data / IDs / timestamps:** JetBrains Mono at 0.92em for citation keys and status codes.

Scale: 12 / 14 / 16 / 18 / 22 / 28 / 36; body measure 68ch max in reading panels.

## Space & radius

- Base unit 4px; comfortable control height 44px.
- Radius: `6px` fields, `10px` cards, `999px` pills only for status chips.
- Shadow: single soft `0 1px 2px rgba(26,24,20,0.06), 0 8px 24px rgba(26,24,20,0.06)` on elevated cards—no hard offsets.

## Components (canonical)

Located under `apps/web/src/components/ui/`:

- **Button** — primary, secondary, ghost, danger; loading disables with visible label.
- **Field** — label, hint, error; `aria-describedby` wiring.
- **Card** — ledger panel with optional header action.
- **Tabs** — keyboard roving; underline active.
- **Dialog** — modal with focus trap pattern (native `<dialog>`).
- **Toast** — polite `role="status"` region (provider + hook).
- **CitationChip** — opens source inspector.
- **EvidencePanel** — side inspector: source type, approval state, playback anchor placeholder.
- **AiDisclosureBanner** — persistent simulation label + neutral/system distinction.
- **StatusPill** — lifecycle / consent enums.
- **EmptyState** / **ErrorState** / **Skeleton** — shared copy patterns.

## Motion

- `prefers-reduced-motion: reduce` collapses transitions to 0.01ms.
- One entrance on landing hero only (Persuade); app uses instantaneous state change or 120ms opacity on overlays.

## Landing (Persuade) — dealt contract

Documented for finish review; implemented via taste skill kit in `public/assets/`.

- Palette **lunar-grey-bronze**: bg `#111111`, surface `#1c1c1c`, ink `#f2f2f2`, accent `#a08672`.
- Type **Host Grotesk** + **JetBrains Mono**; radius `soft`.
- Hero **split**; nav **nav-mega**; footer **footer-columns**; buttons **arrow**; mark **initial**.
- Moments: **liquid-hover** (hero photograph), **iris-opens** (evidence section).
- Ground: **paper** topglow (tech-allowed).

## Accessibility

- Focus: 2px solid `--ph-accent`, offset 2px.
- Minimum 4.5:1 body contrast on paper/surface.
- `lang` on `<html>` from locale cookie (`en-AU` | `vi-VN`).
- Memorial route includes `aria-live="polite"` region for conversation updates (shell placeholder).

## Logo / mark

Wordmark **Posthumous** in display serif; app shell uses monogram **P** in a square catalogue tab (initial mark on landing).