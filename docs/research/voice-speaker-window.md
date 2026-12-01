# What counts as a window

This note measures six window definitions on the Borman bench. It does not change the gate. No new Fish synthesis was run.

## How the scores were made

The reference is the centroid of 18 held-out Borman recordings. Every score below is cosine against that same centroid.

The model is SpeechBrain ECAPA, file `scripts/voice-bench/.data/ecapa/ecapa-tdnn.onnx`.

Held-out files are `scripts/voice-bench/.data/clips/heldout/heldout-01.wav` through `heldout-18.wav`. The `*-48k.wav` copies were not used. The files run from 3.1 s to 11.7 s. Together they last 93.9 s.

His other speech is `scripts/voice-bench/.data/clips/train/train-01.wav` through `train-22.wav` (111.5 s). Those files are not in the reference.

The other men are `scripts/voice-bench/.data/clips/schirra/schirra-01.wav` through `schirra-10.wav`, and `scripts/voice-bench/.data/clips/interviewer/interviewer-01.wav` through `interviewer-10.wav`.

Slices do not overlap. A remainder shorter than the window is dropped. A file shorter than the slice contributes no window.

The genuine test and the impostor test use the nine cached probe lengths. Each source file is cut once. Slice length rotates through those nine lengths, so the same audio is scored once. That gives 74 slices of Borman, 30 slices of Schirra, and 39 slices of the interviewer.

A line passes when its score, rounded to three decimal places, is at least the floor rounded the same way. That is the gate's comparison.

The stability count k is the smallest number of windows whose minimum stays inside a 5th-to-95th spread of 0.05. Each k uses 2000 draws without replacement. The draw sequence restarts for every k.

Floor windows are cut from the reference files, so the centroid contains the parent recording. The test slices are not in the centroid. That can lift the floor.

The cached lines are in `/tmp/posthumous-voice-critic`. The split warm-line parts and the MP3 decode of the warm line were not scored again.

- `en-warm-wav.wav`, 1.90 s, score 0.679
- `en-question-wav.wav`, 1.63 s, score 0.565
- `en-extra-1.wav`, 2.46 s, score 0.749
- `vi-tone-1.wav`, 1.30 s, score 0.453
- `vi-tone-2.wav`, 0.93 s, score 0.409
- `vi-tone-3.wav`, 1.35 s, score 0.357
- `vi-tone-4.wav`, 0.93 s, score 0.448
- `vi-tone-5.wav`, 1.16 s, score 0.518
- `vi-tone-6.wav`, 1.35 s, score 0.469

`vi-tone-2.wav` and `vi-tone-4.wav` have the same length, so they share one floor. `vi-tone-3.wav` and `vi-tone-6.wav` share one floor.

## Results

| Window | Windows here | Floor | Median | k | Held-out audio for k | One long recording | His own short slices under the floor | Other men at or above the floor | Fish lines that pass |
|---|---:|---:|---:|---:|---|---|---|---|---|
| Whole recording | 18 | 0.750 | 0.846 | 14 | 14 recordings | No | 67/74 · 90.5% · 81.7–95.3% | 0/69 · 0% · 0–5.3% | 0 of 9 |
| 2 s slice | 37 | 0.522 | 0.751 | 36 | 72 s | Yes | 8/74 · 10.8% · 5.6–19.9% | 0/69 · 0% · 0–5.3% | 3 of 9 |
| 3 s slice | 25 | 0.719 | 0.790 | 9 | 27 s | Yes | 56/74 · 75.7% · 64.8–84.0% | 0/69 · 0% · 0–5.3% | 1 of 9 |
| 4 s slice | 12 | 0.766 | 0.816 | 4 | 16 s | Yes | 67/74 · 90.5% · 81.7–95.3% | 0/69 · 0% · 0–5.3% | 0 of 9 |
| 6 s slice | 5 | 0.855 | 0.870 | 2 | 12 s | Yes | 74/74 · 100% · 95.1–100% | 0/69 · 0% · 0–5.3% | 0 of 9 |
| Same length as the line | 28–92 | 0.309–0.596 | 0.580–0.771 | 25–71 | 35–77 s | Yes | 2/74 · 2.7% · 0.7–9.3% | 0/69 · 0% · 0–5.3% | 8 of 9 |

The interval is a Wilson 95% interval. Several slices come from one file, so the interval is slightly too narrow.

A whole recording rejects 67 of his 74 short slices. The spread of that floor is still 0.057 at 10 windows. It falls to 0.037 at 14 windows. One long recording is one window, so the voice stays unmeasured.

A 2 s slice rejects 8 of 74. The spread is still 0.076 at 30 windows. It falls under 0.05 only at 36 of the 37 windows. `en-warm-wav.wav`, `en-question-wav.wav` and `en-extra-1.wav` pass. The six tone lines fail. The lowest 2 s scores are 0.522, 0.598 and 0.607. One weak slice sets the floor.

A 3 s slice rejects 56 of 74. `en-extra-1.wav` passes. The other eight lines fail. k is 9, so the hold is 27 s.

Whole recordings, 4 s slices and 6 s slices fail all nine cached lines. A 4 s slice rejects 67 of 74. A 6 s slice rejects 74 of 74. Files shorter than the slice drop out. The 6 s cloud has five windows, and its floor is 0.855. A longer slice scores higher against this centroid. The probe lines are 0.9–2.5 s, so they sit under that floor.

Same-length slices reject 2 of 74. The two misses are a 0.93 s slice at 0.270 against a floor of 0.309, and a 1.35 s slice at 0.425 against a floor of 0.443. At each length, his lowest test slice still scores above the other men's highest slice. The closest gap is at 1.63 s: his lowest test slice is 0.601 and the other men's highest is 0.283, under a floor of 0.447.

`vi-tone-3.wav` is the only cached line that fails the same-length floor. It scores 0.357 against a floor of 0.443. The other eight lines pass.

## Recommendation

Judge each probe line against held-out slices of that line's own length.

A whole recording answers a different question from the one the probe asks. The probe is a short sentence. The floor is then a long recording. His own short sentences fail that floor 90.5% of the time, and one upload can never supply 14 windows.

Same-length slices keep the other men under the floor in this set. They fail 2 of his 74 short slices. A whole recording fails 67 of those slices. One recording can be cut into the windows. The minimum still moves until the sample is large, so the family must hold out 35 to 77 seconds before k is reached. A 20 second hold does not reach that count.
