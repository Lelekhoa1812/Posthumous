# Smart Turn v3.2 live probe on real speech (mission v6, C-G3)

Probe: `apps/web/scripts/probes/smart-turn-real-audio.ts`. Local only: onnxruntime-web on the Node wasm backend, the same feature path as `smart-turn.worker.ts` (`logMelFeatures(lastSeconds(samples))`, input `input_features`, first output as probability). No network, no paid provider. Date: 2026-12-07.

Data: 18 heldout clips (3.1 to 11.7 s, 16 kHz mono) from the voice-bench held-out set (historical interview recordings). Cases per clip, with no hand labels:
- `complete`: the whole clip, then silence. Weak label: a recording can end mid-sentence.
- `incomplete`: the clip cut at an energy valley in its middle half, then silence. The source continues, so this label is strong for a continuous monologue, but a valley can also be a sentence end.

## Results

| Trailing silence | AUC complete vs incomplete | Accuracy at 0.5 | Complete median | Incomplete median | Inference p50 |
| --- | --- | --- | --- | --- | --- |
| 0.2 s | 0.577 | 0.685 | 0.048 | 0.038 | 149 ms |
| 0.4 s (what the app sends at `CANDIDATE_MS`) | 0.573 | 0.593 | 0.074 | 0.060 | 150 ms |
| 1.0 s | 0.525 | 0.537 | 0.471 | 0.288 | 148 ms |

Raw JSON: `docs/quality/probes/smart-turn-real-audio-silence-{0.2,0.4,1.0}.json`.

## What this shows

1. **The verdict depends strongly on trailing silence.** Complete clips score a median of 0.05 to 0.07 at 0.2 to 0.4 s, and 0.47 at 1.0 s. The app judges at 400 ms (`use-hands-free.ts` `judgeTurn`, `concatTail` over the last 8 s), so production runs in the low regime.
2. **On this data the model barely separates the classes.** AUC is 0.52 to 0.58. This is near chance, and the separation is weaker than the 94.7 % English accuracy Daily reports on its own set.
3. **Inference is about 150 ms on this machine (wasm, one thread).** That is a fixed cost in the end-of-turn path.

## Limits (why this does not yet decide the design)

- The data is historical monologue, not turn-taking conversation. The domain differs from the Talk room.
- The `complete` labels are weak, so the AUC is biased toward chance.
- Interior valleys include sentence ends, which are complete, so the `incomplete` labels are noisy.
- A labelled conversational set is needed to decide anything. Without one, do not change thresholds or windows.

## Implication for C-G1

If the 0.4 s regime is as weak on conversational speech, most verdicts in production are "incomplete" and the turn runs to the 3.0 s cap. That would be the main source of slow end-of-turn, and it would make the verdict path no better than the fixed windows. This is a hypothesis until a labelled conversational probe confirms or rejects it.

## Second probe: human turn labels on a real meeting (AMI ES2002a)

Probe: `apps/web/scripts/probes/smart-turn-ami-turns.ts`. Audio: `ES2002a.Mix-Headset.wav` (16 kHz mono, 21 min). Labels come from the public manual word timings, not from the model. A pause of at least 400 ms is `complete` when another speaker starts before the same speaker resumes (a turn yielded). It is `incomplete` when the same speaker resumes within 1.5 s with nobody else in between. Each case is scored at 400 ms into the silence, the production judgement point.

| Variant | Cases (complete / incomplete) | AUC | Accuracy at 0.38 | Precision complete at 0.38 | Recall complete at 0.38 |
| --- | --- | --- | --- | --- | --- |
| Strict: no other speaker in the 8 s before the pause | 14 (8 / 6) | 0.73 | 0.64 | 0.71 | 0.63 |
| Mixed: other speakers allowed in the window | 73 (56 / 17) | 0.64 | 0.58 | 0.86 | 0.54 |

