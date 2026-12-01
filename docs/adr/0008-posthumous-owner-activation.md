# ADR 0008: Memorials for people who died without enrolling

Status: accepted (owner decision, 2026-12-01)

## Context

BUILD.md assumes the subject enrols while alive and authorises a memorial before death. The owner's main use case is different: a family member builds a memorial for a parent who has already died and never used the product. The lifecycle had no path for this. A DRAFT subject could only enrol (which needs the person) or be deleted.

The owner was asked how such a memorial should go live (AskQuestion `posthumous_path`) and chose **immediate**: the memorial opens as soon as the workspace owner confirms the short terms, with no reviewer step.

## Decision

1. **Death attestation.** The workspace OWNER may record, once, that the person has died (`subjects.deceased_attested_at`, `deceased_attested_by`). The database guard allows it only while the subject is DRAFT, only by the current owner (or the privileged owner connection), and never while a SUBJECT seat is active. An attested subject can never enrol and never gains a SUBJECT seat.
2. **Owner acts for the person.** ABAC gives the OWNER the steward actions (manage consent, provision and suspend the voice, contribute, archive and memorial access, sessions, `open_posthumous`) only when `deceasedWithoutPriorAuthorization` is true, which comes from the attestation. A living subject keeps sole control of their own consent.
3. **New lifecycle edge.** `DRAFT --open_posthumous--> ACTIVE_MEMORIAL`, guarded in core (`death_not_attested`) and in SQL: attestation present, global flag `posthumous.owner_activation` enabled, and `posthumous_text` consent ACTIVE. The edge bumps `policy_epoch`, audits, and emits `subject.activated`.
4. **Terms confirmation is the consent record.** `openPosthumousMemorial` records the owner's confirmation as `posthumous_text` consent (and `posthumous_voice` plus `voice_replica` when the voice is included) at the next version, PENDING → VERIFIED → ACTIVE, with `basis: owner_for_deceased` and the terms version. Everything happens in one transaction with the transition.
5. **Kill switches.** `posthumous_replica_exception` in `config/limits.yaml` (ABAC) and the database flag `posthumous.owner_activation` each stop new posthumous memorials on their own.

## Consequences

- Residual risk R-09: a false death claim. An owner could attest that a living person has died and open a memorial with their voice. Controls: owner-only, one-time, audited attestation; the person can contest through an authority case; the kill switches; AI labels on every voice playback. No identity or death verification service exists (see BUILD_STATE blockers), so production activation stays blocked until one does.
- Residual risk R-10: no step-up. Email one-time-code step-up (B01.4) is not built, so `attestDeath` and `openPosthumousMemorial` do not require it yet. They must require it when B01.4 lands.
- The two-reviewer activation quorum still applies to living subjects. The posthumous path skips it by owner decision.
