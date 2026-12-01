# Agent rules for Posthumous

- Spec: `research/BUILD.md`. Deviations live in `docs/adr/`. Progress lives in `BUILD_STATE.md`; update it with every verified task.
- Explore with graphify first (`graphify query "<question>"`, `graphify path`, `graphify explain`); run `graphify update .` after code changes.
- Next.js 16 has breaking changes. Read `apps/web/node_modules/next/dist/docs/` before writing app code.

## Invariants

1. Request code never uses the owner connection. Use `withActor` (viewer/user) or `withJob` (durable job). `withOwner` is for migrations, seeds and operator scripts.
2. Schema changes are new migration files. Never edit an applied migration; the runner rejects checksum changes.
3. Every security-relevant change bumps `policy_epoch` in the same transaction (`app.bump_policy_epoch`).
4. Every displayed autobiographical claim cites approved evidence the viewer may see. Unknown history stays unknown.
5. Model calls go through `@posthumous/router`, have no tools, and validate output against a schema.
6. Synthetic avatar stays off (ADR 0005). Synthetic voice follows ADR 0007: terms confirmation recorded, AI label on every playback, no arbitrary-text endpoint. Enforce flags server-side.
7. No subject content, prompts, transcripts or keys in logs, Mongo telemetry or Redis.
8. Mocks are allowed in tests only and must be named as such. Production code rejects mock adapters.

## Secrets

- `.env` is gitignored. `.env.example` lists names only.
- Never print secret values. Scan staged files for key prefixes before committing.
- Integration tests use the Neon `test` branch (`NEON_POSTGRES_URL_TEST`), never `production`.

## Commands

| Command | Purpose |
|---|---|
| `pnpm install` | Install pinned dependencies |
| `pnpm db:migrate` | Apply migrations (owner, advisory lock) |
| `pnpm typecheck` / `pnpm test` | All packages |
| `pnpm test:integration` | Live services (load `.env` first) |
| `pnpm dev` | Web app on localhost:3000 |