Raw: `docs/quality/probes/smart-turn-ami-turns.json` (mixed variant, last run).

Reading: the strict variant is too small to trust (14 cases). The mixed variant is the better estimate but is contaminated: the 8 s window holds other voices, which the model was not trained on. Even so, at the production threshold of 0.38 the model recalls only about half of real turn yields (recall 0.54). A complete turn that scores below 0.38 falls back to the 1.5 s or 3.0 s windows.

Raw (ES2002a only, permissive, per-speaker channels): `docs/quality/probes/smart-turn-ami-turns-channels.json`. 73 cases (56 / 17), AUC 0.67 (bootstrap 95 % CI 0.49 to 0.83).

## Third probe: single-talker channels, three meetings (AMI ES2002a, ES2003a, ES2004a)

Audio: per-speaker headset channels (`<meeting>.Headset-0` to `Headset-3`, 16 kHz mono). Each speaker letter maps to one channel by an exhaustive one-to-one permutation that maximises summed log energy over that speaker's annotated words. The mapping was A→0, B→1, C→2, D→3 in all three meetings. Headset bleed from other speakers remains, so the strict variant drops any case with another speaker in the 8 s window. Labels as in the second probe. Scored at 400 ms into the silence.

| Variant | Cases (complete / incomplete) | Per meeting (complete / incomplete) | AUC (95 % bootstrap CI) | Accuracy at 0.38 | Precision complete at 0.38 | Recall complete at 0.38 | Incomplete pauses judged complete at 0.38 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Strict | 40 (30 / 10) | ES2002a 8/6, ES2003a 11/2, ES2004a 11/2 | 0.74 (0.56 to 0.89) | 0.60 | 0.85 | 0.57 | 0.30 |
| Permissive | 172 (140 / 32) | ES2002a 56/17, ES2003a 31/5, ES2004a 53/10 | 0.62 (0.50 to 0.74) | 0.56 | 0.86 | 0.54 | 0.375 |

Raw: `docs/quality/probes/smart-turn-ami-turns-channels-3m-strict.json` and `docs/quality/probes/smart-turn-ami-turns-channels-3m-permissive.json`. Inference p50 144 to 146 ms, p95 147 to 150 ms.

Reading:

1. **Channels separate the classes better than the mix, but the evidence is thin.** Strict AUC is 0.74 against 0.64 for the mixed single-meeting run. Its interval is wide (0.56 to 0.89) because only 10 cases are incomplete. Pooled permissive AUC is 0.62, and its lower bound sits at chance.
2. **At the production threshold 0.38 precision is high and recall is about half.** Precision is 0.85 to 0.86, so a "complete" verdict is usually right. Recall is 0.54 to 0.57, so about half of real turn yields score below 0.38. Those turns fall back to the 1.5 s or 3.0 s windows, which costs latency rather than wrong interruptions.
3. **A minority of mid-turn pauses would end early.** 30 % (strict) to 37.5 % (permissive) of incomplete pauses score above 0.38. Those are premature end-of-turn events, the main risk of lowering the threshold.
4. **C-G1 is partly supported.** The 400 ms verdict is informative but weak on conversational speech, and it misses about half of real yields. Whether to change the window, threshold or silence policy is still open. The incomplete class is small (10 strict, 32 permissive), so no production change should follow from these numbers alone.

## Fourth probe: five meetings (adds ES2005a and ES2007a)

Same method as the third probe, with two more meetings (ES2005a, ES2007a). The per-speaker mapping was checked for each meeting. Raw: `docs/quality/probes/smart-turn-ami-turns-channels-5m-strict.json` and `docs/quality/probes/smart-turn-ami-turns-channels-5m-permissive.json`.

