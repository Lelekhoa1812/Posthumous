# Legal requirements checklist: memorial conversation product with optional cloned voice

**Working checklist for review by a qualified lawyer. This is not legal advice.** It records what the law appears to require, whether it reaches this product, and what the design currently does. Counsel must confirm each conclusion in the relevant jurisdiction.

- Checked: 3 December 2026. English and Vietnamese users; EU, Vietnam, Australia and US exposure.
- Status: **Meets** (context files show the control), **Gap** (applies, and no control or a contrary one is shown), **Unclear** (applicability or design cannot be judged from the context files).
- **Unverified** marks items where the primary text could not be retrieved. Several official sites returned empty pages or HTTP 403 during checking.

## 1. Product facts used

- Answers come only from approved records, with citations. Voice speaks only verified answer text or fixed preview sentences; there is no arbitrary-text voice endpoint (ADR 0007 r.5; ADR 0011 s.2).
- Synthetic audio carries metadata only (HTTP headers, WAV LIST/INFO, ID3). No audio watermark (ADR 0007, provenance amendment, 3 Dec 2026).
- Every playback shows a visible "AI voice" label. Session-start chatbot disclosure is listed as required but not confirmed as built (research notes G2).
- A deceased person's voice is activated after heir attestation. The attestation records a claim and does not verify authority.
- Activation requires a clean cut, tone checks and a subject-match test (ADR 0011 s.5). Adults only; verification method not stated.
- Revocation is designed to delete the voice at the provider. Vendor deletion confirmations are not on file (G1). Export exists; deletion is planned; no retention period is defined (G16).
- Overseas speech and language processors handle voice samples and records. Their locations and transfer terms are not recorded.

## 2. European Union

