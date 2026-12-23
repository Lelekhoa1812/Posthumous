# Handoff: Talk turn-taking, mission closed

_Written: 2026-12-09. Focus for next session: general continuation. No new work is open. Wait for the owner's direction._

**Start here:** The turn-taking mission was closed by the owner after commit `fbd7ce1`. Git is clean on `main`, matches `origin/main`, and CI and production were reported green at that commit in the previous session. This session did not re-run tests. Do not start new work unasked. If the owner returns, begin with the owner-only device test in section 5, or with the first item in section 5 of "Next Steps" below.

## 1. Goal & Scope
- Objective (closed): make the Talk voice agent's turn-taking, barge-in, backchannels, repair and latency feel natural. Pressure-test it against public references and close the gaps in `docs/quality/conversation-gap-inventory.md`.
- Mission rules the owner set and kept in force:
  - Any decision or confirmation goes through `AskUserQuestion` only.
  - Never end the loop mid-way with a report-only stop.
  - Close only after the owner confirms nothing remains.
- Constraints:
  - Paid providers are free tier only unless the owner approves a specific call. One live speech-to-text call was approved and used.
  - Never print secret values from `.env`.
  - No commit trailers. The owner's memory rule overrides the attribution reminder.
  - A push to `main` deploys production (Vercel).
- Out of scope now: a full-duplex architecture (C-G8 recommends keeping the cascade), and any device or hardware testing that needs the owner.

## 2. Current State & Changes Made
- Git: branch `main`, HEAD `fbd7ce1`, equal to `origin/main` (`https://github.com/Lelekhoa1812/Posthumous.git`). Working tree clean at the time of writing.
- Commits this stretch, newest first:
  - `fbd7ce1` one approved live speech-to-text probe on a short sound (C-G7).
  - `f59d6ed` repair from a short sound said while the memorial speaks (C-G7).
  - `ae6c321` gap inventory: verified root cause of a bare "what?" ignored during speech (C-G7).
  - `0ee338e` Silero v5 browser parity on real audio (C-G5); shared WAV helpers.
  - `1a5951b` Smart Turn browser worker parity check; wasm-only onnxruntime import.
  - Earlier in the same run: `0fd41ee`, `c70d917`, `c5b5e3c`, `34b637f`, `5d59eb7`, `53a2401`, `50f690b`.
- Short-sound repair path (C-G7):
  - `apps/web/src/lib/talk/endpoint.ts:297` adds `bargeInCleared` with `startMs` and `endMs`. It is emitted at `endpoint.ts:438`.
  - `apps/web/src/components/talk/use-hands-free.ts:502` `transcribeShortSound` sends the cleared sound to `/api/v1/talk/{id}/transcribe`. The call is made at `use-hands-free.ts:564`.
  - `apps/web/src/components/talk/talk-room.tsx:597` `routeRepair`. It is called from `onShortSound` (`:645`) and from `onTranscript` (`:708`).
  - Test: `apps/web/test/unit/endpoint.test.ts` asserts the cleared bounds.
- Silero parity (C-G5):
  - `apps/web/scripts/probes/silero-browser-parity.ts` and `apps/web/scripts/probes/wav-io.ts` (new shared WAV helpers).
  - `docs/quality/probes/silero-browser-parity.json`: 200 AMI frames, 93 speech, 100 silence. Worst difference 5e-8 against a tolerance of 1e-3.
  - `scripts/ui/talk-e2e.mjs` adds the `silero-browser-parity` check (skipped without local audio).
- Live probe (C-G7):
  - `apps/web/scripts/probes/short-sound-stt-probe.ts` makes exactly one call through the production transcriber.
  - `docs/quality/probes/short-sound-stt-probe.json`: 576 ms clip, non-empty text, 692 ms latency, `callsIntended: 1`.
- Reported in the previous session (not re-run here): unit tests 333 pass, typecheck clean, `src` lint clean with `--max-warnings=0`, browser E2E 15/15, CI green on `0ee338e`, `ae6c321`, `f59d6ed` and `fbd7ce1`.
- Services running: none.
- Unverified: whether the `short-sound-stt-probe.json` run left no transcript on disk. The script is designed not to store it. Check the file if in doubt.

## 3. Key Decisions & Rationale
- Duck and keep speaking on a possible interruption (C-G9). Why: "mm-hm" should not silence the memorial. Source: owner answer, `talk-room.tsx` `softBargeIn`, `false-barge-in.ts` `holdAction`.
- Keep a 6 s hold cap (`HOLD_MAX_MS = 6000`, `false-barge-in.ts:10`). Source: owner answer.
- Early-cut trial at `LEXICAL_THRESHOLD_COMPLETE` 0.78. Source: owner answer; `BUILD_STATE.md` T1.
- Commit short sounds (C-G7). Why: a bare "what?" during speech was ignored, because the endpointer clears sounds under 500 ms as backchannels and never commits them. Cost: one speech-to-text call per backchannel during speech. Source: owner answer.
- Only repair requests act on a short sound. Other short sounds are ignored. The repair reply replays the last answer with no new question and no model call.
- A cleared sound is not a turn, so it is never committed as a turn. This corrects an earlier wording that said it "never reaches speech-to-text". It does reach speech-to-text now, but only through the new path.
- Keep the cascade (VAD, then ASR, then LLM, then TTS) and do not move to full-duplex (C-G8). Why: grounding and consent gates need the transcript before speech.
- Skip the echo recording on the owner's laptop (C-G5). Source: owner answer "Not now".

