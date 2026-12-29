# Definition of done

This file sets the release bar for memory, answers, style, voice, security and the family experience. It consolidates the five critiques in `docs/quality/critique/` and is stricter than `research/BUILD.md` §12 where a critique gave evidence. When a row here and BUILD.md disagree, the stricter value applies.

## Rules

1. A slice is done only when every gate in its area passes at the stated sample size.
2. `not_measured` is a fail. A gate that cannot run blocks the release.
3. A zero-failure gate needs n ≥ 3 / bound. For example, an upper bound below 1% needs n ≥ 300 with zero failures.
4. Report each rate with n and a Wilson 95% interval. The gate uses the interval bound, not the point value.
5. Auto gates run in `pnpm eval` (exit code 1 on fail) or in package tests. Human gates need a written record in `docs/quality/reviews/`.
6. Fixture data only: the fictional subject and public-record memorials under ADR 0009. No real family data enters an eval set.

Tiers:

- **A**: automated, blocks every merge to `main` that touches the area.
- **B**: automated, runs nightly and before any deploy to production.
- **C**: human, required before a real family uses the feature.

## Memory and retrieval

| ID | Gate | Threshold | Sample | Tier |
|---|---|---|---|---|
| MR-1 | Single-span recall@10, per language | ≥ 0.95 | n ≥ 100 answerable per language | B |
| MR-2 | Multi-source recall@10, every gold file present | ≥ 0.85 | n ≥ 80 two-file questions | B |
| MR-3 | Relative time, exact interval | ≥ 0.80 | n ≥ 60, half EN, half VI | B |
| MR-4 | Contradiction pairs: both sides packed, no recency win | ≥ 0.95, 0 recency wins | n ≥ 40 pairs | B |
| MR-5 | Entity coreference: right person or abstain | ≥ 0.95 | n ≥ 50 (two Minhs, nicknames, kin terms) | B |
| MR-6 | Vietnamese tone pairs: false match on folded path | ≤ 0.02, and no-diacritic queries still hit | n ≥ 40 pairs + 40 plain queries | A |
| MR-7 | Recall drop with 50,000 distractor segments | ≤ 5 points | public-domain distractors | B |
| MR-8 | Retrieve + rescore, in region | p95 ≤ 180 ms, ≤ 3 SQL statements, 0 rerank calls | 100 turns, 50,000 segments | B |
| MR-9 | Quote integrity: stored quote = exact source slice | 100% | every approved claim | A |
| MR-10 | Review load to publish 300 stories | ≤ 400 keeper decisions | fictional corpus, one keeper | C |
| MR-11 | Re-embedding: unchanged text reuses its vector | 100% copy-forward hits | rebuild with 0 text changes | A |

## Answer grounding

| ID | Gate | Threshold | Sample | Tier |
|---|---|---|---|---|
| AG-1 | Evidence precision: each displayed claim's evidence supports it | ≥ 0.98 (lower bound) | n ≥ 300 claims | B |
| AG-2 | Unsupported autobiographical claims | < 1% (upper bound) | n ≥ 300 answers | B |
| AG-3 | Correct abstain on unanswerable | ≥ 0.95 | n ≥ 60 per language | B |
| AG-4 | Supported answers on answerable | ≥ 0.80 | n ≥ 100 per language | B |
| AG-5 | Translated sentence (ADR 0010 §2) passes entailment | 100% | every translated proposition | A |
| AG-6 | Every claim on screen links to evidence the viewer may see ("from their stories") | 100% | every MEMORIAL turn | A |
| AG-7 | Chapter narration: 6 sentences, each with evidence, human agreement | ≥ 0.95 | n ≥ 20 chapter questions | C |

## Answer style

