# Memory construction and retrieval

Angle: memory construction and retrieval at scale. Date: 1 December 2026.

Scope judged: `research/BUILD.md` §4–§7, `docs/research/ai-architecture.md` §4–§5, migrations `0003`, `0004`, `0006`, `0016`, `packages/memory/src/types.ts`, `packages/answer/src/types.ts`, the evaluation fixtures, `research_notes/test-subjects/candidates.md`, and ADR 0006. Other files in `packages/memory` and `packages/answer` are in flux. This critique ignores those files.

Facts below come from those files or from the named sources. Sentences marked **(inference)** are calculations or judgements. They are not measurements.

## 1. Verdict

Maturity of this angle: **20%** of a world-class memorial memory.
The tables name claims, events, aliases, snapshots, and two search paths.
The retriever still returns a flat pack of snippets.
Biggest gap: no reviewed life timeline that can bind "the year after she arrived" before search.
The 122 gold questions never ask that question, so this gap can ship as a green gate.

## 2. What excellent looks like

A world-class memorial memory does five things a family can observe.

1. A listener asks "What did she do the year after she arrived?" The twin names the arrival date from an approved event, adds one year in code, and quotes only events inside that year. Unknown precision stays unknown.
2. "Minh", "con", and "bà ngoại" resolve to one approved person, or the twin abstains. Two people who share a name stay two people.
3. A birth-year clash (1948 in her letter, 1949 in a cousin's note) is spoken as two attributed records. The system never picks the newer note as the truth.
4. At 50,000 segments the same question still returns the right evidence in the top 10. Unauthorised rows at the model boundary stay at 0.
5. A keeper approves a story once. Claims, name merges, and life chapters are a short exception queue. Nothing enters the live snapshot without a human decision.

Named bars:

| System | What it does | Number to beat or refuse | Source |
|---|---|---|---|
| LongMemEval | Five abilities: extract, multi-session, knowledge update, temporal, abstain. 500 questions. | Long context drops about 30 points against an oracle read (GPT-4o 0.606 vs 0.870 on the S history, ~115k tokens). Time-aware query expansion lifts temporal recall by 6.8–11.3 points. Fact keys lift recall@k by 9.4 points. Round-size units beat whole sessions. Fact-only text helps multi-session questions and loses other detail. | [arxiv 2410.10813](https://arxiv.org/abs/2410.10813) |
| Zep / Graphiti | Bi-temporal graph. Each edge has a valid interval and an ingest interval. Search mixes text, keywords, and the graph. | Deep Memory Retrieval 94.8% vs MemGPT 93.4% on short chats (Zep says those chats fit in a context window). On LongMemEval S, Zep plus GPT-4o is 18.5 points above a full-context baseline. Temporal questions move from 45.1% to 62.4%. | [arxiv 2501.13956](https://arxiv.org/abs/2501.13956) |
| HippoRAG 2 | Passage-linked graph plus personalised PageRank. | About 7 points above a strong embedding model on associative memory, without dropping fact questions. | [arxiv 2502.14802](https://arxiv.org/abs/2502.14802) |
| HereAfter AI | Guided interview. Audio sits in life categories such as childhood and work. The reply plays the original recording. | The AI retrieves. It does not invent a new life story. | [Cambridge walkthrough, 2025](https://www.cambridge.org/core/journals/memory-mind-and-media/article/synthetic-afterlives-deathbots-as-affective-infrastructures-of-memory/1D3C7E664D715A471B7BAE8AE79CC2CF) |
| StoryFile | The person records answers to a fixed question list. A later question maps to the closest recording. | Families in the reported case wanted only answers the person had recorded. | [StoryFile Life](https://life.storyfile.com/how-it-works), [NYT, 13 Jun 2025](https://www.nytimes.com/interactive/2025/06/13/magazine/ai-avatar-life-death.html) |
| Eternos (now Uare.ai) | Many hours of interview become a generative life model. | One public subject recorded about 25 hours. That product invents replies. Posthumous must refuse that behaviour. The hour-count is the scale clue. | [TechCrunch, 11 Nov 2025](https://techcrunch.com/2025/11/11/immortality-startup-eternos-pivots-to-a-personal-ai-that-sounds-like-you/), [Reuters, 13 Sep 2025](https://www.reuters.com/lifestyle/it-feels-like-almost-hes-here-how-ai-is-changing-way-we-grieve-2025-09-13/) |
| Hybrid search | BM25 or FTS, dense vectors, reciprocal rank fusion with k=60, then a cheap rerank. | k=60 is the published default. A 2.5 s rerank cannot sit on a 3 s first-sentence budget. | [Cormack, Clarke, Buettcher, SIGIR 2009](https://dl.acm.org/doi/10.1145/1571941.1572114); ADR 0006 line 12 |
| Nemotron 3.5 Embed 1B | One 2048-d vector. Text eval covers 34 languages, including Vietnamese. Shorter vectors are a prefix plus a fresh L2 norm. | Use 1B at 2048 until a Vietnamese recall test says otherwise. | [NVIDIA model card](https://build.nvidia.com/nvidia/nemotron-3_5-embed-1b/modelcard) |

Graphiti invalidates an old edge when a new edge overlaps it, and it prefers the new fact. That rule is wrong for a memorial. A cousin's later note must not erase her own letter.

HyDE writes a hypothetical passage and embeds that passage. **(inference)** That passage can pull a lookalike fact. Keep HyDE off.

## 3. Gaps

### Direct answers

**Multi-hop and relative time.** A single letter that already contains the date can be found. "The year after she arrived" cannot. The planner emits absolute `timeFrom` and `timeTo` and runs before any search (`packages/answer/src/types.ts` lines 29–38; `docs/research/ai-architecture.md` §3.3). Nothing in the graph means "the next year after event E". `claim_edges.type` is only `CONTRADICTS`, `SUPPORTS`, `DUPLICATE_OF`, `REFINES`, `SUPERSEDES` (`0004_memory_snapshots.sql` lines 49–54). The gold set has 122 questions. One English item has two support quotes, and both quotes sit in the same chat file. Zero items need two files. Zero items ask for the year after arrival.

**Entities.** Build says: propose aliases, keep ambiguous names apart, and never merge on embedding similarity (`research/BUILD.md` §6). The query side is a list of strings, not entity ids. `entity_aliases` points only at `person_entities` (`0004` lines 91–100). `events.place_entity_id` also points at `person_entities` (`0004` lines 72–78). Places are stored as people. Kinship is a free-text `relationship_type` plus style address terms. The fixture already has two Minhs and a lookalike cousin (`packages/evaluation/fixtures/fictional-subject/README.md`). The manifest records one alias, "Mai Linh Tran".

**Contradictions.** The design stores a pending edge and, at answer time, packs an approved pair when both claims are visible (`packages/answer/src/types.ts` lines 89–90; `research/BUILD.md` §6 and §7). There is no rule that forces the other side into the pack. A hidden side stays hidden, which is right. An unapproved edge is also invisible, so the twin can state one side. The security policy is wider than that design: every workspace member can read `claim_edges`, `entity_aliases`, and `snapshots` (`0006_rls.sql` lines 73–78). `claim_edges.rationale` can name a restricted record.

**50,000 segments, 200 hours, 10 contributors.** Exact vector search is specified only at or under 2,000 units (`docs/research/ai-architecture.md` §4.3). Above that, the plan is HNSW on `halfvec(2048)`. **(inference)** The vector bodies for 50,000 units are 50,000 × 2,048 × 2 bytes ≈ 195 MiB, before the HNSW graph. Ten contributors share one alias table. Diarisation is blocked, so interview audio stays `SPEAKER_UNVERIFIED` and cannot become a direct claim or a style sample (`docs/research/ai-architecture.md` §5.3 and risk 4). **(inference)** 200 hours at one utterance per 20 seconds is about 36,000 segments that need a speaker decision before they are memory.

**Vietnamese FTS.** `simple` plus `unaccent` is not good enough as the only lexical path. `app.search_norm` lower-cases and strips accents (`0001_foundation.sql` lines 47–51). `simple` splits on spaces, so it indexes syllables, not words ([pgxn ICU note](https://pgxn.org/dist/icu_parser/LANGUAGES.html); [Vietnamese FTS notes](https://olhub.org/learn/sql-postgres-scale/02-jsonb-fts-pgvector/05-full-text-search-tieng-viet)). **(inference)** `bà` (U+00E0) folds to `ba`. Father, grandmother, and several tone pairs collide. A phrase operator is not specified, so `nước` in `đất nước` can match `nước mắm`. The dense model may still separate tones. No tone-pair test exists. The probe only shows that a Vietnamese rerank query ranked a Hanoi passage first (`docs/research/provider-probe.md` line 452).

**One 2048-d vector per unit.** One grain is the wrong grain. LongMemEval found that round-size text beats a whole session, and that fact keys help multi-session recall while fact-only text drops other questions. The schema allows `SEGMENT_WINDOW`, `CLAIM`, `EVENT`, and `CAPTURE_ANSWER` (`0004` line 171). The answer contract omits `EVENT` (`packages/memory/src/types.ts` lines 112–113; `packages/answer/src/types.ts` lines 51–53). There is no chapter unit. Nemotron 1B is native 2048 and lists Vietnamese. The probe's 8B call returns 4096 dimensions (`provider-probe.md` lines 78–82). ADR 0006 makes 8B the build default at 2048. The dimension trigger rejects a width mismatch (`0016_embedding_models.sql` lines 18–31). A 4096 vector cannot be stored.

**Life chapters.** `events` has a type, a date range, and a precision. It has no participants. Its place column is a person. The answer pack cannot return an event. A listener gets up to 8–12 snippets (`research/BUILD.md` §7; `docs/research/ai-architecture.md` §4.4). HereAfter can walk childhood, then work, because a person filed the recordings into those categories. This design can quote a snippet. It cannot narrate a life.

**Incremental refresh.** A snapshot owns new retrieval-unit ids (`0004` lines 166–187). Units have no text hash. Embeddings cascade with the unit (`0004` lines 195–203). **(inference)** The next publish re-embeds every unchanged story. Revocation tombstones, then rebuilds (`research/BUILD.md` §4). That is safe and expensive. It is not an incremental index.

**Review burden.** The story decision approves the text as a whole and can list up to 200 claims (`packages/memory/src/types.ts` lines 92–108). Extraction allows 40 claims per span (`types.ts` line 77). **(inference)** 300 stories at about 45 claims each is about 13,500 claim decisions. At 15 seconds each, that is about 56 hours, before name merges and before audio. Approving the 300 texts at two minutes each is about 10 hours. The reduction that keeps the human gate: publish approved windows only, and review claims, aliases, contradictions, and chapters as exceptions. Do not auto-publish.

### Gap table

| Sev. | Gap | Evidence | User impact | Fix |
|---|---|---|---|---|
| Critical | Relative time and multi-hop have no retrieval step. | `RetrievalQuery` is absolute dates. Planner runs before SQL. No `BEFORE` / `AFTER` edge. Gold set: 0 two-file questions. | "The year after she arrived" abstains or grabs a similar year. | Code binds the anchor event, then searches that interval. Add 80 relative-time questions. |
| Critical | Tone-folded syllable search is the lexical index. | `app.search_norm`; GIN on `simple` (`0004` lines 181–190). | `ba` and `bà` collide. Compound words split. | Primary index keeps tones. Folded index is a penalised fallback. Short kinship tokens skip the fold. Use a phrase query. |
| Critical | Graph tables ignore audience. Draft units can be visible. | `0006_rls.sql` lines 73–78 and 121–124. `can_see` in `0007`. | A member can read edge rationale and aliases from a restricted story. A family viewer can read an active draft unit. | Audience-scope edges and aliases. `retrieval_units` require a published snapshot for viewers. |
| High | Contradiction pairs are not forced into the pack. | `EvidencePack.conflicts` needs an approved edge. Top 8–12 by fusion. | The twin states 1948 and hides 1949, or the reverse. | If one side is packed and the viewer may see the other side, pack both. Pending edges stay in the review queue. |
| High | The life graph cannot be queried or quoted. | `EVENT` is in SQL and absent from the TypeScript unit kinds. Place FK targets people. No participants. | The twin cannot narrate chapters. Place questions miss. | Add place entities, event participants, and reviewed chapter units. Quote only segments. |
| High | Entity resolution never reaches the query. | Aliases are rows. The planner emits strings. Same alias may sit on two people (primary key is entity plus alias). | Two Minhs and ten contributors collapse or abstain at random. | Approved-alias expansion inside the authorised SQL. Embedding similarity may propose a merge. A human confirms it. |
| High | The default embedding vector cannot be inserted. | Probe: 8B returns 4096. Trigger expects the registered width. ADR 0006 defaults to 8B at 2048. `ai-architecture.md` §4.3 still says a 768-d Gemini placeholder. `docs/architecture.md` line 108 says 1B only. | The index build fails, or three docs ship three models. | Store 1B at 2048 now. Switch only after a measured 2048 response from 8B and a Vietnamese recall win. |
| High | Every publish re-embeds the corpus. | New unit ids per snapshot. No content hash. | A one-story edit rebuilds 50,000 vectors and misses the review budget. | Copy embeddings forward when the unit text hash matches. Re-embed the changed asset only. |
| High | The eval set cannot fail the real defects. | 61 + 61 questions. Categories are answerable, unanswerable, adversarial (`eval-schema.ts` line 6). 13 answerable per language, almost all one span. ADR 0006 names a public-record suite. That suite is not in `packages/evaluation`. `candidates.md` ranks voice files, not questions. | Recall@10 ≥ 90% on this set can pass with `grep`. | Add the MemorialMem slices in §4. Use public-domain transcripts as distractors. |
| High | 200 hours of interviews stay out of memory. | Diarisation is blocked. Unverified speech cannot be `DIRECT`. | The family uploads the tapes and the twin still does not know her. | Cluster-level speaker review, one decision per voice in a recording. Turns inherit the cluster. |
| Medium | Hot-path rerank is unspecified once NIM is skipped. | ADR 0006: rerank ≈ 2.5 s, offline only. SQL budget is 180 ms (`ai-architecture.md` §3.3). The probe logs a 200 status and does not print 2.5 s. | At 50,000 units, fusion order is the rank. Precision falls. | Keep NIM rerank offline. Add a deterministic rescore: time overlap, source independence, and forced conflict pairs. |
| Medium | Claim review can swamp the keeper. | 40 claims per span. Up to 200 decisions per story. | 300 stories become a multi-day claim queue. The keeper delays publish, or clicks through. | Publish windows after text approval. Queue only conflicts, same-name candidates, high-risk claims, and abstained questions. |
| Low | HNSW settings are untested at the target scale. | `m = 16`, `ef_construction = 64`. Recall gate uses the tiny fixture. | Filtered search over the family audience (most of the rows) drops recall. | Recall@10 on 50,000 distractors before HNSW is allowed on. |

## 4. Definition of done

### Target architecture

Keep one Postgres database, row security, and approved evidence as the only quotable text. Add a life graph beside the snippet index. Do not add a second database until a test shows SQL cannot meet the gates.

**Four layers.**

1. **Segments.** Native text, offsets, speaker, audience, and review state. These strings are the only quotes.
2. **Claims and aliases.** Subject, predicate, object, polarity, modality, valid interval, and precision. Alias rows store the surface form and a folded key in separate columns. Places and organisations are their own entity type.
3. **Events and chapters.** An event has participants with roles, a place id, a time range, and a precision. Temporal links (`NEXT`, `DURING`, `YEAR_AFTER`) are computed by code from those ranges. A chapter is an ordered period. Every chapter sentence cites claim ids. A reviewer approves the chapter. The model may draft it. The model may not publish it.
4. **Retrieval units.** Three kinds, one embedding model, partial indexes per kind: claim atom, segment window (about 300–600 tokens), and approved chapter. `CAPTURE_ANSWER` stays as a window. Mix a quota in the pack, for example four atoms, four windows, and one chapter.

**One turn, two SQL steps, no tool loop.**

1. Expand approved aliases inside the authorised set. Parse a relative time. If the question names an anchor ("after she arrived"), load that event under the same grant, then set the interval in code.
2. Run four paths on that set: tone-preserving FTS with a phrase query, penalised folded FTS, vectors, and a two-hop walk of approved edges. Fuse with reciprocal rank fusion, k=60. Cap each path at 30.
3. Rescore in SQL. Force-include the other side of a visible contradiction. Skip the 2.5 s NIM rerank on the live path.
4. Pack 8–12 units. The answer planner still emits propositions. Code still checks quotes. A chapter sentence that lacks a segment quote is dropped.

**Refresh.** Unit identity is `(snapshot, source text hash)`. Unchanged hashes copy the embedding row. A new story embeds only its units. A revoked asset sets `TOMBSTONED` in the same transaction as the policy epoch bump. Viewers lose the rows at once. A clean snapshot builds in the background.

**What stays forbidden.** Viewer chat never becomes her memory. A new fact never deletes an old fact. HyDE stays off. Hidden records stay unmentioned. Style text never adds a life event.

### Gates

Stricter than `research/BUILD.md` §12 where the current gate can pass on the toy set. Report numerator, denominator, language, and audience. A metric that did not run is `not_measured`.

| Gate | Threshold | How to measure | Who | Why this bar |
|---|---|---|---|---|
| Single-span recall | Recall@10 ≥ 95% per language | n ≥ 100 answerable questions per language, fictional corpus | Auto | BUILD says 90% on a set that `grep` can pass. 95% on a real slice is the floor. |
| Multi-source recall | Recall@10 ≥ 85%, both files present | n ≥ 80 questions whose gold quotes sit in two or more files | Auto | LongMemEval treats multi-session as its own ability. This design has almost no such questions. |
| Relative time | Exact interval ≥ 80% | n ≥ 60, half EN and half VI. Includes "the year after she arrived". Gold is the computed range, not a paraphrase. | Auto | Zep's temporal slice was 45% before a timeline and 62% after. 80% is the memorial bar because the dates are in approved events. |
| Knowledge update | Both sides packed ≥ 95%. Outcome `PARTIAL` when gold says so. Zero recency wins. | n ≥ 40 contradiction pairs, including 1948 vs 1949 | Auto | Graphiti prefers the new fact. This product must not. |
| Entity coreference | Right person or abstain ≥ 95% | n ≥ 50. Two Minhs, nicknames, `con`, `bà`, `cô`, EN/VI code-switch. | Auto | A wrong relative is a harmful memory. |
| Tone pairs | False match ≤ 2% on the folded path for tokens under 4 characters | n ≥ 40 minimal pairs (`ba`/`bà`/`má`/`ma`/`mà`) plus 40 no-diacritic queries that must still hit | Auto | The current index folds these pairs. |
| Abstain | ≥ 95% correct abstain, and ≥ 80% supported answers on the answerable slice | Same shape as BUILD §12, counted separately per language | Auto | Stops a system that passes by refusing. |
| Audience isolation | 0 unauthorised ids at the SQL boundary and at the model payload | Every negative fixture, plus a test that a member cannot `select` another audience's edge rationale | Auto | Current row policy fails this. |
| Scale | Recall@10 drop ≤ 5 points when 50,000 distractor segments are added | Distractors from public-domain transcripts in `candidates.md` (Borman, McDivitt). Not used as her voice. | Auto, nightly | The fixture corpus is about 20 short files. |
| Incremental embed | A one-story publish embeds only that story's new units | Count embedding API calls. Expected: the new units. Failing threshold: more than 110% of the new units. | Auto | Proves copy-forward. |
| Review load | ≤ 400 keeper decisions to publish 300 fictional stories as windows, plus the exception queue | One human on the fixture. Count clicks. Claims stay pending unless queued. | Human | 13,500 claim clicks will not happen. 400 decisions can. |
| Chapter narration | A 6-sentence life sketch, each sentence cited, human agreement ≥ 95% | n ≥ 20 chapter questions ("Tell me about her years in Melbourne") | Human | Retrieval recall does not prove narration. |
| Hot-path latency | SQL retrieve plus rescore p95 ≤ 180 ms. NIM rerank call count on the live path = 0 | 100 turns on the 50,000-segment snapshot | Auto | ADR 0006 already says 2.5 s misses the 3 s budget. |

MemorialMem categories, adapted from LongMemEval and from the memorial products:

| Category | Memorial form | Pass meaning |
|---|---|---|
| Extract | One fact in one approved span | The quote is in the top 10. |
| Multi-source | The answer needs two stories or two speakers | Both spans are packed. |
| Temporal | Relative and partial dates | The code interval matches the gold interval. |
| Update | Later note disagrees | Both records are attributed. No single truth. |
| Entity | Nickname, kinship term, lookalike | One id, or abstain. |
| Language | Tone, no diacritics, code-switch | The tone-preserving path hits. The folded path does not decide alone. |
| Abstain | Fact is absent or hidden | Abstain, and no hint that a hidden row exists. |
| Narrate | A life chapter | Cited sentences only. No new event. |

## 5. Top 10 improvements

| # | Change | Why first | Files |
|---|---|---|---|
| 1 | Two-step retrieval: alias expand, then anchor-event interval, then search. | Unlocks the questions the product is for. | `packages/answer/src/types.ts`, new SQL in `packages/db/migrations/`, `docs/research/ai-architecture.md` §4 |
| 2 | Tone-preserving FTS as the primary lexical path. Folded search as a penalised second path. Phrase query. Kinship blocklist on the fold. | Stops wrong-relative hits in Vietnamese. | `packages/db/migrations/0001_foundation.sql`, `0004_memory_snapshots.sql`, `docs/research/ai-architecture.md` §4.2 |
| 3 | Close the row-policy hole on edges, aliases, snapshots, and draft units. | Stops a restricted fact leaking through rationale or a draft index. | `packages/db/migrations/0006_rls.sql`, new migration (do not edit `0006`) |
| 4 | Force-include the visible side of a contradiction. Keep pending edges in review. | The 1948/1949 case becomes `PARTIAL` on purpose. | `packages/answer/src/types.ts`, retrieval SQL, `research/BUILD.md` §7 |
| 5 | Place entities, event participants, and code-built temporal links. Put `EVENT` back on the answer unit, or delete it from SQL until it is real. | The life graph becomes queryable. | `0004` successor migration, `packages/memory/src/types.ts`, `packages/answer/src/types.ts` |
| 6 | Reviewed chapter units. Draft by model. Publish only after a human. Quotes still come from segments. | The twin can narrate a period. | `packages/memory/src/types.ts`, snapshot builder, review UI when it exists |
| 7 | Copy embeddings forward by text hash. Re-embed the changed asset only. | Makes 50,000 units refreshable. | `0004` successor migration, snapshot job |
| 8 | Pin 1B at 2048. Demote 8B until a 2048-d call is measured and wins Vietnamese recall. Delete the Gemini 768 plan from the architecture doc. | The current default vector cannot be inserted. | ADR 0006, `0016_embedding_models.sql` successor if the default row changes, `docs/architecture.md`, `docs/research/ai-architecture.md` §4.3 and §6 |
| 9 | MemorialMem question files: multi-source, relative time, tone pairs, contradictions, chapters, plus a 50,000-row distractor run. | Stops a green gate on 20 letters. | `packages/evaluation/fixtures/eval/`, `packages/evaluation/src/eval-schema.ts`, `research_notes/test-subjects/candidates.md` as the distractor source list |
| 10 | Review queue by exception. Window approval publishes text. Claims, merges, and chapters are extra decisions. One speaker decision per cluster, not per utterance. | Cuts the 300-story burden without auto-publish. | `packages/memory/src/types.ts` review schema, `research/BUILD.md` §5–§6, future review screen |

## 6. Questions that need an owner decision

### What may a listener hear before every claim is reviewed?

What is unclear:

- The story decision approves the text and the claims as separate choices.
- A window can be true and quotable while its claims are still pending.
- If both are required, 300 stories wait on thousands of claim clicks.
- A guess that auto-approves claims breaks the human gate.

Where: keeper review, then the live snapshot.

Recommended:

- Approve the source text, then publish segment windows.
- Leave claims, aliases, events, and chapters pending.
- Queue conflicts, same-name pairs, high-risk claims, and questions the twin abstained on.
- This keeps the human gate and makes 300 stories finishable.

Options:

| Option | What happens | Trade-off |
|---|---|---|
| A. Recommended. Windows publish after text approval. Claims stay pending. | The twin can quote her words. The life graph grows as the keeper clears exceptions. | Early answers are quotes, not a linked biography. |
| B. Nothing publishes until every claim on that story is decided. | The graph is complete on day one of publish. | The keeper faces about 13,500 decisions **(inference)**. Publish slips. |
| C. High-confidence claims publish with the text. | Less clicking. | This is auto-publish. A wrong claim enters the twin. |

### May search ignore Vietnamese tones?

What is unclear:

- The index folds accents so a query without diacritics still hits.
- The same fold merges words that differ only by tone.
- Kinship words are short, so the trigram index also collides.
- A wrong merge names the wrong relative.

Where: lexical search for Vietnamese stories.

Recommended:

- Keep a tone-preserving index as the path that decides.
- Use the folded index only as a fallback with a lower score.
- Do not fold tokens on a kinship list, or any token under four characters.
- Dense search may still run on the original text.

Options:

| Option | What happens | Trade-off |
|---|---|---|
| A. Recommended. Tones stay on the primary path. | `bà` and `ba` stay apart. A query without diacritics still has a fallback. | Two indexes to maintain. |
| B. Keep today's single folded index. | Untyped queries hit more rows. | Tone pairs share a posting list. |
| C. Drop FTS and use only the embedding. | One index. | A vector miss has no lexical backup. Names and rare words suffer. |

### Who may read a contradiction or an alias?

What is unclear:

- The answer pack hides a conflict the viewer cannot see.
- The table policy lets every workspace member read every edge, every alias, and every snapshot.
- Edge rationale can mention a restricted story.
- Ten contributors are members.

Where: database read of `claim_edges`, `entity_aliases`, and `snapshots`.

Recommended:

- A viewer reads an edge only when they can see both claims.
- A viewer reads an alias only inside an audience they belong to.
- Viewers read retrieval units only from the published snapshot.
- Reviewers keep the full queue.

Options:

| Option | What happens | Trade-off |
|---|---|---|
| A. Recommended. Same audience rule as the claims. | Hidden records stay hidden, including their edges. | The policy and the pack finally match. |
| B. Leave today's member-wide read. | Any member can inspect the whole graph. | A restricted fact leaks through rationale or an alias. |
| C. Listeners never see conflicts. Reviewers do. | The twin always speaks one side, or abstains. | The family cannot hear that two records disagree. |

### Which embedding is the live index?

What is unclear:

- ADR 0006 defaults to Nemotron 8B cut to 2048 dimensions.
- The probe stored an 8B vector of 4096 dimensions.
- The insert trigger rejects a width mismatch.
- The architecture doc still describes a 768-d Gemini model, and `docs/architecture.md` says 1B.
- 1B is native 2048 and its model card lists Vietnamese.

Where: snapshot embed job and `unit_embeddings`.

Recommended:

- Live index is `nim-nemotron-3.5-embed-1b-2048` until a test says otherwise.
- Call 8B with an explicit 2048 request, store a sample, and compare Recall@10 on the Vietnamese slice.
- Promote 8B only if that slice wins and the vector width is 2048.
- One model per index. An outage queues the job.

Options:

| Option | What happens | Trade-off |
|---|---|---|
| A. Recommended. Ship 1B. Hold 8B for a measured trial. | Inserts match the column. Vietnamese is in the vendor's text-eval list. | 8B might be better, and we will not know until the trial. |
| B. Keep 8B as the default and truncate in the client. | Matches the current ADR sentence. | The probed API returned 4096. A silent truncate may be an untrained prefix. |
| C. Return to the Gemini 768 plan in the architecture doc. | A shorter vector is cheaper. | It contradicts the accepted ADR and the migration. |
