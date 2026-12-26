# ADR 0020: Family-facing export and continuity commitment

Status: accepted (owner decision, 2026-12-20)

## Context

reports/Memorial agent feature gaps.md ranks "Export and written continuity commitment" at #6 by value and risk: export migrations exist (`B08`, export half in progress) but no family-facing promise appears in the ADRs. A family needs to know that if Posthumous ceases to operate, the archive survives and can be kept outside the product. The closest competitors cannot point to such a commitment: StoryFile filed for Chapter 11 with no pricing, sharing or post-death consent terms; HereAfter asked users to email support for recordings and the fetch failed. Posthumous' differentiator is that every claim cites approved evidence and the archive is the family's to keep.

The ADR covers two things: the technical export path (`B08` finishes it, and this ADR names its contents), and the written continuity commitment that sits beside it (archive survives vendor disappearance).

## Decision

### 1. What the family export contains

Every memorial owned by an active memorial grant can be exported by the keeper (owner) as a single machine-readable package plus a human-readable offline copy. The package includes:

- **Transcripts**: every talk-room turn the family is entitled to see, with speaker role, timestamp, and the question text as spoken.
- **Cited answers**: each answer with its per-claim citations, where citations reference approved records the family may read offline.
- **Source recordings**: recordings the family owns or that the subject authored, with provenance headers and IPTC-style content credentials (metadata only, no watermark — see ADR 0011 §2).
- **Consent and grant record**: heir attestation basis, `posthumous_voice` / `voice_replica` consents, the terms version, and the named-approver audit entries.
- **Memorial record at closure**: the closure/retirement snapshot (see ADR 0019), which marks the agent as ended and leaves a read-only memorial record.

The export is produced by a server workflow step, is content-addressed, and is served through a presigned download URL (`packages/services/src/exports.ts`). Export retention defaults to 7 days (`packages/contracts/src/exports.ts`, `packages/services/src/export-build.ts`).

### 2. The continuity commitment

Posthumous makes a written commitment to families, published alongside the export:

- **The archive survives vendor disappearance.** If Posthumous ceases to operate, the export above remains the family's archive and works without the product: transcripts and cited answers are plain text and JSON; recordings are standard media files; provenance headers travel with each file.
- **No advertising, no unsolicited outreach.** ADR 0018 records that Posthumous does not run ads, does not sell listener or subject data, and does not send unsolicited outreach to families. The export commitment reaffirms this: nothing in the archive is monetised by third parties.
- **Closure is dignified.** ADR 0019 records the closure/retirement flow that ends the agent and leaves a memorial record, so a family is never left with a ghosted service and no way out.
- **Free tiers stay free for a bereaved family.** A memorial that is active remains readable and exportable by its keeper regardless of any pricing change, and no memorial is deleted solely because a subscription lapses.
- **Export retention.** Exports expire after 7 days by default (`EXPORT_RETENTION_DAYS`) and are marked `EXPIRED` thereafter, so keepers should download promptly.

### 3. Boundaries

- Voice cloning and idiolect modelling stay within ADR 0007 and ADR 0011. Export includes recordings the family owns; it does not re-synthesise the subject's voice after vendor disappearance.
- No identity or death verification service exists (BUILD_STATE blockers), so production posthumous activation stays blocked until one does (ADR 0008 residual risk R-09). The continuity commitment applies to memorials that pass that gate.
- External worker steps (malware scanning, ffmpeg transcode, diarisation, archive expansion over memory limits) remain BLOCKED until a worker exists (ADR 0001). Export stays within Fluid-function limits.

## Consequences

- Families can keep a verifiable offline archive of a memorial, independent of Posthumous remaining in business.
- The export workflow and its validation tests become part of the release checklist; a release ships only when the export round-trips.
- A one-page family-facing summary of the commitment is published with the landing page (see reports/Spiritual memorial landing design for UX placement).
- Residual risk remains in EU/Vietnam/Australia labelling (ADR 0001 notes metadata-only meets the weakest external reading) and in the absent death-verification service (ADR 0008 R-09). Those are tracked separately.
