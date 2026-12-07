# Code audit of the v2 dossier's talk-room bugs (2026-12-07)

Source claims: `reports/Conversational agent reverse-engineering v2.md` section 2.3 (dated 5 Dec 2026). Each claim was checked against the current code on `main` (commit 351283d and later). Grades: FIXED (code now does what the fix asked), PARTLY (some of the fix is in), OPEN (still true), STALE (the claim no longer describes the code).

| Claim | Code evidence (current) | Grade |
| --- | --- | --- |
| A. Thinking cue self-interruption: `agentSpeaking` ignores the cue, so cue echo starts a turn | `apps/web/src/components/talk/talk-room.tsx:591` passes `agentSpeaking: ... || cue.playing || playingOriginal !== null`; `use-thinking-cue.ts:21-22, 46` exposes `playing` | FIXED |
| B. `cue.settle()` blocks the first segment's TTS fetch | `talk-room.tsx` near 2105-2113 starts `clipFor(answered.turnId, firstIndex, 0)` before `cue.settle()`; the PCM path near 1994 hands off pre-fetched PCM (`cancelPrefetchedPcm`) | PARTLY: prefetch overlaps the cue on both paths. Not measured: the handoff gap is not in any metric |
| C. Backchannels ("mm-hm", "ừ", "dạ") during a held barge-in become a new question | `apps/web/src/lib/talk/false-barge-in.ts` has `STOP_OR_QUESTION_TOKENS`, `EN_SINGLE` and VI lists, `isBackchannelOrNonSpeech` (line 162); `talk-room.tsx:609-610` resumes playback without calling `ask()` | FIXED for short lexical cases. Still open: multi-word backchannels not in the lists, and a 6 s `HOLD_MAX_MS` wait when no transcript arrives |
| D. Hard volume step causes a click; `agentSpeaking` stale while paused for hold | `stream-player.ts:1050-1064` ducks with `gainNode.gain.setTargetAtTime`; `talk-room.tsx:591` already masks `pausedForHold` | FIXED on the PCM path. The blob fallback (`talk-room.tsx:126-132`) still ramps `audio.volume` by rAF; a smooth ramp, not a step |
| E. Smart Turn pinned to v3.1; FFT runs on the main thread | `smart-turn-core.ts:16` and `scripts/fetch-smart-turn.mjs:17` pin `smart-turn-v3.2-cpu.onnx`. `smart-turn.ts:115-146, 185` send work to `smart-turn.worker.ts`, which runs `logMelFeatures` and `InferenceSession.create` (lines 37, 54); the main thread falls back only if the Worker fails | FIXED (model and worker). The main-thread path remains only as a fallback |

## Consequence

Four of five bugs in the v2 dossier are already fixed, or partly fixed, in code. The v2 dossier's PR list (section 3) was written against an older tree; PR #1 (cue self-interruption and backchannel recovery) and PR #5 (Smart Turn v3.2) are done. Future planning should start from this audit, not from the v2 PR list.

## Still open after this audit (feeds the gap inventory)

- C-G1 end-of-turn speed (fallback 1.5 s; verdict path not measured on real audio).
- C-G2 no acknowledgements produced by the memorial's voice.
- C-G4 no first-audio budget or alert (`talk-metrics.ts` and `latency.ts` record stages).
- C-G5 echo and barge-in thresholds unverified on hardware.
- Multi-word backchannel coverage (EN and VI lists are single-token).
- Blob-fallback ducking is a volume ramp, not a gain node.

## Follow-up

- Bug E's worker move is confirmed in code. The main-thread fallback (`smart-turn.ts`) is still a possible stall if the Worker fails; a Worker failure is a rare path and is not measured.
