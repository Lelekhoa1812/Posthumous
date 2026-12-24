# ADR 0017: What listeners' words reach the keeper, and memory across visits

Date: 2026-12-23. Status: accepted (owner decisions by AskUserQuestion).

## Context

A platform audit found that listeners could mark an answer "not right" and nobody could see it, that the family had no
prompt to record more, and that nothing carried between visits (ADR 0016 §5: session memory only).

## Decisions

1. **Keeper sees the question and answer of a rating marked "not right"**, only when the listener was told so
   (`turn_feedback.shared_with_keeper`), and never who asked.
2. **Keeper sees questions the stories could not answer** (`turns.shown_to_keeper`), only for sessions opened by a
   client that shows the notice (`sessions.keeper_notice`). Safety replies, high-risk questions, greetings, ask-backs and
   failed searches are not story gaps and are never marked.
3. **One story prompt a week**: the newest unanswered question, else a life topic no published story mentions. No model
   call, nothing stored.
4. **Visit memory is opt-in and holds past questions** (`sessions.remember`). This amends ADR 0016 §5. Earlier visits'
   questions are shown to that listener as "Last time you asked". They are not given to the planner and are never
   evidence. "Forget" clears the flag on every visit, so no earlier one is used again; stored turns stay under normal
   retention and erasure.

No new tables: sessions, turns and turn_feedback already go with memorial erasure (migration 0058). The read path for the
keeper is one security-definer function that checks the keeper role (`app.keeper_listener_signals`, migration 0059).

## Also fixed in the same release

- Erasure failed for a memorial with any rated answer (migration 0058).
- A voice withdrawn by another heir could still be previewed, and cached clips outlived deletion or withdrawal.
- Enter sent a half-composed Vietnamese word. A failed second planning try said "not in the stories".
- Password reset by emailed code, a menu link to the security page, statement time limits, an hourly live-site check.

## Review before release (migration 0060)

A read-only review found that a safety reply rated "not right" would have been shown to the keeper, that the database did
not itself require the notice, and that the owner of a living person's memorial could read listeners' questions. A rating
now shares only from a session that showed the notice and never for a safety or neutral reply; the list is readable by
the person themselves, or by the owner once the death is recorded.

A clip still rendering at the moment of withdrawal is now removed after it is stored (2026-12-24, `guardedByteCache`).

## Not done

- Unanswered questions older than 60 days drop out of the keeper's list.
- The topic coverage check is a word pattern over published stories; it can ask about something already written.
