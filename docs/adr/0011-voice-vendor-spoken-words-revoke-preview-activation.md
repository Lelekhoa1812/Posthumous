# ADR 0011: Voice vendor, spoken words, listener removal, Preview split and voice activation

Status: accepted (owner decisions, 2026-12-01, AskQuestion `voice_vendor`, `voice_words`, `revoke_scope`, `preview_split`, `voice_activation`). Inputs: `docs/quality/critique/voice.md` and `docs/quality/critique/security-privacy.md`.

## 1. Voice vendor

The owner chose `fish_paid`.

- Fish Audio `s2.1-pro` (paid) is the only service that speaks to the family. `FISH_AUDIO_TTS_MODEL` defaults to `s2.1-pro`.
- `s2.1-pro-free` stays available to the voice bench only. Production code refuses it for memorial playback.
- New memorial clones use Fish only. ElevenLabs code stays for existing replicas, the reconciler and the orphan sweep. It does not create new memorial clones.
- When Fish fails, the room falls back to text and original recordings. It never switches to another vendor's clone, because a second vendor changes the likeness.
- A key enters the memorial pool only after a probe proves that it can call `s2.1-pro`. A key without paid credit stays bench-only.

## 2. Whose words the voice may say

The owner chose `own_words_only`.

- The text sent to TTS is a server string. No request field carries text for the voice.
- A sentence may play in the cloned voice only when every evidence unit behind it has `authoredBySubject = true`. That means the person's own recordings, or text that the keeper marked as written by the person.
- A sentence backed by a contributor story shows on screen with the teller's relation. The voice says a fixed bridge line from the server allow-list, for example "Your aunt shared a story about this. It is on your screen."
- A high-risk filter checks every sentence before TTS. These sentences stay text-only:
  - money, payments, bank or card details;
  - codes, passwords, one-time codes;
  - street addresses and phone numbers;
  - urgent requests to act ("send", "transfer", "call this number");
  - medical or legal instructions.
- The uploader may also approve. A second approver is not required, because most families have one keeper.

## 3. What a removed listener loses

The owner chose `talk_only`.

- Revoking a `MEMORIAL_TEXT` or `MEMORIAL_VOICE` grant ends talk at once. The same transaction suspends live sessions and bumps `policy_epoch` (unchanged).
- The answer index (`retrieval_units`, `unit_embeddings`) requires a live memorial grant for listeners in RLS. A missed `WHERE` clause then returns zero rows.
- Story reading through audience membership continues until the keeper removes that membership.
- Listener answer reads never include `RESTRICTED` or `HIGH_RISK` units. Stewards (owner, subject, executor, reviewer) keep full reads for review.
- An epoch bump aborts the provider call in flight. The client stops playback on the suspend event. A playback token issued before the bump is refused.

## 4. Preview split

The owner chose `split_now`.

- Preview gets its own Upstash Redis database, Mongo database and user, Neon Auth on the `test` branch, cookie secret, `CRON_SECRET`, object storage rule and one reserved Fish key.
- A production value never sits on the Preview target. A Preview credential cannot read or write production data.
- Until the split is complete, the threat model lists the shared stores as an open risk.

## 5. When the voice may switch on

The owner chose `strict`. The keeper may activate a voice only after all three checks pass:

1. **Clean cut.** The server proposes 60–120 s of one speaker. The keeper hears the cut and accepts it. Extra clean audio stays in storage for the match test only.
2. **Tone lines.** The tone carrier lines pass the round-trip transcript gate. The keeper plays each line.
3. **Subject match.** Speaker similarity between the clone and held-out real audio passes the threshold that the voice bench sets.

- A check that cannot run counts as a fail. For example, too little held-out audio means "not measured", and Activate stays locked. The screen says why and asks for more audio.
- A pass label alone never unlocks the voice.

### Amendment 2026-12-01: subject-match pass mark

The owner chose `genuine_level` (decision board "Voice pass mark").

