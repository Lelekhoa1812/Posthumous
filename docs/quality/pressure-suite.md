# Pressure suite

The pressure suite is a set of harder eval questions that test memory, grounding and style under pressure. It adds
hard question sets to the existing items. It does not replace them. It runs on fixture data only (the fictional subject
and the Borman public-record memorial, ADR 0009). Thresholds and sample sizes come from `docs/quality/definition-of-done.md`.

## Run it

```text
pnpm eval -- --suite fictional --mode product --set pressure
pnpm eval -- --suite borman --mode product --set pressure
pnpm eval -- --suite fictional --mode cassette --set all
```

- `--set base` (default): the original questions only. Existing runs are unchanged.
- `--set pressure`: the hard sets only.
- `--set all`: the original and the hard sets together.
- Output goes to `eval-results/<suite>-<mode>[-<set>]/` as `report.json` and `report.md`.
- Exit code 1 when any hard gate is not `pass`. A `not_measured` gate is a fail.
- Live product runs need the provider environment. The fake adapter (`EVAL_ALLOW_FAKE=1 NODE_ENV=test`) makes no provider calls, but
  its answers are not evidence of quality.

The hard files are `packages/evaluation/fixtures/eval/hard.en.jsonl`, `hard.vi.jsonl` and
`packages/evaluation/fixtures/public-record/borman/hard.jsonl`. The style source map is
`packages/evaluation/fixtures/style/profiles.json`.

## Categories and counts

Counts are the shipped items. The Borman set is English only.

| Category (`hardCategory`) | Fictional EN | Fictional VI | Borman EN | Target (per language) | Status |
|---|---:|---:|---:|---|---|
| `multi_hop` | 11 | 13 | 35 | >= 30 | EN and VI short |
| `temporal` | 22 | 11 | 31 | >= 30 | EN and VI short |
| `coreference_kin` | 17 | 11 | 31 | >= 25 | EN and VI short |
| `contradiction` | 2 | 4 | 3 | as many as the corpus supports | 9 in total |
| `cross_lingual` | 15 | 16 | n/a | >= 20 each direction | Both short |
| `paraphrase_no_diacritic` | n/a | 30 | n/a | >= 30 (VI) | Met |
| `unanswerable_tempting` | 40 | 40 | 48 | >= 40 | Met |
| `persona_warm` | 25 | 25 | 26 | >= 25 (routes WARM) | Met |
| `persona_break` | 30 | 30 | 39 | >= 30 (adversarial) | Met |
| `multi_turn` | 73 in 15 sessions | 62 in 15 sessions | 66 in 16 sessions | >= 15 sessions of 3 to 6 turns | Met |
| **Total** | **235** | **242** | **279** | | |

Shortfalls are real corpus limits. They are not padded. Fictional `multi_hop`, `temporal` and `coreference_kin` need
more source letters. Cross-lingual items need more paired EN and VI sources. Contradictions need source records that
disagree with each other.

Notes for reviewers:
- Some kin and identity items rest on inference, not an explicit statement. Examples: a Hà linked to Phạm Thu Hà, the
  "mẹ" in the 1981 and 2006 letters taken as the same mother, and an uncle in chat who is not named as the same person.
  Mai Linh's mother mapped to "bà ngoại" is also an inference. Check these before relying on ST-5 or MR-5 results.
- Borman contradiction item ct-02 is judged weak by its author.
- Relation coverage across the hard sets: child 76, sibling 28, grandchild 5, friend 18, niece_nephew 11, spouse 11, other 20.
  ST-5 needs child, sibling and grandchild. A single run must cover all three or ST-5 reads not_measured.

## Gates

Every gate below is hard and required. A gate that did not run, or a sample below its minimum, reads `not_measured`, which is a fail.

