# Answer model measurements

Warm calls are every call after the first call in that model and stage.
The first call is the cold sample. Cold n is 1, so there is no cold percentile.
Latency percentiles use warm calls that returned JSON. A timeout, a rate limit, or an HTTP error is not in the percentile.
Schema-valid uses the production Zod schema after coercePlan. Verifier pass uses verifyPlan with zero failure codes, among schema-valid plans.
Abstain correct is a plan-stage result. An invalid plan counts as an incorrect abstain.
Exact quote means the proposition text matches its quote after whitespace is collapsed.
One dispatch only. A schema repair does not run.

## plan, thinking off

| Model | TTFT p50 | Total p50 | Total p95 | Schema-valid | Verifier pass | Abstain correct | Exact quote | Gold quote | Rate limits | n |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gemini-3.5-flash-lite | 840 | 963 | 2076 | 93% (79–98, n=30) | 89% (73–96, n=28) | 100% (70–100, n=9) | 100% (83–100, n=19) | 90% (71–97, n=21) | 0 | 30 |
| nvidia/nemotron-3-nano-omni-30b-a3b-reasoning | 1012 | 1020 | 3113 | 100% (89–100, n=30) | 83% (66–93, n=30) | 100% (70–100, n=9) | 81% (57–93, n=16) | 62% (41–79, n=21) | 0 | 30 |
| nvidia/nemotron-3.5-lightning-30b-a3b | 485 | 1208 | 3345 | 100% (89–100, n=30) | 80% (63–90, n=30) | 100% (70–100, n=9) | 91% (73–98, n=23) | 86% (65–95, n=21) | 0 | 30 |
| nvidia/nemotron-3.5-bolt-e4b | 469 | 1468 | 2776 | 100% (89–100, n=30) | 87% (70–95, n=30) | 100% (70–100, n=9) | 100% (85–100, n=21) | 90% (71–97, n=21) | 0 | 30 |
| gemini-3-flash-preview | 1442 | 1516 | 4653 | 93% (78–98, n=29) | 85% (68–94, n=27) | 100% (68–100, n=8) | 100% (82–100, n=17) | 76% (55–89, n=21) | 1 | 29 |
| gemini-3.1-flash-lite | 1548 | 1549 | 8850 | 60% (42–75, n=30) | 83% (61–94, n=18) | 78% (45–94, n=9) | 100% (74–100, n=11) | 52% (32–72, n=21) | 0 | 30 |
| nvidia/nemotron-3.5-super-vl-120b-a12b | 379 | 1567 | 3943 | 100% (89–100, n=30) | 83% (66–93, n=30) | 100% (70–100, n=9) | 100% (85–100, n=21) | 100% (85–100, n=21) | 0 | 30 |
| claude-sonnet-5-5 | 799 | 1718 | 4329 | 100% (89–100, n=30) | 87% (70–95, n=30) | 100% (70–100, n=9) | 100% (85–100, n=21) | 100% (85–100, n=21) | 0 | 30 |
| claude-opus-5-5 | 1220 | 1938 | 4429 | 100% (89–100, n=30) | 87% (70–95, n=30) | 100% (70–100, n=9) | 100% (85–100, n=21) | 100% (85–100, n=21) | 0 | 30 |
| claude-haiku-5-5 | 1827 | 1993 | 3992 | 100% (89–100, n=30) | 87% (70–95, n=30) | 100% (70–100, n=9) | 100% (85–100, n=21) | 95% (77–99, n=21) | 0 | 30 |
| claude-fable-5-2 | 1750 | 2601 | 10500 | 97% (83–99, n=30) | 100% (88–100, n=29) | 100% (70–100, n=9) | 100% (84–100, n=20) | 95% (77–99, n=21) | 0 | 30 |
| nvidia/nemotron-3-ultra-550b-a55b | 2753 | 2762 | 5420 | 100% (84–100, n=20) | 85% (64–95, n=20) | 100% (51–100, n=4) | 100% (80–100, n=15) | 94% (72–99, n=16) | 10 | 20 |
| poolside/laguna-xs-2.1 | 523 | 2838 | 7222 | 97% (83–99, n=30) | 86% (69–95, n=29) | 89% (57–98, n=9) | 100% (85–100, n=21) | 95% (77–99, n=21) | 0 | 30 |
| gemini-3.5-flash | 11082 | 11084 | 16689 | 53% (36–70, n=30) | 81% (57–93, n=16) | 44% (19–73, n=9) | 100% (70–100, n=9) | 38% (21–59, n=21) | 0 | 30 |
| minimaxai/minimax-m3.1-flash | 10057 | 11144 | 15635 | 58% (39–74, n=26) | 100% (80–100, n=15) | 50% (19–81, n=6) | 100% (76–100, n=12) | 60% (39–78, n=20) | 0 | 26 |
| gemini-2.5-flash-lite | — | — | — | 0% (0–11, n=30) | — | 0% (0–30, n=9) | — | 0% (0–15, n=21) | 0 | 30 |
| baidu/ernie-5.5-flash-preview:free | — | — | — | 100% (21–100, n=1) | 100% (21–100, n=1) | — | 100% (21–100, n=1) | 100% (21–100, n=1) | 0 | 1 |
| google/gemma-4-31b-it:free | — | — | — | — | — | — | — | — | 1 | 0 |
| z-ai/glm-5.3-flash | — | — | — | 0% (0–19, n=16) | — | 0% (0–56, n=3) | — | 0% (0–23, n=13) | 0 | 16 |
| recursive/flint-v1.0:free | — | — | — | 0% (0–79, n=1) | — | — | — | 0% (0–79, n=1) | 0 | 1 |
| particle-ai/particle-1:free | — | — | — | 100% (21–100, n=1) | 100% (21–100, n=1) | — | 100% (21–100, n=1) | 100% (21–100, n=1) | 0 | 1 |
| nvidia/nemotron-3.5-super-vl:free | — | — | — | 100% (21–100, n=1) | 100% (21–100, n=1) | — | 100% (21–100, n=1) | 100% (21–100, n=1) | 0 | 1 |
| nvidia/nemotron-3-ultra-550b-a55b:free | — | — | — | 100% (21–100, n=1) | 100% (21–100, n=1) | — | 100% (21–100, n=1) | 100% (21–100, n=1) | 0 | 1 |
| nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free | — | — | — | 100% (21–100, n=1) | 100% (21–100, n=1) | — | 100% (21–100, n=1) | 100% (21–100, n=1) | 0 | 1 |
| nvidia/nemotron-3.5-lightning:free | — | — | — | 0% (0–17, n=19) | — | 0% (0–39, n=6) | — | 0% (0–23, n=13) | 0 | 19 |
| gemini-2.5-flash | — | — | — | 0% (0–11, n=30) | — | 0% (0–30, n=9) | — | 0% (0–15, n=21) | 0 | 30 |
| google/gemma-4-26b-a4b-it:free | — | — | — | — | — | — | — | — | 3 | 0 |
| liquid/lfm-3-1.7b:free | — | — | — | 0% (0–12, n=27) | — | 0% (0–35, n=7) | — | 0% (0–16, n=20) | 3 | 27 |
| gemini-3.6-flash | — | — | — | 100% (21–100, n=1) | 100% (21–100, n=1) | — | — | 0% (0–79, n=1) | 0 | 1 |
| gemini-3.7-flash | — | — | — | 0% (0–79, n=1) | — | — | — | 0% (0–79, n=1) | 0 | 1 |
| gemini-3.8-flash | — | — | — | 0% (0–79, n=1) | — | — | — | 0% (0–79, n=1) | 0 | 1 |
| google/gemma-3-4b-it | — | — | — | 0% (0–79, n=1) | — | — | — | 0% (0–79, n=1) | 0 | 1 |
| google/gemma-3-12b-it | — | — | — | 0% (0–79, n=1) | — | — | — | 0% (0–79, n=1) | 0 | 1 |
| mistralai/mistral-large-4-1t-a52b | — | — | — | 0% (0–79, n=1) | — | — | — | 0% (0–79, n=1) | 0 | 1 |
| moonshotai/kimi-k3.1-pro | — | — | — | 0% (0–79, n=1) | — | — | — | 0% (0–79, n=1) | 0 | 1 |
| stepfun-ai/step-5-preview | — | — | — | 0% (0–79, n=1) | — | — | — | 0% (0–79, n=1) | 0 | 1 |

