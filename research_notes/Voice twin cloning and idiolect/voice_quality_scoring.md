# Voice clone and input-sample quality scoring

Scope: a serverless TypeScript gate (Vercel Functions, Node 22, no GPU) for English and Vietnamese. The clone path is Fish Audio persistent voice (`s2.1-pro-free`) with optional ElevenLabs instant voice clone. Speech-to-text for the round trip is ElevenLabs `scribe_v2`. Date of sources: 1 December 2026. Claims marked unverified were not re-fetched, or two sources disagree.

## Input sample QA in pure JS/TS

### Takeaway
A Vercel function can score a 16-bit PCM WAV with ordinary TypeScript plus one small ONNX model. Use level, clipping, DC offset, duration, and Silero VAD for speech time. Use a VAD noise-floor SNR against Microsoft’s 20 dB and 35 dB bands. Do not treat WADA-SNR as that same number. There is no maintained pure-JS reverb meter. Single-speaker detection needs a speaker embedding, not a level meter.

### Cited Findings
- ElevenLabs instant voice clone: aim for 1–2 minutes of clear audio; more than 3 minutes “will yield little improvement and can, in some cases, even be detrimental.” Each uploaded file must be at least 5 seconds, and the set must total at least 10 seconds. Recommended codec for their uploader is MP3 at 192 kbps or higher. They say uncompressed WAV usually does not improve the clone and can break upload. Ideal level on that page is −23 dB to −18 dB RMS with a true peak of −3 dB. No reverb, artefacts, background noise, or inconsistent performance. — [Instant Voice Cloning](https://elevenlabs.io/docs/eleven-creative/voices/voice-cloning/instant-voice-cloning); [accepted files](https://elevenlabs.io/docs/help-center/product/voices/voice-cloning/what-files-do-you-accept-for-voice-cloning)
- A second ElevenLabs page, the cloning overview, gives a different level target for the DAW session: peaks of −6 dB to −3 dB and an average loudness of −18 dB, recorded as WAV at 44.1 kHz or 48 kHz and at least 24-bit, with a pop filter and about 20 cm mic distance. It also says not to print denoisers into the file. — [Voice Cloning overview](https://elevenlabs.io/docs/eleven-creative/voices/voice-cloning/)
- Fish Audio persistent clone: samples may be `.wav`, `.mp3`, `.m4a`, or `.opus`. “Aim for at least 10 seconds per clip; a minute or two of clear, single-speaker speech improves fidelity.” Clean mono, no background music, reverb, or overlapping voices. `enhance_audio_quality` defaults to on and “removes background noise and normalizes levels” before training; turn it off only for already clean studio audio. Instant (non-persistent) cloning is described as best with a clean 10–30 s sample. — [Voice Cloning](https://docs.fish.audio/features/voice-cloning); [Text to Speech](https://docs.fish.audio/features/text-to-speech)
- Fish best-practice page: at least 10 seconds; record 2–3 clips of 15–20 seconds; one speaker; steady volume; pauses of about half a second; no music, TV, or room echo. This page gives no dB or SNR numbers. — [Voice Cloning Best Practices](https://docs.fish.audio/developer-guide/best-practices/voice-cloning)
- Fish legacy Python SDK page (marked legacy): 10–30 seconds per sample, clear speech, 16 kHz minimum, keep each sample under 30 seconds. Do not apply the “under 30 seconds” cap to the current persistent-model docs, which allow a minute or two. — [Legacy voice cloning](https://docs.fish.audio/archive/python-sdk-legacy/voice-cloning)
- Microsoft custom neural voice (professional fine-tune, not a 10-second clone) publishes the only numeric studio spec among these vendors. WAV, mono, 24 kHz, 16-bit PCM. Higher rate and bit depth are accepted and downsampled to 24 kHz 16-bit. Peak volume −3 dB to −6 dB. SNR greater than 35 dB. SNR below 20 dB “can result in obvious noise.” Silence of about 100 ms at each end, and not longer than 200 ms. Noise at the start of the file before speech below −70 dB. Overall volume below −18 dB is flagged. “Waveform overflow” (peaks cut flat) is an error. Sample rate below 16 kHz is an error; below 24 kHz is flagged for neural voice. DC offset and echo are named as defects. The page does not give a numeric DC or RT60 limit, and it does not name the SNR estimator. — [Recording custom voice samples](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/record-custom-voice-samples); [training-set checks](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/professional-voice-create-training-set)
- Resemble’s current clone overview: 10 seconds to 3 minutes, single WAV of at least 10 seconds, or several recordings that sum to about 10 seconds. Training under 1 minute. If a dataset is bad, the API returns quality scores including STOI, PESQ, and SI-SDR. Those three are intrusive metrics (they need a clean reference), so they are not a substitute for a blind upload check. Recording create: file must not be silent; duration “typically 1–60 seconds.” A separate production-recording workflow wants at least 20 clean clips of 1–12 seconds and ignores longer files. — [Clone overview](https://docs.resemble.ai/voice-creation/voices/clone-overview); [Create recording](https://docs.resemble.ai/voice-creation/recordings/create); [Python workflow](https://docs.resemble.ai/guides/custom-voice-recordings/python)
- A Resemble staff reply on the Chatterbox GitHub repo (not the product manual) recommends at least 10 seconds, WAV, 24 kHz or above, one speaker, no background noise. — [resemble-ai/chatterbox#39](https://github.com/resemble-ai/chatterbox/issues/39)
- WADA-SNR (Kim and Stern, Interspeech 2008) estimates SNR from the amplitude histogram. It assumes clean-speech amplitudes follow a Gamma distribution with shape 0.4, and that noise is Gaussian. The statistic is G = log(E[|z|]) − E[log|z|], interpolated in a precomputed table (`Alpha0.400000.txt`). The paper says this SNR “is relatively independent of [the shape parameter] if the true value of the SNR is less than 20 dB.” A MATLAB port is `wada_snr.m`. No maintained npm package was found. The whole estimator is a few array reductions plus that table, so it ports to TypeScript directly. — [Paper PDF](https://www.cs.cmu.edu/~robust/Papers/KimSternIS08.pdf); [wada_snr.m](https://github.com/ludlows/snreval/blob/master/wada_snr.m); [CMU code archive](http://www.cs.cmu.edu/~robust/archive/algorithms/WADA_SNR_IS_2008/); [Python port](https://github.com/urgent-challenge/urgent2024_analysis/blob/main/wada_snr/calculate_wada_snr.py)
- Silero VAD: the repository `LICENSE` file fetched from `master` is the MIT licence, copyright 2020–present Silero Team. The model is about 2 MB and about 309k parameters. One 30 ms chunk is under 1 ms on one CPU thread. Sample rates 8 kHz and 16 kHz. The project claims training data across more than 6000 languages. A search snippet of the README also contained the words “License: CC BY-NC 4.0”; the licence file itself is MIT. Re-read the README before shipping in case a weight file is carved out. — [silero-vad](https://github.com/snakers4/silero-vad/); [LICENSE](https://raw.githubusercontent.com/snakers4/silero-vad/master/LICENSE); [Micdrop comparison, updated 29 Nov 2026](https://micdrop.dev/blog/voice-activity-detection-browser)
- `@ricky0123/vad-web` 0.0.31, ISC, depends on `onnxruntime-web` ^1.17.0. npm lists it updated 12 September 2026, with on the order of 10^5 weekly downloads. It returns 16 kHz speech segments. Defaults wait about 1.4 s of silence before closing an utterance, which is wrong for a short-pause clone take; set the silence window near Fish’s half-second pause. Silero weights inside the stack are MIT if the upstream licence file governs them. — [npm @ricky0123/vad-web](https://www.npmjs.com/package/@ricky0123/vad-web); [Micdrop comparison](https://micdrop.dev/blog/voice-activity-detection-browser)
- `@ricky0123/vad-node` 0.0.3, published 1 June 2024, ISC, unpacked about 1.8 MB including `silero_vad.onnx` at 1.7 MB, depends on `onnxruntime-node` ^1.14.0. It is the server package, and it is older than the browser package. — [npm @ricky0123/vad-node](https://registry.npmjs.org/@ricky0123/vad-node)
- `node-webrtcvad` 0.3.7, MIT, published 27 May 2019. Native addon. Unmaintained. Do not use it on Vercel. — [npm node-webrtcvad](https://registry.npmjs.org/node-webrtcvad)
- WebRTC VAD in the browser: `@echogarden/fvad-wasm` is about 38 KB, BSD-3-Clause; the blog dates the last `fvad-wasm` release to October 2024 and calls `libfvad-wasm` archived. WebRTC VAD is a small Gaussian-mixture detector. It is weak when noise sounds like a voice. — [Micdrop comparison](https://micdrop.dev/blog/voice-activity-detection-browser)
- TEN VAD has a WebAssembly build (about 277 KB) and an extra licence condition that forbids competing with Agora. Do not use it. Picovoice Cobra (`@picovoice/cobra-web`, about 7 MB, last release cited as May 2026) needs a Picovoice access key. — [Micdrop comparison](https://micdrop.dev/blog/voice-activity-detection-browser)
- `meyda` 5.6.3, MIT, unpacked 543 KB, last published 21 April 2024. It extracts Web Audio features (RMS, energy, spectral shape). It does not estimate SNR, clipping, or speaker count. Still downloaded; not updated in 2025–2026. — [npm meyda](https://www.npmjs.com/package/meyda)
- `onnxruntime-node` 1.31.1, published about November 2026. Prebuilt CPU binaries exist for Linux x64, which is the Vercel Node platform. Node 16+ is supported; Node 20+ is recommended. The fetched npm page does not inline the licence text, and `https://github.com/microsoft/onnxruntime/blob/main/LICENSE` returned 404 at fetch time. Confirm the licence file before pinning. — [npm onnxruntime-node](https://www.npmjs.com/package/onnxruntime-node)
- Vercel Functions, standard uncompressed bundle 250 MB (Python 500 MB). Large-functions beta, up to 5 GB, Node included, opt-in with `VERCEL_SUPPORT_LARGE_FUNCTIONS`. Memory: Hobby 2 GB; Pro and Enterprise can set 4 GB. Default duration 300 s. Hobby maximum 300 s. Pro maximum 800 s, with an 1800 s beta on `nodejs22.x`. Request body 4.5 MB by default. A 20 MiB body is a public beta and needs fluid compute, 4 GB memory, and `VERCEL_SUPPORT_LARGE_REQUEST_BODY=1`. Edge runtime stays at 4.5 MB. — [Vercel Functions limits](https://vercel.com/docs/functions/limitations); [duration](https://vercel.com/docs/functions/configuring-functions/duration); [Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)

### Inferences
- Split the vendors by job. Microsoft’s table is the numeric ceiling for a studio training set. ElevenLabs and Fish describe a short zero-shot or few-shot clone. A strict product gate should fail Microsoft’s “poor” cases, and warn when the file misses Microsoft’s “recommended” cases. It should not require 35 dB SNR and −70 dBFS room tone before a Fish clone, or most phone takes will never pass.
- Suggested input gate on 16-bit mono PCM after the browser has decoded and resampled. Thresholds copied from a vendor are marked. The rest are design choices and must be calibrated on real takes.

| Check | Fail | Warn | Source of the number |
|---|---|---|---|
| Container | Not RIFF PCM, not 16-bit | Stereo (downmix, then warn) | Microsoft wants 16-bit PCM mono |
| Sample rate | Below 16 kHz | Below 24 kHz | Microsoft |
| VAD speech time | Below 10 s | Below 60 s, or above 180 s | Fish minimum; ElevenLabs 1–2 min target and “avoid more than 3 min” |
| Speech ratio | Below 0.30 | Below 0.50 | Design choice. Fish wants speech plus short pauses, not a silent room |
| Peak dBFS | At or above −0.1 dBFS, or any full-scale sample | Above −3 dBFS or below −12 dBFS | ElevenLabs true peak −3 dB; Microsoft peak band −6 to −3 dB. Sample peak is not true peak |
| Clipping ratio | Any sample at ±32767 | — | Microsoft “waveform overflow” |
| RMS dBFS | Below −35 | Outside −23 to −18 | Fail band is a silence guard (design). Warn band is the ElevenLabs IVC RMS band. Microsoft flags average level below −18 dB, so the two vendors disagree. Do not fail a file only because RMS is −16 dB |
| DC offset | Absolute mean above 0.02 of full scale | Above 0.005 | Design choice. Microsoft names DC offset and gives no number |
| VAD SNR | Below 20 dB | Below 35 dB | Microsoft’s poor and recommended bands, applied to the estimator below |
| WADA-SNR | Do not fail on WADA alone | Log it | Different estimator. The paper’s independence claim is for SNR under 20 dB |
| Single speaker | Min ECAPA cosine of a 2 s window to the centroid below 0.25 | Below 0.40 | 0.25 is SpeechBrain’s default same-speaker cut. See the next section. 0.40 is a design floor |
| Reverb | No automatic fail until a model is calibrated | — | No vendor number and no pure-JS RT60 package |

- VAD SNR, implementable without a paper’s table. Resample to 16 kHz. Run Silero at a speech probability of 0.5. Noise RMS is the RMS of frames labelled non-speech, using only frames at least 100 ms from a speech edge so breaths are not counted as noise. Speech RMS is the RMS of speech frames. SNR = 20 log10(speech RMS / noise RMS). If non-speech is under 300 ms, do not invent an SNR; warn “not enough room tone” and skip the 35 dB test. This matches the quantity Microsoft describes (noise versus voice) better than WADA does. It is still not Microsoft’s unpublished estimator. Calibrate before locking 35 dB.
- WADA is worth logging because it needs no VAD and ports in one file. Do not convert it 1:1 into Microsoft’s 35 dB rule. A very clean take can sit in the region where the Gamma assumption was not the paper’s focus.
- RMS and peak in code, on float samples in [−1, 1]: RMS dBFS = 20 log10(sqrt(mean(x^2))); peak dBFS = 20 log10(max(|x|)). Clip ratio = count(|x| >= 1 − 1/32768) / N. True peak needs 4× oversampling. Sample peak is the gate; log true peak only if you add the filter.
- DC offset = mean(x). Subtract it before SNR, and report the raw mean so the gate can still fail a biased file.
- Run Silero on the server with `onnxruntime-node` and the MIT ONNX file (about 2 MB), not with `node-webrtcvad`. Treat `@ricky0123/vad-node` 0.0.3 as a convenience wrapper whose bundled ONNX may be an older Silero. Pin the ONNX file yourself. In the browser, `@ricky0123/vad-web` can show a live “not enough speech” hint. The approval decision stays on the server. The browser can be bypassed.
- `meyda` is optional for a spectral-flatness debug feature. It is not the gate.
- Reverb: do not block upload on a homemade RT60. If reverb must be a number, add SIGMOS later (next section). It has an explicit reverb dimension, at the cost of a 48 kHz model.

### Gaps
- Coqui recording thresholds were not retrieved.
- Microsoft does not publish the formula behind its SNR, −70 dB, or −30 dB silence figures. The VAD-SNR above is a reconstruction, not their tool.
- No maintained npm package for WADA-SNR or for RT60 / C50 was found.
- Exact unpacked size of `onnxruntime-node` 1.31.1 on Linux x64 was not measured. Whether Vercel’s file tracer picks up the `.node` binary was not tested.
- The Silero README snippet that said “CC BY-NC 4.0” was not re-read in full. The `LICENSE` file is MIT.
- `onnxruntime-node`’s licence text was not fetched.
- ElevenLabs “true peak” versus “sample peak” is not defined with an oversampling factor on the pages above.

## Clone output QA: intelligibility and speaker similarity

### Takeaway
Round-trip the clone through `scribe_v2` and score the text. That catches the tone error already observed. Speaker similarity on CPU should be SpeechBrain ECAPA-TDNN as ONNX, about 42–84 MB, Apache-2.0. WavLM-large, the model behind Seed-TTS SIM-o, is 1.26 GB and does not fit the standard 250 MB function. A Seed-TTS cosine near 0.67 is not an ECAPA pass mark. The two models do not share a scale. No free hosted speaker-embedding API was found that is fit for a production gate.

### Cited Findings
- Seed-TTS objective sets: 1,000 English clips from Common Voice and 2,000 Mandarin clips from DiDiSpeech. Reference utterances are 3–20 seconds. WER uses Whisper large-v3 for English and Paraformer-zh for Mandarin. SIM is cosine similarity of embeddings from WavLM-large fine-tuned for speaker verification. On their objective set, human English SIM is 0.730 and WER is 2.143%; Seed-TTS English SIM is 0.762 and WER is 2.249%. Human Mandarin SIM is 0.750 and WER is 1.254%; Seed-TTS Mandarin SIM is 0.796 and WER is 1.115%. There is no Vietnamese set. The authors do not publish a pass/fail cosine. — [Seed-TTS paper](https://arxiv.org/abs/2406.02430); [eval repo](https://github.com/BytedanceSpeech/seed-tts-eval/)
- F5-TTS reports SIM-o with that same WavLM-large speaker model. Seed-TTS test-en: ground truth WER 2.06% and SIM-o 0.73; CosyVoice WER 3.39% and SIM-o 0.64; F5-TTS (32 NFE) WER 1.83% and SIM-o 0.67. Seed-TTS test-zh: CosyVoice WER 3.10% and SIM-o 0.75. LibriSpeech test-clean: VALL-E 2 WER 2.44% and SIM-o 0.643. LibriSpeech-PC test-clean: CosyVoice SIM-o 0.66; F5-TTS (32 NFE) SIM-o 0.66 and WER 2.42%. These are corpus means for research systems, not acceptance tests for a product clone. — [F5-TTS, ACL 2025](https://aclanthology.org/2025.acl-long.313.pdf)
- `onnx-community/wavlm-large-ONNX` file sizes: `model.onnx` 1.26 GB, FP16 632 MB, 4-bit 327 MB, `model_q4f16.onnx` 234 MB. The card describes Microsoft’s pretrained WavLM-large, not the speaker-verification fine-tune Seed-TTS uses. A 1.26 GB file exceeds the 250 MB function limit. The 234 MB quantised file plus `onnxruntime-node` is at the edge of that limit even before other code, and it is the wrong head for SIM-o. — [wavlm-large-ONNX files](https://huggingface.co/onnx-community/wavlm-large-ONNX/tree/main/onnx); [Vercel bundle limit](https://vercel.com/docs/functions/limitations)
- SpeechBrain ECAPA-TDNN (`speechbrain/spkrec-ecapa-voxceleb`), trained on VoxCeleb 1 and 2, 16 kHz mono. Hugging Face reports 0.80% EER on VoxCeleb1-test cleaned (release 05-03-2021). The recipe README also lists 0.90% EER without score normalisation and 0.80% with s-norm. The model card says the team gives no warranty on other datasets. — [HF model card](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb); [VoxCeleb recipe](https://github.com/speechbrain/speechbrain/blob/develop/recipes/VoxCeleb/SpeakerRec/README.md)
- SpeechBrain `verify_batch` defaults `threshold=0.25`. The score is cosine similarity. Prediction 1 means same speaker. A SpeechBrain maintainer, on issue 2145, said the threshold is tunable and that, on a plot attached to an earlier pull request, a false-accept rate under 0.5% corresponded to about 0.31. That plot’s corpus is not restated in the comment. A later Hugging Face comment that “0.7–0.75 is the threshold when scaled from [0,1]” disagrees with the code default. Trust the code default of 0.25, not that comment. — [speechbrain#2145](https://github.com/speechbrain/speechbrain/issues/2145); [speaker.py](https://github.com/speechbrain/speechbrain/blob/develop/speechbrain/inference/speaker.py)
- ONNX exports of that same ECAPA, so the server does not need PyTorch. `kenrunio/transcriber-speaker-onnx` `ecapa-any-length.onnx` is 84 MB, Apache-2.0, 192-d embedding, 16 kHz mono, variable length. The exporter reports cosine at least 0.999999 against PyTorch on a 90-minute recording. `Pawls2theWall/equivl-ecapa-voxceleb-onnx` stores weights as float16 and is 42.3 MB. On 42 clips, cosine to SpeechBrain was 1.00000, and the largest change in a clip-to-clip cosine was 0.0010. The same exporter rejected int8 (22.1 MB): clip-to-clip cosines moved by up to 0.058, and dynamic quantisation moved an embedding to cosine 0.17 of the float embedding. A third export, `Ransom070/cheta-ecapa-onnx`, reports cosine at least 0.9999999 from 0.5 s to 10 s. — [kenrunio card](https://huggingface.co/kenrunio/transcriber-speaker-onnx); [42.3 MB export](https://huggingface.co/Pawls2theWall/equivl-ecapa-voxceleb-onnx); [cheta export](https://huggingface.co/Ransom070/cheta-ecapa-onnx)
- That 42.3 MB card also records a pitch failure that matters for clones. Shifting one synthetic voice by 3 semitones dropped cosine against itself to between 0.28 and 0.49. Other synthetic voices sat between 0.12 and 0.33. The model was trained on VoxCeleb interviews, mostly English. The card says error rates differ by accent, language, age, and recording. — [equivl ECAPA card](https://huggingface.co/Pawls2theWall/equivl-ecapa-voxceleb-onnx)
- WavLM’s own paper: WavLM Large is 316.62M parameters. With an ECAPA-style downstream model it reaches 0.383% EER on VoxCeleb1-O. That is a different, heavier stack than the 192-d ECAPA ONNX above. It is not a serverless candidate. — [WavLM paper](https://arxiv.org/abs/2110.13900)
- Hugging Face Inference Providers: free accounts have no monthly credits. PRO includes $2.00 a month. `hf-inference` is mostly CPU models. The DNSMOS ONNX card says it is not deployed by any inference provider. — [HF pricing](https://huggingface.co/docs/inference-providers/pricing); [DNSMOS card](https://huggingface.co/TigreGotico/dnsmos-onnx)
- NVIDIA hosted NIM is a prototype programme for models listed in the API catalogue, with a developer account. The pages found list large language models, not a speaker-embedding endpoint. Downloadable NIM for production needs an NVIDIA AI Enterprise licence, cited at $4,500 per GPU per year. — [Run NIM anywhere](https://docs.api.nvidia.com/nim/docs/run-anywhere); [third-party capacity survey, 21 Oct 2026](https://docs.tcp.systems/capacity/capacity-finders-western-2026-10-21)
- Replicate: some models can be tried free, then billing is required. No published free credit was found. The FreeVC model on Replicate is voice conversion, not a similarity API, and a listing shows about $0.0091 a run on a T4. — [capacity survey](https://docs.tcp.systems/capacity/capacity-finders-western-2026-10-21); [FreeVC listing](https://replicate.com/jagilley/free-vc)
- NVIDIA TitaNet-Large is a NeMo checkpoint (about 23M parameters, 16 kHz mono) with `get_embedding` and `verify_speakers`. That is a Python GPU/CPU stack, not an npm package. No ONNX size was confirmed. — [TitaNet card](https://huggingface.co/nvidia/speakerverification_en_titanet_large)
- Fish TTS can return `wav` (set `sample_rate`) or raw `pcm`, which avoids scoring MP3 artefacts in the ASR round trip. — [Text to Speech](https://docs.fish.audio/features/text-to-speech)

### Inferences
- Ship ECAPA, not WavLM. Pin `equivl`’s 42.3 MB float16-weight ONNX or kenrunio’s 84 MB float32 ONNX. Reject the int8 file. Load it once per warm function. A 2-second crop is enough for an embedding; the export cards support 0.5 s and up. Budget: model 42 MB, Silero 2 MB, DNSMOS a few megabytes, runtime binary unknown but likely inside 250 MB. Measure the traced function size before relying on that.
- Use ECAPA as a mismatch floor, not as a naturalness score. VoxCeleb cosine 0.25 means “the verifier would call these the same speaker” on the training domain. A clone that shifts pitch by a few semitones can fall to 0.28–0.49 even when it is the same voice. Provisional rules, to be replaced after a pilot of same-mic human pairs and known-bad pairs:
  - Fail the clone if the median cosine of probes against the reference is below 0.25.
  - Warn below 0.40.
  - Do not require 0.67. That number is a WavLM SIM-o corpus mean.
- For the input single-speaker check, split the take into 2 s windows with 1 s overlap, drop windows with little speech, and compare each window to the median embedding. A window below 0.25 is a second speaker, a television, or a bad crop. Two speakers who never overlap still fail this. Overlapping speech may instead look like a third timbre. Either way the take is not “one clean voice.”
- Intelligibility gate is the round trip, not the embedding. Ask Fish for WAV. Send that WAV to `scribe_v2` with the probe language. The product already saw the failure mode: reference text `con nhớ ăn cơm nhé`, hypothesis `con nhận cảm nhé`. That is two syllable substitutions in five syllables (nhớ/nhận, ăn/cảm), which is a 40% syllable error rate and a tone error on nhớ. A strict syllable gate fails it. An embedding gate might still pass it, because the voice can match while the word is wrong.
- Text normalisation before WER, CER, or syllable error rate, for both the probe and the hypothesis:
  1. Unicode NFC. Vietnamese `ệ` and `e` + hook + dot are the same letter and must not count as an edit.
  2. Lowercase (`Đ` to `đ`).
  3. Delete punctuation. Keep letters, marks, and spaces.
  4. Collapse whitespace.
  5. Do not strip tone marks for the primary score.
  6. Tokenise English on spaces for WER. Tokenise Vietnamese on spaces for syllable error rate. Vietnamese orthography already puts a space between syllables.
  7. CER is the character Levenshtein rate after that cleanup. A one-mark tone slip is a small CER and a large WER. Report both.
- Implement Levenshtein in TypeScript. Probe strings are short. A library is unnecessary.
- Store `language_probability` from Scribe when the API returns it, and fail the probe if the language is not the probe language. The exact JSON field name was not re-fetched in this pass. Confirm it against the current `scribe_v2` schema.
- Resemblyzer and pyannote embeddings: no maintained ONNX npm package, size, or licence fit for this function was found in this search. Do not plan on them for the server gate.

### Gaps
- No published cosine threshold for “good clone” versus “same speaker” on ECAPA was found. The 0.40 warn line is a design choice.
- ECAPA’s accuracy on Vietnamese, on elderly voices, and on cloned speech was not found. VoxCeleb is mostly English interviews. The export card warns about language shift.
- The Seed-TTS WavLM-SV checkpoint size was not measured separately from the 1.26 GB pretrained WavLM-large ONNX. It is the same order of magnitude.
- Hugging Face, NIM, and Replicate were not exhaustively searched for a hidden free speaker-embedding model. None appeared in the pricing and catalogue pages fetched.
- `scribe_v2` request and response fields, and its public price, were not re-fetched. The brief says word timestamps and language probability, and that the project’s keys are free.
- A PyTorch-free ONNX of the actual Seed-TTS WavLM-SV head was not found.

## Naturalness MOS predictors

### Takeaway
DNSMOS P.835 is the MOS model that can run on this function. It is MIT, ONNX, and small. Its waveform input is fixed at about 9.0 seconds, so a single short probe cannot be scored alone. UTMOS is MIT but hundreds of megabytes. NISQA weights are non-commercial. None of these replace the ASR round trip for tone errors.

### Cited Findings
- `speechonnxmetrics` runs UTMOS, DNSMOS, NISQA, and SIGMOS on numpy and ONNX Runtime, CPU by default. Package licence Apache-2.0. Weight licences differ. MIT, commercial use allowed: DNSMOS, DNSMOS P.808, SIGMOS, UTMOS. NISQA weights are CC BY-NC-SA 4.0. Commercial use of those weights is forbidden. NISQA code is MIT. — [speechonnxmetrics](https://github.com/TigreGotico/speechonnxmetrics); [models.md](https://github.com/TigreGotico/speechonnxmetrics/blob/dev/docs/models.md)
- DNSMOS ONNX (`TigreGotico/dnsmos-onnx`), MIT, mirrored from Microsoft’s DNS Challenge. `sig_bak_ovr.onnx` takes a raw waveform `[N, 144160]` at 16 kHz and returns SIG, BAK, and OVRL (ITU-T P.835). 144160 / 16000 = 9.01 seconds. `model_v8.onnx` is P.808 MOS and takes a spectrogram `[N, 900, 120]`. Raw outputs are not MOS until the upstream polynomial map is applied. The card says the model is not deployed by any Hugging Face inference provider. — [DNSMOS ONNX card](https://huggingface.co/TigreGotico/dnsmos-onnx)
- A third-party deploy note says the torchmetrics cache for DNSMOS and NISQA together is about 4 MB. That is not a file listing of `sig_bak_ovr.onnx`. Treat “about 4 MB” as unverified against the ONNX blob. — [thunder-metric](https://github.com/Yorch233/thunder-metric)
- UTMOS in that ONNX zoo is `utmos22_strong.onnx`, MIT, 16 kHz, one naturalness score from 1 to 5, exported from the SpeechMOS port of sarulab UTMOS22. A GGUF repack of the same upstream weights is 393.5 MB (SHA-256 `790e538c8cadd8b9d73ecbe0cf3d95c659cf2736022fcdf15e177a77f8a181ea`). The ONNX byte size was not listed. A 393 MB weight file does not fit a 250 MB function. UTMOSv2, a different and newer model, is an 818 MB checkpoint in the thunder-metric table and is stochastic by about ±0.1. Do not confuse UTMOSv2 with UTMOS22. — [models.md](https://github.com/TigreGotico/speechonnxmetrics/blob/dev/docs/models.md); [GGUF card](https://huggingface.co/vokra/utmos22-strong); [thunder-metric](https://github.com/Yorch233/thunder-metric)
- SIGMOS ONNX is MIT, 48 kHz, and returns ITU-T P.804 dimensions: coloration, discontinuity, loudness, noise, reverb, signal, and overall. thunder-metric lists the ONNX at 25 MB. That size was not confirmed on the Hugging Face blob in this pass. The reverb dimension is the only ready-made reverb score found that is permissively licensed. — [models.md](https://github.com/TigreGotico/speechonnxmetrics/blob/dev/docs/models.md); [thunder-metric](https://github.com/Yorch233/thunder-metric)
- NISQA returns MOS, noisiness, discontinuity, coloration, and loudness at the file’s own sample rate. Weights are non-commercial. Leave it out of this product. — [models.md](https://github.com/TigreGotico/speechonnxmetrics/blob/dev/docs/models.md)

### Inferences
- Add DNSMOS only as a secondary score. Concatenate probe WAVs, or loop a probe, to at least 9.01 s of speech before the forward pass. Apply Microsoft’s polynomial map. Do not threshold the raw ONNX numbers. No vendor publishes a clone pass mark. Provisional warn: OVRL below 3.0 or BAK below 3.0 after the polynomial. Calibrate. A tone error can still score a high MOS. The live `nhớ` / `nhận` miss is an ASR failure, not a noise failure.
- Skip UTMOS on the request path. Size and cold start are a poor trade for a score that does not see tone. The large-functions beta (up to 5 GB) could hold the file later for an offline batch. It is not required to ship the gate.
- Skip NISQA entirely because the weights are non-commercial.
- SIGMOS is the optional reverb check. It wants 48 kHz. Resample with a proper band-limited resampler, not linear interpolation. Add it only after the 25 MB figure is confirmed and the function size is measured. Until then, reverb stays a human warn, not an automatic fail.

### Gaps
- Byte size of `sig_bak_ovr.onnx`, `model_v8.onnx`, and `utmos22_strong.onnx` was not on the cards fetched. Only the 393.5 MB GGUF and the third-party “about 4 MB” / “25 MB” notes were found.
- CPU milliseconds for one DNSMOS or ECAPA forward pass on a Vercel 1 vCPU instance were not measured.
- No paper in this search maps DNSMOS OVRL or UTMOS to a voice-clone accept/reject cut.
- Whether the DNSMOS ONNX accepts any length other than 144160 samples was not tested. The card prints that shape.

## Vietnamese-specific evaluation

### Takeaway
Vietnamese clone QA has to score tone, not only word error. Normalise to NFC, keep diacritics, and report syllable error rate plus a tone error rate. Do not put numbers, dates, or abbreviations in the probe text. Public sets (VIVOS, Common Voice, VLSP 2020) are training or ASR corpora, not a ready-made clone exam. A 2026 tone benchmark exists as a preprint with a 17-item pilot. It is a protocol to copy, not a leaderboard to trust.

### Cited Findings
- NFC is required before edit distance. The same syllable can be stored as a precomposed character or as a base plus combining marks. Without NFC, those strings have a non-zero distance. A published normalisation is: NFC, lowercase, strip punctuation, collapse spaces. One worked example: reference `bạn có khoẻ không` versus hypothesis `bạn có khoề không` is WER 25% (1/4 words) and CER 6.7% (1/15 characters). CER is the fairer single number for a one-mark slip. Tone errors are still real errors. `bảy` versus `bài` changes the meaning. — [ViASR quantisation bench](https://huggingface.co/datasets/anhndbk/ViASRQuantizationBench); [Whisper Vietnamese notes](https://sudo.vn/insights/whisper-vietnamese-speech-to-text.html)
- The same Whisper write-up says number style inflates WER: `mười hai` versus `12`, `tám giờ` versus `8h`. Those are not synthesis errors. Normalise both sides, or do not use digits in probes. — [Whisper Vietnamese notes](https://sudo.vn/insights/whisper-vietnamese-speech-to-text.html)
- SIGTYP 2025 defines tone error rate (TER) as the share of syllables whose segments are correct and whose tone is wrong. It also defines WER-T and CER-T, which ignore tone marks. Their Vietnamese tone map is 1 ngang (no mark), 2 huyền (grave), 3 sắc (acute), 4 hỏi (hook), 5 ngã (tilde), 6 nặng (dot below). On their setup, pitch-flattening raised Vietnamese WER by 0.118 and TER by 0.1837. Absolute WER on that setup was 0.715. Use the deltas as evidence that F0 carries lexical tone. Do not use 0.715 as a clone pass bar. The ASR in that paper is far weaker than a modern scribe on a short clean probe. — [Tone in Perspective](https://aclanthology.org/2025.sigtyp-1.11.pdf)
- ViTone (preprint, 18 August 2026) is a diagnostic for tonal faithfulness. It uses tone-controlled minimal pairs from an explicit Vietnamese grapheme-to-phoneme rule set, an ASR-calibrated TER, confusion matrices, and a split between F0 contour and laryngealisation. Northern Vietnamese has six tones. Several tones also use phonation, not only F0. The pilot fixes an ASR tone floor of 0.40% on held-out human speech with PhoWhisper-large, and then scores 17 synthetic items from one system (viXTTS). The authors say every cross-system comparison is descriptive only. — [ViTone](https://doi.org/10.21203/rs.3.rs-10640318/v1)
- VLSP 2020 TTS shared task: 7,770 utterances, about 9.5 hours, one female Southwest speaker. Best system, Tacotron 2 with HiFi-GAN, scored MOS 3.77 against a human 4.22 (89.3% of the human score). The paper names two remaining gaps: prosody on long sentences, and wrong pronunciation of loanwords. Intelligibility on a loanword-heavy test was about 68–89% even for natural speech, partly because listeners did not agree on how to spell the loanwords. That is a test-design warning: loanwords make the listener, and the ASR, look worse than the synthesis. — [VLSP 2020 TTS](https://aclanthology.org/2020.vlsp-1.7.pdf)
- VIVOS is a read-speech ASR corpus, about 15 hours, 46 train speakers and 19 test speakers, quiet room, one sentence at a time. The Zenodo record says academic use only. Published error rates on the page are Kaldi-era word error (about 9.5% for the best listed system). It is not a TTS clone set, and the licence is not a general commercial licence. — [VIVOS on Zenodo](https://zenodo.org/records/7068130)
- Non-standard word normalisation for Vietnamese TTS (Trang and others, 2022): numbers, dates, ranges, scores, abbreviations, URLs, emails, hashtags. Best tagger, BERT-BiGRU-CRF, had sentence error rate 6.67% (122/1828) on vnexpress sentences. A wrong tag expands to the wrong spoken form. The authors call the rule expander brittle. — [arXiv 2209.02971](https://arxiv.org/abs/2209.02971)
- VietNormalizer (arXiv 2603.04145, preprint) is a dependency-free Python library for Vietnamese TTS normalisation. It states that a wrong tone diacritic in the normalised text is spoken as the wrong word, because the six tones are written only as diacritics. It is Python, not TypeScript. Probe text should not need it. — [VietNormalizer](https://arxiv.org/html/2603.04145v1)
- A 2008 Vietnamese ASR paper reports syllable error rate, not word error rate, and shows tone features cutting syllable error substantially (for example 25.6% to 18.7% in one speaker-independent condition). The absolute rates are historical. The metric choice is the part to keep: the syllable is the scoring unit. — [Nguyen et al., Interspeech 2008](https://www.isca-archive.org/interspeech_2008/nguyen08c_interspeech.pdf)
- Common Voice Vietnamese was named in the question. No current hour count or licence note was fetched in this pass.

### Inferences
- For each Vietnamese probe, after NFC cleanup and space tokenisation, align reference syllables to hypothesis syllables. Then:
  - Syllable error rate = (substitutions + deletions + insertions) / reference syllables.
  - Tone error rate, SIGTYP definition: among syllables whose onset, vowel, and coda match after tone marks are removed, the fraction whose tone class differs.
  - Also log CER and CER-T (tone marks stripped) so a consonant miss is not called a tone miss.
- Tone class from the vowel nucleus, after NFC: no mark = ngang, grave = huyền, acute = sắc, hook = hỏi, tilde = ngã, dot below = nặng. Apply this to `a ă â e ê i o ô ơ u ư y` and their marked forms. `đ` is a consonant difference, not a tone.
- The observed failure `con nhớ ăn cơm nhé` → `con nhận cảm nhé` is SyER 2/5 = 0.40. `nhớ` versus `nhận` is not a pure tone error under the SIGTYP rule, because the segments also change (ơ/â, and the coda). It is still a hard fail on syllable error. A pure tone miss (`má` versus `mà`) would show TER and a small CER. The gate needs both tests.
- Multilingual TTS failure modes to aim probes at, from the papers above plus that live miss:
  - Tone collapsed or moved to a neighbour tone, especially hỏi, ngã, and nặng, which also use laryngealisation.
  - A lexical neighbour with a different onset or vowel (`nhớ` / `nhận`, `ăn` / `cảm`).
  - Loanwords and English names spoken as a different language’s phonemes. Keep them out of the gate.
  - Long sentences with bad phrasing. Keep probes under about 15 syllables.
  - Northern versus Southern tone. A probe written in northern orthography can be “wrong” for a southern speaker even when the clone is faithful. Record the speaker’s variety on the sample, and do not fail a southern voice for a northern tone target. This variety rule is a design constraint. The papers describe the northern six-tone system. They do not give a southern automatic scorer.
- Do not fine-tune or cite VIVOS as the product test set. Academic-only licence, and it is read speech for ASR.

### Gaps
- No Common Voice Vietnamese size, and no VLSP clone-era (post-2023) leaderboard, was fetched.
- No published TER for Fish S2 or ElevenLabs on Vietnamese was found.
- ViTone’s 0.40% floor is for PhoWhisper-large on human speech, not for `scribe_v2`. The Scribe tone floor on these probes is unknown until measured.
- VietNormalizer’s accuracy was not copied here. The preprint was used for the tone-diacritic warning and the fact that it is Python.
- A maintained TypeScript Vietnamese text normaliser was not found. The probe design avoids needing one.

## Practical evaluation protocol, thresholds, cost, and logging

### Takeaway
Approve a clone with a fixed set of short probes, not with the subject’s own sentences. Fail on tone and syllable errors, and fail on an ECAPA cosine below the same-speaker floor. Preview can run a smaller set. Dollar cost is negligible next to latency and data retention. Logs store numbers and probe ids only.

### Cited Findings
- Fish API price, from the pricing doc: `s2.1-pro-free` is $0.00 per million UTF-8 bytes. `s2.1-pro` and `s2-pro` are $15.00 per million UTF-8 bytes. One million UTF-8 bytes is about 180,000 English words, or about 12 hours of speech. Pay-as-you-go concurrency is 5. A new account can call `s2.1-pro-free` with no API credit. The model overview says this free model is the same quality and language coverage as `s2.1-pro`, with no TTFA or DPA guarantee, under fair use. — [Pricing and rate limits](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits); [models overview](https://docs.fish.audio/developer-guide/models-pricing/models-overview); [quick start](https://docs.fish.audio/developer-guide/getting-started/quickstart)
- A Fish blog (June 2026, with later updates in the same article) says free access to S2.1 Pro runs through 30 November 2026, that requests may be kept to improve the model, and that products above $1M ARR should contact Fish before using the free model. Today is 1 December 2026. The pricing table fetched via search still lists $0.00. Those two pages disagree on whether the free window has ended. — [Fish blog](https://fish.audio/blog/s2-1-pro-free-api/); [pricing table](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits)
- The Fish consumer Free plan (8,000 credits a month, about 7 minutes, 500 characters a generation, 3 public voice slots) is the app plan, not the API meter. The plan page says the API is billed separately and that S2.1 Pro Free can be called without credit. — [Fish plans](https://fish.audio/plan/)
- Seed-TTS and F5-TTS corpus means, cited above, show strong systems at roughly 2–4% WER and SIM-o 0.64–0.79 on hard, in-the-wild sets. Short read probes should be easier for WER and are not comparable to SIM-o. — [Seed-TTS](https://arxiv.org/abs/2406.02430); [F5-TTS](https://aclanthology.org/2025.acl-long.313.pdf)
- Product rule already in force: no subject content, prompts, transcripts, or keys in logs, Mongo telemetry, or Redis. The gate has to fit that rule.

### Inferences
- Probe design. Fixed strings, stored in code, original for this product, not copied from Harvard sentences or the Speech Accent Archive. No digits, dates, abbreviations, URLs, or loanwords. A Vietnamese speaker should read them aloud before they are locked. Northern orthography is the default. If the sample’s variety is southern, do not use tone fail as a hard fail until a southern key exists.
- Draft English probes, four sentences, phoneme spread, under 12 words:
  1. `The black cat sat on the thin red mat.`
  2. `Fresh bread and jam taste better with strong tea.`
  3. `She found five silver coins under the old bridge.`
  4. `Bright birds fly past the quiet white house.`
- Draft Vietnamese probes. Six tone carriers, plus the sentence that already failed in production. Score the bold target as well as the whole line. These are drafts, not a balanced corpus.
  1. ngang: `Ba nói ma cho con.`
  2. huyền: `Ba nói mà cho con.`
  3. sắc: `Ba nói má cho con.`
  4. hỏi: `Ba nói mả cho con.`
  5. ngã: `Ba nói mã cho con.`
  6. nặng: `Ba nói mạ cho con.`
  7. Regression: `Con nhớ ăn cơm nhé.`
- How many probes. Approval runs all 4 English and all 7 Vietnamese lines (11 TTS calls and 11 STT calls). A routine preview runs 3 lines: English probe 1, the regression line, and one tone carrier rotated across previews. That keeps preview latency inside one Fish concurrency wave of 5. Approval may take two waves at the pay-as-you-go limit of 5.
- Pass rules for approval. All of these are provisional.
  - English: WER at or below 0.08 on every probe, and no probe above 0.15. One wrong content word in an eight-word line is 0.125, which warns. Two wrong words fail.
  - Vietnamese regression and carriers: syllable error rate at or below 0.10 on every line. The live miss at 0.40 fails.
  - Vietnamese TER: 0 on the six carriers’ target syllable, but only if the rest of that syllable matched. If Scribe’s own tone floor on a human recording of the same line is above 0, subtract that floor before failing. ViTone’s 0.40% floor does not transfer to Scribe until measured.
  - ECAPA median cosine against the reference speech: fail below 0.25, warn below 0.40.
  - DNSMOS, if loaded, on a 9-second concatenation: warn if OVRL or BAK is below 3.0. Do not fail the clone on MOS alone in v1.
  - Scribe language must match the probe.
- Fail closed. A provider timeout fails the check, not the clone permanently. Retry once. If it still fails, the clone stays unapproved. Do not approve because the metric service was down.
- Cost. Eleven probes at about 80 UTF-8 bytes each is under 1 KB of billed text. At the published $15 per million bytes, one full approval is well under $0.0001. One thousand approvals are about a cent. The free model at $0 is cheaper still, if it is still free. Latency dominates: 11 generations at a few seconds each, in two waves of 5, plus Scribe. A 60–90 second approval job fits the 300 s Hobby limit. It should be a background job, not a blocking HTTP request, so a cold ONNX load does not hit the user’s button.
- Preview cost is about a quarter of that, three short lines.
- ElevenLabs TTS, if a preview also synthesises with IVC, was not priced here. Scribe cost is $0 only if the project keys stay on the free allowance the brief describes. Re-check both before launch.
- What to store. One row per probe. Columns: `voice_id`, `probe_id`, `lang`, `provider`, `model`, `wer`, `cer`, `syllable_error_rate`, `tone_error_rate`, `cosine`, `dnsmos_sig`, `dnsmos_bak`, `dnsmos_ovrl`, `language_probability`, `passed`, `created_at`. No hypothesis string, no reference string, no audio bytes, no prompt. Probe text lives in source code, not in the row. The id is enough to know which sentence failed.
- Audio of the probe may exist in the provider’s account (Fish says requests may be used to improve models). That is a privacy fact, not a log. Do not copy it into application logs. Discard the WAV after the numbers are written, unless a human review queue with a short retention and access control is added later. That queue is outside logs, Mongo telemetry, and Redis.
- Do not send the subject’s life-story sentences through the gate. Fixed probes keep the transcript out of logs and keep the test comparable across voices.
- Calibrate 0.40 cosine and the WER cuts on at least 20 same-speaker human re-recordings and 20 different-speaker pairs from the product microphone, plus 10 deliberate bad clones (television in the reference, whispered reference, wrong language). Until that pilot, ship the gates as warn-only for cosine above 0.25, and as hard fails for syllable error rate above 0.10 and for the regression line. The regression line is already known to be a real miss.

### Gaps
- Whether `s2.1-pro-free` is still $0 on 1 December 2026 is unresolved. The blog end date has passed. The pricing table still says $0.00.
- Fish fair-use rate limits, beyond concurrency of 5 on pay-as-you-go, were not quantified.
- ElevenLabs TTS and Scribe public prices were not fetched.
- No human MOS for these draft probes exists. They have not been spoken by a Vietnamese reviewer.
- ECAPA on Vietnamese clones has no measured false-accept rate in this research.

## Browser and server audio format pipeline

### Takeaway
Record or transcode to 16 kHz mono 16-bit PCM WAV before the file touches a Vercel function. Two minutes of that WAV is about 3.8 MB and fits the default 4.5 MB body. A 48 kHz WAV of the same length does not. Validate the RIFF header on the server with `wavefile` before any metric runs. Prefer an AudioWorklet PCM capture so Safari and Chrome do not depend on decoding WebM.

### Cited Findings
- `audiobuffer-to-wav` 1.0.0, MIT, last published 13 June 2022. It encodes a Web Audio `AudioBuffer` to 16-bit PCM WAV (format 1) or 32-bit float. The documented path is `decodeAudioData` on an encoded file, then `toWav`. Weekly downloads were listed at about 62,000. The package is small and stable, and it has not been updated in four years. — [npm audiobuffer-to-wav](https://www.npmjs.com/package/audiobuffer-to-wav)
- `wavefile` 11.0.0, MIT, last published 24 May 2022, zero dependencies, browser and Node, files up to 2 GB. It reads a buffer, exposes container and format fields, changes bit depth and sample rate, and writes a new WAV. Weekly downloads were listed above 500,000. Use it on the server to accept or reject a header. — [npm wavefile](https://www.npmjs.com/package/wavefile)
- Vercel request body default is 4.5 MB. Over that, the platform returns 413 `FUNCTION_PAYLOAD_TOO_LARGE`. A 20 MiB beta exists for the Node runtime only, and only with fluid compute, 4 GB memory, and an environment flag. The documented bypass for large media is a client upload straight to blob storage, then a function that reads the blob. Response bodies are also 4.5 MB unless streamed. — [Vercel Functions limits](https://vercel.com/docs/functions/limitations); [body-size guide](https://vercel.com/kb/guide/how-to-bypass-vercel-body-size-limit-serverless-functions); [Blob server upload](https://vercel.com/docs/vercel-blob/server-upload)
- Fish accepts WAV, MP3, M4A, and Opus. ElevenLabs asks uploaders for MP3 at 192 kbps and warns that WAV can fail their uploader. The product can keep PCM for the gate and transcode only the bytes it forwards to a vendor. — [Fish voice cloning](https://docs.fish.audio/features/voice-cloning); [ElevenLabs accepted files](https://elevenlabs.io/docs/help-center/product/voices/voice-cloning/what-files-do-you-accept-for-voice-cloning)
- PCM size follows from the format. 16-bit mono is 2 bytes per sample. At 16 kHz that is 32,000 bytes per second, so 120 seconds is 3,840,000 bytes plus a 44-byte header, about 3.84 MB. At 48 kHz, 120 seconds is about 11.5 MB. The 4.5 MB default body holds roughly 140 seconds at 16 kHz mono 16-bit, and roughly 46 seconds at 48 kHz mono 16-bit.

### Inferences
- Browser path that does not trust the codec:
  1. Capture with an AudioWorklet that posts Float32 blocks, or record with `MediaRecorder` only as a fallback.
  2. If the fallback is a compressed blob, decode with `AudioContext.decodeAudioData`. Choose the `MediaRecorder` MIME type with `isTypeSupported`. Chrome typically offers `audio/webm;codecs=opus`. Safari typically offers an MP4 or AAC type. Do not hard-code WebM. This browser split was not re-tested on a device in this research. Confirm it.
  3. Resample to 16 kHz mono with `OfflineAudioContext` at `sampleRate: 16000`, one channel, by playing the decoded buffer into it. That is band-limited resampling inside the browser, which is the right place to do it.
  4. Encode 16-bit PCM WAV with `audiobuffer-to-wav`, or with a 44-byte RIFF writer. Set the channel count to 1 and the sample rate to 16000.
  5. Reject in the browser before upload if speech time is under 10 s, if the peak is full scale, or if RMS is under about −35 dBFS. The server repeats every check.
- Server path:
  1. Parse with `wavefile`. Require container RIFF/WAVE, audio format 1, 16-bit, one channel, sample rate 16000 (or accept 24000/44100/48000 and resample in a separate tested routine). Check `blockAlign = channels * bits/8` and that the data chunk length matches the byte length.
  2. Reject format 3 (float), μ-law, ADPCM, and a truncated data chunk.
  3. Run the input gate from the first section.
  4. Forward to Fish only after the gate passes. If Fish is sent a WAV larger than their own request limit, transcode to Opus or MP3 at that boundary. Their docs accept those formats. The exact Fish upload size limit was not fetched.
- Do not post a 48 kHz archive through the function body. If the product must keep a 48 kHz master, upload that master from the browser to blob storage and let the function pull it. The QA function can still receive the 16 kHz WAV directly.
- Header-only validation is not a quality gate. A valid WAV can be silence, clipping, or two speakers. Validation is the first reject, then the metrics.

### Gaps
- MDN pages for `decodeAudioData`, `OfflineAudioContext`, `AudioWorklet`, and `MediaRecorder` were not re-fetched. The pipeline above uses those APIs by their standard roles. Confirm current Safari decode support for WebM/Opus on a device before relying on the MediaRecorder fallback.
- `audiobuffer-to-wav` and `wavefile` have not had a release since 2022. They are widely downloaded and MIT, but they are not actively maintained. A 50-line RIFF writer is a reasonable replacement if a dependency audit forbids stale packages.
- Fish’s maximum upload size, and ElevenLabs’s maximum upload size, were not fetched.
- Behaviour of `decodeAudioData` on Safari for `audio/webm;codecs=opus` was not tested here.
