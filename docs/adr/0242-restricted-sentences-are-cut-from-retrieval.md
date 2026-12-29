# ADR 0242: A restricted claim's sentence is cut from everything retrieval and replay can reach

Status: accepted (2026-12-29)

## Context

Restricting a claim set only the claim's `review_state`. The segment holding the sentence stayed APPROVED with NORMAL sensitivity. The immediate tombstone hid the current windows, but the next snapshot rebuilt each `SEGMENT_WINDOW` from the segment's full `native_text`, and `attachSegments` reloaded that text for claim units too. A listener could read the restricted sentence again. Two further paths had the same gap: audio of an older committed answer was synthesised without checking the policy epoch, and the persona style profile took phrases from those segments.

## Decision

- One helper (`redactRestricted`) removes every whole sentence that touches a restricted quote. If there is no quote, or it cannot be located, the whole segment is hidden. Offsets alone are not trusted, because evidence rows carry no segment version.
- The snapshot compiler applies it to segments that listeners could read, drops an approved claim unit whose own quote sits in cut text, and includes the restricted quotes in the snapshot fingerprint. Segments whose sensitivity already keeps them from listeners keep their text.
- Retrieval applies it again when it reloads segment text, using `app.restricted_quotes` (migration 0061). A redacted segment offers no original clip and keeps no context header, which can repeat the sentence.
- The recording still says the words. `app.restricted_audio` (migration 0062) returns the times of the restricted segments of an asset, and original playback is refused when the played range could include one: no clip times (the whole file would play), a restricted segment without times, an overlap, or a format that cannot be trimmed.
- Line audio of a committed turn is refused with `access_revoked` once the subject's policy epoch differs from the session's.
- The style profile takes nothing from a segment that supports a restricted claim.

## Consequences

- Answers for stories with a restricted claim change: they lose those sentences. Stories without one are unchanged.
- Cutting whole sentences can hide more than the quote itself. That is the intended direction of error.
- A recording with any restricted passage is no longer offered whole, so some original playback that worked before is refused.
- Known limit: a restriction follows the claim evidence. The same words repeated in another approved segment that the claim does not cite stay readable until that segment is restricted too.
- Stewards still read full text in the review desk and exports; only answer retrieval and replay are changed.
- Migrations 0061 and 0062 must be applied before this code is deployed. Production is not deployed while the live site returns HTTP 402.
