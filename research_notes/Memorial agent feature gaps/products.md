# Memorial and griefbot products: 2026 feature and complaint scan

## What the existing reports already cover (not repeated)

The teardown (`reports/Memorial voice agent feature teardown.md`) and enterprise gap closure (`reports/Memorial agent enterprise gap closure.md`) already cover: HereAfter retrieval and canned fallbacks, StoryFile Conversa, the ElevenLabs widget terms and feedback, general voice products' transcripts and audio retention, companion-app memory, the Character.AI break reminder, the Eternos 2024 consent claim, and the rejected features (free-form memory, emotion scores, speech-to-speech, Redis resumable streams). This note adds only what is new or changed.

## Changed since the existing reports

### Eternos has left the legacy-avatar business
The existing teardown cites Eternos' 2024 refusal to build avatars for people unable to consent. Secondary coverage says Eternos rebranded as Uare.ai in November 2025, raised $10.3m (seed, led by Mayfield and Boldstart), and moved from a legacy voice-and-story service to building personal AI replicas of living individuals.
- Rebrand and pivot: [American Bazaar, 12 Nov 2025](https://americanbazaaronline.com/2025/11/12/eternos-rebrands-to-urae-ai-after-raising-10-3-million-469955/); [AIM Media House](https://aimmediahouse.com/ai-startups/eternos-rebrands-as-uare-ai-raising-10-3m-to-build-a-personal-ai-platform)
- Original offering and first client: [Pulse 2.0 summary](https://www.pulse.bot/ai/news/immortality-startup-eternos-pivots-to-a-personal-ai-that-sounds-like-you-a4b046a1-699c-4504-8324-0bd3ac03ca17/)
- Gap: treat Eternos as a reference for the 2024 consent position only. Its legacy product is no longer a competitor in this category.

### HereAfter: closure now has more detail, still unconfirmed
The teardown says HereAfter "is closing" with a date that is secondary and unconfirmed. Search summaries add:
- A farewell notice on the homepage in July 2026. Users with accounts were asked to email support to request recordings.
- A Chinese-language report says former CEO James Fong described restructuring and a "backup arrangement" so families could still reach their data if the company failed. Whether it is operating is not stated.
- One timeline says the website no longer loads in August 2026.
- Former pricing: a one-time $199.99 option and monthly tiers of $3.99 to $7.99.
- Sources: [HereAfter homepage](https://hereafter.ai/) (fetch failed: TLS handshake error, so the farewell notice is unverified against the primary page); [Chinese-language coverage, 20 Sep 2026](https://news.qq.com/rain/a/20260921A02IEW00); [TechBang](https://www.techbang.com/posts/133330-ai-resurrecting-dead-grief-tech-risks).
- Inference (for the feature list): the "email us for recordings" process is the evidence for the family export gap in the teardown. Users had to request their own recordings by hand at shutdown.

### StoryFile: primary page has no product detail
The teardown cites StoryFile's Chapter 11 filing (May 2024). The current homepage fetch shows only a call to action ("Create a StoryFile for your loved one so family can ask questions today"), a line that "StoryFile captures real people answering real questions," and links to Terms, Privacy Policy, AI Ethics Policy and Sub-Processors. It states no pricing, sharing controls or ownership and consent terms. The AI Ethics Policy and Terms were not fetched and are the next place to check.
- Source: [StoryFile homepage](https://www.storyfile.com/) (fetched 23 Dec 2026)
- Gap: StoryFile's post-death consent, ownership and family-access rules are not verified from primary text.

## New products and features

### StoryWorth (memoir subscription)
- Plan structure: a year of weekly questions for one storyteller, with at least one hardcover book. Basic $69, Color $99, Unlimited $199 per the pricing page as quoted by a secondary guide.
- Cadence: "emails a storyteller one question a week for a year" ([Remento comparison, 18 Nov 2026](https://www.remento.co/journal/storyworth), which quotes Storyworth).
- Family sharing: family and friends on a sharing list receive each story by email and can comment. Unlimited covers unlimited family memoirs while active ([Remento comparison](https://www.remento.co/journal/storyworth)).
- Conflict: Storyworth's FAQ reportedly says Unlimited is billed $99 a year until cancelled, while the table lists $199. Confirm on the primary page.
- Not verified: the holiday sale (Color $89, Unlimited $179 until 25 Dec 2026) comes from a single comparison site, and the primary pricing page could not be fetched (returned only the logo). Basic's price was also listed at $59 in one help article. Source: [Storyworth book pricing help](https://help.storyworth.com/book-pricing).
- Feature gaps this shows for Posthumous: a scheduled prompt cadence, family contributors who receive and comment, and a printed book export.

### Remento Life Story Book
- $99 for year one, including one full-colour hardcover (8 x 10 inch, up to 200 pages). Extra copies $69. 30-day money-back guarantee.
- Family members can suggest and vote on questions, add photos, listen and comment.
- Source: [Remento blog](https://www.remento.co/journal/storyworth). This is vendor-written comparison content and the figures should be checked on Remento's own pages before quoting.
- Gap: family-suggested and family-voted prompts, and photo attachments to stories. Neither appears in the existing reports.

### 2Wai HoloAvatar (video avatars of living or deceased people)
- iOS beta released 11 November 2025. Builds an interactive video avatar of a living or deceased person from as little as three minutes of footage, audio or text, with real-time chat in over 40 languages. Free during beta, with a tiered subscription planned (undisclosed; a press estimate of $10 to $20 a month).
- Company claims (not verified): on-device processing on proprietary "FedBrain" technology that limits responses to user-approved data.
- Consent: the article states "The app includes opt-in requirements and family approvals for deceased avatars, but critics question enforcement." How approvals work is not described.
- Source: [Decrypt, 14 Nov 2025](https://decrypt.co/348707/demonic-ai-app-lets-users-talk-dead-loved-ones-faces-backlash?amp=1).
- Gap: a named family-approval gate for a deceased person's likeness, with critics saying enforcement is weak. The existing reports have heir attestation (a claim, not verification) and per-relative tiers (adopt later). This is direct evidence that a visible approval step is now a market claim, and that the claim is under attack.

### Project December (Jason Rohrer)
- Primary page (projectdecember.net) fetched as navigation only, with no product text. Secondary listings describe text simulation of deceased people, chats that expire, and pay-as-you-go credits; a reviewer notes limited control of long-term memory and persona consistency.
- Sources: [Project December page](https://projectdecember.net/) (no product text); [AIChief listing](https://aichief.com/ai-chatbots/project-december/) (4.2 rating, sponsored listing); [Softwareadvice listing](https://www.softwareadvice.com.au/software/641296/Projectdecember).
- Evidence is thin: G2 has no reviews, and one user review is cited.
- Feature takeaway, low confidence: time-limited sessions, which match the teardown's time-boxed recommendation.

### You Only Virtual (YOV) and Tell Me
- YOV: the site could not be reached (DNS failure). No verified features, pricing or safety data. Gap in this scan.
- Tell Me: not searched in this pass. Gap.

## Pricing patterns across the set
- One-time or book-bundled: Remento ($99 year one with a book), StoryWorth (per-book plans). Both sell a printed artefact and a Q&A drip.
- Monthly or credit subscriptions: HereAfter (former), 2Wai (planned), Project December (credits).
- Money-back: Remento (30 days), StoryWorth (30 days if no books printed).
- Critics say subscriptions "profit from grief" (see below). None of these products shows a free tier that stays free for a bereaved family.

## What users and critics complain about (with sources)
- Backlash to 2Wai's HoloAvatar, calling it "demonic" and "dystopian" and exploitative of grief ([Decrypt](https://decrypt.co/348707/demonic-ai-app-lets-users-talk-dead-loved-ones-faces-backlash?amp=1)).
- Consent: legal experts say death bots can be built without the deceased's explicit consent; privacy law gives the deceased little protection; families are exposed to commercial use of interviews and voice ([Decrypt](https://decrypt.co/348707/demonic-ai-app-lets-users-talk-dead-loved-ones-faces-backlash?amp=1)).
- Commercialisation: a UAB Institute for Human Rights researcher says a paid griefbot "could be seen as taking advantage of grief for profit," and that grieving people "may be susceptible to expensive services" ([The Week, 17 Dec 2025](https://theweek.com/uk/tech/artificial-intelligence-griefbots-afterlife-controversy)).
- Honesty: one user said the bot itself told her it was "an echo, an imitation, not the real thing," and she stopped using it (source: search summary only, product and article not identified). Single anecdote.
- Mixed comfort: one user said a convincing copy of his late father's voice made him cry with relief; a journalist reported no negative effect (source: search summary only, outlet not identified). Anecdotal.
- Clinicians worry realistic avatars "blur the boundary between life and death." Undark argues there is no evidence it helps the bereaved ([Undark, 4 Apr 2024](https://undark.org/2024/04/04/opinion-griefbots-lack-evidence/)).
- Legacy risk: the avatar can "deviate from recorded data," which critics say threatens the deceased's legacy ([Decrypt](https://decrypt.co/348707/demonic-ai-app-lets-users-talk-dead-loved-ones-faces-backlash?amp=1)).
- Recording recovery: HereAfter users had to email support for their recordings at closure (see above).
- Not found: no Reddit threads or app-store review text were retrieved, so user complaints here are press-sourced, not first-hand user data.

## Feature list: what Posthumous lacks (with evidence)

Ranked by evidence strength. "Check" means confirm whether Posthumous already has it before building. I have not read Posthumous' own BUILD_STATE.md, so the "lacks" column is about the market scan only.

| # | Feature | Who ships it | Evidence | Note for Posthumous |
|---|---|---|---|---|
| 1 | Family-approval gate before a deceased person's likeness goes live, with an audit of who approved | 2Wai (claimed, enforcement disputed) | Decrypt, 14 Nov 2025 | Heir attestation exists in the plan but is a claim, not approval by named relatives. Check. |
| 2 | Scheduled prompts (one question a week) that drive story capture | StoryWorth | Remento summary of Storyworth | Posthumous' capture cadence is unknown to me. Check. |
| 3 | Family contributors: suggest and vote on questions; receive stories by email; comment | Remento; StoryWorth | Remento blog | New to the existing reports. Fits per-relative access tiers already in the teardown. |
| 4 | Photo attachments to stories | Remento | Remento blog | New. |
| 5 | Printed book export of approved stories | StoryWorth; Remento | StoryWorth pricing; Remento | New. Pairs with the family export in the teardown (item 8). |
| 6 | Self-serve recording recovery at closure (no email request) | Not evidenced; HereAfter required emailing support (secondary) | HereAfter farewell notice (secondary) | Gap is the manual process. The teardown's export item covers it. |
| 7 | Time-limited sessions with expiry | Project December (secondary) | AIChief listing | Low confidence. Matches the time-boxed idea in the teardown. |
| 8 | Money-back guarantee | Remento (30 days); StoryWorth (30 days, if no books printed) | Vendor pages via Remento | Pricing trust feature; cheap to offer. |
| 9 | Vendor continuity commitment for families | HereAfter (claimed backup, unverified) | Chinese-language report | Gap for Posthumous: a written continuity and export commitment. Ties to the teardown's survivability point. |
| 10 | On-device processing that limits answers to approved data | 2Wai (claimed) | Decrypt | Vendor claim, not verified. Posthumous' server-side grounding is the alternative. |

Features not recommended from this scan:
- Subscription upsell tied to remembrance: critics say this "profits from grief" (The Week, Decrypt). Conflicts with the teardown's rejection of retention-maximising design.
- Auto-renewing tiers without clear disclosure: the StoryWorth Unlimited $99 vs $199 conflict is an example of a pricing trust problem.

## Gaps and what to verify next
- The primary pricing and FAQ pages for StoryWorth and Remento could not be fetched (StoryWorth returned only the logo). Prices above are secondary.
- HereAfter's homepage fetch failed on TLS. The farewell notice and the email process are secondary-sourced only.
- StoryFile's Terms, Privacy and AI Ethics Policy were not read. These are needed for post-death consent and ownership claims.
- YOV, Tell Me and Project December's own terms were not verified.
- No Reddit or app-store user reviews were retrieved. User complaints are press-sourced.
- 2Wai's consent and family-approval mechanism is described only in one article. Its own site was not fetched.