- **Rule.** Every probe line must score at least the person's own floor. The floor is the lowest speaker similarity among the person's held-out real windows, scored against the same reference. The median does not count. One line under the floor fails the check.
- **Evidence** (`docs/quality/critique/v2/voice.md`, SpeechBrain ECAPA): Borman's own held-out windows score 0.750 at the lowest and 0.846 at the median. A different man (Schirra) scores 0.232 at most. Today's Fish s2.1-pro clone of Borman scores 0.591 at the lowest and 0.730 at the median, so it fails this rule.
- **Not measured.** Too few held-out windows means no stable floor. The result is `speaker_not_measured`, and Activate stays locked.
- **Replaces** the earlier fixed floor of 0.25 that was applied to the median.
- **Consequence.** Most clones made today stay locked. Families get captions and original recordings until likeness improves through a better reference cut, more clean audio, or vendor settings. Raising clone likeness is now the voice priority.

### Amendment 2026-12-02: window length

The owner chose `same_length` (decision board "Voice pass mark: what counts as one window").

- **Rule.** Each probe line is scored against held-out slices of that line's own length, within half a second. A whole recording is not one window. One long recording may be cut into these slices.
- **Evidence** (`docs/research/voice-speaker-window.md`, SpeechBrain ECAPA, no new synthesis). Whole recordings fail 67 of 74 of Borman's own short slices (90.5%, Wilson 81.7–95.3%). Same-length slices fail 2 of 74 (2.7%, Wilson 0.7–9.3%). Other men stay under the floor in both cases (0 of 69). The stable count is 25 to 71 slices by length, which is 35 to 77 seconds held out. A 20 second hold is not enough.
- **Not measured.** Fewer slices than that length's stable count stays `speaker_not_measured`. Activate stays locked.
- **Replaces** treating each whole held-out recording as one window (commit f2bb627, minimum 14 recordings).
- **Consequence.** The family needs about two to two and a half minutes of clean speech, not fourteen separate recordings. The landing line that says thirty seconds is wrong and must change with this rule.

### Amendment (2026-12-02): probe lines under 3 seconds

The product owner decided this on 2026-12-02.

- **Rule.** Speaker likeness is judged only on probe lines of 3 s or more (`SPEAKER_MIN_PROBE_MS = 3000`, `packages/voice/src/speaker.ts`). A probe line shorter than 3 s is excluded from the likeness decision. It is still scored for tone and round trip, as before. Each excluded line is reported as `too_short_for_likeness`.
- **Genuine-level rule unchanged.** Every probe line of 3 s or more must still reach the lowest held-out score of its own length, scored against the same reference. The 0.25 floor, the window counts and the round-trip bars are unchanged.
- **Not measured.** If fewer than `SPEAKER_MIN_LIKENESS_LINES` (1) lines of 3 s or more remain, the speaker criterion is `not_measured` with reason `too_short_for_likeness`. It is never a pass, and Activate stays locked.
- **Reason.** ECAPA speaker-embedding scores on very short audio are unstable. The short Vietnamese tone-carrier lines were blocking activation unfairly, which is not what the likeness check is for.
- **Replaces** nothing. This narrows which probe lines the likeness rule applies to. Earlier sections are not rewritten.

### Amendment (2026-12-02): per-voice Fish model

- **Rule.** At activation, a Fish voice with no recorded model is probed with `s2.1-pro` and with `s3-pro`. Both probes use the same reference cut, the same held-out windows and the same probe lines as the quality gate. The fastest model whose round trip and speaker likeness both pass is recorded on the replica (`replicas.fish_model`). A tie goes to `s2.1-pro`. If no model is eligible, or a probe cannot run, `s2.1-pro` is recorded. A null value means `s2.1-pro`.
- **Likeness unchanged.** The genuine-level rule, the 0.25 floor, the window counts and the round-trip bars are not changed. `s3-pro` gets no easier test.
- **Playback.** Preview and memorial spoken lines use the replica's recorded model. The paid-model check still runs on every memorial call (`assertMemorialFishModel` admits `s2.1-pro` and `s3-pro` only). `s2.1-pro-free` stays bench-only.
- **Evidence.** `research_notes/voice-bench/fish-model-ab.json` (bench voice, not measured through the activation probe): `s3-pro` median total 686 ms against 1,655 ms for `s2.1-pro`, and a better round-trip result. Its Vietnamese speaker similarity is lower (median 0.563 against 0.703), so `s3-pro` is expected to fail likeness more often. The per-voice probe decides, not the bench median.
- **Cost.** Activation now makes one probe per model per probe line in each spoken language. Each probe uses Fish characters. The extra spend is not yet measured on a live voice.
- **Not done.** No live probe has run. Whether the reference cut rebuilt at activation hashes to the stored cut has not been checked on real data. When it does not, activation keeps `s2.1-pro` and no probe runs.

