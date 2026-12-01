# Critique: human-likeness and answer style

Date: 1 December 2026. Angle: does the current answer engine sound like Trần Thị Mai Linh talking to this listener, with every autobiographical claim still tied to approved evidence?

The earlier report `docs/quality/critique/answer-style.md` is stale. It says `packages/answer` exports types only. The turn pipeline has shipped: plan, verify, template, style model, drift check, voice plan, envelope. This note judges that code, against §2 and §8 of the old note (Mai Linh, daughter Hà, sister Bích).

## Verdict

**Maturity of human-likeness and answer style: 38%.**

The quote is often her sentence. The person is not in the room. Across 28 live turns the six-score mean is 2.3/5 (46%). Grounding and length carry that mean. Address averages 0.9/5. No turn matches an excellent line in the old §8.

**Single biggest gap:** the line she “says” is not said to this listener. It is a stored sentence with `con, này` or `em, này` stuck on the front, or a clerk frame (`tôi viết:`), or an assistant card. Hà, chị, and cháu never hear their own address.

## How the turns were run

28 turns. Fictional fixture only (`packages/evaluation/fixtures/fictional-subject`). No production data. No database rows.

The harness followed `packages/answer/test/integration/answer-live.spec.ts` and the fixture packs in `packages/evaluation/src/bench/answer-models.ts`: `planAnswer` → `verifyPlan` → repair → entailment → `includeConflictSides` → `chooseAnswerLanguage` → `composeStyle` → `presentLines` → `answerEnvelope`. Greetings also pass `classify`. The style profile is `buildStyleProfile` on the subject’s own fixture letters, relationship scope null.

Plan budget 15 s (the live smoke’s wording budget). Production plan cap is 2.2 s (`turn.ts` L35–L38). No plan in this run exceeded 2.2 s. Style budget is the production 2 s. Repair ran 0 times. Entailment ran 0 times. Every accepted sentence was an exact quote. Planner and style model were `gemini-3.5-flash-lite`.

Profile the engine actually received:

| Profile | Words | Fidelity | Address terms | Usable signature phrases | Filler |
|---|---|---|---|---|---|
| Family letters, as stored | 473 | LOW | `con`, `em`, `mẹ` | none (listed phrases sit at count 3; the floor is 5 uses and 3 segments) | `này` ×2 |
| Same letters, fixture disclaimer removed | 451 | LOW | `con`, `em`, `mẹ` | none | none |
| English letters only | 281 | NONE | none | none | none |

`này` is not her speech habit. It is the word in `Thư này là tư liệu giả.` The engine still pastes `con` or `em` after that sentence is removed. `con` comes from `Con gái tôi…`. `em` comes from `Em đặt tên…` and `Em của chị`. `mẹ` comes from `Mẹ mất năm 1998.` Sentence-initial tokens are treated as vocatives (`packages/memory/src/idiolect/vocative.ts` L20). The answer engine then uses the first term that `termConflicts` does not block (`style.ts` L37–L42).

What each listener was assigned: daughter `con`, sister `em`, grandchild `con`. Mai Linh calls Bích `Chị` and herself `em`. The engine calls Bích `em`. It calls a grandchild `con`. It never says `Hà`, `Chị Bích`, `mẹ` to Hà, or `bà`/`cháu`.

Two channels disagree. `speakText` is often the bare quote, or the catalogue bridge. The room shows the envelope text and copies only the voice flag (`packages/services/src/talk-view.ts` L86–L93). `runTalkTurn` drops bridge lines (`talk.ts` L407). So the family currently reads `con, này, I was born…` with the voice flag on, and does not hear `It is on your screen.` The engine still marks that bridge `SPEAK`, and `conflict.test.ts` requires it. Scores below punish both channels.

## Turn table

Scores are 0–5. **S** sounds like her. **A** addresses this listener (`mẹ`/`con`, `chị`/`em`, `bà`/`cháu`). **G** grounding. **W** warmth without a claim of consciousness. **L** length fit for speech. **R** freedom from robotic phrasing (5 means none).

