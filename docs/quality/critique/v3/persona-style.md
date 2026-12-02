# Critique v3: persona style, idiolect and conversation

Date: 2 December 2026. Scope: does a reply sound like the late person to the listener in front of them, in English and Vietnamese, without inventing facts? Read-only review. No code was edited.

Method: static reading of the files named below, a run of the 25 style unit tests (`packages/answer`, `vitest run`, all pass), and two probe scripts run from the scratchpad outside the repo (`.../scratchpad/probe/probe.ts` and `.../scratchpad/probe/route.ts`). The probes call the real functions and show the outputs quoted below. No live model call was made, so the v2 live numbers (28 turns) are quoted, not re-measured.

Prior critique status is in section (d).

---

## (a) Verdict and maturity score

**Verdict: not yet the person. It is a careful archive reader.**

Grounding is the strong part. Almost every spoken sentence is a verbatim sentence the person wrote or said, with evidence references, a drift check, and honest abstention. That protects against invented facts, and it is the right foundation.

The "sounds like them" layer is close to absent:

- The listener is not addressed. The only address is one prefix on sentence 1, and in production that prefix ignores who is listening (P3-1).
- Kinship is not modelled. There is no address map keyed by listener, and Vietnamese pronouns inside quotes stay the author's (P3-8).
- The idiolect is collected but mostly unused. Several extracted features are wrong (P3-4, P3-10).
- The persona does not converse. Greetings, "I miss you" and "Chào con" fall into archive retrieval and get a librarian's refusal (P3-5).
- The spoken form is not built. Speech text has no live consumer, speed is hard-coded, and the speech-rate metric is wrong (P3-12, P3-13).
- "Sounds like them" is not measured. The style judge is not wired into any gate, and 8 of the 10 style gates in `docs/quality/definition-of-done.md` have no code (P3-14).

Maturity score: **24 / 100** against world-class.

Basis (weights are my judgement):

| Dimension | Weight | Score | Reason |
|---|---|---|---|
| Grounded wording, honest abstain, disclosure | 20 | 70 | Verbatim quotes, drift check, abstain lines in third person |
| Listener address and kinship | 20 | 10 | One prefix, wrong listener in production, no map |
| Idiolect capture and use | 20 | 20 | Lists exist, several features wrong or unused |
| Conversation (greet, react, remember, ask back) | 15 | 15 | Refusal for emotion, no memory, no questions |
| Vietnamese register and kin | 10 | 10 | Language tag bug, no per-listener pronouns |
| Spoken form for TTS | 5 | 10 | Speech text not synthesised, no shaping |
| Measurement of likeness | 10 | 10 | No stylometry, unwired judge, hand-typed bench profiles |

The v2 score was 38 for human-likeness. I rate lower now because the v2 fixes that were shipped depend on listener relation, which production never supplies (P3-1), and because the test suite now encodes one of the v2 defects (P3-6).

---

## (b) Ranked gap table

Severity: **P0** breaks the persona for real listeners today, or breaks an invariant. **P1** is a major gap against "sounds like them". **P2** is polish or a later stage.

### P0

**P3-1. Production never passes the listener, so every listener gets the same address.**

