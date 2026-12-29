# ADR 0246: Resumable upload into quarantine

Status: accepted (2026-12-29)

## Context

The upload schemas, tables, multipart helpers and ingest workflow existed with no service, route or screen (B02).

## Decision

- Contributors, stewards and the subject may open an upload (`STORY_ADD_ROLES` plus ABAC `contribute`). Only the account that opened it may list, sign, complete or abort it.
- Parts are 8 MiB (larger only past 10,000 parts), links expire after 24 hours, signed part URLs after 15 minutes.
- Completion joins the parts and hashes the stored object on the server, with no database transaction open. The client's checksum is never accepted. A retry after a failed write hashes the assembled object.
- The checksum and size are written through `app.record_upload_digest` (migration 0064), which only touches the caller's own open upload while its blob is PENDING.
- Completion starts `ingestAsset`, which holds the file at QUARANTINED. Nothing promotes it, scans it, parses it or serves it.

## Consequences

- With no scanner, an uploaded file is stored and then stays quarantined. The screens say so and are not linked from the memorial navigation yet.
- Browser uploads straight to storage (CORS on the bucket) are not verified.
- An upload whose database write fails after the multipart session opens leaves that session to bucket lifecycle rules, which have not been checked.
- Migration 0064 must be applied before this code is deployed.

## Added after review (2026-12-29)

- An upload may name only an active audience of the same memorial.
- One completion runs at a time per upload (`uploads.completing_at`, migration 0066), so parallel requests cannot each read the stored object. The claim lapses after ten minutes.
- There is no limit on unfinished uploads per account (owner decision).
- Migration 0066 must be applied before this code is deployed.
