# Conversational agent: gap inventory (mission v6, 2026-12-07)

Scope: the Talk room's turn-taking, barge-in, backchannel, latency and prosody, measured against public references. Companion to `conversation-eval.md` (scripted metrics, mission C13) and `mission-v6.md`. Owner brief: make the agent talk back and forth like two people, with no friction, when listening and when responding.

Evidence grades: **[code]** read in this repo; **[public]** verified in a public source this session; **[snippet]** search snippet only, not opened; **[unverified]** stated from memory, not checked.

## 1. What already exists (code [code])

| Capability | Where | State |
| --- | --- | --- |
| Hands-free turn ends from silence, with hesitation and backchannel windows | `apps/web/src/lib/talk/endpoint.ts` | Fallback 1.5 s, hesitant 2.8 s, backchannel 550 ms, hesitant-incomplete 4.2 s |
| Learned end-of-turn | `smart-turn*.ts`, `use-hands-free.ts` | Smart Turn v3 in the browser; verdict ends or holds the pause |
| Barge-in with confirmation, ducking and restore | `endpoint.ts`, `talk-room.tsx` | 250 ms duck, 500 ms confirm, RMS floor, echo grace window |
| Backchannel hold and resume | `talk-room.tsx`, `stream-player.ts` | Held playback resumes on "mm" and similar |
| Thinking cue while the answer is produced | `use-thinking-cue.ts` | Present |
| Latency stages (speech end to first audio) | `lib/talk/latency.ts` | Measured per turn; no published target |
| Scripted turn-taking suite | `conversation-metrics.ts`, `conversation-eval.md` | 13 scenarios, two passes (fallback and verdict) |
| Filler cap and style control | `packages/answer/src/filler-cap.ts` | At most one added filler per turn |

## 2. Public references (what top systems and benchmarks do)

- **Human gaps are short.** Stivers et al. (2009, PNAS 106(26):10587–10592, 10 languages) **[verified, 2026-12-07]**: mean response offset +208 ms, cross-language median +100 ms, language medians 0 to +300 ms, overall mode 0 ms. Italian is the only language given an overlap rate (17% of responses overlap). Vietnamese is not in the sample: https://pubmed.ncbi.nlm.nih.gov/19553212/
- **Repair latency:** Full-Duplex-Bench v1.5 (arXiv 2507.23159, v3 28 Jan 2026) states that effective human-like repair "typically requires" a response latency of 1.5 s or less **[verified quote; the human source behind it is unverified]**.
- **Full-Duplex-Bench** (Lin et al., arXiv 2503.04721, ASRU 2025) scores pause handling, backchannelling, turn-taking and interruption. v1 uses takeover rate and response latency; v1.5 adds background speech and user backchannels; v2 (ACL 2026) is multi-turn **[public, from the arXiv record and a secondary summary]**. Repo: https://github.com/DanielLin94144/Full-Duplex-Bench
- **OpenAI Realtime** (client events reference, fetched 2026-12-07) **[verified]**: `server_vad` `silence_duration_ms` defaults to 500 ms; `threshold` 0.5; `prefix_padding_ms` 300 ms. `semantic_vad` `eagerness` defaults to `auto` (= `medium`). With VAD on, a detected interruption cancels the response. No minimum barge-in duration and no echo handling are documented. No official latency figure is published (the gpt-realtime launch says only "reduces latency").
- **Gemini Live** **[verified from AI Studio and Vertex pages, no dates shown]**: automatic VAD is on by default; proactive audio is always on for newer Live models and configurable on 2.5; on a detected interruption generation is cancelled and discarded. Sources conflict on the default silence window (about 800 ms on the capabilities page; not stated in the API reference) and on start-of-speech sensitivity (HIGH in the reference, LOW in sample code). Treat both as unresolved. **Live probe 2026-12-07** (synthetic speech, five runs per condition, `docs/quality/probes/gemini-live-turn-probe.json`): median end-of-speech to first model audio was 1344 ms at the server default, 1153 ms at `silenceDurationMs` 500, 1164 ms at 800 and 2394 ms at 2000, with no errors. So the default behaves like the 500 to 800 ms setting, which resolves the silence-window conflict in practice. Barge-in and backchannel behaviour are still unprobed.
- **Backchannels from vendors:** no official source documents backchannel audio while the user speaks. A Vertex snippet says proactive audio helps the model "back-channel" **[snippet]**.
- **Repair from vendors:** no documented repair behaviour found in either vendor's pages **[gap in the public record]**.
- **Not yet checked in this pass:** Gemini Live, Sesame, Pi and Moshi backchannel behaviour and their latency numbers. These need opened sources before any claim about them is written.

## 3. Gaps (ranked by impact on the owner brief)

