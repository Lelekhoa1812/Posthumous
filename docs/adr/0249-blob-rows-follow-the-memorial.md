# 0249 File records follow the memorial, and asset columns are granted one by one

## Context

The security review of T340–T343 found two permission gaps older than that work.

- `blobs` has no subject column, so its policies (`0046`, `0049`) checked the workspace only. A steward of one memorial could read, and update, the file records of every memorial in the workspace: object key, hash, size and type, not the bytes.
- `0006` granted `UPDATE` on every table, so `posthumous_app` could rewrite any column of an asset, including its memorial, audience, uploader and original file.

## Decision

Migration `0067`:

- A blob belongs to the memorials of the rows that point at it (asset, upload, derivative, export, snapshot manifest, biometric reference). Stewards read and update it only for those memorials, or with a workspace-wide membership.
- An uploader still reads their own blob, which the insert needs before any row points at it. Listeners still reach only approved originals.
- `posthumous_app` updates only `state`, `failure_code` and `content_sha256` on `assets`. Workers and `security definer` functions are unchanged.
- Policy epochs are bumped.

## Consequences

- A blob nothing points at, uploaded by someone else, is visible only to a workspace-wide member.
- New app code that writes another asset column needs a new grant in a new migration.
- Who may set an asset to `APPROVED` is still decided by the app, not by the database.
- Migration `0067` must be applied before this code is deployed. It is on the Neon test branch only.
