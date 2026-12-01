# SpeechBrain ECAPA-TDNN (`speechbrain/spkrec-ecapa-voxceleb`)

Fetched 1 Dec 2026 from primary pages. The Hugging Face model API field `sha` is `0f99f2d0ebe89ac095bcc5903c4dd8f72b367286` (commit date 2025-02-18, title “Revert changes from PR”). `README.md` and `hyperparams.yaml` at that revision are byte-identical to `main` (SHA-256 `00f58c3cbd7a7510…` and `6f78854fa04ba59e…`). That revision is still the documented tip.

Sources for the revision check: [model API](https://huggingface.co/api/models/speechbrain/spkrec-ecapa-voxceleb), [commits](https://huggingface.co/api/models/speechbrain/spkrec-ecapa-voxceleb/commits/main), [README at the revision](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb/raw/0f99f2d0ebe89ac095bcc5903c4dd8f72b367286/README.md), [hyperparams at the revision](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb/raw/0f99f2d0ebe89ac095bcc5903c4dd8f72b367286/hyperparams.yaml).

## What is the exact licence, and is commercial use allowed?

### Takeaway
The model card YAML and the SpeechBrain repository `LICENSE` both name Apache License, Version 2.0. Neither text contains a non-commercial clause. The model card asks for a citation. The VoxCeleb1 download page licenses metadata under CC BY-SA 4.0 and does not put that licence on these weights.

### Cited Findings
- Model-card YAML at the revision, and on current `main`, is `license: "apache-2.0"`. The Hugging Face tag list includes `license:apache-2.0`. The card body has no other licence name. — [README raw at 0f99f2d](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb/raw/0f99f2d0ebe89ac095bcc5903c4dd8f72b367286/README.md); [model API `cardData.license`](https://huggingface.co/api/models/speechbrain/spkrec-ecapa-voxceleb)
- The same README says: “Please, cite SpeechBrain if you use it for your research or business.” It also says: “The SpeechBrain team does not provide any warranty on the performance achieved by this model when used on other datasets.” — [model card](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb)
- The model repo file list at that revision has no `LICENSE` file and no `NOTICE` file. Files present: `.gitattributes`, `README.md`, `classifier.ckpt`, `config.json`, `embedding_model.ckpt`, `example1.wav`, `example2.flac`, `hyperparams.yaml`, `label_encoder.txt`, `mean_var_norm_emb.ckpt`. — [tree API](https://huggingface.co/api/models/speechbrain/spkrec-ecapa-voxceleb/tree/0f99f2d0ebe89ac095bcc5903c4dd8f72b367286)
- SpeechBrain `develop` `LICENSE` is the standard text headed “Apache License, Version 2.0, January 2004” and ends with “END OF TERMS AND CONDITIONS” plus the Apache appendix. The appendix copyright line is still the blank template: “Copyright [yyyy] [name of copyright owner]”. A fetch of `develop/NOTICE` returned HTTP 404. — [LICENSE](https://github.com/speechbrain/speechbrain/blob/develop/LICENSE); [raw LICENSE](https://raw.githubusercontent.com/speechbrain/speechbrain/develop/LICENSE)
- Apache section 2 grants a copyright licence “to reproduce, prepare Derivative Works of, publicly display, publicly perform, sublicense, and distribute the Work and such Derivative Works in Source or Object form.” Section 3 grants a patent licence “to make, have made, use, offer to sell, sell, import, and otherwise transfer the Work,” and ends that patent licence if the licensee files patent litigation alleging that the Work or a Contribution infringes. — [LICENSE](https://raw.githubusercontent.com/speechbrain/speechbrain/develop/LICENSE)
- Apache section 4 allows reproduction and distribution “in any medium, with or without modifications,” if the distributor gives recipients a copy of the licence, marks modified files, retains copyright, patent, trademark, and attribution notices from the source, and keeps NOTICE attributions when a NOTICE file exists. Section 6 does not grant use of the licensor’s trade names or trademarks “except as required for reasonable and customary use in describing the origin of the Work.” Section 7 distributes the work “AS IS,” without warranties. — [LICENSE](https://raw.githubusercontent.com/speechbrain/speechbrain/develop/LICENSE)
- The model card lists `datasets: voxceleb` and does not add a dataset licence, a non-commercial limit, or a VoxCeleb restriction. — [README raw](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb/raw/0f99f2d0ebe89ac095bcc5903c4dd8f72b367286/README.md)
- The VoxCeleb1 page “Terms and Conditions” says: “The VoxCeleb dataset consists of Youtube URLs with timestamps for utterances.” It then says: “The provided VoxCeleb metadata is licensed under a Creative Commons Attribution-ShareAlike 4.0 International License.” The same page says the URLs, the audio files, and the identifying metadata files “are no longer available from this website.” That page does not mention `spkrec-ecapa-voxceleb`. — [VoxCeleb1 downloads](https://www.robots.ox.ac.uk/~vgg/data/voxceleb/vox1.html)

### Inferences
- The weights are published under the model-card name “apache-2.0.” The Apache 2.0 text that SpeechBrain ships has no non-commercial field-of-use limit, and its patent grant includes “sell.”
- The citation sentence is a request in the model card. It is not a term in the `LICENSE` file. The redistribution conditions in Apache section 4 are the notice duties, and they apply when someone distributes the Work. The Hugging Face repo itself has no NOTICE file to attach.
- CC BY-SA 4.0 on that VoxCeleb page is stated for “the provided VoxCeleb metadata,” not for these model weights.

### Gaps
- These notes do not decide whether YouTube or VoxCeleb training-data terms still bind a commercial product that ships only the trained weights. The model card and the Apache file do not say that they do.
- The VoxCeleb2 page was not fetched separately. Only the VoxCeleb1 terms block above was read.

## What EER is reported on VoxCeleb1-O (cleaned), and is it cosine or PLDA?

### Takeaway
The current model card says 0.80% EER on the “Voxceleb1-test set(Cleaned)” for release 05-03-21, and the pipeline text says cosine distance. It does not say s-norm or PLDA, and it does not name `veri_test2.txt`. The SpeechBrain VoxCeleb recipe says 0.80% with s-norm and 0.90% without s-norm, on `veri_test2.txt`, which that recipe calls VoxCeleb1-O and the cleaned list. An older copy of this same model card said 0.69% EER and minDCF 0.08258. That older pair matches a SpeechBrain diarization paper. The Desplanques ECAPA paper reports different numbers for a different training setup.

### Cited Findings
- Current card, revision `0f99f2d` and `main`: “The model performance on Voxceleb1-test set(Cleaned) is:” then a table with one row, release `05-03-21`, EER(%) `0.80`. The next section says: “Speaker Verification is performed using cosine distance between speaker embeddings.” The card does not contain the strings `PLDA`, `s-norm`, `veri_test2`, `VoxCeleb1-O`, or `Vox1-O`. — [model card](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb); [raw README](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb/raw/0f99f2d0ebe89ac095bcc5903c4dd8f72b367286/README.md)
- The same card, at Hugging Face commit `bf849b9e9190e740d2dfeaa42505107fd179ed26` (2022-06-25, “Update README.md”), still said release `05-03-21`, EER `0.69`, minDCF `0.08258`, on “Voxceleb1-test set(Cleaned),” with the same cosine-distance sentence. Commit `5c0be3875fda05e81f3c004ed8c7c06be308de1e` (2022-06-26, “Update README.md”) changed that table to EER `0.80` and removed the minDCF column. The release label stayed `05-03-21`. The commit title does not explain the change. That commit is a README update in the commit list, not a new `embedding_model.ckpt` upload. — [commit list](https://huggingface.co/api/models/speechbrain/spkrec-ecapa-voxceleb/commits/main); [README at 5c0be387](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb/raw/5c0be3875fda05e81f3c004ed8c7c06be308de1e/README.md); [README at bf849b9e](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb/raw/bf849b9e9190e740d2dfeaa42505107fd179ed26/README.md)
- Current SpeechBrain recipe README on `develop`: after `python speaker_verification_cosine.py hparams/verification_ecapa.yaml`, “This system achieves: EER = 0.80% (voxceleb1 + voxceleb2) with s-norm; EER = 0.90% (voxceleb1 + voxceleb2) without s-norm.” It says these results use “the official verification split of voxceleb1 (veri_test2.txt).” The table titled “Speaker verification results (in EER) on VoxCeleb1-O, with score normalization” lists ECAPA-TDNN, dataset “VoxCeleb 1,2,” EER 0.80%. The table “no score normalization” lists ECAPA-TDNN, VoxCeleb1-O, 0.90%. The PLDA section is a different command, `speaker_verification_plda.py` with `verification_plda_xvector.yaml`, and the PLDA row in the summary table is “Xvector + PLDA,” 3.23%, not the ECAPA row. The same README links the ECAPA pretrained model to `https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb`. — [recipe README](https://github.com/speechbrain/speechbrain/blob/develop/recipes/VoxCeleb/SpeakerRec/README.md)
- `verification_ecapa.yaml` on `develop` sets `verification_file` to `https://www.robots.ox.ac.uk/~vgg/data/voxceleb/meta/veri_test2.txt`, comments that URL as “VoxCeleb1 (cleaned),” sets `score_norm: s-norm`, and sets `pretrain_path: speechbrain/spkrec-ecapa-voxceleb`. — [verification_ecapa.yaml](https://github.com/speechbrain/speechbrain/blob/develop/recipes/VoxCeleb/SpeakerRec/hparams/verification_ecapa.yaml)
- The training yaml at the same path comments the same URL as “VoxCeleb1 (cleaned)” and points `verification_file` at `veri_test2.txt`. — [train_ecapa_tdnn.yaml](https://github.com/speechbrain/speechbrain/blob/develop/recipes/VoxCeleb/SpeakerRec/hparams/train_ecapa_tdnn.yaml)
- Dawalatabad, Ravanelli, Grondin, Thienpondt, Desplanques, and Na, “ECAPA-TDNN Embeddings for Speaker Diarization,” arXiv:2104.01466: “The ECAPA-TDNN model is trained with VoxCeleb1 and VoxCeleb2 data.” Then: “The model achieves a promising EER of 0.69% and a minDCF of 0.0826 on the original VoxCeleb1 (cleaned) verification set. Additional details can be found in the Voxceleb recipe in SpeechBrain.” The same section says AAM-softmax “directly optimizes the cosine distance” and that “complex scoring backends such as Probabilistic Linear Discriminant Analysis (PLDA) can be avoided.” The 0.69% sentence itself does not say “s-norm,” “cosine,” or `veri_test2.txt`. — [arXiv:2104.01466](https://arxiv.org/abs/2104.01466)
- SpeechBrain issue 1025, comment by mravanelli on 2021-11-09: “What happens if you use the official script here for the evaluation? It uses the models we have on HuggingFace and I can see an EER=0.69 with that.” That date is while the model card still showed 0.69. — [issue 1025](https://github.com/speechbrain/speechbrain/issues/1025)
- Desplanques, Thienpondt, and Demuynck, “ECAPA-TDNN: Emphasized Channel Attention, Propagation and Aggregation in TDNN Based Speaker Verification,” arXiv:2005.07143 / Interspeech 2020. This is the architecture paper, not the SpeechBrain checkpoint. Table 1, “standard VoxCeleb1”: ECAPA-TDNN (C=512), 6.2M parameters, EER 1.01%, MinDCF 0.1274; ECAPA-TDNN (C=1024), 14.7M parameters, EER 0.87%, MinDCF 0.1066. Section 4.2: “Trial scores are produced using the cosine distance between embeddings. Subsequently, all the scores are normalized using adaptive s-norm.” Training data in section 4.1 is “only” the VoxCeleb2 development set, 5994 speakers. Input features in that paper are “80-dimensional MFCCs from a 25 ms window with a 10 ms frame shift,” with “cepstral mean subtraction,” and SpecAugment. The final fully-connected layer has 192 nodes. The table header says “VoxCeleb1,” not “cleaned,” not `veri_test2.txt`, and not “VoxCeleb1-O.” — [arXiv:2005.07143](https://arxiv.org/abs/2005.07143)
- The SpeechBrain checkpoint yaml at the revision sets `channels: [1024, 1024, 1024, 1024, 3072]`, `lin_neurons: 192`, and `out_n_neurons: 7205`. The current training yaml comment says 7205 is the speaker count for VoxCeleb1+VoxCeleb2. The model card says the checkpoint “is trained on Voxceleb 1+ Voxceleb2 training data.” — [hyperparams.yaml](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb/raw/0f99f2d0ebe89ac095bcc5903c4dd8f72b367286/hyperparams.yaml); [model card](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb)

### Inferences
- For a product comparison, use 0.80% as the number on the current model card, and state that the recipe attributes 0.80% to cosine scoring plus s-norm on `veri_test2.txt` (cleaned VoxCeleb1, called VoxCeleb1-O in the recipe table). The card itself does not say s-norm.
- The recipe’s 0.90% is the same split without score normalisation. The shipped `verify_batch` path is cosine similarity and does not run that s-norm cohort. See the feature section.
- 0.69% is a real earlier SpeechBrain figure: the old model card, the 2021 maintainer comment, and the diarization paper. It is not the number on the card today. The card kept the release label `05-03-21` when the printed EER changed.
- Do not mix in the Desplanques paper. Its best VoxCeleb1 number is 0.87% EER for C=1024, with cosine distance and adaptive s-norm, trained on VoxCeleb2 only, on MFCCs. The SpeechBrain checkpoint is trained on VoxCeleb1+2 and uses filterbanks, so 0.87% is not this checkpoint’s EER.

### Gaps
- The June 2022 README edit does not say whether 0.80% replaced 0.69% because of s-norm, a different trial list, or a re-score of the same checkpoint. The weights file was not re-uploaded in that commit, but these notes did not hash historical `embedding_model.ckpt` blobs.
- The diarization paper does not name cosine versus s-norm in the sentence that states 0.69%.
- The 2021 SpeechBrain toolkit paper (arXiv:2106.04624) was not read line by line for an EER table. The EER numbers above come from the model card, the VoxCeleb recipe, and the diarization paper.

## Is there an official ONNX file, and what do the docs say about export?

### Takeaway
There is no ONNX file in the official model repo. SpeechBrain has an open issue that says the project still needs ONNX documentation. That issue does not give an input tensor name, an input shape, or an output embedding size for this model.

### Cited Findings
- The file tree at revision `0f99f2d` has the ten files listed in the licence section. None of the names end in `.onnx`. `config.json` is only `{"speechbrain_interface": "SpeakerRecognition"}`. — [tree API](https://huggingface.co/api/models/speechbrain/spkrec-ecapa-voxceleb/tree/0f99f2d0ebe89ac095bcc5903c4dd8f72b367286); [config.json](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb/raw/0f99f2d0ebe89ac095bcc5903c4dd8f72b367286/config.json)
- GitHub issue 2661, “SpeechBrain and ONNX,” opened by TParcollet, state open, updated 2026-02-07. The body says: “We have many issues / discussions of people trying to export our models with ONNX, yet we don't have a proper resource to answer this.” It asks for documentation and “a map of the main models,” and it names “ECAPA” among them. Expected behaviour: “Add documentation to support ONNX exports.” The issue body does not give an input name, a shape, or an output dimension. — [issue 2661](https://github.com/speechbrain/speechbrain/issues/2661)
- A web search for an official EncoderClassifier ONNX tutorial returned that issue, user issue 1750, and third-party Hugging Face ONNX repos. No SpeechBrain Read the Docs page in those results states an official input tensor name or shape for `spkrec-ecapa-voxceleb`. — [issue 1750](https://github.com/speechbrain/speechbrain/issues/1750)
- The PyTorch embedding width in the official yaml is `lin_neurons: 192`. The classifier takes `input_size: 192`. That is the module width, not an ONNX I/O spec. — [hyperparams.yaml](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb/raw/0f99f2d0ebe89ac095bcc5903c4dd8f72b367286/hyperparams.yaml)
- User issue 1750 prints a module tree for a local export attempt, with `ECAPA_TDNN: 2-3 [-1, 1, 192]`. The author of that issue, not SpeechBrain docs, describes the Fbank STFT as the block that did not export at opset 10. — [issue 1750](https://github.com/speechbrain/speechbrain/issues/1750)

### Inferences
- An ONNX build for this checkpoint would be a private or third-party export. SpeechBrain does not ship one and does not document the tensor name or shape.
- Third-party cards found in search use different input names (`wav`, `waveform`, or `wav` plus `lens`) and different output ranks. Those cards are not SpeechBrain documentation, so they are not treated as the official I/O contract.

### Gaps
- No SpeechBrain documentation page was found that specifies the ONNX input tensor name, the input shape, or the ONNX output embedding dimension. Those three values are unknown as official specs.
- Whether a current PyTorch opset can export this exact `EncoderClassifier` was not tested here.

## What does `hyperparams.yaml` at that revision set for features, normalisation, width, and SpecAugment?

### Takeaway
The published yaml sets 80 mel bands, sentence-level mean normalisation with no variance normalisation, and a 192-wide embedding. It does not set `sample_rate`, `n_fft`, `win_length`, or `hop_length`. Those come from `Fbank` defaults: 16000 Hz, `n_fft` 400, 25 ms window, 10 ms hop. The inference yaml has no SpecAugment module.

### Cited Findings
- Full feature and model block at the revision:

```yaml
n_mels: 80
compute_features: !new:speechbrain.lobes.features.Fbank
    n_mels: !ref <n_mels>
mean_var_norm: !new:speechbrain.processing.features.InputNormalization
    norm_type: sentence
    std_norm: False
embedding_model: !new:speechbrain.lobes.models.ECAPA_TDNN.ECAPA_TDNN
    input_size: !ref <n_mels>
    channels: [1024, 1024, 1024, 1024, 3072]
    kernel_sizes: [5, 3, 3, 3, 1]
    dilations: [1, 2, 3, 4, 1]
    attention_channels: 128
    lin_neurons: 192
classifier: !new:speechbrain.lobes.models.ECAPA_TDNN.Classifier
    input_size: 192
    out_neurons: !ref <out_n_neurons>
mean_var_norm_emb: !new:speechbrain.processing.features.InputNormalization
    norm_type: global
    std_norm: False
```

`out_n_neurons` is `7205`. The yaml does not contain `sample_rate`, `n_fft`, `win_length`, `hop_length`, `SpecAugment`, `TimeDomainSpecAugment`, `DropFreq`, or `DropChunk`. — [hyperparams.yaml at 0f99f2d](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb/raw/0f99f2d0ebe89ac095bcc5903c4dd8f72b367286/hyperparams.yaml)

- Current `speechbrain.lobes.features.Fbank.__init__` defaults, which the yaml does not override except `n_mels`: `sample_rate=16000`, `n_fft=400`, `n_mels=40`, `win_length=25`, `hop_length=10`, `deltas=False`, `context=False`, `f_min=0`, `f_max=None` (then set to `sample_rate // 2`). The docstring says `win_length` and `hop_length` are in milliseconds. The class docstring line for `sample_rate` says “default: 160000”; the argument default in code is `16000`. — [lobes/features.py on develop](https://github.com/speechbrain/speechbrain/blob/develop/speechbrain/lobes/features.py)
- `STFT.__init__` defaults match that: `win_length=25`, `hop_length=10`, `n_fft=400`, `window_fn=torch.hamming_window`, `center=True`, `pad_mode="constant"`, `onesided=True`. It converts milliseconds with `round((sample_rate / 1000.0) * win_length)`, so at 16000 Hz the window is 400 samples and the hop is 160 samples. — [processing/features.py on develop](https://github.com/speechbrain/speechbrain/blob/develop/speechbrain/processing/features.py)
- The model card says: “The model was trained with SpeechBrain (aa018540).” That commit is `aa0185408025e80f6c748d2c7af7fa96958c2231`, dated 2021-02-17. At that commit, `Fbank` did not take `win_length` or `hop_length`; it called `STFT(sample_rate=sample_rate, n_fft=n_fft)`, and `STFT` defaults were already 25 ms, 10 ms, `n_fft` 400, and `torch.hamming_window`. The training yaml at that commit sets `sample_rate: 16000`, `n_mels: 80`, `left_frames: 0`, `right_frames: 0`, `deltas: False`, and the same sentence / `std_norm: False` normaliser. — [model card](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb); [Fbank at aa018540](https://github.com/speechbrain/speechbrain/blob/aa018540/speechbrain/lobes/features.py); [train yaml at aa018540](https://github.com/speechbrain/speechbrain/blob/aa018540/recipes/VoxCeleb/SpeakerRec/train/hparams/train_ecapa_tdnn.yaml)
- Training-only augmentation at `aa018540` includes `speechbrain.lobes.augment.TimeDomainSpecAugment` twice (`augment_wavedrop` with `speeds: [100]`, `augment_speed` with `speeds: [95, 100, 105]`) plus `EnvCorrupt` noise and reverb, inside `augment_pipeline`. None of those objects are in the published inference yaml. The current `develop` training yaml uses `DropFreq` and `DropChunk` instead, and those are also absent from the inference yaml. — [train yaml at aa018540](https://github.com/speechbrain/speechbrain/blob/aa018540/recipes/VoxCeleb/SpeakerRec/train/hparams/train_ecapa_tdnn.yaml); [train yaml on develop](https://github.com/speechbrain/speechbrain/blob/develop/recipes/VoxCeleb/SpeakerRec/hparams/train_ecapa_tdnn.yaml)
- `EncoderClassifier.encode_batch` on `develop` runs `compute_features`, then `mean_var_norm(feats, wav_lens)`, then `embedding_model`. It applies `mean_var_norm_emb` only when `normalize=True`. The default is `normalize=False`. `SpeakerRecognition.verify_batch` calls `encode_batch(..., normalize=False)` and scores with `torch.nn.CosineSimilarity`. Its docstring says the decision threshold is 0.25. — [classifiers.py](https://github.com/speechbrain/speechbrain/blob/develop/speechbrain/inference/classifiers.py); [speaker.py](https://github.com/speechbrain/speechbrain/blob/develop/speechbrain/inference/speaker.py)

### Inferences
- At inference, SpecAugment is off because the published yaml never builds it. It existed only in the training recipe.
- The feature sentence normaliser does run inside `encode_batch`. The global embedding normaliser is stored (`mean_var_norm_emb.ckpt`) but the verification helper does not apply it.
- `sample_rate` 16000, `n_fft` 400, `win_length` 25 ms, and `hop_length` 10 ms are class defaults, not lines in the checkpoint yaml. The 2021 training code and current `develop` agree on those defaults.

### Gaps
- The body of `TimeDomainSpecAugment` was not read, so the default time and frequency mask widths at `aa018540` are unknown. The yaml only sets `sample_rate` and `speeds`.
- `encode_batch` was read on current `develop`, which the model card tells users to install (`pip install git+https://github.com/speechbrain/speechbrain.git@develop`). The inference code at `aa018540` was not compared line by line.

## How large are `embedding_model.ckpt` and the model folder?

### Takeaway
`embedding_model.ckpt` is 83,316,686 bytes. The ten files at the current revision sum to 89,133,738 bytes. The API field `usedStorage` is larger, at 177,636,063 bytes, and is not the size of that file list.

### Cited Findings
- Tree API sizes at revision `0f99f2d`, matched by HTTP Content-Length on each resolve URL: `embedding_model.ckpt` 83,316,686; `classifier.ckpt` 5,534,328; `label_encoder.txt` 128,619; `example1.wav` 104,390; `example2.flac` 39,589; `README.md` 5,377; `mean_var_norm_emb.ckpt` 1,921; `hyperparams.yaml` 1,919; `.gitattributes` 858; `config.json` 51. Sum of those sizes: 89,133,738 bytes. — [tree API](https://huggingface.co/api/models/speechbrain/spkrec-ecapa-voxceleb/tree/0f99f2d0ebe89ac095bcc5903c4dd8f72b367286)
- The model API field `usedStorage` is 177,636,063. `lastModified` is `2025-02-18T12:29:58.000Z`. `gated` is false. — [model API](https://huggingface.co/api/models/speechbrain/spkrec-ecapa-voxceleb)

### Inferences
- A fresh download of the current tip is about 89.1 MB (85.0 MiB). The embedding checkpoint is about 83.3 MB (79.5 MiB). `usedStorage` is about twice the tip and should not be quoted as the download size. These notes do not establish what else that field counts.

### Gaps
- Git LFS history size was not listed commit by commit. Only the tip tree and the `usedStorage` field were read.

## What does SpeechBrain `Fbank` do for pre-emphasis, dither, log-mel, and mean norm, compared with Kaldi?

### Takeaway
`speechbrain.lobes.features.Fbank` does not apply pre-emphasis or dither. It computes a Hamming-window power spectrum, triangular mel filters, and a base-10 decibel value with an 80 dB floor. It does not subtract the mean. Per-utterance mean subtraction is a later `InputNormalization` step. Kaldi `compute-fbank-feats` defaults do apply dither 1.0, pre-emphasis 0.97, per-frame DC removal, a Povey window, and a natural log, and the fbank class itself does not do cepstral mean normalisation.

### Cited Findings
- `Fbank.forward` on `develop` calls `STFT`, then `spectral_magnitude`, then `Filterbank`. Deltas and context are appended only if those flags are true. The inference defaults leave both false. There is no pre-emphasis call and no dither call in this forward. — [lobes/features.py](https://github.com/speechbrain/speechbrain/blob/develop/speechbrain/lobes/features.py)
- `spectral_magnitude` defaults are `power=1`, `log=False`, `eps=1e-14`. It computes `stft.pow(2).sum(-1)` and then raises that to `power`. The docstring says `power=1` is the power spectrogram and `power=0.5` is the magnitude spectrogram. `Fbank` uses the defaults, so the mel filters see a power spectrum and this function does not take a log. — [processing/features.py](https://github.com/speechbrain/speechbrain/blob/develop/speechbrain/processing/features.py)
- `Filterbank` defaults include `log_mel=True`, `power_spectrogram=2`, `amin=1e-10`, `ref_value=1.0`, `top_db=80.0`, triangular filters. If `power_spectrogram == 2`, `multiplier` is 10, else 20. `forward` applies the filter matrix and, when `log_mel` is true, calls `_amplitude_to_DB`. That function is `multiplier * log10(clamp(x, min=amin))`, then subtracts `multiplier * log10(max(amin, ref_value))`. With `ref_value=1.0`, that second term is zero. It then floors each sequence at its own max over time and frequency, minus `top_db`. The comment says the max “is the max over time and frequency, Hence, of a whole sequence (sequence-dependent).” Mel conversion is `2595 * log10(1 + hz / 700)`. `Fbank` passes `f_min=0` and `f_max = sample_rate // 2` (8000 Hz at 16 kHz). — [processing/features.py](https://github.com/speechbrain/speechbrain/blob/develop/speechbrain/processing/features.py)
- At training commit `aa018540`, `_amplitude_to_DB` used one max over the whole tensor: `float(x_db.max()) - top_db`, not a per-sequence max. `log_mel=True`, `power_spectrogram=2`, `top_db=80.0`, and the same `2595 * log10(1 + hz / 700)` formula were already there. — [processing/features.py at aa018540](https://github.com/speechbrain/speechbrain/blob/aa018540/speechbrain/processing/features.py)
- Mean norm is not inside `Fbank`. `encode_batch` then calls `InputNormalization` with `norm_type: sentence` and `std_norm: False`. On `develop`, sentence mode computes the mean along time, and `std_norm is False` replaces the standard deviation with ones, so the output is `x - mean`. On `aa018540`, `std_norm=False` sets the divisor to 1.0 and `mean_norm=True` subtracts the per-utterance mean. — [classifiers.py](https://github.com/speechbrain/speechbrain/blob/develop/speechbrain/inference/classifiers.py); [InputNormalization on develop](https://github.com/speechbrain/speechbrain/blob/develop/speechbrain/processing/features.py); [InputNormalization at aa018540](https://github.com/speechbrain/speechbrain/blob/aa018540/speechbrain/processing/features.py)
- Kaldi `FrameExtractionOptions` defaults in `src/feat/feature-window.h`: `samp_freq` 16000, `frame_shift_ms` 10.0, `frame_length_ms` 25.0, `dither` 1.0, `preemph_coeff` 0.97, `remove_dc_offset` true, `window_type` `"povey"`, `round_to_power_of_two` true, `snip_edges` true. The dither comment says “0.0 means no dither.” The DC comment says “Subtract mean from waveform on each frame.” `ProcessWindow` “does dithering, dc offset removal, preemphasis, and multiplication by the windowing function.” `PaddedWindowSize` uses the next power of two when `round_to_power_of_two` is true. A 25 ms frame at 16 kHz is 400 samples, so the padded FFT size is 512, not 400. — [feature-window.h](https://github.com/kaldi-asr/kaldi/blob/master/src/feat/feature-window.h)
- Kaldi `FbankOptions` in `src/feat/feature-fbank.h`: the struct “does not include energy max-normalization” and “does not include delta computation.” Defaults: `mel_opts(23)`, `use_energy` false, `use_log_fbank` true, `use_power` true, `htk_compat` false. `MelBanksOptions` defaults are `num_bins` 25 when constructed alone, `low_freq` 20, `high_freq` 0, `htk_mode` false. The fbank constructor passes 23 bins. `MelScale` is `1127.0f * logf(1.0f + freq / 700.0f)`. — [feature-fbank.h](https://github.com/kaldi-asr/kaldi/blob/master/src/feat/feature-fbank.h); [mel-computations.h](https://github.com/kaldi-asr/kaldi/blob/master/src/feat/mel-computations.h)
- `feature-fbank.cc`: if `use_power` is false it takes the square root; otherwise it keeps the power spectrum. If `use_log_fbank`, it floors at `numeric_limits<float>::epsilon()` and calls `ApplyLog()`. `kaldi-vector.h` says `ApplyLog` is “Apply natural log to all elements.” — [feature-fbank.cc](https://github.com/kaldi-asr/kaldi/blob/master/src/feat/feature-fbank.cc); [kaldi-vector.h](https://github.com/kaldi-asr/kaldi/blob/master/src/matrix/kaldi-vector.h)
- Kaldi mean normalisation is a separate program, `apply-cmvn`. Its own defaults in `src/featbin/apply-cmvn.cc` are `norm_vars = false` and `norm_means = true`. The stats come from a cmvn stats rspecifier or file, not from an automatic per-utterance mean inside `compute-fbank-feats`. — [apply-cmvn.cc](https://github.com/kaldi-asr/kaldi/blob/master/src/featbin/apply-cmvn.cc)

### Inferences
- A Kaldi-compatible fbank is not what this checkpoint consumes. The practical differences at the defaults are: no dither versus dither 1.0; no pre-emphasis versus 0.97; no per-frame DC removal versus Kaldi’s per-frame mean removal; Hamming versus Povey; FFT length 400 versus padded 512; mel low frequency 0 Hz versus 20 Hz; 80 bins in the yaml versus Kaldi’s fbank default of 23; SpeechBrain `10*log10` with an 80 dB floor versus Kaldi natural log of the mel energy; SpeechBrain then subtracts the mean of that utterance in a separate module.
- The mel-scale formulas match numerically: `2595 * log10(1 + f/700)` and `1127 * ln(1 + f/700)` are the same scale. Filter edges can still differ because the low cutoff, the bin count, and `htk_mode` differ.
- On current `develop`, the 80 dB floor is per sequence. At the 2021 training commit it was one max over the whole batch tensor. A batched inference on today’s `develop` is not the same floor as a batched call on `aa018540`. A single-utterance batch makes those two floors the same.

### Gaps
- The numeric definition of Kaldi’s `"povey"` window was not copied from the window-function source. Only the default window-type string was read.
- No waveform was run through both implementations, so the size of the numeric gap is unknown.
- `torch.hamming_window` periodic versus symmetric mode was not checked in the installed PyTorch. The SpeechBrain call is `window_fn(self.win_length)` with the default `torch.hamming_window`.
