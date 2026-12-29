# ADR 0247: Members report concerns; stewards see reports and job metadata

Status: accepted (2026-12-29). Reporting is limited to members by the owner's decision.

## Context

`misuse_reports`, `authority_cases` and `workflow_jobs` existed with no route or screen (B08). Reports could be inserted but never read or closed.

## Decision

- Any active member of a memorial, viewers included, may file a report: a fixed category and an optional note of up to 500 characters. At most 10 open reports per account in 24 hours. There is no public form.
- Owner, subject, executor and trust operator (`read_case`, MFA for operators) list and close reports and see job metadata: type, state, attempts, times and error code. Never payloads or content.
- Freeze and restore call the existing lifecycle service: ABAC, step-up and the trigger (epoch bump, sessions suspended) apply unchanged. Opening a dispute is checked by ABAC (`open_dispute`) without step-up.
- Closing a report needs no step-up (owner decision, 2026-12-29). Each close is audited.
- The cap holds under parallel requests: filing takes a per-account advisory lock before counting.
- Migration 0065 adds member-scoped insert, steward read, and an update limited to the closing fields.

## Consequences

- The safety screen shows freeze state but has no freeze or restore button.
- Notes are visible to stewards and are never logged.
- The screen has not been checked in a browser.
- Migration 0065 must be applied before this code is deployed.