| Variant | Cases (complete / incomplete) | Per meeting (complete / incomplete) | AUC (95 % bootstrap CI) | Accuracy at 0.38 | Precision at 0.38 | Recall at 0.38 | Incomplete pauses judged complete at 0.38 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Strict | 58 (47 / 11) | ES2002a 8/6, ES2003a 11/2, ES2004a 11/2, ES2005a 2/0, ES2007a 15/1 | 0.72 (0.55 to 0.87) | 0.57 | 0.87 | 0.55 | 0.36 |
| Permissive | 313 (264 / 49) | ES2002a 56/17, ES2003a 31/5, ES2004a 53/10, ES2005a 17/4, ES2007a 107/13 | 0.63 (0.53 to 0.72) | 0.55 | 0.89 | 0.53 | 0.37 |

Inference p50 144 to 146 ms, p95 147 to 149 ms.

Reading:

1. **The permissive lower bound now clears chance.** The permissive AUC interval is 0.53 to 0.72, so it no longer includes 0.5. The strict interval is still wide (0.55 to 0.87) because it has only 11 incomplete cases, and ES2005a contributes none.
2. **The threshold trade-off is unchanged.** At 0.38, precision is 0.87 to 0.89 and recall is 0.53 to 0.55. About 36 to 37 % of incomplete pauses would be judged complete. Raising the threshold to 0.78 lowers recall to 0.40 to 0.45 without reducing the premature rate much (0.27 to 0.29), so it is not an obvious fix.
3. **The evidence still does not justify a production change.** The incomplete class is still small in the strict set. Changing a threshold or window would trade more early endings for fewer late ones, and that trade-off needs an owner decision.

## Fifth probe: label window and scoring point (five meetings, channels)

The earlier labels only counted a mid-turn hold if the same speaker resumed within 1.5 s. Production waits up to 3.0 s after an incomplete verdict (`endpoint.ts`), so the labels excluded exactly the holds the long window is for. This probe widens the hold window to 3.0 s and, separately, scores at 1.2 s of silence instead of 400 ms. The 1.2 s variant only keeps pauses still silent at 1.2 s, so its population differs from the 400 ms sets. Raw: `docs/quality/probes/smart-turn-ami-turns-channels-5m-hold3s-{strict,permissive}.json` and `docs/quality/probes/smart-turn-ami-turns-channels-5m-score1.2s-{strict,permissive}.json`.

| Variant | Cases (complete / incomplete) | AUC (95 % bootstrap CI) | Recall at 0.38 | Precision at 0.38 | Incomplete pauses judged complete at 0.38 |
| --- | --- | --- | --- | --- | --- |
| Hold 1.5 s, score 0.4 s (earlier 5-meeting set) strict | 47 / 11 | 0.72 (0.55 to 0.87) | 0.55 | 0.87 | 0.36 |
| Hold 3.0 s, score 0.4 s strict | 47 / 41 | 0.63 (0.51 to 0.75) | 0.55 | 0.58 | 0.46 |
| Hold 3.0 s, score 0.4 s permissive | 264 / 113 | 0.62 (0.55 to 0.69) | 0.53 | 0.76 | 0.39 |
| Hold 3.0 s, score 1.2 s strict | 31 / 36 | 0.69 (0.56 to 0.83) | 0.61 | 0.61 | 0.33 |
| Hold 3.0 s, score 1.2 s permissive | 129 / 90 | 0.65 (0.58 to 0.73) | 0.56 | 0.71 | 0.33 |

Sweep of premature rate (incomplete pauses judged complete) against recall, hold 3.0 s:

| Threshold | 0.38 | 0.5 | 0.78 | 0.9 | 0.95 |
| --- | --- | --- | --- | --- | --- |
| Score 0.4 s, permissive | recall 0.53, premature 0.39 | 0.48 / 0.35 | 0.40 / 0.29 | 0.33 / 0.21 | 0.23 / 0.16 |
| Score 0.4 s, strict | recall 0.55, premature 0.46 | 0.49 / 0.44 | 0.45 / 0.32 | 0.36 / 0.17 | 0.28 / 0.15 |
| Score 1.2 s, permissive | recall 0.56, premature 0.33 | 0.53 / 0.27 | 0.40 / 0.19 | 0.36 / 0.14 | 0.30 / 0.12 |
| Score 1.2 s, strict | recall 0.61, premature 0.33 | 0.58 / 0.28 | 0.45 / 0.17 | 0.35 / 0.14 | 0.32 / 0.14 |

