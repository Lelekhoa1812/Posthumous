# ADR 0248: Read-only persona studio and executor console

Status: accepted (2026-12-29).

## Context

BUILD.md §9 lists a persona studio and an executor console. Neither had a screen (L, U1).

## Decision

- Both screens are for owner, subject and executor. Others get a 404, and the services repeat the role and `read_case` checks.
- The persona studio shows versions, evidence counts, signature phrases, fidelity and why a draft is not publishable: not a draft, no style evidence, or fidelity `NONE`/`LOW`. How much evidence is enough stays with the profile's idiolect fidelity; there is no second minimum.
- The studio cannot publish. Approval was added on 2026-12-30 with all three gates it was waiting for: the ABAC action `approve_persona` (heir steward, subject or executor; never a living subject's executor, a frozen or a deletion-pending memorial), a fresh step-up, and an eligibility check that includes whether the evidence behind the draft is still approved and unchanged.
- The executor console shows freeze state, authority cases, disputes and grants. It never returns grantee account ids or dispute reasons.
- A freeze or restore button appears only when the policy would allow the action. Today the subject or a trust operator may freeze, and only a trust operator may restore. The route repeats the check with step-up.

## Consequences

- Relationship profiles, coverage and the original-versus-generated comparison were added with ADR 0251. BUILD.md's pronunciation test is not built.
- Nothing activates a memorial, changes a grant or expands consent from these screens.
