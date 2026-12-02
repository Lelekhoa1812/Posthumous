# Voice cloning state of the art for archival-voice reproduction (English and Vietnamese)

Research date: 2026-12-02. Scope: 2025–2026 results unless marked otherwise. Figures are as reported by the cited source; most are self-reported by vendors or model authors and have not been independently replicated. Where a figure came from a search-result snippet rather than the full paper, that is noted. Tool budget was exceeded in places; several gaps remain (see the Gaps bullets and the closing list).

## Key question 1: Which commercial APIs support Vietnamese, and how well?

### Takeaway
Vietnamese is listed by most major vendors, but the only independent-looking head-to-head data (Fish Audio's S2 report, which is vendor-authored) shows a wide spread: MiniMax and Fish S2 perform well on Vietnamese WER and speaker similarity, while ElevenLabs and Fish S1 show very high WER. No commercial vendor publishes Vietnamese tone-accuracy metrics. Treat every vendor's Vietnamese claim as unverified until tested on AXION's own reference clips.

### Cited Findings
- Fish Audio S2 technical report, MiniMax Multilingual Testset, Vietnamese row (WER % ↓ | SIM ↑; columns MiniMax | ElevenLabs | Fish S2 | Fish S1): WER 0.880 | 73.415 | 7.410 | 78.130; SIM 0.743 | 0.369 | 0.740 | 0.664 — [arXiv 2603.08823](https://arxiv.org/html/2603.08823v2). The paper states it covers 24 languages from this testset; Vietnamese is in this testset only, not in CV3-Eval or the long-audio benchmark, and the paper does not discuss Vietnamese specifically.
- Same report, across the 24-language set, says S2 "achieves the lowest WER in 11 out of 24 languages and the highest SIM in 17 out of 24" — [arXiv 2603.08823](https://arxiv.org/html/2603.08823v2). The paper also says MiniMax-Speech and ElevenLabs keep an edge in some low-resource languages.
- The SIM metric for the multilingual tables is not named in the paper extract (higher is better). Fish's Seed-TTS-Eval SIM numbers use a different (pyannote/WeSpeaker-based) distance — see key question 2 and [Fish S1 model card mirror](https://huggingface.co/cocktailpeanut/oa).
- ElevenLabs Professional Voice Clone (PVC) language support is documented inconsistently. An older help page lists PVC as supporting all languages of Flash v2.5 and Turbo v2.5, with Vietnamese among them — [ElevenLabs PVC language FAQ](https://elevenlabs.io/docs/help-center/product/voice-customization/voice-cloning/what-languages-are-supported-with-professional-voice-cloning-pvc). A newer page says PVC supports all languages of the Eleven v4 family (90+), without naming Vietnamese in the returned text — [ElevenLabs PVC language FAQ (current)](https://elevenlabs.io/docs/help-center/product/voices/voice-cloning/what-languages-are-supported-with-professional-voice-cloning-pvc.md). Flash v2.5 is listed with 32 languages including Vietnamese — [ElevenLabs voices page](https://elevenlabs.io/docs/capabilities/voices). No source found confirming Vietnamese PVC for Eleven v3.
- Google Chirp 3: HD: US$30 per million characters; instant custom voice US$60 per million characters, not free-tier eligible, per the English pricing page — [Google Cloud TTS pricing](https://cloud.google.com/text-to-speech/pricing). A Korean-language version of the same page shows US$4 per million for Chirp 3: HD; this conflicts and must be checked against the live price list. Vietnamese appears in a partial Chirp 3: HD language list — [Chirp 3: HD voices](https://docs.cloud.google.com/text-to-speech/docs/chirp3-hd?hl=fi). The instant-custom-voice language list was not found.
- Microsoft Azure personal voice: covers more than 90 languages across 100+ locales per Microsoft's overview; the per-locale list was not retrieved, so Vietnamese (vi-VN) personal voice support is unconfirmed. Personal voice is gated: Limited Access, registration and approved use cases only — [Azure personal voice overview](https://learn.microsoft.com/azure/ai-services/speech-service/personal-voice-overview). Standard neural vi-VN voices exist, but they are not cloned voices — [Azure language support](https://learn.microsoft.com/azure/ai-services/speech-service/language-support).
- Cartesia Sonic: Vietnamese (`vi`) appears in the Sonic 3.5 docs language table per a search snippet — [Cartesia Sonic 3.5 docs](https://docs.cartesia.ai/build-with-cartesia/tts-models/sonic-3-5.md). Language count is given as 42 by third parties and 44 by Cartesia. Latency is cited at roughly 90 ms model and 190 ms end-to-end, with a Vapi benchmark median of 166 ms including network — [Layercode/Vapi summaries via search, not primary]. Cloning requirements conflict: 3–10 s instant, under a minute on Cartesia's page, and 15–30 minutes for professional cloning — [Cartesia pricing page](https://cartesia.ai/pricing). The current docs list Sonic-3.6, so older articles are out of date.
- Fish Audio S1 Seed-TTS-Eval (vendor-reported, English/Chinese only): WER test-en 1.07, test-zh 0.54, zh-hard 17.00 — [Fish S2 report, Table](https://arxiv.org/html/2603.08823v2). Fish S2 on the same: test-en 0.99, test-zh 0.54, zh-hard 5.99.
- MiniMax Speech-02 (Seed-TTS-Eval WER from the Fish S2 report): test-en 1.90, test-zh 0.99 — [arXiv 2603.08823](https://arxiv.org/html/2603.08823v2). MiniMax's own Vietnamese WER (0.880) in the multilingual test above is the best figure in the table.
- OpenAI, PlayHT and Resemble Vietnamese support were not researched. Resemble's August 2026 blog post reportedly says its voice models stay open and free but it will not produce new ones for commercial sale — [Resemble Enhance page](https://resemble.ai/introducing-resemble-enhance); the wording is ambiguous and should be checked.

### Inferences
- MiniMax and Fish S2 are the strongest measured candidates for Vietnamese cloning on the only comparison available, but that comparison is authored by Fish, so it is not neutral. Replicate before relying on it.
- The ElevenLabs Vietnamese WER of 73.4% in the Fish table is inconsistent with ElevenLabs' marketing of Vietnamese support. It may reflect a setting, model choice or text-normalisation issue in the evaluation rather than the product. Do not assume either way without a test.
- Vietnamese PVC availability for ElevenLabs is probable under the older documentation but unverified for the current model family.

### Gaps
- No commercial vendor publishes Vietnamese tone accuracy (six tones) or Northern vs Southern accent scores.
- No independent Vietnamese WER or SIM benchmark found for ElevenLabs, Cartesia, Azure personal voice or Google instant custom voice.
- Exact reference-audio minimums for Google instant custom voice, Azure personal voice and MiniMax were not retrieved.
- Latency and pricing figures come from third-party summaries and conflict; confirm on vendor pricing pages before any costing.

## Key question 2: Speaker similarity, naturalness and benchmark numbers (English and Vietnamese)

### Takeaway
Published SIM figures are not directly comparable across papers: metrics differ (WavLM-large vs ERes2Net vs WeSpeaker/pyannote distance; cosine vs distance), and most numbers are self-reported. The most usable public English reference points are Seed-TTS-Eval WER and SIM from the 2025–2026 papers listed below, and the Fish S2 multilingual table for Vietnamese.

### Cited Findings
- CosyVoice 3 (0.5B), English: WER 1.16, WavLM SIM 0.780 (ERes2Net 0.840); RL-tuned variant WER 0.75 — [CosyVoice 3 arXiv](https://arxiv.org/html/2505.17589v2) (figures from search-result snippet, not verified against the full table).
- CosyVoice 3-1.5B on CV3-Eval, WER per language (DiffRO variant, from Fish S2 report): zh 3.01, en 3.71, ja 5.27, ko 4.01, de 3.93, es 3.26, fr 8.09, it 2.72, ru 4.11, hard-zh 9.06, hard-en 7.56 — [arXiv 2603.08823](https://arxiv.org/html/2603.08823v2). CV3-Eval covers 9 languages (zh, en, ja, ko, de, es, fr, it, ru). **Vietnamese is not in CV3-Eval.** The CosyVoice 3 training-language list was not extracted; its PDF text could not be read by the fetch tool.
- Seed-TTS-Eval WER (Fish S2 report): Fish S2 test-zh 0.54, test-en 0.99, zh-hard 5.99; Fish S1 1.07 test-en; CosyVoice 3-1.5B 1.12 / 2.21 / 5.83; Qwen3-TTS 0.77 / 1.24; MiniMax Speech-02 0.99 / 1.90; Seed-TTS 1.12 / 2.25 / 7.59 — [arXiv 2603.08823](https://arxiv.org/html/2603.08823v2). Seed-TTS SIM on test-en is reported at 0.762 and test-zh at 0.796 in one search-result table; the primary source was not retrieved, so treat these as unverified.
- Long-audio benchmark (Fish S2 report): English WER / SIM-Mean (WavLM-large, 3-second chunks) / SIM-Std: Fish S2 4.38 / 0.523 / 0.0761; Fish S1 6.26 / 0.436 / 0.108; Qwen3-TTS 7.69 / 0.390 / 0.0737; VibeVoice 28.0 / 0.530 / 0.0572. Chinese CER / SIM-Mean: Fish S2 5.95 / 0.557; VibeVoice 26.2 / 0.609 — [arXiv 2603.08823](https://arxiv.org/html/2603.08823v2). Note VibeVoice's very high long-form WER despite high SIM-Mean.
- Fish OpenAudio S1 model card (Seed-TTS-Eval English, vendor-scored): WER 0.008, CER 0.004 (transcribed with gpt-4o-transcribe); S1-mini WER 0.011. Speaker "distance" (WeSpeaker ResNet34): S1 0.332, S1-mini 0.380 — the direction and scale are not defined in the card; check before comparing — [Hugging Face model card](https://huggingface.co/cocktailpeanut/oa), [Fish S1 blog](https://fish.audio/blog/introducing-s1/). Fish says S1 ranked first on the HF TTS-Arena-V2 for naturalness, intelligibility and similarity; this is a company claim.
- GLM-TTS (arXiv 2512.14291, self-reported, from search snippet): SIM 76.1 test-zh vs 67.2 test-en — [GLM-TTS report](https://arxiv.org/pdf/2512.14291).
- FireRedTTS3-Base (arXiv 2608.17492): self-reported best SIM on test-zh and test-en in its own table — [FireRedTTS3](https://arxiv.org/pdf/2608.17492).
- PilotTTS (arXiv 2605.27258): self-reported SIM 0.862 test-zh, 0.815 test-en; baselines not consistent across tables — [PilotTTS](https://arxiv.org/pdf/2605.27258).
- Vietnamese SIM and WER, MiniMax Multilingual Testset (Fish S2 report): see key question 1. MiniMax 0.743 SIM; Fish S2 0.740; Fish S1 0.664; ElevenLabs 0.369.
- Seed-TTS-Eval SIM metric: the official repo computes cosine similarity with WavLM-large fine-tuned for speaker verification — [seed-tts-eval (BytedanceSpeech)](https://github.com/BytedanceSpeech/seed-tts-eval). Other papers use ECAPA-TDNN SIM-o, so SIM-o values are not comparable across papers.
- Naturalness/CMOS/UTMOS: no 2025–2026 UTMOS or CMOS figures for Vietnamese were retrieved. Arena rankings (TTS Arena, Artificial Analysis speech arena) were not checked.

### Inferences
- Fish S2 and MiniMax appear to lead on multilingual SIM across the 24-language testset, including Vietnamese, but the scale of differences (0.74 vs 0.66 for Vietnamese) is small enough that SIM alone should not decide a vendor.
- SIM measured with a general speaker-verification model does not measure whether the voice matches the real archival person of 1960s–1990s band-limited audio. Expect scores to be lower on degraded references and to need a reference-matched evaluation.

### Gaps
- No Vietnamese SIM or WER published for CosyVoice 3, IndexTTS-2, Spark-TTS, MaskGCT, Llasa, Zonos, Higgs Audio, Chatterbox or MiniMax technical report (not retrieved within the budget).
- No Vietnamese UTMOS, CMOS or naturalness data from independent evaluators.
- Seed-TTS-Eval SIM for the 2025–2026 models was not extracted from primary tables.

## Key question 3: Open models and Vietnamese fine-tunes; tone accuracy

### Takeaway
Open Vietnamese options exist (community F5-TTS fine-tunes, VieNeu-TTS v3 Turbo, ZeroTTS, a PhoAudiobook-trained XTTS-v2 result), but licences are often non-commercial and no published study measures tone accuracy for any of them. The 100h F5-TTS Vietnamese fine-tune is gated and CC-BY-NC-SA-4.0.

### Cited Findings
- F5-TTS-Vietnamese-100h (hynt): gated on Hugging Face; licence CC-BY-NC-SA-4.0 (non-commercial) per the model page — [hynt/F5-TTS-Vietnamese-100h](https://huggingface.co/hynt/F5-TTS-Vietnamese-100h). A community project is at [nguyenthienhy/F5-TTS-Vietnamese](https://github.com/nguyenthienhy/F5-TTS-Vietnamese). A community note says about 100 h is generally sufficient for a specific voice, with more data recommended for broader speaker coverage (community claim, not verified).
- VieNeu-TTS v3 Turbo (ngoctham): 48 kHz output, 20 preset voices across North, Central and South regions, instant cloning from roughly 3–8 s of reference, real-time streaming — [Hugging Face model card](https://huggingface.co/ngoctham/VieNeu-TTS-v3-Turbo), [PyPI vieneu](https://pypi.org/project/vieneu/1.2.5/). Licence: the 0.3B model is CC BY-NC 4.0 (commercial use requires authorisation); the 0.5B model is listed as Apache 2.0. Release notes claim improved pronunciation stability but give no tone metrics. All claims are self-reported.
- ZeroTTS (Vietnamese zero-shot, arXiv 2506.01322): two Hugging Face cards report different WER figures for the same ZeroBench-TTS test set (1.03% and 0.160), and disagree on whether voice cloning is available. The benchmark is CC-BY-NC-4.0 because it redistributes VIVOS, viVoice, PhoAudiobook and Emilia audio — [arXiv 2506.01322](https://arxiv.org/abs/2506.01322v1), [ACL 2025 short 81](https://aclanthology.org/2025.acl-short.81). Conflicting figures must not be combined.
- PhoAudiobook (ACL 2025 short 81): 941 hours of Vietnamese speech; VALL-E, VoiceCraft and XTTS-v2 were tested, and XTTS-v2 trained on PhoAudiobook beat the version trained on the older dataset. Tone-level scores were not in the snippets — [ACL Anthology 2025.acl-short.81](https://aclanthology.org/2025.acl-short.81).
- Multi-dialect Vietnamese TTS report (vybuin): the three regional dialects differ in consonants, vowels and tonal contours; the report uses WER and MOS, and notes WER is only an indirect proxy for tone correctness — [Viet TTS Final Report](https://vybuin.github.io/viet_tts_project/files/Viet_TTS_Final_Report.pdf).
- VLSP 2025 system (2025.vlsp-1.14): used vPhon to convert Vietnamese text into IPA with explicit tone marking, a route to make tone explicit in the input — [VLSP 2025 paper](https://preview.aclanthology.org/vol-to-evt/2025.vlsp-1.14.pdf).
- MixiSpeech (arXiv 2610.25394): one-step Vietnamese TTS via state distillation; no cloning or tone results retrieved — [arXiv 2610.25394](https://arxiv.org/pdf/2610.25394).
- Fish S2 report: states nothing on tone or pitch for any tonal language (Cantonese, Chinese, Thai, Vietnamese); only WER and SIM are reported — [arXiv 2603.08823](https://arxiv.org/html/2603.08823v2).
- CosyVoice 3 technical report: no Vietnamese results in its CV3-Eval set (see key question 2).

### Inferences
- Tone accuracy for Vietnamese is unmeasured in the public literature found. Any AXION decision needs an in-house tone test: for example, F0 contour correlation against native-speaker references by tone class, and a tone-classifier or ASR-with-tone check across Northern and Southern reference clips.
- Non-commercial licences (F5-TTS-Vietnamese-100h, VieNeu 0.3B, the ZeroBench data) rule these out for any commercial use without a licence check. The Posthumous project context (AGENTS.md) also requires ADR 0007 controls for synthetic voice, so the licence question is decisive.

### Gaps
- No tone-accuracy metric for any open Vietnamese model.
- No independent comparison of VieNeu-TTS vs F5-TTS-Vietnamese vs XTTS-v2 for cloning similarity.
- Open models not researched within budget: viXTTS, CosyVoice 2/3 Vietnamese fine-tunes, IndexTTS-2, Spark-TTS, MaskGCT, Llasa, Zonos, Higgs Audio, VibeVoice (only long-form numbers above), Chatterbox.

## Key question 4: Techniques that raise likeness from archival audio

### Takeaway
Pre-enhancing reference audio improves perceived quality but, in the 2026 study found, can reduce speaker similarity, and the effect depends on the TTS architecture. Training for noise robustness, plus choosing matched, clean-enough reference segments, appears more reliable than blanket enhancement. No 2025–2026 study measured Resemble Enhance, VoiceFixer or AudioSR for speaker similarity against an archival voice.

### Cited Findings
- BSC WildSpoof 2026 TTS track (paper matched by search; identity to verify, appears to be arXiv 2602.05770): enhancing the reference prompt raised quality in both models tested (StyleTTS2 and F5-TTS) but reduced speaker similarity. The authors attribute this to how each model uses the reference audio, and call for adaptive enhancement that balances quality and speaker identity — [arXiv 2602.05770](https://arxiv.org/html/2602.05770v1). Reference length and quality were also found to be key to benchmark performance.
- arXiv 2406.05699 (2024, older): applying speech enhancement to the audio prompt is the naive approach; a noise-robust training approach gave better intelligibility, speaker similarity and quality than applying enhancement to the prompt — [arXiv 2406.05699](https://arxiv.org/html/2406.05699v1).
- Neural voice cloning with a few low-quality samples (arXiv 2006.06940, 2020, older): cloning from low-quality reference audio without enhancement gave hard-to-understand speech; stronger noise suppression, even with some distortion, brought quality close to clean-sample cloning. The paper reports quality, not a speaker-similarity score, and does not test Resemble Enhance — [arXiv 2006.06940](https://arxiv.org/pdf/2006.06940).
- Resemble Enhance: a denoiser plus an enhancer that restores distortions and extends bandwidth; models trained on 44.1 kHz speech — [Resemble Enhance (GitHub)](https://www.github.com/resemble-ai/resemble-enhance), [Resemble Enhance (Hugging Face)](https://huggingface.co/ResembleAI/resemble-enhance). Bandwidth extension is a generative step, so it may add timbre that is not in the original voice.
- Fish S2 long-audio results show SIM-Std (stability across 3-second chunks) as a separate axis from SIM-Mean; use both for archival cloning, since a voice can be on average similar but drift across an utterance — [arXiv 2603.08823](https://arxiv.org/html/2603.08823v2).

### Inferences
- Expected practical rule: keep the original reference for the speaker-embedding and prompt path, and use enhancement only to make the reference intelligible enough for the model to parse. Then measure SIM against the original archival recording, not against the enhanced one, so the metric is not inflated by the enhancement step.
- Multiple references and reference-clip selection (matching speaking style, energy and pace to the target content) are likely to matter more than enhancement, but no 2025–2026 result quantifying this was found.
- Fine-tuning versus zero-shot: no published comparison found for archival or 8 kHz material. Given the small amount of archival audio, zero-shot with a strong speaker encoder is the lower-risk starting point; fine-tuning needs enough clean-ish hours to avoid overfitting to the band-limited channel.

### Gaps
- No study measuring Resemble Enhance, VoiceFixer, AudioSR or other bandwidth-extension models on speaker similarity for zero-shot TTS.
- No 2025–2026 study on 8 kHz telephone-band or 1960s–1990s interview audio as TTS reference.
- No published evidence on prosody or emotion transfer from matched-style references for Vietnamese tones.

## Key question 5: Reference audio required, latency, price (summary)

### Takeaway
Zero-shot systems need seconds of reference (3–10 s for Cartesia instant, VieNeu 3–8 s, Google instant custom voice unconfirmed); professional or fine-tuned voices need minutes (Cartesia professional 15–30 min; F5-TTS Vietnamese fine-tune needs about 100 h of training data per a community note). Commercial prices vary by vendor and version and are not yet reliable for costing.

### Cited Findings
- Google Chirp 3: HD: US$30 per million characters; instant custom voice US$60 per million characters (English pricing page, conflicting Korean page) — [Google Cloud TTS pricing](https://cloud.google.com/text-to-speech/pricing).
- Cartesia: pricing page lists Sonic-3.6; plan examples from third-party summary: Pro US$5/month with 100K credits; Startup US$49/month with 1.25M credits; 1 credit per character per a Vapi source — [Cartesia pricing](https://cartesia.ai/pricing), [eesel summary](https://www.eesel.ai/blog/cartesia-sonic-3-pricing). Treat as unverified.
- VieNeu-TTS: 3–8 s reference for instant cloning, streaming supported — [Hugging Face](https://huggingface.co/ngoctham/VieNeu-TTS-v3-Turbo).
- Azure personal voice: limited access; price and minimum audio not retrieved — [Azure personal voice overview](https://learn.microsoft.com/azure/ai-services/speech-service/personal-voice-overview).

### Gaps
- Minimum reference length and price for ElevenLabs PVC/IVC, Azure personal voice, MiniMax, Fish Audio API, OpenAI, PlayHT and Resemble were not verified.
- Streaming latency for Vietnamese specifically was not measured by any source found.

## Key question 6: Consent and verification rules for cloning a deceased public figure

### Takeaway
Vendor terms focus on consent from the living, identifiable person; for deceased figures, commercial use runs through estate-licensing arrangements (for example, talent agencies representing estates). Some US states impose rights for deceased personalities. Vietnamese law was not researched. Any AXION project must obtain written estate or rights-holder authority and cannot rely on a vendor's terms alone.

### Cited Findings
- ElevenLabs usage policy, per a third-party tracker, prohibits cloning a real, identifiable person's voice without that person's consent and generating false statements in a real person's voice — [ElevenLabs use policy](https://elevenlabs.io/use-policy); tracker summary at [ConductAtlas](https://conductatlas.com/platform/elevenlabs/elevenlabs-usage-policy/voice-cloning-without-consent-prohibition/). The official text for deceased persons was not retrieved.
- ElevenLabs has partnerships with talent and IP agencies that manage deceased celebrities' estates (including CMG Worldwide), i.e. licensed estate voices rather than open cloning — [PYMNTS article](https://www.pymnts.com/?p=4049165). A related commentary notes that this consent covers only one side of the problem.
- US state law: California requires rights-holder consent for digital replicas of deceased personalities in audiovisual works or sound recordings, subject to expressive-use exceptions; New York requires rights-holder consent for specified commercial uses of a deceased New York-domiciled personality's name, voice or likeness — secondary summary from a search result, not the statute text; verify against the statutes — [Vorp Labs topic page](https://vorplabs.com/ai-regulatory-updates/deepfake-laws/voice-likeness-consent).
- Posthumous project rules (AGENTS.md, invariants 4, 6 and 8): synthetic avatar is off (ADR 0005); synthetic voice follows ADR 0007 (terms confirmation recorded, AI label on every playback, no arbitrary-text endpoint); enforce flags server-side. These constrain the design regardless of vendor policy.

### Inferences
- The lawful route for a deceased public figure is most likely estate or rights-holder authorisation plus a documented consent record, which matches the ADR 0007 requirement for recorded terms confirmation.
- Vendor policies may forbid cloning of a non-consenting identifiable person; an estate licence is needed to avoid that prohibition. Confirm each vendor's current terms, since they change.

### Gaps
- Vietnamese law on voice and personality rights for deceased persons (civil code, personal-data and AI rules) was not researched. This needs a Vietnamese-law review.
- Official text of ElevenLabs, Azure, Google and Fish terms on deceased subjects was not retrieved.
- Australian and UK rules (AXION is Australian) were not researched.

## Source conflicts and cautions (for the report writer)
- Fish S2 Vietnamese figures are vendor-authored and compare Fish's own models against others on a testset Fish chose.
- Fish S1 model card WER and "distance" numbers use different scoring from Seed-TTS-Eval SIM; do not put them in one table.
- ElevenLabs Vietnamese PVC support: older docs say yes, newer docs do not name it, and the Fish table implies poor Vietnamese output. Unresolved.
- Google Chirp 3 HD pricing: US$30 vs US$4 per million characters across two localised pages. Unresolved.
- ZeroTTS: WER 1.03% vs 0.160 for the same test set, and conflicting cloning availability. Unresolved.
- Cartesia cloning minimums (3 s, 10 s, under 1 min) and latency (90–190 ms) conflict across third-party sources.
- OpenAudio S1 date: an OpenRouter listing dated 29 July 2026 conflicts with Fish's November 2025 launch; probably a re-listing.

## Priority gaps for the next research pass
1. Primary tables for Vietnamese in the MiniMax Speech technical report and CosyVoice 3 language list.
2. Tone-accuracy evaluation method for Vietnamese TTS (F0 contour, tone classifier), and any published Vietnamese tone scores.
3. Bandwidth-extension and enhancement effect on SIM for F5-TTS, CosyVoice and XTTS-v2 with degraded references.
4. Vietnamese law on voice rights and deceased persons; ElevenLabs, Azure and Google current terms.
5. Current vendor pricing and reference-length requirements (ElevenLabs PVC/IVC, Azure personal voice, MiniMax, Fish API, Cartesia).
6. TTS Arena and Artificial Analysis speech arena rankings for Vietnamese (none checked).
