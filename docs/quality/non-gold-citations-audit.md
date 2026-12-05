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
