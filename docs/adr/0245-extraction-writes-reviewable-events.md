# ADR 0245: Extraction writes events that are reviewed with their story

Status: accepted (2026-12-29)

## Context

The `events` and `event_claims` tables existed since migration 0004 and nothing wrote them (B04).

## Decision

- The extraction reply may carry `events`: a title, a type and the positions of claims in the same reply. The model supplies no dates.
- Code keeps an event only when at least one of its claims passed validation. Dates come from those claims: earliest start, latest end, coarsest precision. Undated claims leave the event undated.
- Events are written PENDING with their claim links and an `EVENT` review item (migration 0063).
- The review desk lists a story's pending events with their title and date. Each needs a decision, sent with the story decision, which bumps the policy epoch.
- An event never outlives its claims: a restricted claim restricts it, a rejected claim rejects it, and leaving the story out rejects every event. Restricting a claim later restricts its events too.
- A corrected claim is linked to the events that cited the old wording.
- The prompt version is `claim-extraction-v3`.

## Consequences

- Retrieval does not read events, so answers are unchanged. Using them in answers needs its own decision and an eval run.
- Places are not extracted (`place_entity_id` stays null).
- How often the live models propose events, and how well, is not measured.
- Migration 0063 must be applied before this code is deployed.

## Added after the first eval of this change

The `v3` prompt changed the extraction config hash, which is part of the job key. Both job lookups used the current key only, so re-adding a story saved under `v2` failed with `story_job_missing`, and a story still queued at deploy time would have failed with `extraction_job_missing` and never been extracted. The eval stopped on the first of these. Both lookups now match the job queued for the asset version under any config. A finished job is replayed, not run again: a prompt change does not re-extract old stories.

