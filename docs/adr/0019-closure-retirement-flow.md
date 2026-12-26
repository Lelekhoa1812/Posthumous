# ADR 0019: Closure and "digital funeral" flow — ending the memorial agent with a keepsake record

Status: accepted (owner decision)

Supersedes: nothing. Closes gap item 5 in `reports/Memorial agent feature gaps.md` ("Closure and retirement flow: not found"). Builds on ADR 0010 §4 (memorial farewell and keepsake mode), ADR 0008 (posthumous owner activation), and ADR 0011 (voice revocation and suspension).

## 1. Context

Families need an exit path for a memorial that is dignified, reversible at first and irreversible later. Market products that closed (HereAfter, StoryFile) left families emailing support for their own recordings; Posthumous must not do that.

A closure flow ends generated modes, leaves stories, letters, original recordings and the life timeline available to the family as a keepsake, and then — after a grace window — deletes the voice clone at the provider and confirms deletion. It is not automatic. The keeper (owner or executor) chooses the date, writes the family note in their own name (never in the person's voice), and picks the farewell keepsake.

Closure is distinct from the instant safety freeze (`FROZEN`) used for disputes and misuse. A closure keeps the subject as `ACTIVE_MEMORIAL` and switches generated modes off; `FROZEN` suspends everything and is not a farewell record.

## 2. Decision

### 2.1 Who may close

Only the workspace `OWNER` or `EXECUTOR` may schedule a retirement, and only with step-up authentication (B01.4). A listener's own rest ("take a break") affects only that listener and never closes the memorial for anyone else.

### 2.2 The retirement moment — one transaction

At the scheduled date, one transaction:

1. Generated modes switch off.
2. Active sessions end at the next turn boundary.
3. The voice replica is `SUSPENDED`, not deleted.
4. `policy_epoch` is bumped.
5. An audit event and an outbox event are written.

Streams stop within 60 seconds. A playback token issued before the bump is refused after it.

### 2.3 Keepsake mode

After retirement the memorial home shows:

- Stories and the life timeline
- Original recordings with the `ORIGINAL_RECORDING` label
- The keeper's farewell note (written by the keeper, in their own name)

No generated speech plays in keepsake mode. The answer index requires a live memorial grant, so answer reads return empty in keepsake mode while the archive remains visible.

### 2.4 Notice period (default 14 days)

During the notice period:

- Listeners see a gentle banner with the retirement date.
- Each listener can have one last conversation.
- Each listener can download their own conversations.
- The keeper can export stories and original recordings.

### 2.5 Grace window (90 days)

After the retirement moment:

- The keeper can restore the twin during the window.
- Seven days before the window ends, the keeper gets a reminder and can extend it.
- After the window, the voice clone is deleted at the provider and the deletion is confirmed.

Full erasure (B08) remains a separate deletion flow, not part of closure.

### 2.6 Inactivity

There is no automatic retirement. After 12 months with no visits, only the owner receives one gentle check-in offering three choices: keep, rest, or retire. A workspace policy may change the period.

### 2.7 Schema

A new migration adds:

- A farewell record: scheduled date, state (`scheduled`, `retired`, `restored`, `erased`), keeper note, keepsake references, grace end.
- A listener rest preference.
- The keeper's spoken-language list (already partially in ADR 0010).
- A per-recording "share with family" flag.

Each change bumps `policy_epoch` when it changes, and the effective-mode resolver reads farewell state and listener rest.

## 3. Consequences

- Families get a real exit path: notice, a last conversation, downloads, a keepsake, then confirmed voice deletion.
- The voice clone is suspended at retirement, deleted at provider after the grace window — never deleted silently at the first click.
- Step-up authentication becomes a prerequisite for scheduling retirement and for deleting the voice.
- `FROZEN` stays the safety path; closure stays the dignified exit path.
- No automatic retirement: a memorial does not end while a family is still visiting.

## 4. Questions that need an owner decision

None outstanding. The notice default (14 days), grace window (90 days), inactivity check-in (12 months), step-up prerequisite, and suspended-then-deleted voice sequence follow ADR 0010 §4 and were accepted with it.