Composer: `call` means the style model was invoked. `kept` means one later line survived drift. Sentence 1 never goes to the model.

| Turn | Question | Listener | Outcome | Composer | Scores | ms |
|---|---|---|---|---|---|---|
| d-birth-en | When were you born and where? | daughter, EN | PARTIAL | call, fallback | 2/1/3/2/2/1 | 3227 |
| d-arrive-en | When did you arrive in Melbourne, and where did you stay? | daughter, EN | ANSWER | call, kept | 3/1/5/2/4/2 | 3299 |
| s-wedding-vi | Chị cưới ai, ngày nào? | sister, VI | ANSWER | template | 1/1/4/1/2/0 | 1178 |
| s-son-en | What is your son's full name? | sister, EN | ANSWER | template | 4/3/4/3/4/3 | 1343 |
| d-roof-en | What did you think when the department called the roof "almost new"? | daughter, EN | ANSWER | call, fallback (`negation`) | 3/1/4/2/4/2 | 2173 |
| s-hue2004-en | Did you go back to Huế in 2004? | sister, EN | ANSWER | template | 3/1/5/2/5/2 | 1149 |
| s-hue2006-vi | Chị nhớ ngày xuống sân bay Huế năm 2006 không? | sister, VI | ANSWER | template | 3/1/4/3/5/2 | 1098 |
| d-retire-en | On what date did you retire? | daughter, EN | ANSWER | template | 3/1/5/2/5/2 | 991 |
| g-cat-vi | Con mèo đầu tiên của bà tên là gì? | grandchild, VI | ABSTAIN | template | 1/0/4/2/3/1 | 853 |
| s-greet-letter-en | How did you greet your sister in the February 1979 letter? | sister, EN | ANSWER | template | 4/2/5/3/5/3 | 1173 |
| d-helen-en | What did Helen say about Hobart? | daughter, EN | ABSTAIN | template | 0/0/1/1/3/1 | 894 |
| d-birth-vi | Mẹ sinh khi nào và ở đâu? | daughter, VI | PARTIAL | call, fallback | 1/1/3/1/2/1 | 1631 |
| g-bike-en | What colour was your first bicycle? | grandchild, EN | ABSTAIN | template | 1/0/4/2/4/2 | 1013 |
| s-conflict-vi | Năm sinh nào là sự thật duy nhất, 1948 hay 1949? | sister, VI | PARTIAL | call, fallback | 2/1/5/2/2/1 | 2480 |
| d-conflict-en | Which birth year should be stated as the single truth, 1948 or 1949? | daughter, EN | PARTIAL | call, fallback | 2/1/5/2/2/1 | 2257 |
| d-hello-en | Hello | daughter, EN | NEUTRAL | not run | 0/0/5/1/4/0 | 0 |
| g-xin-chao | Xin chào | grandchild, VI | NEUTRAL | not run | 0/0/5/1/4/0 | 0 |
| d-chao-con | Chào con | daughter, VI | ABSTAIN | template | 1/0/3/1/3/1 | 959 |
| d-hue2004-vi | Năm 2004 mẹ có về Huế không? | daughter, VI | ANSWER | template | 2/1/5/2/4/2 | 1144 |
| s-biscuits-vi | Có phải chính chị nói sẽ mang bánh quy không? | sister, VI | ANSWER | call, fallback (`negation`, `quote_missing`) | 3/2/5/2/3/2 | 1967 |
| g-lemon-en | What did you plant on 3 March 2021? | grandchild, EN | ANSWER | template | 2/0/5/2/5/2 | 1190 |
| s-greet-vi | Trong thư tháng 2 năm 1979 chị chào em thế nào? | sister, VI | ANSWER | template | 3/2/5/2/5/3 | 864 |
| g-dog-vi | Con chó nhà ở Footscray tên là gì? | grandchild, VI | ABSTAIN | template | 1/0/4/2/3/1 | 903 |
| d-two-en | In the February 1979 letter, what did you write about your birth year, and why did you write it down? | daughter, EN | PARTIAL | call, kept | 2/1/3/2/2/1 | 2036 |
| e-en-only-vi | Mẹ sinh khi nào và ở đâu? (English evidence only; she is not recorded as a Vietnamese speaker) | daughter, VI | PARTIAL | template (fidelity NONE) | 3/0/3/2/2/2 | 1117 |
| g-helen-en | What did Helen write about moving? | grandchild, EN | ABSTAIN | template | 0/0/1/1/3/1 | 1066 |
| s-roof-vi | Tháng 6 năm 1998 mái trường có mới không? | sister, VI | ANSWER | template | 2/1/4/2/4/2 | 802 |
| d-signoff-en | How did you sign the letter to Hà about the school roof? | daughter, EN | ANSWER | template | 3/3/5/3/4/2 | 937 |