| Id | Gap | Evidence | Why it matters | Testable next step | Needs owner? |
| --- | --- | --- | --- | --- | --- |
| C-G1 | **End-of-turn is slower than the public references, on the paths that matter.** Corrected 2026-12-07 after reading `endpoint.ts`: with a *complete* Smart Turn verdict the turn ends at once, so live end-of-turn ≈ `CANDIDATE_MS` (400 ms of silence) plus local model time. The 1.5 s fallback applies only when no verdict arrives, and 3.0 s after an *incomplete* verdict (4.2 s on hesitant tails, reminiscing pauses). The verdict-pass target is p50 ≤ 800 ms, p95 ≤ 1.0 s, measured against a simulated judge. Public references: human median gap +100 ms (mean +208 ms, Stivers 2009, verified); OpenAI server VAD default 500 ms silence; LiveKit min endpointing delay 0.5 s; Pipecat recommends a 0.2 s VAD stop with Smart Turn. Our 400 ms candidate delay is the main controllable term. Lowering it adds verdict calls on breaths, so it needs labelled data before a change. | `endpoint.ts` constants; `VERDICT_EOT_P50_MAX_MS = 800` | Largest single source of "friction" | Measure real-audio EOT on a labelled set; set targets from the measured distribution, then tighten the verdict path (candidate p50 ≤ 500 ms) with false cuts held at 0 | Yes: labelled consented speakers (P6) |
| C-G2 | **No listener-side acknowledgement from the memorial's voice.** The agent never says "mm-hm" or similar while the family member talks. Backchannels are only *handled* (held and resumed), not *produced*. | `talk-room.tsx` has no producer for acknowledgements | Full-Duplex-Bench measures user backchannels and system behaviour; a silent listener feels robotic | Design: pre-rendered short acknowledgements from the consented voice, played only in pauses under 1 s, never on a turn the user has not finished. Gate: no overlap with user speech, no more than one per 8 s | Yes: paid TTS for the clips and a voice-use decision (ADR 0007) |
| C-G3 | **Verdict pass is scored against a simulated oracle judge** (300 ms after each candidate), not against Smart Turn on real audio. The 800 ms and 1.0 s targets therefore prove the plumbing, not the live model. | `conversation-eval.md` "scripted judge is an oracle" | Live latency and cut rates are unmeasured | Replay recorded real-audio frames through the real Smart Turn worker in the browser test harness (no paid call), and log per-decision time | No (local, free) |
| C-G4 | **No first-audio target.** `latency.ts` records `speechEnd → firstAudio` but no budget and no alert. **Partly fixed 2026-12-07:** owner adopted p50 ≤ 1.2 s and p95 ≤ 2.0 s as a measurement target; `firstAudioBudget` in `conversation-metrics.ts` (unit-tested). Not yet surfaced in `slo.md` or a gate. | `latency.ts`, `talk-metrics.ts` | Without a target, regressions in the answer path go unseen | Set a p50 and p95 budget for speech end to first audio on the production instance; add it to `docs/ops/slo.md`; gate in the talk e2e | No, but the budget needs an owner sign-off |
| C-G5 | **Echo and barge-in are unverified on hardware.** Thresholds (RMS floor 0.008, 1 s first-use grace) are tuned on synthetic frames. | `endpoint.ts`; release notes say "Not verified: echo leaking from speakers" | A false barge-in cuts the memorial off mid-sentence; a missed one ignores the listener | Inject a recorded echo tail (speaker-to-mic impulse response) into the frame stream as a scripted test; measure false barge-in per minute | No (local) |
| C-G6 | **Vietnamese turn cues are lexical guesses.** Particles and hesitation tails come from hand-written lists, with no labelled corpus. | `endpoint.ts` VI sets | Vietnamese particles (ạ, nhé, mà) end turns early or late | Build the EN+VI turn set (P6) and fit the hesitant and complete lists against it | Yes: consent and labelling |
| C-G7 | **Repair and turn-level prosody are not evaluated.** No test covered the agent recovering from a misheard turn, or from a user who asks it to repeat. **Partly fixed 2026-12-07:** `isRepeatRequest` (EN and VI, whole short utterances only) replays the last spoken answer from the clip cache, with no new question and no model call (`false-barge-in.ts`, `talk-room.tsx` branch 3b, 4 new unit tests, 317/317 unit). Not device-tested. Held barge-ins still go through the existing path, and a bare "what?" during speech is ignored. Speaking rate and pause placement still come from the TTS settings only. | No repair scenario in `conversation-eval.md` | Repair is where human conversation recovers most; a bad recovery feels like a machine | Add scripted repair scenarios (user says "sorry, what?" after a reply), and assert a short re-answer with no new facts (grounding rule) | No (local) |
| C-G8 | **Full-duplex is not built.** Turn-taking runs as cascade (VAD, then ASR, then LLM, then TTS). This is the normal architecture for grounded memorial answers. | Architecture | Grounding and consent gates need the transcript before speech, so full-duplex is not a drop-in change | Keep cascade. Reduce its latency (C-G1, C-G4) and add acknowledgements (C-G2) instead | Architecture decision, recommend no change |

## 4. Recommended order (this mission)

1. **Now, local and free:** C-G3 (real-frame replay through the real Smart Turn path) and C-G5 (echo tail injection). Both lift the evidence before any tuning.
2. **Now, local and free:** C-G7 scripted repair scenarios, and the C-G4 budget written into `slo.md` for owner sign-off.
3. **After owner consent:** C-G1 tuning on the labelled EN+VI set (P6, P7), C-G2 acknowledgements (paid TTS, ADR 0007), C-G6 Vietnamese lists.

No gold edits, no paid runs and no production credentials are needed for steps 1 and 2.

## 5. Open questions for the owner

1. Consent and labelling for the EN+VI turn set (P6), which C-G1 and C-G6 depend on.
2. May the memorial's consented voice produce short acknowledgements (C-G2) in a memorial? This touches ADR 0007 and the AI label.
3. Approve a first-audio budget (C-G4) as a release gate, and at what p95?