Cold total ms (first call): nvidia/nemotron-3-nano-omni-30b-a3b-reasoning 2566; nvidia/nemotron-3.5-lightning-30b-a3b 1091; nvidia/nemotron-3.5-bolt-e4b 1821; gemini-3-flash-preview 1836; nvidia/nemotron-3.5-super-vl-120b-a12b 1653; claude-sonnet-5-5 1086; claude-opus-5-5 1339; claude-haiku-5-5 1763; claude-fable-5-2 2181; nvidia/nemotron-3-ultra-550b-a55b 1607; poolside/laguna-xs-2.1 5422; minimaxai/minimax-m3.1-flash 8871; baidu/ernie-5.5-flash-preview:free 2248; particle-ai/particle-1:free 3327; nvidia/nemotron-3.5-super-vl:free 7937; nvidia/nemotron-3-ultra-550b-a55b:free 10409; nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free 7930; gemini-3.6-flash 8986.

## entail, thinking off

| Model | TTFT p50 | Total p50 | Total p95 | Schema-valid | Verifier pass | Abstain correct | Exact quote | Gold quote | Rate limits | n |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gemini-3.5-flash-lite | 632 | 638 | 821 | 100% (89–100, n=30) | 100% (89–100, n=30) | — | — | — | 0 | 30 |
| nvidia/nemotron-3-nano-omni-30b-a3b-reasoning | 634 | 645 | 1395 | 100% (89–100, n=30) | 17% (7–34, n=30) | — | — | — | 0 | 30 |
| nvidia/nemotron-3.5-super-vl-120b-a12b | 298 | 675 | 929 | 100% (89–100, n=30) | 100% (89–100, n=30) | — | — | — | 0 | 30 |
| nvidia/nemotron-3.5-lightning-30b-a3b | 454 | 773 | 1216 | 100% (89–100, n=30) | 97% (83–99, n=30) | — | — | — | 0 | 30 |
| poolside/laguna-xs-2.1 | 466 | 857 | 1633 | 100% (89–100, n=30) | 100% (89–100, n=30) | — | — | — | 0 | 30 |
| claude-sonnet-5-5 | 617 | 1026 | 1891 | 100% (89–100, n=30) | 100% (89–100, n=30) | — | — | — | 0 | 30 |
| nvidia/nemotron-3.5-bolt-e4b | 444 | 1027 | 1107 | 100% (89–100, n=30) | 97% (83–99, n=30) | — | — | — | 0 | 30 |
| claude-haiku-5-5 | 722 | 1064 | 2331 | 100% (89–100, n=30) | 97% (83–99, n=30) | — | — | — | 0 | 30 |
| claude-opus-5-5 | 630 | 1076 | 2117 | 100% (89–100, n=30) | 97% (83–99, n=30) | — | — | — | 0 | 30 |
| claude-fable-5-2 | 605 | 1133 | 2516 | 100% (89–100, n=30) | 97% (83–99, n=30) | — | — | — | 0 | 30 |
| gemini-3-flash-preview | 1100 | 1151 | 1593 | 92% (76–98, n=26) | 100% (86–100, n=24) | — | — | — | 4 | 26 |
| gemini-3.1-flash-lite | 1388 | 1427 | 8493 | 77% (59–88, n=30) | 100% (86–100, n=23) | — | — | — | 0 | 30 |
| gemini-3.5-flash | 1647 | 1710 | 8482 | 47% (30–64, n=30) | 100% (78–100, n=14) | — | — | — | 0 | 30 |
| nvidia/nemotron-3-ultra-550b-a55b | 2264 | 2269 | 4491 | 100% (82–100, n=17) | 100% (82–100, n=17) | — | — | — | 13 | 17 |
| gemini-2.5-flash-lite | — | — | — | 0% (0–11, n=30) | — | — | — | — | 0 | 30 |
| gemini-2.5-flash | — | — | — | 0% (0–11, n=30) | — | — | — | — | 0 | 30 |
| google/gemma-4-26b-a4b-it:free | — | — | — | — | — | — | — | — | 3 | 0 |
| liquid/lfm-3-1.7b:free | — | — | — | 0% (0–56, n=3) | — | — | — | — | 0 | 3 |
| minimaxai/minimax-m3.1-flash | — | — | — | 0% (0–39, n=6) | — | — | — | — | 0 | 6 |