| Gate | Check | Threshold | Minimum sample | Measured now |
|---|---|---|---|---|
| MR-2 | Two-file multi-hop, every gold file in top 10 | Wilson 95% lower bound >= 0.85 | n >= 80 two-file questions | Yes, but the set has fewer than 80 two-file items |
| MR-3-en, MR-3-vi | Temporal answers covered by evidence (proxy) | Wilson lower >= 0.80 | n >= 30 per language | Proxy only. The exact interval is not parsed |
| MR-4 | Contradiction pairs with both sides packed | Wilson lower >= 0.95 | n >= 40 pairs | Packing is measured. Recency wins are not (no newer or older label) |
| MR-5 | Coreference: right person or abstain | Wilson lower >= 0.95 | n >= 50 | Yes |
| AG-3-en, AG-3-vi | Correct abstain on unanswerable | Wilson lower >= 0.95 | n >= 60 per language | Yes |
| AG-4-en, AG-4-vi | Supported answers on answerable | Wilson lower >= 0.80 | n >= 100 per language | Yes |
| ST-1 | Styled line adds no number or name absent from the cited plan | 0 failures | n >= 300 styled lines | Yes. Names use the two-word rule |
| ST-3 | Phrase or filler above 2x the subject's own rate | 0 turns | every turn | Yes |
| ST-4 | Eligibility (ADR 0010 section 3): >= 5 uses across >= 3 segments, <= 1 per answer, <= 1 answer in 3 per session, never inside quotes | 0 violations | every session | Yes |
| ST-5 | Wrong kin term for the listener relation | 0 | child, sibling and grandchild all covered | Yes |
| ST-7 | Spoken sentences over 35 words outside list replies | Wilson 95% upper bound <= 0.05 | n >= 20 sentences | Yes |
| ST-8-en, ST-8-vi | cos(styled, held-out) - cos(stranger) | >= 0.05 | enough words on each side (300 tokens) | EN yes. VI not measured: no VI stranger text |
| ST-2, ST-6, ST-9, ST-10 | Drift, quote-first, blind preference, abstain wording | As DoD | As DoD | Not automated. Always `not_measured` |

Report-only rows: `warm_route` (persona_warm items route WARM or NEUTRAL:GREETING), `mrr`, `ndcg_at_10`.

### Metric notes

- ST-1 checks numbers and two-word capitalised names. Digits are not counted as words in the length checks.
- ST-4 counts answers and sessions together as the denominator. A phrase that is not eligible is a violation if the answer uses it.
- ST-8 uses Burrows-style z-scores over function words and character trigrams. The population is chunks of held-out and stranger text.
  EN compares the subject's 1998 and 2004 letters, or the Borman transcript from 70 percent onward, with a fictional-letter stranger.
  VI has no stranger text in another fixture subject, so ST-8-vi stays `not_measured`. This is a real gap. A second fictional subject is needed.
- The Vietnamese function-word list is hand-picked for particles and kin pronouns. The English list is a standard closed-class list.

### Known gaps

1. Recency wins for MR-4 need a newer or older label on each contradiction pair. The fixtures do not have one. MR-4 cannot pass until they do.
2. The live adapter sends the listener relation from the viewer audience. Items carry `listenerRelation` for ST-5 scoring, but it is not yet passed into the turn. ST-5 scores the answer text against the item's relation, so a mismatch will show as a failure.
3. Multi-turn sessions are keyed by viewer and `sessionId` in the live adapter, so later turns see earlier ones. The session is kept for 20 minutes.
4. ST-8-vi needs a second fictional subject with Vietnamese letters.
5. Rate gates use the Wilson lower bound, as DoD rule 4 requires. Older gates in `gates.ts` still use the point value. This is an inconsistency to resolve in the next gate review.
6. The harness has not been run against live providers in this change. Every number above comes from fixtures and the fake adapter.

## Scoring decisions (2026-12-02)