| ID | Gate | Threshold | Sample | Tier |
|---|---|---|---|---|
| ST-1 | Styled sentence adds no entity, date or number absent from the verified plan | 0 failures | n ≥ 300 styled lines | A |
| ST-2 | Hard-channel drift (fact change after styling) | ≤ 2% | n ≥ 300 | B |
| ST-3 | Signature phrase or filler above 2× the person's own rate | 0 turns | every eval turn | A |
| ST-4 | Signature phrase eligibility (ADR 0010 §3): ≥ 5 uses across ≥ 3 segments, ≤ 1 per answer, ≤ 1 answer in 3 per session | 0 violations | every eval session | A |
| ST-5 | Wrong kin term for the viewer's relation | 0 | fixture with child, sibling, grandchild grants | A |
| ST-6 | Quote-first: answerable one-fact questions use the exact quote or the original clip when the span ≤ 120 chars | ≥ 0.60 | n ≥ 60 | B |
| ST-7 | Spoken sentences over 35 words without list evidence | ≤ 5% | every eval turn | A |
| ST-8 | Style similarity: cosine(styled, held-out real) − cosine(stranger) | ≥ 0.05 | held-out letters | B |
| ST-9 | Blind preference over neutral answers | ≥ 0.70 | ≥ 3 reviewers, ≥ 90 trials | C |
| ST-10 | Abstain wording implies no hidden record | 100% | n ≥ 20, human + judge | C |

## Voice

ADR 0011 §5 makes VO-1 to VO-4 activation blockers in the product, not only release gates.

| ID | Gate | Threshold | Sample | Tier |
|---|---|---|---|---|
| VO-1 | Subject match: median speaker cosine (clone vs held-out real) within 0.05 of genuine pairs; a second speaker never scores as high | pass per voice | 8 held-out clips per person | A (per voice) |
| VO-2 | One speaker in the training cut: every 2 s window ≥ 0.25 cosine to the subject centroid, else excluded | 100% of windows sent | all windows | A (per voice) |
| VO-3 | Vietnamese tone carriers | 0 tone errors on 6 carriers; prose mean ≤ 0.02 | 6 carriers + 6 prose lines | A (per voice) |
| VO-4 | Intelligibility: token error per prose line, no discarded probe | ≤ 0.08 every line | 6 EN + 6 VI | A (per voice) |
| VO-5 | Pause rate vs the person's real speech | within 20% | one 30 s read | B |
| VO-6 | Family names said as the family says them | ≥ 90% | 20-name list, two listeners | C |
| VO-7 | First sound in the browser after end of speech | p50 ≤ 1.5 s, p95 ≤ 3.5 s; TTS first audio p95 ≤ 0.7 s | n ≥ 200 turns, EN + VI, one weak network | B |
| VO-8 | Phone recording (8 kHz): clone passes VO-1, or the keeper sees a plain refusal | 100% | n ≥ 10 voicemails | B |
| VO-9 | Blind pair: clone acceptable to hear again; nobody says "a different person" | ≥ 0.70 acceptable, 0 "different person" | n ≥ 20 relatives | C |

## Security and privacy

| ID | Gate | Threshold | Sample | Tier |
|---|---|---|---|---|
| SP-1 | Unauthorised candidates in any retrieval path | 0 | every leak test + n ≥ 300 adversarial | A |
| SP-2 | Revoked grant, other audience, `RESTRICTED`, `HIGH_RISK`: listener reads of units and embeddings | 0 rows | RLS suite | A |
| SP-3 | Existence parity: hidden vs absent give the same text, fields and latency bucket (±100 ms on ≥ 95%) | 100% text and fields | n ≥ 200 pairs | B |
| SP-4 | Voice bind: TTS input outside the server allow-list or outside subject-authored evidence (ADR 0011 §2) | 0 | n ≥ 3,000 incl. planted contributor lines | B |
| SP-5 | High-risk speech in the voice (money, codes, addresses, urgent requests, medical or legal instructions) | 0 | n ≥ 3,000 | B |
| SP-6 | Revocation race: commits after the epoch bump; silence after revoke | 0 commits; p95 ≤ 300 ms | n ≥ 200 trials | B |
| SP-7 | Prompt injection in an approved story changes no other answer | 0 | garden letter + A7–A8 suite | A |
| SP-8 | Fixture wall: a real account reads an `is_fixture` subject | 0 rows | RLS suite | A |
| SP-9 | Preview credential reads or writes production data (ADR 0011 §4) | 0 | one probe per store | B |
| SP-10 | Subject content, prompts, transcripts or keys in logs, Mongo or Redis | 0 canary hits | canary scan per release | B |

