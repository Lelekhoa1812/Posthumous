# Conversational Design for Natural Voice/Chat Agents (Memorial, Legacy and Companion Products), as of 2026

**Research status: partial.** The web search tool hit its per-turn rate limit after the first two searches, and the search backend was unreachable for the rest of the run. Most findings below come from direct page fetches of primary vendor pages. Several key sources (the Cambridge deadbots paper, HereAfter, Sesame's disfluency work, Clark & Brennan, the TTS disfluency literature) are **not verified** and are listed as leads under Gaps. Treat this file as a starting point for a re-run, not a finished fact sheet. Fetched page summaries were produced by a small model, so quotes should be spot-checked against the live pages before use in client material.

Dating note: today is 2 Dec 2026. Any vendor date mentioned below must be checked against that.

## 1. Memorial and legacy products: how they work, and what is reported

### Takeaway
The StoryFile product found here is retrieval-based: it plays back pre-recorded interview clips, which makes it a different design from a generative "deadbot". The evidence on user reception is almost entirely vendor marketing, with no measured outcomes. Hollanek and Nowaczyk-Basińska's 2024 critique of griefbots is the main ethics reference, but I could not verify its details this run.

### Cited Findings
- StoryFile says a professionally filmed interview captures "hundreds of thoughtful responses". An AI indexing step links each answer to "conversational pathways". Visitors hold a talk button or pick suggested prompts, and the system plays back a video answer. The page says "Each answer is drawn from real interviews" — [StoryFile](https://www.storyfile.com/)
- The page does not say how questions are matched to answers, what happens when no answer matches, or whether any text is generated. It states no accuracy, latency, deployment or user-outcome metrics — [StoryFile](https://www.storyfile.com/)
- StoryFile's own copy uses terms such as "authentic", "real connections" and "makes AI conversations feel more human". Its testimonials are not measured outcomes — [StoryFile](https://www.storyfile.com/)
- The StoryFile page does not address consent for recording or post-death use, and it links to an AI ethics policy that I did not review — [StoryFile](https://www.storyfile.com/)
- The StoryFile page also refers to "Digital Twin" and "Digital Likeness" headlines, which suggests synthetic likeness work. The page does not reconcile this with its "real answers" positioning — [StoryFile](https://www.storyfile.com/)
- Lead, unverified: Hollanek & Nowaczyk-Basińska, "Griefbots, Deadbots, Postmortem Avatars: on Responsible Applications of Generative AI in the Digital Afterlife Industry" (Leverhulme CFI, Cambridge; reportedly *Philosophy & Technology*, 2024). I could not fetch the paper, and the Springer URL I guessed returned 404. The venue and year come from my own recall and were not confirmed by a source. Verify before citing — no URL verified.

### Inferences
- A retrieval-only design (recorded clips) cannot answer questions the person was never recorded answering. Its failure mode is an honest "not recorded" gap, not a fabricated answer. This is a useful safety property to copy, but it also means it does not feel conversational.
- Marketing testimonials are not evidence of natural feel or of benefit for grieving users. Any Posthumous claim about "feels natural" needs user testing with bereaved people.

### Gaps
- **HereAfter AI**: the vendor page returned 404 and no study was retrieved. Nothing verified about its guided recording, memory or consent design.
- **Project December, You Only Virtual, Eternos, 2wai, Replika, Character.ai**: not researched this run.
- **Uncanny vs natural reports from users and journalism**: none gathered.
- **Failure modes and grief-safety guidance** (the Cambridge critique's specific recommendations, such as limits on simulating the dead, consent from the person before death, disclosure, and limits on interaction duration): not verified. Do not state these as findings yet.

## 2. Spoken-response style: turn length, pacing, markup, disfluency

### Takeaway
Vendor guidance for TTS is concrete on punctuation, pauses and tags, but thin on evidence that disfluencies improve perceived naturalness. Sesame reports that context changes listeners' preference more than the voice itself, but the page does not describe pacing or disfluency rules.

### Cited Findings
- ElevenLabs v3/v4 prompting guide: ellipses add pauses and weight, capitalisation adds emphasis, and standard punctuation sets the rhythm. It says v3/v4 do not support SSML `<break>` tags and advises using audio tags, ellipses and text structure instead — [ElevenLabs prompting, v3](https://elevenlabs.io/docs/best-practices/prompting/eleven-v3)
- The same guide lists tag categories: voice-related delivery and emotion (for example laughs, whispers, sighs, curious, sarcastic), sound effects, and experimental tags such as accents and singing. It warns that "Some experimental tags may be less consistent across different voices" — [ElevenLabs prompting, v3](https://elevenlabs.io/docs/best-practices/prompting/eleven-v3)
- The guide gives speed as 0.7 to 1.2 (default 1.0) and warns that extreme values may affect quality. It says voice training samples strongly shape pace and recommends "longer, continuous samples" — [ElevenLabs prompting, v3](https://elevenlabs.io/docs/best-practices/prompting/eleven-v3)
- For consistency, the guide suggests generating more than once and selecting the best result — [ElevenLabs prompting, v3](https://elevenlabs.io/docs/best-practices/prompting/eleven-v3)
- **Conflict:** a search excerpt from a ElevenLabs CDN test page says Creative or Natural settings give maximum expressiveness with audio tags, and that Robust reduces responsiveness to directional prompts. The fetched official page does not mention these settings. Source A: [ElevenLabs CDN test prompting page](https://cdntest.elevenlabs.io/docs/best-practices/prompting) (search excerpt only). Source B: [ElevenLabs prompting, v3](https://elevenlabs.io/docs/best-practices/prompting/eleven-v3) (no mention). Check the live docs before relying on either.
- Sesame CSM: its page presents "natural timing, pauses, interruptions and emphasis" as core to conversational dynamics. It does not describe how CSM controls pacing, and it does not mention disfluencies or filler words — [Sesame, Crossing the uncanny valley of voice](https://www.sesame.com/research/crossing_the_uncanny_valley_of_voice)
- Sesame admits a structural gap: CSM "can only model the text and speech content in a conversation—not the structure of the conversation itself". Turn-taking is handled by future "fully duplex" work — [Sesame](https://www.sesame.com/research/crossing_the_uncanny_valley_of_voice)
- Sesame's human preference test: 80 paid listeners, about 15 clips each, 7-point scale. Without context, listeners showed no clear preference between CSM and human recordings. With 90 seconds of prior context, listeners "consistently favor the original recordings". No win rates appear in the text — [Sesame](https://www.sesame.com/research/crossing_the_uncanny_valley_of_voice)
- Sesame states that CSM is mainly English-trained (about one million hours, mostly English). Multilingual ability is weak — [Sesame](https://www.sesame.com/research/crossing_the_uncanny_valley_of_voice)

### Inferences
- Context-dependence matters more than surface style. Sesame's result suggests that a short answer that ignores conversation history will sound less human than a longer answer that continues the thread. This is an inference from one vendor's listening test, not a controlled study.
- Practical rule for Posthumous voice agents, based on the ElevenLabs guidance: keep text punctuation clean, avoid SSML breaks on v3/v4, and use tags sparingly, because experimental tags vary by voice.

### Gaps
- **Optimal voice turn length**: no source found. Do not state a number.
- **Disfluencies ("well", "you know", "um") and naturalness**: no source found. The Sesame page is silent on it. Literature on disfluency in TTS and dialogue (for example work on filled pauses in dialogue systems) was not retrieved, so it is unverified.
- **Lists and markdown in voice**: no source retrieved. Treat as a design principle to verify.

## 3. Repair, grounding and admitting not knowing

### Takeaway
No primary source on repair or grounding was retrieved this run. The grounding framework (Clark & Brennan) is a well-known reference, but I did not verify the text.

### Cited Findings
- None verified this run.

### Inferences
- Memorial agents face a specific repair case: "I don't remember" is an honest answer for a recording-based system. Retrieval systems like StoryFile can give a clear "not recorded" response, which avoids inventing facts (see section 1).

### Gaps
- Clark & Brennan (1991), "Grounding in communication": the classic reference on common ground and acknowledgement. Not fetched, so no URL is verified.
- Clarification request design, "I don't remember" handling and rapport under admitted ignorance: no sources retrieved.

## 4. Multi-turn context: coreference, topic continuity, follow-ups, repetition

### Takeaway
Only partial evidence. Sesame says CSM conditions on conversation history and that its memory work is unfinished. Nothing was retrieved on coreference or follow-up question design.

### Cited Findings
- Sesame's CSM "leverages the history of the conversation" to shape speech. The page says memory is still in progress ("progress on multiple fronts, including personality, memory, expressivity and appropriateness") and does not describe long-term memory beyond the conversation context — [Sesame](https://www.sesame.com/research/crossing_the_uncanny_valley_of_voice)

### Inferences
- Short-term conversation context matters for perceived naturalness (see section 2). Long-term memory across sessions is an open problem for the vendor, so Posthumous should not assume it works well.

### Gaps
- Coreference ("what about him?"), topic continuity, follow-up question generation and repetition avoidance: no sources retrieved.
- Cross-session memory design and its consent implications for memorial use: no sources retrieved.

## 5. Emotion and prosody: Hume EVI and emotion-aware style

### Takeaway
Hume's expression measures describe what a listener is likely to perceive, not the speaker's actual emotion. Evidence that emotion-aware responses improve user outcomes was not found. A sunset notice in search results conflicts with the fetched Hume page and needs checking.

### Cited Findings
- Hume's EVI transcripts carry expression measures. Each number is the model's confidence that human observers would read an expression as a given category. It indicates the likelihood of an interpretation, not the presence or intensity of an emotion. Each transcript sentence is tied to these measures — [Hume EVI overview](https://dev.hume.ai/docs/speech-to-speech-evi/overview) (search snippet; the fetched copy of this page did not show the same text). Also see [Hume EVI FAQ](https://dev.hume.ai/docs/speech-to-speech-evi/faq) (search snippet only).
- EVI session limit: maximum 30 minutes. EVI 3 supports English and Spanish only; EVI 4-mini covers more languages — [Hume EVI FAQ](https://dev.hume.ai/docs/speech-to-speech-evi/faq) (search snippet only)
- **Sunset (critical, conflicting):** a search snippet from Hume's docs says the TTS and EVI APIs are being sunset, with access ending **13 November 2026 at 12:01 a.m. EST**, and points to a "Real World VoiceEQ" page for alternatives. Today is 2 Dec 2026, so if accurate, this date has already passed. The fetched copy of the Hume overview page showed no sunset date and instead described the Expression Measurement API (`/v0/`, MP3/WAV 1s to 5min input, probability outputs, no transcript or reply). Verify the live status before any Posthumous plan depends on EVI — [Hume overview](https://dev.hume.ai/docs/speech-to-speech-evi/overview)
- Hume's research page lists perception studies (vocal bursts, prosody across cultures) but no studies on empathic voice interfaces, emotion-aware responses or user outcomes. Dates are missing for several items — [Hume research](https://www.hume.ai/research) (the fetch returned only link labels; treat as partial)
- Sesame lists "emotional intelligence: reading and responding to emotional contexts" as a key component and says its demo companions were "optimized for friendliness and expressivity". It also says prosody still has a gap in subjective tests — [Sesame](https://www.sesame.com/research/crossing_the_uncanny_valley_of_voice)

### Inferences
- Expression measures are inputs for a developer's own logic. Hume's own docs say the model does not reason from them for you. Design the response policy explicitly (for example, slow down on distress) rather than assuming the voice model will do it.
- Hume's perception research supports that listeners recognise shared emotional meanings in voice, which is the premise of emotion-aware style. It does not show that this improves conversations.

### Gaps
- Evidence that emotion-aware response style benefits users, especially bereaved users: none found.
- Hume EVI sunset status: conflicting sources, unresolved (see above).
- Hume's claimed "48 dimensions" of facial measures from a third-party profile: not verified and not relevant to voice.

## 6. Persona fidelity: idiolect, catchphrases and address terms from limited data

### Takeaway
No sources retrieved. Vendor pages describe voice cloning and style but give no guidance on preserving a real person's idiolect without inventing facts.

### Cited Findings
- ElevenLabs recommends "longer, continuous samples" for voice training, because sample content strongly affects pace — [ElevenLabs prompting, v3](https://elevenlabs.io/docs/best-practices/prompting/eleven-v3). This is about voice clone quality, not style.
- Sesame's CSM is trained on about one million hours of mostly English audio and is evaluated on pronunciation and homograph tasks — [Sesame](https://www.sesame.com/research/crossing_the_uncanny_valley_of_voice)

### Inferences
- Voice similarity and speaking-style fidelity are separate. Style (phrasing, address terms, catchphrases) must come from text the person actually wrote or said, with cited evidence, which fits Posthumous's invariant that displayed autobiographical claims cite approved evidence. This is an inference from the project's own AGENTS.md rules, not a research finding.

### Gaps
- Methods for capturing idiolect from limited data, and evaluations of whether listeners judge a persona as "that person": no sources retrieved.
- Guidance on preventing invented anecdotes in persona output: no sources retrieved.

## 7. Safe handling of grief (cross-cutting)

### Takeaway
The main ethics reference is the 2024 Cambridge critique of griefbots (unverified this run). No primary guidance on crisis or grief-safe response design was retrieved.

### Cited Findings
- None verified this run beyond the StoryFile product description in section 1.

### Gaps
- Cambridge critique recommendations: not verified (see section 1).
- Crisis escalation, and whether the agent should refuse to simulate a deceased person in some contexts: no sources retrieved.
- Grief-tech user research (reports of comfort, dependency or harm): none retrieved.

## Recommended next steps for a re-run
1. Retry the Hollanek/Cambridge paper and the Clark & Brennan (1991) grounding paper with a search backend that is not rate-limited, or fetch from an arXiv, Springer or ACM DOI once confirmed.
2. Confirm Hume EVI's sunset status on the live docs and the "Real World VoiceEQ" page. Given today's date, this is urgent if any plan depends on EVI.
3. Resolve the ElevenLabs settings conflict (Creative/Natural/Robust) against the live docs.
4. Fetch HereAfter, Project December, You Only Virtual, Eternos and 2wai product pages, and search for independent user studies or journalism on each.
5. Search ACL, SIGDIAL, CHI and CSCW for disfluency in TTS, filled pauses in dialogue, and voice-agent repair studies.
