# Human-likeness evaluation protocol

Mission v5 items E3, E4 and E5. This file pins how "talks like a person" is measured so a release can pass or fail on numbers. Research behind it: `reports/Memorial agent enterprise gap closure.md` (sections on human-likeness and floor control) and `research_notes/Memorial agent enterprise gap closure/human_likeness_evaluation.md`.

Three gates, measured separately, never folded into one score:

1. **Fact gate**: the existing eval (citation precision, unsupported propositions, coverage, abstention). Mechanical span checks carry precision; a model judge never certifies a rate below 1 %.
2. **Style gate**: ST-1 to ST-10 in `pressure-suite.md`. Style may not add a fact.
3. **Sound and timing gate**: this file.

## Timing and floor control (E5)

Measured on recorded audio cassettes, not on framework self-reports.

| Metric | Definition | Target | Source of the definition |
| --- | --- | --- | --- |
| Voice-to-voice p50 / p95 | user's last voiced frame to the first played sample of the memorial's voice | ≤ 1.5 s / ≤ 2.5 s until the owner sets a tighter bar (mission targets say 1.2 / 2.0) | `window.__talkLatency` (T9) plus external audio timing |
| Stop latency | user onset over the memorial's voice to the voice audibly yielding (duck or stop) | p90 ≤ 300 ms | Full-Duplex-Bench v1.5 reports 0.23 s for its fastest system |
| Respond rate after a real interruption | the next memorial turn addresses the interruption | ≥ 0.9 | FD-Bench v1.5 "Respond" category |
| Resume after a backchannel | a backchannel ("mm-hm", under 1 s, fewer than two words) does not stop the memorial | ≥ 0.95 | FD-Bench v1 backchannel definition; v1.5 "Resume" |
| False cut-off | the memorial answers while the user was mid-thought (pause inside a turn) | ≤ 3 %, judged on the Wilson upper bound | mission target; reminiscing pause set |
| Takeover rate on pauses | memorial speaks during a labelled within-turn pause | report, per language | FD-Bench v1 takeover rate |

Sets (E2): at least 200 labelled turns per language (EN, VI), from consented speakers, including slow and reminiscing speech. Synthetic speech is not a substitute for the reminiscing set. Each recording carries labels: turn end, within-turn pauses, interruptions, backchannels, noise events.

## LLM judge for naturalness (E3)

A judge may gate a release only after calibration.

- **Rubric** (scored 1–5, each with anchored examples kept in `fixtures/eval/judge/naturalness-rubric.md` when written): answers what was asked; sounds like this person (vocabulary, rhythm, address terms from the records); appropriate length for speech; emotional register matches the record and the moment; honest about unknowns; no machine tells (repetition, list-reading, over-formal phrasing).
- **Input**: audio where an audio-native judge is available; otherwise transcript plus timing annotations, and the report says which.
- **Calibration**: at least 200 human-labelled pairs per language. Report agreement with its 95 % interval. Published judges reach about 70–79 % agreement with people on speech preference; a gate uses the judge only if its lower bound clears 0.70 on our pairs.
- **Prompt and model pinned** in the repo with a version, so a judge change is a visible diff.

## Human preference (E4)

- **Method**: blind pairwise preference (CMOS-style "which sounds more like them, and more natural"), not absolute MOS. Raters hear the real person's recording of a different passage first as the reference.
- **Sample size**: about 195 judgements detect a 60 % preference against chance (one-sided binomial, 80 % power, alpha 0.05); about 385 for a ±5 point interval; about 97 for ±10 points. A release comparison uses at least 195.
- **Raters**: native speakers per language; Vietnamese raters from the speaker's region where the records show one. People who knew the person are a separate, smaller panel and their results are reported apart.
- **Pass**: the candidate wins or ties within the interval against the previous release; a loss blocks release of the voice or style change.

## What is not claimed

- No published Vietnamese turn-taking norms or judge validation exist in the research; Vietnamese numbers stand on our own labelled sets only.
- Automatic TTS predictors (UTMOS, DNSMOS) are English-trained and used only as relative regression checks against an approved reference voice.
- Benchmark scores from other systems are context, not targets we can compare directly: scenario sets and judges differ.
