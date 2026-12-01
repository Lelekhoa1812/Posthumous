# Critique: voice likeness and the activation gate

Date: 1 December 2026. Angle: does the clone sound like the person, and does the strict gate in ADR 0011 actually decide that?

Audio is the public-domain NASA oral histories already on disk for this repo: Frank Borman and Wally Schirra. No living private voice was used. The speaker model is the pinned ECAPA ONNX. Its sha256 matches `ECAPA_ONNX_SHA256`. `SPEAKER_ONNX_PATH` and `SPEAKER_ONNX_URL` are unset in this environment, so the loader was given that local file through `loadEcapaSpeakerVerifier`. Nothing was written to object storage.

Live Fish cost, paid `s2.1-pro`, memorial key, latency `low`: **12 syntheses, 284 characters, 0 cache hits**. Speech-to-text: **9 calls, 13.0 s of audio**. The first byte of the first call took 2116 ms. The next eleven calls took 377–464 ms to the first byte.

The earlier critique `docs/quality/critique/voice.md` is out of date. Several of its claims are now wrong. The likeness decision is still not fit to activate.

## Verdict

**Maturity of likeness and the activation gate: 33%.**

The pieces are real. The cut is 60–120 s. ECAPA runs. Vietnamese tone lines exist. Activation stays locked until the cut is accepted, the probes pass, and the speaker score is a pass. Memorial playback refuses the free Fish model. The AI label is on the preview control for the whole card.

The gate does not yet answer “is this his voice?”. On a file the family would actually hear, the speaker check throws, because the probe is an MP3 and the verifier accepts only WAV. Where a number is produced, the floor is cosine 0.25. On this archive the genuine Borman cloud starts at 0.75. Schirra, a different man, tops out at 0.232. The floor sits in the gap, 0.018 above the impostor and 0.45 below the genuine minimum. A weak clone, a music bed, and a telephone take can clear it.

**Single biggest gap:** the activation speaker check scores the wrong bytes at the wrong threshold, and often scores nothing at all.

## What the old critique got wrong

Checked against the code on this date.

| Old claim | Today |
|---|---|
| Nothing asks “is this their voice?” | ECAPA is wired. `SPEAKER_SIMILARITY_FLOOR` is 0.25. ADR 0011 §5.3 asks for the bench threshold. The bench on this subject proposed 0.77. The code did not take that number. |
| One probe may fail. Mean tone error is ignored. | Every probe must pass. There is no n-1 waiver (`packages/voice/src/quality.ts` L21–L22, L106). Vietnamese probes use tone error 0 (`quality.ts` L62–L65). |
| 8 kHz is refused. | 8 kHz is a warning, `band_limited`. It can enter the training cut. |
| The trainer receives up to 180 s by SNR, with no cut. | `chooseCloneSamples` is no longer on the build path. `selectCleanCut` proposes 60–120 s. It does not hold 20 s back. |
| Default model is `s2.1-pro-free`. | Default is paid `s2.1-pro`. This run used that model. |
| The AI label shows only while audio plays. | The tag is always on the preview button (`voice-studio.tsx` L795). It is 11 px (`voice.module.css` L576–L585). |
| There is no audio cache. | Preview audio is cached by model, replica, text, and settings. |

Claims that still hold: Fish enhancement is off (`providers/fish.ts` L89). The sample SNR is an energy percentile, and music can hide in it. Tone is an orthographic check, not an F0 check. A new microphone take is not matched to the person who died.

## The bar

On this ECAPA checkpoint, same-speaker Borman audio is a tight cloud.

- Held-out genuine vs the held-out centroid: n=18, minimum **0.750**, median **0.846**, maximum 0.938.
- Training clips vs that centroid: n=22, minimum **0.700**, median 0.845.
- Wally Schirra vs the same centroid: n=10, median 0.158, maximum **0.232**. None reach 0.25.
- The interviewer on the Borman tape: n=10, median 0.048, maximum 0.156.