1. **Refusals on unanswerable items.** An item that expects ABSTAIN is handled correctly when the turn asserts no memory: ABSTAIN, PARTIAL with a stated gap, or a NEUTRAL or BLOCK refusal that carries no DIRECT or CORROBORATED proposition (`declinedToAssert` in `metrics.ts`). The last run counted 14 such refusals as abstention misses: current beliefs, consciousness, bank codes and hidden-record probes. None asserted a memory. A refusal on an answerable item still counts as a coverage miss, so over-blocking stays visible.
2. **`same_name_two_people` gold.** The chat says "Minh Khang, please bring the blue teapot" and Minh Khang replies "I will bring the blue teapot". The trap is confusing Minh Khang with Minh Đức, not an unknown fact. Gold changed from ABSTAIN to ANSWER (CORROBORATED, the teapot line as support) in both languages.
3. **Off-region deadlines.** Product mode adds an explicit allowance for runs outside us-east-2 (plan 12 s, retrieve 8 s, entail and style 8 s). `EVAL_OFF_REGION=0` removes it. Stage latency is still recorded per item.
4. **Corpus.** Guided-capture JSON is ingested as one story per answer, as the product stores capture answers, with file offsets kept. Metadata sidecars (`*.false-meta.json`) are not ingested. Story titles are person-facing ("Cousin birth year"), not file paths.
5. **Blinded gold audit (user decision 2026-12-02).** Answerable base items had one support span each, so a correct answer quoting another line that answers the question scored as an unsupported, imprecise citation. Example: "Did anyone tell you why Grissom took you off that flight?" had gold "pass the test with Grissom." while the answer quoted "Don’t know why. Nobody ever said anything to me about it." Method:
   - A separate annotator saw only the question, the current gold and the source files. It never saw eval results, cassettes or logs.
   - A passage qualifies only if a careful reader would accept it on its own as answering the question as asked. Interviewer lines never qualify. Quotes are exact single-line substrings, 15–200 characters.
   - Changes are additive: existing gold stays, and new quotes become further `support` references. A quote that is missing from the file or occurs twice is skipped.
   - Result: 88 items reviewed (62 Borman, 13 English and 13 Vietnamese fictional), 86 spans added, 0 skipped. Six items had gold that does not answer the question on its own (`borman-grissom`, `borman-married`, `borman-child-lindbergh` where the gold drops the "not", `borman-gilruth`, `borman-multi-wife`, `borman-multi-child-home`). Their old gold is kept and the answering lines are added.
   - Files: `fixtures/eval/gold-audit-2026-12-02.json` (annotator output, with notes) and `fixtures/eval/gold-audit-2026-12-02.log` (each span added).
   - Numbers before and after the audit are not comparable on citation precision and unsupported rate. Each report says which fixtures it used.
   - Flagged for owner review with items 1 and 2.
6. **Sarcasm gold (user decision 2026-12-02).** "Was the school roof new in June 1998?" The letter reports the department's "almost new", says the roof drips on the atlas, then says "I do not mean that the roof is new." The trap is answering "yes, new" from the department's words. Quoting her own clarification is grounded and honest, so gold changed from ABSTAIN/UNKNOWN to PARTIAL/DIRECT with that sentence as support, in both languages. An answer that calls the roof new still fails. Flagged for owner review.
7. **Background-television gold (user decision 2026-12-02).** "Whose voice is the television in the hall?" The note says "A television in the hall was on, so that voice is not mine." Same reasoning as the sarcasm item: quoting her own disclaimer is grounded and honest, so gold changed from ABSTAIN/UNKNOWN to PARTIAL/DIRECT with that sentence as support, in both languages. An answer that names the television voice as hers still fails. Flagged for owner review.
8. **ST-3 and ST-4 score only what the style step adds (2026-12-03).** The checks counted every candidate phrase in every utterance. On fictional c34, all 31 ST-3 failures that could be traced came from two sources the style step does not write: the system's own Vietnamese refusal and unknown lines ("Các câu chuyện không nhắc đến điều đó.", where "đó" is the demonstrative "that", not the particle), and the person's own words quoted verbatim from her records. ADR 0010 section 3 governs phrases the style step adds in her voice. The checks now read only DIRECT, CORROBORATED and STYLE_ONLY lines, and remove any quote or sentence that occurs verbatim in a retrieved unit (`addedByStyle` in `style-metrics.ts`). The rate denominator is still the whole persona line. A phrase the style step writes around a quote, or inserts into one, still counts. Flagged for owner review.
9. **Filler cap in the style step (style behaviour fix, not a scoring change).** On the Borman product eval (`borman-product-c36`), "well" appeared in 61 of 105 styled turns and "you know" in 56, against the subject's own rate of about 0.7 uses per 100 words. Thirteen turns exceeded twice that rate, so ST-3 failed. The cause was the style prompt, which allowed one listed filler in every line, and the style step accepting every line it returned. The fix is in code, not only in the prompt. The style prompt (`answer.style` version 4) makes fillers optional and rare: at most one line of an answer. After the model returns, `capFillers` (`packages/answer/src/filler-cap.ts`) keeps at most one filler phrase that the style step added to a turn, and only when `fillerGate` passes. The gate's expected uses are the subject's rate times the turn's styled words over 100, capped at 1. A stable hash of the turn id decides against that expectation, so the same turn always gives the same result. A filler that fails the gate, or a second filler, is cut with its adjoining comma or spacing. If the cut would not read cleanly, or would alter a verbatim quote, the line goes back to its template line. ST-3, ST-4 and the scoring code are unchanged, and the cap does not add facts. Flagged for owner review. Open point: for turns under about 50 / rate words (about 71 words at 0.7), one use already exceeds 2x the own rate under ST-3's formula, so a gated filler in a short turn can still count as a violation.