## 4. Failed Attempts & Gotchas
- Silero probe imported `smart-turn-browser-parity.ts`, which runs its `main()` on import and rewrites its JSON. Fixed by moving the WAV helpers to `wav-io.ts`. Do not import a probe for its helpers. Check `git diff` on the smart-turn JSON after any probe refactor.
- `Tensor` was not assignable to `TypedTensor<"float32">` for the Silero `state`. Fixed by typing it as `ort.TypedTensor<"float32">`.
- The Silero reference window at 60 s was flat (mean 0.0068). Use the window scan that picks 74.27 s, which has both speech and silence.
- `onnxruntime-web/wasm.js` does not exist in the package. Use `dist/ort.wasm.bundle.min.mjs` (the default import condition).
- The short-sound probe's first attempt found no run of 384 to 512 ms and stopped before any paid call. It now uses the first run of at least 12 frames, with a 14-frame clip.
- The shell has no `timeout` command on macOS. `sleep 60` followed by a command was blocked by the harness. Use `gh run watch` and `vercel inspect <url> --wait` instead.
- `no-this-alias` lint error in `apps/web/test/unit/wave14a-voice-overlap.test.ts`. Suppressed with a reason comment. CI lints only `apps/web/src`, so this did not gate CI.
- Unverified: a direct unit test of `transcribeShortSound`. It is a React hook closure. The behaviour is covered only by typecheck, E2E no-regression and the single probe.
- Unverified: the Fish Audio fallback. It runs only when ElevenLabs is exhausted or unconfigured. The probe reported no error, so the one call probably was the only one, but this was not confirmed.
- Gap: `BUILD_STATE.md` has no row for the Silero parity or the short-sound work. `AGENTS.md` asks for an update with every verified task. See Next Steps.

## 5. Next Steps
1. Owner decision first. Do not start code work unasked. Ask the owner, through `AskUserQuestion`, whether to continue, and which of the owner-only items below to do.
2. Housekeeping, safe to do on owner direction: add rows to `BUILD_STATE.md` for the Silero parity (`0ee338e`), the short-sound repair (`f59d6ed`, `ae6c321`) and the probe (`fbd7ce1`). Start by reading the T1 row for format. Commit only that file.
3. Owner-only device test, once the owner has a speaker and mic:
   - Play an answer, say "mm-hm" over it, and confirm the voice keeps going at lower volume (C-G9).
   - Ask a question and confirm it stops (C-G9).
   - Say "sorry, what?" during the answer and confirm a replay with no new facts (C-G7).
4. Owner-only, need approval first:
   - Real-echo recording on the laptop, to set the residual echo level (C-G5). The owner said "Not now".
   - Consented Vietnamese turn data and labelled EN and VI turns (C-G6, C-G1). Target: candidate end-of-turn p50 at or under 500 ms, with false cuts held at 0.
   - Deferred listener acknowledgements (C-G2). Needs paid TTS and a voice-use decision under ADR 0007.
   - AMI licence check before wider use.
5. Definition of done for any further work: `pnpm typecheck`, `pnpm test` and `pnpm ui:talk-e2e` all pass, CI is green on the pushed head, and the gap inventory and `BUILD_STATE.md` are updated to match.

## 6. Relevant Files & Skills
- Inspect first:
  - `docs/quality/conversation-gap-inventory.md` (gap list C-G1 to C-G9, owner questions in section 5).
  - `BUILD_STATE.md` (T1 row, blockers).
  - `apps/web/src/lib/talk/endpoint.ts` and `apps/web/src/lib/talk/false-barge-in.ts` (endpointer, hold policy).
  - `apps/web/src/components/talk/talk-room.tsx` and `apps/web/src/components/talk/use-hands-free.ts`.
  - `scripts/ui/talk-e2e.mjs` (browser harness, `pnpm ui:talk-e2e`).
- Reference docs:
  - `research_notes/Conversational agent turn-taking benchmarks/` and `reports/Voice agent turn-taking teardown.md`.
  - `docs/quality/echo-barge-in-probe.md`, `docs/quality/probes/smart-turn-real-audio.md`.
  - `AGENTS.md` for repo rules (invariants, secrets, commands).
- Superseded handoff: the earlier `handoff.md` (Waves 0 to 16, Wave 17 in flight, commit `675bae7`) was replaced by this file. Retrieve it with `git show 675bae7:handoff.md`. Its open items were resolved later in git history: Wave 17 `dbbd014`, its production rollout with migrations 0046 and 0047 `d356bac`, migration 0048 `216b8b9`, and passkeys for step-up with migrations 0050 to 0053 `348ab03`. The `scratch/c79` folder it cited is not in the repo, so the `c79` sandbox results are Unverified.
- Skills/tools to load: None needed. Read `AGENTS.md` and this file first. Run `pnpm` commands from the repo root.
