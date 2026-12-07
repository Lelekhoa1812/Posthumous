# Human turn-taking baselines for a voice agent

Research date: 2026-12-07. Public sources only. No credentials or paid APIs used.

## Labels

- **VERIFIED**: the page was fetched on 2026-12-07 and the number appears in the fetched text.
- **VERIFIED-SECONDARY**: the number was read from a fetched page that reports it from another study. The primary paper was not readable, so the figure is as the secondary source states it.
- **SNIPPET-ONLY**: seen only in search-result text. Not opened.
- **UNVERIFIED**: mentioned somewhere, but not confirmed in any source I could read.
- **DERIVATION**: my calculation or design choice built from labelled numbers. Not a published threshold.

WebFetch returns model-extracted text. Quotes and table values should be checked against the PDFs before any value is fixed in code.

Primary sources I could not read:
- Heldner & Edlund (2010), J. Phonetics. ScienceDirect returned HTTP 403. The UvA-hosted PDF returned raw binary. Its numbers are used only as reported by Levinson & Torreira (2015).
- Levinson (2016), TICS. The publisher redirect and the MPG PDF were not readable. Search-result text only.
- Clark & Fox Tree (2002), Cognition. Search summary only.
- Gravano & Hirschberg (2012), Interspeech. Search summary only.

---

## Key Question 0: Check of existing repo notes

Existing file: `/Users/liamle/Downloads/projects/posthumous/research_notes/Conversational agent turn-taking benchmarks/benchmarks_and_human_baselines.md`

