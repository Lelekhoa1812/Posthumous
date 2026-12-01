# Critique: keeper and listener experience (grief UX, voice-first, memory building)

**Angle judge:** HereAfter AI, StoryFile, Storyworth, Remento, Eternos, Apple Personal Voice, ElevenLabs voice library, Hume/Sesame voice conversation demos, and grief-informed guidance ([Hollanek & Nowaczyk-Basińska 2024](https://link.springer.com/article/10.1007/s13347-024-00744-w); [Cambridge summary](https://www.cam.ac.uk/research/news/call-for-safeguards-to-prevent-unwanted-hauntings-by-ai-chatbots-of-dead-loved-ones); CHI griefbot work cited in `research_notes/Voice twin cloning and idiolect/cloner_listener_journeys.md`).

**Evidence base:** `apps/web/src/app/**`, `apps/web/src/components/**`, `apps/web/src/lib/i18n/messages.ts`, `DESIGN.md`, `research/BUILD.md` §9, `research_notes/Voice twin cloning and idiolect/cloner_listener_journeys.md`, screenshots `.ui-shots/{L2-e,A2-d,A2-b,V2-a,r10b,a11y-r2}/`, live app audit in `.ui-shots/critique/a11y-responsive-r2.md`. Contracts `packages/memory/src/types.ts` and `packages/answer/src/types.ts` describe planned backend behaviour only; they are not shipped UI.

---

## 1. Verdict

**Maturity (keeper + listener angle): ~14%.**

The product has a strong grief-aware visual language, bilingual copy, and a keeper voice studio that partly matches Apple/ElevenLabs enrolment patterns.

The listening room cannot host a real turn. Stories, invites, review, citations, and grief safeguards from BUILD.md §9 are largely absent in the web app.

**Single biggest gap:** The promised voice-first conversation is a static placeholder. A listener cannot ask a question and hear a grounded answer tonight.

---

## 2. What excellent looks like (observable benchmarks)

| Domain | World-class behaviour | Named benchmark |
|---|---|---|
| **Listener time-to-first voice answer** | Invite → disclose AI → first spoken answer in **&lt;5 minutes** on phone; **one** primary mic affordance | HereAfter **Converse** tab (voice-led Q&A on canned recordings): [App Store](https://apps.apple.com/us/app/hereafter-ai/id1626176069); uDay2026 notes voice-only listener UI |
| **Keeper time-to-first family voice** | **≥30 s** preview OK for draft; **≥3 min** for production clone; resumable prompts; noise check | Apple Personal Voice: **150** phrases, ~15–30 min session, overnight train ([Apple Support](https://support.apple.com/en-us/104993)); Fish PVC: **≥10 min**, live verify ([Fish docs](https://docs.fish.audio/overview/platform/create-voice/professional-voice-clone)) |
| **30-year memory without burnout** | Weekly **1 prompt** (Storyworth), or batch **import + approve in chunks** (Remento/StoryFile scale: hundreds of prompts / hours of footage) | Storyworth weekly emails; StoryFile ~**120** questions / **~4 h** filming ([The National](https://www.thenationalnews.com/weekend/2023/08/25/raising-the-dead-how-ai-is-allowing-people-to-hear-from-lost-loved-ones-again/)) |
| **Talk room** | Open-mic or hold-to-talk; **barge-in**; streaming TTS; **persistent AI label**; captions; **tap citation** → original recording; graceful “I don’t know” | StoryFile FAQ: no invented words; Hume/Sesame demos: sub-second voice turn-taking (vendor demos, 2025–26) |
| **Grief safeguards** | Pre-use AI disclosure; **18+** listener gate; **retirement ceremony**; no engagement bait | Hollanek & Nowaczyk-Basińska §4.3, §5.3 ([Springer](https://link.springer.com/article/10.1007/s13347-024-00744-w)) |
| **Vietnamese quality** | Full diacritics in UI; kinship terms user chooses; VI default path for VI families | Posthumous **target**; landing models `Bà Nội`, `Con ăn cơm chưa?` |
| **Accessibility** | WCAG **2.2 AA** on auth, talk, voice; captions on all playback; reduced motion | BUILD.md §9 L595–596 |

**Inferred product bar for Posthumous:** Listener hears **one** AI-labelled, evidence-cited answer in mother’s cloned voice within **8 UI steps** and **15 wall-clock minutes** after invite (excluding keeper prep). Keeper adds **30 s** voice today and **stories in batches of 10** without a single multi-hour session.

---

## 3. Mandatory questions (with evidence)

### 3.1 Can a grieving daughter, alone at night on her phone, go from sign-up to hearing her mother’s voice answer one question?

**Today: no.** She cannot complete that journey in the current app.

| Path | Steps (decisions) | Minutes (inference) | Outcome |
|---|---|---|---|
| **As family listener (intended)** | **Blocked** — no invite/accept UI in `apps/web` | — | Cannot reach a memorial she does not manage |
| **If she is keeper and builds everything** | See §7.2 listener-ideal vs §7.1 keeper | **45–120+** to active voice preview; **∞** for Q&A | Preview clips in voice studio only; talk room has **no mic** (`talk/page.tsx` L11–37) |
| **If voice ACTIVE but stories missing** | Sign-in → memorial → Listening room | **&lt;2** | Copy: “Talk opens once family stories are gathered” (`messages.ts` L199, L410; screenshot `A2-b/talk@390.png`) |

**Step count to first spoken mother’s voice (keeper, best case, production APIs working):**

1. Create account — 3 fields (`credentials-form.tsx` L82–95)  
2. Start memorial — kind, name, language, 2 consents (`new-memorial-form.tsx`)  
3. Open memorial dialog — 3 bullets + optional voice checkbox (`open-memorial-dialog.tsx`)  
4. Voice terms — dialog accept (`voice-studio.tsx` L106–137)  
5. Record/upload until **≥30 s** accepted speech (`packages/services/src/voice.ts` L66–67; copy says “thirty seconds” in `messages.ts` L96–97)  
6. Shape voice → wait ~2 min (`messages.ts` L158–159)  
7. Preview lines — tap play, AI tag while playing (`voice-studio.tsx` L528–585)  
8. Activate for family (`ReplicaCard` L482–485)

**≈8–12 screens, 8+ explicit decisions, 45–90 minutes** for a calm keeper on mobile (multiple takes, build, validation). **Zero** of those steps happen in the Listening room, and **none** answer an arbitrary question.

**Benchmark contrast:** HereAfter listener: invite → account → Converse → speak question → hear **stored** answer in voice ([cloner_listener_journeys.md](research_notes/Voice twin cloning and idiolect/cloner_listener_journeys.md) L131–136). Target latency **minutes**, not “stories pipeline not built”.

### 3.2 How does a keeper add 30 years of memories without exhaustion?

**Today: they cannot in-app.** The overview marks stories as later work.

- Step copy: “Letters, videos and photos. **This part is still being made.**” (`messages.ts` L104–105; `page.tsx` L32 `later: true`)  
- No routes under `apps/web/src/app` for capture sessions, archive, review, or import (`BUILD.md` §9 L528–544 vs actual `app/m/[subjectId]/{page,voice,talk}` only)  
- Contracts plan typed stories, guided capture, transcripts (`packages/memory/src/types.ts` L26–41) — **no UI**

**Excellent pattern (missing):** Storyworth-style **one prompt per week**; Remento **batch photo/video upload**; guided recording **resumable** with “save for later”; relative **contributor invite** with keeper review queue; review **10 items per sitting** with original playback at anchor (`BUILD.md` §9 L590–591).

**Partial today:** Voice studio only — 6 literary passages, file upload, take list (`passages.ts`, `voice-studio.tsx`). That is clone enrolment, not life narrative.

### 3.3 Is the talk room genuinely voice-first?

**No.** It is a dignified **waiting room**.

| Capability | BUILD.md / DESIGN intent | Current |
|---|---|---|
| Hold-to-talk / open mic | §9 sessions + `input.audio.*` events L583 | **Missing** — comment forbids fake mic (`talk/page.tsx` L11–14) |
| Barge-in / interrupt | `POST .../interrupt` L555 | **Missing** |
| Captions | §9 L593; DESIGN L214–215 | Empty `roomCaption` L34; landing captions **demo only** |
| AI label | Required ADR / invariant | **Exists** — `roomAiLabel` chip L28; landing `lp-ai-chip` |
| Person photo | Memorial portrait | **Partial** — `Monogram` flame/initials, not photo (`Monogram`, screenshots) |
| “From their stories” / citations | §9 memorial experience L593 | **Missing** — answer types not wired |
| Original recordings in room | Mode choice L593 | **Missing** |
| Silence, crying, long pause | Trauma-informed pacing (inference from CHI grief work) | **Missing** — no session, no ASR |
| “I don’t know” | Grounding rules §7 | **Missing** — no turns |

Landing **listening demo** shows waveform, bilingual caption, and controls marked decorative (`DESIGN.md` L215: “Controls — pause, captions, speed; decorative (`aria-hidden`)”). That sets expectations the app does not meet (`landing-page.tsx` L229–237).

### 3.4 Pause, goodbye, or retire the twin?

| Control | Status | Evidence |
|---|---|---|
| Pause voice for family | **Partial** | `suspend` on replica (`voice-studio.tsx` L487–490; `messages.ts` L182) |
| Delete voice | **Partial** | Hard delete dialog L500–523; no ceremony |
| Retire whole memorial / griefbot | **Missing** | No UI for erasure, freeze, or “digital funeral” |
| Listener goodbye / close session | **Missing** | No talk session |
| Hollanek-style retirement ritual | **Missing** | Landing promises “Pause or delete” (`landing.ts` L50–53) but app has no guided farewell |

### 3.5 Vietnamese-first quality?

| Area | Assessment |
|---|---|
| Fonts / diacritics | **Strong** — `Nguyễn Thị Lan`, passages render correctly (screenshots `A2-d`, `evidence-vi.png`) |
| VI copy in app | **Strong** — full `VI` block in `messages.ts` |
| Kinship terms | **Partial** — literary prompts use mẹ/bố/con/bà (`passages.ts`); **no** listener↔subject relation field in forms |
| VI-first default | **Partial** — locale toggle exists; landing screenshot L2-e shows **EN**; `html` lang bug on VI landing (a11y audit §P1 3.1.1) |
| Example kinship on marketing | **Exists** — `Bà Nội Lan`, `Con ăn cơm chưa?` (`landing.ts` L43–45) |

### 3.6 Accessibility (WCAG 2.2 AA)?

Measured audit: `.ui-shots/critique/a11y-responsive-r2.md`.

- **Pass:** skip link, reduced motion on memorial talk wave, many contrast passes on night UI, reflow at 390  
- **Fail (P1):** voice studio meta text **3.25:1**; auth focus ring **1.68:1**; app menu escape focus trap at 390; VI landing `lang` attribute; landing talk demo `role="img"` hides Vietnamese line  
- **Talk room:** no live captions to test; decorative waveform only  

**Verdict:** Not AA-clean on keeper-critical voice screens; talk room captions untestable because absent.

---

## 4. Gaps (ranked)

| Severity | Gap | Evidence | User impact | Fix (direction) |
|---|---|---|---|---|
| **Critical** | No conversational talk room | `talk/page.tsx` L11–37; no talk client component | Core promise broken; grief harm risk if fake controls added | Ship B05 client: mic, ASR, SSE/WebRTC per §9, empty states for silence |
| **Critical** | No story/memory intake UI | `page.tsx` L32–33; no story routes | Answers impossible; daughter waits forever | Stories capture + review screens per §9 L588–591 |
| **Critical** | No family invite / listener onboarding | Copy references invites (`messages.ts` L22); no invite UI | Daughter cannot enter memorial | Invite accept flow + first-visit AI disclosure screen |
| **High** | Landing over-promises interactive talk | `landing.ts` L40–47, L33; decorative controls `DESIGN.md` L215 | Trust loss; “haunting” backlash risk (Amazon 2022 pattern) | Align marketing OR ship MVP talk; label demo “Preview only” until live |
| **High** | Listener path needs published stories + active voice | `talkStateNoStories` L199 | Even with voice clone, room stays dead | Gate copy tied to real publish manifest; allow **voice-only** grounded mode if policy allows |
| **High** | No citation / source inspector in UI | `BUILD.md` L593; answer `EvidenceUnit` types | Cannot verify “from their stories” | Memorial experience components: citation drawer + playback token |
| **High** | 30-year memory scaffolding absent | §9 capture/archive/review APIs vs UI | Keeper burnout or abandonment | Prompt packs, resumable sessions, batch review, contributor role |
| **High** | No retirement ceremony / twin-level retire | Hollanek §4.3; only voice suspend/delete | Complicated grief; family conflict | Guided retire flow: freeze, export, optional ritual copy |
| **Medium** | Age 18 only on memorial create, not sign-up/listener | `new-memorial-form.tsx` L69 `confirmAdult` | Under-18 listeners possible | Account-level age attestation + listener gate |
| **Medium** | Voice studio accessibility failures | a11y-r2 P1 captions/hints | Keeper with low vision struggles at night | Fix `--ph-muted` on hints |
| **Medium** | Record = tap, not hold-to-talk | `recorder.tsx` L36+ | Minor mismatch with grief “push to speak” mental model | Optional hold-to-talk in talk room |
| **Medium** | No crisis / distress handoff UI | `BUILD.md` §10 L607–612 | Late-night solo use (CHI 2023 pattern) | Neutral crisis route in talk client |
| **Low** | Unused talk waiting strings | `talkWaitingTitle` L203 — grep shows no page use | Confusing maintenance | Wire to talk or delete |
| **Low** | Nav hides voice from listeners correctly but no listener-specific talk prep | `app-shell.tsx` L41–43 | Missed chance to set expectations | Listener briefing card before first listen |

---

## 5. Definition of Done proposals (stricter than BUILD.md §9 where justified)

| Gate | Metric | Threshold | How to measure | Auto / human | Why |
|---|---|---|---|---|---|
| **Listener TTFA** | Wall clock from invite accept to first **grounded** spoken answer | **≤15 min** p90 on 390px viewport; **≤8** distinct screens | Scripted test: 20 synthetic memorials; WebPageTest + session log | Auto + human watch 5 grief-UX sessions | Core daughter-at-night story |
| **Talk room voice-first** | Primary input is microphone; text secondary | **≥80%** of test users use mic first (n≥12) | Moderated usability | Human | Matches HereAfter Converse / Sesame demos |
| **AI disclosure** | Label visible before first TTS byte | **100%** sessions | DOM assertion on play event | Auto | Hollanek meaningful transparency |
| **Citation coverage** | Autobiographical claims with viewer-visible evidence | **100%** of MEMORIAL route turns | Adversarial fixture set (`BUILD.md` §12) | Auto | Invariant 4 |
| **Abstain quality** | Unknown-question empathetic abstain | **≥90%** “appropriate” on 30 prompts | Human rater (grief counsellor) | Human | Avoid fabricated comfort |
| **Silence / pause** | No false “end of turn” before **2.5 s** silence | **95%** turns in sob-simulation audio set | Fixture WAVs | Auto | Crying/long pause care |
| **Keeper batch load** | Add **10** story items in one sitting | **≤25 min** p90; SUS **≥75** | Contributor test with import | Human | 30-year corpus without exhaustion |
| **VI listener comprehension** | VI UI + VI question → VI answer with diacritics intact | **100%** on 50-item set | String + screen snapshot | Auto | Vietnamese-first |
| **WCAG on talk + voice** | axe critical/serious | **0** on `/talk`, `/voice`, `/auth/*` | CI axe on 390 + 1440 | Auto | §9 L595 |
| **Retire twin** | Keeper completes retire in guided flow | **≤6** steps; **100%** revoke streams within **60 s** | Integration test freeze + suspend replica | Auto | Hollanek retirement |

---

## 6. Top 10 improvements (impact ÷ effort)

| # | Improvement | Files (primary) |
|---|---|---|
| 1 | Ship minimal talk client: mic → session → one TTS answer + caption + AI chip | `app/m/[subjectId]/talk/page.tsx`, new `components/talk/*`, `client-api.ts` |
| 2 | First-visit listener disclosure + invite accept | new `app/invite/[token]`, `components/onboarding/listener-disclosure.tsx` |
| 3 | Stories “add one memory” MVP (typed story + save draft) | new `app/m/[subjectId]/stories/*`, wire `packages/memory` API |
| 4 | Citation drawer + “from their stories” affordance | `components/talk/citation-inspector.tsx`, answer payload types |
| 5 | Align marketing demo labels (“Example only”) until talk ships | `landing-page.tsx`, `landing.ts` |
| 6 | Publish gate UX: show what blocks talk (voice / stories / review) | `page.tsx`, `memorial-labels.ts` |
| 7 | Guided retire / goodbye flow (memorial freeze + voice suspend) | new `components/memorial/retire-flow.tsx`, executor APIs §9 |
| 8 | Fix voice studio a11y contrast (hints 4.5:1) | `voice.module.css`, `auth.module.css` |
| 9 | Kinship term capture (how you called them) for prompts + TTS | `new-memorial-form.tsx`, `messages.ts`, subject PATCH |
| 10 | Resumable weekly prompt email / in-app “one story this week” | new `components/stories/prompt-pack.tsx`, workflows |

---

## 7. Ideal journey maps (screen, copy, status)

### 7.1 Keeper — from zero to family can talk (30-year corpus in the background)

| Step | Screen | Key copy (EN) | Status |
|---|---|---|---|
| K0 | Landing `/` | “Hear their voice again.” | **Exists** (`landing-page.tsx`) |
| K1 | Sign up | “It takes a minute. You can add recordings and stories after.” | **Exists** |
| K2 | Family home empty | “Begin with someone you love” | **Exists** |
| K3 | Start memorial | Who / name / language / 18+ / death confirm | **Exists** |
| K4 | At home overview | Step path: open → voice → stories → talk | **Exists** |
| K5 | Before family visit | AI disclosure + pause/remove voice | **Exists** (`open-memorial-dialog.tsx`) |
| K6 | Their voice — terms | “This voice is made from your recordings…” | **Exists** |
| K7 | Record or upload | Passage 1/6, Record, upload hint | **Exists** |
| K8 | Shape voice | “About two minutes” build | **Exists** |
| K9 | Preview + activate | AI-labelled preview lines; “Share with family” | **Exists** |
| K10 | Invite family | Email/link, role listener | **Missing** |
| K11 | Gather stories — guided | Prompt pack; “Save for later” | **Missing** |
| K12 | Import chats/letters | Upload + provenance | **Missing** |
| K13 | Invite contributors | “Cousin adds one memory” | **Missing** |
| K14 | Review batch | 10 items, approve/reject | **Missing** |
| K15 | Publish snapshot | “Family can talk now” | **Missing** |
| K16 | Listening room check | Keeper hears test question | **Missing** (no talk) |

**Longitudinal (30 years):** steps K11–K14 repeat in **weekly** slices (Storyworth pattern). Status **Missing** except voice re-upload loops in K7.

### 7.2 Listener — daughter at night, phone, one question

| Step | Screen | Key copy | Status |
|---|---|---|---|
| L0 | Invite email / link | Who memorialises whom; AI warning | **Missing** |
| L1 | Accept invite + sign up | Same auth as today | **Partial** (auth only) |
| L2 | First visit disclosure | “AI voice · not them speaking”; age confirm | **Missing** |
| L3 | Family home | Memorial card; role “Family visitor” | **Partial** (role strings exist; no invite context) |
| L4 | At home (listener) | “You're family here. Their voice and stories are still being gathered.” | **Exists** (`listenerLead`) |
| L5 | Listening room | AI chip + notice | **Exists** (static) |
| L6 | Hold mic / speak | “I'm listening…” | **Missing** |
| L7 | Caption + audio | Answer in her voice; EN sub if mixed | **Missing** |
| L8 | Tap “from their stories” | Source clip or letter scan | **Missing** |
| L9 | “I don't know” turn | Gentle abstain | **Missing** |
| L10 | Pause / end session | “Say goodbye”; no streaks | **Missing** |
| L11 | Retire awareness | If twin retired, explain with care | **Missing** |

**Current step count L0→L7 for one answered question:** **undefined** (blocked at L5).

**If product shipped L0–L9 with tight UX:** target **7–9 steps**, **3–5 minutes** after invite (excluding keeper prep).

---

## 8. Questions for owner (max 4)

### Q1. Can family talk when voice is active but no stories are published yet?

- **A.** Block talk until snapshot publish (current copy implies this).  
- **B.** Allow **voice-only** mode: scripted greetings + abstain on factual asks.  
- **C.** Allow **original recording playback** search only (HereAfter-style), no generative TTS.  
- **D.** Keep placeholder until full grounding ships.

**Recommendation:** **C** for v1 listener relief, then **A** for generative memorial mode — avoids dead room when voice is ready.

### Q2. Who may hear the twin first — keeper preview only or invited listeners immediately on activate?

- **A.** Keeper must play all preview lines before activate (current studio pattern).  
- **B.** Listeners get access on activate with no keeper re-listen.  
- **C.** Mandatory co-sign from second family adult before activate.

**Recommendation:** **A** for grief safety; add explicit “I'm ready for family to hear” beat.

### Q3. What is the retirement UX — technical suspend or ritualised goodbye?

- **A.** Voice suspend only (exists).  
- **B.** Guided “digital farewell” then freeze memorial.  
- **C.** Automatic retire after N months inactive (Hollanek).  
- **D.** Delete only; no ceremony.

**Recommendation:** **B + C** — optional ceremony now; inactivity policy configurable per memorial.

### Q4. Vietnamese-first: default locale for new accounts in VN/APAC?

- **A.** Browser locale auto (current cookie pattern).  
- **B.** Force VI choice on first visit for `.vn` / phone locale VI.  
- **C.** Always English until user toggles.

**Recommendation:** **A** with fix `html lang` on VI + VI exemplar on empty home when `vi-VN`.

---

## 9. Synthesis vs benchmarks

- **StoryFile / HereAfter:** Retrieval-first; listener Q&A works without generative risk. Posthumous landing copy promises generative bilingual talk but ships **neither retrieval nor generative** in the room.  
- **Eternos / griefbots:** Generative twin with weak disclosure — Posthumous **wins** on static AI labelling in voice preview and room chrome, **loses** on not having conversation to label.  
- **Apple Personal Voice:** Posthumous VI passages and 6-step read-aloud are a **good start** toward enrolment UX; missing noise meter, resume-after-interrupt, and 150-line depth for living subjects.  
- **ElevenLabs library:** Posthumous replica card + preview grid is analogous; missing library comparison across versions for family pick.  
- **Hume / Sesame:** Sub-second voice **dialogue** — not attempted; architecture in BUILD.md §8–9 assumes streaming state machine Posthumous has not surfaced in UI.

---

*Written as a read-only critic artefact. Maturity estimate is for keeper/listener UX only, not voice pipeline backend or landing craft.*