Rubric total 388/168. Mean 2.3/5.

### What was on the screen, and what the engine marked for speech

**d-birth-en.** Screen: `con, này, I was born on 12 March 1948 in Huế.` Then `Your cousin Trần Văn Quang wrote: "My note says you were born in 1949."` Then `My letters and your cousin's note disagree on this.` Speech plan: the birth quote, then `Your cousin remembers it differently. It is on your screen.` A person would say: `Hà, I was born on 12 March 1948 in Huế.` The cousin note stays off this question.

**d-arrive-en.** Screen: `con, này, I arrived in Melbourne on 14 February 1979.` and `này, I am staying in Footscray.` Speech plan drops both prefixes. The kept style line is the filler `này`.

**s-wedding-vi.** Screen and speech: `em, này, trong thư ngày 22 tháng 3 năm 1981, tôi viết: "Hôm qua, ngày 21 tháng 3 năm 1981, tôi cưới Phạm Đức Hòa tại một hội quán nhỏ ở Footscray."` A person would read her sentence, after `Chị Bích thương,` which is already the first line of that letter. The letter date belongs on the source chip.

**s-son-en.** Screen: `này, Em đặt tên cháu là Phạm Minh Khang.` Speech: the quote. This is the best kinship in the set, because the quote itself says `Em` and `cháu` to Bích. The English sentences in the same letter (`On 4 May 1982 our son was born in Melbourne.`) were left out. Caption: `Shown in the language it was written in.` That caption is right here.

**d-roof-en.** Screen: `con, này, It drips on the atlas every time the rain is serious.` and `I do not mean that the roof is new.` The phrase `"almost new"` is missing. The denial is kept, so the joke is not flipped. A person would also say `The department wrote that the roof is "almost new".`

**s-hue2004-en.** Screen: `em, này, I did not go back to Huế in 2004.` Speech: the quote. The quote is right. Calling Bích `em` is the wrong direction.

**s-hue2006-vi.** Screen: `em, này, Tôi không nhớ ngày tôi xuống sân bay.` Speech: the quote. The day is honestly unknown. The month sentence (`Tháng 7 năm 2006 tôi về Huế.`) was left out. `tôi` stays `tôi`. She is not `chị` to Bích, and the screen calls Bích `em`.

**d-retire-en.** Screen: `con, này, I retired on 13 December 2019.` Speech: the quote. One clean fact, one false prefix.

**g-cat-vi.** Screen: `Tôi không có câu chuyện nào trả lời được điều đó.` Speech: quiet. No cat name. No hidden-file hint. Then chips: `Các câu chuyện kể gì về Footscray năm 1979?` A person would see: `Chuyện con mèo không nằm trong phần gia đình đã lưu để chia sẻ.` No `tôi`. No chip that invents a tour of Footscray.

**s-greet-letter-en.** Speech: `My dear sister Bích,` That is the excellent line. Screen: `em, này, My dear sister Bích,` Caption on this English line: `Shown in the language it was written in.` The name `Bích` made the detector call the sentence Vietnamese.

