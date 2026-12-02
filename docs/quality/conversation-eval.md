# Conversation-quality eval: hands-free turn-taking

Mission item C13 (`docs/quality/mission-v4.md`). The module is `apps/web/src/lib/talk/conversation-metrics.ts`. The scripted suite is `apps/web/test/unit/conversation-metrics.test.ts`, with its scenarios and simulator in `apps/web/test/unit/conversation-scenarios.ts`. The suite drives the real `createEndpointer` from `apps/web/src/lib/talk/endpoint.ts` with synthetic frame sequences. It makes no provider calls, uses no audio, and runs in the normal unit run (`pnpm --filter web test`).

## What is measured

Each scripted run pairs a frame stream, with the ground truth for every frame (`speech`, `hesitant`, `silence`, `backchannel`, `interrupt`), with the outputs the endpointer emitted. Frames are 32 ms, the browser VAD period.

| Metric | Definition | Source |
| --- | --- | --- |
| End-of-turn latency (a) | For the turn that closes the scripted utterance: `turnEnded.tMs` minus the last voiced frame (`endMs`). Reported as p50, p95 and max. | `eotLatencyMs`, `summariseRuns` |
| False-cut rate (b) | Share of utterance runs with at least one `turnEnded` whose `endMs` is before the final scripted speech frame, that is, the turn ended while the speaker still had more to say. | `falseCutCount` |
| Late-end rate (b) | Share of utterance runs whose final latency exceeds the target, or that never ended. | `summariseRuns(runs, target)` |
| Barge-in reaction (c) | From the first interrupting frame to the `bargeIn` output. Also the detected rate. | `bargeInReactionMs` |
| Backchannel ignored (c) | Share of backchannel runs (short "mm") with neither `bargeIn` nor `speechStart`. | `backchannelIgnored` |
| Noise false start | Share of cough and 64 ms runs that produce `speechStart`. | `noiseFalseStart` |
| Hesitation tolerance (d) | Share of hesitation runs with no early cut and a real end that still closes the turn. The hesitant pauses are at most `HESITANT_TOLERANCE_MS`. | `hesitationSurvived` |

Informational only, not thresholded: the share of utterance runs whose final latency exceeds 2 s (`INFORMATIONAL_SLOW_END_MS`).

Percentiles are nearest-rank. An empty set gives NaN, so an empty suite fails a threshold rather than passing it.

## Scenarios

Two passes run over the same scripts: the fallback pass (no end-of-turn verdict) and the verdict pass. In the verdict pass a scripted judge answers each `endCandidate` 300 ms later (`SIMULATED_JUDGE_DELAY_MS`). The judge is an oracle that knows the ground truth. It says `complete` when no speech follows the pause, and `incomplete` otherwise. So the verdict pass tests how the endpointer uses a verdict. It says nothing about any real end-of-turn model.

| Id | Category | Script (ms) |
| --- | --- | --- |
| clean-answer | turn | speech 2400, silence 2000 |
| short-yes | turn | speech 416, silence 3200 |
| reminiscing-short-silent-pause | turn | speech 3000, silence 1200 (mid), speech 2000, silence 2000 |
| hesitation-mid-thought | hesitation | speech 2000, hesitant 2000 (mid), speech 1500, silence 2000 |
| hesitation-long-tolerance | hesitation | speech 3000, hesitant 2400 (mid), speech 1000, silence 2000 |
| um-then-answer | hesitation | speech 600, hesitant 2000 (mid), speech 1600, silence 2000 |
| reminiscing-long-silent-pause | known-gap | speech 3000, silence 2000 (mid), speech 1500, silence 3200 |
| barge-in-long-interrupt | barge-in | memorial speaking; silence 1024, interrupt 1280, silence 3200 |
| barge-in-short-interrupt | barge-in | memorial speaking; silence 3072, interrupt 800, silence 3200 |
| backchannel-160ms | backchannel | memorial speaking; silence 1024, "mm" 160, silence 1536 |
| backchannel-256ms | backchannel | memorial speaking; silence 1024, "mm" 256, silence 1536 |
| cough | noise | silence 512, one 32 ms frame, silence 1024 |
| mm-64ms | noise | silence 512, 64 ms, silence 1024 |

The known-gap scenario is excluded from the fallback suite thresholds. It is asserted separately (see Known gaps).

## Thresholds and justifications

Every constant is exported from `conversation-metrics.ts` with its justification in the code. The summary:

