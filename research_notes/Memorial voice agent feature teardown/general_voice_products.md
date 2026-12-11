# General voice AI products: user-facing conversation features (2025-2026)

Method note: searches returned summaries; I fetched primary pages for ChatGPT, Claude, Gemini and the ElevenLabs widget. Hume, Sesame, Pi and Meta rest on search results only (several secondary). Turn-taking, VAD and interruption deliberately excluded.

## 1. Memory, history, transcripts, voice/text switching, resuming

### Takeaway
Every major product saves a transcript into chat history and lets the user move between voice and text in one conversation. Audio is kept short-term or not at all. Memory is the least consistent area; most vendor voice pages do not describe it.

### Cited Findings
- ChatGPT: a transcript is added to the chat after a Voice conversation (not verbatim); responses also appear as text while spoken; Live can use web search and memory — [OpenAI Help](https://help.openai.com/en/articles/20001274-chatgpt-voice-mode-faq)
- ChatGPT: user can type or attach images while Voice is active; a running task can continue in text after the call ends; changing voice mid-conversation starts a new voice call in the same chat — [OpenAI Help](https://help.openai.com/en/articles/20001274-chatgpt-voice-mode-faq)
- ChatGPT: audio/video clips are kept 30 days with the transcript; deleting the chat deletes clips and cannot be undone; clips used for training only if the user opts in — [OpenAI Help](https://help.openai.com/en/articles/20001274-chatgpt-voice-mode-faq)
- Claude: voice conversations are saved as text in chat history; audio deleted by default unless the user opts to share recordings; text and voice can be switched within one conversation with context carried over — [Claude Help](https://support.claude.com/en/articles/11101966-use-voice-mode)
- Claude: voice can use connectors (Gmail, Calendar, Docs, Slack); available on mobile, desktop, web and Apple Watch; the page does not mention memory — [Claude Help](https://support.claude.com/en/articles/11101966-use-voice-mode)
- Gemini Live: ending a Live chat gives a transcript; a previous Live chat can be resumed; Live and text chat switch within one conversation — [Gemini Help](https://support.google.com/gemini/answer/15274899)
- Gemini: past-chat memory and connected apps are controlled under "Personal intelligence", but this is English/US only — [Gemini Help](https://support.google.com/gemini/answer/15274899)
- Gemini Live API (developer): separate input and output transcription, with interim text usable for live subtitles — [Google AI docs](https://ai.google.dev/gemini-api/docs/live-api/live-transcribe)
- ElevenLabs widget: "Realtime transcript of the conversation" toggle; "Voice + text" modality lets users switch; text-started conversations open in Chat Mode — [ElevenLabs docs](https://elevenlabs.io/docs/eleven-agents/customization/widget.md)
- ElevenLabs: past transcripts searchable by meaning, conversations filterable by duration, evaluation and tool — [ElevenLabs search result](https://elevenlabs.io/docs/eleven-agents/customization/agent-analysis)
- Sesame (iOS, 2026): four agents (Maya, Miles, Simone, Charlie) each with separate memory, continuous across voice and text per App Store listing; incognito mode keeps context without long-term storage (launch coverage) — [App Store](https://apps.apple.com/app/id6756329076), [ChatAI](https://www.chatai.com/posts/sesame-launches-voice-first-ai-agents-with-memory-search-and-personality)
- Meta AI app: users can review and delete memories in settings; Discover feed shares only if the user chooses — [Meta newsroom](https://about.fb.com/news/2025/04/introducing-meta-ai-app-new-way-access-ai-assistant/)
- Hume EVI: full transcripts, expression measures and analytics via a Chat history API; guide for preserving context across chat sessions (search snippet only) — [Hume FAQ](https://dev.hume.ai/docs/speech-to-speech-evi/faq)

### Inferences
- The common pattern for a memorial agent is: transcript saved to history, audio not retained by default, opt-in for audio sharing. A per-conversation incognito or no-memory option (Sesame) maps to the family's privacy choices.
- Memory in these products is the model's own recall of the user. None describe memory that must cite approved evidence, so this is a differentiator rather than a feature to copy.

### Gaps
- Claude and Pi memory behaviour in voice not confirmed. Pi sources conflict (persistent memory per [Renascence](https://www.renascence.io/news/6302/pi-journeys-inflection-ai-bets-on-life-stage-continuity-in-cx) vs thread-scoped per directory sites).
- Sesame transcript availability unconfirmed; an older [PCWorld review](https://www.pcworld.com/article/3151873/sesame-ai-voice-app-is-the-best-ive-tested-thats-what-worries-me.html) says no verbatim transcript but predates the 2026 app. AlphaSignal's October GA claim is unverified.
- Meta voice memory/history specifics beyond the 2025 launch not found.

## 2. Personalisation, expressiveness, multilingual and Vietnamese

### Takeaway
Voice choice is universal; speed control, persona and accent control are uneven. Vietnamese voice support is not confirmed in any official consumer page I could read. ElevenLabs is the only one with a documented per-agent language list and language-switching tool.

### Cited Findings
- ChatGPT: nine Standard/Advanced voices plus extra Live voices per language; language set under Settings > Voice > Language or by asking mid-chat; preset personalities do not currently apply to Live; tone and pace can be requested in conversation — [OpenAI Help](https://help.openai.com/en/articles/20001274-chatgpt-voice-mode-faq)
- ChatGPT: Advanced and Standard voice retire 11 December 2026 and users move to Live (per the same page; a search summary noted other pages still describe them as available) — [OpenAI Help](https://help.openai.com/en/articles/20001274-chatgpt-voice-mode-faq)
- Claude: a limited preset voice set; speed adjustable via the gear on mobile; many languages, non-English in beta; change language in settings or by asking — [Claude Help](https://support.claude.com/en/articles/11101966-use-voice-mode)
- Claude Vietnamese: a March 2026 feature request says Vietnamese is not supported as a voice language in Claude Code voice (issue status closed, outcome unclear) — [claudeissues.com](https://claudeissues.com/issue/40433-feature-request-add-vietnamese-language-support-for-claude-code-voice-mode)
- Gemini: voice set in Settings > Gemini's Voice, unavailable in some languages; interactive languages not listed on the help page — [Gemini Help](https://support.google.com/gemini/answer/15274899)
- Gemini API: 30 voices, 24 languages in Vertex docs; a newer Google blog cites 97+ languages for Gemini 3.8 Live — [Vertex docs](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/live-api), [Google blog](https://blog.google/innovation-and-ai/technology/developers-tools/build-real-time-voice-applications-gemini-audio/). Consumer Live reported to expand to 40+ languages; Vietnamese not confirmed — [Lao Dong](https://news.laodong.vn/cong-nghe/google-mo-rong-gemini-live-sang-hon-40-ngon-ngu-1403814.ldo)
- ElevenLabs Agents: language detection system tool switches output language; languages must be added in agent settings; ElevenLabs recommends enabling all languages plus the tool — [ElevenLabs docs](https://elevenlabs.io/docs/eleven-agents/customization/tools/system-tools/language-detection)
- ElevenLabs: Deepgram (third party, Feb 2026) reports Flash/Turbo v2.5 support Vietnamese; official help says agents support every language of the TTS model in use, new agents default to Eleven v4 Turbo — [Deepgram](https://deepgram.com/blog/elevenlabs-languages-vs-accents-support), [ElevenLabs help](https://help.elevenlabs.io/hc/en-us/articles/29298127196945-Which-languages-can-I-use-with-ElevenLabs-Agents-formerly-Conversational-AI)
- ElevenLabs widget: orb colours or custom avatar image — [ElevenLabs docs](https://elevenlabs.io/docs/eleven-agents/customization/widget.md)
- Hume: Octave voice design, cloning and a voice library; expression labels are perception estimates, not verified emotions (per Hume's own FAQ, via search snippet) — [Hume FAQ](https://dev.hume.ai/docs/speech-to-speech-evi/faq)
- Hume sunset: a search summary says Hume sunsets its TTS and EVI APIs with access ending 13 Nov 2026. I could not confirm this on the fetched page — treat as unverified — [Hume overview](https://dev.hume.ai/docs/speech-to-speech-evi/overview.md)
- Meta AI: voice conversations launched in US, Canada, Australia, NZ; full-duplex demo opt-in — [Meta newsroom](https://about.fb.com/news/2025/04/introducing-meta-ai-app-new-way-access-ai-assistant/)
- Pi: voice count disputed (six "Pi 1 to 6" vs eight); Inflection July 2026 update claims better voice, conversation and memory — [Inflection](https://inflection.ai/blog/inflection-ai-is-shaping-the-future-of-personal-intelligence), [aitoolsdevpro](https://aitoolsdevpro.com/ai-tools/pi-guide/)
- Sesame: four named personas, each with its own memory — [App Store](https://apps.apple.com/app/id6756329076)

### Inferences
- A Vietnamese memorial agent cannot assume any consumer product as a quality reference for Vietnamese speech; ElevenLabs and Gemini API are the likeliest to have it, both needing verification on the specific model.
- Code-switching (Vietnamese/English in one utterance) was not documented by any source; ElevenLabs language detection switches language, not mid-sentence mixing.

### Gaps
- No official confirmation of Vietnamese voice on ChatGPT, Claude, Gemini Live consumer app, Pi, Sesame, Meta.
- No source on accent selection, speaking-rate controls for ChatGPT or Gemini consumer app, or emotion-aware responses in the consumer products beyond Hume.
- Code-switching: nothing found.

## 3. On-screen display during voice

### Takeaway
Live transcript or captions are common; visuals are modest. ChatGPT shows widgets; Sesame shows search cards; ElevenLabs offers quick replies and carousels; Gemini focuses on camera and screen input.

### Cited Findings
- ChatGPT Live: text responses appear as spoken, and supported widgets show visual results; approvals for plugins are on-screen only, not spoken — [OpenAI Help](https://help.openai.com/en/articles/20001274-chatgpt-voice-mode-faq)
- Claude: some results cannot be shown on screen in voice mode — [Claude Help](https://support.claude.com/en/articles/11101966-use-voice-mode)
- Gemini Live: captions for all Live chats with size and style adjustment; camera and screen share (stop on lock or hold); lock-screen/background operation — [Gemini Help](https://support.google.com/gemini/answer/15274899)
- ElevenLabs widget: realtime transcript, markdown links (host allowlist, plain text by default), code highlighting, quick replies and carousels, listening/speaking state text — [ElevenLabs docs](https://elevenlabs.io/docs/eleven-agents/customization/widget.md)
- Sesame: search cards with images, notes for takeaways, texting mode (launch coverage, secondary) — [ChatAI](https://www.chatai.com/posts/sesame-launches-voice-first-ai-agents-with-memory-search-and-personality)

### Inferences
- ElevenLabs' link-host allowlist and Terms modal are the closest documented analogue to showing source citations safely in a voice UI. No product documented per-claim citations in voice.

### Gaps
- Citations/sources on screen during voice for ChatGPT, Claude, Gemini: not found. Thinking/status indicators and waveform visuals: no authoritative documentation found (only ElevenLabs state text).

## 4. Feedback, regenerate, safety messaging

### Takeaway
Vendor voice pages mostly lack in-voice feedback and regenerate controls. ElevenLabs has the most explicit feedback design. Safety messaging is generic accuracy and age disclaimers.

### Cited Findings
- ElevenLabs widget: feedback modes None, During conversation (captures the response that prompted it) or After conversation, with rating and optional comment; API `feedback_mode` — [ElevenLabs docs](https://elevenlabs.io/docs/eleven-agents/customization/widget.md)
- ElevenLabs widget: Terms content shown in a modal before call start, with a local storage key to avoid re-prompting — [ElevenLabs docs](https://elevenlabs.io/docs/eleven-agents/customization/widget.md)
- ChatGPT: "ChatGPT can make mistakes. Check important information"; parental controls for linked teen accounts; driving warning; no in-product feedback described — [OpenAI Help](https://help.openai.com/en/articles/20001274-chatgpt-voice-mode-faq)
- Gemini: age minimum 13; ask permission before recording others; undo of actions available in Live (not background/Samsung) — [Gemini Help](https://support.google.com/gemini/answer/15274899)
- Claude: Enterprise admins can disable voice; recording sharing is opt-in — [Claude Help](https://support.claude.com/en/articles/11101966-use-voice-mode)
- Hume: expression scores framed as perceived likelihood, not verified emotion — [Hume FAQ](https://dev.hume.ai/docs/speech-to-speech-evi/faq)

### Inferences
- A pre-call terms modal plus per-response feedback tied to the triggering utterance (ElevenLabs) suits the opt-in synthetic voice and AI-label requirements.

### Gaps
- Voice-specific regenerate/retry: none documented. Crisis resource messaging and AI-disclosure labels in voice for these products: not found in sources read. Meta and Pi safety messaging not researched in depth.

## 5. Accessibility

### Takeaway
Documented accessibility is thin. Best evidence: Gemini captions and Guided Vision, ChatGPT cc captions on mobile Advanced, Claude speed control.

### Cited Findings
- Gemini: captions with adjustable size/style, Guided Vision audio cues, mute — [Gemini Help](https://support.google.com/gemini/answer/15274899)
- ChatGPT: cc captions on iOS and Android with Advanced; Live responses appear as text; tips for Voice Isolation and asking Live to wait — [OpenAI Help](https://help.openai.com/en/articles/20001274-chatgpt-voice-mode-faq)
- Claude: adjustable speed (mobile gear), push-to-talk option for noisy settings — [Claude Help](https://support.claude.com/en/articles/11101966-use-voice-mode)
- ElevenLabs widget: mute button; no dedicated accessibility setting — [ElevenLabs docs](https://elevenlabs.io/docs/eleven-agents/customization/widget.md)

### Inferences
- Text-parallel output (transcript while speaking) is the baseline for hearing accessibility; text input in voice mode covers speech-impaired users.

### Gaps
- Keyboard control and screen-reader support: no official documentation found for any product. Pi, Sesame, Meta, Hume accessibility not found.
