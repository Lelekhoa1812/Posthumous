# Clarification in conversation: design brief for CLARIFY

Date: 2026-12-22. Purpose: decide what the memorial agent does when a question has two or more readings in the stories (for example two trips: Huế 1998 and Đà Lạt 2006), or has no clear referent ("What did he say about that?").

Every claim below cites a page that was opened. Items marked **unverified** come from search snippets or abstracts the fetch tool could not open.

## Findings

1. **Repair is routine and cheap.** In 12 languages (48.5 hours, 2,053 cases), a listener asked for clarification about once every 1.4 minutes. The clarification and its fix together were about as long as the turn they repaired (ratio about 1.2:1). Asking back is normal and need not derail talk if it stays short. [Dingemanse et al. 2015, PLOS ONE](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0136100)
2. **Three formats cover about 92% of cases.** They are open ("Huh?"), restricted request ("Who?") and restricted offer, which proposes a candidate understanding to confirm ("She had a boy?"). People pick the most specific format they can manage. The paper calls this the strongest-initiator rule: the asker does more work so the pair does less. A restricted offer gets the shortest reply, usually "yeah". An open request gets a full repeat. [Dingemanse et al. 2015](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0136100)
3. **Open initiators are for real hearing trouble.** They are more likely with noise, overlap or distraction, and less likely after an answer. [Dingemanse et al. 2015](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0136100)
4. **Vietnamese repair follows seniority.** Data: 96 cases from Hanoi peer conversation. Seniors use open "ha?" or "cái gì?", which passes the work to the junior. Juniors repeat the senior's words with "à" to confirm (21 of 30 repeat-plus-particle cases ran junior to senior). Bare open initiators to a senior read as abrupt. "Dạ?" is the deferential open form. [Sidnell & Vũ 2024, Frontiers in Sociology](https://www.frontiersin.org/journals/sociology/articles/10.3389/fsoc.2023.1205433/full)
5. **Particles carry an expectation.** A polar question with "à" signals that the speaker expects "yes". "Hả" only marks that there is some reason to expect "yes" and fits surprised questions. The paper does not cover "ạ" or politeness. [Erlewine & Nguyen 2025, Languages](https://www.mdpi.com/2226-471X/10/9/238/htm)
6. **Ambiguity is common in QA.** Over half of NQ-open questions are ambiguous, often through event and entity references. AmbigQA's target output is every plausible answer, each paired with a disambiguated question. [Min et al. 2020, EMNLP](https://aclanthology.org/2020.emnlp-main.466)
7. **Cover-both is a valid answer form.** ASQA asks for one long-form answer that covers each reading, so that a reader can answer every reading from it. [Stelmakh et al. 2022, EMNLP](https://aclanthology.org/2022.emnlp-main.566)
8. **Ask only when it pays.** Zhang & Choi estimate uncertainty over user intents and clarify only where it helps. With clarification capped at 10% of examples, their selection roughly doubled the gain over random selection. [Zhang & Choi, NAACL Findings 2025](https://arxiv.org/abs/2311.09469)
9. **Asking everything is a known failure in shipped voice products.** On Alexa, the top hypothesis was right 77% of the time even when rival hypotheses scored close. Always asking caused many needless questions, and a learned ask-or-not model raised clarification F1 by 81%. The example format names both candidates: "fifteen or fifty minutes?". [Amazon Science 2021](https://www.amazon.science/blog/reducing-unnecessary-clarification-questions-from-voice-agents); [arXiv 2109.12451](https://arxiv.org/abs/2109.12451)
10. **Models rarely ask, and retrieval makes it worse.** LLMs spot ambiguity when asked to judge it but default to answering directly, and retrieved context widens that gap. [Su & Cardie 2026](https://arxiv.org/abs/2605.25284). Prompting does not reliably fix detection and can add overconfidence [CLAMBER, ACL 2024](https://aclanthology.org/2024.acl-long.578). Training on simulated future turns teaches when to ask and when to answer [Zhang, Knox & Choi, ICLR 2025](https://arxiv.org/abs/2410.13788).
11. **Question quality decides whether users gain.** High-quality clarifying questions improved performance and satisfaction. Low- and mid-quality ones were harmful, and no question would have been better. [Zou et al. 2023, TOIS](https://repository.tudelft.nl/record/uuid:5853dff7-a31c-446d-92f7-fd2748d196ed). In voice, users were not dissatisfied by clarification prompts and sometimes enjoyed them. The best format depended on the number and length of options. [Kiesel et al. 2018, SIGIR](https://api.semanticscholar.org/graph/v1/paper/DOI:10.1145/3209978.3210160?fields=title,abstract,year,authors)
12. **Clarifying raises trust, and can lower scrutiny.** With N=180, clarifying questions raised satisfaction and perceived understanding. Participants also accepted more wrong responses unchanged. [Zheng et al. 2026](https://arxiv.org/abs/2611.01087)
13. **Shipped-assistant policy matches.** OpenAI's Model Spec says an assistant may answer robustly across readings or make a safe, stated guess. It also says clarification should be worth its cost, and clarifying questions are a default only in interactive use. [OpenAI Model Spec source](https://raw.githubusercontent.com/openai/model_spec/main/model_spec.md). The full clarifying-questions section could not be retrieved.
14. **Grief talk is built from storytelling.** A CA study of grief conversations found five recurring parts, including recounting memories of the deceased, built from troubles-telling and storytelling sequences. This is a bachelor's project and only the abstract was read. [Ng 2024, NTU](https://dr.ntu.edu.sg/handle/10356/178218)

## What humans actually do

People do not stop to ask "which one?" in the open. When they can narrow a question down, they offer their best guess for a yes ("You mean the Huế trip?") or name the options. They save open "huh?" for hearing trouble. Repair is frequent, short and quickly closed, and the asker does the narrowing work. In Vietnamese the junior or deferential party does more of this checking, using repeat-plus-"à", and avoids bare "hả?". No study was found of how older tellers handle "which time?" in family reminiscence (see uncertainties).

## Recommendation for the memorial agent

**Decide in this order (one model triage step, per the owner's model-over-regex preference):**

1. **Resolve from context first.** Use session memory, the previous turn and the story last played. If they settle the referent, answer and do not ask.
2. **One reading clearly better supported:** answer it, then name the other in one short clause. This is the candidate-understanding pattern without the extra turn.
3. **Short factual question that differs by reading** ("When did mum travel?"): cover both in one or two sentences, ASQA style. Do not ask.
4. **Comparable support, long story answers, and the readings lead to different stories and clips:** ask a restricted offer that names the candidates.
5. **No referent at all** ("that" with no prior topic): ask one gentle open invitation that names topics only if the stories offer an obvious few. This is a missing referent, not a gap; if nothing in the stories matches, use the existing not-found gap line.

**Format of the clarifying question:**
- Name at most 2 candidates, or 3 only if all are short. Use more than that only as "a few trips, for example X and Y".
- Give each candidate one label taken from the approved evidence this viewer may see (Invariant 4): place plus year, or a person. Never name a story the viewer cannot see, and never invent a label.
- Keep it to one sentence of about 15 words. No apology and no system talk. Play no clip before the choice is made.
- English: "Mum told two trip stories, Huế in 1998 and Đà Lạt in 2006. Which one shall we hear?"
- English, answer-first: "In 1998 she went to Huế… [answer + her clip]. She also told one about Đà Lạt in 2006, if you meant that."
- Vietnamese (use the session's kin term for the viewer): "Mẹ kể về hai chuyến đi: Huế năm 1998 và Đà Lạt năm 2006. Con muốn nghe chuyến nào ạ?"
- Vietnamese, answer-first: "Năm 1998 mẹ ra Huế… [answer]. Mẹ cũng kể chuyến Đà Lạt năm 2006, nếu con muốn nghe."
- Vietnamese confirm-check (one candidate is likely): "Chuyến Huế năm 1998 phải không ạ?" Never use bare "hả?". Use "à" only as a repeat-to-confirm, and add "ạ" when the viewer may be senior.

**Loops:**
- Allow at most one clarifying question per user question, and never two in a row.
- If the reply does not resolve it, answer the best-supported reading and mention the other. Do not ask again.
- Never clarify on a turn that follows a gap line.

**Follow-up handling:**
- Keep the pending candidates as an ordered list in session memory for one turn.
- Resolve the reply by ordinal ("the first one", "cái đầu"), year ("năm 1998"), place, person or partial name.
- "Both" or "cả hai": tell them in order, one after the other.
- "Either", "sao cũng được" or silence: pick the first-named candidate.
- A new question drops the pending list.
- Log only the decision kind (ask, answer-and-mention, cover-both) and whether the reply resolved it, never the content (Invariant 7).

**Measure:** track how often the agent asks and how often replies resolve the question. Zhang & Choi's 10% is an experimental budget, not a product target. The ceiling is a product decision (unverified).

## Open uncertainties

- No study was found of "which time?" handling in older relatives' storytelling or reminiscence, or of whether asking back burdens bereaved listeners. The grief evidence is one bachelor's abstract.
- Not opened (bibliographic details or abstracts from search only, **unverified**):
  - Schegloff, Jefferson & Sacks 1977 (*Language* 53(2)) and Schegloff 2000 (*Applied Linguistics* 21(2)): the [Schegloff 2000 archive page](https://www.conversationanalysis.org/schegloff-media-archive/when-others-initiate-repair-2000/) gave only the positional abstract.
  - Stivers & Robinson 2006 on a preference for progressivity.
  - Pomerantz 1988 on offering a candidate answer.
  - Kendrick 2015 on format frequencies in English.
  - Zou et al.'s preprint finding that showing only high-quality questions shortened sessions.
- The Vietnamese particle choice in agent speech ("ạ", "nhé", kin term), and whether a narrator should sound junior or neutral, rest on peer-talk data from Hanoi. Native-speaker review is needed.
- No user study was found that tests answer-then-mention against asking. Finding 12 suggests that a clarified answer may get less checking, so citations should stay visible.
- How many options listeners can hold in a spoken question was not measured here. Kiesel et al. only say it depends on the number and length of the options.
