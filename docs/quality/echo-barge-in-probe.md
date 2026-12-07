# Echo and barge-in probe (synthetic, 2026-12-07)

Gap C-G5 in `conversation-gap-inventory.md`. Probe: `apps/web/scripts/probes/echo-barge-in-probe.ts`. Data: `docs/quality/probes/echo-barge-in-probe.json` (derived numbers only).

## Method

No hardware is available here, so the echo is modelled and the rest is real:

- The agent's playback reaches the mic through a direct path at gain g plus three reflections (40, 65, 110, 170 ms), with room noise at RMS 0.002. The playback is RMS 0.1 (about -20 dBFS). The gain sweep is 0.3, 0.1, 0.05 and 0.02, so the echo RMS is about 0.033, 0.011, 0.006 and 0.003.
- The mic stream runs through the real Silero v5 model that the browser loads (`public/vad/silero_vad_v5.onnx`), on onnxruntime-web's Node wasm backend, then through the real `Endpointer`.
- Speech is synthetic (macOS `say`): agent Karen and Moira, user Daniel and Samantha. No recorded person's voice is used.
- Two modes: `first` (no warm-up, 1000 ms first-use grace) and `converged` (a 2.5 s echo-only warm-up turn first, then the 300 ms converged grace).
- Trials: 8 echo-only agent turns, 8 interruptions ("Wait, can you tell me more about the lake?" 3 s into the agent turn, at user RMS 0.04 and 0.015), and 4 backchannels ("mm-hm, yeah.").

Not modelled: the browser's own echo cancellation (AEC) and its real residual level, speaker distortion, and room acoustics. The residual gain at which echo becomes a problem on real hardware is therefore unknown. This probe gives the sensitivity, not the hardware figure.

## Results

| Measure | First turn | Converged |
| --- | --- | --- |
| Echo-only, false barge-ins at gain 0.3 / 0.1 / 0.05 / 0.02 | 2 / 2 / 0 / 0 | 2 / 2 / 0 / 0 (plus warm-up turns: 9 in total) |
| Interruption detected, trials | 6 of 8 | 6 of 8 |
| Interruption latency, median (current rule) | 1528 ms | 1228 ms |
| Backchannel, bargeIn fired (hold started) | 4 of 4 | 4 of 4 |
| Backchannel, hold until the clip ends, median | 1016 ms | 1028 ms |

- **Echo at RMS 0.011 (gain 0.1) is over the barge-in floor (0.008) and fires.** At RMS 0.006 (gain 0.05) it does not. The floor sits between them. Residual echo at about -20 dB relative to playback is enough to cut the agent off with the current floor.
- **Latency is set by the run rule.** Silero marks the word "Wait" voiced for about 450 ms, then a dip of about 220 ms. Above the loudness floor, the gap between words is about 450 ms. The run rule resets on any gap longer than one frame, so the 500 ms confirmation starts again after the dip. The confirmation then lands about 1.2 s after the user starts.
- **Backchannels fire the hold.** "mm-hm, yeah." lasts about 1 s, so it passes the 500 ms confirmation. Before this change, the talk room paused the voice until the transcript arrived, so the memorial stopped for about 1 s on each backchannel.

### Confirmation policies (offline, same frames, after grace)

| Policy | Echo false trials (first / converged, of 8) | Interruption detected (of 8, first / converged) | Median latency, ms (first / converged) |
| --- | --- | --- | --- |
| Run, 1 gap frame (current) | 4 / 4 | 6 / 6 | 1528 / 1228 |
| Run, 8 gap frames (256 ms bridge) | 6 / 6 | 4 / 4 | 1208 / 1228 |
| Window, 500 ms of loud speech in 1 s | 4 / 4 | 4 / 4 | 856 / 844 |

- The 256 ms dip bridge raised echo false triggers and did not shorten the confirmation. It was tried, measured and reverted.
- The window rule is faster on the interruption trials, but it fires on echo at about the same rate and fires before the user speaks more often (4 of 8 against 2 of 8 for the current rule).
- Owner decision 2026-12-07: keep strict runs.

## Owner decisions this probe informed (2026-12-07)

1. **Backchannel: duck and keep speaking.** On a possible interruption the voice stays ducked and keeps playing. It stops when a decisive partial or the held transcript confirms a real interruption, and it resumes unducked on a backchannel. A pause command hardens the hold into a paused one. Implemented as a soft hold in `talk-room.tsx`.
2. **Barge-in confirmation: keep strict runs.** Revert the 256 ms bridge. The 1.2 s latency stays for now.

## Limits and next steps

- The soft hold has no direct automated test. The browser E2E (13/13) passed as a no-regression check. It needs a device test with a real speaker and mic.
- Real echo needs a recording through the laptop speaker and mic (the owner has not approved one). That is the only way to set the real residual level, and so the real false-barge-in rate.
- Voiced-lag from onset is about 0 in this probe because the TTS clips start abruptly. Real speech has a breath before the first word, so the latency will be longer on real speech.