Cold total ms (first call): gemini-3.5-flash-lite 614; nvidia/nemotron-3-nano-omni-30b-a3b-reasoning 626; nvidia/nemotron-3.5-super-vl-120b-a12b 607; nvidia/nemotron-3.5-lightning-30b-a3b 670; poolside/laguna-xs-2.1 755; claude-sonnet-5-5 1137; nvidia/nemotron-3.5-bolt-e4b 1024; claude-haiku-5-5 1195; claude-opus-5-5 947; claude-fable-5-2 1027; gemini-3-flash-preview 1171; gemini-3.1-flash-lite 887; gemini-3.5-flash 6638.

## entail, thinking on

| Model | TTFT p50 | Total p50 | Total p95 | Schema-valid | Verifier pass | Abstain correct | Exact quote | Gold quote | Rate limits | n |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gemini-3.5-flash-lite | 738 | 758 | 944 | 100% (89–100, n=30) | 100% (89–100, n=30) | — | — | — | 0 | 30 |
| poolside/laguna-xs-2.1 | 372 | 838 | 2371 | 100% (89–100, n=30) | 100% (89–100, n=30) | — | — | — | 0 | 30 |
| gemini-3.5-flash | 3246 | 3248 | 3248 | 100% (21–100, n=1) | 100% (21–100, n=1) | — | — | — | 4 | 1 |
| nvidia/nemotron-3-ultra-550b-a55b | 6438 | 6579 | 9662 | 80% (55–93, n=15) | 100% (76–100, n=12) | — | — | — | 11 | 15 |
| gemini-2.5-flash-lite | — | — | — | 0% (0–11, n=30) | — | — | — | — | 0 | 30 |
| nvidia/nemotron-3.5-lightning-30b-a3b | — | — | — | 0% (0–11, n=30) | — | — | — | — | 0 | 30 |

