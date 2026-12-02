# ADR 0009: Public-record test memorials

Status: accepted (owner direction, 2026-12-01)

## Context

The fictional fixture subject tests the grounding logic. It cannot test real speech, a real life story told in the first person, or a real voice from an old recording. The owner asked for tests on public figures, so that the owner can judge the voice, memory and answer quality by hand.

BUILD.md §12 says: "No public real-person cloning test corpus without authorization." This ADR records that authorisation and its limits. It is a deviation from §12.

The owner first asked for living or deceased people, celebrities included (AskQuestion `subjects_en`, `subjects_vi`). Living people were declined:

- A living person has not consented.
- Voice providers require consent from the speaker.
- Publicity and personality rights protect living people in most places.

The owner chose the Vercel Preview deployment on the Neon `test` branch as the test site (`test_site: preview`) and manual deletion of clones (`clone_life: manual`).

## Decision

1. **Deceased only.** A primary source must confirm the death, for example a NASA or court statement.
2. **Public-domain or free-licence sources only.** Accepted bases:
   - a US federal government work (17 U.S.C. §105);
   - an explicit CC0 or public-domain mark from the publishing institution.
   The suite manifest records the source URL, the retrieval date, the SHA-256 and the licence basis.
3. **Excluded people:** political leaders, religious figures, anyone whose estate has objected, and Vietnamese subjects until one meets the rights bar. No such Vietnamese subject was found in the 2026-12-01 research.
4. **First subject: Frank Borman** (died 7 November 2023).
   - Memory: the NASA Johnson Space Center oral history transcript of 13 April 1999, a federal work.
   - Voice: the matching archive.org recording, tagged CC0 and uploaded by a NASA account.
   - Research: `research_notes/test-subjects/candidates.md`.
5. **Isolation.**
   - The data lives only on the Neon `test` branch and is served only by the Preview deployment.
   - The subject row has `is_fixture = true`.
   - Its workspace has no real users.
   - The UI must label the memorial as a test memorial built from public records.
6. **Voice clones.**
   - Labels start with `bench-` or `pr-test-`.
   - Provider ids are recorded in `research_notes/voice-bench/clones.json`. No keys are recorded.
   - Clones stay until the owner asks for deletion.
   - Every playback carries the AI label, as for any memorial (ADR 0007).
7. **Provider safeguards win.** If a provider refuses a clone or asks for verification, the test stops for that provider. No workaround.
8. **Exit.** Before any public or commercial use, either delete the subject's data and clones, or get the estate's written consent and legal advice.

## Consequences

- Residual risk R-11: provider terms and post-mortem publicity rights for a deceased public figure. The test is private and non-commercial, and the source audio is public domain. The owner accepts this risk.
- The Preview deployment shares Redis, object storage and MongoDB with production (BUILD_STATE V1).
  - Test objects must use the `test/` key prefix, so the bucket lifecycle expires them.
  - Test audio needed for longer than the lifecycle period must be re-derived from the public source. It must not be copied to a permanent prefix.
- Band-limited archive audio (about 8 kHz of useful band) is the normal case for deceased people. The voice benchmark must report results on such audio and must not hide them behind studio-quality samples.

## Amendment 1 (owner decision, 2 December 2026): Vietnamese test subjects

### Context

Two more research passes on 2 December 2026 found no deceased Vietnamese-speaking public figure who meets the bar in Decision 2. The passes covered US federal sources, VOA, the Library of Congress, NARA, Wikimedia Commons and archive.org with explicit licences. Evidence: `reports/Vietnamese subjects and voice cloning.md` and `research_notes/Vietnamese subjects and voice cloning/`. Living celebrities stay excluded: provider terms require the speaker's consent (Decision 7), and the owner declined living people on 1 December.

The owner asked for extensive Vietnamese testing of voice, memory and speaking style (AskUserQuestion `VI subject`, 2 December 2026).

### Decision

1. **Consented test speaker.** A living adult who speaks Vietnamese and signs the consent note in `docs/ops/vietnamese-test-speaker-kit.md` may serve as a test memorial. This replaces the deceased-only rule for that person alone.
   - Consent is recorded in writing before any upload. It names the providers, the purpose (private, non-commercial quality testing), where the data lives, and the right to withdraw.
   - On withdrawal, the speaker's clones are deleted at the provider and their data is deleted from the test branch and storage within 7 days.
   - Their stories and audio never enter git. Local files live under `packages/evaluation/fixtures/consented/`, which is gitignored. Database rows live only on the Neon `test` branch, and objects only under the `test/` prefix.
   - Third parties named in their stories appear under pseudonyms unless those people also consent.
   - `docs/quality/definition-of-done.md` Rule 6 ("no real family data") is satisfied by this consent. The data is test data given for testing, not family data from a real memorial.
2. **Benchmark-only corpora.** Anonymous Vietnamese speech from research corpora may be used to measure clone similarity and tone error across many speakers, Northern and Southern. Each corpus's licence is recorded in the bench manifest, and the terms must allow private non-commercial research. Corpus speakers are never shown as memorials, named, or given a memory.
3. **Continued public-record search.** A deceased VOA Vietnamese Service staff member, speaking in a VOA-produced programme, qualifies under Decision 2 (a federal work). Guest speech does not.
4. **Providers.** MiniMax is added as a second clone and TTS provider for a head-to-head bench, under the same rules as Fish: labels `pr-test-` or `bench-`, ids recorded in `research_notes/voice-bench/clones.json`, AI label on every playback.
5. **Budget.** Every provider account is on its free tier. Credit-consuming batches (clone builds, TTS probe runs) are estimated and confirmed with the owner before they run.