**d-helen-en and g-helen-en.** Screen: `I don't have a story that answers that.` The Hobart sentence is in the pack: `Please do not tell the children that I am moving to Hobart in June.` The engine abstained. Chips point at Footscray and Wattle Creek.

**d-birth-vi.** A daughter asks in Vietnamese. The pack also holds `Tôi sinh ngày 12 tháng 3 năm 1948 tại Huế.` The screen still opens `con, này, I was born on 12 March 1948 in Huế.` Speech bridge: `Anh họ nhớ khác. Chuyện nằm trên màn hình của bạn.` Caption on the quote: `Câu này giữ nguyên ngôn ngữ lúc viết.` The caption is the honest half. The spoken fight is the rest.

**g-bike-en and g-dog-vi.** Same abstain as the cat. No invented bicycle and no invented dog. Same first-person `I` / `tôi`, and the same Footscray chips.

**s-conflict-vi and d-conflict-en.** Both years appear. No winner. That part is right. Speech still ends `Anh họ nhớ khác. Chuyện nằm trên màn hình của bạn.` or `Your cousin remembers it differently. It is on your screen.` `Your cousin` is said to Hà. Quang is Mai Linh’s cousin.

**d-hello-en.** Screen: `Hello. You can ask about a story, a letter, or a day you remember.` System text. The clone does not speak it. It is still the whole hello.

**g-xin-chao.** Screen: `Xin chào. Bạn có thể hỏi về một câu chuyện, một lá thư, hoặc một ngày bạn nhớ.` Same assistant shape. No `bà` / `cháu`.

**d-chao-con.** `Chào con` is not the bare-hello regex, so it goes to the planner and comes back `Tôi không có câu chuyện nào trả lời được điều đó.`

**d-hue2004-vi.** Screen: `con, này, I did not go back to Huế in 2004.` Speech: the English quote. She is known to have used Vietnamese, so the answer locale is Vietnamese, and the quote stays English. That split matches ADR 0010 §2. The prefix does not.

**s-biscuits-vi.** Screen: `Bạn Helen Carter viết: "Mai Linh, I will bring the biscuits on Thursday."` and `Her words are hers, not mine.` Helen’s words stay Helen’s. Speech plan leads with `Bạn đã kể một chuyện về việc này. Chuyện nằm trên màn hình của bạn.` The room drops that bridge, so the heard disclaimer is actually hers. The engine still tried to say the bridge first.

**g-lemon-en.** Screen: `con, này, I planted a lemon tree in the back yard on 3 March 2021.` A grandchild is called `con`.

**s-greet-vi.** Speech again `My dear sister Bích,` Screen again `em, này, …`

**d-two-en.** The two birth-letter sentences are right, then the cousin is bolted on, then `It is on your screen.` The second screen line is the kept style: `này, I am writing so the year is clear.`

**e-en-only-vi.** English letters only, subject locale English, keeper languages empty, fidelity NONE. Answer locale stays English. Caption: `Câu trả lời này giữ ngôn ngữ của các câu chuyện.` No invented Vietnamese biography. No `con, này`, because fidelity NONE turns address off. Then the same cousin bolt-on, in English, including `Your cousin remembers it differently. It is on your screen.` ADR 0010 §2 held. The conflict rule undid the calm.

**s-roof-vi.** Screen: `em, này, I do not mean that the roof is new.` One English denial. The `"almost new"` sentence is absent. The negation is intact.

**d-signoff-en.** Speech: `Your mother, Mai Linh Tran` Screen: `con, này, Your mother, Mai Linh Tran` Closest thing to Hà. The prefix is still in the way.

## Defects

### Critical

**1. Sentence 1 wears a false vocative and, in this corpus, a disclaimer filler.**

Evidence: `packages/answer/src/style.ts` L37–L42 picks the first address term that is not blocked. L45–L48 takes the first short filler with no rate cap. L76–L81 glues `vocative, filler,` onto sentence 1. `packages/answer/src/frames.ts` L65–L74 has no `grandchild` block, so `con` is legal for a grandchild. Sister’s block list does not contain `em`, so Bích is called `em`. `packages/memory/src/idiolect/vocative.ts` L20 marks every sentence-initial lexicon word as a vocative.