A likeness pass on this embedding has to sit with the genuine cloud, at or above about **0.75**, and stay far above the impostor maximum of **0.23**. Cosine 0.25 is the SpeechBrain “same speaker on VoxCeleb” helper (`speaker.ts` L11–L16). The file comment already says a clone can clear 0.25 and still sound wrong. ADR 0011 §5.3 says the threshold is the one the voice bench sets. The bench’s own rule for this subject was the genuine 10th percentile, **0.77**.

The commercial bar for an instant clone is still “one speaker, one to two minutes, no music, no second voice” (Fish and ElevenLabs IVC). Professional cloning that learns pace from half an hour of one speaker is the wrong product here: the project record says ElevenLabs PVC needs a live check by the account holder. A person who has died cannot do that. The fair bar for this build is the genuine cloud above, plus the words of the line, plus the person’s own pauses.

## Measurement table

Similarity is ECAPA cosine against the Borman held-out centroid, unless a row says otherwise. WER is token error from `scoreRoundTrip` with `cloneRoundTripThresholds`. Loudness is integrated LUFS from `measureLoudness`. The gate column is the product decision those functions return.

| Sample | Similarity | WER | Loudness | Gate | Reasons |
|---|---:|---:|---|---|---|
| Borman held-out, genuine (n=18) | min 0.750, median 0.846 | — | −35.3 to −31.9 LUFS | Reference cloud | Genuine floor for this man |
| Borman train clips (n=22) | min 0.700, median 0.845 | — | — | Reference | Same speaker |
| Schirra clips (n=10) | median 0.158, max 0.232 | — | — | Fail | Below 0.25. Margin to the floor is 0.018 |
| Interviewer on the Borman tape (n=10) | median 0.048, max 0.156 | — | — | Fail | Below 0.25 |
| Cached Fish English probes, rescored today (n=10) | min 0.591, median 0.730 | 9/10 passed on the 1 Dec bench STT. Not re-transcribed today | −16.6 to −13.8 LUFS, peaks −1.3 to −0.77 dBTP | Would pass 0.25. Would fail a 0.75 likeness floor | Best line is still under the genuine minimum |
| Gate path, “Take your time. There is no rush.”, default Fish body | Throws. Decoded WAV scores 0.643 | Not sent to STT | Raw −17.9 LUFS, peak −1.13 dBTP | **Throw** | `not_riff`. MIME `audio/mpeg`. Magic `fffb` |
| Same line, memorial WAV, `normalize: false` | 0.679 | 0.000. Heard the line | Raw −14.0 LUFS, peak −0.69 dBTP. After playback −16.0 LUFS, peak −2.73 dBTP | Round trip pass. Speaker pass at 0.25. Fail at 0.75 | F0 median 126 Hz. No pause ≥ 200 ms |
| Same line, two sentences joined as playback does | 0.724 | — | Playback −16.0 LUFS, peak −4.38 dBTP | — | Join is 1997 ms. One-shot is 1904 ms. The sentence boundary added 93 ms |
| “What would you like to talk about today?” | 0.565 | 0.000 | Raw −18.6 LUFS. Playback **−19.1 LUFS**, peak −1.00 dBTP | Pass at 0.25. Outside the genuine cloud | Peak limit wins. The line stays quiet |
| “The black cat sat on the thin red mat.” | 0.749 | 0.000 | Playback −16.0 LUFS, peak −1.65 dBTP | Pass at 0.25. Just under genuine minimum 0.750 | Best new English line |
| VI tone 1 `Ba nói ma cho con.` | 0.453 | 1.200. Heard “By now I might chuck on” | Playback −16.0 LUFS | Fail round trip | Tone error **0**. Reasons: token, char |
| VI tone 2 `Ba nói mà cho con.` | 0.409 | 1.200. Heard “Mà nó em ở chỗ nào?” | Playback −16.9 LUFS | Fail | Tone error 1.000 |
| VI tone 3 `Ba nói má cho con.` | 0.357 | 0.800. Heard “Bên nào macho con” | Playback −16.0 LUFS | Fail | Tone error 0 |
| VI tone 4 `Ba nói mả cho con.` | 0.448 | 1.000. Heard empty | Playback −18.8 LUFS | Fail | Tone error 0. `script_mismatch` |
| VI tone 5 `Ba nói mã cho con.` | 0.517 | 0.600. Heard “Và nói em là cho con” | Playback −16.0 LUFS | Fail | Tone error 0 |
| VI tone 6 `Ba nói mạ cho con.` | 0.469 | 0.600. Heard “Bana ai mà cho con” | Playback −16.0 LUFS | Fail | Tone error 0.333 |
| Six tone lines together | median **0.451** | all fail | about −16 LUFS | `activationGaps`: `round_trip_failed` only | Speaker criterion **passes** at 0.25 |
| Noisy 8 kHz, 12 s, SNR target 8 dB | 0.473 | — | — | Sample **reject** | `noisy`, `band_limited`, `too_little_speech`. SNR 9.87 dB |
| Clean 8 kHz, 12 s, no added noise | 0.692 | — | — | Sample **warn**. Eligible for the cut | `band_limited`, `too_little_speech`. SNR 22.74 dB |
| 20 s of Borman, 16 kHz | — | — | — | Build fail | Active speech 15.3 s. Under 30 s. `selectCleanCut` returns null. Sample verdict warn `low_sample_rate` only |
| Music bed, 48 kHz, chord gain 0.20 | 0.791 on the same mix at 16 kHz | — | — | Sample **accept**. No reasons | Reported SNR **26.02 dB** |
| Music bed, 48 kHz, chord gain 0.08 | same pattern | — | — | Sample **accept** | SNR 26.02 dB again |
| One 90 s Borman file, marked clean | — | — | — | Held-out **0 ms** | Cut consumes the whole 90 s. Speaker check cannot run |
| 22 real 16 kHz clips, `clean` from the real verdict | — | — | — | Cut 62 s. Held-out **0 ms** | Every clip warns `low_sample_rate`. Warn audio is dropped from the reference |
| Same 22 clips if they were marked clean | — | — | — | Cut 62 s. Held-out 49 s | The audio exists. The verdict throws it away |
| Borman file with 8.2 s of the interviewer spliced in | Held-out piece **0.064** | — | — | Cut 70 s. Held-out is the other speaker | Rejected windows become the likeness reference |