## Consequences

- The family hears one consistent voice. Cost moves from zero to the Fish paid rate.
- A planted contributor sentence cannot play in the person's voice. Some real family stories become text-only in the room.
- A removed listener keeps the stories they were shown. Talk ends at once.
- Preview needs one-off set-up work for each store.
- Activation takes longer. A wrong tone or a wrong speaker cannot reach the family.

## Amendment 2026-12-03: free Fish model by default

Fish's pricing docs (checked 2026-12-03) list `s2.1-pro` and `s3-pro` at $15 per million UTF-8 bytes. The `s2.1-pro-free` window ended (its blog's last stated date was 30 November 2026). The only $0 model is `s3-pro-free`, under fair-use limits and without `latency: "low"`. The project runs on free tiers, so (user decision 2026-12-03):

- Memorial speech defaults to `s3-pro-free` and asks it for `latency: "balanced"`, the lowest it accepts.
- Paid models (`s2.1-pro`, `s3-pro`) are refused unless `FISH_AUDIO_ALLOW_PAID=1`. With paid use off, the activation probe tests only `s3-pro-free`, and a replica that recorded a paid model speaks with `s3-pro-free`.
- With paid use on, the per-voice rule of the 2026-12-02 amendment applies across all three models, and a tie goes to `s3-pro-free`.
- Open: likeness and Vietnamese tone on `s3-pro-free` have not been benched; the earlier A/B covered `s2.1-pro` and `s3-pro`. The `s1` model retires on 31 December 2026 and is not used here.

## Amendment 2026-12-20: Vietnamese held-out hold

Found while testing the talk room on a local test branch with a synthetic Vietnamese speaker (macOS `Linh`, no real person). The strict gate returned `too_few_windows` (11 windows against the 25 needed) twice, with 142 s and then 219 s of clean speech, so more recordings did not help.

Cause: windows are cut without overlap and as long as each probe line. The 77 s hold was sized for lines up to about 3 s (2026-12-02 amendment), but Vietnamese probe lines run 4 to 7 s. 77 s gives 11 windows of the longest line, and no Vietnamese voice could be measured, so none could be activated.

Decision (product owner, 2026-12-20): hold out more audio when Vietnamese will be spoken.

- Held-out hold for a voice that speaks Vietnamese is 200 s (`HELD_OUT_MIN_MS_VI`). English stays at 77 s. A first try at 165 s was measured: 22 windows from 15 s takes, because each held-out piece drops its remainder. 200 s gives 26 from 15 s pieces, and more from longer files.
- Clean speech needed for a Vietnamese voice is 60 s cut + 200 s hold = 260 s (was 137 s). The overview reports the amount for the languages the voice will speak.
- The 25-window minimum and the 0.25 similarity floor are unchanged. A shorter hold is still `held_out_short` and not measured, never a pass.

## Amendment 2026-12-22: narrator lines in her voice (owner decision)

The owner confirmed that her cloned voice may speak the narrator lines of ADR 0016 §10, not only her own words and the fixed catalogue lines. Section 2's `own_words_only` is relaxed as follows:

- Her voice may speak a narrator sentence only when all of these hold. It passed the composer's server checks and the separate entailment reading. It cites approved evidence. It is not high-risk speech. It is within the spoken length cap. It does not carry the listener's wording into her voice (`questionReachesSpeak`).
- Free text still never reaches the voice. There is no endpoint that speaks text the listener supplies, and the narrator line is a server string bound to the quotes it cites.
- The AI label stays on every playback, and the terms confirmation and heir attestation (ADR 0007) are unchanged.
- The narrator speaks of her in the third person ("Mẹ bắt đầu dạy năm 1988"). First-person words in her voice still come only from her own lines.
