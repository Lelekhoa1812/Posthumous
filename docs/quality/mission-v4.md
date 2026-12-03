# Mission v4: elite conversation, voice and memory

> Superseded on 2026-12-03 by `mission-v5.md`, which carries every open item with corrected status.

Started 2026-12-02. This file holds every open item for the mission. Each item has an owner area, a done check and a status. `BUILD_STATE.md` records verified tasks; this file records what is still open and why.

The bar: two people talking. The listener should not wait, repeat themselves, or notice the machine. Every factual line is still cited (invariant 4), the voice is still labelled AI (ADR 0007), and unknown history stays unknown.

## Decisions (user, 2026-12-02)

| Decision | Choice |
| --- | --- |
| Architecture | Streaming cascade: streaming ASR, semantic end-of-turn, grounded planner, cloned-voice TTS streamed per verified sentence. First audio target under 1.5 s. |
| Listening | Hands-free open mic with voice detection and semantic end-of-turn, auto-send, tolerant of long reminiscing pauses. Hold-to-talk and typing stay. |
| Eval gold | Blinded audit may add alternative support spans. The reviewer sees the question and source only, never our answer. Criteria and every change are logged in `pressure-suite.md`. |
| Thinking cue | Short non-factual cues in the cloned voice, from a fixed catalogue each keeper approves per language, AI-labelled. |

## Targets

| Measure | Today | Target | How measured |
| --- | --- | --- | --- |
| Voice-to-voice, first audio (p50 / p95) | not measured; whole turn ~1.1 s median plus TTS ~0.35 s first byte plus batch ASR | ≤ 1.2 s / ≤ 2.0 s | harness timing from end of user speech to first audio byte |
| End-of-turn false cut-off | not measured (push-to-talk) | ≤ 3 % of turns on the pause set | scripted pause set, EN and VI |
| Barge-in stop latency | not measured | ≤ 300 ms | scripted barge-in set |
| Follow-up resolution ("what about him?") | 0 (query uses current text only) | ≥ 90 % on the coreference set | eval `coreference_kin` plus new multi-turn set |
| Borman coverage | 48/62 (c35; c34 was 32/62) | ≥ 0.80 | `pnpm eval --suite borman` |
| Citation precision | Borman 59/72, fictional 31/44 (c34/c35, after the gold audit; earlier counts are not comparable) | ≥ 0.98 after gold audit | eval |
| Unsupported propositions | Borman 13/72, fictional 11/42 | < 0.01 | eval |

## Open items

### Conversation (C)

| Id | Item | Done when | Status |
| --- | --- | --- | --- |
| C1 | Stream verified lines to the client as each is ready (SSE `line` events), not one `answer` event | first line reaches the client before style of later lines finishes; contract test | open |
| C2 | Streaming TTS per verified sentence (Fish WebSocket or chunked HTTP), first audio from the first verified line | first audio p50 measured from Australia and in-region | open |
| C3 | Hands-free listening: browser VAD (Silero ONNX), echo cancellation on, auto-send on end-of-turn | pause set passes, barge-in set passes | open |
| C4 | Semantic end-of-turn (Pipecat Smart Turn v3, BSD-2, lists Vietnamese) with a long-pause allowance for reminiscing | false cut-off ≤ 3 % on EN and VI pause sets | open |
| C5 | Streaming ASR (ElevenLabs Scribe realtime; `realtimeToken` exists with no caller) | partial transcripts on screen while speaking; WER parity with batch on the test set | open |
| C6 | True barge-in: user speech while the memorial speaks stops playback within 300 ms, records how much was heard, and the next turn knows what was cut | barge-in set; transcript marks the cut line | open |
| C7 | Conversation memory: previous turns feed query rewriting (coreference, ellipsis), topic continuity, no repeated quotes within a session | multi-turn set ≥ 90 % | open |
| C8 | Thinking cues from a keeper-approved catalogue, played when the plan is not ready by ~600 ms | cue never plays after the answer starts; AI label shown | open |
| C9 | Follow-up suggestions after answers, not only after abstain, drawn from cited neighbouring memories | shown on ANSWER turns; never a claim | open |
| C10 | Transcript restore on reload (exchanges rebuilt from `turns`) | reload keeps the conversation | open |
| C11 | Spoken-length control: 1–4 sentences, ~35 words, enforced in code, not only in the critique | unit test on planner and style limits | open |
| C12 | Display hygiene: DIRECT quotes from transcripts show no hard line breaks or speaker labels ("BORMAN:") | unit test; Borman report utterances clean | open |
| C13 | Conversation eval harness: simulated user turns (pauses, interruptions, follow-ups), latency metrics, LLM-judge naturalness rubric pinned in repo, Full-Duplex-Bench style takeover and backchannel checks | `pnpm eval --suite conversation` runs in CI mode with cassettes | open |
| C14 | Stale latency comments (`talk-sse.ts`, `turns/route.ts` say plan p95 ~15 s) | comments match measurements | open |

### Answer quality and eval (A)

| Id | Item | Done when | Status |
| --- | --- | --- | --- |
| A1 | Verifier matched quotes only exactly; hard-wrapped transcripts failed | `locateQuote`, Borman coverage 13/62 → 45/62 | done (d8ffd2c) |
| A2 | Judge input bug: `spanQuotes` slices unit text with file offsets, wrong for multi-span units | judge sees the cited words; unit test | open |
| A3 | Blinded gold audit for missed citations (Borman and fictional) | audit log in `pressure-suite.md`; rerun | open |
| A4 | Sarcasm and background-TV items: planner answers with a non-answering quote | relevance check rejects; items pass | open |
| A5 | Borman abstains remaining (fighter, explorer, catch-up, support): recall misses 6, planner abstain 5 | traced per item | open |
| A6 | Vietnamese pressure set and `--set pressure` run on current code | numbers recorded | open |
| A7 | Planner latency from the production region | measured in cle1 | open |

### Voice (V)

| Id | Item | Done when | Status |
| --- | --- | --- | --- |
| V1 | ADR 0011 change: judge speaker likeness on probe lines ≥ 3 s; Vietnamese short tone carriers on tone only | user decision, ADR amended | ask |
| V2 | Live Fish clone/TTS bench (free tier, needs user confirmation) | bench numbers recorded | ask |
| V3 | Consented Vietnamese speaker recordings (`docs/ops/vietnamese-test-speaker-kit.md`) | recordings in hand | waiting on user |
| V4 | F0 tone classifier is weak (48.5 %, report-only); forced-alignment tone metric | tone error measured per syllable | open |
| V5 | Studio speaker-choice UI not browser-verified | screenshots at 1440/390 | open |

### Governance (G)

| Id | Item | Status |
| --- | --- | --- |
| G1 | Eval scoring changes (refusal accounting, same_name gold, gold audit) flagged for owner review | flag |
| G2 | Hume EVI/TTS sunset reported for 13 Nov 2026 in one source; not used here, noted for vendor list | note |

## Research

- `reports/Natural voice conversation agents.md` and its notes folder.
- Earlier: `reports/Voice twin cloning and idiolect.md`, `reports/Vietnamese subjects and voice cloning.md`, `reports/Speaker verification model choice.md`.
