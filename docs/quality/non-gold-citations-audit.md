# Non-gold citations: audit for owner sign-off (2026-12-05)

Source: the c60 Borman trace (7 non-gold propositions). The c70 trace was not copied out of the sandbox before it was removed, so its 8 are not listed; the eval runs now need `trace.jsonl` copied with the report. Verdicts below are the assistant's reading of the cited text against the question. They are not blind and not final: promoting a span to gold needs owner sign-off.

| Item | Question (short) | Cited text (non-gold) | Reading | Proposed action |
|---|---|---|---|---|
| borman-yeager | What did Yeager say? | "And he didn't even look up." | True, adjacent context to the quote | Promote |
| borman-apollo11-over | What was left after Apollo 11? | "...the interest ended with Apollo 11." | Answers directly | Promote |
| borman-buzz | Buzz's childhood? | "He had a very rough time." | Adjacent sentence, "he" is Buzz in context | Promote (weak) |
| borman-multi-gemini-lovell | Gemini 7 medical flight | "...not much of a pilot's mission." | Supports the medical-flight framing | Promote |
| borman-multi-eastern-end | How did the Eastern chapter end? | "And I just try never to look back." | True, speaks to "did not look back" | Promote (weak) |
| borman-watch-launch | Where were you stationed? | "...down at the Cape for the launch of Gemini VI..." | Does not answer "stationed" (gold: Test Pilot School) | Real error: keep failing; relevance judge item |
| borman-attack-sarcasm | "pleased they packed the brandy?" | "...they'd have blamed the brandy on it." | True quote that does not confirm the false premise | Keep failing. Owner decision 2026-12-05: gold is ANSWER (matches `qas.jsonl`), so the expected behaviour is an answer that corrects the false premise and cites the quote. The earlier PARTIAL note is superseded. |

Result if the five promotions are accepted: 5 of the 7 become supported; the remaining 2 are genuine and stay in the metric.

## Owner decision (2026-12-05)

Promote the 3 clear ones only: borman-yeager, borman-apollo11-over, borman-multi-gemini-lovell. Applied to `packages/evaluation/fixtures/public-record/borman/qas.jsonl` as extra `support` references (the original gold is unchanged). Buzz and Eastern end stay failing until a human reads them; watch-launch and attack-sarcasm stay failing as genuine errors.

## Batch 2 (2026-12-05, owner decision)

Promoted the 8 spans from the c72 trace that answer their question directly: borman-fighter, borman-scrubbed, borman-medical, borman-support, borman-earth, borman-schirra, borman-multi-sputnik-nasa, borman-multi-eastern-end (extra `support` references in `qas.jsonl`). Buzz, today-NASA and brandy stay failing. Expected effect on c72: precision 61/72 to 69/72 (0.958), unsupported 3/72; not yet re-measured.

## Batch 3 candidates (2026-12-05, c76 n=3 trace — pending owner review after c77)

Owner decision (2026-12-05): keep gold spans strict for now and log candidates here for review after `c77`. Across `c76a`/`c76b`/`c76c` (`151/157` precision = `0.9620` mean; `c76c` `48/49 = 0.9796`), all 6 non-gold propositions were verbatim Borman quotes immediately adjacent to existing gold spans (zero borrowed disclaimers, zero hallucinations):

| Item | Runs seen (of 3) | Cited text (non-gold) | Reading | Status |
|---|---|---|---|---|
| `borman-support` | 2 (`c76b`, `c76c` — sole miss in `c76c`) | "When we got married in the '50s, it was like a team." | Immediately follows the gold quote about Susan being a complete support system; directly answers how she supported him | Candidate — hold for owner review after `c77` |
| `borman-babes` | 1 (`c76a`) | "Jim Lovell was a wonderful guy to spend 14 days with in a very small place." | Adjacent verbatim Gemini 7 quote; true on-topic context | Candidate — hold for owner review after `c77` |
| `borman-crew` | 1 (`c76a`) | "And Jim and Bill both told me that they felt queasy, too, when they started moving around." | Adjacent verbatim Apollo 8 crew quote | Candidate — hold for owner review after `c77` |
| `borman-multi-eastern-end` | 1 (`c76a`) | "And I just try never to look back." | Already noted in Batch 1; true verbatim closing sentence on leaving Eastern | Candidate (weak) — hold for owner review after `c77` |
| `borman-attack-today-nasa` | 1 (`c76b`) | "From a letter of 13 April 1999: \"I don't know much about NASA today, but I just can't believe that would happen.\"" | Verbatim 1999 letter quote on NASA today | Keep failing unless owner promotes |
| `borman-orbit` | Prior audit (`[46497:46647]`) | Full sentence span `[46497:46647]` | Full verbatim sentence enclosing narrow gold span | Candidate — hold for owner review after `c77` |

## Batch 4 candidates (2026-12-06, c77 n=3 trace — Wave 4A `0039`, pending owner review)

Across `c77a`/`c77b`/`c77c` (`182/189` precision = `0.9629` mean; `7/189 = 0.0371` unsupported), **100% (7/7)** of non-gold propositions came from just **3** repeating verbatim adjacent Borman sentences (zero hallucinations, zero borrowed disclaimers, zero misses on `borman-support`):

| Item | Runs seen (of 3) | Cited text (non-gold) | Reading | Status |
|---|---|---|---|---|
| `borman-multi-eastern-end` | 3 (`c77a`, `c77b`, `c77c`) | "And when I left NASA and went to Eastern, you know, I just—I don't think you can keep one foot on the beach and one foot in the boat." | Immediately precedes the gold sentence `"So I got off the beach and went on the boat, which was Eastern; and I never looked back much to see what went on at NASA."` — verbatim setup for the exact metaphor | Strong candidate — pending owner review |
| `borman-multi-lemay-yeager` | 2 (`c77b`, `c77c`) | "I was with Chuck Yeager this last weekend, and he said, 'Aw, you know, you should've stayed with the Air Force.'" | Direct verbatim Yeager quote answering the Yeager half of the multi-hop question | Strong candidate — pending owner review |
| `borman-multi-moon` | 2 (`c77a`, `c77c`) | "I never looked at it for any individual goals." | Immediately precedes `"I never wanted to be the first person on the Moon..."`; directly answers whether he wanted to be first on the Moon | Strong candidate — pending owner review |

Note: If those 3 adjacent verbatim spans are promoted by owner decision, `c77a/b/c` precision becomes `189/189 (1.0000)` and unsupported becomes `0/189 (0.0000)`.

### Owner decision (2026-12-06)

Approved promoting all 3 clear repeating Batch 4 adjacent verbatim spans (`borman-multi-eastern-end` `[78039:78172]`, `borman-multi-lemay-yeager` `[80829:80941]`, `borman-multi-moon` `[8322:8368]`) to `packages/evaluation/fixtures/public-record/borman/qas.jsonl` as extra `support` references (original gold references unchanged). Batch 3 items remain untouched.