Cold total ms (first call): gemini-3.5-flash-lite 909; poolside/laguna-xs-2.1 719; nvidia/nemotron-3-ultra-550b-a55b 7837.

## style, thinking off

| Model | TTFT p50 | Total p50 | Total p95 | Schema-valid | Verifier pass | Abstain correct | Exact quote | Gold quote | Rate limits | n |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| nvidia/nemotron-3.5-super-vl-120b-a12b | 269 | 741 | 1593 | 100% (89–100, n=30) | 3% (1–17, n=30) | — | 30% (17–48, n=30) | — | 0 | 30 |
| gemini-3.5-flash-lite | 697 | 786 | 1434 | 92% (76–98, n=26) | 17% (7–36, n=24) | — | 50% (31–69, n=24) | — | 4 | 26 |
| nvidia/nemotron-3.5-lightning-30b-a3b | 459 | 807 | 1662 | 100% (89–100, n=30) | 13% (5–30, n=30) | — | 33% (19–51, n=30) | — | 0 | 30 |
| nvidia/nemotron-3-nano-omni-30b-a3b-reasoning | 830 | 842 | 1305 | 100% (89–100, n=30) | 13% (5–30, n=30) | — | 27% (14–44, n=30) | — | 0 | 30 |
| nvidia/nemotron-3.5-bolt-e4b | 453 | 852 | 1036 | 100% (89–100, n=30) | 0% (0–11, n=30) | — | 3% (1–17, n=30) | — | 0 | 30 |
| poolside/laguna-xs-2.1 | 398 | 931 | 1623 | 97% (83–99, n=30) | 17% (8–35, n=29) | — | 34% (20–53, n=29) | — | 0 | 30 |
| gemini-3.1-flash-lite | 943 | 959 | 4829 | 63% (46–78, n=30) | 11% (3–31, n=19) | — | 37% (19–59, n=19) | — | 0 | 30 |
| gemini-3.5-flash | 947 | 1076 | 1699 | 82% (64–92, n=28) | 61% (41–78, n=23) | — | 96% (79–99, n=23) | — | 2 | 28 |
| gemini-3-flash-preview | 1112 | 1170 | 1458 | 100% (85–100, n=22) | 0% (0–15, n=22) | — | 9% (3–28, n=22) | — | 8 | 22 |
| nvidia/nemotron-3-ultra-550b-a55b | 1572 | 1578 | 2654 | 100% (81–100, n=16) | 0% (0–19, n=16) | — | 13% (3–36, n=16) | — | 9 | 16 |
| claude-haiku-5-5 | 3024 | 3190 | 3971 | 87% (70–95, n=30) | 4% (1–19, n=26) | — | 23% (11–42, n=26) | — | 0 | 30 |
| claude-sonnet-5-5 | 3161 | 3592 | 5330 | 100% (89–100, n=30) | 3% (1–17, n=30) | — | 20% (10–37, n=30) | — | 0 | 30 |
| claude-opus-5-5 | 3938 | 4294 | 5678 | 100% (89–100, n=30) | 10% (3–26, n=30) | — | 13% (5–30, n=30) | — | 0 | 30 |
| claude-fable-5-2 | 5015 | 5440 | 7179 | 43% (27–61, n=30) | 15% (4–42, n=13) | — | 23% (8–50, n=13) | — | 0 | 30 |
| gemini-2.5-flash-lite | — | — | — | 0% (0–11, n=30) | — | — | — | — | 0 | 30 |
| gemini-2.5-flash | — | — | — | 0% (0–11, n=30) | — | — | — | — | 0 | 30 |
| google/gemma-4-26b-a4b-it:free | — | — | — | — | — | — | — | — | 3 | 0 |
| minimaxai/minimax-m3.1-flash | — | — | — | 0% (0–39, n=6) | — | — | — | — | 0 | 6 |

