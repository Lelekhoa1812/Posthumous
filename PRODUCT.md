# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Next.js 16.4.6 (App Router, `cacheComponents`), React 19.3, TypeScript 5.9.3, Neon Auth, Tailwind CSS 4, pnpm monorepo (`apps/web`, `packages/*`).

## Users

**Subject (adult):** records autobiographical material while alive, grants audience-specific consent, previews what others may see, and authorises posthumous activation criteria.

**Executor:** verifies death and authority, approves activation, manages disputes, freeze, portability and erasure—not day-to-day capture.

**Contributors and reviewers:** add or correct evidence under granted roles; reviewers cannot expand subject consent.

**Approved viewers:** browse authorised archive material and, when permitted, interact with a clearly labelled AI simulation that answers only from cited, approved evidence.

## Product Purpose

Posthumous is a private, evidence-grounded digital legacy platform. It helps families preserve authorised life material and interact with a disclosed AI representation after verified death—never presented as consciousness, resurrection or engagement bait.

Success means every autobiographical claim shown in the UI is backed by evidence the viewer may access; unknown history stays unknown; synthetic voice and avatar remain blocked until policy and ADR allow them.

## Positioning

Answers in memorial modes are composed only from approved records, validated against schemas, with opaque citation IDs resolved server-side—no open-ended tools, no invented memories, and policy epoch enforcement on every generation path.

## Operating Context

- Private workspaces per subject; role and audience matrix gates all surfaces.
- Modes: `ARCHIVE`, `PREVIEW`, `MEMORIAL_TEXT`, `MEMORIAL_VOICE`, `MEMORIAL_VIDEO`, `NEUTRAL`.
- Australian English primary; Vietnamese (`vi`) UI parity target for phase-1 chrome.
- WCAG-oriented keyboard, focus, contrast, captions, reduced motion.

## Capabilities and Constraints

| Area | Constraint |
|---|---|
| AI disclosure | Persistent, visible labelling; neutral system identity visually distinct from subject simulation |
| Evidence | Citations are first-class UI; source inspector for authorised viewers |
| Synthetic media | Voice and avatar **blocked** (ADR 0005); show unavailable with reason |
| Engagement | No streaks, emotional push, or simulated unsolicited subject messages |
| Data in UI | No fabricated quotes, counts, names or archive contents in production shell |
| Security | Request paths use viewer/job actors; no mock adapters in production |

## Brand Commitments

- Name: **Posthumous** (working product name).
- Tone: dignified, archival, calm, precise; Australian English.
- Never a séance, séance framing, or “speak to the dead” positioning.

## Evidence on Hand

- Implementation spec: `research/BUILD.md` (screens §9, safety §10).
- No customer logos, testimonials or live archive content in repo—landing and empty states must not invent them.

## Product Principles

1. **Evidence before voice:** if it cannot be cited, it is not said.
2. **Disclosure by default:** simulation is always labelled; downgrade and neutral modes are explicit.
3. **Consent is granular:** capture, biometric processing, replica creation and posthumous use are separate choices.
4. **Calm operation:** tools for tasks, not retention mechanics.
5. **Fail closed:** uncertainty, dispute or policy errors halt generation; archive remains when safe.

## Accessibility & Inclusion

WCAG 2.2-oriented targets; EN/VI locale switch; respect `prefers-reduced-motion`; screen-reader live regions for memorial conversation areas; keyboard reachability for shell and primary actions.