| Existing claim | Status after this pass | Evidence |
|---|---|---|
| Stivers 2009: mean +208 ms, cross-language median +100 ms, language medians 0 to +300 ms, overall mode 0 ms | **CONFIRMED** (re-fetched) | [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) |
| Stivers: Italian 17% overlap | **CONFIRMED**, with a caveat. The sentence sits in the Italian discussion but does not explicitly say "Italian only". Attribution is likely, not certain. | [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) |
| Stivers: question-restricted sample ("whether restricted to question-answer pairs unverified") | **RESOLVED**. The response-offset sample is question–answer pairs: 350 consecutive questions per contributor, across 5 to 17 interactions, 101 conversations in total. This narrows what the 100 ms median means. | [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) |
| Stivers: Danish mean +469 ms | **NOT CONFIRMED from Stivers text**. The re-fetch did not return per-language means. Levinson & Torreira (2015) report Danish as 468 ms. **Correction candidate: 468 ms** pending the Stivers table (Table S3/S4 per the paper). | [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) |
| Stivers: Japanese fastest at +7 ms | **CONFIRMED** via secondary (Levinson & Torreira report 7 ms). | [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) |
| Dingemanse 2015: repair about once every 1.4 min; 12 languages | **CONFIRMED** | [PMC4573759](https://pmc.ncbi.nlm.nih.gov/articles/PMC4573759) |
| Dingemanse vs MPG "once every 90 seconds" | **RE-FRAMED**. This is probably rounding of the same figure (1.4 min is about 84 s), not a real conflict. The paper also gives "95% of repair initiations happen within 4.13 minutes of the last one." | [PMC4573759](https://pmc.ncbi.nlm.nih.gov/articles/PMC4573759) |
| Kendrick 2015 (OIR timing): "no value obtained" | **CORRECTED**. Most frequent OIR gap about 700 ms. Median gap for all OIRs 721 ms (n=169). | [Kendrick 2015 Frontiers](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00250/full) |
| Heldner & Edlund: "inter-turn pauses typically around 200 ms" (lecture slide) | **UPGRADED** to VERIFIED-SECONDARY. Levinson & Torreira give a modal gap of about 200 ms, attributed to H&E. | [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) |
| Heldner & Edlund: "500 ms threshold captured roughly half of gaps" | **NOT CONFIRMED and UNRESOLVED**. The secondary source gives 70 to 82% of transitions under 500 ms, which is a different statistic on a different denominator. Leave open. | [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) |
| Backchannel rate "about 6 to 9 per minute" (gate table) | **CORRECTED, widen the band**. The cited literature range is 5.82 to 9.2 per minute, but the Böttcher & Rossi (2025) study itself reports 2.3 per minute. A 6 to 9 band is the top of the literature range only. | [Böttcher & Rossi 2025](https://www.frontiersin.org/journals/communication/articles/10.3389/fcomm.2025.1655049/full) |
| Knudsen et al. 2020: verbal backchannels 16% of turns (German), 15% across West Germanic | **CONFIRMED** via secondary (cited in Böttcher & Rossi 2025). | [Böttcher & Rossi 2025](https://www.frontiersin.org/journals/communication/articles/10.3389/fcomm.2025.1655049/full) |
| CANDOR: 8.16 backchannels per minute of partner speech | **STILL UNVERIFIED**. The 2026 arXiv paper was not readable here. | Not reached |
| "About 1,000 backchannel words per hour" (2023 Science Advances) | **STILL UNVERIFIED**. | Not reached |
| TurnBench: floor transfers start a "median 151 ms before the current turn ends" | **NOT RE-CHECKED** in this pass. Carried from the first pass. | arXiv 2608.25218 (abstract) |
| Vietnamese: no human gap or overlap timing study found | **CONFIRMED** for the searches run here. Two Vietnamese studies found, neither with timing numbers. | See Key Question 6 |

---

## Key Question 1: Turn-gap distribution across languages (Stivers et al. 2009)

### Takeaway
In Stivers et al. (2009), the cross-language median response offset to a question is +100 ms, the mean is +208 ms, and language medians run from 0 ms (English, Japanese, Tzeltal, Yélî-Dnye) to +300 ms (Danish, Ākhoe Hai‖om, Lao). The sample is question–answer pairs in informal video-recorded conversation, so it is a question-response figure, not a general turn-transition figure. The paper gives no pooled overlap rate; the only overlap percentage quoted is 17% for Italian.

### Cited Findings
- Ten languages: Danish, Ākhoe Hai‖om, Lao, Italian, English, Korean, Dutch, Yélî-Dnye, Tzeltal, Japanese. [Stivers et al. 2009, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) — VERIFIED.
- Method: response offset measured from video of informal conversation. Coders first identified responses by ear, then timed them in ELAN. The text says measurement was in "10-ms increments rounded to 100 ms", which is internally odd and suggests effective 100 ms resolution. [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) — VERIFIED (ambiguity noted).
- Sample: 350 consecutive questions per contributor across 5 to 17 interactions; 101 conversations in total. [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) — VERIFIED.
- Cross-language median: "overall cross-linguistic median +100 ms". [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) — VERIFIED.
- Mean for the full dataset: +208 ms. [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) — VERIFIED.
- Language medians: 0 ms for English, Japanese, Tzeltal and Yélî-Dnye; +300 ms for Danish, Ākhoe Hai‖om and Lao. [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) — VERIFIED.
- Overall mode 0 ms. [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) — VERIFIED.
- Danish mean +468 ms (secondary report) and Japanese +7 ms (secondary report). [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY.
- Overlap: "only 17% of all responses overlap" (Italian discussion). [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) — VERIFIED (Italian attribution likely, not explicit).
- Perception: a 200 ms silence was judged a delay in most languages but on time in some. Mean on-time judgements were about 200 ms in Danish and Lao, 36 ms in Japanese and 83 ms in Tzeltal. [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) — VERIFIED in the first pass; not re-read in this pass.
- Spread: no SD, IQR or CI was present in the fetched text. The per-language table sits in supplementary tables (S3, S4) that were not in the extracted text.

### Inferences
- The median (+100 ms) is the better single anchor for a question-response. The mean (+208 ms) is pulled up by slower languages.
- The sample is face-to-face and question-driven. The cross-language spread (0 to +300 ms medians) is wide enough that one global gate would fail some language communities. A language-matched baseline is needed.
- Measurement mismatch matters for the agent. Stivers measured from a coder-judged end of the question. An agent's latency is usually measured from a VAD endpoint, which sits later than the coder's end point. Any agent gate must use the same definition as the human baseline, or the comparison is biased.

### Gaps
- Per-language means and medians beyond those quoted, and their spread, were not in the extracted text.
- Whether a 200 ms "unimodal peak" is a turn-transition figure or a question-response figure is still framed in question-response terms in the text.

---

## Key Question 2: Pauses, gaps and overlaps in general conversation (Heldner & Edlund 2010; Levinson & Torreira 2015; related)

### Takeaway
The best-sourced summary I could read is Levinson & Torreira (2015), which reports Heldner & Edlund (2010) figures and their own Switchboard analysis. Typical inter-speaker gaps are about 200 ms (modal). About 40% of transitions involve overlap, per Heldner & Edlund as cited. Gap medians in other corpora run about 264 to 389 ms, which is slower than the face-to-face question-response figures in Stivers. Heldner & Edlund's own numbers could not be read directly.

### Cited Findings

**Heldner & Edlund (2010), J. Phonetics 38(4), as reported by Levinson & Torreira (2015)**
- Gaps average around 200 ms; modal value about 200 ms. The paper's stated figures are "gaps between turns average around 200 ms". [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY.
- About 60% of speaker transitions are gaps and about 40% are overlaps. [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY.
- 41 to 45% of gaps exceed 200 ms. 70 to 82% of transitions are under 500 ms. [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY. Denominators (gaps versus transitions) are not stated in the secondary text.
- The H&E paper analysed three corpora. [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY. Corpus names were not identified in the fetched text.
- Primary abstract and PDF: [doi 10.1016/j.wocn.2010.08.002](https://doi.org/10.1016/j.wocn.2010.08.002). ScienceDirect HTTP 403; UvA-hosted PDF is raw binary. Its section list includes "Within-speaker intervals" and "Implications for speech technology" (PDF metadata). Contents not read. — UNVERIFIED at primary level.

**Other gap datasets, as cited by Levinson & Torreira (2015)**
- Brady (1968), 16 US telephone calls between friends: mean gaps 345 to 456 ms; medians 264 to 347 ms. [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY.
- Weilhammer & Rabold (2003), Verbmobil task-oriented calls: geometric means 380 ms (English), 363 ms (German), 389 ms (Japanese). [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY.
- Older English means of 410, 460 and 480 ms (Norwine & Murphy 1938; Sellen 1995). [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY.
- De Ruiter et al. (2006), Dutch: mean of −78 ms (negative, so mean overlap). [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY.
- Intra-speaker gaps run about 140 ms longer than inter-speaker gaps (ten Bosch et al. 2005). [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY.

**Switchboard analysis by Levinson & Torreira (2015), their own data**
- 348 conversations, about 38 hours. [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY (their own analysis).
- Between-speaker overlaps are 30.1% of floor transfers (as reported). [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY. The authors' denominator is floor transfers, which differs from H&E's transition denominator.
- Overlap occupies under 5% of the speech signal. [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY.

**Face-to-face versus telephone**
- Overlap in 44% of face-to-face conversations versus 52% of telephone conversations (ten Bosch et al. 2005, as cited). [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY.

**Levinson (2016), TICS**
- Turns are short and responses fast, but the processing behind them is compressed. The paper argues the system matters for language processing. [MPG news release](https://www.mpg.de/9798302/human-communication-turntaking) — SNIPPET-ONLY. DOI from search: 10.1016/j.tics.2015.10.010, TICS 20(1), 6–14. No numeric claims were read at primary level. [Turn-taking and language processing, TICS](https://www.mpg.de/9798302/human-communication-turntaking) — SNIPPET-ONLY.
- Production planning latencies cited in Levinson & Torreira (2015): about 600 ms for single-word picture naming (Indefrey & Levelt 2004); 1,500 ms for sentence planning from pictured scenes (Griffin & Bock 2000; Gleitman et al. 2007). [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY. These explain why 200 ms gaps imply prediction and early planning. They are not turn-timing baselines.

**Skantze (2021) review, Computer Speech & Language 67:101178**
- Search summary says it reviews end-of-turn detection, interruptions and cues. The 200 ms human gap is attributed there to Levinson & Torreira. [Skantze 2021 record](https://eld.bl.uk/catalog/100157127142_0x000001) — SNIPPET-ONLY.

### Inferences
- The best-supported single human figure is "about 200 ms modal, 100 to 300 ms typical" across face-to-face data. Telephone and task-oriented corpora run slower (medians about 264 to 389 ms). A voice agent on a phone or task channel should use the slower band, not the face-to-face figure (my inference).
- About 40% of transitions being overlaps means an agent that waits for silence before every turn will be out of step with human transitions. Overlap is normal, not an error (secondary-based inference).
- Within-speaker pauses run about 140 ms longer than between-speaker gaps (secondary). A silence timer tuned to between-speaker gaps will cut into a speaker's pauses. This is a direct argument against a short fixed end-of-turn timer (my inference).

### Gaps
- Heldner & Edlund's own distributions, corpus names and frame method: not read. The "500 ms captures roughly half of gaps" snippet stays unresolved.
- Within-speaker pause distribution (the "Within-speaker intervals" section): not read. No verified within-turn pause threshold exists in the sources I could read.
- Levinson 2016 numeric claims: not read at primary level.

---

## Key Question 3: Backchannels (frequency, duration, timing, cues)

### Takeaway
Measured human backchannel rates depend heavily on denominator and language. The one dataset I could read directly (German, 7 dyads) reports 2.3 per minute and an internal inconsistency. The literature range the same paper cites is 5.8 to 9.2 per minute. Lexical backchannels last about 0.32 to 0.44 s on average. Most backchannels (66% in that dataset) start while the partner is still speaking. Ward and Tsukahara's cue is a low-pitch region; the 110 ms and 700 ms timing figures come from Ward's own website, not the peer-reviewed paper I could read.

### Cited Findings

**Böttcher & Rossi (2025), Frontiers in Communication**
- German sub-corpus of the DUEL corpus, 7 face-to-face dyads (14 native speakers, mean age 23.4). Analysed the first 5 minutes of each conversation. [Böttcher & Rossi 2025](https://www.frontiersin.org/journals/communication/articles/10.3389/fcomm.2025.1655049/full) — VERIFIED.
- Own rate: 2.3 backchannels per minute of dialogue (sd 0.9), 151 in total. [Böttcher & Rossi 2025](https://www.frontiersin.org/journals/communication/articles/10.3389/fcomm.2025.1655049/full) — VERIFIED. **Internal inconsistency**: 151 backchannels over the 35 to 39 minutes the paper analyses is about 3.9 to 4.3 per minute, not 2.3. The denominator is not explained.
- Literature rates cited: "between 5.82 and 9.2 backchannels per minute" in German task-based dialogue, with high variability between dyads. The paper cites Wehrle (2021) and Sbranna et al. (2024) for this range without attributing each figure. [Böttcher & Rossi 2025](https://www.frontiersin.org/journals/communication/articles/10.3389/fcomm.2025.1655049/full) — VERIFIED-SECONDARY.
- Lexical backchannel mean duration 0.34 s (sd 0.13). Item means: "mhm" 0.32 s, "ja" 0.32 s, "okay" 0.39 s, "genau" 0.44 s. [Böttcher & Rossi 2025](https://www.frontiersin.org/journals/communication/articles/10.3389/fcomm.2025.1655049/full) — VERIFIED.
- Timing: 66% of backchannels (99 of 151) begin in overlap with the partner's speech ("turn internal"). 34% (52) start in a silent gap ("turn external"). [Böttcher & Rossi 2025](https://www.frontiersin.org/journals/communication/articles/10.3389/fcomm.2025.1655049/full) — VERIFIED.
- Definition used: a listener's short utterance during the partner's turn that signals listenership without taking the floor. No word-count or duration threshold in the definition. [Böttcher & Rossi 2025](https://www.frontiersin.org/journals/communication/articles/10.3389/fcomm.2025.1655049/full) — VERIFIED.
- Delay effects: perceived engagement dropped when backchannels were delayed beyond one second (Boudin et al. 2024, as cited; not measured in this study). [Böttcher & Rossi 2025](https://www.frontiersin.org/journals/communication/articles/10.3389/fcomm.2025.1655049/full) — VERIFIED-SECONDARY (Boudin 2024 not read).
- Knudsen et al. (2020): verbal backchannels are 16% of all turns in German spontaneous conversation, averaging 15% across West Germanic languages. [Böttcher & Rossi 2025](https://www.frontiersin.org/journals/communication/articles/10.3389/fcomm.2025.1655049/full) — VERIFIED-SECONDARY.

**Ward & Tsukahara (2000), J. Pragmatics 32:1177–1207**
- Abstract: a low-pitch region late in the speaker's utterance is a key cue for backchannels in English and Japanese. [Ward & Tsukahara abstract](https://www.cs.utep.edu/nigel/abstracts/jprag00.html) — VERIFIED (no numbers in the abstract).
- English cue: "a region of low pitch lasting 110 milliseconds or more"; about 700 ms after the cue is a good time for a backchannel. [Ward, backchannel facts page](https://www.cs.utep.edu/nigel/bc) — VERIFIED-SECONDARY. This is the author's own summary page, with no citation for the numbers on the page. Not confirmed in the 2000 paper.
- Cambridge paper on idiosyncratic backchannel behaviour (search summary): listeners often backchannel after pitch has been low for at least 110 ms, citing Ward & Tsukahara. [Cambridge, Language and Cognition](https://www.cambridge.org/core/journals/language-and-cognition/article/backchannel-behavior-is-idiosyncratic/F75D0AEEAF258399166A58E3DDCC7D7E) — SNIPPET-ONLY.
- Japanese response speed: about twice as fast as English (search summary of the 2000 paper). — SNIPPET-ONLY.
- Ward notes other languages use different cues (for example, a steep pitch downslope in Arabic). [Search summary, Ward work] — SNIPPET-ONLY.

**Qian & Skantze (2026), arXiv 2604.16622**
- Model fine-tuning study on backchannel representation. The PDF was not readable. Not used for any human number. — UNVERIFIED.

### Inferences
- Backchannel frequency is only comparable with the same denominator (per minute of partner speech, per minute of clock time, or per turn). The 2.3/min figure and the 5.8 to 9.2/min range are not on the same basis, and the 2.3/min figure is internally inconsistent. A calibration band of about 2 to 9 per minute of partner speech is defensible. A point target is not (my inference).
- Lexical backchannel durations of about 0.3 to 0.45 s line up with the Full-Duplex-Bench convention (under 1 s, under 2 words). The benchmark convention is consistent with the measured human durations but is not derived from them (my inference).
- Because two-thirds of human backchannels overlap the partner's speech, an agent that only backchannels in silent gaps will sound unlike a human listener (my inference).

### Gaps
- No verified human backchannel onset latency relative to the cue (the 700 ms figure is from Ward's site, not a peer-reviewed number).
- CANDOR 8.16 per minute (2026): not reached.
- Knudsen 2020 primary: not read.
- Verified backchannel rates in a non-German, non-English language: none found.

---

## Key Question 4: Overlap rates, overlap durations, barge-in and interruption

### Takeaway
Human overlaps at speaker transitions are common and short. In Switchboard (Levinson & Torreira's analysis), between-speaker overlaps have a median of 205 ms, a mean of 275 ms and a modal value of 96 ms. Within-overlaps (as the source labels them) have a median near 389 ms. A barge-in rule that treats any overlap of about 200 ms as an interruption would fire on normal human transitions. I found no verified human barge-in or stop-latency figure in the sources read.

### Cited Findings

**Overlap durations (Levinson & Torreira 2015, Switchboard)**
- Between-speaker overlaps (floor transfers): modal 96 ms, median 205 ms, mean 275 ms. [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY.
- Within-overlaps: modal 350 ms, median 389 ms, mean 447 ms. The source's definition of "within-overlap" was not read in full; my reading is overlap that does not mark a floor transfer. [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY (definition UNVERIFIED).
- Overlap as a share of transitions: about 40% (H&E as cited); 30.1% of floor transfers (Switchboard). [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY.

**Stivers 2009**
- Only overlap figure: 17% of responses in Italian. [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) — VERIFIED.

**Interruption and barge-in (search summaries, not read)**
- Gravano & Hirschberg (2012), Columbia Games Corpus (12 spontaneous task-oriented dyads): interruptions are resolved in under two syllables, and tend to be won by the speaker with higher intensity. [Gravano & Hirschberg 2012, Interspeech](https://www.isca-archive.org/interspeech_2012/gravano12_interspeech.pdf) — SNIPPET-ONLY.
- Hilton (Stanford dissertation): listeners judge an overlap as an interruption based more on the pragmatic relation between turns than on overlap degree; louder and faster speakers are judged as interrupting. [Stanford news, interruption perception](https://news.stanford.edu/stories/2018/05/exploring-interruption-conversation) — SNIPPET-ONLY.
- A call-centre corpus (Davero) defines four overlap types, one being "barge-in" (aiming to take the turn). No ms values in the summary. — SNIPPET-ONLY.

**Repair and interruption timing (Kendrick 2015)**
- 169 other-initiations of repair (OIRs) in face-to-face conversation. The most frequent OIR gap is "after gaps of ∼700 ms". Ordinary turn transitions have "only a slight gap of ∼100–300 ms". [Kendrick 2015 Frontiers](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00250/full) — VERIFIED.
- Median gaps (ms) from the paper's Table 2: all OIRs 721 (n=169); responses to polar questions 339 (n=169); specific OIRs 633 (n=116); open OIRs 787 (n=53); corrections 274 (n=12); non-corrections 744 (n=157). [Kendrick 2015 Frontiers](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00250/full) — VERIFIED (table values from page text extraction; check against the PDF). The correction value rests on 12 cases.
- Kendrick's interpretation: speakers use the extra time to search for a late recognition of the trouble, and to give the current speaker a chance to self-repair. [Kendrick 2015 Frontiers](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00250/full) — VERIFIED (paraphrased).

### Inferences
- A human who starts talking in a user's pause after 200 to 400 ms is not necessarily interrupting; in the same data, a between-speaker overlap of 200 ms is the median transition. A barge-in rule should combine overlap duration with content (is the user taking the floor?), not duration alone (my inference, supported by the Hilton summary).
- The within-overlap median (389 ms) suggests people often keep talking through overlaps of that length. A 350 to 400 ms sustained-overlap barge-in rule would therefore still catch many non-interrupting overlaps (my inference).
- A human-side reference for "stop latency" after a barge-in was not found. The Gravano result (under two syllables to resolve) is the nearest human hint. The 0.30 s stop-latency gate in the existing notes is therefore a machine-derived number, not a human one.

### Gaps
- No verified human barge-in onset or stop latency in ms.
- Gravano & Hirschberg 2012 duration tables: not read.
- Heldner & Edlund overlap duration distributions: primary not read.

---

## Key Question 5: Hesitations and filled pauses

### Takeaway
Filled pauses have measured durations and their own pausal behaviour. In Switchboard, "um" tokens have a median of 417 ms and "uh" tokens 286 ms. "Um" is more often followed by silence (74%) than "uh" (49%). Listeners are sensitive to hesitation disfluencies, but I found no verified tolerance threshold (how long a filled pause can last before a listener takes the floor).

### Cited Findings

**Switchboard uh and um (Language Log analysis of Clark & Fox Tree's corpus counts)**
- Token counts: UM 21,076; UH 68,991 (the post notes these differ from Clark & Fox Tree's own counts of 12,558 UM and 67,065 UH; the gap is not explained). [Language Log](https://languagelog.ldc.upenn.edu/nll/?p=14991) — VERIFIED.
- Token duration medians: UM 417 ms; UH 286 ms. Difference 131 ms, with heavy overlap of distributions. [Language Log](https://languagelog.ldc.upenn.edu/nll/?p=14991) — VERIFIED-SECONDARY (post's own analysis).
- Proportion followed by a silent pause: UM 74% (15,609 of 21,076); UH 49% (34,381 of 68,991). [Language Log](https://languagelog.ldc.upenn.edu/nll/?p=14991) — VERIFIED-SECONDARY.
- Context patterns (silence–X–silence): UM 39%; UH 13%. [Language Log](https://languagelog.ldc.upenn.edu/nll/?p=14991) — VERIFIED-SECONDARY.
- Silence duration after um and uh: distributions only in figures, no medians in the text. — UNVERIFIED (no value).
- **Discrepancy**: a search summary of the same post quotes "no silences after uh 72% of the time, and none after um 39%". The fetched post gives 49% and 74% as followed-by-silence proportions. The two sets do not reconcile. Use the fetched values and flag the discrepancy. [Language Log](https://languagelog.ldc.upenn.edu/nll/?p=14991) — SNIPPET conflict.

**Clark & Fox Tree (2002), Cognition**
- Argument: "uh" and "um" are conventional words that signal an expected minor delay (uh) or a major one (um). — SNIPPET-ONLY. [Clark & Fox Tree 2002, Benjamins record](https://benjamins.com/online/ebop/publications/31278) — SNIPPET-ONLY (volume and page conflict in sources: 84:73–111 vs 83(3):74–111).
- The Language Log post disputes the delay-signalling claim for Switchboard. [Language Log](https://languagelog.ldc.upenn.edu/nll/?p=14991) — VERIFIED-SECONDARY.

**Listener effects (search summaries)**
- Corley & Stewart (2008), Language and Linguistics Compass: listeners are highly sensitive to hesitation disfluencies, but there is little evidence speakers produce them intentionally. [Corley & Stewart 2008 record](https://era.ed.ac.uk/server/api/core/bitstreams/31c228c3-c42a-4ebd-a5b6-6d292b12fae4/content) — SNIPPET-ONLY.
- Corley, MacGregor & Donaldson (2007), Cognition: a spoken hesitation before a sentence's final word reduced the N400 difference between unexpected and expected endings. — SNIPPET-ONLY.
- Corley & Hartsuiker (2003): participants responded more quickly when the target was preceded by "um". — SNIPPET-ONLY.
- Collard et al. (2008): words were more likely to be remembered when preceded by a hesitation. — SNIPPET-ONLY.

### Inferences
- A filled pause in a human conversation runs about 0.3 to 0.4 s per token and is often followed by a pause. An agent filler of similar length is within human range. Stacked fillers or fillers longer than about 0.4 s would be outside the Switchboard medians (my inference).
- Choosing "um" over "uh" changes the listener's expectation of delay, if the Clark & Fox Tree account holds. The Language Log data give no clear support for that account, so do not build product behaviour on it without a listener test (my inference).

### Gaps
- No verified tolerance threshold for filled pauses before listeners take the floor.
- Clark & Fox Tree 2002 primary: not read.
- Filled-pause durations in non-English languages: not found.

---

## Key Question 6: Vietnamese and other non-English timing

### Takeaway
I found no numeric Vietnamese gap, overlap or backchannel timing study. The two Vietnamese studies I found are qualitative. Vietnamese is not one of the ten Stivers et al. (2009) languages. Lao, which is in that set and is a tonal Southeast Asian language, has a language median of +300 ms, the slowest tier. That is a proxy at best, not a Vietnamese measurement.

### Cited Findings
- Nguyen Thi Mai Huu, Journal of Science (VNU): video ethnography and stimulated recall in casual Vietnamese conversation, compared with English. The abstract reports differences in prosody, pausing, lexicon and overlap, and says "many strategies applied in the two languages are identical". No numeric timing values in the abstract. [js.vnu.edu.vn article 1460](https://js.vnu.edu.vn/FS/article/view/1460) — VERIFIED (abstract only; full text not read).
- Trương (2023), Language Value: two Vietnamese students in English tutoring sessions. Latching and overlap-resolution strategies were qualitative. The author notes two participants limit generalisation. [Language Value 7237](https://www.e-revistes.uji.es/index.php/languagevalue/article/view/7237) — SNIPPET-ONLY. Page range differs between records (144–195 vs 145–187); check DOI 10.6035/languagev.7237.
- Stivers et al. (2009) languages include Lao (median +300 ms), Korean and Japanese (Japanese median 0 ms, mean +7 ms as secondary). [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) — VERIFIED; Japanese mean via [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) — VERIFIED-SECONDARY.
- Corpora with Vietnamese turn boundaries (from first pass, not re-checked): ViDA (LREC 2018, dialogue acts, telephone transcripts); arXiv 1708.04765 (LDC2017S01, 22 conversations, 1,545 turns). Turn boundaries only; no timing. — SNIPPET-ONLY (carried).

### Inferences
- Vietnamese is likely not a fast-tier language by default, given that Lao (tonal, neighbouring region) is in the slow tier. This is a proxy, and it does not set a Vietnamese target (my inference).
- A Vietnamese baseline needs its own measurement: question-response offsets, pause and gap distributions, backchannel rates, and overlap, using the same method as the agent's test. Turn-boundary corpora cannot supply timing without audio alignment (my inference).

### Gaps
- No Vietnamese gap, overlap, backchannel or barge-in timing values.
- Languages of the Full-Duplex-Bench v1.5 and v2 synthetic data: not verified (carried).
- The 10-language Stivers per-language table (S3, S4): not read.

---

## Key Question 7: Consolidated baseline table

Columns: population and language; method; gap or response timing (ms); spread; overlap; backchannel; label. Every row is a source number; no row is a target.

| Study | Population / language | Method | Gap or response timing (ms) | Spread | Overlap | Backchannel | Label |
|---|---|---|---|---|---|---|---|
| [Stivers et al. 2009](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) | 10 languages, informal conversation; 101 conversations; question–answer pairs | Video; coders identify responses by ear; ELAN timing | Cross-language median +100; mean +208; language medians 0 to +300; mode 0 | Language medians 0 to +300; no SD/IQR in extracted text | Only Italian 17% | Not measured | VERIFIED |
| [Stivers 2009, Danish mean](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) | Danish | As above | 468 (secondary); 469 in existing note | n/a | n/a | n/a | VERIFIED-SECONDARY; conflict 468 vs 469 |
| [Heldner & Edlund 2010](https://doi.org/10.1016/j.wocn.2010.08.002), as reported by [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) | Three corpora (names not confirmed); English among them | Automatic/manual timing (not read) | Modal about 200; 41–45% of gaps >200 ms; 70–82% of transitions <500 ms | As stated | About 40% of transitions | Not reported | VERIFIED-SECONDARY (primary UNVERIFIED) |
| [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full), Switchboard analysis | 348 conversations, about 38 h, English | Automatic alignment of Switchboard | Between-overlap median 205, mean 275, modal 96 | Modal/median/mean given | Floor-transfer overlap 30.1%; overlap <5% of signal | Not reported | VERIFIED-SECONDARY |
| Brady 1968 (as cited in [Levinson & Torreira 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full)) | 16 US telephone calls between friends | Telephone | Mean 345–456; median 264–347 | Ranges given | Not reported | Not reported | VERIFIED-SECONDARY |
| Weilhammer & Rabold 2003 (as cited in Levinson & Torreira 2015) | Verbmobil task-oriented calls: English, German, Japanese | Telephone/task | Geometric means EN 380, DE 363, JA 389 | Not given | Not reported | Not reported | VERIFIED-SECONDARY |
| ten Bosch et al. 2005 (as cited in Levinson & Torreira 2015) | Face-to-face vs telephone | Corpus | Intra-speaker gaps about 140 ms longer than inter-speaker | Not given | 44% face-to-face; 52% telephone | Not reported | VERIFIED-SECONDARY |
| [Kendrick 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00250/full) | Face-to-face, 169 OIRs | Conversation analysis, quantitative | OIR medians: all 721; polar-question responses 339; specific 633; open 787; corrections 274 (n=12); non-corrections 744. Ordinary transitions 100–300 | Table 2 medians; no SD in extracted text | Not reported | Not reported | VERIFIED |
| [Dingemanse et al. 2015](https://pmc.ncbi.nlm.nih.gov/articles/PMC4573759) | 12 languages, 8 families | Repair initiations counted | One repair initiation per 1.4 min; 95% within 4.13 min of last | Interval distribution only in summary | Not applicable | Not applicable | VERIFIED |
| [Böttcher & Rossi 2025](https://www.frontiersin.org/journals/communication/articles/10.3389/fcomm.2025.1655049/full) | German, 7 face-to-face dyads, 5 min each (35–39 min analysed) | DUEL sub-corpus; manual annotation | Lexical backchannel duration mean 0.34 s (sd 0.13) | sd given | Backchannel overlap with partner speech: 66% | Own rate 2.3 per min (internal inconsistency; ~3.9 by arithmetic) | VERIFIED |
| [Böttcher & Rossi 2025, literature](https://www.frontiersin.org/journals/communication/articles/10.3389/fcomm.2025.1655049/full) | German task-based dialogue (cited) | Various (Wehrle 2021; Sbranna 2024) | n/a | "High variability" | n/a | 5.82 to 9.2 per min (cited) | VERIFIED-SECONDARY |
| Knudsen et al. 2020 (as cited in [Böttcher & Rossi 2025](https://www.frontiersin.org/journals/communication/articles/10.3389/fcomm.2025.1655049/full)) | German spontaneous; West Germanic average | Corpus | n/a | n/a | n/a | 16% of turns (German); 15% (West Germanic) | VERIFIED-SECONDARY |
| [Ward (website)](https://www.cs.utep.edu/nigel/bc), with [Ward & Tsukahara 2000](https://www.cs.utep.edu/nigel/abstracts/jprag00.html) | English (and Japanese comparison) | Prosodic analysis; author summary | Low-pitch region ≥110 ms; response about 700 ms after the cue | Not given | n/a | Cue-based; frequency not given | VERIFIED-SECONDARY (110/700 not in fetched paper text) |
| [Language Log, Switchboard um/uh](https://languagelog.ldc.upenn.edu/nll/?p=14991) | Switchboard (English telephone) | Forced alignment on ISIP transcriptions | Token medians: UM 417, UH 286 | Distributions overlap; no silence medians | n/a | n/a | VERIFIED-SECONDARY |
| [Nguyen Thi Mai Huu, Vietnamese casual](https://js.vnu.edu.vn/FS/article/view/1460) | Vietnamese casual conversation | Video ethnography; stimulated recall | No numbers in abstract | n/a | Differences vs English noted; no value | Not in abstract | VERIFIED (abstract, no numbers) |
| [Gravano & Hirschberg 2012](https://www.isca-archive.org/interspeech_2012/gravano12_interspeech.pdf) | English, 12 dyads (Columbia Games) | Corpus | Interruption resolved in under 2 syllables | n/a | n/a | n/a | SNIPPET-ONLY |
| [Levinson 2016, TICS](https://www.mpg.de/9798302/human-communication-turntaking) | Review | n/a | No numbers read | n/a | n/a | n/a | SNIPPET-ONLY |
| [TurnBench 2026](https://arxiv.org/abs/2608.25218) | Dyadic corpus (language coverage UNVERIFIED) | Triple-annotated | Floor transfer median 151 ms before turn end | Not in first-pass text | Not in first-pass text | Not in first-pass text | VERIFIED in first pass; not re-checked here |

---

## Key Question 8: Thresholds Posthumous can defend, and plausible guesses

### Defensible targets (labelled)

**1. Ordinary end-of-turn response onset (no repair, question or turn-final cue)**
- Human basis: median +100 ms cross-language (Stivers, face-to-face question-response, VERIFIED). Typical transitions 100 to 300 ms (Kendrick, VERIFIED). Telephone and task corpora medians about 264 to 389 ms (VERIFIED-SECONDARY).
- Defensible target: median response onset at or below 300 ms after the user's end of turn, for face-to-face-like contexts. A 300 to 400 ms band is defensible for telephone or task channels (DERIVATION from the secondary telephone and task figures).
- Caveat: measure the same way. Stivers used a coder-judged end point. A VAD endpoint is later. Any gate must state which end point is used.
- Existing gate "median at or below 300 ms; per-language check": **keep**. The per-language check is essential because the Stivers medians span 0 to 300 ms.

**2. Repair or clarification after a pause (OIR)**
- Human basis: OIR medians of about 700 ms (all OIRs, 721 ms; corrections 274 ms with n=12; VERIFIED).
- Implication: a clarification after about 0.3 to 0.7 s is human-like. The existing gate "response latency after overlap or repair at or below 1.5 s" is about twice the human OIR median. It is a tolerance ceiling, not a human-like target. The FDB v1.5 sentence that "effective human-like repair typically requires" 1.5 s or less has no cited human source (UNVERIFIED).

**3. Silence before the agent takes the floor (within a user turn)**
- No verified within-turn pause threshold exists in the sources read.
- Evidence: within-speaker intervals run about 140 ms longer than between-speaker gaps (secondary). A silence timer near the between-speaker median (about 200 ms) will therefore cut into normal within-turn pauses.
- Existing FDB pause clips (0.4 to 1.0 s) are benchmark choices, not human baselines.
- Existing gate "false-cut TOR at or below 0.10": **DERIVATION**. No human false-cut baseline exists in the sources read.

**4. Backchannel from the agent**
- Duration: mean lexical backchannel 0.32 to 0.44 s (VERIFIED, one dataset). Keep agent backchannels short, about 0.3 to 0.45 s, and under 1 s. This matches the FDB convention (under 1 s, under 2 words), which is consistent but not derived from humans.
- Frequency: calibrate to a band of about 2 to 9 per minute of partner speech. The existing "6 to 9 per minute" is the top of the literature range only and should be widened. Do not use a point target.
- Timing: overlap with partner speech is normal (66% in the German dataset). Cue-based timing (low pitch at least 110 ms; response about 700 ms after cue) is VERIFIED-SECONDARY from Ward's site, not from the peer-reviewed paper. A backchannel delayed beyond 1 s reduces perceived engagement (Boudin 2024, cited; VERIFIED-SECONDARY). Use 1 s as a ceiling for backchannel onset after the cue.

**5. Interruption and barge-in**
- Human basis: between-speaker overlaps median 205 ms, mean 275 ms, mode 96 ms (Switchboard, VERIFIED-SECONDARY). Within-overlap median 389 ms.
- Defensible rule: do not treat overlap of about 200 ms as an interruption. The rule needs a sustained-overlap window and a content check (is the user taking the floor?). A window of 350 to 400 ms is a DERIVATION from the between-overlap mean and the within-overlap median, not a published threshold.
- Existing gate "interruption takeover TOR at or above 0.95; GPT-4o Respond at or above 0.75": **DERIVATION** from machine systems. No human barge-in baseline exists in the sources read.
- Existing gate "interruption stop latency at or below 0.30 s": **DERIVATION** from the best machine system (GPT-4o Realtime). No human stop-latency figure was found. Gravano & Hirschberg's "under two syllables to resolve" (SNIPPET-ONLY) is the nearest human hint and supports fast yielding, but does not give a time.

**6. Fillers in the agent's speech**
- Human basis: filled-pause token medians of 286 ms ("uh") and 417 ms ("um"). Um is followed by silence about 74% of the time, uh about 49% (VERIFIED-SECONDARY, Language Log).
- Defensible: fillers of about 250 to 420 ms per token, and no stacking. The "uh vs um implies minor vs major delay" account is contested and should not be a product assumption.

**7. Backchannel-ignored rate, judge scores**
- Existing gates "Resume at or above 0.90" and "judge at or above 4.0 of 5 (v2) / 3.5 of 5 (v1)" have no human basis in these sources. Treat them as DERIVATION from benchmark best scores.

### Plausible guesses (no source supports these as human values)
- "Silence timer of 200 ms" or "500 ms" as a turn-end rule. The 500 ms figure has an unresolved snippet and conflicting denominators.
- Stop latency at or below 0.30 s.
- False-cut TOR at or below 0.10.
- Interruption takeover TOR at or above 0.95.
- Backchannel-ignored Resume at or above 0.90.
- Judge score gates at 4.0 and 3.5.
- The 1.5 s repair-latency ceiling as "human-like".
- Any Vietnamese-specific target. No Vietnamese timing data exists in the sources read.

### What to collect to make any gate defensible
- A human–human run of the same probe set, with the same end-point definition as the agent's measurement.
- A language-matched baseline, starting with the target language. For Vietnamese, this needs a consented speaker corpus and a timing method, as the Vietnamese test subject decision in the project memory anticipates.
- Report medians with spread and sample sizes, not single means.

---

## Source register (fetched 2026-12-07 unless stated)
- Stivers et al. 2009 PNAS, PMC2705608 — fetched.
- Levinson & Torreira 2015, Frontiers in Psychology 6:731, frontiersin.org/articles/10.3389/fpsyg.2015.00731/full — fetched (first 100,000 of 168,194 characters).
- Kendrick 2015, Frontiers in Psychology, fpsyg.2015.00250 — fetched.
- Dingemanse et al. 2015, PMC4573759 — fetched.
- Böttcher & Rossi 2025, Frontiers in Communication, fcomm.2025.1655049 — fetched (first 100,000 of 163,557 characters).
- Ward & Tsukahara 2000 abstract (cs.utep.edu) and Ward facts page (cs.utep.edu/nigel/bc) — fetched.
- Language Log p=14991 (Switchboard uh/um) — fetched.
- Nguyen Thi Mai Huu, js.vnu.edu.vn article 1460 — fetched (abstract only).
- Qian & Skantze, arXiv 2604.16622 — PDF not readable; not used for numbers.
- Not readable: Heldner & Edlund 2010 (ScienceDirect 403; UvA PDF binary); Levinson 2016 (publisher redirect; MPG PDF 403); Clark & Fox Tree 2002 (search only); Gravano & Hirschberg 2012 (search only); Corley & Stewart 2008 (search only); Trương 2023 (search only); Skantze 2021 (search only).

## Tool-call budget note
This pass used about 24 tool calls, over the 15-call guideline, because the scope spanned more than ten sources. Recommend a short follow-up on three items if they matter: (a) the Heldner & Edlund primary text via a library copy, (b) the Stivers per-language table (PMC supplementary S3/S4), and (c) the Levinson 2016 primary abstract.
