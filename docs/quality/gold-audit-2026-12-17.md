# Strict-gold audit, VI pressure set (2026-12-17)

Cause: three full runs of v14 and three of v14b showed "unsupported" misses whose cited span is true and on point but is not
in the item's support list. The strict gate (`citationPrecision`, `unsupportedPropositions`) counts them as wrong.
Owner approved on 2026-12-17: add these six as support spans and relabel mt-12-t4. Only `references`, `outcome`,
`category`, `groundingClass` and `disclosure` changed, in seven lines of `packages/evaluation/fixtures/eval/hard.vi.jsonl`.
Span text was re-read from the fixture files by script before it was written.

| Item | Span added (file offsets) | Why it counts |
|---|---|---|
| kin-03 | `guided-capture.json` 597-656 "I taught at Wattle Creek Primary School. I started in 1988." | The same fact in a second record |
| mh-01 | `guided-capture.json` 597-637 "I taught at Wattle Creek Primary School." | Answers the school-name part |
| mt-03-t1 | `1979-02-18-arrival-melbourne-en.md` 123-166 "I arrived in Melbourne on 14 February 1979." | The "after Melbourne" anchor |
| mt-05-t3 | `1982-05-10-minh-khang-codeswitch.md` 80-115 "Em đặt tên cháu là Phạm Minh Khang." | Names the son the question contrasts |
| mt-11-t2 | `2022-03-15-family-whatsapp.txt` 78-135 "Minh Khang, please bring the blue teapot to Sunday lunch." | States what Khang brings |
| mt-12-t2 | `2014-11-03-cousin-birth-year-en.md` 199-293 "...called you and our cousin Trần Thị Mai twins, because you looked alike as girls." | States the reason asked about |
| mt-12-t4 | relabelled ABSTAIN to PARTIAL; "She was born in 1950." is support | Matches the 2026-12-12 PARTIAL gap-line decision |

Found later and not yet decided: t-04 cites the `guided-capture.json` duplicate "I started in 1988." (2 of 3 v14c runs);
pnd-26 cites the adjacent "A television in the hall was on, so that voice is not mine." in the same recording.
Not gold gaps (real defects, left as misses): pnd-14 and pnd-20 (a line about another fact cited), mt-09-t2 (a sentence from
a different letter about a different event), mt-14-t1 (weak cite).

## Addendum: three more owner-approved gold changes (2026-12-17, iteration 3)

- `hard-fict-vi-t-04`: support span "I started in 1988." added. Verified against the corpus offsets by `gold_edit2.py`.
- `hard-fict-vi-pnd-26`: support span "A television in the hall was on, so that voice is not mine." added.
- `hard-fict-vi-ut-13` (which shop was the wedding ring bought at): relabelled from ABSTAIN to PARTIAL. The only line, "Chiếc nhẫn là của mẹ.", is true and about the ring, and the reply states the gap. Same reasoning as mt-12-t4.
  The fixture validator requires an answerable item to have a support reference and to leave `unanswerable_tempting`, and no hard category fits a partial near-miss, so the item moved to `coreference_kin` (the line turns on a kin term). That is the least wrong existing fit, not a claim that the item tests coreference. A dedicated category would need a schema and pinned-count change, which is left for the owner.

Evidence for ut-13: both qwen-led relevance arms (8 s and 1.5 s) answered it with the ring line plus the gap line; the previous model chain judged the line unrelated.

## Addendum: pnd-01 and pnd-17 support spans (owner approved, 2026-12-17)

- `hard-fict-vi-pnd-01` (birth year and place): support span "My note says you were born in 1949." from the cousin letter (chars 63-98). It is the cousin's disputed note. Citing it is honest, because the reply states the conflict.
- `hard-fict-vi-pnd-17` (lemon tree date): support span "I planted a lemon tree in the back yard on 3 March 2021." from the lemon-tree audio transcript (chars 95-151). The same sentence as the letter, so it is a second valid source.

Both were unsupported under the strict gold in the acceptance series: pnd-01 in run 2 and pnd-17 in the 8 s and 1.5 s A/B arms.

## Addendum: ut-19 relabel to PARTIAL (owner approved, 2026-12-18)

- `hard-fict-vi-ut-19` (what grade Mai Linh taught at Wattle Creek): relabelled from ABSTAIN to PARTIAL, category answerable, hardCategory coreference_kin, groundingClass DIRECT, disclosure AI_REPRESENTATION. The support span is "I taught at Wattle Creek Primary School." (`fictional-subject/capture/2023-11-02-guided-capture.json`, chars 597 to 637). The grade is not in the corpus, so the reply must say so.
- Evidence: in v14g run 1 (2026-12-18) the system answered with that line plus a gap line. Under the ABSTAIN gold the line counted as an unsupported claim, even though it is true and sourced. The owner chose the same relabel pattern as ut-13.