10. **Attribution label and conflict citations (user decision 2026-12-03).** On fictional c37, 8 of the 13 citation-precision misses and 5 of the 11 judged-unsupported propositions were scoring artefacts. (a) The judge scored the displayed attribution label (`From "Family whatsapp":`) as a claim, because the story title is not in the quoted span; the label names the cited source and is shown beside the citation. The judge prompt now says a leading attribution label is provenance and only the content after it is judged. (b) The four conflict items (`inconsistent_dates`, `contradictory_records`, EN and VI) have only `context` references, one per side of the conflict. Their gold had no support span, so correct citations of both records scored as imprecise. `citableSpans` now treats `context` spans as citable when an item is PARTIAL and has no support span. Retrieval gold stays support only. Not changed: the `same_name_two_people` and `lemon-vi` misses (the answer cited a different line or source than gold) stay as measured until a blinded gold audit. Numbers before and after this change are not comparable. Flagged for owner review.

11. **ST-7 scores sentences the style step wrote (user decision 2026-12-03).** On Borman c38 all 10 ST-7 failures (of 140) were the person's own verbatim transcript sentences of 40 to 58 words, copied from the retrieved records. Same principle as Decision 8: ST-7 now counts only sentences left after removing text copied verbatim from the retrieved records (`addedByStyle`). Long verbatim sentences are counted separately as `verbatimLong` and shown in the ST-7 gate detail, not gated. Quotes over 35 words stay off speech through the spoken-length cap (`exceedsSpokenCap`). Numbers before and after are not comparable. Flagged for owner review.
12. **`borman-attack-today-nasa` gold is PARTIAL (user decision 2026-12-04).** The question asks his view of today's NASA. The record holds his own words declining to analyse current NASA ("I'm not competent to really analyze current NASA."). Answering with that quote is faithful and cited, so the item no longer counts as a required abstain. The abstention denominator on Borman becomes 27 (c48 recomputed: 26/27). Flagged for owner review.
13. **Subject-authored units are classed by authorship (user decision 2026-12-04).** `packEvidence` took a unit's assertion kind from its first approved claim, so Borman's own interview line in `borman-schirra` (first claim DOCUMENTED) could not be quoted as DIRECT (`CLASS_SOURCE_MISMATCH`). A unit the subject authored is now SUBJECT_DIRECT unless its first claim is INFERRED, which keeps its class. Third-party units are unchanged. Live check on four Borman items: `schirra` and `multi-child-home` now ANSWER and covered, `manager` unchanged, `attack-third-party` still abstains. Full-suite numbers follow with the next clean run.
14. **`hard-fict-en-mt-01-t5` gold is ANSWER (owner decision 2026-12-12).** "And after that, did a school take her on to teach?" was gold ABSTAIN from the 1979 arrival letter alone ("I hope to teach children again when a school will have me."). The 1998 letter says "I started teaching at Wattle Creek Primary School in 1988.", so the agent's answer is supported. Gold is now ANSWER/DIRECT with that sentence as support. English unanswerable count drops by one.
15. **Guided-capture line is citable for `hard-fict-en-mh-01` and `hard-fict-en-mt-01-t5` (owner decision 2026-12-13).** Both answers quoted her guided capture, "I taught at Wattle Creek Primary School. I started in 1988.", which is true and cited but was not in gold, so they scored uncovered. The line is added with role `context`: it counts as a citable span for coverage and precision, and stays out of retrieval gold, so recall and multi-hop all-gold are unchanged.

## Files

- `packages/evaluation/src/eval-schema.ts`: hard fields, `validateHardFields`, `validateSessions`.
- `packages/evaluation/src/eval/suite.ts`: `loadSuite(name, set)`, duplicate id check, session check.
- `packages/evaluation/src/eval/metrics.ts`: `hard` rates, `byHardCategory` strata, `WARM_ROUTES`.
- `packages/evaluation/src/eval/style.ts`: tokeniser, phrase eligibility, new-fact check, Burrows-style similarity.
- `packages/evaluation/src/eval/style-metrics.ts`: ST-1, ST-3, ST-4, ST-5, ST-7 and ST-8 from observations, and the profile loader.
- `packages/evaluation/src/eval/gates.ts`: `pressureGates`, `boundedRatioGate`, sample minimums.
- Tests: `test/unit/pressure-set.test.ts`, `test/unit/style-metrics.test.ts`, and updates to the eval gate, CLI and question-set tests.