Reading:

1. **The earlier premature rate was understated.** On holds up to 3.0 s, the 400 ms verdict cuts 39 to 46 % of incomplete pauses short, not 36 to 37 %. The 1.5 s label window hid the longer holds.
2. **No threshold reaches a 10 % premature rate while keeping useful recall.** Only the 0.95 threshold gets near 12 to 16 %, and recall then falls to 0.23 to 0.32.
3. **Scoring at 1.2 s helps, at a latency cost.** At 0.78, premature falls to 0.17 to 0.19 at recall 0.40 to 0.45, against 0.29 to 0.32 for the 400 ms verdict. But every yield that is judged only at 1.2 s waits about 0.8 s longer than the current fast path.
4. **Sample sizes are small.** The strict sets have 31 to 47 complete and 11 to 41 incomplete cases, so their intervals are wide.

Owner direction (recorded): prefer fewer early cuts over shorter waits. Under that direction, the candidate options are a higher complete threshold (0.78, premature about 0.29 to 0.32, recall about 0.40 to 0.45) or a 1.2 s wait before trusting a complete verdict (premature about 0.17 to 0.19 at the same threshold, recall about 0.40 to 0.45, plus about 0.8 s on every fast yield). Neither is in production. Both need an end-to-end test before any change.

## Sixth probe: pauses after sentence-final punctuation (production's complete_punct state)

Production uses the 0.38 threshold only when the live partial ends in `.`, `?` or `!` (`endpoint.ts` `lexicalState`). The probe now marks each pause whose preceding word carries a sentence-final punctuation token in the AMI manual annotation. Raw: `docs/quality/probes/smart-turn-ami-turns-channels-5m-hold3s-punct-{strict,permissive}.json`.

| Subset (hold 3.0 s, score 0.4 s) | Cases (complete / incomplete) | Recall at 0.38 / premature | Recall at 0.78 / premature | Recall at 0.90 / premature |
| --- | --- | --- | --- | --- |
| Punctuated, strict | 41 / 24 | 0.61 / 0.67 | 0.51 / 0.42 | 0.41 / 0.17 |
| Punctuated, permissive | 218 / 59 | 0.57 / 0.59 | 0.46 / 0.44 | 0.38 / 0.29 |
| All pauses, permissive (fifth probe) | 264 / 113 | 0.53 / 0.39 | 0.40 / 0.29 | 0.33 / 0.21 |

Reading: after a sentence-final mark the 0.38 threshold is worse than on all pauses. Premature cuts reach 59 to 67%, so production's most permissive rule is the one that cuts holds short most often. Raising the complete threshold to 0.78 cuts that to 42 to 44% at 46 to 51% recall. Caveat: the annotation's punctuation is a human transcriber's sentence end, while production sees ASR punctuation on partial text, so the proxy is imperfect.

**Change made (owner trial, 2026-12-07):** `LEXICAL_THRESHOLD_COMPLETE` raised from 0.38 to 0.78 (`apps/web/src/lib/talk/endpoint.ts`). The hesitant and neutral thresholds are unchanged. This is a partial fix, not a solution: premature cuts stay above 40% on this subset.

Limits: AMI is a recorded meeting with headset bleed, not a phone call. Energy-based channel mapping can misassign a speaker if two speakers overlap heavily. The AMI licence is unresolved (the Edinburgh page says CC BY 4.0, OpenSLR lists CC BY-NC-SA 2.0), so the audio stays local and git-ignored and only derived metrics are committed. The probe is local, uses no paid API, and publishes nothing.