| # | Instrument and link | What it requires | Applies here, and why | Status | What closes the gap |
|---|---|---|---|---|---|
| EU-1 | AI Act Art. 50(1) [EUR-Lex, Reg. 2024/1689](https://eur-lex.europa.eu/eli/reg/2024/1689/oj/eng) (text checked via a non-official mirror) | AI that interacts directly with people must disclose it is AI, unless obvious. | Yes. Applies from 2 Aug 2026 ([Commission FAQ](https://digital-strategy.ec.europa.eu/en/faqs/transparency-obligations-under-article-50-ai-act)). | Unclear | Build and test a session-start disclosure, logged server-side. |
| EU-2 | AI Act Art. 50(2) (same) | Synthetic audio, image, video or text must be marked machine-readable and detectable; marking must be effective, robust and reliable as far as technically feasible. | Yes. Metadata alone is weak and is lost on re-encoding. The grace period to 2 Dec 2026 covers only systems placed on the market before 2 Aug 2026 ([Commission FAQ](https://digital-strategy.ec.europa.eu/en/faqs/transparency-obligations-under-article-50-ai-act)). Launch date is not in the context files. | **Gap** | Add a robust second layer (for example an audio watermark) and a detection route. Test survival through the download path and re-encoding. |
| EU-3 | AI Act Art. 50(4) (same) | Deployers must disclose deepfakes; creative works may be labelled without hampering display. | Unclear whether a private family conversation is "deployment". Shared audio likely applies. | Unclear (visible label exists) | Counsel to confirm the deployer position. Keep the visible label. |
| EU-4 | Code of Practice on transparency of AI-generated content [Commission page](https://digital-strategy.ec.europa.eu/en/policies/code-practice-ai-generated-content) | Voluntary measures for marking, detection and deepfake labelling. | **Status at 3 Dec 2026:** final version published at the 10 June 2026 closing plenary; adherence voluntary. The Commission says it is an adequate voluntary tool. A formal implementing act is **unverified**. | Gap unless the product maps each measure | Sign, or map each measure to a product control and record the mapping. |
| EU-5 | Digital Omnibus on AI, reported as Reg. (EU) 2026/1744 [EUR-Lex index](https://eur-lex.europa.eu/eli/reg/2026/1744/oj) | Reported to change AI Act timelines, including Art. 50(2). | **Unverified.** Text returned empty. Secondary summaries say published 24 July 2026, in force 27 July 2026. | Unclear | Counsel to confirm dates from the Official Journal. |
| EU-6 | GDPR Recital 27 and Art. 4(1) [EUR-Lex, Reg. 2016/679](https://eur-lex.europa.eu/eli/reg/2016/679/oj) | Does not apply to deceased persons' data; Member States may set rules. | Applies to living users and contributors. Recital wording **unverified** against EUR-Lex (national regulator summary used). | Unclear | Map each data flow to living or deceased subjects. |
| EU-7 | GDPR Arts. 6, 7, 9, 13, 17, 20, 35 (same) | Lawful basis, consent, special-category data, notice, erasure, portability, DPIA. | Applies to living users. Speaker-similarity and voice samples may be biometric; **unverified** for this product. | **Gap** | DPIA covering voice; lawful basis per purpose; erasure and portability for living users. |

## 3. France and Italy: national rules for deceased persons' data

| # | Instrument and link | What it requires | Applies here, and why | Status | What closes the gap |
|---|---|---|---|---|---|
| FR-1 | Loi n° 78-17, Art. 85 [Légifrance (2021 version)](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000039280582/2021-02-13) | A person may leave general or specific directives on keeping, deleting or disclosing data; heirs have limited rights absent directives. | Applies to French users. Current version **unverified** (several versions exist). A CNIL article says the general-directive mechanism was not operational because decrees were unpublished. | **Gap** (no directive capture) | Capture post-mortem directives while alive, with a deletion path. Counsel to confirm decree status. |
| IT-1 | Codice privacy Art. 2-terdecies [Gazzetta Ufficiale](https://www.gazzettaufficiale.it/atto/serie_generale/caricaArticolo?art.progressivo=0&art.idArticolo=2&art.versione=1&art.codiceRedazionale=003G0218&art.dataPubblicazioneGazzetta=2003-07-29&art.idGruppo=3&art.idSottoArticolo1=10&art.idSottoArticolo=13&art.flagTipoArticolo=0) | Family or interested persons may exercise GDPR rights for a deceased person unless the person prohibited it in writing while alive. | Applies to Italian users. Heir attestation does not cover a written prohibition. | **Gap** | Let the person record a written prohibition or limit while alive; check it on every access and activation. |

## 4. Vietnam

| # | Instrument and link | What it requires | Applies here, and why | Status | What closes the gap |
|---|---|---|---|---|---|
| VN-1 | Law on AI No. 134/2025/QH15, Arts. 11(2), 11(4), 34 [English translation (non-official)](https://english.luatvietnam.vn/law-no-134-2025-qh15-dated-december-10-2025-of-the-national-assembly-on-artificial-intelligence-422299-doc1.html) | Providers mark AI audio machine-readably as the Government prescribes. Deployers visibly label AI content simulating a real person's voice. Effective 1 March 2026. | Applies to a cloned voice. The visible label meets Art. 11(4). Art. 11(2) form depends on the decree (VN-2). Scope for foreign operators **unverified**. | Meets (labelling); Unclear (marking) | Map metadata to the decree's form. Counsel to confirm scope. |
| VN-2 | Implementing decree reported as Decree 142/2026/NĐ-CP, effective 1 May 2026 | Sets labelling and notice forms. | **Unverified**; secondary summaries only. Reported to require visible labels with no grace period. | Unclear | Obtain the official text and check the marking form. |
| VN-3 | PDPL No. 91/2025/QH15, Arts. 9, 10 [English translation (non-official)](https://english.luatvietnam.vn/dan-su/law-on-personal-data-protection-law-no-91-2025-qh15-405135-d1.html); [official gazette PDF](https://congbaocdn.chinhphu.vn/CongBaoCP/VanBan/2025/6/45578/57730-1-2025971-97291-2025-qh15.pdf) | Consent must be voluntary and informed; subject may withdraw in writing; withdrawal does not reach earlier processing. | Applies to living users and contributors. Withdrawal must also reach processors. Sensitive-data list (Art. 2(3)) and limited-capacity rules (Art. 24) relevant to voice and stories; list **unverified**. | Unclear | Written withdrawal route with stated effect per processing step. Counsel to confirm sensitive-data scope. |
| VN-4 | PDPL Arts. 20, 22 (same translation) | Cross-border transfers need an impact dossier filed with the authority within 60 days of first transfer. | **Applies.** Overseas processors receive voice and records. No transfer assessment in the context files. | **Gap** | File the dossier per overseas processor; keep a transfer register. |
| VN-5 | PDPL on deceased persons | The English translation contains no deceased-person provision. | Status **unverified** against the Vietnamese text. | Unclear | Counsel to confirm coverage and heir consent requirements. |

## 5. Australia

| # | Instrument and link | What it requires | Applies here, and why | Status | What closes the gap |
|---|---|---|---|---|---|
| AU-1 | Privacy Act 1988 s. 6(1) "individual" [Federal Register](https://www.legislation.gov.au/C2004A03712/latest/text); [OAIC Chapter B](https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-privacy-principles-guidelines/chapter-b-key-concepts) | Protects natural persons; OAIC says deceased persons are not covered. Exact s. 6(1) wording **not retrieved**. | Deceased subjects mostly outside the Act. Living users and contributors inside it. | Unclear (deceased); Gap (living users, if no APP process) | Map APP duties for living users; set a policy for deceased subjects' records. |
| AU-2 | Privacy Act tranche 2 exposure draft (reported 31 Aug 2026) | Reported: "fair and reasonable" test; 72-hour breach notice. | **Unverified** (secondary summary only). No deceased-person position found. | Unclear | Counsel to check the bill when tabled. |
| AU-3 | Government guidance "Being clear about AI generated content" [industry.gov.au](https://www.industry.gov.au/publications/being-clear-about-ai-generated-content) | Voluntary guidance on labels, watermarks and metadata. No federal mandate found (unverified in full). | Not a duty; the product's labels and metadata match it. | Meets (voluntary) | Recheck if federal law changes. |

## 6. United States

| # | Instrument and link | What it requires | Applies here, and why | Status | What closes the gap |
|---|---|---|---|---|---|
| US-1 | Cal. Civ. Code s. 3344.1 as amended by AB 1836 [bill text (blocked)](https://leginfo.legislature.ca.gov/faces/billTextClient.xhtml?bill_id=202320240AB1836); [Governor's release](https://www.gov.ca.gov/2024/09/17/governor-newsom-signs-bills-to-protect-digital-likeness-of-performers/) | Bars commercial use of a deceased performer's digital replica in covered works without estate consent. 70-year term and 1 Jan 2025 date **unverified** against bill text. | Applies only to commercial use or covered works. Private family use not obviously covered. | Unclear | Commercial-use analysis; estate consent records if any use is planned. |
| US-2 | N.Y. Civ. Rights Law s. 50-f as amended by S.8391 (signed 11 Dec 2025, ch. 616, immediate effect) [NY Senate](https://www.nysenate.gov/legislation/bills/2025/S8391) | Liability for using a deceased performer's digital replica in audiovisual works, sound recordings or live performances without prior consent. | Applies only if audio falls in those categories or is used commercially. Subdivision-four scope **unverified**. | Unclear | Counsel to confirm scope; keep heir consent records. |
| US-3 | Tennessee ELVIS Act, Public Chapter 588 (2024), effective 1 July 2024 [chapter list](https://capitol.tn.gov/Archives/Joint/publications/PublicChapters/2024/PublicChapters_202407.pdf) | Adds voice to the personal rights statute. Section numbers and post-mortem reach **unverified**. | Applies to unauthorised use of a Tennessee person's voice. | Unclear | Counsel to confirm post-mortem reach. |
| US-4 | NO FAKES Act (S.1367 / H.R.2794) [congress.gov](https://www.congress.gov/bill/119th-congress/senate-bill/1367) | Would create a federal digital-replica right and preempt most state laws. | **Not law** as verified. Later bills with conflicting status; current status **unverified**. | Unclear (not in force) | Monitor before any US launch. |

## 7. Cross-cutting controls

| # | Topic | What is required | Status | What closes the gap |
|---|---|---|---|---|
| X-1 | Vendor permission | Written vendor confirmation that deceased-person cloning is permitted. Reviewed terms were silent or required prior approval. | **Gap** | Obtain written answers before production. |
| X-2 | Vendor deletion | Written deletion confirmation from each voice provider. | **Gap** | Deletion certificate per clone, stored. |
| X-3 | Retention | Documented retention period for deceased persons' data. No statute found. | **Gap** | Owner-approved policy with review trigger on estate request. |
| X-4 | Deletion and export | Deletion of records, samples and clones; portable export. | Export built and tested on the test database, not yet released (as of 3 Dec 2026); deletion **gap** (planned) | Build and test deletion, including backups and processor copies. |
| X-5 | Adults only | Age gate with stated verification method. | Unclear | Choose and record a method; test it. |
| X-6 | Closure and crisis routing | Closure flow for vulnerable users. | Unclear | Document and test. |
| X-7 | Abuse surface | No arbitrary-text speech endpoint; rate limits. | Meets (design) | Route inventory test in CI (G17). |
| X-8 | Breach notice | Notice to regulators and people per each jurisdiction (GDPR 72 hours; Vietnam and Australia per their rules). | Unclear | Incident plan covering each jurisdiction. |

## 8. Five most important gaps

1. **EU synthetic audio marking.** Metadata is the only marking and is not robust. Art. 50(2) applies from 2 Aug 2026; the 2 Dec 2026 grace covers only older systems. Close with a robust second layer and a detection route.
2. **Deceased persons' consent and vendor permission.** Heir attestation is a claim, not verified authority; no vendor has confirmed in writing; Italy honours a written prohibition made while alive. Close with written vendor confirmations, capture of the person's own consent or prohibition, and counsel review of the attestation standard.
3. **Vietnam cross-border transfer.** Overseas processors handle voice and records; PDPL Art. 20 needs an impact dossier within 60 days of first transfer. Close by filing it and keeping a transfer register.
4. **Deletion, retention and vendor deletion.** Deletion is planned, not built; no retention period; no vendor deletion confirmations. Close with a tested deletion flow, a set retention period and written provider certificates.
5. **Living users and contributors.** No DPIA, lawful-basis record or erasure flow for living users; voice may be biometric. Close with a voice DPIA, lawful basis per purpose, and access and erasure processes.

## 9. Questions for counsel

- Is a private family conversation "deployment" under Art. 50(4)?
- Does Vietnam's AI Law reach foreign operators, and what marking form does Decree 142/2026 require?
- Does PDPL cover deceased persons' data, and is heir consent enough?
- Would any planned use bring California, New York or Tennessee rules into play?

## 10. Source access notes

Blocked or empty during checking: EUR-Lex full text (AI Act, GDPR, Reg. 2026/1744), Vietnamese official texts, current Légifrance text, Federal Register s. 6, California bill text, Tennessee chapter text, congress.gov action history. Items relying on those are marked **unverified**.
