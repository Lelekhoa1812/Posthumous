# Memorial, Legacy and Digital-Afterlife AI: Benchmark Notes for Posthumous

Research date: 2026-12-07. Public sources only. Jurisdiction noted per finding. Not legal advice. Items marked UNVERIFIED were not confirmed against a primary source in this pass. Search-result snippets are weaker evidence than fetched pages and are flagged where used.

Coverage limits: the full text of the Cambridge/Philosophy & Technology paper was not retrieved (Springer redirected to an identity page). Replika, Project December, You Only Virtual, Eternos, Storyworth, RUFADAA, Australian law, and Italian/Spanish post-mortem statutes were not researched in depth. These are listed as gaps.

## 1. Capture flows, consent and access after death (HereAfter AI, StoryFile)

### Takeaway
Commercial memorial products rely on the living user's enrolment and recordings, and their public terms say little about post-death access, voice deletion or continuity. StoryFile's terms say deletion on termination is not guaranteed. Neither vendor's public material found here describes an heir-attestation or verification workflow for a deceased user's voice.

### Cited Findings
- HereAfter AI's App Store listing links to a privacy policy and terms hosted on iubenda, and names HereAfter Inc. as developer; it says practices may vary by features used or age. [App Store listing](https://apps.apple.com/app/id1626176069) (search snippet, not fetched).
- Launch coverage says HereAfter's platform turns recorded stories into a custom voice avatar for each user, and that family members can talk to the avatar through the app or smart speakers. [Khaleej Times](https://www.khaleejtimes.com/business/tech/how-ai-changing-the-way-we-grieve) (search snippet, not fetched). Date of this coverage not confirmed.
- A 2021 press release describes voice avatar creation as free. Later third-party listings mention a 14-day free trial. Current pricing UNVERIFIED. Sources: [AccessNewswire](https://www.accessnewswire.com/newsroom/en/publishing-and-media/gain-digital-immortality-with-new-legacy-platform-from-hereafter-ai-preserve-me-673029) (snippet).
- StoryFile Terms of Service (last edited November 2024, per snippet): on termination, StoryFile makes reasonable efforts to keep data retrievable for 30 days, but is not obligated to delete stored data. A separate passage says it will make reasonable efforts, where feasible, to let users download User Content, unless the termination follows a user breach. Neither passage mentions death. [StoryFile Terms](https://www.storyfile.com/legal/terms-of-service) (snippet, not fetched). Some text in the results refers to older "Conversa" and "Authentic Interactions" names, so the wording may be out of date.
- StoryFile Privacy Policy: deletion can be requested through the account dashboard or by emailing security@storyfile.com, subject to retention required by law or for other purposes. [StoryFile Privacy Policy](https://storyfile.com/privacy-policy/) (snippet, not fetched).
- An academic review on post-mortem data management notes that most privacy and AI laws do not apply to data of deceased people. [arXiv 2509.07375](https://arxiv.org/html/2509.07375v2) (snippet, not fetched).

### Inferences
- A vendor that holds a deceased user's voice model with only a 30-day retrieval window on termination has no stated continuity path for heirs. Posthumous should document its own escrow or export position explicitly.
- Public terms for memorial products do not appear to state who may trigger deletion after death. This is a gap Posthumous can close publicly (see section 6).
- Testable feature candidate: export-on-shutdown and a deletion certificate. Verify both exist and are tested.

### Gaps
- HereAfter's current privacy policy text (voice data, training use, retention, post-death access): not fetched. Next step: fetch the iubenda policy.
- StoryFile current terms and whether a family member can trigger deletion: not confirmed.
- Replika, Project December, You Only Virtual, Eternos, Storyworth: not researched in this pass.
- Business-continuity precedent (what happened to user data when a memorial vendor closed or was acquired): not found.

## 2. Platform legacy and memorialisation (Apple, Google, Meta)

### Takeaway
Major platforms all use a pre-nominated contact or inactivity trigger, require a death certificate or equivalent evidence, limit what a legacy contact can see, and apply time limits or deletion. These are the closest existing benchmarks for Posthumous's verification, scope and expiry design.

### Cited Findings
- Apple Legacy Contact requires the access key created by the account holder, plus a death certificate. Documentation varies by country. Apple cannot replace a lost access key. The requester must be over 13 (varies by region). [Apple Support 102678](https://support.apple.com/en-au/102678) (fetched; regional page, Australia locale).
- Apple scope: accessible data includes photos, messages, notes, files and device backups. Not accessible: purchased movies, music, books, subscriptions, and iCloud Keychain data (payment information, passwords and passkeys). [Apple Support 102678](https://support.apple.com/en-au/102678) (fetched).
- Apple time limit: access lasts three years from approval of the first Legacy Contact request. The account is then permanently deleted. If several contacts are named, the others may also make decisions about data, including deletion. [Apple Support 102678](https://support.apple.com/en-au/102678) (fetched).
- Apple request flow: Settings, name, Sign-In & Security, Legacy Contact on device, or the Digital Legacy website with access key and death certificate. Apple emails on receipt and on decision. Approval creates a special Legacy Contact Apple Account, which needs the access key again. [Apple Support 102678](https://support.apple.com/en-au/102678) (fetched).
- Google Inactive Account Manager: users can nominate up to 10 trusted contacts, who are notified only after the inactivity period. Users can share all data or specific types, and can give different data to different people. A phone number is needed to verify that only the trusted contact can download. Users can change or turn off the plan at any time. [Google Account Help 3036546](https://support.google.com/accounts/answer/3036546) (fetched).
- Google without a plan: Google "reserves the right" to delete an account inactive for at least two years. In some cases Google may work with family members or representatives to close a deceased user's account or provide content from it. Deleting affects all linked products, and the Gmail username cannot be reused. [Google Account Help 3036546](https://support.google.com/accounts/answer/3036546) (fetched).
- Google inactivity trigger options (reported as 3 to 18 months) were NOT confirmed in the fetched text. UNVERIFIED.
- Meta legacy contacts can: manage a memorialised account, pin a post, respond to new friend requests, change profile and cover photos, download shared content if enabled, and delete the account. They cannot log in, remove or edit past posts, read messages, or remove friends. [Facebook Help 1506822589577997](https://www.facebook.com/help/1506822589577997) (fetched).
- Meta: a user can choose "Delete after death", which deletes the account immediately and completely. Accounts with no legacy contact cannot be changed once memorialised. [Facebook Help 1506822589577997](https://www.facebook.com/help/1506822589577997) (fetched).
- Meta verification rules: the fetched page does not state death-certificate requirements. It says only that "anyone within the proper documents" can request memorialisation. UNVERIFIED. The removal-request help article was not fetched.

### Inferences
- Common pattern across Apple, Google and Meta: pre-nomination by the living person, a separate access key or verification step, read scope split by data type, and a deletion or expiry endpoint. Posthumous's dead-man switch and heir process should map to these four elements.
- Apple's fixed 3-year window after first approval is a concrete, testable expiry rule. Posthumous could adopt a documented, finite access window and state it in the UI.
- Meta's exclusion of message reading is a useful default for private conversation data. Posthumous's rule that subject content is never exposed to heirs by default would be consistent with this pattern.
- Testable features: (a) per-data-type scope for the nominated contact; (b) explicit expiry date shown to the heir; (c) a "delete after death" option at setup; (d) a notification to the living user's trusted contact before any post-death action.

### Gaps
- Google inactivity period range: needs the Inactive Account Manager setup page.
- Meta death-certificate and removal-request verification: needs the removal help article.
- Apple regional variation: only the Australian locale was fetched.

## 3. Regulation and ethics

### Takeaway
The EU AI Act's Article 50 requires machine-readable marking of synthetic audio by providers and disclosure of deepfake audio by deployers. GDPR excludes deceased persons from its scope but lets Member States legislate. France has a specific post-mortem directive regime. Tennessee's ELVIS Act covers voice likeness in the US. The Cambridge paper frames the risks and calls for design safeguards, but the full text was not retrieved.

### Cited Findings
- Cambridge paper: Hollanek and Nowaczyk-Basińska, "Griefbots, Deadbots, Postmortem Avatars: on Responsible Applications of Generative AI in the Digital Afterlife Industry", Philosophy & Technology 37:63 (2024). Per press coverage, it presents three speculative design scenarios, warns of psychological harm, and argues a full ban is unrealistic, so it recommends consent from the person being recreated and protection of the rights of interactors. [Cambridge news](https://www.cam.ac.uk/research/news/call-for-safeguards-to-prevent-unwanted-hauntings-by-ai-chatbots-of-dead-loved-ones) and [ScienceDaily](https://sciencedaily.com/releases/2024/05/240508201408.htm) (search snippets). Full paper: [Springer 10.1007/s13347-024-00744-w](https://link.springer.com/content/pdf/10.1007/s13347-024-00744-w.pdf) (not fetched; redirected to identity page). Specific safeguards list: UNVERIFIED.
- EU AI Act Art. 50(2), providers: synthetic audio, image, video or text outputs must be marked in a machine-readable format and detectable as artificially generated, as far as technically feasible. Exemption for assistive standard editing. [AI Act Service Desk, Art. 50](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-50) (fetched). Note the page says it refers to the consolidated text "as at 27 July 2026" and the Digital Omnibus amendments.
- EU AI Act Art. 50(4), deployers: deepfake image, audio or video must be disclosed as artificially generated or manipulated. Audio is expressly included. Artistic, creative, satirical or fictional works get a reduced duty: disclosure of the existence of the content in a way that does not hamper enjoyment. [AI Act Service Desk, Art. 50](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-50) (fetched).
- Application date conflict: law firm commentary says Art. 50 has applied since 2 August 2026 ([Orrick](https://www.orrick.com/en/Insights/2026/08/EU-AI-Act-Transparency-OBLIGATIONS-for-AI-Generated-Content-Article-50), snippet). The AI Act Service Desk page gives no date. Commentary also conflicts on whether Commission Article 50 guidelines are final or draft. Both points UNVERIFIED against the Official Journal and Commission pages.
- Article 50 Service Desk page: paragraph 7 (as amended by the Digital Omnibus) refers to codes of practice on marking and labelling, not to guidelines. [AI Act Service Desk](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-50) (fetched).
- GDPR Recital 27 excludes deceased persons' data but lets Member States make rules on it. [Search snippet, EU GDPR text not fetched]. Source for this claim: [digital-strategy / service-public results, snippet only].
- France: the Data Protection Act (Article 85) lets a person set post-mortem directives on their data. Without instructions, a Conseil d'État decision (as summarised by Service-Public) lets heirs exercise these rights where needed to settle the estate. [service-public.gouv.fr](https://www.service-public.gouv.fr/particuliers/actualites/A19081?lang=en) (snippet); [CNIL 10th IP report, "Our Data After Us"](https://linc.cnil.fr/en/10th-ip-report-our-data-after-us) (snippet).
- Italy and Spain: a 2025 arXiv paper says protection operates implicitly, limited to the lifespan of actors such as heirs. No statutory detail was retrieved. Italian Codice Privacy art. 2-terdecies and Spanish LOPDGDD art. 3 are the next places to check. UNVERIFIED. [arXiv 2608.16905](https://arxiv.org/pdf/2608.16905) (snippet).
- Tennessee ELVIS Act (signed 21 March 2024, effective 1 July 2024): adds "voice" to the Personal Rights Protection Act's protected name and likeness, and defines voice as an identifiable sound, actual or simulated. Liability extends beyond advertising, and commentary says it reaches AI developers and platforms. Commercial-use limits apply to end users. [Tennessee Governor press release](https://www.tn.gov/governor/news/2024/3/21/photos--gov--lee-signs-elvis-act-into-law.html) and [Holland & Knight](https://www.hklaw.com/en/insights/publications/2024/04/first-of-its-kind-ai-law-addresses-deep-fakes-and-voice-clones) (snippets). Statutory text not fetched. Note that publicity rights are the living person's or their estate's right in many states, which bears on heir-attestation design; this has not been checked against the statute.
- Provenance: vendor practice is to pair C2PA Content Credentials with an in-waveform watermark, because metadata is often stripped by transcoding and live-stream audio cannot carry Content Credentials. Mistral and OpenAI describe this; Respeecher signs voice-cloned audio with C2PA. [AWS M&E blog](https://aws.amazon.com/blogs/media/building-audio-provenance-for-ai-generated-content-at-the-source-with-aws/), [Mistral docs](https://docs.mistral.ai/studio/governance/content-marking), [Content Authenticity Initiative, Respeecher](https://contentauthenticity.org/blog/community-story-respeecher) (snippets; vendor self-reports). An arXiv paper argues manifest and watermark are technically independent, so a file can carry a valid manifest and a conflicting watermark. [arXiv 2602.18681](https://www.arxiv.org/pdf/2602.18681) (snippet).

### Inferences
- Article 50(2) and 50(4) map to two Posthumous controls: machine-readable marking by the system (provider duty), and an on-playback AI label (deployer duty). The AI label already required by ADR 0007 aligns with 50(4); the metadata-plus-watermark pairing aligns with 50(2). Both should be verified against the official text, not commentary.
- The artistic-work carve-out should not be relied on for memorial voice playback, which is interactive, not an evidently artistic work. This is an inference, not legal advice.
- Post-mortem regimes differ by state. Posthumous's heir attestation should be designed to meet the strictest of the jurisdictions where it operates (France as a starting point), with jurisdiction recorded per subject.
- Testable features: store jurisdiction of the deceased and of the heir; check watermark and manifest on each synthesised audio file; test that the watermark survives transcoding used in the product.

### Gaps
- RUFADAA (US uniform act on fiduciary access to digital assets) and state post-mortem publicity statutes: not researched.
- Australian law (Privacy Act treatment of deceased persons, state publicity and deepfake laws): not researched.
- Full Cambridge paper text and its specific safeguard list: not retrieved.
- Italy and Spain statutory text: not retrieved.
- Current status of the EU Art. 50 Commission guidelines and the application date: conflicting.

## 4. User-experience harms and recommended safeguards

### Takeaway
Evidence on griefbot harms is thin and mixed. Early studies suggest transitional benefit for some users. Authors warn of dependence, prolonged grief and unwanted "hauntings", and recommend transitory use, consent, and design safeguards. No controlled study on prolonged grief disorder outcomes was found.

### Cited Findings
- Small observational study (Kent, CHI 2023): ten mourners using chatbots to cope. Most used it as a transitional stage, and the authors say more studies are needed to show the technology does no harm. [Kent repository](https://kar.kent.ac.uk/id/document/3358107) (snippet; coverage summary, not verified in full text).
- Background figure: approximately 10 percent of bereaved people develop Prolonged Grief Disorder. Source: search background material, UNVERIFIED as to primary source.
- A 2024 Ethics and Information Technology paper argues deathbots are unlikely to give substantial comfort as they currently exist, and proposes transitory use rather than a grief-alleviation tool, aiming to mitigate emotional dependency. [Springer 10.1007/S10676-024-09744-Y](https://link.springer.com/10.1007/s10676-024-09744-y) (snippet).
- JMIR 2026 news piece: some worry about an uptick in PGD if griefbot use compromises coping; research is limited and mixed. [JMIR 2026](https://www.jmir.org/2026/1/e111086/PDF) (snippet).
- Frontiers in Digital Health 2026, qualitative study: prolonged interaction with a "virtual deceased" may blur the line between reality and the virtual. It explores public perception and did not measure PGD. [Frontiers](https://www.frontiersin.org/journals/digital-health/articles/10.3389/fdgth.2026.1852514/full) (snippet).
- Undark (2024) opinion: griefbots lack evidence of benefit. [Undark](https://undark.org/2024/04/04/opinion-griefbots-lack-evidence/) (snippet).
- Cambridge paper (press coverage) names psychological harm, unwanted "hauntings", and the case for design safety protocols. [Cambridge news](https://www.cam.ac.uk/research/news/call-for-safeguards-to-prevent-unwanted-hauntings-by-ai-chatbots-of-dead-loved-ones) (snippet).

### Inferences
- The safeguards most consistently recommended across these sources are: explicit opt-in by the person before death, disclosure that the system is synthetic, limits on duration or frequency of use (transitory design), and protection of people who interact with the bot. Cool-off, exit ramps and crisis signposting are common proposals in this literature, but were not confirmed in a primary source here.
- Testable features: (a) pre-death opt-in captured and versioned; (b) AI disclosure on every session; (c) session-time or frequency nudges and a documented cool-off; (d) an exit route to human support; (e) a usage-monitoring metric for dependence reviewed against a threshold, without logging subject content (consistent with AGENTS.md invariant 7).

### Gaps
- No controlled study on dependence or PGD outcomes was found. The evidence base is small and observational.
- Specific cool-off or exit-ramp recommendations from the Cambridge paper: not confirmed in full text.
- Replika and other companion-app harm literature: not researched.

## 5. Shutdown, escrow and business continuity

### Takeaway
No vendor found in this pass publicly commits to exporting a memorial voice or avatar to heirs if the company closes. Platform examples show the usual pattern is an export window and then permanent deletion.

### Cited Findings
- StoryFile: 30-day retrieval window after termination, with no obligation to delete. [StoryFile Terms](https://www.storyfile.com/legal/terms-of-service) (snippet).
- Apple: after three years the legacy account is permanently deleted, so the heir must download content first. [Apple Support 102678](https://support.apple.com/en-au/102678) (fetched).
- Google: inactive accounts may be deleted after two years if no plan is set up. [Google Account Help 3036546](https://support.google.com/accounts/answer/3036546) (fetched).

### Inferences
- Posthumous could publish a shutdown policy: notice period, export format for the subject's content and voice model, heir access window, and final deletion. The Apple and Google patterns provide precedent.

### Gaps
- No vendor shutdown case study was found. Escrow arrangements were not found in public sources.

## 6. Candidate controls for Posthumous (synthesis)

These are inferences from sections 1 to 5, to be checked against the Posthumous spec (research/BUILD.md) and ADRs before adoption.

- Dead-man switch with a configurable inactivity trigger and a notification to the living user before any post-death action (Google pattern).
- Verification workflow for heirs: access key or pre-nominated contact, plus death certificate, with per-jurisdiction documentation rules (Apple pattern). Record jurisdiction of the deceased and heir.
- Per-data-type scope for each heir, with subject content and private conversations excluded by default (Meta and Apple pattern).
- Fixed, displayed access window after first approval, then deletion (Apple three-year pattern).
- Pre-death opt-in and "delete after death" option, versioned and auditable.
- Export on shutdown and on request: content, voice model metadata, and a deletion certificate.
- Heir dispute process with a freeze state, so no synthetic playback occurs while disputed.
- Provenance: C2PA manifest plus in-audio watermark on every synthesised audio file; verify survival through transcoding; AI label on every playback (aligns with Art. 50(2) and (4) and ADR 0007).
- Synthetic avatar kept off (ADR 0005), consistent with the caution in the Cambridge paper.
- Wellbeing controls: session frequency and duration nudges, cool-off, human-support exit route, and a dependence metric that stores no content.

### Gaps
- The above is not validated against Posthumous's own spec. Legal points need review by counsel before any compliance claim.

## Sources Consulted (fetched or snippet, as noted above)
- https://support.apple.com/en-au/102678 (fetched)
- https://support.google.com/accounts/answer/3036546 (fetched)
- https://www.facebook.com/help/1506822589577997 (fetched)
- https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-50 (fetched)
- https://www.storyfile.com/legal/terms-of-service (snippet)
- https://storyfile.com/privacy-policy/ (snippet)
- https://apps.apple.com/app/id1626176069 (snippet)
- https://www.cam.ac.uk/research/news/call-for-safeguards-to-prevent-unwanted-hauntings-by-ai-chatbots-of-dead-loved-ones (snippet)
- https://link.springer.com/content/pdf/10.1007/s13347-024-00744-w.pdf (not fetched, redirected)
- https://www.tn.gov/governor/news/2024/3/21/photos--gov--lee-signs-elvis-act-into-law.html (snippet)
- https://www.service-public.gouv.fr/particuliers/actualites/A19081?lang=en (snippet)
- https://linc.cnil.fr/en/10th-ip-report-our-data-after-us (snippet)
- https://contentauthenticity.org/blog/community-story-respeecher (snippet)
- https://docs.mistral.ai/studio/governance/content-marking (snippet)
- https://aws.amazon.com/blogs/media/building-audio-provenance-for-ai-generated-content-at-the-source-with-aws/ (snippet)
- https://undark.org/2024/04/04/opinion-griefbots-lack-evidence/ (snippet)
- https://www.frontiersin.org/journals/digital-health/articles/10.3389/fdgth.2026.1852514/full (snippet)
- https://www.jmir.org/2026/1/e111086/PDF (snippet)