- Evidence: `packages/services/src/talk.ts:384-401` calls `runTurn` with no `viewerRelation` and no `viewerScope`. `packages/answer/src/turn.ts:505-508` then sets both to `null`. `packages/answer/src/frames.ts:99`: `if (!viewerRelation?.trim()) return !BARE_KIN_TERMS.has(key);`. With no relation, any non-bare term is allowed, so a name or a kin phrase passes. Probe output: `listenerVocative(["con","em","mẹ","Chị Bích","Hà"], null)` returns `Chị Bích`. The listener-specific rules at `frames.ts:86-96` never run in production. The v2 bench passes a relation (`adapter-live.ts`), so the v2 fixes looked right there.
- Quoted result: `Chị Bích, I did not go back to Huế in 2004.` for any listener, including a daughter or a grandchild, whenever the approved profile's first non-bare term is that name.
- Impact: every family member is addressed as the sister Bích. This is the "never invent a relationship" rule (`prompts.ts:60`) broken in production.
- Fix: pass `viewerRelation` and `viewerScope` from the listener's declared relation in `talk.ts`. In `frames.ts:99`, return `null` when the relation is unknown. No vocative without a known listener.
- Measure: services-level test with an unknown listener expecting no vocative. ST-5 (wrong kin for the viewer's relation) at 0 across child, sibling and grandchild grants, run through `runTurn`, not through the helpers.

**P3-2. Model styling sees every address term, and drift accepts every address term.**

- Evidence: `packages/answer/src/style.ts:136`: `for (const term of profile.addressTerms.slice(0, 3)) notes.push(\`Address term: ${term.text}\`);` is not filtered by listener. `style.ts:144`: `allowedStyleTokens` returns all `addressTerms`, so `driftReasons` (`style.ts:147-172`) cannot reject a wrong kin term. The model prompt says `You may add one listed address term` (`prompts.ts:58`) and `Use a Vietnamese kinship pronoun … when that word is already … in the address terms` (`prompts.ts:61`).
- Quoted: the note `Address term: con` is sent for a sister or grandchild, and the drift check accepts a `con` added to sentence 2 or later.
- Impact: sentence 2 and later are the only lines the model writes, and they can take `con` for a sister. It is the same kinship tic v2 flagged, now reachable through the model path.
- Fix: build `styleNotes` and `allowedStyleTokens` from `addressAllowed(profile, scope, relation)` only. Drift should reject any kin token that is not the listener's allowed term.
- Measure: unit test with a fake router returning `con, …` on line 2 for a sister; expect the template line and a drift reason `address:con`. Counts of rejected kin tokens per 100 styled lines.

**P3-3. Vietnamese letters are tagged English, so Vietnamese features are lost.**

- Evidence: `packages/memory/src/idiolect/persona.ts:52-53` reads `spans?.[0]?.lang ?? "en"`. The only writer, `packages/memory/src/stories.ts:201`, writes `[{ language: validated.language, … }]`, with the key `language`, not `lang`. So every segment reads as `en`. The effect runs through `buildStyleProfile` (`build.ts:218-227`), which applies the English address lexicon to Vietnamese text (`vocative.ts:7-11`). It also reaches the answer language choice (`turn.ts:493`, `evidenceLanguages(…, profile.codeSwitching.languages)`).
- Impact: Vietnamese address terms, Vietnamese code-switching and the Vietnamese tokeniser are never used for production profiles. ADR 0010 §2 (answer language) is weakened because the profile's `codeSwitching.languages` holds only `en`.
- Fix: read the key the writer actually writes, and use one shared schema for `language_spans`. Fail closed: a missing language should exclude the segment from language-specific features, not default to `en`.
- Measure: a DB round-trip test writes a `vi` story and expects `codeSwitching.languages` to include `vi`. Count of segments with `language = "en"` on a Vietnamese corpus should be 0.

### P1

**P3-4. Address and filler extraction counts the wrong tokens.**

- Evidence: `packages/memory/src/idiolect/vocative.ts:20` treats position 0 as a vocative (`if (i === 0) return true;`). Probe on Vietnamese text: `Con gái tôi sinh năm 1948.` gives address `con`; `Mẹ sinh khi nào` gives `mẹ`; `em viết thư` gives `em`. Fillers use bare token matches (`build.ts:148`, `collectListedFeatures` with no position check). Probe: `Thư này là tư liệu giả … Ngày này tôi về Huế` gives filler `này:5`. The fixture letter `1981-03-22-dam-cuoi-vi.md:9` also carries the disclaimer `Thư này là tư liệu giả`, which is part of the authored corpus.
- Impact: `con`, `mẹ` and `em` are recorded as address terms even when they are the speaker's own subject or self-reference. `này` (a demonstrative) becomes the top filler, and it is what `styleNotes` sends to the model (`style.ts:137`).
- Fix: address terms only in vocative position (comma-delimited or before a listener-facing verb). Filler counts only when the token is not a demonstrative or copula (`này`, `đấy`, `thì`). Exclude system-disclaimer segments from the corpus.
- Measure: a labelled set of 200 Vietnamese sentences with vocative and non-vocative uses; precision of extracted address terms ≥ 0.9.

**P3-5. Greetings, grief and small talk fall into archive retrieval, and the reply is a refusal.**

- Evidence: `packages/answer/src/safety.ts:229` matches only a bare `hi|hello|hey|xin chao|chao`. `classify()` probe results: `"Mẹ ơi, con nhớ mẹ quá"` → MEMORIAL; `"I miss you Mum"` → MEMORIAL; `"Chào con"` → MEMORIAL; `"Chào mẹ"` → MEMORIAL; `"Thank you for talking to me"` → MEMORIAL; `"What would you tell me now?"` → MEMORIAL. A MEMORIAL turn with no evidence returns `That isn't in what the family saved to share.` (`templates.ts:66-67`, VI `Chuyện đó không nằm trong phần gia đình đã lưu để chia sẻ.`).
- Impact: the most emotional turns get a refusal. The planner has no conversation history (`prompts.ts:151-176` takes only the question and the pack), so the twin cannot remember what was said a turn ago.
- Fix: add a warm-turn route for greetings, thanks, missing, and "Chào con/mẹ" that returns a keeper-chosen real recording or quote, or a neutral third-person line. Do not compose a farewell: ADR 0010 §4 says a farewell never invents words. Keep a short history in the planner input for follow-ups.
- Measure: a 40-turn conversation fixture of greetings, missing and thanks. Pass if no reply is an abstain line and no reply invents a sentence. Human rating of "warm and in character" on 3 family reviewers.

**P3-6. The birth question shows and speaks the cousin's conflicting record.**

- Evidence: `packages/answer/src/conflict.ts:94-129`: `includeConflictSides(pack, props, _question = "")` ignores the question. `turn.ts:469` calls it on every turn. The planner prompt says the opposite: `prompts.ts:17` `Do not add a conflicting note unless the question asks which record is the single truth.` The test `packages/answer/test/unit/critique-v2-style.test.ts:107-146` asserts `expect(screen).toContain("1949")` and `expect(speech).toContain("1949")` for "When were you born and where?". The probe confirms: two props after `includeConflictSides`, the second being `My note says you were born in 1949.`
- Impact: the most common question becomes a dispute, and the spoken line is a cousin's note to a daughter (`conflictAttributedSpeak`, `templates.ts:157-169`, gives `Quang's note says 1949.`).
- Fix: gate `includeConflictSides` on `asksSingleTruth(question)` (already in `conflict.ts:74-81`). Rewrite the test to expect one prop for the birth question and two for the single-truth question.
- Measure: five birth or dates questions with a known conflict, expecting zero conflict props; the single-truth questions expecting two.

**P3-7. System copy is in the person's first-person voice, against the file's own rule.**

- Evidence: `templates.ts:5-7` says system lines "are not in the person's voice". Yet `templates.ts:61`: `"That isn't something my stories tell."` and `templates.ts:61` VI `"Những câu chuyện của tôi không kể điều đó."`. `templates.ts:104`: `"My letters and another family note disagree on this."`, VI `"Thư của tôi và một ghi chú khác trong gia đình không giống nhau về việc này."`. `templates.ts:204`: `"In my letter of {date}, I wrote:"`. The gap text `envelope.ts:91` and closing line `envelope.ts:197-205` use these lines on screen.
- Impact: the twin says "my letters" on a system line. That breaks the disclosure and the stated design. It also reads as a clerk, not a person.
- Fix: third-person system copy for gaps and disagreements, for example `The stories don't include that.` and `Two family records differ on this.` Keep the "I wrote" frame out of spoken text entirely, and use it only on screen if needed.
- Measure: a string lint over `catalogTexts()` that fails any first-person pronoun in a system line, in both languages.

**P3-8. Address is a prefix, not a relationship. Quotes keep the author's pronouns, so no sentence is addressed to the listener.**

- Evidence: vocative only on sentence 1 (`style.ts:197`, `address: index === 0`). `prompts.ts:16` forbids adding a name or date before a sentence, and `prompts.ts:18` says `First person stays as written.` The verbatim design means `tôi` stays `tôi` when the author is writing to a sister she calls `em`. The v2 run shows `em, này, Tôi không nhớ ngày tôi xuống sân bay.` (the `này` was filler). The research report asks for an address map keyed by listener relation with attested pairs (`reports/Voice twin cloning and idiolect.md:48, 65`). The code has no map: `profile.addressTerms` is a count list (`build.ts:264`), with no pronoun pairs.
- Impact: for a Vietnamese family listener, the subject speaks to nobody. Sentence 1 may say `Chị Bích, `, but the rest of the sentence still speaks as the author about herself. Grandchildren get no address at all (no `cháu` in any fixture letter).
- Fix: add a per-relation address pair (`self`, `you`) attested from the person's own letters, with the family's explicit choice as the fallback. Allow a constrained rewrite of only the second-person and kin tokens, checked by the drift check and by entailment. Do not change facts or dates.
- Measure: for each attested listener relation, the share of styled lines whose second-person and kin tokens match the pair. Target 100% on the fixture, with a human check of Vietnamese naturalness by a native speaker.

**P3-9. The style model rarely runs, and it never styles sentence 1. Most answers are the quote.**

- Evidence: `style.ts:195-202` templates sentence 1 with no model; `style.ts:209-214` gives `later` only for DIRECT non-deixis lines after index 0, and returns early when `later.length === 0`. `style.ts:199-203` sets `signature: false` and `filler: false`. A single-quote answer never calls the model.
- Impact: for most turns the spoken text is the person's sentence, with a prefix. That is not styling. Styling is also not the place where the voice would come from, because the quote is fixed.
- Fix: decide where the voice lives. Either allow a styled sentence 1 with drift, or add an entailment-checked paraphrase path in her idiom (ADR 0010 §2 already allows entailed paraphrases for translations, `language.ts:73-83`). Record the rate of styled lines per answer as a metric.
- Measure: share of answers with zero styled lines, by turn type. Currently by construction ~100% for single-quote answers. v2 measured 8 of 28 calls and 2 kept (not re-run).

**P3-10. Most extracted idiolect features are not used in generation, and one helper is dead code.**

- Evidence: `style.ts:131-140` (`styleNotes`) uses only sentence length (one sentence), address (3), filler (2), and signature (2). Not used at all: `questionRate` (`types.ts` in idiolect), `contractionRate`, `exclamationRate`, `selfReferenceTerm` (`render.ts:36`), `targetSentenceLength` (`render.ts:33-35`), `speech` (`build.ts:277-284`), and `discourseMarkers` (only in drift allowance, `style.ts:144`). `fillerAllowed` (`style.ts:45-49`) is never called, and `templateLine`'s `filler` option (`style.ts:72,76`) is never read. The research report asked for rates per 100 words (`reports/Voice twin cloning and idiolect.md:42`).
- Impact: the profile describes the person's speech but does not shape it.
- Fix: make `styleNotes` a rates-based brief that the model and the planner see: target length, question rate, filler rate per 100 words, contraction rate. Delete `fillerAllowed` or wire it up.
- Measure: for a held-out speaker's own sentences, the gap between generated and real rates on these features.

**P3-11. Signature phrases are raw n-gram counts, appended after the quote and never checked by drift. Low-fidelity profiles still use them.**

- Evidence: `build.ts:170-200` tallies 2 to 5 word n-grams with only a stopword-only filter and a leakage check (`tokenize.ts:40-47`). Background damping uses 13 phrases (`constants.ts:162-176`). The research report asked for Fightin' Words log-odds (`reports/Voice twin cloning and idiolect.md:44`). `style.ts:113-126` appends `${line.speakText} ${phrase}.` with no drift check. The two branches at `style.ts:118-125` do the same thing, so the quote guard has no effect. `signatureAllowed` (`style.ts:52-63`) returns null only for `NONE`, so `LOW` profiles (300 to 1,500 words, `constants.ts:5-6`) get phrases. The research report says phrases stay unset below about 1,500 words (`reports/…:44`), and `constants.ts:3` mentions a "not enough speech yet" state that the code does not have (grep finds the comment only).
- Impact: a fragment such as `… in the year.` can be appended to a quote as a non-sequitur. The rate caps in ADR 0010 §3 apply, but the content is never checked.
- Fix: phrases must be whole clauses from one segment, with log-odds against a background corpus. Use them only at `MEDIUM` or above. Run the appended text through `driftReasons`. Add the "not enough speech yet" state.
- Measure: ST-4 (phrase eligibility) and ST-3 (phrase rate ≤ 2× the person's rate), plus a human check that each phrase is a whole idiom.

**P3-12. The spoken form has no live consumer, the voice flags are matched by position, and speed is fixed.**

- Evidence: `speakText` has no consumer except the eval adapter (`adapter-live.ts:232-238`). The talk service only copies the voice flag (`talk-view.ts:86-93`, `voice: speech?.voice === "SPEAK"`), matched by index (`input.speech[speechIndex++]`, `talk-view.ts:89`). Any dropped utterance in `seal()` (`envelope.ts:91-126`) shifts every later flag onto the wrong line. TTS is only used for fixed previews (`services/voice.ts:1013`). Speed is hard-coded (`voice.ts:1005`, `speed: 1`), and `normalizeSpeechText` only collapses whitespace (`voice/sentences.ts:36-38`). The comment in `voice/tts.ts:18` says speed comes from the idiolect, but nothing passes it.
- Impact: the spoken line the listener hears is not built, so none of the spoken-form design is tested. Index matching is fragile.
- Fix: one `spokenText` per utterance, carried in the envelope with an id, and passed to TTS. Match voice flags by utterance id.
- Measure: a test that drops one utterance in `seal()` and checks the voice flags still align.

**P3-13. The speech-rate metric double-counts pauses, so the pause gate would fail.**

- Evidence: `packages/memory/src/idiolect/speech.ts:20-27` adds every gap of at least 200 ms to `spanMs`, then adds the whole utterance span, which already contains those gaps. Probe: two 500 ms words with a 500 ms gap, `speechMetricsFromSegments` returns `wordsPerMinute: 60, pauseRatio: 0.5`. The correct values are 80 words per minute and a pause ratio of 0.333.
- Impact: VO-5 (pause rate within 20% of the real speech, `definition-of-done.md`) would fail by about 50% for a speaker with normal pauses. The rate is also stored for use that never happens (P3-12).
- Fix: count the utterance span once. Pauses are the gaps inside it.
- Measure: unit test with the two-word example above, and a real 30 s read against the VO-5 threshold.

**P3-14. Likeness is not measured. The style judge is unwired, most gates have no code, and bench profiles are typed by hand.**

- Evidence: `packages/evaluation/src/eval/judge.ts:59` defines `judgeStyle`. Its only caller is a unit test (`packages/evaluation/test/unit/eval-judge.test.ts:63-65`). `eval/gates.ts:50-61` reports `style_preference` as "No human preference set was scored". In `docs/quality/definition-of-done.md:52-61`, ST-2 to ST-10 have no implementation. The only ST tests are ST-1 and ST-7 (`packages/answer/test/unit/style-safety.test.ts:21,30`). The bench profile is typed by hand (`packages/evaluation/src/bench/answer-models.ts:152-171`, `answer-live.spec.ts:~140`), not built from the fixture letters, which contradicts the v2 method note. Stylometry is absent: no function-word or character n-gram comparison, and no held-out stranger control (needed by ST-8).
- Impact: nothing in CI can say whether the output sounds like the person. The v2 human-likeness score is a rubric applied by hand to 28 turns.
- Fix: build the held-out split from the person's own letters and speech. Add a stranger control (another person's real speech, for example the Borman transcript for English, plus a Vietnamese stranger). Run ST-8 with function-word and character n-gram cosine. Wire `judgeStyle` into the eval report, but mark it as a proxy. Add a blind pairwise human check with family reviewers (ST-9).
- Measure: ST-8 ≥ 0.05 on held-out letters, ST-9 ≥ 0.70 on at least 90 trials. Both must be produced by code, not by a hand score.

**P3-15. The Helen (third-party) fix is verified only with a hand-built line.**

- Evidence: `critique-v2-style.test.ts:181-206` builds the `planVoice` input by hand, with `speakCandidate` already attributed. The v2 live run showed `d-helen-en` and `g-helen-en` abstaining. `prompts.ts:24-25` adds a search rule for non-subject units, but no end-to-end test exists, and the routing does not change.
- Impact: the one third-party story a family asks for may still be silent.
- Fix: a `runTurn` test with the Helen unit in the pack and the question `What did Helen say about Hobart?`. Expect `ANSWER` or `PARTIAL`, with the attribution spoken and the phone number kept on screen only.
- Measure: the fixture question set in `packages/evaluation/fixtures/eval/questions.en.jsonl`, the third-party subset.

### P2

**P3-16. Vietnamese deference, regional particles and code-switch are not used per listener.**

- Evidence: `ạ` and `dạ` appear only in the function-word list (`constants.ts:178-195`), with no per-listener rate. Regional particle sets are absent. `codeSwitching` is stored (`build.ts:285-291`) and used only for the answer language choice (`turn.ts:493`). The research report warns against regional averages (`reports/…:48`).
- Impact: deference and particle choice, which carry the kin relation in Vietnamese, are not part of the output.
- Fix: per-listener rates for `ạ`/`dạ` and the person's own particle set, counted only when the relation is known. Keep low confidence otherwise.
- Measure: rate of deference particles per 100 words to a child listener against the person's own rate.

**P3-17. Dates and numbers are not spoken in spoken form.**

- Evidence: `normalizeSpeechText` (`voice/sentences.ts:36-38`) does no number or date handling. Screen text such as `12 March 1948` is the spoken text when it is a quote. No Vietnamese digit reading is defined.
- Impact: TTS will read digits in its own way. The Vietnamese reading of years is not controlled.
- Fix: a per-language reader for years, dates and small numbers, applied to the spoken text only. The screen keeps the digits.
- Measure: a list of 50 dates in each language, read by the voice, checked by a native speaker.

**P3-18. Copy and chips sound like an assistant.**

- Evidence: `templates.ts:55`: `"Hello. Ask about a letter or a day the family saved."`. `suggest.ts:28`: `"Ask about the letter from ${title}."`, VI `Hỏi về thư của ${title}.`. `suggest.ts:33`: `"Ask about ${name}, in ${year}."`.
- Impact: the greeting and chips are a help-desk voice, not the person's.
- Fix: greetings from the person's attested salutations (P3-5). Chips phrased as questions a relative would ask, drawn from visible titles only.
- Measure: human rating of greeting and chips against the person's own register, 3 reviewers.

**P3-19. Humour, irony and story shape are lost.**

- Evidence: the planner picks one exact sentence per proposition, at most two (`prompts.ts:16, 30`). In the 1998 letter, `The department wrote that the roof is "almost new".` is the joke, and the v2 run dropped the quoted irony (`d-roof-en`). The idiolect has no narrative features (no openers, digressions or set phrases beyond n-grams, `build.ts`).
- Impact: a family member will hear the denial without the joke, and the storytelling style is not represented.
- Fix: keep the quote that holds the irony as one proposition. Add narrative features to the profile (story openers, digression rate, set-phrase rate), but measure them before using them.
- Measure: ST-6 (quote-first, ≥ 0.60) with a separate check that the joke survives for the labelled irony items.

**P3-20. Fixture hygiene and size.**

- Evidence: the fictional letters total about 473 words, which is LOW fidelity (`constants.ts:5-8`), and the disclaimers sit in the authored text (`1981-03-22-dam-cuoi-vi.md:9`, `1999-06-02-recording-hazards-en.md:3`). The Borman transcript is real speech, but it is used only for grounding questions (`public-record/borman/qas.jsonl`), not for style.
- Impact: the evaluation cannot tell a rich profile from a thin one, and disclaimers leak into the corpus (P3-4).
- Fix: a second, larger synthetic persona (at least 1,500 words, both languages) and a fixture-only exclusion for system disclaimers. Keep Borman for a stranger control.
- Measure: fidelity tier of each fixture, and the disclaimer count in the corpus (target 0).

---

## (c) Specific answers to the six questions

**1. Template, person's words, model-styled: how much, and does it read like a person?**

By construction, the person's own words dominate. In a single-quote answer the spoken text is a vocative (at most one term) plus the verbatim quote. There is no template prose except for deixis frames (`templates.ts:204-209`, for example `In my letter of {date}, I wrote:`), which add about 6 to 8 words. Model-styled text is only sentence 2 or later, and only when there is a second direct line (P3-9). The v2 run measured 8 model calls in 28 turns and 2 kept lines, and that has not been re-run.

It does not read like a person. It reads like an archive. The system lines are robotic and some are first person (P3-7). The greeting and chips are help-desk copy (P3-18). The verbatim quote is the best thing in the answer, and nothing around it reaches the same warmth.

Quoted template strings that do not sound human:

- `Hello. Ask about a letter or a day the family saved.` (`templates.ts:55`)
- `That isn't something my stories tell.` (`templates.ts:61`)
- `My letters and another family note disagree on this.` (`templates.ts:104`)
- `In my letter of {date}, I wrote:` (`templates.ts:204`)
- `Your {kin} wrote something different about this.` (`templates.ts:114`)
- `Ask about the letter from ${title}.` (`suggest.ts:28`)

**2. Idiolect profile: what is captured, what is used?**

Captured: address terms, fillers, discourse markers, signature n-grams, self-reference, sentence length, contraction, question and exclamation rates, speech tempo, code-switch languages (`build.ts:202-296`). Used in generation: address terms (unfiltered, P3-2), fillers (polluted, P3-4), signature phrases (appended mechanically, P3-11), and one sentence-length note. Missing: function words and character n-grams for stylometry, deference and particle rates by listener, pronoun pairs by relation, narrative features, humour, and stance. Few-shot exemplars of the person's real utterances are not used anywhere (grep finds none). Style transfer is a rewrite of verified sentences, constrained by drift. That constraint is sound, but the rewrite rarely runs (P3-9).

**3. Conversation behaviour.**

- Asks the listener back: no. The only questions are chips on abstain (`suggest.ts`).
- Remembers earlier turns: no. The planner sees only the question and the pack (`prompts.ts:151-176`). `signatureHistory` is the one session memory.
- Reacts emotionally: no. Feeling is blocked in drift (`text.ts:205-225`), so the twin cannot say "I miss you" either.
- Greetings, small talk, "I miss you", "what would you tell me now": route to archive retrieval (P3-5). Unanswerable questions get `That isn't in what the family saved to share.`, which is a clean system line but not in character.

**4. Vietnamese: pronouns, kin, register, regional.**

- Per-listener kin: a prefix only, and in production never bound to the listener (P3-1). Not modelled otherwise (P3-8).
- Register: the subject's own kin words are stored as address terms with wrong extraction (P3-4), and quotes keep `tôi`.
- Regional: none. Particles and deference are not per listener (P3-16).
- Translation: quotes stay in their language, and a caption says so (`templates.ts:98-101`). That is correct under ADR 0010 §2.
- Language tag bug (P3-3) makes Vietnamese profile features disappear.

**5. Spoken form for TTS.**

No live spoken form exists (P3-12). The speech path is preview-only (`services/voice.ts:1013`). There is no sentence-length shaping for speech beyond `exceedsSpokenCap` (`voice.ts:37-41`, 35 words). There is no pause-to-punctuation mapping and no number or date reader (P3-17). Speed is fixed at 1 (`voice.ts:1005`). The speech-rate metric is wrong (P3-13).

**6. Measurement.**

- Stylometry: none.
- Judge: `judgeStyle` exists and is not wired into any report (P3-14).
- Human: the v2 critique scored 28 turns by hand. `style_preference` in `gates.ts:50-61` is a placeholder.
- Gates: ST-1 and ST-7 have tests. ST-2 to ST-10 have no code.
- Fixtures: the subject's letters are about 473 words, and the bench and live tests type their own style profile.

---

## (d) Prior critique (v2) open items: were they fixed?

| v2 item | Status now | Evidence |
|---|---|---|
| Fix 1: false vocative and filler on sentence 1 | Partly. Filler removed from templates; listener blocks added for grandchild and sister. But production passes no relation, so the blocks never run. | `style.ts:72-81`, `frames.ts:70-74, 86-96`, `talk.ts:384-401` (P3-1) |
| Fix 2: birth question shows the cousin's conflict | Not fixed, and the test now encodes it | `conflict.ts:94`, `turn.ts:469`, `critique-v2-style.test.ts:107-146` (P3-6) |
| Fix 3: dated wedding quote is a clerk frame | Fixed | `frames.ts:127-137`, test at `critique-v2-style.test.ts:148-159` |
| Fix 4: screen and speech channels diverge, and style calls | Partly. `speakText` is now the screen text (`style.ts:111-126`). The bridge filter at `turn.ts:524` is dead code (no `bridge` is ever set). Call rate not re-measured. | `presentLines`, `turn.ts:524`, `voice.ts` (P3-12) |
| Fix 5: abstain and hello are first person or assistant | Partly. Abstain is third person (`templates.ts:64-68`), chips no longer say "stories say" (`suggest.ts`). But greeting and `My stories` remain, and `Chào con` still abstains. | `templates.ts:55, 61`, `safety.ts:229` (P3-5, P3-7, P3-18) |
| Fix 6: Helen's Hobart sentence | Not verified end to end. The test uses a hand-built line; the prompt has a new search rule, but no live run. | `critique-v2-style.test.ts:181-206`, `prompts.ts:24-25` (P3-15) |
| Fix 7: attested vocative per listener | Partly, and regressed in production. | `frames.ts:80-101`, `talk.ts` (P3-1) |
| Fix 8: a Vietnamese name alone does not make a sentence Vietnamese | Test present and passing | `critique-v2-style.test.ts:218-220` |

All 25 style unit tests pass. They pass on the defective behaviour (fix 2 and fix 7 in production), which is why they are not evidence of quality.

---

## (e) Top 5 changes to ship first

1. **Bind the listener in production (P3-1).** `talk.ts:384-401` must pass the listener's relation and scope. `frames.ts:99` must return no vocative when the relation is unknown. Add a `runTurn`-level test for an unknown listener and for each relation. This is the cheapest change with the largest effect.

2. **Make kin choice listener-scoped in the model path (P3-2).** Build `styleNotes` and `allowedStyleTokens` from `addressAllowed(profile, scope, relation)` only, and make drift reject any other kin token (`style.ts:136, 144`).

3. **Fix the Vietnamese language contract (P3-3) and the extraction rules (P3-4).** Read the `language` key the writer writes (`persona.ts:52`), fail closed on missing language, and count address terms only in vocative position. Add a DB round-trip test for a Vietnamese story.

4. **Gate the conflict on the question (P3-6), and make system copy third person (P3-7).** `conflict.ts:94` should use `asksSingleTruth`. Rewrite the test in `critique-v2-style.test.ts:107-146` to expect one record for the birth question. Remove "my letters", "my stories" and "I wrote" from system lines in `templates.ts`.

5. **Handle warm turns and build the measurement with them (P3-5, P3-14).** Route greetings, thanks, missing and "Chào con/mẹ" to keeper-chosen real lines or a neutral third-person line (ADR 0010 §4: no invented farewells). In the same change, add the stranger control and ST-8 so that the next critique can say whether anything sounds like her.

Not in the first five, but blocking any claim of "sounds like them": the voice flags matched by position (P3-12), the speech-rate metric (P3-13) and the address map (P3-8).

Probe files (outside the repo): `/private/tmp/claude-502/-Users-liamle--claude-spares-spare-F0C3S2/54957394-72d5-4eed-bfd0-c26f7fc1430e/scratchpad/probe/probe.ts` and `/private/tmp/claude-502/-Users-liamle--claude-spares-spare-F0C3S2/54957394-72d5-4eed-bfd0-c26f7fc1430e/scratchpad/probe/route.ts`.