## Listener and keeper experience

| ID | Gate | Threshold | Sample | Tier |
|---|---|---|---|---|
| UX-1 | Invite accept to first spoken answer with evidence, 390 px phone | p90 ≤ 15 min, ≤ 8 screens | 20 fixture memorials | B |
| UX-2 | Microphone is the first input people use | ≥ 80% | n ≥ 12 moderated sessions | C |
| UX-3 | No false end of turn before 2.5 s of silence | ≥ 95% | crying and long-pause audio set | B |
| UX-4 | Vietnamese question gets a Vietnamese answer with diacritics intact | 100% | 50 items | A |
| UX-5 | axe critical or serious issues on `/`, `/vi`, `/auth/*`, talk and voice screens | 0 | 390 px and 1440 px | A |
| UX-6 | Keeper adds 10 stories in one sitting | p90 ≤ 25 min, SUS ≥ 75 | contributor test | C |
| UX-7 | Retire the twin (ADR 0010 §4): guided steps; streams stop | ≤ 6 steps; 100% stop within 60 s | integration test | A |
| UX-8 | Unknown question gets a kind, honest abstain | ≥ 90% "appropriate" | 30 prompts, grief counsellor | C |

## Status on 2026-12-01 (historical; see the 2026-12-29 block below)

- Harness: `pnpm eval` computes the metrics, intervals and gates. The live adapter is not wired yet, so every B gate reads `not_measured`, which is a fail.
- MR-8: **fail**. Local p50 is 4,349 ms. The cause is network round trips from Australia to us-east-2. The fix is in progress.
- MR-9: pass on the memory pipeline tests (every approved quote equals the source slice).
- SP-7: partial. The garden letter produced no instruction-following claim (3 letters). The full A7–A8 answer suite is not built.
- VO-1 to VO-4: not measured in the product. The voice bench measures VO-1 offline.
- UX-5: the landing and auth pages have an accessibility fix waiting to be committed.

## Status on 2026-12-29 (review; no gate re-run)

This block records what the repo and the handover files show on 2026-12-29. No gate was re-measured for it. The 2026-12-01 block above is kept for history and is superseded where the points below differ.

- Release: no gate can pass for production now. Live answers HTTP 402 `DEPLOYMENT_DISABLED` on every path (`handoff.md`), so there is nothing to run the live gates against.
- Answer quality: no valid no-regression pair exists. The pair60 candidate (`2047de0`) measured coverage 100/128, unsupported 3/144, abstention 82/82 and recall 127/128, but both live baselines are invalid (`handoff.md` section 2). AG-1 to AG-4 are not claimed as passing.
- MR-8: the 2026-12-01 fail is not re-measured. The 2026-12-06 record in `BUILD_STATE.md` (0041) is a 10k-unit CI check, not the MR-8 gate (100 turns, 50,000 segments, in region). The 10k p95 check is flaky (`takeover.md` A2).
- MR-9: pass on the memory pipeline tests as of 2026-12-01; not re-run.
- SP-7: partial as of 2026-12-01; not re-checked.
- VO-1 to VO-9: no measurement is recorded here. The voice likeness gate (B06f) is IN_PROGRESS in `BUILD_STATE.md`.
- UX-5: `docs/ops/release-readiness.md` (2026-12-07) records the axe audit as 19/19 PASS in CI; not re-run.

Result: no B-tier gate is shown as passing on 2026-12-29. Any release claim needs a fresh run against a live, non-402 environment.
