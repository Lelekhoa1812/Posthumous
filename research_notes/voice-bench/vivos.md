# VIVOS benchmark: source, licence, tone F0 metric and speaker floor

Status: private, non-commercial benchmarking only (owner approval 2 Dec 2026). The corpus is not in git. Only aggregate numbers are recorded here.

## 1. Source and licence (verified 2 Dec 2026)

- Corpus: AILAB VIVOS (AILAB, VNU-HCM University of Science), Vietnamese read speech, Version 1.00, release December 2016.
- Official page: `http://ailab.hcmus.edu.vn/vivos/` could not be reached from the bench host (connection refused). The Zenodo record states it is the "official replacement" for that page and lists AILAB as publisher, with contact ailab@hcmus.edu.vn.
- Download used: `https://zenodo.org/records/7068130/files/vivos.tar.gz?download=1`. DOI 10.5281/zenodo.7068130.
- Zenodo record licence: "Creative Commons Attribution NonCommercial ShareAlike v4.0 (CC BY-NC-SA 4.0)". The record adds "The corpus should only be used for academic purposes."
- Licence text inside the archive (`vivos/COPYING`): "released under the Creative Commons Attribution NonCommercial ShareAlike 4.0 International license agreement (CC BY-NC-SA 4.0)".
- Verdict: CC BY-NC-SA 4.0 allows private, non-commercial research. Use is limited to benchmarking. Redistribution and commercial use are not permitted.
- Archive: `vivos.tar.gz`, 1,474,408,300 bytes (1.47 GB; Zenodo lists 1.5 GB).
- MD5 72972a8b14050f3f11ea7c3debabd7af (matches the Zenodo record).
- SHA-256 147477f7a7702cbafc2ee3808d1c142989d0dbc8d9fce8e07d5f329d5119e4ca (computed locally).
- Location: `scripts/voice-bench/.data/vivos/` in the main checkout (gitignored). Extracted with `tar -xzf` after a path check (no absolute or parent-directory entries).
- Contents: 11,660 train utterances, 760 test utterances, 12,420 WAV files. Train has 46 speakers (24 female, 22 male). Test has 19 speakers (7 female, 12 male). `genders.txt` is the only speaker metadata. There is no region field, so a Northern/Southern split is not possible from the metadata.
- The README title reads "Voices of Southern Corpus". Region of origin of the speakers is therefore unconfirmed. This is an open issue for the 5-class view (see §5).

## 2. Tone F0 metric (`packages/voice/src/metrics/tone-f0.ts`)

Pipeline, all deterministic, no network:

1. Decimate to 8 kHz. YIN F0 on a 30 ms window with 10 ms hop (60 to 500 Hz). Voicing needs aperiodicity below 0.25 and energy within 35 dB of the utterance peak. Octave-error correction against a ±7-frame median.
2. Syllable segmentation. The reference text gives N syllables (whitespace tokens, letters only). Cut at the N-1 deepest energy valleys, with valleys at least 3 dB deep and at least 120 ms apart and from the edges. Fewer valleys than N-1 falls back to equal durations with confidence capped at 0.3.
3. Confidence = usable-syllable fraction × (0.5 + 0.5 × valley confidence) for valley segmentation, or usable fraction × 0.3 for equal-duration fallback. Below 0.6 the rate is `null` (not measured).
4. Speaker normalisation: semitones re the utterance's voiced median (per-utterance, because a product clip has one speaker). This is a deviation from the per-speaker wording in the brief, which needs several clips per speaker.
5. Features (15): 5-point contour, slope, range, min and max position, voicing fraction, mid-syllable voicing, aperiodicity, jitter, log duration, level.
6. Classifier: multinomial logistic regression, class-balanced, full-batch gradient descent (400 epochs, L2 1e-3). Fitted on trusted train utterances only (valley segmentation, confidence at or above 0.6): 9,032 utterances, 101,549 syllables. Parameters are stored as numbers in `packages/voice/src/metrics/tone-f0-params.json`.
7. Labels come from the written diacritics (`viToneOfSyllable`).