F0 on one genuine held-out clip, measured today: median 99.4 Hz, interquartile range 14.2 Hz. The cached Fish reading of an English probe: median 98.4 Hz, interquartile range 13.2 Hz. The new “Take your time” line: median 125.6 Hz, interquartile range 31.7 Hz. The clone can sit near his pitch on his own kind of sentence. The first lines the family hears do not.

## False accepts

**Schirra does not pass.** Maximum cosine 0.232. The interviewer does not pass. Maximum 0.156. On these two other men the 0.25 floor still rejects. The margin to Schirra is 0.018. That is not a likeness margin. The empty band between 0.232 and 0.700 is where a wrong-but-similar voice, and a bad clone, both live.

**A music bed is accepted as clean speech.** A continuous chord under 12 s of Borman, written out at 48 kHz, returns verdict `accept` and an empty reason list. Reported SNR is 26.02 dB at gain 0.08 and again at gain 0.20. That number is `20·log10(1/0.05)`. The low-dynamic branch caps the noise estimate at 5% of the RMS (`analyse.ts` L90, L117–L119). The speaker score on the same mix stays 0.791 to 0.865, so the ECAPA floor also accepts it. Fish copies what you send it. This file would train the voice and could sit in the held-out set, because an `accept` is `clean`.

**The 0.25 floor accepts weak likeness.** The Vietnamese tone set has median cosine 0.451 and word error from 0.6 to 1.2. `activationGaps` returns only `round_trip_failed`. It does not return `speaker_failed`. The English question line scores 0.565 with perfect words. Genuine Borman on this model does not go below 0.700. Both lines would activate on the speaker check. The product aggregates with the **median** (`quality.ts` L131–L136), so one bad line hides behind the better ones.

**A clean telephone take is only a warning.** Clean 8 kHz scores 0.692 and warns `band_limited`. `band_limited` is not an activation gap (`contracts/src/voice.ts` L40–L54). The flag is stored and then ignored at Activate. The noisy 8 kHz take is a real reject (`noisy`, SNR 9.87 dB). The sample gate catches noise. It does not catch the telephone band, and the speaker floor does not catch it either.

## False rejects

