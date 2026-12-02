# Evaluating Voice and Persona Likeness for Cloned Speech (English and Vietnamese)

Scope: an automated, CI-style gate that checks whether a cloned voice sounds like a specific real person, in English and Vietnamese, plus persona likeness of generated text. Research date: December 2026. Sources were searched and, where noted, fetched. Items marked "unverified" came from search snippets only and need checking against the primary source before they are used as thresholds.

## 1. Speaker verification similarity

### Takeaway
Embedding cosine similarity is the only automatable likeness signal with published use, but no source publishes a calibrated "same person" threshold for cloned speech. The usable standard is Seed-TTS-eval's SIM-o setup (WavLM-large fine-tuned for speaker verification, cosine similarity). For a production gate, calibrate per model and per speaker using the subject's own held-out genuine recordings. Do not reuse one global cut-off across models, because cosine scales are not comparable between embedding models.

### Cited Findings
- Seed-TTS-eval defines SIM as cosine similarity between speaker embeddings of each generated clip and its reference, using `wavlm_large_finetune.pth` ("WavLM-large fine-tuned on the speaker verification task"). Test sets: 1,000 Common Voice samples and 2,000 DiDiSpeech-2 samples. WER is computed with Whisper-large-v3 (English) and Paraformer-zh (Mandarin). No threshold, scale or ground-truth SIM values are given on the README. Test data and script licence are not stated. Seed-TTS model weights are not released; only the test set and scoring scripts are public. — [Seed-TTS-eval README](https://raw.githubusercontent.com/BytedanceSpeech/seed-tts-eval/main/README.md); [GitHub repo](https://github.com/BytedanceSpeech/seed-tts-eval)
- Secondary papers report Seed-TTS-eval ground-truth SIM-o of about 0.73 (en) and 0.75 (zh), and a Seed-TTS zh SIM of 0.796 (0–1 scale). The search snippets conflicted on the sample counts and WER figures, so treat these numbers as unverified. — [WavTTS arXiv 2606.03455](https://arxiv.org/pdf/2606.03455); [GLM-TTS arXiv 2512.14291](https://arxiv.org/pdf/2512.14291) (both via search snippets; not fetched)
- ClonEval uses **WavLM-base-plus-sv** (`microsoft/wavlm-base-plus-sv`), not WavLM-large. Average cosine similarity between reference and generated audio, LibriSpeech test-clean: OuteTTS 0.88, SpeechT5 0.91, VALL-E X 0.90, WhisperSpeech 0.90, XTTS-v2 0.89. Averaged over emotional datasets (CREMA-D, RAVDESS, SAVEE, TESS): 0.74 to 0.84 by model, with the lowest single cell at 0.54 (OuteTTS, SAVEE). The paper says "in most cases the cosine similarity value exceeded 0.7" but does not define 0.7 as a threshold, and the text overstates the results because two cells sit below 0.7. No reference-vs-reference (human) baseline and no calibration are reported. The authors state that neural-only evaluation "can introduce bias or misalignment with human perception" and plan to add human evaluation. — [ClonEval arXiv 2504.20581v3](https://arxiv.org/html/2504.20581v3); [code](https://github.com/amu-cai/cloneval); [leaderboard](https://huggingface.co/spaces/amu-cai/Open_Voice_Cloning_Leaderboard)
- TTSDS2 (ICLR 2026) benchmarks 20 systems against averaged MOS, CMOS and SMOS as "gold" human ratings, using Spearman correlation on system rankings. Speaker-similarity metrics rank second overall, averaging about 0.6 Spearman for RawNet3 and X-vector similarity; all other individual metrics average below 0.3. The authors note that correlation with subjective ratings drops out of domain. — [TTSDS2 arXiv 2506.19441](https://arxiv.org/pdf/2506.19441); [ICLR 2026 page](https://iclr.cc/virtual/2026/oral/10006909)
- Utterance-level speaker-embedding similarity has been reported to correlate with MUSHRA similarity ratings at Pearson about 0.78 to 0.79 (Kamil et al. 2022; SVSNet on VCC2020). These are in-domain, older results cited through a search summary. — [Automatic Evaluation of Speaker Similarity arXiv 2207.00344](https://arxiv.org/pdf/2207.00344) (background; not verified for the exact numbers)
- ECAPA-TDNN: SpeechBrain `speechbrain/spkrec-ecapa-voxceleb`, trained on VoxCeleb1+2, licence Apache-2.0 per the model card. The card table from an earlier revision gives EER 0.80% on cleaned VoxCeleb1 test; the current figure was not confirmed on the live card. — [HF model card](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb)
- ECAPA ONNX: a third-party re-export of the SpeechBrain ECAPA-TDNN weights, no retraining, Apache-2.0, with SHA-256 checksum — [astrolabos/ecapa-tdnn](https://huggingface.co/astrolabos/ecapa-tdnn). A Rust ONNX loader expects float32 input `[batch, time, 80 mel]` with log-mel features computed outside the model and returns `[batch, embedding_dim]`, L2-normalised — [polyvoice ecapa.rs](https://docs.rs/crate/polyvoice/0.2.0/source/src/ecapa.rs).
- TitaNet-Large (NVIDIA): licence CC-BY-4.0 per the NVIDIA card; 16 kHz mono input. The Riva `diarizer_titanet_small` variant is governed by the Riva licence, so do not assume the licence carries over between variants. Community ONNX builds are 192-dimensional. — [NVIDIA card](https://huggingface.co/nvidia/speakerverification_en_titanet_large); [NGC diarizer_titanet_small](https://catalog.ngc.nvidia.com/orgs/nvidia/riva/models/diarizer_titanet_small/-); [community ONNX](https://huggingface.co/ooobo/titanet-large-onnx-int8)
- 3D-Speaker (CAM++, ERes2Net): upstream repo Apache-2.0; official pretrained weights are published on ModelScope, not Hugging Face. Hugging Face copies are third-party redistributions. — [modelscope/3D-Speaker](https://github.com/modelscope/3D-Speaker); [alibaba-damo-academy/3D-Speaker](https://github.com/alibaba-damo-academy/3D-Speaker)
- WavLM checkpoints: the `microsoft/wavlm-base-plus-sv` card does not name a licence; it links to the UniSpeech repository LICENSE file. The MIT claim was not confirmed from that file. — [HF card](https://huggingface.co/microsoft/wavlm-base-plus-sv)
- WavLM and ERes2Net can produce different system rankings, so report which model was used (secondary note from search snippet on Seed-TTS-eval literature; unverified).

### Inferences
- The SIM-o (WavLM-large-SV) and ClonEval (WavLM-base-plus-SV) numbers are not interchangeable. Name the checkpoint in every gate report.
- Published cosine values for cloned speech cluster at roughly 0.5 to 0.9 depending on model, dataset and whether the audio is clean. A fixed cut-off borrowed from the literature will mis-classify. Calibration per model is required.
- A workable calibration design, which is this note's proposal and not a published standard:
  1. Collect at least 3 to 5 minutes of held-out genuine audio per subject, split into clips of 3 to 10 s, from sessions not used for cloning.
  2. Genuine-genuine (GG) distribution: pairwise cosine between held-out clips of the same subject. Impostor distribution: the same subject's clips against a pool of other speakers, matched for language, gender and recording condition.
  3. Gate rule: a clone passes if its mean cosine to the reference set is at or above the GG 5th percentile for that subject and model, and its equal error rate point against impostors is reported as a secondary check. Report the value as a percentile of the GG distribution, not as an absolute score.
  4. Also report the subject's own GG median as a ceiling, so a clone is not judged against a higher bar than the real speaker achieves.
- Cross-model robustness: run at least two embedding models (for example WavLM-large-SV and ECAPA or ERes2Net) and require agreement, because single-model results are fragile.
- Band-limited or telephone audio: not researched. Calibrate separately for each channel condition (see Gaps).
- Licence summary for embedding models (verify before commercial use): ECAPA (SpeechBrain): Apache-2.0 (model card). 3D-Speaker: Apache-2.0 upstream; weights via ModelScope. TitaNet-Large: CC-BY-4.0 (attribution required). WavLM: unconfirmed; check UniSpeech LICENSE. Seed-TTS-eval scripts and data: licence not stated.

### Gaps
- No source found that publishes a same-person threshold for cloned speech in English or Vietnamese.
- No source found on Vietnamese speaker-similarity calibration; the Vietnamese results all use English-trained or multilingual models, and the effect of Vietnamese on the embedding has not been measured here.
- The exact current EER and licence of the official SpeechBrain ECAPA card were not re-checked live.

## 2. Vietnamese tone accuracy

### Takeaway
Tone errors can be measured in two ways: an F0 contour classifier on the cloned audio (aligned to each syllable), and an ASR tone-marked transcript CER on the cloned audio. No published study reports a tone error rate for a Vietnamese voice-cloning or TTS system measured this way. The ASR route is weakened by reports that Vietnamese ASR is largely insensitive to tone, so the F0 route should be the primary gate and ASR a secondary check.

### Cited Findings
- Vietnamese tone recognition from F0 features: Schweitzer and Vu (Interspeech 2016) showed that adding harmonicity and PaIntE contour parameters improved tone recognition by about 1% and 4%, holding across gender but dropping sharply across dialects. PaIntE was originally a synthesis model. — [ISCA Interspeech 2016](https://www.isca-archive.org/interspeech_2016/schweitzer16_interspeech.html)
- A 2025 SSL study reports that Vietnamese tone classification needs longer temporal windows (about 180 ms versus about 100 ms for Burmese and Thai), and that failing to model tone degrades both recognition and synthesis. — [How Far Do SSL Speech Models Listen for Tone? arXiv 2511.12285](https://arxiv.org/html/2511.12285v2) (via search snippet)
- ACL SIGTYP 2025 (pitch-flattening study): removing F0 causes contour tones to collapse toward level tones, which shows reliance on pitch cues. — [ACL SIGTYP 2025.sigtyp-1.11](https://preview.aclanthology.org/landing_page/2025.sigtyp-1.11.pdf) (via search snippet)
- PhoWhisper: a Whisper fine-tune on an 844-hour Vietnamese dataset. Reported WER for PhoWhisper-large is 4.67% on VIVOS and 13.75% on VLSP Task-1. — [PhoWhisper arXiv 2406.02555](https://arxiv.org/pdf/2406.02555); [vinai/PhoWhisper-base](https://huggingface.co/vinai/PhoWhisper-base)
- A 2026 PiDA paper (unverified date, flagged by the search tool) reports PhoWhisper substitution errors as mostly vowel (566) and consonant (447) confusions, with tonal confusions at 175. It reports PhoWhisper-large at 8.62% WER on the FLEURS train set. Tone-specific error rate is therefore a minority of substitutions, but this is a count, not a tone error rate. — [PiDA arXiv 2606.12911](https://arxiv.org/pdf/2606.12911) (via search snippet; not fetched)
- TSPC (Vietnamese-English code-switching) argues that tone-insensitive ASR fails to separate phonetically similar lexical items, and reports PhoWhisper-base WER of 19.9% or 20.8% depending on version. — [TSPC arXiv 2509.05983](https://arxiv.org/html/2509.05983v1) (via search snippet)
- Vietnamese zero-shot TTS benchmark (ACL 2025, Vu, Nguyen and Nguyen): compares VALL-E, VoiceCraft and XTTS-v2 and introduces PhoAudiobook (941 hours). The excerpts retrieved did not show tone-specific or speaker-similarity numbers. — [ACL 2025 short 81](https://aclanthology.org/2025.acl-short.81) (via search snippet)
- VLSP 2025 voice conversion (F5-TTS with tone-marked IPA phonemes): MOS 3.53 and SMOS 3.66. These are subjective scores for a different system, with no tone error rate. — [VLSP 2025 paper](https://preview.aclanthology.org/vol-to-evt/2025.vlsp-1.14.pdf) (via search snippet)
- Cross-Lingual F5-TTS 2 (arXiv 2609.15184): Vietnamese row reports about 3.46% WER, SIM-o about 0.503 and UTMOS about 4.15; the column mapping in the extracted text is garbled, so confirm against the PDF. — [arXiv 2609.15184](https://arxiv.org/pdf/2609.15184)
- Forensic work on Vietnamese tonal F0 trajectories (Carne and Ishihara, ICPhS 2019) found monosyllable F0 features performed relatively poorly unless combined with other features. — [ICPhS 2019](https://assta.org/proceedings/ICPhS2019Microsite/pdf/full-paper_231.pdf)
- Public Vietnamese ASR: PhoWhisper (Hugging Face, VinAI) is the standard open model; licence was not checked on the card for this note.

### Inferences
- Proposed tone-error method (this note's design, not a published standard):
  1. Forced-align each syllable in the reference and cloned audio (the cloned audio should be aligned against the transcript of the same text; use a Vietnamese-capable aligner).
  2. Extract F0 (pYIN or RMVPE, with octave-error correction) for each syllable, normalised per speaker by median and semitone scaling.
  3. Classify each syllable's tone with a small classifier trained on the subject's own real speech, or a 6-tone classifier trained on a public Vietnamese corpus. Report tone accuracy against the transcript's diacritics.
  4. Report tone error rate (TER) as the share of syllables whose predicted tone differs from the written tone, and the Gaussian-mean F0 contour distance for non-matching tones.
- Secondary check: ASR with PhoWhisper on the cloned output, reporting syllable CER with tone marks retained, and a version with tone marks stripped. The difference shows how much error is tone-specific.
- Because published tone-error baselines do not exist, a gate threshold must be set from the subject's own real recordings: run the same TER procedure on held-out genuine speech, and require the clone to be within a stated margin of the genuine TER (for example, no worse than the genuine TER plus a set number of percentage points). The margin itself is a judgement and should be set with reviewers.
- Band-limited audio and noise reduce F0 accuracy, so run the F0 step after the same denoising on both reference and clone.

### Gaps
- No published tone error rate for any Vietnamese TTS or voice-cloning system was found.
- No published F0 contour classifier benchmark on synthetic Vietnamese speech was found.
- PhoWhisper tone-specific CER was not found; the PiDA figure is unverified and is a count of confusion types, not a rate.

## 3. Naturalness proxies

### Takeaway
UTMOS/UTMOSv2 is the most consistently good reference-free naturalness predictor in the 2025 sources retrieved, and UTMOSv2 has an MIT licence. DNSMOS and NISQA correlate unevenly with human MOS across domains, so they should not be used as primary gates for cloned speech without local validation. Vietnamese applicability of all of these is untested in the sources found.

### Cited Findings
- UTMOSv2 (UTokyo SaruLab, Baba et al. 2024; VoiceMOS 2024 Track 1): reference-free, combines SSL features with spectrogram features via EfficientNetV2. Designed for single utterances from a single speaker. In one conversational study it scored chatty speech lower than human raters. Code under MIT according to Hugging Face and third-party indexes; the LICENSE file itself was not opened. — [arXiv 2409.09305](https://arxiv.org/abs/2409.09305); [HF sarulab-speech/UTMOSv2](https://huggingface.co/sarulab-speech/UTMOSv2); [arXiv 2506.19441v2](https://arxiv.org/pdf/2506.19441v2) (conversational note via search snippet)
- The sarulab UTMOS (v1) Python package `utmos` 1.1.9 is listed as MIT on PyPI. It is a different package from UTMOSv2. — [PyPI utmos](https://pypi.org/project/utmos/1.1.9/)
- TTSDS2 (2025/2026): DNSMOS performed reasonably on noisy data but weakly on wild and kids sets. NISQA correlations were near zero or negative in several conditions. Only SQUIM MOS performed well on average among MOS predictors. — [TTSDS2 arXiv 2506.19441](https://arxiv.org/pdf/2506.19441)
- Neural codec evaluation (arXiv 2509.24457, 17 codec conditions): ScoreQ and UTMOS had the highest Pearson correlations with listening scores. — [arXiv 2509.24457](https://arxiv.org/html/2509.24457v1) (via search snippet)
- WhiSQA (arXiv 2508.02210, 2025): a Whisper-based MOS predictor with higher correlation to human MOS than prior methods on all NISQA test sets, and better domain adaptation than DNSMOS. — [arXiv 2508.02210](https://arxiv.org/html/2508.02210v1) (via search snippet)
- EmergentTTS-Eval (NeurIPS 2025 Datasets and Benchmarks): uses a Large Audio Language Model as judge across emotion, prosody, pronunciation and related categories, with 1,645 test cases. The authors report high correlation with human preference; this is self-reported and not independently verified. Code at github.com/boson-ai/EmergentTTS-Eval-public; dataset on Hugging Face. — [arXiv 2505.23009](https://arxiv.org/abs/2505.23009)
- SpeechMOS: no 2025 source found that benchmarks it against human MOS. Not verified.

### Inferences
- Use UTMOSv2 as a single-clip naturalness floor, with the threshold set against the subject's real recordings (genuine UTMOSv2 distribution, same as Section 1). Do not use an absolute cut-off from the literature.
- Use DNSMOS only as a noise and quality check on the reference and clone audio, not as a naturalness measure.
- Validate any Vietnamese use on a local listening set (see Section 6), because no Vietnamese correlation data was found for UTMOSv2.

### Gaps
- No Vietnamese correlation study for UTMOS, UTMOSv2, DNSMOS, NISQA or SpeechMOS was found.
- UTMOSv2 MIT licence not confirmed against the LICENSE file.

## 4. Prosody likeness

### Takeaway
Prosody similarity can be measured with simple, interpretable features (speaking rate, pause distribution, F0 median and range, energy) compared against the subject's real speech, but no published Vietnamese protocol combines these. The retrieved Vietnamese TTS literature suggests the same features are used for data selection and forensic comparison, which supports using them as gate features. Learned prosody or emotion embedding similarity (emotion2vec, AutoPCP) was not researched in this pass.

### Cited Findings
- Phung et al. (arXiv 2004.09607, Vietnamese TTS data processing): used F0 standard deviation, syllable duration variation and speaking-rate inconsistency to select utterances, and prosodic punctuation to model a speaker-dependent prosody pattern. — [arXiv 2004.09607](https://ar5iv.arxiv.org/html/2004.09607)
- Vietnamese intonation research (Southern dialect): global F0, F0 range and sentence-final F0 carry much of the prosodic meaning, with tempo and intensity also involved. — [hcmussh.edu.vn PDF](https://hcmussh.edu.vn/static/document/13224.pdf) (via search snippet)
- ICTA 2016 HMM-based Vietnamese synthesis: F0 envelope over-smoothing makes speech intelligible but less natural. — [JAIST ICTA2016](https://dspace.jaist.ac.jp/dspace/bitstream/10119/18112/1/ICTA2016.pdf) (via search snippet)
- Carne and Ishihara (ICPhS 2019): tonal F0 trajectories used in forensic likelihood-ratio comparison of 10 native Vietnamese speakers. — [ICPhS 2019](https://assta.org/proceedings/ICPhS2019Microsite/pdf/full-paper_231.pdf)

### Inferences
- Proposed prosody feature set (for a gate): speaking rate (syllables per second on voiced speech), pause count and duration distribution (using VAD), F0 median and 10th to 90th percentile range in semitones relative to the speaker's median, and RMS energy dynamic range. Compare the clone's distribution with the subject's held-out real speech using a per-feature distance (for example, a normalised difference of medians plus a Kolmogorov-Smirnov statistic), and report per feature.
- Speaking rate and pause features depend on the text and on punctuation. Compare against real speech of matched text type, or control for it with the same text where available.

### Gaps
- No published prosody-similarity score for Vietnamese cloned speech was found.
- AutoPCP, emotion2vec similarity and other learned prosody metrics were not checked in this pass.

## 5. Text-side persona likeness (stylometry and LLM judges)

### Takeaway
Stylometry (function-word profiles with Burrows' Delta or cosine-delta variants) can separate human and LLM-written text and is interpretable enough for a gate, but its ability to detect a specific person's voice or persona in generated text is not established by the sources found. LLM-judge protocols are useful for persona consistency but show known biases; a judge should be validated against human ratings before it is trusted, and verbosity bias must be controlled.

### Cited Findings
- Stylometry separates human from LLM text in short samples (Przystalski et al., arXiv 2507.00838, 2025). — [arXiv 2507.00838v2](https://arxiv.org/html/2507.00838v2) (via search snippet)
- Trigram-cosine Delta as an unsupervised, interpretable detector of LLM-generated text (Salnikov and Bonch-Osmolovskaya, JLE 2025). — [jle.hse.ru 22211](https://jle.hse.ru/article/view/22211) (via search snippet)
- Burrows' Delta on short stories (O'Sullivan, Humanities and Social Sciences Communications, 2025): LLM outputs form tight clusters distinct from human writing. — [HSSC via DOAJ](https://doaj.org/article/5039b9c9119946a9be39bbcbfec161b3) (via search snippet)
- Three-method comparison of Burrows' Delta, random forests and SVMs on 4,346 paired human and AI essays (Digital Scholarship in the Humanities, 2025/2026). — [OUP DSH](https://academic.oup.com/dsh/advance-article/doi/10.1093/llc/fqag064/8714041) (via search snippet)
- LLM judges and bias: a 2026 study of SpeechLLMs found that LLM judges capture the direction of accent and gender bias, but humans show much higher sensitivity. — [SpeakerSleuth arXiv 2601.04029](https://arxiv.org/html/2601.04029v1) and related 2026 study (via search snippet)
- AudioJudge (arXiv 2507.12705) tests audio LLM judges for verbosity and positional bias; the numeric results were not retrieved. — [arXiv 2507.12705](https://arxiv.org/html/2507.12705v1)
- Text-domain baseline: GPT-4 agreement with humans above 80% on MT-Bench and Chatbot Arena, against about 81% human-human agreement (search snippet; not verified for persona tasks).

### Inferences
- Persona likeness in text: compute a function-word and punctuation profile (top 100 to 150 most frequent words in a held-out corpus of the subject's real writing or transcripts), and report Burrows' Delta between generated text and the subject's corpus, compared with a distribution of Delta values between the subject and other writers of similar genre. Gate on the percentile, not an absolute value.
- Use embedding similarity to held-out real speech as a second feature, and an LLM judge only with: blinded pairwise comparison against a matched distractor from another person, position swapping, a length-controlled prompt, and agreement measured against a human-labelled subset (Cohen's kappa or Krippendorff's alpha). Report judge-human agreement with each gate run.
- Vietnamese text: the function-word list must be built for Vietnamese (particles, pronouns and kinship terms carry much of the persona signal in Vietnamese, and these need a dedicated list). Not researched in this pass.

### Gaps
- No study found that tests Burrows' Delta or LLM judges specifically for detecting a named person's persona in generated speech text.
- No Vietnamese stylometry resource or function-word list found.
- AudioJudge verbosity numbers not retrieved.

## 6. Human evaluation design

### Takeaway
Human listening tests remain the reference for calibration. Use blinded, reference-anchored tests: MUSHRA-style rating for similarity and naturalness, and ABX or same-different tests for voice identity. Use the human results to validate every automated metric before it is used as a gate.

### Cited Findings
- ITU-R BS.1534-3 defines MUSHRA for intermediate audio quality, with trained expert listeners. A common screening rule excludes listeners who rate the hidden reference below 90 points on more than 15% of items. The normative listener count was not retrieved from the standard itself. — [ITU-R BS.1534-3](https://www.itu.int/dms_pubrec/itu-r/rec/bs/R-REC-BS.1534-3-201510-I!!PDF-E.pdf); [MUSHRA overview](https://en.wikipedia.org/wiki/MUSHRA) (secondary)
- Rethinking MUSHRA for TTS (arXiv 2411.12719): an empirical result on TTS MUSHRA found correlations above 95% when using more than 30 listeners and 30 utterances, for one language. This is not a standard rule. — [arXiv 2411.12719](https://arxiv.org/pdf/2411.12719) (via search snippet)
- TTSDS2 uses averaged MOS, CMOS and SMOS over 20 systems as gold human scores, with Spearman correlation. — [TTSDS2](https://arxiv.org/pdf/2506.19441)

### Inferences
- Proposed design (not a published standard):
  - Similarity: a MUSHRA-style rating (0 to 100) comparing clone against the subject's real reference clip, with a hidden reference (the real clip) and a hidden low anchor (a different speaker of matched gender and accent). Use 20 or more listeners, mixed native and non-native Vietnamese speakers where Vietnamese is being tested, and 30 or more utterances.
  - Identity: ABX (is X closer to A or B, where A is the real speaker and B the clone, and X is a new clip) as a binary test, with at least 20 trials per listener and a binomial test against 50%.
  - Naturalness: MOS on a 5-point scale, separately for English and Vietnamese, with listener-level agreement measured by intraclass correlation.
  - Inter-rater agreement: report ICC for similarity ratings and Krippendorff's alpha for categorical judgements.
  - Blinding: randomise order and hide system identity; include a verification item at a fixed position.
- Use the human results to fit the automated thresholds (for example, logistic fit of human same-person judgement against the embedding cosine percentile), and re-validate after each model change.

### Gaps
- Normative listener counts and sample sizes from BS.1534-3 not retrieved.
- No published inter-rater agreement benchmarks for Vietnamese voice-similarity tests were found.

## 7. Synthesis: proposed CI gate protocol

### Takeaway
A defensible automated gate combines three signals per subject: speaker similarity (calibrated per model and per subject), Vietnamese tone error (F0-based, calibrated against genuine speech), and naturalness and prosody checks (UTMOSv2 and prosody features, calibrated against genuine speech). Text-side persona checks use stylometry percentiles and a validated LLM judge. None of the thresholds have published reference values; each must be set from the subject's own held-out recordings and validated against a human study.

### Proposed gate (summary)
1. Speaker similarity: embedding cosine with WavLM-large-SV (SIM-o setup) and ECAPA (Apache-2.0 SpeechBrain) or ERes2Net (3D-Speaker, Apache-2.0 upstream). Pass if the clone's mean similarity is at or above the subject's genuine-genuine 5th percentile for both models.
2. Vietnamese tone: F0-based tone error rate on the clone, compared to the same metric on held-out genuine speech. Pass if within a margin set by human validation. Secondary PhoWhisper CER with and without tone marks, reported only.
3. Naturalness: UTMOSv2 (MIT, per HF metadata) against the genuine distribution. DNSMOS as a quality check only.
4. Prosody: speaking rate, pause distribution, F0 median and range, energy range. Pass if each feature falls within the genuine 5th to 95th percentile band.
5. Text persona: Burrows' Delta (or cosine-delta) percentile against the subject's corpus, plus a validated LLM judge with position swapping and length control.
6. Human validation: a MUSHRA-style and ABX study to confirm the thresholds. Re-run on each model change.

### Model and licence table (verify before commercial use)
| Component | Licence (as found) | Notes |
|---|---|---|
| SpeechBrain ECAPA-TDNN (spkrec-ecapa-voxceleb) | Apache-2.0 (model card) | EER about 0.80% on Vox1-clean, earlier revision; ONNX re-export by third party |
| 3D-Speaker CAM++ / ERes2Net | Apache-2.0 (upstream repo) | Official weights on ModelScope; HF copies third-party |
| NVIDIA TitaNet-Large | CC-BY-4.0 (NVIDIA card) | Do not assume the Riva variant has the same licence |
| WavLM (microsoft/wavlm-base-plus-sv, WavLM-large SV checkpoint) | Unconfirmed (card links to UniSpeech LICENSE) | Check LICENSE file before use |
| UTMOSv2 (sarulab-speech) | MIT (HF and index metadata) | LICENSE file not opened |
| PhoWhisper (VinAI) | Not checked on card | Check before use |
| Seed-TTS-eval scripts and data | Not stated | Weights not released |
| EmergentTTS-Eval code and dataset | Not checked | Check repo before use |

### Open issues
- Published reference values for cloned-speech similarity thresholds do not exist in the sources found. All thresholds in this protocol are calibrated per subject and must be validated.
- Vietnamese-specific validation of every metric is missing.

## 8. Gaps (overall)
- Band-limited and telephone audio robustness of embedding models: not researched.
- Learned prosody and emotion similarity (AutoPCP, emotion2vec): not researched.
- SpeechMOS benchmarks: not found.
- Vietnamese stylometry resources: not found.
- Normative MUSHRA listener counts: not retrieved.
- Tone error rates for Vietnamese TTS: not found.
- ECAPA ONNX official export recipe for sherpa-onnx: not found; the sherpa-onnx metadata keys for ECAPA were not confirmed.

## Sources used (primary and secondary)
- Seed-TTS-eval README: https://raw.githubusercontent.com/BytedanceSpeech/seed-tts-eval/main/README.md
- ClonEval arXiv 2504.20581v3: https://arxiv.org/html/2504.20581v3
- TTSDS2 arXiv 2506.19441: https://arxiv.org/pdf/2506.19441
- UTMOSv2 arXiv 2409.09305 and HF: https://arxiv.org/abs/2409.09305 ; https://huggingface.co/sarulab-speech/UTMOSv2
- SpeechBrain ECAPA card: https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb
- NVIDIA TitaNet-Large card: https://huggingface.co/nvidia/speakerverification_en_titanet_large
- 3D-Speaker: https://github.com/modelscope/3D-Speaker
- PhoWhisper arXiv 2406.02555: https://arxiv.org/pdf/2406.02555
- EmergentTTS-Eval arXiv 2505.23009: https://arxiv.org/abs/2505.23009
- ITU-R BS.1534-3: https://www.itu.int/dms_pubrec/itu-r/rec/bs/R-REC-BS.1534-3-201510-I!!PDF-E.pdf
- Other sources are linked inline above.