| Constant | Value | Why |
| --- | --- | --- |
| `EOT_P50_MAX_MS` | 1564 | `SILENCE_END_MS` plus two frames. Regression guard for the fixed window, not a naturalness target. Human turn gaps are near 200 ms (Stivers et al. 2009, per the research notes). |
| `EOT_P95_MAX_MS` | 2864 | `HESITANT_END_MS` plus two frames. The longest fixed window. |
| `FALSE_CUT_RATE_MAX` | 0 | Every mid-thought pause the design promises to hold must hold. |
| `LATE_END_TARGET_MS` | 2832 | Longest fixed window plus one frame. Fallback late-end target. |
| `LATE_END_RATE_MAX` | 0 | Silence past the endpointer's own longest window is a defect. |
| `VERDICT_LATE_END_TARGET_MS` | 1000 | Naturalness target on the verdict path, with the judge time included. |
| `VERDICT_EOT_P50_MAX_MS` | 800 | Candidate at 416 ms plus the assumed 300 ms judge. Near the 400 to 700 ms median the research notes give for the best third-party cascades. |
| `VERDICT_EOT_P95_MAX_MS` | 1000 | A judge slower than about 580 ms breaks it. |
| `BARGE_IN_REACTION_MAX_MS` | 400 | Detection costs `BARGE_IN_MS` (300) plus one frame. See the note below on the 300 ms bar. |
| `BARGE_IN_DETECTED_MIN` | 1 | Every real interruption must be caught. |
| `BACKCHANNEL_IGNORED_MIN` | 1 | A backchannel that cuts in stops the memorial mid-sentence. FD-Bench's backchannel definition is under 1 s with fewer than two words. |
| `NOISE_FALSE_START_MAX` | 0 | A turn started by noise sends junk to transcription. |
| `HESITANT_TOLERANCE_MS` | 2400 | The longest hesitant pause the suite requires to survive. It sits 400 ms under `HESITANT_END_MS`, which covers frame jitter and a short VAD dropout. |
| `HESITATION_SURVIVAL_MIN` | 1 | A hesitant pause inside tolerance must not end the turn. |

## Results at the time of writing

Measured on the current endpointer (fallback suite, 8 utterance runs, excluding known-gap):

- End-of-turn latency: p50 1504 ms, p95 2816 ms, max 2816 ms. The 2816 ms values are the short-utterance and barge-in cases, which take the stretched 2800 ms window.
- False-cut rate 0. Late-end rate 0 against the 2832 ms target.
- Barge-in: 2 of 2 detected, reaction 320 ms.
- Backchannels ignored 2 of 2. Noise false starts 0 of 2.
- Hesitation survived 3 of 3.
- Informational: 3 of 8 utterance runs ended later than 2 s.

Verdict pass (9 utterance runs, including known-gap):

- End-of-turn latency: p50 716 ms, p95 716 ms.
- False-cut rate 0. Late-end rate 0 against the 1000 ms target.
- Barge-in, backchannel, noise and hesitation results are the same as the fallback pass.

All 64 unit tests in the web package pass. See the report for the typecheck status.

## Known gaps and honest findings

1. **Silent mid-thought pause without a verdict.** A silent pause longer than `SILENCE_END_MS` (1500 ms) ends the turn on the fallback path. The `reminiscing-long-silent-pause` run is cut once. The suite asserts this, so the gap is recorded and not averaged away. With a verdict of `incomplete`, the endpointer holds the pause open for `INCOMPLETE_END_MS` (5000 ms) and the run is not cut. The fallback cannot close this gap on its own. A longer fixed window would slow every other turn.
2. **Median latency on the fallback path is 1.5 s.** Against a human turn gap of about 200 ms, the fallback is slow by design. The naturalness claim rests on the verdict path, which depends on a judge that is not measured here.
3. **Barge-in reaction and the research bar.** The research notes give a provisional bar of a local stop under 300 ms, including audio stop. The endpointer's detection alone takes 320 ms (`BARGE_IN_MS` plus a frame), so the 300 ms bar is not met by detection alone. This suite sets the ceiling at 400 ms for detection only. Audio stop is outside this module. Whether the full stop meets 300 ms is unverified.
4. **Short answers wait 2.8 s.** A short answer (under 1.5 s of speech) or a hesitant speaker gets the 2800 ms window. A short "yes" therefore takes about 2.8 s to close. The suite accepts this as designed. It is recorded here so it is not read as a bug.

## What is NOT measured

- Real audio: no microphone, echo, noise or device capture.
- ASR accuracy or latency: no transcription, including Vietnamese.
- TTS first-audio latency and playback stop: the audio stop is not timed here.
- The Smart Turn model: the verdict pass uses an oracle judge with a fixed 300 ms delay, not a real model. Smart Turn accuracy and its latency on real frames are unverified.
- LLM-judge naturalness rubric and human MOS or CMOS ratings.
- Real reminiscence speech and the long pauses that bereaved speakers take. The research notes hold no data on this.
- Full-Duplex-Bench v1.5 style takeover and respond/resume classification. The suite uses scripted ground truth, not a benchmark classifier.

## Running

```
cd apps/web
pnpm exec vitest run --config vitest.unit.config.ts
```

The suite is deterministic: no seeds, no network, no timers.