**The speaker check crashes on the bytes the gate actually requests.** `evaluateVoice` calls `speak` with `audience: "memorial"` and no format (`services/src/voice.ts` L802–L813). Memorial settings pass latency and chunk length. They do not pass `format` or `normalize` (`tts.ts` L69–L74). Fish then defaults to MP3 (`providers/fish.ts` L211). `embedWav` requires a RIFF WAV (`fbank.ts` L122–L126). This run got `audio/mpeg` and `speaker audio is not 16-bit WAV PCM (not_riff)`. `evaluateVoice` treats that as `evaluation_invalid_audio`, deletes the provider voice, and fails the replica (`voice.ts` L773–L777). The decoded file scored 0.643. The floor would have passed it. A usable clone is destroyed before a likeness number is stored. This throw happens when held-out audio exists and the model is loaded. That is the path ADR 0011 calls the subject match.

**16 kHz audio can never supply the reference.** Preferred sample rate is 22050 (`analyse.ts` L212). 16 kHz is wideband in the comment and a `low_sample_rate` warning in the verdict (`analyse.ts` L292–L294). `clean` is “verdict is not warn” (`voice.ts` L1186). Held-out skips every warn (`cut.ts` L251). Measured on the 22 Borman clips: cut 62 s, held-out 0 ms, even though 49 s remained when the same clips were forced clean. Activation then stays on `speaker_not_measured` (`quality.ts` L108; `voice.ts` L830). The screen asks for more audio. More 16 kHz audio hits the same warning.

**One 90 s file leaves no held-out, even when it is clean.** Inside a file the cut takes up to 120 s (`cut.ts` L224–L232). It does not stop at 60 s until the next file. A single 90 s take becomes a 90 s cut and 0 ms of reference. The recommended length on the overview is 90 s (`voice.ts` L100). The recommended upload cannot run the check the ADR requires. The family needs leftover audio in a **later** file, and that file has to be an `accept`, which 16 kHz never is.

**Rejected windows become the reference.** A 78 s Borman stretch with 8.2 s of the interviewer in the middle produced a 70 s cut and 8.2 s of held-out. The held-out piece scored **0.064** against Borman. `uncovered()` returns every span the cut did not use, including spans the verifier just failed (`cut.ts` L249–L267). If that file is `clean`, the subject match compares the clone to the other person. A true clone fails. That is a false reject of the right voice.

**A 20 s sample fails, and the failure is late.** Active speech was 15.3 s. The build minimum is 30 s (`voice.ts` L99, L657). The cut minimum is 60 s (`cut.ts` L6). `selectCleanCut` returned null, which the build calls `cut_too_short` (`voice.ts` L670). The sample itself only warns `low_sample_rate`, so the studio accepts the file. The keeper finds out at Build. The 20 s reject matches the 60 s cut rule. It does not match a screen that says 30 s is enough.

The six Vietnamese lines **should** fail. They did, on word error. That part is a true reject. The tone figure is not. `toneErrorRate` returns 0 when no syllable shares a base with the reference (`metrics/text.ts` L280–L296). “Ba nói ma cho con” heard as “By now I might chuck on” stores tone error 0. An empty transcript stores tone error 0. The probe still fails on tokens, so Activate stays locked. The reason the keeper sees is “the words were wrong”, and the stored tone rate says the tones were perfect.

## Prosody, breaths, level, label

The clone’s best behaviour on this tape is a reading of his own kind of sentence: F0 within about 1 Hz of a genuine clip, and a cached English probe median cosine of 0.730. That is still short of his genuine minimum of 0.750. It is in the neighbourhood. It is not the cloud.

The lines the family hears first are worse.