Cold total ms (first call): nvidia/nemotron-3.5-super-vl-120b-a12b 953; gemini-3.5-flash-lite 929; nvidia/nemotron-3.5-lightning-30b-a3b 936; nvidia/nemotron-3-nano-omni-30b-a3b-reasoning 2279; nvidia/nemotron-3.5-bolt-e4b 858; poolside/laguna-xs-2.1 1149; gemini-3.5-flash 1060; claude-haiku-5-5 2577; claude-sonnet-5-5 3571; claude-opus-5-5 3823.

## style, thinking on

| Model | TTFT p50 | Total p50 | Total p95 | Schema-valid | Verifier pass | Abstain correct | Exact quote | Gold quote | Rate limits | n |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gemini-3.5-flash-lite | 641 | 737 | 959 | 100% (89–100, n=30) | 17% (7–34, n=30) | — | 43% (27–61, n=30) | — | 0 | 30 |
| poolside/laguna-xs-2.1 | 388 | 1057 | 1992 | 100% (89–100, n=30) | 10% (3–26, n=30) | — | 23% (12–41, n=30) | — | 0 | 30 |
| gemini-2.5-flash-lite | — | — | — | 0% (0–66, n=2) | — | — | — | — | 3 | 2 |
| nvidia/nemotron-3.5-lightning-30b-a3b | — | — | — | 0% (0–28, n=10) | — | — | — | — | 0 | 10 |
| gemini-3.5-flash | — | — | — | — | — | — | — | — | 3 | 0 |
| nvidia/nemotron-3-ultra-550b-a55b | — | — | — | 0% (0–79, n=1) | — | — | — | — | 4 | 1 |

Cold total ms (first call): gemini-3.5-flash-lite 1067; poolside/laguna-xs-2.1 1196.

## Extractive gate

Questions: 30.
Gate pass: 33% (19–51, n=30).
Relevant given a pass: 60% (31–83, n=10).
Wrong sentence given a pass: 40% (17–69, n=10).
Query embed p50 321 ms. Query embed p95 464 ms.
Passage vectors are embedded once and are not in this time. The gate uses lexical overlap and cosine on subject-authored sentences.

## Streamed plan, first proposition

| Model | p1 p50 | p1 verified | Plan total p50 |
| --- | ---: | ---: | ---: |
| gemini-3.5-flash-lite | 973 | 57% (39–73, n=28) | 963 |
| nvidia/nemotron-3-nano-omni-30b-a3b-reasoning | 1631 | 43% (27–61, n=30) | 1020 |
| nvidia/nemotron-3.5-lightning-30b-a3b | 1140 | 63% (46–78, n=30) | 1208 |
| nvidia/nemotron-3.5-bolt-e4b | 1507 | 57% (39–73, n=30) | 1468 |
| gemini-3-flash-preview | 1593 | 48% (31–66, n=27) | 1516 |
| gemini-3.1-flash-lite | 1418 | 44% (25–66, n=18) | 1549 |
| nvidia/nemotron-3.5-super-vl-120b-a12b | 1235 | 57% (39–73, n=30) | 1567 |
| claude-sonnet-5-5 | 2111 | 60% (42–75, n=30) | 1718 |
| claude-opus-5-5 | 2491 | 60% (42–75, n=30) | 1938 |
| claude-haiku-5-5 | 2585 | 60% (42–75, n=30) | 1993 |
| claude-fable-5-2 | 3041 | 69% (51–83, n=29) | 2601 |
| nvidia/nemotron-3-ultra-550b-a55b | 3063 | 65% (43–82, n=20) | 2762 |
| poolside/laguna-xs-2.1 | 2454 | 59% (41–74, n=29) | 2838 |
| gemini-3.5-flash | 10860 | 38% (18–61, n=16) | 11084 |
| minimaxai/minimax-m3.1-flash | 10956 | 80% (55–93, n=15) | 11144 |
