# WeSpeaker ONNX checkpoints

Pages and files below were read on 1 December 2026. Sizes are from the Hugging Face file API unless noted. Decimal MB means bytes / 1,000,000. MiB means bytes / 1024 / 1024. Graph facts for the two large-margin files come from loading those ONNX files. No separate ONNX EER was published.

## Which official ONNX files exist?

### Takeaway
`wenet-e2e/wespeaker` GitHub releases attach no ONNX files. The current pretrained-model page points English VoxCeleb ONNX runtimes at Hugging Face org `Wespeaker` and at `wenet.org.cn`. The ResNet34 and ECAPA-TDNN 512 files are about 26.5 MB and 24.9 MB.

### Cited Findings
- GitHub repo `wenet-e2e/wespeaker` has three releases, `v1.0.0` (published 2022-11-12), `v1.1.0` (2023-05-23), and `v1.2.0` (2023-07-23). Each release object has `"assets": []`. — [GitHub releases API](https://api.github.com/repos/wenet-e2e/wespeaker/releases)
- `docs/pretrained.md` on `master` calls the `.onnx` file the runtime model, “exported by `Onnxruntime` on the `checkpoint model`.” The suffix `LM` means large-margin fine-tuning, “which could perform better on long audios, e.g. >3s.” — [docs/pretrained.md](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/docs/pretrained.md)
- That page’s Hugging Face table links these English VoxCeleb ONNX files. Repo ids and filenames:

  | Docs label | Hugging Face repo id | ONNX filename |
  | --- | --- | --- |
  | ResNet34 | `Wespeaker/wespeaker-voxceleb-resnet34` | `voxceleb_resnet34.onnx` |
  | ResNet34_LM | `Wespeaker/wespeaker-resnet34-LM` in the markdown link | `voxceleb_resnet34_LM.onnx` |
  | ResNet152_LM | `Wespeaker/wespeaker-voxceleb-resnet152-LM` | `voxceleb_resnet152_LM.onnx` |
  | ResNet221_LM | `Wespeaker/wespeaker-voxceleb-resnet221-LM` | `voxceleb_resnet221_LM.onnx` |
  | ResNet293_LM | `Wespeaker/wespeaker-voxceleb-resnet293-LM` | `voxceleb_resnet293_LM.onnx` |
  | CAM++ | `Wespeaker/wespeaker-voxceleb-campplus` | `voxceleb_CAM++.onnx` |
  | CAM++_LM | `Wespeaker/wespeaker-voxceleb-campplus-LM` | `voxceleb_CAM++_LM.onnx` |
  | ECAPA512 | `Wespeaker/wespeaker-voxceleb-ecapa-tdnn512` | `voxceleb_ECAPA512.onnx` |
  | ECAPA512_LM | `Wespeaker/wespeaker-ecapa-tdnn512-LM` | `voxceleb_ECAPA512_LM.onnx` |
  | ECAPA1024 | `Wespeaker/wespeaker-voxceleb-ecapa-tdnn1024` | `voxceleb_ECAPA1024.onnx` |
  | ECAPA1024_LM | `Wespeaker/wespeaker-voxceleb-ecapa-tdnn1024-LM` | `voxceleb_ECAPA1024_LM.onnx` |
  | Gemini_DFResnet114_LM | `Wespeaker/wespeaker-voxceleb-gemini-DFresnet114-LM` | `voxceleb_gemini_dfresnet114_LM.onnx` |

  CN-Celeb ONNX files are also linked: `Wespeaker/wespeaker-cnceleb-resnet34` / `cnceleb_resnet34.onnx` and `Wespeaker/wespeaker-cnceleb-resnet34-LM` / `cnceleb_resnet34_LM.onnx`. ReDimNet2B6_LM is listed with runtime ONNX `-`. — [docs/pretrained.md](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/docs/pretrained.md)
- The Hugging Face model API for `Wespeaker/wespeaker-resnet34-LM` returns model id `Wespeaker/wespeaker-voxceleb-resnet34-LM`. The file list matches that canonical repo. — [HF API tree for the short id](https://huggingface.co/api/models/Wespeaker/wespeaker-resnet34-LM/tree/main), [HF API model for the short id](https://huggingface.co/api/models/Wespeaker/wespeaker-resnet34-LM)
- There is no Hugging Face org id `wenet-e2e`. The model author in the API is `Wespeaker`. — [HF models by author Wespeaker](https://huggingface.co/api/models?author=Wespeaker&limit=100)
- Byte sizes from the Hugging Face tree API on 1 December 2026:

  | File | Bytes | Decimal MB | MiB | LFS oid (SHA-256) |
  | --- | ---: | ---: | ---: | --- |
  | `voxceleb_resnet34.onnx` | 26,534,127 | 26.534 | 25.305 | `9fea6516d7ad6bf0a76c7689f5a49b65d330fad6dde96c91bb4435ffbfe056a1` |
  | `voxceleb_resnet34_LM.onnx` | 26,530,309 | 26.530 | 25.301 | `7bb2f06e9df17cdf1ef14ee8a15ab08ed28e8d0ef5054ee135741560df2ec068` |
  | `voxceleb_ECAPA512.onnx` | 24,861,931 | 24.862 | 23.710 | `f901ae3571912bad4e11e157744cb8b7d77a0b46923b83c410bdbb6c77d69736` |
  | `voxceleb_ECAPA512_LM.onnx` | 24,861,931 | 24.862 | 23.710 | `d71b85d9b48058ef68004f04f1b78acebefb9dfcf542e19b976a12a5ad1f10b0` |
  | `voxceleb_ECAPA1024.onnx` | 58,766,986 | 58.767 | 56.045 | not recorded in this pass |
  | `voxceleb_ECAPA1024_LM.onnx` | 58,766,986 | 58.767 | 56.045 | not recorded in this pass |

  The Hugging Face blob page displays `voxceleb_resnet34.onnx` as 26.5 MB and `voxceleb_ECAPA512.onnx` as 24.9 MB, which matches decimal MB rounded to one place. — [HF tree ResNet34](https://huggingface.co/api/models/Wespeaker/wespeaker-voxceleb-resnet34/tree/main), [HF tree ResNet34-LM](https://huggingface.co/api/models/Wespeaker/wespeaker-voxceleb-resnet34-LM/tree/main), [HF tree ECAPA512](https://huggingface.co/api/models/Wespeaker/wespeaker-voxceleb-ecapa-tdnn512/tree/main), [HF tree ECAPA512-LM](https://huggingface.co/api/models/Wespeaker/wespeaker-ecapa-tdnn512-LM/tree/main), [HF tree ECAPA1024](https://huggingface.co/api/models/Wespeaker/wespeaker-voxceleb-ecapa-tdnn1024/tree/main), [HF tree ECAPA1024-LM](https://huggingface.co/api/models/Wespeaker/wespeaker-voxceleb-ecapa-tdnn1024-LM/tree/main), [ResNet34 blob page](https://huggingface.co/Wespeaker/wespeaker-voxceleb-resnet34/blob/main/voxceleb_resnet34.onnx), [ECAPA512 blob page](https://huggingface.co/Wespeaker/wespeaker-voxceleb-ecapa-tdnn512/blob/main/voxceleb_ECAPA512.onnx)
- Same-repo checkpoint sizes: ResNet34 `avg_model.pt` and ResNet34-LM `avg_model` are each 45,053,131 bytes (45.053 MB) with different LFS oids (`ac00dd664205fdec58e5c6768b1dfbb732225a1e69486f89461e5f88d39d8d22` and `9872b375f2c6a3851ca471cbbf59e06efd23a627d78bf5872e1f0269fd298449`). ECAPA512 `avg_model.pt` and ECAPA512-LM `avg_model.pt` are each 38,708,805 bytes (38.709 MB) with different LFS oids (`c5659521b311ce284751b7a7e8897e9287b7b9131db00ad58f35807b49515f6a` and `c4c3cdaae5aba872ea888c904f5f4fd9fa41651ec072b1ebf40d611eb93e8d3e`). ECAPA1024 checkpoint files are each 72,613,701 bytes (72.614 MB). — same Hugging Face tree URLs as the ONNX rows
- The `modelscope` heading in `docs/pretrained.md` links the English ONNX files to `https://wenet.org.cn/downloads?models=wespeaker&version=<filename>`, including `voxceleb_resnet34.onnx`, `voxceleb_resnet34_LM.onnx`, `voxceleb_ECAPA512.onnx`, and `voxceleb_ECAPA512_LM.onnx`. ECAPA512_DINO has a `.zip` checkpoint link and no `.onnx` link. W2V-BERT rows have runtime ONNX `-`. SimAM ResNet ONNX links on that table use `wenet.org.cn` filenames `voxblink2_samresnet34.onnx`, `voxblink2_samresnet34_ft.onnx`, `voxblink2_samresnet100.onnx`, and `voxblink2_samresnet100_ft.onnx`. Those SimAM files are absent from the Hugging Face table. — [docs/pretrained.md](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/docs/pretrained.md)
- A third-party GitHub release, `k2-fsa/sherpa-onnx` tag `speaker-recongition-models` (published 2023-12-08), says each model has its own licence and lists WeSpeaker filenames with these displayed sizes: `wespeaker_en_voxceleb_resnet34.onnx` 25.3 MB, `wespeaker_en_voxceleb_resnet34_LM.onnx` 25.3 MB, `wespeaker_en_voxceleb_resnet152_LM.onnx` 75.5 MB, `wespeaker_en_voxceleb_resnet221_LM.onnx` 90.6 MB, `wespeaker_en_voxceleb_resnet293_LM.onnx` 109.0 MB, `wespeaker_en_voxceleb_CAM++.onnx` 27.9 MB, `wespeaker_en_voxceleb_CAM++_LM.onnx` 27.9 MB, plus CN-Celeb ResNet34 files at 25.3 MB. — [sherpa-onnx speaker-recongition-models](https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-recongition-models)

### Inferences
- The official distribution channels for these checkpoints are the Hugging Face `Wespeaker` repos and the `wenet.org.cn` links in `docs/pretrained.md`. The GitHub release assets are source tags only.
- `Wespeaker/wespeaker-resnet34-LM` is an alias of `Wespeaker/wespeaker-voxceleb-resnet34-LM`. The ECAPA512-LM repo id does not contain the string `voxceleb`. The ECAPA512 repo id does.
- Equal byte length does not mean equal files. ECAPA512 and ECAPA512-LM ONNX objects have the same size and different SHA-256 values. The same is true of their `avg_model.pt` files and of the two ResNet34 checkpoint files.
- The sherpa-onnx “25.3 MB” figure for ResNet34 matches the Hugging Face file’s 25.305 MiB, not its 26.534 decimal MB. That release uses different filenames and is not a `wenet-e2e/wespeaker` release.

### Gaps
- Byte size of the `wenet.org.cn` copies was not retrieved. Whether those bytes match the Hugging Face SHA-256 values is unknown.
- SHA-256 for the two ECAPA1024 ONNX files was not recorded. They have equal size. Whether they are the same object is unknown.
- Sizes for ResNet152, ResNet221, ResNet293, CAM++, Gemini, CN-Celeb, and SimAM ONNX files were not retrieved from Hugging Face or `wenet.org.cn` in this pass. The sherpa-onnx page prints sizes only for the filenames listed above.
- The sherpa-onnx asset table in the retrieved excerpt did not show an ECAPA WeSpeaker filename. The full asset list was not re-read, so absence of ECAPA from that release is unknown.
- `Wespeaker/wespeaker-voxlink2-samresnet34_ft` appears in the author list and is not linked from the Hugging Face table in `docs/pretrained.md`. Its files were not listed.

## What is the licence, and is there an NC clause?

### Takeaway
The toolkit code is Apache License 2.0. The project says a VoxCeleb pretrained model follows Creative Commons Attribution 4.0. That named licence is not a NonCommercial licence. The VoxCeleb download page also says the dataset is available for research purposes. Some Hugging Face repos are tagged `apache-2.0` instead of `cc-by-4.0`.

### Cited Findings
- The repo file `LICENSE` is the Apache License, Version 2.0, January 2004, `http://www.apache.org/licenses/`. The copyright grant in section 2 says: “each Contributor hereby grants to You a perpetual, worldwide, non-exclusive, no-charge, royalty-free, irrevocable copyright license to reproduce, prepare Derivative Works of, publicly display, publicly perform, sublicense, and distribute the Work and such Derivative Works in Source or Object form.” Section 3 grants a patent licence “to make, have made, use, offer to sell, sell, import, and otherwise transfer the Work,” with a litigation-termination condition. The fetched text of sections 1 through 9 and the appendix contains no “non-commercial” or “NC” restriction. — [LICENSE](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/LICENSE)
- The GitHub repo metadata says `License: Apache License 2.0`. — [wenet-e2e/wespeaker](https://github.com/wenet-e2e/wespeaker/)
- `infer_onnx.py`, `fbank.h`, `feature_pipeline.h`, `feature_pipeline.cc`, `speaker_engine.cc`, `onnx_speaker_model.cc`, and `extract_emb_main.cc` each carry an Apache-2.0 copyright header. — [infer_onnx.py](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/wespeaker/bin/infer_onnx.py), [speaker_engine.cc](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/runtime/core/speaker/speaker_engine.cc)
- Model licence in the same pretrained page: “The pretrained model in WeNet follows the license of it's corresponding dataset. For example, the pretrained model on VoxCeleb follows ` Creative Commons Attribution 4.0 International License. `, since it is used as license of the VoxCeleb dataset, see https://mm.kaist.ac.kr/datasets/voxceleb/.” — [docs/pretrained.md](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/docs/pretrained.md)
- The page that sentence cites says: “The VoxCeleb dataset is available to download for research purposes under a Creative Commons Attribution 4.0 International License.” The HTML links that name to `https://creativecommons.org/licenses/by/4.0/` and says: “The copyright remains with the original owners of the video.” It points “a complete version of the license” at `files/license.txt`. — [KAIST VoxCeleb page](https://mm.kaist.ac.kr/datasets/voxceleb/)
- `license.txt` says: “The data is covered under a Creative Commons Attribution 4.0 International license (Please read the license terms here. https://creativecommons.org/licenses/by/4.0/).” It also says: “Downloading this dataset implies agreement to follow the same conditions for any modification and/or re-distribution of the dataset in any form.” It says the copyright of the original and cropped videos “remains with the original owners.” The fetched `license.txt` has an “AS IS” disclaimer and citation requests. It does not contain the words “research purposes,” “non-commercial,” or “NC.” — [VoxCeleb license.txt](https://mm.kaist.ac.kr/datasets/voxceleb/files/license.txt)
- The CC BY 4.0 deed says: “Share — copy and redistribute the material in any medium or format for any purpose, even commercially.” It says: “Adapt — remix, transform, and build upon the material for any purpose, even commercially.” Attribution requires appropriate credit, a link to the licence, and an indication of changes. It also says: “This deed highlights only some of the key features and terms of the actual license. It is not a license and has no legal value.” — [CC BY 4.0 deed](https://creativecommons.org/licenses/by/4.0/deed.en)
- Hugging Face model cards for the two large-margin English models set `license: cc-by-4.0`. The ResNet34-LM card says: “Official model provided by Wespeaker project, ResNet34 based r-vector (After large margin finetune).” The ECAPA512-LM card says: “Official model provided by Wespeaker project, ECAPA-TDNN based x-vector (After large margin finetune).” Both say: “The model is trained on VoxCeleb2 Dev dataset, containing 5994 speakers.” API tags include `license:cc-by-4.0`. — [ResNet34-LM README](https://huggingface.co/Wespeaker/wespeaker-voxceleb-resnet34-LM/raw/main/README.md), [ECAPA512-LM README](https://huggingface.co/Wespeaker/wespeaker-ecapa-tdnn512-LM/raw/main/README.md)
- These Hugging Face READMEs consist only of `license: apache-2.0`: `Wespeaker/wespeaker-voxceleb-resnet34`, `Wespeaker/wespeaker-voxceleb-ecapa-tdnn512`, and `Wespeaker/wespeaker-voxceleb-ecapa-tdnn1024-LM`. Their API `cardData.license` is `apache-2.0`. — [ResNet34 README](https://huggingface.co/Wespeaker/wespeaker-voxceleb-resnet34/raw/main/README.md), [ECAPA512 README](https://huggingface.co/Wespeaker/wespeaker-voxceleb-ecapa-tdnn512/raw/main/README.md), [ECAPA1024-LM README](https://huggingface.co/Wespeaker/wespeaker-voxceleb-ecapa-tdnn1024-LM/raw/main/README.md), [HF model API ResNet34](https://huggingface.co/api/models/Wespeaker/wespeaker-voxceleb-resnet34), [HF model API ECAPA1024-LM](https://huggingface.co/api/models/Wespeaker/wespeaker-voxceleb-ecapa-tdnn1024-LM)
- The fetched text of the Oxford VoxCeleb homepage did not include a licence sentence. — [Oxford VoxCeleb](https://www.robots.ox.ac.uk/~vgg/data/voxceleb/)

### Inferences
- Apache-2.0 on the code, as quoted, is a commercial-use grant with attribution and notice conditions. It is not an NC licence.
- The model licence the WeSpeaker docs name is CC BY 4.0, not CC BY-NC. The deed’s commercial-use lines match that name. The deed says it has no legal value, so the operative text is the CC BY 4.0 legal code plus whatever extra conditions VoxCeleb adds.
- The KAIST HTML sentence “available to download for research purposes” and the CC BY 4.0 commercial grant are both on the record. They are not the same sentence. `license.txt` does not repeat “research purposes.” A commercial-product decision cannot treat one of those sentences as cancelling the other without a legal reading. This note does not make that reading.
- Hugging Face metadata is inconsistent across official repos: ResNet34-LM and ECAPA512-LM say `cc-by-4.0`; ResNet34, ECAPA512, and ECAPA1024-LM say `apache-2.0` and supply no other licence prose. The pretrained-model page says dataset licence for “the pretrained model on VoxCeleb,” which covers both the LM and non-LM VoxCeleb rows.

### Gaps
- The CC BY 4.0 legal code, as distinct from the deed, was not fetched in this pass.
- No WeSpeaker page states a separate licence for the ONNX bytes as opposed to the checkpoint.
- No page states an NC clause for these VoxCeleb weights. Absence of that word in the fetched files is not a law firm opinion.
- CN-Celeb and VoxBlink2 dataset licences were not opened. The docs say each pretrained model follows its dataset licence. Those datasets are outside the English VoxCeleb decision, and their terms are unknown here.
- The Oxford homepage fetch did not show a licence block. A different Oxford URL may still state one. That page was not fetched.

## What is the VoxCeleb1-O EER for the matching models?

### Takeaway
The published numbers are EER in percent on `vox1-O-clean`, from cosine scoring with VoxCeleb2-dev mean subtraction. ResNet34-LM is 0.797 without AS-Norm and 0.723 with AS-Norm. ECAPA-TDNN 512-LM is 0.878 without AS-Norm and 0.782 with AS-Norm. `LM` in the table is large-margin fine-tuning, not a language model. These columns are not VoxCeleb1-E, VoxCeleb1-H, or a VoxCeleb2 test set.

### Cited Findings
- The VoxCeleb2 recipe results header says: “Setup: fbank80, num_frms200, epoch150, ArcMargin, aug_prob0.6, speed_perturb (no spec_aug).” It says: “Scoring: cosine (sub mean of vox2_dev), AS-Norm, QMF.” It says: “Metric: EER(%).” An update dated 2022-07-19 says the recipe added “large margin fine-tuning strategy (LM).” — [examples/voxceleb/v2/README.md](https://github.com/wenet-e2e/wespeaker/blob/master/examples/voxceleb/v2/README.md)
- Quoted rows for the architectures whose names match the ONNX configs. Values are EER(%), columns `vox1-O-clean`, `vox1-E-clean`, `vox1-H-clean`.

  `ResNet34-TSTP-emb256`, 6.63M params, 4.55G flops:

  | LM | AS-Norm | QMF | vox1-O-clean | vox1-E-clean | vox1-H-clean |
  | --- | --- | --- | ---: | ---: | ---: |
  | × | × | × | 0.867 | 1.049 | 1.959 |
  | × | √ | × | 0.787 | 0.964 | 1.726 |
  | × | √ | √ | 0.718 | 0.911 | 1.606 |
  | √ | × | × | 0.797 | 0.937 | 1.695 |
  | √ | √ | × | 0.723 | 0.867 | 1.532 |
  | √ | √ | √ | 0.659 | 0.821 | 1.437 |

  `ECAPA_TDNN_GLOB_c512-ASTP-emb192`, 6.19M params, 1.04G flops:

  | LM | AS-Norm | QMF | vox1-O-clean | vox1-E-clean | vox1-H-clean |
  | --- | --- | --- | ---: | ---: | ---: |
  | × | × | × | 1.069 | 1.209 | 2.310 |
  | × | √ | × | 0.957 | 1.128 | 2.105 |
  | √ | × | × | 0.878 | 1.072 | 2.007 |
  | √ | √ | × | 0.782 | 1.005 | 1.824 |

  `ECAPA_TDNN_GLOB_c1024-ASTP-emb192`, 14.65M params, 2.65G flops, LM √ and AS-Norm √ and QMF ×: 0.728, 0.929, 1.721. The same model with QMF √: 0.707, 0.894, 1.615. — [examples/voxceleb/v2/README.md](https://github.com/wenet-e2e/wespeaker/blob/master/examples/voxceleb/v2/README.md)
- The ECAPA512 block has no QMF √ row. The ResNet34 and ECAPA1024 blocks do. — [examples/voxceleb/v2/README.md](https://github.com/wenet-e2e/wespeaker/blob/master/examples/voxceleb/v2/README.md)
- The ResNet34-LM model card repeats the ResNet34 rows for LM and AS-Norm and omits the QMF column. Its four `vox1-O-clean` numbers are 0.867, 0.787, 0.797, and 0.723. The ECAPA512-LM card repeats 1.069, 0.957, 0.878, and 0.782. Those match the recipe rows where QMF is ×. — [ResNet34-LM README](https://huggingface.co/Wespeaker/wespeaker-voxceleb-resnet34-LM/raw/main/README.md), [ECAPA512-LM README](https://huggingface.co/Wespeaker/wespeaker-ecapa-tdnn512-LM/raw/main/README.md)
- The recipe says PLDA is “inferior to the simple cosine scoring under the margin based setting.” For “ResNet34 (large margin, no asnorm)” it reports PLDA EER 1.207 on `vox1-O-clean`, 1.350 on `vox1-E-clean`, and 2.528 on `vox1-H-clean`. — [examples/voxceleb/v2/README.md](https://github.com/wenet-e2e/wespeaker/blob/master/examples/voxceleb/v2/README.md)
- The KAIST VoxCeleb page lists separate trial files: “VoxCeleb1 (original),” “VoxCeleb1 (cleaned),” and original and cleaned lists for VoxCeleb1-H and VoxCeleb1-E. It says VoxCeleb1-E and VoxCeleb1-H “are drawn from the VoxCeleb1 training set.” — [KAIST VoxCeleb page](https://mm.kaist.ac.kr/datasets/voxceleb/)
- The ResNet34-LM Hugging Face config names `model: ResNet34`, `embed_dim: 256`, `pooling_func: TSTP`, `feat_dim: 80`, `do_lm: true`, `num_frms: 600`, margin 0.5, and `train_data: data/vox2_dev/shard.list`. Its `checkpoint` path contains `-LM`. — [ResNet34-LM config.yaml](https://huggingface.co/Wespeaker/wespeaker-voxceleb-resnet34-LM/raw/main/config.yaml)
- The ECAPA512-LM Hugging Face config names `model: ECAPA_TDNN_GLOB_c512`, `embed_dim: 192`, `pooling_func: ASTP`, `feat_dim: 80`, and `train_data: data/vox2_dev/shard.list`. The fetched YAML has `num_epochs: 150`, `num_frms: 200`, `final_margin: 0.2`, and no `do_lm` key. Its git blob id is `7b49c053fd7bc91747d41e394282c5ec533081a2`, the same id as `config.yaml` in `Wespeaker/wespeaker-voxceleb-ecapa-tdnn512`. — [ECAPA512-LM config.yaml](https://huggingface.co/Wespeaker/wespeaker-ecapa-tdnn512-LM/raw/main/config.yaml), [HF tree ECAPA512](https://huggingface.co/api/models/Wespeaker/wespeaker-voxceleb-ecapa-tdnn512/tree/main), [HF tree ECAPA512-LM](https://huggingface.co/api/models/Wespeaker/wespeaker-ecapa-tdnn512-LM/tree/main)
- The recipe file `conf/ecapa_tdnn_lm.yaml` is titled “Large margin fine-tuning configuration,” sets `do_lm: True`, `num_frms: 600`, `num_epochs: 5`, and margin 0.5, and keeps `model: ECAPA_TDNN_GLOB_c512` with `embed_dim: 192`. — [ecapa_tdnn_lm.yaml](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/examples/voxceleb/v2/conf/ecapa_tdnn_lm.yaml)
- `docs/pretrained.md` says the ONNX runtime model is exported from the checkpoint model. It does not print an EER. — [docs/pretrained.md](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/docs/pretrained.md)

### Inferences
- The ONNX names line up with the table names through the shipped configs and cards: `voxceleb_resnet34_LM.onnx` with `ResNet34-TSTP-emb256` after LM, and `voxceleb_ECAPA512_LM.onnx` with `ECAPA_TDNN_GLOB_c512-ASTP-emb192` after LM. ECAPA1024 ONNX exists and the table has a separate ECAPA1024 row. The 512 and 1024 EERs are different numbers.
- The header applies cosine and VoxCeleb2-dev mean subtraction to this results section. AS-Norm and QMF are additional columns. The LM √ / AS-Norm × / QMF × row is the large-margin model scored by that cosine setup without AS-Norm and without QMF.
- `vox1-O-clean` is the cleaned VoxCeleb1 original-protocol list, not the VoxCeleb1-E list and not the VoxCeleb1-H list. VoxCeleb2 Dev is the training set named on the model cards (5994 speakers). The Oxford page describes VoxCeleb2 as more than 1,000,000 utterances from 6112 celebrities, which is the full set rather than the 5994-speaker dev split. — [Oxford VoxCeleb](https://www.robots.ox.ac.uk/~vgg/data/voxceleb/)
- The ECAPA512-LM repo asserts large-margin fine-tuning in the README, and its ONNX SHA-256 differs from the non-LM ONNX. The `config.yaml` shipped beside that ONNX is byte-identical to the non-LM config and does not contain the LM recipe fields. The README and the bundled config disagree. The weights were not compared with a training checkpoint beyond the file hashes.

### Gaps
- No page states an EER measured on the ONNX file itself. The table is the recipe result. The docs say the ONNX is an export of the checkpoint. An export-to-EER delta is unknown.
- No `vox1-O` column without the `-clean` suffix appears in this table. EER on the original, not cleaned, VoxCeleb1-O list is unknown here.
- No VoxCeleb2 test EER appears in this table. VoxCeleb2 in these sources is the training data.
- The results header does not state trial count, minDCF, or the chunk length used for these EER numbers. A current root-README minDCF was not re-fetched. Older secondary snippets that pair 0.723% with a minDCF were not used.
- The recipe does not say whether the EER used the C++ runtime’s default 2-second chunk average. That default is a runtime flag, documented in the next section, and is not stated as the evaluation protocol.

## What are the ONNX inputs and the feature pipeline?

### Takeaway
The two inspected large-margin ONNX files take one input, `feats`, rank 3, shape `[B, T, 80]`, and one output, `embs`. ResNet34-LM emits 256 dimensions. ECAPA512-LM’s linear layer emits 192. Both graphs subtract a `mean_vec` that is all zeros. The feature front end is 80-dim log fbank, 25 ms window, 10 ms shift, Hamming window, pre-emphasis 0.97, and cepstral mean subtraction without variance normalisation.

### Cited Findings
- `wespeaker/bin/export_onnx.py` exports opset 14 with `input_names=['feats']`, `output_names=['embs']`, and, when `--num_frames` is left at its default `-1`, dynamic axes `feats` batch `B` and time `T`, and `embs` batch `B`. The dummy tensor is `torch.ones(1, num_frms, feat_dim)` with `feat_dim` from `model_args`, default 80. If `--mean_vec` is omitted, the script uses `torch.zeros(embed_dim)`. The forward path returns `embeds - self.mean_vec`. — [export_onnx.py](https://github.com/wenet-e2e/wespeaker/blob/master/wespeaker/bin/export_onnx.py)
- Loaded `voxceleb_resnet34_LM.onnx` (26,530,309 bytes from `Wespeaker/wespeaker-voxceleb-resnet34-LM`): IR version 7, opset `ai.onnx` 14, producer `pytorch` 1.10. Input `feats`, element type 1, shape `['B', 'T', 80]`. Output `embs`, element type 1, shape `['B', 256]`. First node is `Transpose` of `feats`. Last node is `Sub` of a `Gemm` and initializer `mean_vec`, writing `embs`. `model.seg_1.weight` shape is `(256, 5120)`. `mean_vec` shape is `(256,)`, dtype float32, min 0, max 0, L2 norm 0, all zeros. Node ops include Conv, Relu, ReduceMean, Gemm, and Sub. They do not include a spectrogram or mel op. — file resolved from [voxceleb_resnet34_LM.onnx](https://huggingface.co/Wespeaker/wespeaker-voxceleb-resnet34-LM/resolve/main/voxceleb_resnet34_LM.onnx)
- Loaded `voxceleb_ECAPA512_LM.onnx` (24,861,931 bytes from `Wespeaker/wespeaker-ecapa-tdnn512-LM`): IR version 7, opset `ai.onnx` 14, producer `pytorch` 1.12.1. Input `feats`, element type 1, shape `['B', 'T', 80]`. Output `embs`, element type 1, shape `['B', 'Subembs_dim_1']`. First node is `Transpose` of `feats`. Last node is `Sub` of a `Gemm` and `mean_vec`. `model.linear.weight` shape is `(192, 3072)`. `model.linear.bias` and `mean_vec` each have length 192. `mean_vec` is float32 and all zeros. Ops include Conv, BatchNormalization, Relu, Softmax, and Gemm. They do not include a spectrogram or mel op. — file resolved from [voxceleb_ECAPA512_LM.onnx](https://huggingface.co/Wespeaker/wespeaker-ecapa-tdnn512-LM/resolve/main/voxceleb_ECAPA512_LM.onnx)
- Python inference in `infer_onnx.py` reads a wav, multiplies the waveform by `1 << 15`, then calls `torchaudio.compliance.kaldi.fbank` with `num_mel_bins=80`, `frame_length=25`, `frame_shift=10`, `dither=0.0`, `sample_frequency` equal to the file rate, `window_type='hamming'`, and `use_energy=False`. It then does `mat - torch.mean(mat, dim=0)` and the comment says “CMN, without CVN.” The session runs `output_names=['embs']` and `input_feed={'feats': feats}` after `unsqueeze(0)`. The function does not pass `preemphasis_coefficient`, `low_freq`, or `high_freq`. — [infer_onnx.py](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/wespeaker/bin/infer_onnx.py)
- The pretrained page’s ONNX demo comment says the wav file is “16k.” — [docs/pretrained.md](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/docs/pretrained.md)
- torchaudio’s `kaldi.fbank` signature documents defaults `preemphasis_coefficient=0.97`, `low_freq=20.0`, `high_freq=0.0` (“if <= 0, offset from Nyquist”), `window_type='povey'`, `dither=0.0`, `use_energy=False`, `use_log_fbank=True`, `remove_dc_offset=True`, `snip_edges=True`, `sample_frequency=16000.0`, and `num_mel_bins=23`. Frame length and frame shift are in milliseconds. The return shape is `(m, num_mel_bins + use_energy)`. — [torchaudio.compliance.kaldi.fbank](https://pytorch.org/audio/stable/generated/torchaudio.compliance.kaldi.fbank.html)
- Training `compute_fbank` in `processor.py` also scales by `1 << 15` and calls `kaldi.fbank` with `window_type='hamming'` and `use_energy=False`. Its argument default is `dither=1.0`. `apply_cmvn` defaults to `norm_mean=True` and `norm_var=False`. — [processor.py](https://github.com/wenet-e2e/wespeaker/blob/master/wespeaker/dataset/processor.py)
- The VoxCeleb ResNet recipe config sets `resample_rate: 16000`, `num_frms: 200`, and `fbank_args` `num_mel_bins: 80`, `frame_shift: 10`, `frame_length: 25`, `dither: 1.0`. `model_args` set `feat_dim: 80`, `embed_dim: 256`, `pooling_func: "TSTP"`. — [resnet.yaml](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/examples/voxceleb/v2/conf/resnet.yaml)
- The VoxCeleb ECAPA recipe config sets the same fbank arguments and `resample_rate: 16000`, with `embed_dim: 192` and `pooling_func: "ASTP"`. — [ecapa_tdnn.yaml](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/examples/voxceleb/v2/conf/ecapa_tdnn.yaml)
- The shipped ResNet34-LM `config.yaml` repeats `num_mel_bins: 80`, `frame_length: 25`, `frame_shift: 10`, `dither: 1.0`, `feat_dim: 80`, `embed_dim: 256`. Its LM run uses `num_frms: 600`. The fetched YAML does not include `resample_rate`. — [ResNet34-LM config.yaml](https://huggingface.co/Wespeaker/wespeaker-voxceleb-resnet34-LM/raw/main/config.yaml)
- The shipped ECAPA512-LM `config.yaml` repeats `num_mel_bins: 80`, `frame_length: 25`, `frame_shift: 10`, `dither: 1.0`, `feat_dim: 80`, `embed_dim: 192`, `num_frms: 200`. The fetched YAML does not include `resample_rate`. — [ECAPA512-LM config.yaml](https://huggingface.co/Wespeaker/wespeaker-ecapa-tdnn512-LM/raw/main/config.yaml)
- Issue 421 asks why ONNX inference uses a Hamming window instead of Kaldi’s default Povey window. Maintainer reply on 2025-04-25: “We did not compare the results between hamming window and the default povey window. Models are trained using hamming window, so we use the same during inference.” — [wenet-e2e/wespeaker issue 421](https://github.com/wenet-e2e/wespeaker/issues/421)
- C++ `Fbank::Compute` applies dither only when `dither_ != 0`, removes DC, calls `PreEmphasis(0.97, &data)`, then `Hamming`. The constructor comment says “add hamming window.” Default `dither_` is `0.0`. Low frequency is hardcoded at 20 and high frequency at `sample_rate_ / 2`. Output is log mel energy. `FeaturePipelineConfig` sets frame length to `sample_rate / 1000 * 25` and frame shift to `sample_rate / 1000 * 10`. Its comments say “80 dim fbank” and “16k sample rate,” while the constructor arguments supply `num_bins` and `sample_rate`. `feature_pipeline.cc` pushes those fbank frames and does not subtract a cepstral mean. — [fbank.h](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/runtime/core/frontend/fbank.h), [feature_pipeline.h](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/runtime/core/frontend/feature_pipeline.h), [feature_pipeline.cc](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/runtime/core/frontend/feature_pipeline.cc)
- `SpeakerEngine::ApplyMean` subtracts the mean across frames of each chunk. `ExtractEmbedding` calls `ApplyMean` and then `ExtractEmbedding` on the speaker model. `OnnxSpeakerModel::ExtractEmbedding` builds a rank-3 tensor `{1, num_frames, feat_dim}` and runs the session. It checks that the session has one input and one output. — [speaker_engine.cc](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/runtime/core/speaker/speaker_engine.cc), [onnx_speaker_model.cc](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/runtime/core/speaker/onnx_speaker_model.cc)
- `extract_emb_main.cc` defaults: `fbank_dim` 80, `sample_rate` 16000, `embedding_size` 256, `samples_per_chunk` 32000. It checks `wav_reader.sample_rate() == 16000` with a literal, not with the flag. `SpeakerEngine` treats `per_chunk_samples_ <= 0` as full-utterance mode and any larger value as chunk averaging. The runtime doc’s example uses `--embedding_size 256` and `--samples_per_chunk 32000` for “2s,” and says `samples_per_chunk = -1` computes the embedding of the whole sentence. — [extract_emb_main.cc](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/runtime/core/bin/extract_emb_main.cc), [runtime documentation](https://wenet-e2e.github.io/wespeaker/runtime.html)
- C++ `CosineSimilarity` computes a cosine and then returns `(dot + 1.0) / 2.0`, with the comment “normalize: [-1, 1] => [0, 1].” — [speaker_engine.cc](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/runtime/core/speaker/speaker_engine.cc)

### Inferences
- Element type 1 on the graph inputs matches float32 initializers in the same files. The C++ runner also feeds `float`.
- ECAPA512-LM’s output value-info uses a symbolic last dimension, `Subembs_dim_1`. The `Gemm` weight `(192, 3072)` and the length-192 `mean_vec` fix the produced width at 192. The C++ flag default `embedding_size` 256 matches ResNet34 and does not match that width.
- Because both inspected `mean_vec` tensors are zeros, the `Sub` does not apply the VoxCeleb2-dev embedding mean used in the EER header. That mean subtraction remains a scoring step outside these two ONNX files. The exporter can bake a non-zero mean, and these two published files do not.
- Training configs set dither 1.0. `infer_onnx.py` and the C++ `Fbank` default use dither 0.0. The published EER setup line does not say which dither value was used at evaluation.
- `infer_onnx.py` does not pass pre-emphasis, so the torchaudio default 0.97 applies to that call. The C++ frontend hardcodes 0.97. Both official inference paths use a Hamming window. The maintainer states that training used Hamming.
- `infer_onnx.py` scores one whole file as one `feats` matrix. The C++ binary’s default `samples_per_chunk` of 32000 averages chunk embeddings. Those two official runners do not use the same time span unless the C++ flag is set to 0 or below.
- The C++ cosine helper maps cosine from `[-1, 1]` to `[0, 1]`. The EER table says “cosine” and does not mention that mapping. The table and the C++ helper are different code paths.

### Gaps
- The non-LM ResNet34, non-LM ECAPA512, and both ECAPA1024 ONNX graphs were not loaded. Their input names and `mean_vec` values are unknown beyond the shared exporter.
- The exact torchaudio version pinned by WeSpeaker at training time was not checked. The default pre-emphasis 0.97 is from the current stable torchaudio docs, and the C++ path hardcodes 0.97.
- The numeric VoxCeleb2-dev embedding mean used for the published cosine scores was not in the two ONNX files and was not downloaded as a separate vector.
- `extract_emb_main.cc` rejects any wav whose rate is not the literal 16000. Behaviour for 8 kHz or 44.1 kHz input is a hard check failure, not a documented resample inside that binary. The Python ONNX demo passes the file’s own rate into `kaldi.fbank` and does not show a resample.

## Does the ONNX include feature extraction?

### Takeaway
No. The shipped ResNet34-LM and ECAPA512-LM graphs expect Kaldi-style 80-bin log-mel filterbank features. Waveform scaling, framing, Hamming window, pre-emphasis, and mean normalisation happen before the ONNX session in both the Python demo and the C++ runtime.

### Cited Findings
- The exporter’s dummy input is a feature tensor of shape `[1, num_frms, feat_dim]`, not a waveform. The input name is `feats`. — [export_onnx.py](https://github.com/wenet-e2e/wespeaker/blob/master/wespeaker/bin/export_onnx.py)
- Both loaded graphs have a single input named `feats` with last dimension 80. The first node transposes `feats`. The op lists contain convolutions and pooling reductions and do not contain a spectrogram, FFT, or mel-filterbank op. — [voxceleb_resnet34_LM.onnx](https://huggingface.co/Wespeaker/wespeaker-voxceleb-resnet34-LM/resolve/main/voxceleb_resnet34_LM.onnx), [voxceleb_ECAPA512_LM.onnx](https://huggingface.co/Wespeaker/wespeaker-ecapa-tdnn512-LM/resolve/main/voxceleb_ECAPA512_LM.onnx)
- `infer_onnx.py` computes fbank and CMN, then calls the session with `feats`. — [infer_onnx.py](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/wespeaker/bin/infer_onnx.py)
- The C++ runtime computes fbank in `Fbank`, applies `ApplyMean`, and only then calls `OnnxSpeakerModel::ExtractEmbedding` with a `[1, frames, feat_dim]` tensor. — [speaker_engine.cc](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/runtime/core/speaker/speaker_engine.cc), [onnx_speaker_model.cc](https://raw.githubusercontent.com/wenet-e2e/wespeaker/master/runtime/core/speaker/onnx_speaker_model.cc)
- The runtime TensorRT note describes ONNX shapes as `BxTxF` and uses an example `feats:1x200x80`. It computes the frame count with `kaldi.fbank` outside the engine. — [runtime documentation](https://wenet-e2e.github.io/wespeaker/runtime.html)

### Inferences
- A product that ships only the ONNX file still needs a Kaldi-compatible 80-dim log-fbank front end: 16 kHz, scale samples to the int16 range, 25 ms Hamming window, 10 ms shift, pre-emphasis 0.97, no energy bin, and per-utterance mean subtraction. Variance normalisation is not part of the Python demo or of `ApplyMean`.
- The zero `mean_vec` inside the two LM graphs is an embedding-space constant, not a feature-side CMN vector. Feature CMN remains outside the file.

### Gaps
- Whether every other official ONNX in the pretrained table uses this same `feats` contract was not checked by loading those files. The current exporter and the C++ runner are written for that contract.
- “Kaldi-style” here means `torchaudio.compliance.kaldi.fbank` and the Wenet C++ port of Kaldi fbank. A byte-level match against Kaldi `compute-fbank-feats` for these settings was not run.