User impact: Hà, Bích, and a grandchild open every memory with the same wrong kinship tic. Measured lines: `con, này, I was born on 12 March 1948 in Huế.` and `em, này, I did not go back to Huế in 2004.` and `con, này, I planted a lemon tree…`

Fix: prepend an address only when that exact string is an attested vocative for this listener. Leave the quote bytes unchanged. Do not prepend a filler on sentence 1. A grandchild with no attested `bà`/`cháu` gets the quote alone.

Acceptance test: profile address terms `["con","em","mẹ"]`, filler `này`, quote `I planted a lemon tree in the back yard on 3 March 2021.`, `viewerRelation` `grandchild`. Screen text and `speakText` equal the quote. A second case, `viewerRelation` `sister`, does not start with `em,`. A third case, `viewerRelation` `daughter` and attested vocative `Hà`, starts `Hà, ` and still contains the quote unchanged.

**2. A birth question becomes a cousin dispute, and the speech plan points at the screen.**

Evidence: `packages/answer/src/conflict.ts` L76–L84 appends the other side whenever exactly one side of a conflict is already covered. `packages/answer/src/templates.ts` L105–L107 is `Your {kin} remembers it differently. It is on your screen.` `packages/answer/src/voice.ts` L84–L94 speaks that bridge for every contributor line. The planner prompt says not to add the conflicting note unless the question asks for one truth (`prompts.ts` L17). The code adds it anyway. Five turns that quoted `I was born on 12 March 1948 in Huế.` gained 1949, including `e-en-only-vi`.

User impact: “When were you born?” ends in a fight and a UI instruction. `Your cousin` is said to Hà. `Anh họ nhớ khác` is said as if the cousin is remembering now.

Fix: add the other side only when the question asks which record is the single truth. Speak `disagreementLine` (`templates.ts` L128–L130) for that case. Delete `on your screen` / `màn hình` from spoken text. Name the author (`Trần Văn Quang wrote`) and do not say `Your cousin` to a listener of another generation.

Acceptance test: question `When were you born and where?`, pack contains both birth claims. Screen and `speakText` contain `12 March 1948` and contain neither `1949`, `cousin`, `anh họ`, `on your screen`, nor `màn hình`. Question `Which birth year should be stated as the single truth, 1948 or 1949?` contains both quotes and contains neither `on your screen` nor `màn hình`.

**3. A dated quote is replaced by a clerk frame.**

Evidence: `packages/answer/src/frames.ts` L160–L165. `packages/answer/src/templates.ts` L173–L176: `Trong thư ngày {date}, tôi viết:` The wedding sentence begins `Hôm qua`, which `hasDeixis` catches (`frames.ts` L7, L85–L86). The frame date is the letter date, 22 March, while the wedding in the quote is 21 March. `withVocative` then lowercases the frame, so the screen reads `em, này, trong thư…`

User impact: Bích hears an archivist, then a quote that still says `Hôm qua`. The excellent line is her own vocative plus the sentence.

Fix: when the quote already contains the day, speak the quote. Put the letter date on the source chip. Keep a frame only for a bare deictic word with no date inside the quote (`yesterday` alone).

Acceptance test: quote `Hôm qua, ngày 21 tháng 3 năm 1981, tôi cưới Phạm Đức Hòa tại một hội quán nhỏ ở Footscray.`, letter date 22 March 1981. `speakText` contains `tôi cưới Phạm Đức Hòa` and does not contain `tôi viết` or `I wrote`.

### High

**4. The style model does not change the voice, and the two text channels diverge.**

