# Critique: voice realism and the cloning pipeline

Angle: will a family hear this person, or a smoothed reader? Judged against ElevenLabs Instant Voice Cloning (IVC) and Professional Voice Cloning (PVC), Fish Audio cloning guidance, Cartesia Sonic, and published evaluation practice (speaker similarity, MOS predictors, round-trip error, prosody). PlayHT’s API is offline (Cartesia migration note, updated November 2026). Resemble’s hosted product is treated as closed in the project report; this pass did not re-fetch a Resemble status page.

Repository state (2026-12-23): `packages/voice` and `packages/services/src/voice.ts` ship. `packages/answer/src/compose.ts` (684 lines), `packages/answer/src/style.ts` (337 lines), `packages/answer/src/turn.ts`, `packages/answer/src/templates.ts` and `packages/answer/src/voice.ts` build the grounded answer pipeline: planner → verifier → template/model styling → drift check → per-line output. `packages/answer/src/types.ts` has speech types (`VoiceUse`, `OutputLine`, `VoiceInputLine`, `planVoice`). `packages/services/src/talk-voice-two-hop.ts` routes two-hop questions with wrong-person blocking, exported from `packages/services/src/index.ts`.

Sources named below were fetched on 1 December 2026 unless marked as the project’s own notes. Vendor latency figures are vendor claims. Coval figures are a third-party harness, not this app.

---

## 1. Verdict

**Maturity for voice realism: 18%.**

The studio can store a WAV, train a private Fish model, and reject a voice whose transcript misses the script. That is a clone pipeline. It is not a likeness.

**Single biggest gap:** nothing in the gate asks “is this their voice?” Speaker similarity, speaker separation, pace, and warmth are absent. A wrong person, or a flat reader, can pass.

---

## 2. What excellent looks like

A world-class memorial voice does these things. A family can observe each one.