- “Take your time. There is no rush.” sits at F0 median 126 Hz against his 99 Hz, with no gap of 200 ms or more. His oral-history clips, in the 1 December bench, had a median pause ratio of 0.27. These new lines have a pause ratio of 0.
- Playback splits that line into two sentences (`sentences` returned “Take your time.” and “There is no rush.”) and joins them with a 5 ms edge fade (`playback-level.ts` L50). The joined file is 93 ms longer than one shot of the whole line. A breath between those sentences is a few hundred milliseconds. The join removes it.
- Level is not one level. The target is −16 LUFS and −1 dBTP (`loudness.ts` L3–L8). The cat line and several tone lines land on −16 LUFS. The question lands on **−19.1 LUFS** because the raw peak is −0.57 dBTP and the peak limit wins. Raw Fish WAV with `normalize: false` runs hot: peaks from −0.41 to −0.69 dBTP. The gate, if it survived the MP3 throw, would score those hot MP3s. The family hears the later render. They are not the same file.
- Vietnamese tones are not present. Six carriers came back as English or as the wrong Vietnamese words. One came back empty. Duration is 0.9–1.3 s. There is no breath and no tone contrast to judge, because the words are not the carriers. A Northern tone pair that survives would still need an F0 check. This clone never got that far. An English-only enrolment should not be asked to pass Vietnamese. `spokenProbeLanguages` already limits probes to languages the samples show. If a keeper marks Vietnamese on an English archive, this is what Activate hears.
- The AI label is on the preview button at all times, and the preview response sets `x-ai-generated: voice`. The talk room has a full sentence. The studio tag is 11 px beside Play. Nothing in the audio says it is synthetic. ADR 0007 asks for a label on every playback. The control has one. A relative who is looking at the person, not at the button, can miss it.

## Ranked defects

### Critical — The subject match throws on MP3, then deletes the clone

Evidence: `packages/services/src/voice.ts` L802–L813 and L773–L777. `packages/voice/src/tts.ts` L69–L74. `packages/voice/src/providers/fish.ts` L211. `packages/voice/src/fbank.ts` L122–L126. `packages/voice/src/quality.ts` L86–L87 and L107.

User impact: the build the ADR calls the subject match fails closed with `evaluation_invalid_audio`. The keeper is told the voice was not good enough. The voice was deleted because the container was MP3. Measured cosine after a decode was 0.643.

Fix: request `format: "wav"` and `normalize: false` on every memorial probe. Run the speaker score on the same `renderPlaybackWav` bytes the family plays.

ACCEPTANCE TEST: one memorial probe of the Borman clone returns a cosine. It does not throw `not_riff`. The replica is not deleted. The cosine is within 0.02 of the decoded-MP3 score from this run (0.643 on “Take your time. There is no rush.”).

### Critical — Held-out audio is not reserved, and 16 kHz can never be the reference

Evidence: `packages/voice/src/cut.ts` L6–L8 and L220–L232 and L249–L267. `packages/voice/src/audio/analyse.ts` L212 and L286–L294. `packages/services/src/voice.ts` L100, L1186, L755–L761, L830.

User impact: a 90 s file, which the overview calls the recommended amount, yields held-out 0 ms. Twenty-two 16 kHz Borman clips yield a 62 s verified cut and held-out 0 ms, because each clip warns `low_sample_rate`. Activate stays locked on `speaker_not_measured`. The keeper adds more audio and the lock stays.

Fix: stop the cut at 60 s even inside one file, and keep the next 20 s as held-out before any further training audio. Treat 16 kHz as clean when the only warning is `low_sample_rate`. Keep `band_limited` as a warning that cannot be the sole reference.

ACCEPTANCE TEST: one 90 s 16 kHz Borman file produces a cut of 60–70 s and `heldOutMs >= 20000`. The speaker criterion is `pass` or `fail`, never `not_measured`, when the ECAPA file loads. A second run on the 22 clips shows held-out above 20 s.

### Critical — Cosine 0.25 and the median pass a voice that is outside his cloud

Evidence: `packages/voice/src/speaker.ts` L11–L16. `packages/voice/src/quality.ts` L121–L138. ADR 0011 §5.3 (`docs/adr/0011-voice-vendor-spoken-words-revoke-preview-activation.md` L54). Measured genuine minimum 0.750, Fish English minimum 0.591, question line 0.565, Vietnamese median 0.451, Schirra maximum 0.232.

User impact: the family can activate a voice that clears the words and still is not him. The worst line is hidden by the median. The screen can show a speaker pass on audio whose cosine is 0.45.

Fix: set the floor from this population’s genuine minimum, and fail the clone when the **worst** probe is under that floor. Keep Schirra and the interviewer as a regression pair so the floor cannot drift down toward 0.25.