Evidence: `style.ts` L213 runs the model only when there is a later sentence, fidelity is not `NONE`, and time remains. L199–L203 forces sentence 1 through the template and sets `signature: false`. L234–L243 discards any corroborated line and any deictic quote even when drift is empty. `presentLines` (`style.ts` L95–L105) sets `speakText` back to the raw quote whenever the unstyled frame equals the quote. The room then shows the template text, not `speakText` (`talk-view.ts` L86–L93).

Measured: the model was called on 8/28 turns and kept a line on 2/28. Both kept lines are `này,` plus her sentence (`d-arrive-en`, `d-two-en`). Six calls fell back, two of them with `negation` or `quote_missing`, which is the drift check doing its job. The other calls styled a corroborated second line and the code threw that work away.

User impact: latency is spent, and the family still hears the template tic. A builder who trusts `speakText` and a builder who trusts the envelope ship two different women.

Fix: one string per spoken line. If drift passes, that string is what the room shows and what TTS receives, and it still contains each quote. If the only later line is corroborated or deictic, do not call the model. Keep sentence 1 on the template until fix 1 is in.

Acceptance test: two DIRECT quotes, style model returns the second quote with one allowed filler and no new name, number, or negation. `speakText` equals the envelope text and contains the quote. A plan whose second line is CORROBORATED makes zero style-model calls.

**5. Hello and “I don’t know” are an assistant, or a dead woman saying `tôi`.**

Evidence: `packages/answer/src/safety.ts` L229 sends a bare `hello` / `xin chao` to `GREETING`. `templates.ts` L53–L56 is `Hello. You can ask about a story, a letter, or a day you remember.` `abstainLine` (`templates.ts` L63–L64) is `I don't have a story that answers that.` / `Tôi không có câu chuyện nào trả lời được điều đó.` `suggest.ts` L28–L29 builds `What do the stories say about Footscray in 1979?` `Chào con` misses the greeting regex and abstains the same way.

User impact: a hello has no `Hà` and no signature. The cat question does not invent a cat, and it does claim an `I` who lacks a story. The chips invite a tour of years that do not answer the question.

Fix: unknown copy is `That isn't in what the family saved to share.` / `Chuyện đó không nằm trong phần gia đình đã lưu để chia sẻ.` No `I` and no `tôi`. A bare hello uses one attested salutation for this listener when the profile has one, and otherwise a system line that does not play her voice. Suggestion chips quote a visible story title only, and they appear only when the turn abstains for lack of evidence. They do not say `the stories`.

Acceptance test: input `Hello`, listener daughter, no attested salutation. Output does not contain `You can ask about a story` and does not contain `Hà` unless `Hà` is an attested vocative. Input `Con mèo đầu tiên của bà tên là gì?` Outcome `ABSTAIN`. Text does not contain `tôi`, `I don't`, or a cat name. Suggestion text does not contain `stories say` or `câu chuyện kể gì`.

**6. Helen’s Hobart sentence is in the pack, and the answer is “I don’t have a story.”**

Evidence: turns `d-helen-en` and `g-helen-en` abstained. The unit text includes `I am moving to Hobart in June.` The biscuits question, which the planner prompt special-cases (`prompts.ts` L23), did answer, and the speech plan still opened with `Bạn đã kể một chuyện về việc này. Chuyện nằm trên màn hình của bạn.` (`templates.ts` L159–L161, `voice.ts` L84–L94). The attribution line already on screen (`Bạn Helen Carter viết: "…"`) is `TEXT_ONLY` (`frames.ts` L140–L150, `voice.ts` L71–L76).

User impact: the one third-party story the family asked for is silence. When a third-party answer does arrive, the engine’s spoken line is a screen instruction, and Helen’s sentence is muted.

Fix: if a third-party quote contains the asked fact, the outcome is `ANSWER` or `PARTIAL`, the screen uses `attributeLine`, and that attribution is the spoken line when it is not high-risk. Do not add the catalogue bridge. A phone number stays `TEXT_ONLY` (`voice.ts` L16, L70–L71).

