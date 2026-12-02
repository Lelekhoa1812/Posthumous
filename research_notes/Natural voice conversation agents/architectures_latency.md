# Real-time Conversational Voice Agents: Architectures and Latency Budgets (as of Dec 2026)

Scope: speech-to-speech (S2S) and full-duplex systems versus cascaded ASR, LLM, TTS pipelines, with measured latency where available. Research was limited to about 15 web searches and 1 fetch, and several searches were rate-limited. Many vendor pages were not fetched directly; claims below come from search-result snippets unless marked as fetched. Where I could not verify something, it is listed under Gaps. Prices and plan figures are unverified and must be checked on live pricing pages before use.

---

## 1. Speech-to-speech and full-duplex systems

### Takeaway
S2S APIs have the lowest structural latency and native barge-in, but the output is generated audio tokens, so grounding, citation checks and pre-speech validation are hard to insert. Custom cloned voices are not confirmed for most of these APIs. The one I could verify (Hume) offers cloning only through its Octave voice flow, and its API sunset date needs checking.

### Cited Findings
- OpenAI's voice latency guide describes two transports, WebRTC sessions created via `POST /v1/live/sessions` and a WebSocket startup event, but does not recommend one over the other and gives no latency numbers — [OpenAI voice latency and cost guide](https://developers.openai.com/api/docs/guides/voice-latency-cost) (fetched).
- OpenAI's guide says audio tokens are billed at "1 token per 100 ms of audio" for user input and "1 token per 50ms of audio" for assistant output in the Realtime API, and that GPT-Live bills per second with a 15-second charge on WebRTC session setup — same source (fetched).
- Third-party calculators give conflicting gpt-realtime rates: $4 input / $16 output per million tokens in one calculator, and $32 audio input / $64 audio output per million in Cekura's table, which also flags the model for shutdown on 20 Jan 2027. The conflict is unresolved — [Cekura OpenAI Realtime pricing](https://www.cekura.ai/blogs/openai-realtime-api-pricing); [Maxim cost calculator](https://www.getmaxim.ai/bifrost/llm-cost-calculator/provider/openai/model/gpt-realtime).
- Moshi (Kyutai) paper: theoretical latency 160 ms, about 200 ms in practice. The 160 ms is an architectural bound (80 ms Mimi frame + 80 ms acoustic delay). The 200 ms figure is measured on an L4 GPU, so it is hardware-dependent. The paper compares this with an approximately 230 ms human turn gap (Stivers et al. 2009) — [Moshi paper, arXiv:2410.00037](https://arxiv.org/html/2410.00037v1); [Kyutai Moshi README](https://raw.githubusercontent.com/kyutai-labs/moshi/main/README.md). Licence on the arXiv HTML is CC BY-NC-SA 4.0 (non-commercial), per the [arXiv HTML page](https://arxiv.org/html/2410.00037v2). This needs checking for any commercial use.
- Sesame CSM-1B: released March 2025 as a base speech generation model (Llama backbone plus audio decoder). It is not fine-tuned on any specific voice, and Sesame's Maya demo model is not the open model. Hugging Face access is gated, and it requires separate access to the Llama 3.2 1B dependency — [Sesame CSM GitHub](https://github.com/SesameAILabs/csm); [Hugging Face model card](https://huggingface.co/sesame/csm-1b); [TechCrunch, Mar 2025](https://techcrunch.com/2025/03/13/sesame-the-startup-behind-the-viral-virtual-assistant-maya-open-sources-its-base-ai-model). Sources disagree on its licence (one says Apache 2.0, the other describes Apache 2.0 as a plan) — **unresolved; check the repo LICENSE**. A secondary source reports voice cloning from about one minute of audio, and the terms prohibit impersonation.
- Hume: cloning is done through the Octave voice flow, with a recording or sample upload. Hume says a session usually takes under 30 seconds. EVI 3 introduced cloning. Hume says EVI 3 and EVI 4-mini are the supported versions, and EVI 1 and 2 reached end of support in August 2025 — [Hume voice cloning docs](https://dev.hume.ai/docs/voice/voice-cloning); [Hume EVI 3 announcement](https://www.hume.ai/blog/announcing-evi-3-api). A Hume developer page states that the TTS and EVI APIs are being sunset with access ending 13 November 2026. That date is before today, so it must be verified with Hume before any reliance — [Hume dev docs](https://dev.hume.ai/docs/llms.txt) (search snippet only; not fetched).
- Amazon Nova 2 Sonic is generally available on Amazon Bedrock as `amazon.nova-2-sonic-v1:0`, accessed via bidirectional streaming. The documented voices are preset (Matthew en-US, Amy en-GB, Olivia en-AU, Lupe es-US). I found no source confirming custom voice cloning — [AWS Nova 2 Sonic announcement](https://aws.amazon.com/blogs/aws/introducing-amazon-nova-2-sonic-next-generation-speech-to-speech-model-for-conversational-ai); [Amazon Connect Nova Sonic docs](https://docs.aws.amazon.com/connect/latest/adminguide/nova-sonic-speech-to-speech.html).
- Gemini Live (native audio): Google's Live API documentation describes low-latency two-way interaction but publishes no latency figures. Developer forum reports describe slow native-audio responses on preview models (one reported 3–7 s per response, Nov 2025), and latency rising during long sessions (about 300 ms rising to 1.2–1.4 s, recovered by restarting). These are anecdotal — [Google Live API overview](https://cloud.google.com/vertex-ai/generative-ai/docs/live-api); [forum thread on native-audio latency](https://discuss.ai.google.dev/t/gemini-live-api-native-audio-response-latency-gradually-increases-during-long-sessions/115508).

### Inferences
- S2S has no text stage to validate, so "say only cited facts" cannot be enforced by a schema check before audio plays. A product that must ground every claim would need either a text-first step (which turns S2S into a cascade) or a post-hoc check that cannot prevent a bad utterance.
- Based on the Moshi and OpenAI figures, S2S can plausibly reach a few hundred milliseconds of model-side turn latency. Network and client costs come on top, and I have no measured end-to-end figure for the hosted APIs.
- Custom cloned voices are the likeliest constraint on this product. Among the APIs above, only Hume's documented cloning path is a clear match, and its status is uncertain. Open CSM would allow voice work in-house, but its licence and any cloning terms need legal review before use.

### Gaps
- Could not verify measured voice-to-voice latency (p50/p95) for gpt-realtime, Gemini Live, Sesame CSM, Nova 2 Sonic or Hume EVI from primary sources.
- Could not verify whether gpt-realtime, Gemini Live, or Nova 2 Sonic accept a custom cloned voice. OpenAI's voice-name list was not fetched.
- Could not verify whether Hume EVI 4 supports cloning, or confirm the November 2026 sunset.
- Could not check Artificial Analysis speech arena or any Kyutai Unmute results.
- No verified source on grounding or output-constraint hooks for any S2S API.

---

## 2. Cascaded stacks (Pipecat, LiveKit Agents, Vapi, Retell, ElevenLabs Agents)

### Takeaway
No independent, controlled end-to-end benchmark of these platforms turned up. The most credible published numbers are STT-only (Pipecat's open benchmark) plus vendor and third-party end-to-end figures that are configuration-specific. Plan on roughly 400–700 ms median voice-to-voice for a well-tuned cascade, and budget against p95, not the median.

### Cited Findings
- Pipecat's open STT benchmark (repo `pipecat-ai/stt-benchmark`) measures transcription latency and accuracy across 10 STT services on 1,000 real speech samples and reports P95 and P99. Pipecat advises looking at tail latency — [Pipecat benchmarks page](https://www.pipecat.ai/benchmarks); [Daily blog, STT benchmarking](https://www.daily.co/blog/benchmarking-stt-for-voice-agents/).
- Pipecat's own research pins the full pipeline and changes one variable. One study cites a roughly 700 ms latency budget for re-ranking text LLMs — [Pipecat benchmarks page](https://www.pipecat.ai/benchmarks).
- A single-author DEV Community test of five stacks reports Pipecat + Claude + Cartesia at 410 ms P50, 540 ms P95 and 670 ms P99, and says only the OpenAI Realtime stack stayed under 300 ms at P95. The methodology is not verified — [DEV Community benchmark](https://dev.to/kenimo49/i-benchmarked-5-voice-ai-stacks-only-2-stayed-under-300ms-2bka).
- AssemblyAI claims a median of 307 ms after end of speech on Pipecat's open STT benchmark. This is vendor-reported — [AssemblyAI STT latency benchmarks](https://www.assemblyai.com/blog/real-time-stt-latency-benchmarks-voice-agents).
- Speechmatics notes that changing the VAD, the 200 ms wait period in Pipecat, or letting STT close the turn changes all latency numbers materially (search snippet from the Pipecat search; source not fetched).
- A Hugging Face voice-agent latency playbook reports perceived latency of 1.4 s at P50 and 3.4 s at P95 in its own testing, with stages measured as EOU delay, LLM TTFT, TTS TTFB and tool execution — [HF latency playbook](https://huggingface.co/blog/dvalle08/voice-agent-latency-playbook) (snippet only).
- LiveKit says the distance between client and LiveKit server contributes a small share of total agent latency. Per-turn metrics and Agent insights give a stage breakdown — [LiveKit field guide](https://livekit.com/field-guides/guide/understand-and-improve-agent-latency); [LiveKit benchmarking docs](https://docs.livekit.io/reference/agents/benchmarking/).
- ElevenLabs Agents pricing: one guide says every paid tier works out to about $0.08 per platform minute, with LLM fees deducted from credits and telephony billed at cost. Plan prices conflict across sources: Business is $990/mo on ElevenLabs' pricing page, $825/mo in a 2026 guide and $1,320/mo on a developer page. The $1 first-month offer ended 1 December — [ElevenLabs Agents pricing](https://elevenlabs.io/pricing/agents); [ElevenLabs AI voice agent pricing guide](https://elevenlabs.io/blog/ai-voice-agent-pricing-guide). Treat all plan prices as unverified.

### Inferences
- A cascade of STT (streaming) + LLM (streaming) + TTS (streaming) with a 200 ms endpointing wait and a fast TTS lands in the 400–700 ms median range reported by third parties. That is roughly the same as human turn gaps, but the tail is what users notice.
- The cascade is the only one of these architectures where a validator can sit between LLM output and TTS, which is required for citation checks before speech.

### Gaps
- No vendor-neutral, end-to-end benchmark of Vapi, Retell or ElevenLabs Agents was found. Retell and Vapi were not searched directly, so those rows are empty.
- Pipecat's own end-to-end numbers were not found; the 410/540/670 ms figures come from one non-peer-reviewed author.
- Cascaded-stack pricing for LiveKit Cloud and Pipecat Cloud was not checked.

---

## 3. Streaming TTS with cloned voices (TTFB, WebSocket input streaming)

### Takeaway
Cartesia Sonic and ElevenLabs Flash both publish sub-100 ms model latency. Independent figures are consistently higher once network is included. Input streaming (text in, audio out over WebSocket) is confirmed for ElevenLabs in its docs; for Cartesia it was not confirmed. Fish Audio, MiniMax and OpenAI TTS were not searched.

### Cited Findings
- ElevenLabs states Flash v2.5 at about 100 ms server-side latency, measured on production traffic and excluding network round-trips and client time. Other ElevenLabs docs cite about 75 ms for short inputs. Murf (a rival) cites 75 ms model latency and 310 ms time-to-first-audio — [ElevenLabs latency methodology](https://elevenlabs.io/docs/eleven-api/concepts/latency-methodology); [Murf comparison](https://murf.ai/falcon/vs/elevenlabs-flash-25) (vendor-biased).
- A Deepgram article cites an independent measurement of 255 ms median TTFB for Flash v2.5 with network overhead included — [Deepgram, ElevenLabs real-time](https://deepgram.com/learn/is-elevenlabs-real-time-what-developers-need-to-know) (snippet only; the benchmark's conditions were not verified).
- Cartesia Sonic is widely cited at about 90 ms time-to-first-audio, Turbo at about 40 ms, and Sonic-3.6 at sub-90 ms. These are vendor claims, often model-only — [Cartesia Sonic-3.6 announcement](https://cartesia.ai/blog/sonic-3.6/) (snippet). Vapi's Humanness Index ran 50 streaming trials and measured Sonic 3.5 at a median of 128 ms including network from the benchmark machine; Sonic 2 at 159 ms; original Sonic at 116 ms — [Vapi Humanness Index, Sonic 3.5](https://humannessindex.vapi.ai/models/cartesia-sonic-3-5).
- Cartesia is listed as a voice provider in LiveKit's Agents integrations — [LiveKit Cartesia integration](https://docs.livekit.io/agents/v0/integrations/cartesia/).

### Inferences
- A realistic time to first audio for a cloned-voice cascade is likely 150–300 ms after the LLM's first sentence arrives, based on the independent figures above. Measure p50 and p90 at your own edge.
- Sentence-level chunking matters more than the vendor TTFB headline, because the TTS cannot begin until it has text.

### Gaps
- Not verified: whether ElevenLabs Flash and Cartesia Sonic support custom cloned voices on their current plans, and under what consent terms.
- Not verified: WebSocket input-streaming support for Cartesia (Sonic WebSocket), Fish Audio s1/s2, MiniMax and OpenAI TTS.
- Vapi figures come from a platform that also sells voice services; independence is unverified.

---

## 4. Techniques to hide latency

### Takeaway
Only a few techniques were sourced in this session. The most useful one for this product is sentence-level chunking, which allows the validator to run per sentence. Speculative LLM start and filler audio were not sourced.

### Cited Findings
- LiveKit recommends logging timestamps when audio is published, to separate network effects from agent-side delay (community thread) — [LiveKit community thread](https://community.livekit.io/t/high-end-to-end-latency-asr-llm-tts-total-1s-but-speech-end-to-reply-takes-3-4s-livekit-agents/1277).
- Pipecat advises tuning the 200 ms endpointing wait and VAD choice, since they dominate the end-of-turn delay — [Pipecat benchmarks page](https://www.pipecat.ai/benchmarks).
- A Netguru article cites 500–800 ms end-to-end as "good" voice latency. This is secondary and unverified — [Netguru low-latency techniques](https://www.netguru.com/blog/voice-ai-low-latency-techniques).

### Inferences
- Sentence chunking is the lever that keeps grounding checks compatible with low latency: validate each sentence against cited evidence, then send it to TTS, and keep a short checked buffer ahead of speech.
- Speculative LLM start on partial transcripts saves time but risks speaking a response to a question the user did not finish. Under a grounding requirement, any speculative response must be discarded if the transcript changes, and must not reach TTS.
- Filler audio can mask latency, but it is still speech that must follow the same grounding rule. Pre-recorded neutral acknowledgements ("Let me check") with no factual content would avoid that issue.

### Gaps
- No sourced evidence for speculative decoding on partial transcripts, first-sentence caching, connection pre-warming, or edge-region selection. The ElevenLabs regional server note exists (ElevenLabs "specifying server location") but was not fetched.

---

## 5. Transport: WebRTC vs WebSocket, echo cancellation, Opus, mobile Safari

### Takeaway
OpenAI's API offers both WebRTC and WebSocket. I found no sourced guidance on browser echo cancellation, Opus settings or mobile Safari constraints. This section is largely a gap.

### Cited Findings
- OpenAI's voice-latency guide describes WebRTC sessions (with standby billing) and a WebSocket startup event, without recommending one — [OpenAI voice latency guide](https://developers.openai.com/api/docs/guides/voice-latency-cost) (fetched).

### Inferences
- A browser-based voice product with a server-side voice pipeline usually needs WebRTC for the client audio path (built-in echo cancellation and jitter handling) and WebSocket or WebRTC to the backend. This is general engineering judgement, not sourced here.

### Gaps
- Not verified: browser echo cancellation behaviour, Opus configuration, Safari/iOS audio-session constraints for WebRTC and WebSocket, or the Pipecat and LiveKit transport recommendations.

---

## Implications for a cloned-voice, grounded product (inference only)

- Architecture: the requirement to speak only cited claims favours a cascade (or a text-first S2S step) with a validator between LLM and TTS. Pure S2S makes grounding checks after the fact, which cannot stop a bad utterance.
- Voice: whichever TTS is chosen needs a documented right to clone a specific deceased person's voice, with consent from the estate or the subject before recording. Hume's cloning path, ElevenLabs and Cartesia all need this checked against their terms. The internal project rule (ADR 0007, per AGENTS.md) requires AI labels on playback and no arbitrary-text endpoint, which fits a cascade where text is fixed and validated before synthesis.
- Latency budget (third-party, configuration-specific): roughly 400–700 ms median and 540–700 ms P95 for a cascade, plus about 150–300 ms for TTS first audio, is a plausible target. This needs measurement on the product's own stack.
- Verification needed before any decision: Hume sunset date, Sesame CSM licence, ElevenLabs and Cartesia plan prices and clone terms, OpenAI rate conflict, Nova 2 Sonic custom voice support.

---

## Source dating
- OpenAI voice latency guide: undated (fetched Dec 2026).
- Moshi paper: 2024 (arXiv v1 Oct 2024).
- Sesame CSM: March 2025.
- Hume EVI 3 announcement: 2025; sunset notice undated in snippet.
- Pipecat benchmarks, Daily and AssemblyAI STT: 2025–2026, undated in snippets.
- DEV Community benchmark: undated; single author.
- ElevenLabs latency methodology: current docs, undated.
- Cartesia Sonic-3.6: 2026 (Marktechpost article dated 18 Aug 2026).