ACCEPTANCE TEST: the question line at 0.565 returns `speaker_failed`. The six tone lines, median 0.451, return `speaker_failed` as well as `round_trip_failed`. Every genuine held-out clip, minimum 0.750, still passes. Schirra’s maximum 0.232 still fails.

### High — A music bed is scored as clean speech at 26 dB SNR

Evidence: `packages/voice/src/audio/analyse.ts` L90 and L117–L121. Measured 48 kHz mixes at gain 0.08 and 0.20: verdict `accept`, reasons empty, SNR 26.02 dB. Cosine of the same mix 0.791–0.865. Enhancement stays off at `packages/voice/src/providers/fish.ts` L89.

User impact: a hymn or a radio under a story becomes part of the voice. The studio shows no warning. Fish copies the bed. The family hears music in his mouth.

Fix: delete the low-dynamic cap that shrinks the noise floor. Reject when a full-band tone is present for the whole file, or when SNR computed without that cap is under 12 dB. Leave enhancement off for a file that already passes.

ACCEPTANCE TEST: the 48 kHz gain-0.20 mix from this run returns `reject` and `noisy`. It is absent from the cut and from the held-out list. A clean Borman clip at 48 kHz still returns `accept`.

### High — Windows the verifier rejects are stored as the likeness reference

Evidence: `packages/voice/src/cut.ts` L163–L178 and L249–L267. Measured splice: interviewer piece 8.0 s at cosine 0.064, plus a 180 ms scrap at 0.134, stored as held-out. The cut itself was 70 s.

User impact: a family tape with a second voice can pass the cut, because the bad windows are removed, and then fail Activate because those same windows are the reference. The message is “this is not his voice” about a clip of someone else. Or, if the other voice is close enough to survive 0.25, it trains the clone. Schirra’s maximum of 0.232 shows how little room that floor has.

Fix: held-out may contain only windows that passed the same floor as the cut. Drop the rest. If what remains is under 20 s, return `held_out_short` and ask for more of **him**, not more of the tape.

ACCEPTANCE TEST: the spliced file’s held-out pieces all score at or above the genuine minimum of the cut windows. None score 0.064. A Borman probe is compared with Borman audio. The interviewer span is in neither the cut nor the reference.

### High — Tone error 0 means “no comparable syllable”, which includes a ruined line

Evidence: `packages/voice/src/metrics/text.ts` L267–L296. `packages/voice/src/quality.ts` L62–L65. Measured tone error 0 on “By now I might chuck on”, on “Bên nào macho con”, and on an empty transcript. Token error on those lines was 0.8 to 1.2.

User impact: the quality record says the tones passed on a line that was not Vietnamese. The probe fails for other reasons, so Activate stays locked. The next time the words happen to align on a different base, a wrong tone can still show a clean tone rate. The keeper cannot tell a tone failure from a transcript failure.

Fix: when `aligned` is 0, set the tone rate to 1 and add a reason `tone_unaligned`. Keep the per-probe bar at 0 for real alignments.

ACCEPTANCE TEST: “Ba nói ma cho con.” heard as “By now I might chuck on” has `toneErrorRate` 1 and reason `tone_unaligned`. The empty transcript does the same. A hypothesis that matches all six carriers still has tone error 0.

### Medium — Playback level and sentence joins do not keep his pace or one loudness

Evidence: `packages/voice/src/playback-level.ts` L19–L26 and L50. `packages/voice/src/loudness.ts` L7–L8. Measured question line playback −19.1 LUFS against a −16 target. Joined warm line is 93 ms longer than the one-shot. Pause ratio on every new line is 0. Warm-line F0 median 125.6 Hz against genuine 99.4 Hz.

User impact: the first listen is a quick, higher, even reading. The question is quieter than the line before it. There is no breath between sentences. Relatives notice pace before they notice a cosine.

Fix: insert a fixed 250 ms of silence between sentences instead of a 5 ms fade through the boundary. If the peak limit would push a line under −17 LUFS, compress the peak and still hit −16 LUFS. Do not pass a speed other than 1 until a measured rate exists.

