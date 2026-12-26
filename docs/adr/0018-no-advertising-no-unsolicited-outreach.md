# ADR 0018: No advertising, sponsorship, upsell or unsolicited outbound outreach

Status: Accepted (2026-12-09)
Spec: `reports/Memorial agent feature gaps.md` §3 "Exit paths and family continuity" (rank 7, "Write the ADR"), `PRODUCT.md` Brand Commitments and Capabilities and Constraints (§46 "Engagement")

## Context

Posthumous is a private, evidence-grounded digital legacy platform (`PRODUCT.md` §3). Families store recordings, stories and autobiographical material for a subject, and approved viewers may interact with a disclosed AI simulation that answers only from cited, approved evidence after verified death.

A search of the ADRs and the build state found nothing about advertising, sponsorship, upsell or unsolicited outreach. `reports/Memorial agent feature gaps.md` ranks "No-advertising and no-unsolicited-outreach ADR" as a high-value, low-cost trust feature (rank 7, low risk if missing, but high trust value). The Cambridge research on unwanted AI hauntings of dead loved ones treats advertising and engagement nudges as core harms in grief products. Posthumous explicitly rejects companion-app mechanics (`reports/Memorial agent feature gaps.md` §Ranked table, rank 13): no free-form memory of the dead, no emotion scores, no realtime speech-to-speech, no avatars, no retention mechanics.

## Decision

Posthumous makes a standing product commitment, recorded here and enforced in code and operations:

1. **No advertising.** The product never shows third-party ads, sponsored placements, promoted memorials, or paid product recommendations in any UI surface (web shell, talk room, archive, landing page, email, notifications). No ad network, ad SDK or ad insertion point exists in production code.
2. **No sponsorship.** Posthumous does not accept sponsorships, brand partnerships, or paid placement from memorial, funeral, voice-cloning, AI or any other vendors. Sponsor logos, badges or "brought to you by" copy do not appear on any surface.
3. **No upsell.** The product does not sell premium tiers, feature unlocks, paid voice clones, extra storage, expedited export, or any paid add-on to families or executors. There is no pricing upsell path, no "upgrade" CTA, and no paywall gating a family's access to its own archive or export.
4. **No unsolicited outbound outreach.** Posthumous never initiates contact with a subject, family member, executor, contributor or viewer for marketing, engagement, re-activation, win-back or retention purposes. Outbound messages are sent only in direct response to a user action (invitation acceptance, export completion, erasure certificate, password reset) and contain no promotional content.
5. **No engagement bait.** Consistent with ADR 0005 (synthetic avatar blocked) and PRODUCT.md §46, there are no streaks, emotional push notifications, simulated unsolicited subject messages, dependence metrics, or retention nudges.

Enforcement:

- The commitment is a code invariant reviewed with every change to `apps/web`, `packages/services`, `packages/router`, `packages/answer` and `packages/evaluation`.
- Any surface that might carry advertising, sponsorship, upsell or outreach copy is treated as a security-relevant change and bumps `policy_epoch` in the same transaction (AGENTS.md invariant 3).
- Telemetry is metadata-only with validators and a TTL (`T2.2`); it is never used for targeting, recommendation or outreach segmentation (invariant 7).

## Consequences

- Positive: a written, reviewable trust commitment closes the gap flagged in `reports/Memorial agent feature gaps.md` at almost no implementation cost. It differentiates Posthumous from companion-style memorial products that monetise grief through engagement and upsell.
- Negative: the product forgoes ad revenue, sponsorship income and paid upsell as business models. Monetisation, if ever introduced, requires a new owner decision and a new ADR revising this one; it cannot arrive by default through a UI surface or outbound message.
- Operational: any future change that adds an ad network, ad SDK, sponsored content, paid tier, upsell CTA or outbound marketing message must be accompanied by an ADR that supersedes this one, signed by the owner.

