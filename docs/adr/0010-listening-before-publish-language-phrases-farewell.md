# ADR 0010: Recordings before publish, answer language, signature phrases and memorial farewell

Status: accepted (owner decisions, 2026-12-01, AskQuestion `talk_before_stories`, `answer_language`, `catchphrases`, `retirement`)

## 1. Before the first publish: original recordings only

The owner chose `recordings_only`.

- Until the subject has a PUBLISHED snapshot, the listening room offers only the person's original recordings. It offers no generated answer.
- A recording appears only after the keeper marks it "share with family" and sets its audience. Uploaded voice samples are not shared by default.
- Playback uses the `ORIGINAL_RECORDING` disclosure. The server signs a short-lived range URL (60 s token lifetime).
- No greeting or other generated sentence plays in the person's voice before publish. A sentence without evidence never uses their likeness (invariant 4).

## 2. Answer language

The owner chose `listener_if_spoken`.

- The twin answers in the listener's language when the person is known to have spoken it.
- "Known to have spoken" means at least one of:
  - the subject locale;
  - a language the keeper declares on the memorial;
  - a language with approved subject-authored evidence in the style profile.
- Otherwise the twin answers in a language the person spoke. The UI may show a caption translation labelled as a translation. The translation is neutral text, not the person's voice.
- Exact quotes keep their original words and language.
- A sentence translated from evidence in another language is a paraphrase. It never takes the exact-quote fast path; it must pass entailment.

## 3. Signature phrases

The owner chose `auto`.

- A phrase is eligible only with at least 5 occurrences across at least 3 approved subject-authored segments.
- An eligible phrase contains no name, number, date or place.
- Rate caps:
  - at most one signature phrase per answer;
  - at most one answer in three per session;
  - never inside a quoted span;
  - never more than twice the person's own rate per 100 words.
- A phrase is style only. The drift check rejects any phrase use that adds content.
- The keeper sees the eligible phrases in the style review and can hide any phrase. This veto is a safety control. It is not a per-phrase opt-in.

## 4. Memorial farewell and keepsake mode

The owner asked for an enterprise-grade, most human-like design.

Principles, from grief-technology research (Hollanek and Nowaczyk-Basińska 2024, "Griefbots, Deadbots, Postmortem Avatars") and the critique in `docs/quality/critique/listener-keeper-ux.md`:

- **No digital haunting.** The twin never starts contact. There are no notifications, anniversary messages or reminders in the person's voice or name.
- **An ending is a choice, not a cliff.** People get notice, a last conversation and a keepsake.
- **Real words stay; generated speech retires.** Stories, letters and original recordings remain for the family after the twin retires.
- **A farewell never invents words.** The goodbye uses only real quotes or recordings that the keeper chose. The twin never composes a farewell message for the person.
- **Each person grieves at their own pace.** A listener's own choice affects only that listener.
- **Reversible first, irreversible later.** Deleting the voice at the provider and erasing data are separate, explicit steps with step-up authentication.

### Listener rest (personal)

- "Take a break": the memorial is hidden from that listener's home, and no suggestions appear. They can return at any time.
- "Say goodbye": the listener plays the keepsake the keeper chose (a real recording or quote). Generated talk then closes for that listener only. The archive stays open to them.

### Twin retirement (whole memorial; OWNER or EXECUTOR, step-up)

1. **Schedule.** The keeper picks a date (default 14 days of notice). The keeper may write a note to the family in the keeper's own name, never in the person's voice. The keeper picks the farewell keepsake.
2. **Notice period.**
   - Listeners see a gentle banner with the date.
   - Each listener can have a last conversation.
   - Each listener can download their own conversations.
   - The keeper can export stories and original recordings.
3. **Retirement moment.** One transaction:
   - generated modes switch off;
   - active sessions end at the next turn boundary;
   - the voice replica is SUSPENDED, not deleted;
   - `policy_epoch` is bumped;
   - an audit event and an outbox event are written.
   Streams stop within 60 seconds.
4. **Keepsake mode.**
   - The memorial home shows stories, the life timeline, original recordings with the `ORIGINAL_RECORDING` label, and the keeper's note.
   - No generated speech plays.
5. **Grace window: 90 days.**
   - The keeper can restore the twin during this window.
   - Seven days before it ends, the keeper gets a reminder and can extend it.
   - After the window, the voice clone is deleted at the provider and the deletion is confirmed.
6. **Full erasure** stays a separate deletion flow (B08).

### Inactivity

- There is no automatic retirement.
- After 12 months with no visits, only the owner gets one gentle check-in. It offers three choices: keep, rest or retire.
- A workspace policy can change the period. This lets an enterprise partner, such as a funeral provider, set its own rule.

### Distinct from the safety freeze

`FROZEN` remains the instant safety freeze for disputes, misuse or incidents. A farewell does not use `FROZEN`. The subject stays `ACTIVE_MEMORIAL`. A farewell record switches generated modes off. ABAC and the effective-mode resolver read that record.

## Consequences

- New schema: a farewell record (scheduled date, state, note, keepsake references, grace end), a listener rest preference, the keeper's spoken-language list, and a per-recording "share with family" flag. Each needs a new migration.
- The effective-mode resolver gains two inputs: farewell state and listener rest. Both bump `policy_epoch` when they change.
- Step-up authentication (B01.4) becomes a prerequisite for scheduling a retirement and for deleting the voice.