ACCEPTANCE TEST: the two-sentence warm line is at least 250 ms longer than the one-shot of the same text. Both the warm line and the question line measure between −16.5 and −15.5 LUFS after `renderPlaybackWav`. A genuine Borman clip is not modified.

### Medium — The AI label is a small tag, and the audio never says it

Evidence: `apps/web/src/components/voice/voice-studio.tsx` L795. `apps/web/src/components/voice/voice.module.css` L576–L585. Preview route sets `x-ai-generated: voice`. The talk room sentence is a different surface.

User impact: ADR 0007 requires a label on every playback. The button has one. It is 11 px. A person watching a photograph can start the audio and not see it. The recording itself does not identify the voice as synthetic.

Fix: keep the tag, use the same sentence the talk room already uses, and place it above the play control for the whole time the card is open.

ACCEPTANCE TEST: the voice studio shows “AI voice · made from family recordings” while the preview is idle, while it is playing, and after it ends. The text is present without hovering.

### Medium — The sample minimum and the cut minimum disagree

Evidence: `packages/services/src/voice.ts` L99 and L657. `packages/voice/src/cut.ts` L6 and L8. Measured 20 s file: active speech 15.3 s, sample verdict warn only, `selectCleanCut` null.

User impact: the overview says 30 s is enough and 90 s is the recommendation. The build needs 60 s for the cut and 20 s held back, and one file of 90 s still fails the hold-back. The 20 s file is stored. Build then says there is not enough speech.

Fix: one number on the screen. “We need about two minutes. We keep twenty seconds back to check it is him.” Reject a 20 s file at upload with that sentence.

ACCEPTANCE TEST: the overview `minCloneSpeechMs` equals `CUT_MIN_MS + HELD_OUT_MIN_MS` (80 s) until the cut reserves held-out itself. A 20 s upload returns `not_enough_speech` from the sample step, with a reason the studio prints as words, not as `low_sample_rate`.

## Top 6 fixes, impact over effort

1. **Score WAV, the same WAV the family hears.** One argument on the memorial probe. This removes the crash that deletes a good clone. Acceptance test: the Borman line “Take your time. There is no rush.” returns a cosine within 0.02 of 0.643 and the replica is not deleted.
2. **Hold 20 s out of the cut, and let 16 kHz be the reference.** Stop at 60 s inside a single file. Ignore `low_sample_rate` when deciding `clean`. Acceptance test: a 90 s 16 kHz file yields `heldOutMs >= 20000` and a speaker criterion of pass or fail.
3. **Fail the worst line against the genuine cloud, not the median against 0.25.** Floor at the genuine minimum measured here, 0.75, until a larger pilot replaces it. Acceptance test: question line 0.565 and Vietnamese median 0.451 return `speaker_failed`. Genuine minimum 0.750 still passes. Schirra maximum 0.232 still fails.
4. **Make a music bed fail the sample gate.** Remove the 5% noise cap. Acceptance test: the 48 kHz gain-0.20 mix returns `reject` / `noisy` and is not in the cut. A clean 48 kHz Borman clip still returns `accept`.
5. **Keep rejected speaker windows out of the reference.** Acceptance test: the spliced interviewer span at cosine 0.064 is in neither the cut nor the held-out set. Held-out pieces on that file score with Borman, not at 0.064.
6. **Put the breath back between sentences, and hit one loudness.** 250 ms of silence at the join. Compress so a hot short line still reaches −16 LUFS. Acceptance test: the joined warm line is at least 250 ms longer than the one-shot, and both the warm line and the question line land between −16.5 and −15.5 LUFS.

## Method notes

- Verifier: `EcapaSpeakerVerifier.similarity` agrees with centroid cosine on the first held-out clip (absolute difference under 0.002).
- Genuine, impostor, and cached Fish scores use the WAV clips already cut for the 1 December bench. New lines are today’s memorial calls.
- The 12 new syntheses are six tone carriers, the warm line as MP3, the warm line as WAV, the question, one English probe, and the warm line split into two WAV sentences.
- Round-trip WER on the new lines is today’s STT pool. The 9/10 figure on the older English probes is the bench transcript score, not a new transcription.
- No production object was written. No key, fingerprint, voice id, or signed URL is in this note.
