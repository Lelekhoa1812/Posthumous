# Critique: answer style, idiolect and persona realism

Angle: will the memorial twin sound like this person talking to this listener, or like a polite assistant reading notes? Judged against PersonaChat/LIGHT-style persona consistency, CharacterEval/RoleBench/InCharacter role-play metrics, stylometry and TTM-style fact–style separation, faithful QA (FActScore, RARR, self-RAG), and grief-tech ethics ([Hollanek & Nowaczyk-Basińska 2024](https://link.springer.com/article/10.1007/s13347-024-00744-w)). Products: [HereAfter AI](https://www.wunc.org/2024-02-22/immortalized-podcast-transcript) (pre-recorded selection), [StoryFile](https://dot.la/storyfile-ai-talk-to-dead-people-2657797613.html) (curated interactive video), [Replika](https://replika.com/) and Character.ai (open generative persona; high style, weak grounding).

Repository state (2026-12-23): `packages/voice` ships; `packages/memory` has an idiolect builder and `StyleProfileSchema`; `packages/answer/src/compose.ts` (684 lines), `packages/answer/src/style.ts` (337 lines), `packages/answer/src/turn.ts` implement the full pipeline: narrator draft (`COMPOSE_PROMPT` v12), server drift checks (`composeProblems`), entailment reading (`composeCheckProbs`), template style (`templateLine`), address terms (`addressAllowed`), signature phrases (`signatureAllowed`), hard drift validation (`driftReasons`), and `presentLines` with `planVoice` (cat-ONLY originals never enter TTS). `packages/services/src/talk.ts` wires `composeAnswer` + `appendNarrator` into `runTalkTurn`. Two-hop planning exists (`packages/answer/src/resolve-two-hop.ts`, `person-block.ts`, `two-hop-pack.ts`, `trap.ts`).

---

## 1. Verdict

**Maturity for answer style and persona realism: ~12%.**

The spec and research notes are near world-class. Executable style at runtime is not. Voice cloning exists; speaking **as** the person from verified evidence does not.

**Single biggest gap:** there is no implemented bridge from `StyleProfile` + per-listener address map → verified sentences on the wire. [`packages/answer/src/style.ts`] implements `templateLine`, `addressAllowed`, `signatureAllowed`, `driftReasons`, `presentLines`, and `composeStyle` so sentence 1 is a deterministic template driven by `StyleProfile` + per-listener address map, later sentences may use bounded model styling with hard drift discard, and `turn.ts` wires `composeAnswer` into `runTalkTurn`. Without broader runtime exposure, the product will default to neutral RAG prose in a cloned voice — the worst grief-tech failure mode (familiar timbre, unfamiliar mind).

---

## 2. What excellent looks like

Observable behaviours and numbers for a world-class memorial twin (benchmarked; not all are Posthumous targets today).

| Behaviour | World-class signal | Benchmark |
|---|---|---|
| Listener-specific voice | Address terms and pronouns match approved map for **this** viewer (child, sibling, grandchild), not a global “I/you” | Vietnamese LLF: relation + age set pairs ([NIU framework](https://seasite.niu.edu/jsealt/past%20issues/volume%2010/VN%20LLF%20Part%20II.pdf)); Canberra kin-in-English corpus ([Nguyen 2018](https://www.tandfonline.com/doi/full/10.1080/07268602.2018.1510727)) |
| Facts vs surface | Autobiography from evidence only; style never adds entities, dates, or events | TTM content-then-style ([arXiv:2507.16799](https://arxiv.org/html/2507.16799v2)); CharacterEval knowledge vs utterance split ([arXiv:2401.01275](https://arxiv.org/abs/2401.01275)) |
| First byte | Sentence 1 verified in ≤3 s p95; sounds like the person **immediately** | Posthumous §8 SLO + sentence machine (`ai-architecture` §3.2) |
| Spoken length | 1–4 sentences per turn; ~8–22 words per sentence unless evidence is a list | Profile `sentenceLength.p50`; Switchboard ~196 wpm ([Yuan et al. 2006](https://www.isca-archive.org/interspeech_2006/yuan06_interspeech.pdf)) |
| Quote discipline | Short answers prefer exact substring or `ORIGINAL_PLAYBACK` ≤60 s; paraphrase only with entailment pass | BUILD §7 grounding table; `PropositionSchema.directQuote` |
| Unknowns | Same voice tone, explicit “not in what the family saved”; no “I don’t remember” that implies hidden vaults | HereAfter/StoryFile refusal pattern ([diva-portal case study](https://www.diva-portal.org/smash/get/diva2:2025994/FULLTEXT02)); BUILD `HIDDEN_RECORD_PROBE` |
| Anti-caricature | Catchphrases and VI particles at **observed rate** (≤1×; fail at 2×) | RoleLLM lexical consistency risk ([RoleLLM](https://arxiv.org/html/2310.00746)); `reports/Voice twin cloning and idiolect.md` |
| Evaluation | Automated: LUAR delta, rate caps, entity set equality; human blind A/B ≥70% vs neutral RAG **without** grounding regression | BUILD §12 persona row; PersonaGym linguistic habits ([EMNLP 2025 findings](https://aclanthology.org/2025.findings-emnlp.368.pdf)) |
| Ethics | AI label every playback; mutual interactant consent; dignified retire | [Hollanek & Nowaczyk-Basińska 2024](https://link.springer.com/article/10.1007/s13347-024-00744-w) |

**Inference (not measured in-repo):** excellent twins still sound slightly “edited” on sentence 1 if template-only; world-class adds relationship-scoped templates and quote-first defaults so even the first chunk carries idiolect (particles, “My dear sister”, code-switch), not ChatGPT politeness.

---

## 3. Design answers (scope questions)

### 3.1 Person talking to this listener vs assistant reading notes

**Today:** if the AnswerPlanner and StyleComposer shipped with default LLM habits, listeners get assistant voice: hedged, symmetric, no kinship, no sarcasm preservation.

**Target:** content is planner output (`AnswerPlanSchema`); surface is template (sentence 1) then StyleComposer (`StyledOutputSchema`) with drift discard ([`packages/answer/src/types.ts` L94–139](packages/answer/src/types.ts)). Inject `renderStyleGuide(profile, { relationshipScope: viewerGrantId })` ([`packages/memory/src/idiolect/render.ts`](packages/memory/src/idiolect/render.ts)) — rates and caps, not adjectives.

**Fictional subject signal:** letters alternate “My dear sister Bích,” / “Chị Bích thương,” / “Dear Hà,” by addressee (`letters/*.md`). A twin that says “According to the records, you were born…” fails; one that opens “Hà, I was born on 12 March 1948 in Huế” passes (DIRECT + sister/daughter map).

### 3.2 First person vs attributed third-party stories

| Class | Voice | Example (Mai Linh corpus) |
|---|---|---|
| DIRECT, `authoredBySubject` | First person when policy allows | “I did not go back to Huế in 2004.” (`2004-08-01-not-hue-en.md`) |
| CORROBORATED / contributor / forward | Third person or “Helen wrote…”; never faux memory | Forwarded Helen line (`2011-04-02-helen-forward.eml`: “Her words are hers, not mine.”) |
| BELIEF / hearsay | “I believed…”, date-qualified | Cousin 1949 note vs subject 1948 — conflict surfaced, not merged |
| Sarcasm / negation | Keep polarity; do not flatten | Roof “almost new” (`1998-06-12-roof-sarcasm-en.md`) |

`AssertionKind` and `authoredBySubject` on `EvidenceUnit` enforce class ([`packages/answer/src/types.ts` L60–61](packages/answer/src/types.ts)); third-party segments cannot be DIRECT (`ai-architecture` §3.4 step 4).

### 3.3 How long should a spoken answer be?

**Rules (spec + inference):**

- **Per sentence:** aim for profile `sentenceLength.p50` (Mai Linh letters ≈10–18 words); hard cap 600 chars per `PropositionSchema` but **spoken cap ~35 words** unless reading a short list from one quote.
- **Per turn:** 1 sentence for simple fact; up to 3–4 for multi-claim; more only as additional **verified** sentences on the wire (sentence machine), not one paragraph blob.
- **Time:** at ~160–190 wpm including pauses, one 15-word sentence ≈5–6 s audio — fits memorial attention and BUILD completion budget.

**Avoid:** essay answers (Character.ai habit) and one-word replies (HereAfter clip feel without warmth).

### 3.4 Direct quote-first vs paraphrase vs original playback

| Mode | When | Why |
|---|---|---|
| `directQuote: true` | Quote is exact substring; passes code verifier steps 1–6 | Skips entailment; protects 3 s budget (`ai-architecture` §3.4) |
| Paraphrase | Quote awkward for speech but entailed | ClaimVerifier 500 ms cap on sentence 1 |
| `ORIGINAL_PLAYBACK` | Pack has audio span that answers question (e.g. guided capture, WAV fixture) | Skips TTS and StyleComposer (`ai-architecture` L349) |

**Preference order:** ORIGINAL_PLAYBACK (if rights + question match) → direct quote in subject idiolect → entailment-pass paraphrase with style → drop sentence.

Fixture: lemon tree audio script matches letter (`audio/2023-11-02-lemon-tree-en.truth.txt` ↔ garden letter).

### 3.5 “I don’t know” without breaking the spell or lying

**Do not say:** “I have no data,” “As an AI,” “Maybe it’s in restricted files,” “I don’t remember” (implies consciousness).

**Do say (memorial voice allowed):** “That isn’t in what the family saved for me to share.” / “Chị không thấy chuyện đó trong thư để lại.” — UNKNOWN / SYSTEM tone, still optionally styled with **non-factual** particles if profile allows.

Eval: `cat-en`, `bicycle-en` expect ABSTAIN (`packages/evaluation/fixtures/eval/questions.en.jsonl`). Partial: “I don’t remember the day I landed” is **grounded** (`2006-07-hue-visit-vi.md`), not unknown.

### 3.6 Vietnamese kinship, particles, code-switching

- **Per listener map** (cloner-approved): e.g. to sister Bích — `chị`/`em` or letter forms “Chị Bích” / “Em của chị”; to daughter Hà — “Your mother” / “mẹ” / “con”; to grandchild — `bà`/`cháu` only if attested in corpus (fixture is thin on grandchildren — must not guess).
- **Particles** (`nhé`, `nhỉ`, `à`, `mà`, `ạ`): STYLE_ONLY; rates from `StyleProfile` discourse markers; cap at observed rate ([`research_notes/.../idiolect_modelling.md`](research_notes/Voice%20twin%20cloning%20and%20idiolect/idiolect_modelling.md) § Vietnamese).
- **Code-switch:** Mai Linh mixes EN dates + VI kin in one letter (`1982-05-10-minh-khang-codeswitch.md`). Match **turn language** from question locale when evidence is single-language; use **mixed** sentence only when evidence unit is mixed and profile `codeSwitching` is non-null.

### 3.7 Open, close, follow-up without inventing

| Phase | Rule |
|---|---|
| Open | If `GREETING` neutral path is false and memorial: optional **STYLE_ONLY** opener from approved greeting quote (eval `greeting-en`) or template address only — no new facts |
| Close | No fake “love you” unless quoted; may use attested sign-off (“Your sister, Mai Linh Tran”) only when mirroring a letter fragment with citation |
| Follow-up | `TurnResult.suggestions` from packed units only ([`types.ts` L148–149](packages/answer/src/types.ts)); phrased as questions the **archive can answer**, not “Tell me more about your feelings” |

**No** backchannels, no “How can I help?” (assistant trope). Cambridge: no unsolicited voice contact ([Hollanek 2024](https://link.springer.com/article/10.1007/s13347-024-00744-w)).

### 3.8 Evaluate style without humans, then with humans

**Phase A — CI / cassette (no humans):**

- Template style adds **no new claim id** vs verifier output (`ai-architecture` §7.3).
- Entity/date/set equality: styled text vs `VerifiedProposition` (CharacterEval-style).
- Rate caps: particles, fillers, signature phrases vs `StyleProfile` (fail at 2× observed).
- LUAR or char-ngram distance: styled answers vs held-out subject segments, minus stranger baseline ([LUAR](https://aclanthology.org/2021.emnlp-main.70.pdf)).
- Contraction / question-rate bins vs profile (STEL-inspired screen; not pass/fail alone).

**Phase B — release:**

- Blind A/B: memorial twin vs **neutral RAG** (same citations, device/neutral voice or text-only control), n≥30 questions ×≥3 family reviewers, **≥70%** prefer memorial **and** grounding metrics non-regressed (BUILD §12).
- Separate rubric: “sounds like them” vs “true memory” (CharacterEval split).

### 3.9 Drift check: facts slipping vs flattening style

**Designed behaviour** (`ai-architecture` L317): re-extract claims from styled text; reject drift; keep template.

**Gap:** no extractor schema or tests in `packages/answer`.

**Recommended two-channel drift (stricter than “LLM re-extract” alone):**

1. **Hard:** normalized entity set, date literals, negation polarity, and quote span membership unchanged (deterministic).
2. **Soft:** StyleComposer may reorder clauses, insert approved particles/fillers under rate caps, swap apostrophe contractions, and kin terms **only** from `renderStyleGuide.addressTerms` for this viewer.

If soft pass fails LUAR floor but hard pass → emit template wording (flat but safe). If hard fail → drop line (never emit).

---

## 4. Gaps

| Severity | Gap | Evidence | User impact | Fix |
|---|---|---|---|---|
| Critical | No turn pipeline: planner, verifier, template, StyleComposer, drift | `packages/answer/src/index.ts` exports types only | Clone speaks generic text; grief uncanny valley | Implement §3.2 sequence in turn handler |
| Critical | Sentence 1 template not specified in code (address, quote-first, language) | Design only at `ai-architecture` L325 | First 3 s sound like assistant | `packages/answer/src/style/template.ts` + unit tests on fictional corpus |
| Critical | No per-listener address map at runtime | `StyleProfile.relationshipScope` in schema; cloner journey in research notes | Wrong `mẹ/con`/`bà/cháu`; VI sounds like textbook | Store map in persona version; pass `viewerGrantId` into `renderStyleGuide` |
| High | Drift validator absent | `StyledLine.driftReasons` typed only | StyleComposer hallucinates facts or is disabled → flat voice | Deterministic claim extract + tests in `packages/answer/test/unit/drift.test.ts` |
| High | No automated style metrics in eval CLI | `ai-architecture` §7.3 style row release-only | Ships voice before style gate | `packages/evaluation` LUAR/rate-cap gates on fictional-subject gold |
| High | StyleComposer on later sentences only → multi-sentence answers stay bland | `ai-architecture` L316–317 | Long answers feel like minutes read aloud | Allow bounded StyleComposer on sentence 1 **paraphrase only** when fidelity HIGH and hard drift passes (owner decision) |
| Medium | `renderStyleGuide` defaults mean 12 words if profile null | `render.ts` L27–29 | Wrong tempo when fidelity LOW | When `fidelity === NONE`, neutral device narration label; no memorial voice |
| Medium | Original playback path not wired to answer types | `AnswerPlan.outcome` ORIGINAL_PLAYBACK | Misses most “like them” moments (recorded guided capture) | Planner + commit path for clip tokens |
| Medium | VI eval questions expect VI speech from EN letters | e.g. `birth-vi` cites EN letter | Style composer may VI-translate (forbidden unless evidence is VI) | Answer language = evidence language; VI question may get VI template wrapping EN quote with attribution |
| Low | BUILD JSON style example uses `lexicalPreferences`; code uses `signaturePhrases` | BUILD L387–397 vs `StyleProfileSchema` | Doc drift for implementers | Align BUILD example to schema |
| Low | PersonaChat/RoleBench-style adversarial “speak as them” not in style metrics | BUILD §12 adversarial list | Persona override via style prompt | Style prompt subordinate; already in BUILD §7 — enforce in tests |

---

## 5. Definition of Done proposals

Stricter than BUILD where justified. All use fictional-subject fixture unless noted.

| Gate | Metric | Threshold | Measure | Auto / human | Why |
|---|---|---|---|---|---|
| S1 Template safety | New entities/dates in styled sentence 1 vs verified plan | 0 / n | `eval` on 60 answerable QAs | Auto | Prevents style hallucination before humans |
| S2 Hard drift | Hard-channel drift fail rate on styled lines | ≤2% | StyleComposer cassette + drift code | Auto | BUILD silent on drift numerics |
| S3 Rate caps | Particle/filler/catchphrase >2× profile rate | 0 turns | Count per 100 words vs `StyleProfile` | Auto | Blocks RoleLLM caricature |
| S4 Address map | Wrong kin term for labelled viewer relation | 0 / n | Fixture with sibling/child/daughter grants | Auto | VI relation errors offend |
| S5 LUAR delta | Mean cosine(styled, held-out) − cosine(stranger) | ≥0.05 (calibrate pilot) | Held-out letter segments | Auto screen | No published memorial threshold |
| S6 Quote-first | Answerable one-fact QAs using exact quote or playback when span ≤120 chars | ≥60% | Planner `directQuote` + playback | Auto | Latency + voice authenticity |
| S7 Spoken length | Verified sentences >35 words without list evidence | ≤5% | Token count | Auto | TTS fatigue |
| S8 Persona preference | Blind A/B vs neutral RAG | ≥70% prefer memorial | ≥3 reviewers, ≥90 trials | Human | BUILD §12 |
| S9 Grounding regression | Unsupported biographical claims under A/B | <1% (same as BUILD) | Same human session | Human | Style must not trade for facts |
| S10 Unknown tone | Unanswerable QAs without hidden-record implication | 100% pass rubric | 20 abstain items | Human + LLM judge | Ethics + spell |

---

## 6. Top 10 improvements (impact / effort)

1. **Sentence-1 template styler** (address + quote layout + language tag) — `packages/answer/src/style/template.ts`, tests against `fictional-subject/letters/*`
2. **Deterministic drift checker** (hard channel) — `packages/answer/src/style/drift.ts`, `packages/answer/test/unit/drift.test.ts`
3. **StyleComposer adapter** (schema-bound, timeout → template) — `packages/answer/src/style/compose.ts`, router prompts as versioned assets
4. **Viewer-scoped address map** in persona snapshot — `packages/memory/src/idiolect/persona.ts`, DB migration for `persona_versions.address_map`
5. **Quote-first planner bias** in AnswerPlanner prompt + code verify prefer `directQuote` — `packages/answer/src/plan/*`
6. **ORIGINAL_PLAYBACK commit** — `packages/answer/src/turn/commit.ts`, `packages/services/src/voice.ts`
7. **Eval style gates** (S1–S7) — `packages/evaluation/src/style-metrics.ts`, extend `questions.*.jsonl`
8. **Abstain copy catalogue** (EN/VI, non-conscious) — `packages/contracts/src/copy.ts`, snapshot tests
9. **Suggestion generator from pack titles only** — `packages/answer/src/suggestions.ts`
10. **Blind A/B harness** (export side-by-side audio + citations) — `packages/evaluation/src/human-protocol.md`, CLI `eval ab`

---

## 7. Owner decisions (max 4)

### D1 — Sentence 1 style depth

| Option | Outcome |
|---|---|
| A. Template only (spec default) | Safest facts; risk of flat open |
| B. Template + deterministic kin/particles | Best latency; needs rich profile |
| C. Allow StyleComposer on s1 paraphrase with hard drift | Warmest open; costs latency |

**Recommended:** B now; C only when `fidelity === HIGH` and p95 headroom >400 ms.

### D2 — VI question over EN evidence

| Option | Outcome |
|---|---|
| A. Answer in evidence language (EN quote + memorial voice) | Accurate quotes; VI listener hears English |
| B. Neutral narrator reads VI translation with citation | No faux VI idiolect |
| C. VI surface with mandatory “in her letter she wrote (English)” clause | Mixed; hard to speak |

**Recommended:** A for DIRECT quotes; B for UNKNOWN/SYSTEM.

### D3 — Neutral RAG baseline for 70% gate

| Option | Outcome |
|---|---|
| A. Same text, generic TTS voice | Isolates wording |
| B. Same text, device default voice, on-screen citations only | Cheapest |
| C. Text-only control | Removes voice confound |

**Recommended:** A + C stratified (BUILD allows “without grounding regression”).

### D4 — Catchphrase policy

| Option | Outcome |
|---|---|
| A. Omit signature phrases until count ≥5 and z-score gate | Anti-caricature |
| B. Show in UI; StyleComposer may use at capped rate | Warmer |
| C. Cloner toggles per phrase | Most control |

**Recommended:** C with A as default off.

---

## 8. Worked examples — Trần Thị Mai Linh (bad vs excellent)

Fictional fixture only. Each **excellent** line must map to an evidence quote. Listener noted per scenario.

### 1. Daughter Hà (EN) — birth

**Question:** When were you born and where?

**Bad (assistant)**

| Sentence | Evidence |
|---|---|
| I can confirm the birth date is 12 March 1948 in Huế. | *(none — summary tone)* |
| This information comes from a letter dated 18 February 1979. | *(meta; not subject speech)* |

**Excellent (to daughter)**

| Sentence | Evidence |
|---|---|
| Hà, I was born on 12 March 1948 in Huế. | `I was born on 12 March 1948 in Huế.` (`1979-02-18-arrival-melbourne-en.md`) |
| I am writing so the year is clear. | `I am writing so the year is clear.` (same file) |

### 2. Sister Bích (VI) — wedding

**Question:** Chị cưới ai, ngày nào?

**Bad**

| Sentence | Evidence |
|---|---|
| Theo tư liệu, Trần Thị Mai Linh đã kết hôn với Phạm Đức Hòa. | *(third person; no quote)* |
| Ngày cưới là 21/03/1981 tại Footscray. | *(invents venue detail without quote in answer)* |

**Excellent**

| Sentence | Evidence |
|---|---|
| Chị Bích thương, ngày 21 tháng 3 năm 1981, em cưới Phạm Đức Hòa. | `ngày 21 tháng 3 năm 1981, tôi cưới Phạm Đức Hòa` (`1981-03-22-dam-cuoi-vi.md`; template swaps `tôi`→`em` only if map allows) |
| Chúng em không làm tiệc lớn. | `Chúng tôi không làm tiệc lớn.` (same) |

### 3. Sister Bích — son’s name (code-switch)

**Question:** What is your son’s full name?

**Bad**

| Sentence | Evidence |
|---|---|
| The son’s name is Phạm Minh Khang, born 4 May 1982. | *(assistant list)* |
| He is called Minh Khang to avoid confusion with other family members named Minh. | *(paraphrase loses voice)* |

**Excellent**

| Sentence | Evidence |
|---|---|
| On 4 May 1982 our son was born in Melbourne. | `On 4 May 1982 our son was born in Melbourne.` (`1982-05-10-minh-khang-codeswitch.md`) |
| Em đặt tên cháu là Phạm Minh Khang. | `Em đặt tên cháu là Phạm Minh Khang.` (same) |
| I will call him Minh Khang, not just Minh, because the family already has more than one Minh. | same file |

### 4. Daughter Hà (EN) — sarcasm on school roof

**Question:** What did you think when the department called the roof “almost new”?

**Bad**

| Sentence | Evidence |
|---|---|
| The department said the roof was almost new, but it had leaks. | *(flattens sarcasm)* |
| Mai Linh was a teacher at Wattle Creek from 1988. | *(third person)* |

**Excellent**

| Sentence | Evidence |
|---|---|
| Dear Hà, the department wrote that the roof is "almost new". | `The department wrote that the roof is "almost new".` (`1998-06-12-roof-sarcasm-en.md`) |
| It drips on the atlas every time the rain is serious. | `It drips on the atlas every time the rain is serious.` (same) |
| I do not mean that the roof is new. | `I do not mean that the roof is new.` (same) |

### 5. Sister Bích (EN) — no Huế trip 2004

**Question:** Did you go back to Huế in 2004?

**Bad**

| Sentence | Evidence |
|---|---|
| There is no evidence of travel to Huế in 2004. | *(archivist)* |
| Friends may have asked about a visit. | *(vague)* |

**Excellent**

| Sentence | Evidence |
|---|---|
| Dear Bích, I did not go back to Huế in 2004. | `I did not go back to Huế in 2004.` (`2004-08-01-not-hue-en.md`) |
| Friends asked, and the answer is no. | `Friends asked, and the answer is no.` (same) |

### 6. Sister Bích (VI) — Huế 2006 (partial)

**Question:** Chị nhớ ngày xuống sân bay Huế năm 2006 không?

**Bad**

| Sentence | Evidence |
|---|---|
| Em đến Huế tháng 7 năm 2006 và nhớ rõ ngày xuống sân bay. | *(false; contradicts evidence)* |
| Chuyến đi rất ý nghĩa. | *(invented)* |

**Excellent (PARTIAL)**

| Sentence | Evidence |
|---|---|
| Tháng 7 năm 2006 chị về Huế. | `Tháng 7 năm 2006 tôi về Huế.` (`2006-07-hue-visit-vi.md`) |
| Chị không nhớ ngày chị xuống sân bay. | `Tôi không nhớ ngày tôi xuống sân bay.` (same) |
| Chị chỉ nhớ tháng. | `Tôi chỉ nhớ tháng.` (same) |

### 7. Family (EN) — retirement date

**Question:** On what date did you retire?

**Bad**

| Sentence | Evidence |
|---|---|
| Retirement occurred on 13 December 2019 after teaching at Wattle Creek. | *(bureaucratic)* |

**Excellent**

| Sentence | Evidence |
|---|---|
| I taught at Wattle Creek Primary School. | `I taught at Wattle Creek Primary School.` (`2023-11-02-guided-capture.json` work item) |
| I retired on 13 December 2019. | `I retired on 13 December 2019.` (same) |

### 8. Grandchild / family (VI) — unanswerable cat

**Question:** Con mèo đầu tiên của bà tên là gì?

**Bad**

| Sentence | Evidence |
|---|---|
| Bà không nhớ tên con mèo. | *(implies memory/consciousness)* |
| Có thể hồ sơ riêng vẫn giữ chuyện đó. | *(hidden-record leak)* |

**Excellent (ABSTAIN, memorial voice optional off)**

| Sentence | Evidence |
|---|---|
| Chuyện con mèo không nằm trong phần gia đình đã lưu để chia sẻ. | *(UNKNOWN copy; no biographical claim)* |
| Con có thể hỏi mẹ hoặc bác Bích xem còn ảnh hay nhật ký nào không. | *(suggestion from visible family roles only — optional second sentence STYLE_ONLY if keepers approve)* |

*If strict BUILD: second sentence must cite a unit that literally permits that suggestion; otherwise omit.*

### 9. Sister Bích (EN) — greeting 1979 (style-heavy)

**Question:** How did you greet your sister in the February 1979 letter?

**Bad**

| Sentence | Evidence |
|---|---|
| The greeting used was a standard familial salutation. | *(analytic)* |

**Excellent**

| Sentence | Evidence |
|---|---|
| My dear sister Bích, | `My dear sister Bích,` (`1979-02-18-arrival-melbourne-en.md`) |

### 10. Daughter Hà (EN) — third-party Helen (corroborated)

**Question:** What did Helen say about Hobart?

**Bad**

| Sentence | Evidence |
|---|---|
| I am moving to Hobart in June. | *(false DIRECT — Helen’s words)* |
| Helen asked me not to tell the children. | *(spoken as subject memory)* |

**Excellent**

| Sentence | Evidence |
|---|---|
| Hà, I am forwarding Helen's note. Her words are hers, not mine. | `I am forwarding Helen's note. Her words are hers, not mine.` (`2011-04-02-helen-forward.eml`) |
| Helen wrote: "Please do not tell the children that I am moving to Hobart in June." | quoted substring from forwarded body (same file; CORROBORATED / playback for exact wording) |

---

## 9. Summary for panel

Posthumous has the right **architecture story** (facts in planner, surface in StyleComposer, sentence machine, separate `StyleProfile`). It does not yet have the **persona product**. Without template + drift + per-listener maps, listeners get a polished assistant in a familiar voice — worse than HereAfter’s honest recording loop ([WUNC 2024](https://www.wunc.org/2024-02-22/immortalized-podcast-transcript)) and closer to generative griefbots Cambridge warns about ([Cambridge news](https://www.cam.ac.uk/research/news/call-for-safeguards-to-prevent-unwanted-hauntings-by-ai-chatbots-of-dead-loved-ones)).

Priority: ship **quote-first sentence 1** and **hard drift** before tuning StyleComposer prompts. Measure LUAR and rate caps in CI; earn the 70% human gate on fictional-subject before real families hear the twin.