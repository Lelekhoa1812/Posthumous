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