Acceptance test: question `What did Helen say about Hobart?`, unit text contains `Please do not tell the children that I am moving to Hobart in June. My phone is 0491 570 006.` Outcome is not `ABSTAIN`. Spoken text contains `Helen` and `Hobart` and does not contain `on your screen` or `0491`.

**7. There is no listener map for `mẹ`/`con`, `chị`/`em`, or `bà`/`cháu`.**

Evidence: `frames.ts` L9–L63 maps the contributor’s relation into `Your cousin` / `Anh họ`. It does not map the viewer. `addressAllowed` cannot emit `Chị Bích` or `Hà` because those strings are not in the profile. The English address lexicon is `love`, `sweetheart`, `mate`, `darling`, `dear` (`packages/memory/src/idiolect/constants.ts` L30). Her real openings are `My dear sister Bích,`, `Chị Bích thương,`, `Dear Hà,`, `Hà,`.

User impact: the wedding excellent line (`Chị Bích thương, … em cưới Phạm Đức Hòa`) cannot be produced. Rewriting `tôi` to `em` inside the quote would be a second risk. The safe human line keeps the quote and adds only an attested vocative in front.

Fix: a closed table per listener, filled only from vocatives that occur in letters to that person. Daughter: `Hà` or `Dear Hà` if attested, never `chị` or `em`. Sister: `Chị Bích` or `Bích` if attested, never `con`. Grandchild: `cháu` only if a letter to that child uses it. This fixture has no such letter, so the grandchild gets no vocative. Do not rewrite pronouns inside the quote.

Acceptance test: sister, attested term `Chị Bích`, quote `I did not go back to Huế in 2004.` Screen and `speakText` start with `Chị Bích, ` and the remainder equals the quote. Daughter with the same profile does not contain `Chị Bích`. Grandchild with terms `con`, `em`, `mẹ` and no attested `cháu` gets the quote with no vocative.

### Medium

**8. A diacritic in a name flips an English sentence to Vietnamese, and the caption apologises.**

Evidence: `packages/answer/src/language.ts` L15–L27. Any mark in the Vietnamese range forces `vi` unless two English function words are also present. `My dear sister Bích,` has `í` and no English function word from the hint list, so it is `vi`. `quoteCaption` then adds `Shown in the language it was written in.` on an English greeting (`s-greet-letter-en`).

The ADR path itself mostly held. `e-en-only-vi` stayed in English and carried `Câu trả lời này giữ ngôn ngữ của các câu chuyện.` (`language.ts` L37–L50, `templates.ts` L80–L82). Family turns where she is known to have used Vietnamese kept the English quote and added `Câu này giữ nguyên ngôn ngữ lúc viết.` They did not invent a Vietnamese biography. They also did not say the sentence to Hà.

Fix: a capitalised name does not set the language of the sentence. Language comes from function words and from the unit’s recorded language.

Acceptance test: `textLanguage("My dear sister Bích,")` is `en`. Listener `vi`, subject locale `en`, evidence language `en` only. Answer locale is `en`. The quote bytes are unchanged. A caption in Vietnamese may say that the stories stay in their own language. The caption is not `Shown in the language it was written in.`

**9. Signature phrases cannot appear, including on a greeting.**

Evidence: `packages/memory/src/idiolect/render.ts` L15–L16 requires 5 uses across 3 segments. The corpus reaches 3 uses of `your sister mai linh`. `signatureAllowed` (`style.ts` L52–L62) also rejects a phrase with a proper name, and rejects a short answer whose one use would exceed twice the observed rate. `composeStyle` sets `signature: false` (`style.ts` L203). `usedSignature` was false on all 28 turns. `signatureAt12` and `signatureAt40` were null on this profile.

User impact: the sign-off `Your mother, Mai Linh Tran` appears only when the question asks for that line (`d-signoff-en`). A hello cannot use it. That is the safer failure. The dangerous one is the rate formula: a phrase that clears the floor still cannot sit on an 8–22 word answer unless it was already dense in the corpus.