Product wiring: `evaluateClone` in `packages/voice/src/quality.ts` adds `f0ToneErrorRate` to each probe and `meanF0ToneErrorRate` to the evaluation. Both are additional and do not change `pass`. The existing ASR tone gate is unchanged. The measure is only computed for WAV audio and for Vietnamese.

## 3. Results: test speakers (speaker-disjoint from train)

Command: `scripts/voice-bench/tone-f0/vivos-tone.ts`.

| Measure | Value |
|---|---|
| Test utterances with valley segmentation | 612 of 760 |
| Test utterances on equal-duration fallback | 148 of 760 |
| Scored syllables (trusted utterances only) | 5,231 |
| Syllable accuracy, 6-class | 48.5% |
| Syllable accuracy, 5-class Southern view (hỏi and ngã merged) | 50.9% |

Per-tone accuracy, 6-class (syllables in brackets):

| Tone | Accuracy | Syllables |
|---|---|---|
| ngang | 53.4% | 1,534 |
| huyền | 44.4% | 1,015 |
| sắc | 61.7% | 1,213 |
| hỏi | 40.2% | 458 |
| ngã | 17.4% | 247 |
| nặng | 38.1% | 764 |

Chance for six classes is about 17%. The classifier is well above chance but far from a usable tone check. The largest confusions are ngã with hỏi and nặng with hỏi and huyền.

### Genuine baseline: toneErrorRate on VIVOS test utterances

- Measured: 593 of 760 utterances. Not measured (confidence below the floor): 167.
- Median: 0.50. p90: 0.82.

These numbers are far above any tone bar. They say the current F0 measure is not yet a reliable clone criterion. They are a baseline, not a pass mark. The clone bar must not be set from them until the measure improves.

## 4. Speaker floor: Vietnamese ECAPA on VIVOS test speakers

Command: `scripts/voice-bench/tone-f0/vivos-ecapa.ts`. Model: `scripts/voice-bench/.data/ecapa/ecapa-tdnn.onnx`. Its SHA-256 matches the pinned `ECAPA_ONNX_SHA256`.

Probes are the first L seconds of each utterance (up to 12 per speaker). Genuine pairs share a speaker. Impostor pairs use four windows per speaker across speakers.

| Length | Windows | Genuine pairs | Impostor pairs | EER | EER threshold | Genuine median | Genuine 5th percentile | Impostor median | Impostor 95th | Genuine below floor 0.25 |
|---|---|---|---|---|---|---|---|---|---|---|
| 2 s | 228 | 1,254 | 2,736 | 7.3% | 0.428 | 0.621 | 0.385 | 0.205 | 0.451 | 1.7% |
| 3 s | 223 | 1,209 | 2,736 | 2.5% | 0.509 | 0.714 | 0.552 | 0.245 | 0.480 | 0.1% |
| 4 s | 164 | 712 | 2,592 | 2.0% | 0.546 | 0.763 | 0.600 | 0.279 | 0.514 | 0% |
| 5 s | 52 | 147 | 554 | 0.1% | 0.581 | 0.739 | 0.629 | 0.256 | 0.516 | 0% |

The 5 s row rests on only 52 windows, because most VIVOS utterances are shorter than 5 s. Treat it as indicative only.

The product floor is `SPEAKER_SIMILARITY_FLOOR` = 0.25. At 2 s, about 1.7% of genuine pairs fall below it. The 5th percentile of genuine scores is 0.385 at 2 s.

## 5. Open issues

1. The F0 tone classifier is weak (6-class accuracy 48.5%, ngã 17%). The genuine toneErrorRate baseline (median 0.50) is not usable as a clone bar. Improvements need a better segmentation (forced alignment) and better features for hỏi, ngã and nặng. Do not tune on the test speakers.
2. Northern and Southern split is not possible: the metadata has no region. The README title suggests Southern speakers. The 5-class view is reported over all test speakers.
3. Speaker normalisation is per utterance, not per speaker.
4. VIVOS is read speech recorded in a quiet room. It does not test cloning from noisy personal audio.
5. ECAPA is English-trained VoxCeleb. These EER figures are for Vietnamese read speech from one corpus only.
6. The clone bar, and whether the F0 measure should gate, are for the ADR work. Neither is decided here.
