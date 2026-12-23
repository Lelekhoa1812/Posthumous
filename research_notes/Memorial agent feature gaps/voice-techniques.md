# Voice techniques for a faster, more human grounded agent (2026)

Scope: techniques not already in `reports/`. Existing reports already cover sentence-level streaming with checks, learned end-of-turn (Flux, LiveKit), Unmute, Moshi, Sesame, FD-Bench v1.5 backchannels, and the 500 ms barge-in decision. Those are not repeated here.

Caveat for all items: most 2026 numbers are arXiv or author-reported. None is independently replicated, and none was measured on Posthumous or in Vietnamese.

## Ranked options for Posthumous

1. **Speculative answer prep on an anticipated end of turn (best fit, high value).** Start retrieval and the first grounded sentence on a forecast end-of-turn, and discard it if the user keeps talking. Only verified sentences reach TTS, so this does not add unchecked content. Effort: medium. Risk: wasted compute (28.4% overhead in the Interspeech paper).
2. **Idle-time preparation from approved evidence (proactive prompts).** Prepare likely next topics during silence, but offer them as a question, not a spoken claim. Gate every offer on approved evidence the viewer may see. Effort: medium-high. Needs consent design (see 5).
3. **Dual-path draft, verifier commits (RelayS2S-style).** Only worth it for a non-factual filler prefix, such as "Let me find that", because a fast ungrounded draft breaks invariant 4 (cited claims only) and invariant 5 (model calls go through the router). Treat as a latency hack for filler speech, not for answers.
4. **Backchannels on the listening side.** Useful for the human feel, but the evidence is weak and the published generation benchmark is not available. Keep to recognising the user's "mm" and "yes" so the agent does not stop for them. Do not generate backchannels with a model that cannot be checked. Effort: low for recognition; generation is research-grade.
5. **Cross-visit memory with consent.** Store only what the family or heir consented to, mark it as withdrawable, and delete it everywhere including derived summaries. Consent sources are vendor or blog level; the one rigorous paper (arXiv 2606.10062) is not voice-specific. Needs an owner decision and a legal check before build.

## Cited findings

### Speculative planning and endpoint anticipation

- Endpoint Anticipation (Udupa et al., Interspeech 2026, arXiv 2606.13450) forecasts endpoints up to 2.56 s ahead and starts LLM and TTS on partial context. Integrated with Unmute it reports a **505 ms average latency reduction** at a **28.4% increase in speculative computation**. Conditions, datasets and the VAP baseline are not on the abstract page. [arXiv 2606.13450](https://arxiv.org/abs/2606.13450)
- Voice-Light (arXiv 2609.20995) reports, in a small case study, **667 ms median final-VAD-to-first-audio** when speculative work was promoted, against **1,513 ms** without; 9 of 13 traced turns promoted. Only search-snippet level read. [Voice-Light](https://arxiv.org/pdf/2609.20995)
- RelayS2S (arXiv 2603.23346) runs a fast S2S draft beside an ASR-to-LLM path, with a learned verifier. Reports **P90 first-chunk 81 ms vs 1,006 ms** cascaded baseline on synthetic dialogues (excluding TTS and network), **average −479 ms** on real dialogues, and **99%** textual quality retained on real dialogues. P50 not reported; GPT-4.1 back-end. [RelayS2S](https://arxiv.org/abs/2603.23346)
- Speculative Interaction Agents (arXiv 2605.13360) overlaps tool execution with streaming input; cites PredGen and speculative end-of-turn work. Summary-level only. [arXiv 2605.13360](https://arxiv.org/abs/2605.13360)
- Heartbeat Thinking (arXiv 2610.26233) speculates reasoning and tools while the user is still speaking. Not read. [arXiv 2610.26233](https://arxiv.org/pdf/2610.26233)

### Proactive memory prompts

- ProAct ("Anticipate and Learn", arXiv 2605.25971, v2) uses idle time between sessions to predict user needs from dialogue history and persistent memory, and prepares evidence before the user asks. On ProActEval: **−14.8% required turns, −11.7% user effort, −28.1% hallucination rate**. Consent and control are not addressed on the abstract page. [ProAct](https://arxiv.org/abs/2605.25971)
- Product evidence is thin: the consent-based topic control in the search results is a community feature request, not a shipped product. [OpenAI community request](https://community.openai.com/t/let-chatgpt-text-first-opt-in-proactive-messages-with-memory-and-personality/1397779.md)
- MemCog (arXiv 2605.28046) recalls related memories when a concept is mentioned, with a benchmark for proactive triggering. [MemCog](https://arxiv.org/pdf/2605.28046)

### Consent and deletion for memory across visits

- Vendor and practitioner guidance agrees on: explicit consent before persisting memories, consent that can be withdrawn, and memory scoped to the workflow. [Channel.tel](https://www.channel.tel/blog/ai-agent-memory-privacy-first-design); [Famulor](https://www.famulor.io/blog/cross-channel-customer-memory-cx-trend-2026)
- A 2026 arXiv paper on tiered agent memory finds that deleting raw chunks leaves secrets in derived summaries; full-pipeline purge or tombstone redaction is needed. [arXiv 2606.10062](https://arxiv.org/html/2606.10062)
- ElevenLabs Agents documents a user-memory feature for its agents; details not read. [ElevenLabs memory](https://elevenlabs.io/docs/eleven-agents/operate/users/memory.md)

### Prosody and backchannels

- Full-Duplex-Bench v1.5 has 99 backchannel utterances and an overlap-handling benchmark. No 2026 published leaderboard for backchannel generation quality was found. PersonaPlex (Jan 2026) reports a backchannel metric; values not extracted. [FD-Bench v1.5](https://arxiv.org/html/2507.23159v2)
- RESPOND (Mar 2026) predicts backchannel timing with Voice Activity Projection; prediction, not generation. Not read.

## Inferences for Posthumous

- Speculative prep (1) fits the existing sentence-verification pipeline: speculate on retrieval and the first verified sentence, never on unchecked text. Expected gain is large only if the planner's latency is the bottleneck, which the reports already say it is.
- The 505 ms and 667 ms figures are on other stacks. Posthumous needs its own A/B on the same hour, as the existing planner-limit note already requires.
- Any proactive prompt (2, 5) needs an owner decision: what can be offered, who consents, and how it is withdrawn. Logs must not contain subject content (invariant 7).

## Gaps

- No Vietnamese or grief-context evidence for any of these techniques.
- Full texts of Endpoint Anticipation, Voice-Light and RelayS2S were not read; numbers come from abstracts and search snippets.
- No published human-listener study of backchannels or proactive prompts in memorial or companion settings.
- Consent law (AU, VN, and the heir and subject rules in ADR 0007) was not checked; needs the owner and SharePoint governance.