| Behaviour | Observable bar | Benchmark |
|---|---|---|
| One speaker, chosen on purpose | 60–120 s of one person. Other speakers, music, and heavy reverb stay out. More than about 3 min is not sent to an instant clone. | [ElevenLabs IVC](https://elevenlabs.io/docs/eleven-creative/voices/voice-cloning/instant-voice-cloning): 1–2 min, avoid more than 3 min. The model copies speed, noise, and breaths. [Fish cloning](https://docs.fish.audio/features/voice-cloning): 1–2 min, one speaker, no music, reverb, or overlap. [Cartesia instant clone](https://docs.cartesia.ai/build-with-cartesia/capability-guides/clone-voices): 10 s, up to 60 s for accent. |
| Fine likeness when the archive is long and clean | A 30 min+ fine-tune of one speaker, after the family has approved the cuts. | [ElevenLabs PVC](https://elevenlabs.io/blog/instant-vs-professional-voice-cloning) wants 30–180 min. The project report states PVC also needs a live CAPTCHA by the account holder, so a deceased person cannot pass it ([report](reports/Voice%20twin%20cloning%20and%20idiolect.md)). [Cartesia Pro](https://docs.cartesia.ai/build-with-cartesia/capability-guides/clone-voices-pro) trains on 30+ min. Pace is learned from that audio. Confirm Cartesia’s rule for a deceased speaker before any use. |
| Old phone audio | 8 kHz speech is detected, separated, and restored, or it is refused in plain words. It is not treated as a bad WAV. | Microsoft custom voice fails sample rate below 16 kHz and warns below 24 kHz ([recording samples](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/record-custom-voice-samples)). This product’s own note says the same fail line ([quality note](research_notes/Voice%20twin%20cloning%20and%20idiolect/voice_quality_scoring.md)). |
| “It is them” | Held-out genuine clips (never sent to the trainer) stay close to the clone on a speaker embedding. The floor is calibrated on this population. | Seed-TTS uses WavLM-large cosine. Human English similarity on their set is 0.730 ([arXiv:2406.02430](https://arxiv.org/abs/2406.02430)). F5-TTS reports SIM-o 0.67 on that English set ([ACL 2025](https://aclanthology.org/2025.acl-long.313.pdf)). ECAPA-TDNN cosine is the CPU-sized stand-in ([ATTEST](https://www.isca-archive.org/interspeech_2024/obukhov24_interspeech.pdf)). Do not copy 0.67 onto ECAPA. The scales differ. |
| Intelligibility and tone | Round-trip syllable error stays low. Vietnamese tone carriers do not change word meaning. | SIGTYP 2025: flattening pitch raised Vietnamese tone error by 0.1837 ([paper](https://aclanthology.org/2025.sigtyp-1.11.pdf)). VLSP 2020: best neural TTS MOS 3.77 against human 4.22 ([paper](https://aclanthology.org/2020.vlsp-1.7.pdf)). |
| Naturalness and pace | A MOS predictor and an F0 or pause statistic sit beside the transcript score. The clone keeps the person’s pauses. | UTMOS or DNSMOS for naturalness; F0 error and F0 spread for prosody ([ATTEST](https://www.isca-archive.org/interspeech_2024/obukhov24_interspeech.pdf); [speech_gen_eval](https://github.com/balacoon/speech_gen_eval)). |
| First sound | Speech starts while the rest of the sentence is still being made. | BUILD.md §8: p50 ≤ 1.5 s and p95 ≤ 3.5 s from end of speech to first verified audio. ElevenLabs states ~100 ms server median for v4 Turbo and Flash, on a warm WebSocket, network excluded ([method](https://elevenlabs.io/docs/eleven-api/concepts/latency-methodology), figures dated 29 Oct 2026). Coval’s client time-to-first-audio for v4 Turbo is 245 ms (665 samples) ([Coval](https://benchmarks.coval.ai/benchmarks/time-to-first-audio)). Cartesia’s own page claims under 90 ms ([Cartesia](https://www.cartesia.ai/vs)). Fish `s2.1-pro-free` on Coval: mean 749 ms, p50 707 ms, p95 1004 ms (664 samples, last run 30 Nov 2026) ([Coval model page](https://benchmarks.coval.ai/models/s2.1-pro-free)). Fish states that free route has no time-to-first-audio guarantee ([Fish TTS](https://docs.fish.audio/features/text-to-speech)). |
| Names and two languages | Kinship names and numbers use an approved pronunciation. A mixed EN/VI sentence keeps each language’s sounds. | ElevenLabs pronunciation dictionaries and `language_code` ([report](reports/Voice%20twin%20cloning%20and%20idiolect.md)). Open cloners (F5-TTS, XTTS, CosyVoice, IndexTTS) condition on a reference clip at speak time. Several expose duration or emotion. This app does not call them. |

**Inference.** Excellent still fails if the only recording is a noisy party. The excellent product says so, and it plays the original clip instead of a bad clone.

---

## 3. Gaps

### Answers (evidence in the table)

**How reference audio is chosen and cleaned.** The keeper supplies short WAV files. The server measures level, clipping, a simple energy SNR, speech share, silence, DC offset, and sample rate (`packages/voice/src/audio/analyse.ts` L189–L206, L232–L307). Reverberation, music, and a second speaker are not measured. Overlapping speech can look “clean” because both voices raise the energy. Denoise is off on both vendors (`packages/voice/src/providers/fish.ts` L60; `packages/voice/src/providers/elevenlabs.ts` L166). The call sites pass no enhance flag (`packages/voice/src/clone.ts` L113; `packages/services/src/voice.ts` L592).

**Best 1–3 minutes, or the keeper?** Both, and neither is the published recipe. The keeper chooses what to upload and what to delete. The server then takes the highest-SNR accepted files, including “a bit noisy” warnings, up to 10 files or 180 s of active speech (`packages/services/src/voice.ts` L66–L68, L651–L668). The build unlocks at 30 s. The 90 s “recommended” figure is display only (`packages/services/src/voice.ts` L67, L311). There is no cut of the best 60–120 s inside a file. A whole take goes to the trainer, silence included.

**Speaker similarity.** It is not measured. The stored quality object is language, token error, character error, tone error, and a pass bit (`packages/contracts/src/voice.ts` L90–L107; migration `0014_voice_quality.sql`). The pass rule is script match on every probe, all but one probe passing, and mean token error ≤ 0.10 (`packages/voice/src/quality.ts` L57–L63). Mean tone error is stored and then ignored by that rule.

**Old 8 kHz recordings.** They are refused. The database allows 8 kHz (`packages/db/migrations/0012_voice.sql` L104). The upload path demands ≥ 16 kHz (`packages/services/src/voice.ts` L382). A telephone file never reaches the `low_sample_rate` sentence. The family sees a generic “sound file didn’t work” line (`apps/web/src/lib/i18n/messages.ts` L469–L475). There is no bandwidth restoration.

**Tempo, pauses, warmth, Vietnamese tone.** The live model copies whatever performance is in the samples. The product then speaks fixed calm lines (`packages/services/src/voice.ts` L71–L84). ElevenLabs is called with `style: 0` (`packages/voice/src/providers/elevenlabs.ts` L126–L131). Speed exists on the synthesiser and is not passed (`packages/voice/src/tts.ts` L12–L15, L35; `packages/services/src/voice.ts` L758). Pause histograms are absent. Tone is an orthographic check on a speech-to-text transcript (`packages/voice/src/metrics/text.ts` L267–L298), not an F0 check. The first three probes are everyday sentences, not one-tone pairs (`packages/voice/src/metrics/probes.ts` L13–L16; `packages/voice/src/quality.ts` L35). **Inference:** a speech recogniser can “fix” a wrong tone from context, so a bad tone can still pass.

**Latency, streaming, sentences, cache.** BUILD.md §8 asks for p50 ≤ 1.5 s and p95 ≤ 3.5 s to first verified audio, and for `synthesize` to yield chunks (L476–L478, L511). `speak` returns one finished buffer (`packages/voice/src/tts.ts` L19–L29). Fish uses `latency: "normal"` and reads the whole body (`packages/voice/src/providers/fish.ts` L144–L164). ElevenLabs uses the non-stream URL (`packages/voice/src/providers/elevenlabs.ts` L143–L151). Preview sends that whole file and sets `cache-control: private, no-store` (`apps/web/src/app/api/v1/voice/replicas/[replicaId]/preview/route.ts` L16–L19). There is no per-sentence call and no audio cache. No route speaks an answer. Default models are Fish `s2.1-pro-free` and ElevenLabs `eleven_v3` (`packages/voice/src/config.ts` L19–L20). ADR 0007 records that `s1` and paid `s2.1-pro` returned HTTP 402 on the $0 keys. OpenAudio S1 is not the model in this build. Fish’s own socket doc says `s1` is deprecated and retires on 31 December 2026.

**Names, numbers, code-switching.** Sample transcription does not send key terms or diarisation (`packages/services/src/voice.ts` L432–L435). Pronunciation dictionaries are optional on ElevenLabs and unused by preview. Fish synthesis sends no language (`packages/voice/src/providers/fish.ts` L140–L146). `multi` runs two monolingual probe sets (`packages/services/src/voice.ts` L634–L641). A mixed sentence has no path. Enrolment passages contain large numbers (`apps/web/src/lib/voice/passages.ts` L11). The scored probes avoid digits. **Inference:** a name error in the alignment text can be what Fish learns, because texts are sent when every sample has a transcript (`packages/voice/src/providers/fish.ts` L54–L63). If one transcript is missing, all texts are omitted.

**What a grieving relative notices first.** The hint says voicemails and family videos work (`apps/web/src/lib/i18n/messages.ts` L144–L145). The picker accepts WAV only (`apps/web/src/components/voice/voice-studio.tsx` L260). The first file they have is the file the gate drops. If they read a passage into the mic, the clone learns that reading, including a living relative’s voice. Nothing checks that the speaker is the person who died. The first playback is four calm lines. The “AI voice” tag shows only while audio plays (`voice-studio.tsx` L584). The failure copy says the voice was not close enough (`messages.ts` L439–L440) even when the failure was a transcript miss.

**What makes them stop.** A voice that is not the person. A Vietnamese tone that changes the word. Their child’s name said wrong. A long wait, then a paragraph with none of the person’s pauses. A sibling’s voice baked in from a family tape. Any of these ends use. The text score does not catch them.

### Ranked gaps

| Sev. | Gap | Evidence | User impact | Fix |
|---|---|---|---|---|
| Critical | No speaker-similarity score. Pass is a transcript rule. One probe may fail. Mean tone error is not in the rule. | `packages/voice/src/quality.ts` L57–L63; `packages/contracts/src/voice.ts` L90–L107; `0014_voice_quality.sql` | A stranger’s timbre, or a flat timbre, can be approved. The screen says “not close enough” for a text miss. | Add an ECAPA cosine against held-out speech. Fail below a floor set on a pilot. Show the real reason. |
| Critical | No separation of the subject from other speakers, TV, or overlap. | `analyse.ts` has no speaker field. `voice.ts` L432 calls transcribe with `{}`. Diarise exists only as an option (`elevenlabs.ts` L30, L47). `speaker_clusters` is not read by this path. | A family video clones the loudest clean voice. That may be a child at the wake. | Diarise. Drop windows whose embedding leaves the subject centroid. The keeper confirms the shortlist by ear. |
| Critical | 8 kHz and non-WAV archives are refused. The hint promises those files. | `voice.ts` L382 `minRate: 16_000`; DB allows 8 kHz (`0012_voice.sql` L104); picker L260; hint `messages.ts` L144–L145; reason text L469–L475 | The only recording of a parent from the 2000s never enters. The words on screen do not say why. | Say “phone audio is too narrow” or restore it in a separate step. Accept m4a and mp3 into that step. Stop the hint until the step exists. |
| High | Noise cleaning is off. SNR is an energy percentile, not a speech detector. Reverb and music have no meter. | `fish.ts` L60; `elevenlabs.ts` L166; `analyse.ts` L87–L121; thresholds L200–L201 (fail SNR under 12 dB, warn under 20 dB) | Kitchen noise, hymn music, and room echo become part of the voice. Fish and ElevenLabs both say the model copies them. | Turn enhance on only for noisy takes. Add a speech detector for SNR. Warn on music and reverb. Do not fail a clean file for missing room tone. |
| High | Enrolment can send 180 s of the highest-SNR files, warnings included. IVC guidance says extra minutes can hurt. | `voice.ts` L66–L68, L651–L668. Minimum 30 s. | The clone averages several rooms and moods. Warmth from one good minute is diluted. | Send 60–120 s of one consistent performance. Keep other clean audio for the similarity test only. |
| High | Speech is one finished file. Default Fish latency mode is `normal`. Default model is the free route. No listener synthesis exists. | `tts.ts` L19–L58; `fish.ts` L144–L157; `config.ts` L19–L20; `elevenlabs.ts` L143; preview route L16–L19; BUILD.md §8 L511 | First sound waits for the whole line, after the answer exists. The §8 budget is not measurable yet. Coval’s 749 ms free-model figure is a streaming ceiling this code does not reach. | Stream Fish or ElevenLabs per verified sentence. Use `balanced` or v4 Turbo for the listener. Cache by voice, text, and model. Record browser time to first sound. |
| High | Pace and warmth are not applied. ElevenLabs style is fixed at 0. Preview lines are calm scripts. | `elevenlabs.ts` L126–L131; `voice.ts` L71–L84, L758; `tts.ts` L35 | The first listen is a careful reading of “Take your time.” It is not how they spoke at the table. | Keep pace inside the enrolment audio. Shape pauses with sentence breaks. Pass speed only after a measured rate exists. Do not set style to 0 on an expressive model. |
| High | Vietnamese tone can slip through. Probes are not tone pairs. The tone rate is not a pass rule. | `quality.ts` L57–L63; `text.ts` L351–L354 (tone bar 0.05 inside a probe); `probes.ts` L13–L20 | `má` and `mà` are different words. A family hears the wrong word in a parent’s mouth and closes the page. | Score six tone-carrier lines. Require every carrier to pass. Add an F0 check for northern speech. Let the keeper hear those lines before activate. |
| Medium | Names, numbers, and EN/VI mixing have no lexicon and no language on Fish. | `voice.ts` L432–L435; `fish.ts` L140–L146; `tts.ts` L44–L56; `passages.ts` L11 | A child’s name, a year, or a mixed sentence comes out in the model’s default accent. | Approved pronunciation entries, with a preview. Key terms on transcription. One language code per sentence, including Fish. |
| Medium | The speaker of a new recording is not checked against the deceased person. | Recorder disables processing (`recorder.tsx` L35, L69) and uploads the take (`voice-studio.tsx` L156). No subject-embedding compare in `addVoiceSample`. | A relative who reads the passage clones themselves. The family hears the living person. | For archival audio, match a keeper-confirmed segment. For a new take, say whose voice was recorded. |
| Medium | Alignment text is all or nothing. A speech-to-text failure still stores the sample with no transcript. | `voice.ts` L431–L439; `fish.ts` L54–L63 | Fish may invent the transcript. Vietnamese alignment then follows the vendor, which this project already saw fail (ADR 0007 Fish ASR probe). | Require a transcript for every sample that enters the clone. Retry speech-to-text. Drop the sample from the set if it stays blank. |
| Low | The AI label is on the response header, and on screen only while audio plays. Quality rates are hidden. | Preview route L18; `voice-studio.tsx` L458–L462, L584 | A relative can miss the label in the second before sound. They cannot see error rates. | Keep “AI voice” visible for the whole card. Show syllable error and similarity in keeper words. |

PVC is not an open fix for this product. The project report states that ElevenLabs PVC clones only the account holder’s own voice, after a live CAPTCHA. A deceased person cannot do that. The code calls Instant Voice Cloning only (`POST /v1/voices/add`, `elevenlabs.ts` L157–L179). The subscription probe reads `can_use_instant_voice_cloning` (`elevenlabs.ts` L231). ADR 0007 records that the six keys were free on 1 December 2026, so production today is Fish `train_mode=fast` (`fish.ts` L59).

---

## 4. Definition of Done

Each gate is stricter than a transcript-only pass. BUILD.md §8 stays the listener budget. The rows below split that budget so speech cannot consume all of it.

| Gate | Threshold | How to measure | Who | Why this bar |
|---|---|---|---|---|
| Subject match | Median ECAPA cosine of clone vs held-out genuine speech stays within 0.05 of same-speaker genuine pairs on the same set. Fail the voice if a second speaker’s clips score as high as the subject. | 8 held-out clips per person, never sent to the trainer. Pilot n = 30 people, EN and VI, including 10 phone recordings. Same ECAPA checkpoint every time. | Automated. A keeper still listens. | Families stop when it is not the person. 0.67 SIM-o is a WavLM research mean. Do not use it as this cut. |
| One speaker in the enrolment set | Every 2 s speech window stays at cosine ≥ 0.25 to the subject centroid, or the window is excluded. | Windows with 1 s overlap. n = all windows in the files actually sent. | Automated shortlist. Keeper confirms. | SpeechBrain’s default same-speaker cut is 0.25. Overlap and a television fail this on purpose. Calibrate on Vietnamese elders before locking the number. |
| Vietnamese tone | 0 tone errors on 6 minimal-pair carriers. Mean tone error on prose probes ≤ 0.02. | Carriers such as one syllable in all six tones, inside a fixed frame. Speech-to-text plus one human listen per voice. n = 6 carriers and 6 prose lines. | Both. | One wrong tone changes the word. The current rule allows one failed probe and ignores the mean tone rate. |
| Intelligibility | Syllable or token error ≤ 0.08 on every prose probe. No discarded probe. | `scribe_v2`, NFC, punctuation removed. n = 6 EN and 6 VI lines, no digits. | Automated. | Today’s 0.10 mean, with one free miss, hides a bad line. |
| Naturalness | DNSMOS overall and background, after the published polynomial, warn below 3.0. A warn does not by itself approve the voice. | Concatenate probes to at least 9 s. Log the score. | Automated warning. | A tone error can still receive a high MOS. MOS is a second check. |
| Pace | Pause rate of the clone on a 30 s prose read stays within 20% of the enrolment pause rate (pauses ≥ 200 ms). | Word times from Scribe on genuine enrolment speech and on the clone. n = 1 read per voice. | Automated. | Most of the “speed” a relative hears is silence, not the speed knob. |
| Names | ≥ 90% of a 20-name list judged “said as the family says it.” | Fixed list per memorial: children, spouse, hometown. Human, two listeners. | Human. | Models normalise numbers and names on their own. That is not a family standard. |
| First sound | Browser p50 ≤ 1.5 s and p95 ≤ 3.5 s from end of speech to first audible sample. Speech-engine time-to-first-audio p95 ≤ 0.7 s, so the answer can use the rest. | n ≥ 200 turns, EN and VI, warm and cold, one weak network. Log ASR, answer, check, speech, and play separately. | Automated harness. | §8 is end to end. A full-file MP3 cannot show a first-sound time. Coval’s free Fish p95 is already 1.0 s for speech alone. |
| Narrowband | An 8 kHz file is either restored and then passes the subject-match gate, or refused with the words “phone recording.” | n = 10 real voicemails in the pilot. | Automated plus the keeper. | Silent refusal is how the archive disappears. |
| Human stop rule | In a blind pair (clone vs original clip), at least 70% of relatives say the clone is acceptable to hear again. Zero relatives choose “this is a different person.” | n ≥ 20 relatives, one memorial each, after the automated gates pass. | Human. | Objective scores do not carry grief. This is the release bar. |

---

## 5. Top 10 improvements

Ordered by impact for a grieving listener, then by effort.

1. **Separate the subject, then send 60–120 s.** Diarise uploads. Rank 2 s windows by ECAPA cosine. The keeper ticks the rows. Cap the trainer at 120 s. Files: `packages/services/src/voice.ts` (`chooseCloneSamples`), `packages/voice/src/providers/elevenlabs.ts` (diarise is already a flag), a new window scorer beside `analyse.ts`, `apps/web/src/components/voice/voice-studio.tsx`.
2. **Add a subject-match gate and hold audio back for it.** Fail the clone when held-out cosine misses the pilot floor. Delete the provider voice, as the text gate already does. Files: `packages/voice/src/quality.ts`, `packages/contracts/src/voice.ts`, `packages/db/migrations` (new file only), `packages/services/src/voice.ts` (`evaluateVoice`).
3. **Stream the first sentence.** After the answer text is verified, call Fish WebSocket `latency=balanced` or ElevenLabs streaming on `eleven_v4_turbo`. Play chunks. Do not wait for the paragraph. Files: `packages/voice/src/tts.ts`, `packages/voice/src/providers/fish.ts`, `packages/voice/src/providers/elevenlabs.ts`, the future listener route. `packages/answer` stays out of this change until its turn handler exists.
4. **Tell the truth about old recordings.** Accept m4a, mp3, and 8 kHz into a labelled “too narrow / needs a cut” state, or restore then re-score. Change the hint. Map `wav_rate_unsupported` to a phone-audio sentence. Files: `packages/services/src/voice.ts`, `packages/voice/src/audio/wav.ts`, `voice-studio.tsx`, `apps/web/src/lib/i18n/messages.ts`.
5. **Denoise only the dirty takes.** Set Fish `enhance_audio_quality` and ElevenLabs `remove_background_noise` from the sample verdict. Leave them off when SNR is already high. Files: `packages/voice/src/clone.ts`, `packages/services/src/voice.ts`.
6. **Make tone a real exam.** Add six tone carriers. Require every probe to pass. Include mean tone error in the pass rule. Play those lines in the studio before Activate. Files: `packages/voice/src/metrics/probes.ts`, `packages/voice/src/quality.ts`, `packages/services/src/voice.ts` (`PREVIEW_TEXT`), `voice-studio.tsx`.
7. **Stop the flat read.** Remove the hardcoded `style: 0` unless the model ignores style. Do not pass speed until a measured rate exists. Prefer enrolment audio that already has the person’s pace. Files: `packages/voice/src/providers/elevenlabs.ts`, `packages/voice/src/tts.ts`.
8. **Require transcripts, and send them.** If speech-to-text fails, do not put that file in the clone. Always send Fish `texts` for the files you do send. Files: `packages/services/src/voice.ts` (`addVoiceSample`, `createVoiceReplica`), `packages/voice/src/providers/fish.ts`.
9. **Names and numbers.** A small approved lexicon per subject. Key terms on Scribe. Preview each name in the cloned voice before it is saved. Files: `packages/contracts/src/voice.ts`, `packages/voice/src/tts.ts`, `packages/services/src/voice.ts`, `voice-studio.tsx`.
10. **Cache and measure.** Cache preview audio by replica, line, language, and model. Log time to first byte on every `speak`. Refuse a release while those logs cannot show the §8 split. Files: preview route, `packages/voice/src/tts.ts`, `speech_usage` already stores units without text (`0012_voice.sql` L120–L132). Keep the log free of transcripts.

---

## 6. Questions that need an owner decision

### Which paid voice speaks to the family?

**What is unclear**

- Fish `s2.1-pro-free` is the live model. Fish states that this route has no time-to-first-audio guarantee.
- The vendor’s free window was written to end on 30 November 2026. A probe on 1 December 2026 still got audio (ADR 0007).
- ElevenLabs PVC cannot be the deceased person’s clone if the CAPTCHA rule in the project report still holds.
- All six ElevenLabs keys were free that day, so Instant Voice Cloning never ran.

**Where:** the voice build and every future spoken answer.

**Recommended**

- Pay for one ElevenLabs account that can use Instant Voice Cloning.
- Set the listener model to `eleven_v4_turbo` and stream it.
- Keep Fish as a second preview the keeper can reject.
- Do not promise PVC for a person who cannot speak.

**Options**

- Stay on Fish `s2.1-pro-free`. The cost stays at zero. The free route can stop, and first sound stays slow.
- Pay Fish `s2.1-pro` only. One vendor. The commercial terms and the Vietnamese score still need a blind test.
- **Recommended.** Pay ElevenLabs for Instant Voice Cloning plus `eleven_v4_turbo`, and keep Fish as a labelled second listen.
- Wait for a self-hosted cloner (F5-TTS, CosyVoice, IndexTTS). Likeness can be higher. A GPU, a licence review, and a new gate are required first.

### What happens to an 8 kHz voicemail?

**What is unclear**

- The database allows 8 kHz. The upload path rejects it.
- The screen hint talks about voicemails and family videos.
- A restored file can invent high frequencies the person never had.

**Where:** the keeper’s upload in the voice studio.

**Recommended**

- Do not train on raw 8 kHz audio.
- Offer a restore step, then the same subject-match gate.
- If restore fails, play the original clip in the memorial and say the voice was not cloned.

**Options**

- Keep the reject. The clone stays cleaner. Most real archives never enter.
- Accept 8 kHz with a warning and denoise. Easy. The clone keeps the telephone band and the model copies it.
- **Recommended.** Restore, then match the subject. Refuse in a sentence the family understands when restore fails.
- Ask the family to re-record a living relative “in their style.” That clones the wrong person.

### Who picks the minute that trains the voice?

**What is unclear**

- The server already picks up to 3 min by energy SNR.
- ElevenLabs says extra length can make an instant clone worse.
- The keeper never sees which seconds were sent.

**Where:** Build, after the saved recordings list.

**Recommended**

- The server proposes 60–120 s of one speaker.
- The keeper hears that cut and must accept it.
- Extra clean audio stays in storage for the match test only.

**Options**

- Leave the SNR sort. No new UI. Mixed rooms and warn-level noise stay in the clone.
- The keeper trims by hand only. Precise. Most families will not edit waveforms.
- **Recommended.** Automatic shortlist, keeper must accept the cut.
- Send every accepted minute, up to a 30 min fine-tune. Better likeness when the audio is clean. Useless on party tapes, and PVC is the wrong ElevenLabs product here.

### When may the family press Activate?

**What is unclear**

- Activate is enabled from a pass pill and four calm preview lines.
- The tone carriers are not in that preview.
- The pass rule can ignore one bad probe and the mean tone rate.

**Where:** the voice card in the studio, before anyone else can hear it.

**Recommended**

- Block Activate until the tone carriers pass and the keeper has played them.
- Keep the text gate. Add the subject-match gate beside it.
- A pass pill alone must not unlock the voice.

**Options**

- Keep today’s rule (mean token error ≤ 0.10, one probe may fail). Fast. A wrong tone can ship.
- Require every probe to pass, still with no human listen. Stricter text. A recogniser can still hide a tone error.
- **Recommended.** Every carrier passes, and the keeper hears those lines, and subject match passes.
- A blind family panel on every voice before Activate. Strongest. Slow, and hard on the first day of grief. Use it for the release bar, not for every rebuild.