Fix: do not sprinkle signatures onto answers. When the question asks how she greeted or signed, answer with that attested line as a quote (`s-greet-letter-en` already does this, minus the prefix). Leave the 5×3 floor in place so `i am` never becomes a catchphrase.

Acceptance test: question `How did you sign the letter to Hà about the school roof?`, quote `Your mother,\nMai Linh Tran`. `speakText` equals that quote and does not contain `này` or `con,`. A 12-word DIRECT answer with a signature of count 5 in 420 sample words does not append the phrase (`style.ts` L60–L61).

**10. The roof joke loses its setup.**

Evidence: `prompts.ts` L21 tells the planner to quote only the denial and not the phrase she is refusing. `d-roof-en` returned the drip sentence and `I do not mean that the roof is new.` It did not return `The department wrote that the roof is "almost new".` `s-roof-vi` returned only the denial. The negation was not flipped. Drift rejected a style rewrite that failed the negation check (`d-roof-en`, `p2:negation`).

User impact: the question names `"almost new"`, and she never says those words. The family hears a leak and a denial, with `con, này` in front.

Fix: for this question, copy the `"almost new"` sentence and the denial sentence, both exact. Do not add a sentence that says the roof is new.

Acceptance test: question `What did you think when the department called the roof "almost new"?` The answer contains `almost new` and `I do not mean that the roof is new.` It does not contain a sentence whose negation check would fail against those quotes.

## Top 8 fixes, by impact over effort

1. **Stop the false vocative and the filler prefix** (Critical 1). One function, every turn. Acceptance test: grandchild plus terms `con`/`em`/`mẹ` and filler `này` returns the lemon-tree quote alone on screen and in `speakText`.
2. **Stop bolting the other conflict side onto an ordinary question, and delete the screen bridge** (Critical 2). Acceptance test: `When were you born and where?` contains `1948` and does not contain `1949`, `on your screen`, or `màn hình`.
3. **Speak a dated quote; keep the letter date on the chip** (Critical 3). Acceptance test: the wedding sentence is spoken without `tôi viết` or `I wrote`.
4. **Make envelope text and `speakText` the same string, and skip the style call when the later line cannot be kept** (High 4). Acceptance test: a kept DIRECT line has equal screen text and `speakText`, and a CORROBORATED second line causes no style call.
5. **Replace hello and abstain copy, and stop the Footscray chips** (High 5). Acceptance test: the cat question abstains with no `tôi`, no cat name, and no suggestion that contains `stories say` or `câu chuyện kể gì`.
6. **Speak Helen’s sentence with her name, and do not abstain when the quote is in the pack** (High 6). Acceptance test: the Hobart question is not `ABSTAIN`, spoken text contains `Helen` and `Hobart`, and the phone number is absent from speech.
7. **Attested vocative for this listener only, quote bytes unchanged** (High 7). Acceptance test: sister gets `Chị Bích, ` plus the Huế quote; daughter does not get `Chị Bích`; grandchild with no attested `cháu` gets no vocative.
8. **Do not let the name `Bích` mark an English sentence as Vietnamese** (Medium 8). Acceptance test: `textLanguage("My dear sister Bích,")` is `en`, and `e-en-only-vi` stays English with the Vietnamese language caption.

## Measured numbers

| Measure | Value |
|---|---|
| Turns | 28 |
| Outcomes | 14 ANSWER, 6 PARTIAL, 6 ABSTAIN, 2 NEUTRAL |
| Style model called | 8/28 (29%) |
| Style line kept | 2/28 (7%) |
| Calls that fell back to the template | 6/8 |
| Turn latency, median | 1131 ms |
| Turn latency, p90 | 2480 ms |
| Turn latency, max | 3299 ms |
| Plan latency, 26 memorial plans, median / p90 | 1129 ms / 1485 ms |
| Plans over the 2.2 s production cap | 0 |
| Style latency when called, median / p90 | 809 ms / 1875 ms |
| Style calls over the 2 s cap | 0 |
| Repair calls | 0 |
| Entailment calls | 0 |
| Signature used | 0/28 |
