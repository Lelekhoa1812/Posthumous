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

Next: single-talker channels (AMI Headset-0 to Headset-3) remove the mixing contamination and are closer to a phone microphone. They are not yet downloaded.
