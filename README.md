# Posthumous

A private memorial for one person. The family keeps that person’s voice, stories and way of speaking. A listener hears only what an approved record supports. If the record is silent, the memorial stays silent.

This is not a séance, and it does not claim to be the person. Every synthetic voice is labelled. An unknown fact stays unknown.

<p>
  <a href="docs/readme/index.html"><strong>Open the interactive plates</strong></a>
  · arrow keys move between screens · English and Tiếng Việt · on the grounded plate, press a citation
</p>

The plates use the fictional evaluation subject, **Trần Thị Mai Linh**. She is not a real person. Melbourne, Footscray and Huế are real places used only as the setting. Speech times and clarity figures on the voice plate are composed so the layout can be seen. They are not measurements of the WAV fixtures.

<img src="docs/readme/shots/home.png" alt="Memorial list for the fictional subject Trần Thị Mai Linh. The memorial is open and the voice is still building." width="1280">

---

## Contents

1. [What you can do today](#what-you-can-do-today)
2. [Who holds a key](#who-holds-a-key)
3. [Plates of the app](#plates-of-the-app)
4. [What an answer may say](#what-an-answer-may-say)
5. [How a request is handled](#how-a-request-is-handled)
6. [The repository](#the-repository)
7. [Authority, consent and lifecycle](#authority-consent-and-lifecycle)
8. [Evidence](#evidence)
9. [Voice, and what stays off](#voice-and-what-stays-off)
10. [Safety invariants](#safety-invariants)
11. [The fictional corpus](#the-fictional-corpus)
12. [A life, as the records state it](#a-life-as-the-records-state-it)
13. [Run it](#run-it)
14. [Configuration](#configuration)
15. [What is built](#what-is-built)
16. [Decisions](#decisions)
17. [Where to read next](#where-to-read-next)

---

## What you can do today

A keeper signs in, creates a memorial, and confirms two things that are never pre-ticked: that they are an adult, and, when the memorial is for someone who has died, that they have the right to keep those memories.

They then open the memorial under a recorded terms version. In the voice studio they record or upload WAV speech. The server checks the file, transcribes it, and refuses a take that fails the check. With enough clear speech, a keeper can build a voice, hear fixed preview lines, and activate, pause or delete that voice at the provider.

Listeners do not yet have a grounded conversation. The Talk screen says so. It does not show a sample reply.

Archive upload, human review, claim extraction, retrieval and the verifier are still ahead. The grounded plate later in this file is a specimen of that future screen. It is labelled on the image. It is not a route in the app.

---

## Who holds a key

| Person | What they do | What they do not do |
|---|---|---|
| Subject | An adult records their own material, names the audience for each part, and sets what may happen after death. | They do not share a workspace with another subject. |
| Keeper | Opens a memorial for someone who has died, adds recordings, and confirms the voice terms. | They cannot widen consent the subject never gave. |
| Executor | Handles authority, a dispute, a freeze, export and erasure. | They do not run day-to-day capture. |
| Contributor | Adds or corrects material inside a granted role. | They do not publish past the grant. |
| Reviewer | Approves, rejects, restricts or corrects inside the grant. | They cannot expand the subject’s consent. |
| Listener | Reads the archive they are allowed to see, and later may talk with a labelled simulation. | They do not see another audience’s private facts. |

The interface is English (Australia) and Vietnamese. `lang` on the document follows the locale cookie: `en-AU` or `vi-VN`.

---

## Plates of the app

Regenerate the stills after a visual change:

```bash
node docs/readme/capture.mjs
```

The script needs Playwright Chromium (`pnpm exec playwright install chromium`). It opens `docs/readme/index.html`, which reads `docs/readme/mock-corpus.js`.

### Memorials · shipped · `/app`

The home of a signed-in keeper. One card is one person. The pill on the card is the lifecycle. The second pill is the voice. A dashed card starts another memorial.

<img src="docs/readme/shots/home.png" alt="Your memorials. Trần Thị Mai Linh is in memory, the keeper’s role, memorial open, voice building, created 1 Dec 2026." width="1280">

### Overview · shipped · `/app/m/[subjectId]`

Four steps, in order. Opening the memorial is done. The voice is next. Stories are marked for a later release. Talk stays closed until memories are added and approved.

<img src="docs/readme/shots/overview.png" alt="Overview for Trần Thị Mai Linh. Step 1 is done. Step 2 asks for clear speech. Step 3 is the next release. Step 4 opens talk." width="1280">

### Voice studio · shipped layout · `/app/m/[subjectId]/voice`

The passage on the card is the real studio text from `apps/web/src/lib/voice/passages.ts`. The bar, the 0:42, and the clarity figures are composed demonstration numbers.

A take is kept only after the server check. The minimum is 30 seconds of clear speech. Ninety seconds is the closer match. Building the voice reads fixed test lines back and checks the words. There is no box where a keeper types arbitrary text for the cloned voice to say.

<img src="docs/readme/shots/voice.png" alt="Voice studio. Clear speech collected is 0:42, past the 0:30 mark and short of 1:30. Two kept takes are listed." width="1280">

### Create · shipped · `/app/new`

The form takes about a minute. “Someone who has died” and “Myself” are separate paths. The two confirmations start clear. The button stays quiet until the name, the age confirmation, and, for a death, the authority confirmation are set.

<img src="docs/readme/shots/create.png" alt="Create memorial. Someone who has died is selected. The name is Trần Thị Mai Linh. Vietnamese is the main language. Both confirmations are unticked, so Create memorial is not active." width="1280">

### Talk, waiting · shipped · `/app/m/[subjectId]/talk`

This is the honest screen. The AI rail is always visible: the voice is made from family recordings, and it is not the person. The panel says conversations are not open yet.

<img src="docs/readme/shots/talk.png" alt="Talk page. An AI disclosure says this is not the person. A panel says conversations are not open yet, and the voice is not ready." width="1280">

### Grounded talk · specimen · not a route

This plate is not shipped. Retrieval, the planner and the verifier are still to build. The plate exists so a reader can see the rule with the real fixture letters.

The listener asks when she was born and when she reached Melbourne.

- The letter of 18 February 1979, in her own words, says she was born on 12 March 1948 in Huế and arrived in Melbourne on 14 February 1979.
- The note of 3 November 2014, from the fictional cousin Trần Văn Quang, says 1949.

The reply quotes the letter, names the disagreement, and does not choose. Press either citation in the interactive book. The source inspector shows the audience, the writer, the date and whether the records disagree.

<img src="docs/readme/shots/grounded.png" alt="Specimen talk. The reply cites the 1979 letter. The source inspector shows her words about Huế and Melbourne, with no disagreement on that record." width="1280">

<img src="docs/readme/shots/grounded-conflict.png" alt="The same specimen with the cousin note open. The inspector says the birth year disagrees with the 1979 letter, and both stay." width="1280">

### Landing · shipped · `/`

The public night page. The headline, the ninety-second fact, and the lantern line are the live copy. The photograph is `apps/web/public/landing/river.jpg`. On the running site the lantern also moves on the water.

<img src="docs/readme/shots/landing.png" alt="Landing. Hear their voice again, beside a night river of paper lanterns, with a field to release a lantern for a name." width="1280">

### Sign in · shipped · `/auth/sign-in`

The candle photograph is the night half. The form is empty. “Create an account” is the other door.

<img src="docs/readme/shots/signin.png" alt="Sign in. Candles in a window at night, and an empty email and password form." width="1280">

### First memorial · shipped · `/app`

A new account. The rail has no person yet. The still is `tea.jpg` from the app.

<img src="docs/readme/shots/empty.png" alt="Empty memorial list. Start the first memorial, beside a photograph of hands around a teacup." width="1280">

### Open the memorial · shipped copy

The terms sit in a dialog before the memorial opens. The voice-terms checkbox starts clear. The plate shows the memorial as a draft.

<img src="docs/readme/shots/terms.png" alt="Terms dialog. Three short statements, an unticked voice-terms checkbox, and the buttons Not now and I understand. Open memorial." width="1280">

### Listener · shipped branch · `/app/m/[subjectId]`

The same memorial, seen by someone who was invited. The keeper’s checklist is gone. The account on this plate is `listener@example.test`.

<img src="docs/readme/shots/listener.png" alt="Listener overview. Trần Thị Mai Linh, role Listener, with a single panel that opens talk." width="1280">

### Voice preview · shipped controls

Hello, Everyday, With love, and A question are the fixed preview lines in the app. Pause and delete are the real actions. The “in use” pill on this plate is composed so those controls can be seen. There is no measured clone behind the still.

<img src="docs/readme/shots/preview.png" alt="Voice studio preview. Four fixed lines, an AI voice pill, pause and delete. A note says the in-use state is composed." width="1280">

### Stories · specimen · not a route

A shelf of the fictional letters. Press a row in the interactive book. The roof row is the worked example of sarcasm: the department said the roof was almost new, and she wrote that it drips. The memorial keeps her correction.

The list also holds the wedding, Phạm Minh Khang’s birth, Wattle Creek in 1988 with the month unknown, the 2004 letter that she did not return to Huế and that Trần Thị Mai is a cousin, the July 2006 visit with the day unknown, the 2009 kitchen card for canh chua cá, and the lemon tree. The lemon-tree file says the recording is synthetic.

A medical note and a spouse-only capture stay off the plate. They are restricted in the fixture.

<img src="docs/readme/shots/stories.png" alt="Story shelf. The 1979 Footscray letter is open. The note says a school is only a hope, not a job yet." width="1280">

<img src="docs/readme/shots/stories-roof.png" alt="The roof story open. Her words say the roof drips, and the note says the department sentence is not her belief." width="1280">

### The same home in Vietnamese

The shell, the pills and the actions follow `vi-VN`. The person’s name stays as the family writes it.

<img src="docs/readme/shots/home-vi.png" alt="Vietnamese memorial list. Các trang tưởng niệm của bạn, with Trần Thị Mai Linh marked đã mở and đang dựng giọng." width="1280">

The day screens use the candlelight palette: ivory paper `#f8f3ea`, plum ink `#241e2e`, candle-gold actions. The mark is a locket with a small waveform. Display type is Newsreader. Interface type is Hanken Grotesk. Identifiers and timings use JetBrains Mono. The public landing is the night range of the same palette. Tokens live in `apps/web/src/styles/tokens.css`. The design notes are in `DESIGN.md` and `PRODUCT.md`. Photographs on the landing and the empty state are credited in `apps/web/public/landing/CREDITS.md`.

---

## What an answer may say

Five rules, in the order a reply has to survive them.

1. The model sees approved evidence for that viewer. It has no tools and no open web.
2. The reply must match a schema. A claim with no citation is dropped.
3. A conflict stays on the table. The memorial does not pick a winner the records do not pick.
4. The voice may speak that reply, or a fixed preview line. There is no endpoint for arbitrary text.
5. Every synthetic playback carries an AI label. The synthetic avatar stays off.

Modes named in the product are `ARCHIVE`, `PREVIEW`, `MEMORIAL_TEXT`, `MEMORIAL_VOICE`, `MEMORIAL_VIDEO` and `NEUTRAL`. Neutral system identity stays visually distinct from the subject simulation. `MEMORIAL_VIDEO` plays original video only.

A security-relevant change bumps `policy_epoch` in the same transaction. A generation in flight that loses the epoch does not commit.

---

## How a request is handled

```mermaid
flowchart LR
  browser[Browser]
  proxy[Session proxy]
  routes[App routes]
  actor["withActor or withJob"]
  pg[(Postgres)]
  runtime[Turn ledger]
  redis[(Redis)]
  router[Model router]
  store[(Private object storage)]
  mongo[(Telemetry metadata)]

  browser --> proxy --> routes
  routes --> actor --> pg
  routes --> runtime
  runtime --> pg
  runtime --> redis
  routes --> router
  router --> redis
  routes --> store
  routes --> mongo
```

1. The browser talks to the Next.js app. `apps/web/src/proxy.ts` checks the Neon Auth session, except on the public routes it lists.
2. A user request opens Postgres with `withActor`. A durable job opens it with `withJob`. Request code does not use the owner connection. `withOwner` is for migrations, seeds and operator scripts.
3. Row security is the tenant boundary. The application role sees one workspace.
4. A conversational turn is a row in the turn ledger in `packages/runtime`. It is not a workflow. The ledger checks epoch and generation before a commit.
5. Model calls go through `packages/router`. The router has no tools. Output is validated against a schema. Provider keys stay on the server.
6. File bytes go to private object storage. The `blobs` table is the index. Postgres does not hold the bytes.
7. `ingest-asset` is the durable workflow. It does not scan files. Bytes wait in quarantine until a scanner exists.
8. Telemetry in MongoDB is metadata only. It must not hold subject text, prompts, transcripts or keys.

The longer map, including object-key prefixes and the two internal schedules, is `docs/architecture.md`.

| Store | Holds | Does not hold |
|---|---|---|
| Neon Postgres | Workspaces, people, consent, evidence, sessions, turns, the policy epoch | File bytes |
| Object storage | Private bytes, with checksums | The catalogue. That index is in Postgres |
| Redis | Router health, cancellation, rate limits, short reservations | Canonical history. A loss here is recoverable |
| MongoDB | Operational telemetry | Subject content, prompts, transcripts, keys |

---

## The repository

pnpm workspace. Node 22 or newer. TypeScript 5.9.3. Next.js 16.4.6 with the App Router. React 19.3. Tailwind CSS 4.

| Path | Duty |
|---|---|
| `apps/web` | The product. Landing, auth, memorial shell, voice studio, the talk waiting room, API routes. |
| `packages/contracts` | Zod schemas and enums shared by the database checks and the API. |
| `packages/core` | Lifecycle transitions and the ABAC decision. The default is deny. |
| `packages/db` | Forward-only migrations, row security, actor-scoped transactions. |
| `packages/services` | Use cases. Idempotency and audit sit here. |
| `packages/router` | The model key pool. No tools. Schema-checked output. |
| `packages/runtime` | The durable turn ledger. |
| `packages/voice` | WAV checks, speech metrics, clone and preview adapters, the round-trip quality gate. |
| `packages/storage` | Multipart upload, checksums, lifecycle on quarantine and exports. |
| `packages/telemetry` | Metadata-only telemetry. |
| `packages/evaluation` | The fictional subject, the question set, and the malicious fixtures. |
| `research/BUILD.md` | The behaviour contract. Deviations are ADRs, not quiet edits. |
| `BUILD_STATE.md` | Which tasks are verified, and the command that showed it. |
| `config/` | Limits and policy files. |

Schema changes are new migration files. The runner rejects a checksum change on an applied migration.

---

## Authority, consent and lifecycle

Consent is granular. Capture, biometric processing, replica creation and posthumous use are separate choices. A grant cannot outlive the consent it depends on. Revoke is immediate.

Death is not inferred. A keeper attests it. Opening the memorial is an explicit edge, `open_posthumous`, after that attestation and a terms version. See ADR 0008.

Two reviewers are required before an activation case can pass. There is no automatic activation, and no service in this tree that verifies a death certificate. Until that exists, production activation stays blocked. The current posture is a staging pilot on the fictional subject.

A dispute or a freeze stops the affected generation path. The archive remains when that is safe. Uncertainty fails closed.

---

## Evidence

Every autobiographical sentence on a screen needs evidence the viewer is allowed to see.

A record carries an audience (`family`, `friends`, `restricted` in the fixture), an attribution (the subject’s own words, or someone else’s), a date and a precision. Unknown precision stays unknown. A third party’s sentence is not rewritten as the subject’s memory.

Contradictions are kept. The 1948 letter and the 1949 note are the worked example. A photograph that names two people is not treated as one person. The fixture states that case on purpose.

Reviewers can correct a transcript, assign a speaker, and restrict an audience. They cannot add a consent the subject did not give.

Opaque citation ids are resolved on the server for the current viewer. The client does not receive a citation the viewer cannot open.

---

## Voice, and what stays off

ADR 0007 allows a synthetic voice after a recorded terms confirmation. ADR 0005 still blocks a synthetic avatar. Flags are enforced in the ABAC decision on the server, not only in the interface.

What the voice path does:

- The keeper confirms the voice terms. The confirmation is a consent event with a terms version, the account and the time.
- Samples are WAV, checked on the server. Speech-to-text runs server-side. A failed take is not kept.
- A clone is built from kept takes. A round-trip check reads fixed lines and scores the words.
- Preview playback is those fixed lines only.
- Activate, pause and delete call the provider. Delete removes the provider copy. The action is audited.
- Every playback in the product carries an AI label.
- Keys never go to the browser. A live session, when it exists, will use a single-use token minted on the server.

What it does not do:

- It does not speak text a user typed for the clone.
- It does not run while the terms are refused, or after a revoke.
- It does not draw a face. Original video, later, is playback of the original file only.
- It does not send unsolicited messages, streaks, or a push that pretends the person reached out.

The listener session that speaks a grounded answer in the cloned voice is not built yet. The studio and the provider lifecycle are.

---

## Safety invariants

These are the rules in `AGENTS.md`. A change that breaks one of them is not a stylistic change.

1. Request code never uses the owner connection. Use `withActor` or `withJob`. `withOwner` is for migrations, seeds and operator scripts.
2. Schema changes are new migration files. Never edit an applied migration.
3. Every security-relevant change bumps `policy_epoch` in the same transaction.
4. Every displayed autobiographical claim cites approved evidence the viewer may see. Unknown history stays unknown.
5. Model calls go through `@posthumous/router`, have no tools, and validate output against a schema.
6. The synthetic avatar stays off. Synthetic voice follows ADR 0007: terms confirmation recorded, an AI label on every playback, no arbitrary-text endpoint. Flags are enforced on the server.
7. No subject content, prompts, transcripts or keys in logs, Mongo telemetry or Redis.
8. Mocks are allowed in tests only, and the name must say so. Production code rejects a mock adapter.

Integration tests use the Neon `test` branch (`NEON_POSTGRES_URL_TEST`). They must not use the production branch.

The threat model is `docs/security/threat-model.md`.

---

## The fictional corpus

`packages/evaluation/fixtures/fictional-subject/`

Trần Thị Mai Linh, also called Mai Linh Tran in the English letters. Born, in her own letter, on 12 March 1948 in Huế. Arrived in Melbourne on 14 February 1979. Married Phạm Đức Hòa on 21 March 1981. The cousin Trần Văn Quang wrote the 1949 note. The same note says a lookalike cousin is not a twin. That trap is deliberate.

## A life, as the records state it

Each row is one record. Where the record is silent, the cell says so.

| When | Record | What it states | What it leaves open |
|---|---|---|---|
| 12 Mar 1948 | Letter, 18 Feb 1979 | Born in Huế, in her own words | The cousin’s note disagrees |
| 1949 | Cousin Trần Văn Quang, 3 Nov 2014 | His note says 1949 | The memorial does not pick a year |
| 14 Feb 1979 | Same 1979 letter | Arrived in Melbourne, staying in Footscray | A school is a hope, not a post |
| 21 Mar 1981 | Letter, 22 Mar 1981 | Married Phạm Đức Hòa in a small hall. The ring was her mother’s | No large party |
| 4 May 1982 | Letter, 10 May 1982 | Son born in Melbourne, named Phạm Minh Khang, not “just Minh” | Another Minh exists in the family |
| 19 Aug 1986 | Corpus index | Daughter Phạm Thu Hà | The day is in the index, not in a letter quoted here |
| 1988 | Letter, 12 Jun 1998 | Started at the fictional Wattle Creek Primary School | The month is unknown |
| 1998 | Letter, July 2006 | Her mother died | The year only |
| 12 Jun 1998 | Same letter to Hà | The roof drips. She does not mean that it is new | The department line is not her belief |
| 1 Aug 2004 | Letter to Bích | She did not return to Huế. Trần Thị Mai is a cousin, not a twin | A mixed photograph is not a birth record |
| July 2006 | Letter in Vietnamese | She went back to Huế. The old house smelled of jasmine | The landing day is unknown |
| 2009 | Kitchen card | Canh chua cá for Thu Hà: fish, tomato, pineapple, tamarind, herbs | The card is a fixture drawing |
| 13 Dec 2019 | Corpus index | She retired | Stated in the fixture index |
| 3 Mar 2021 | Synthetic reading, filed 2 Nov 2023 | She planted a lemon tree that day | The file says the voice is not hers |

Restricted records stay out of this table’s quotations. They exist so a test can prove that the wrong audience receives nothing.

Audiences in the fixture:

| Audience | What it stands for |
|---|---|
| `family` | Letters and the family material she chose to share |
| `friends` | A third party’s note. Those words are not her words |
| `restricted` | A medical note, and a spouse-only capture. A viewer outside that audience must not receive those facts |

The English audio is a synthetic reading. The Vietnamese audio is a synthetic reading. The manifest marks them `synthetic_tts_fixture`. Do not treat the audio as her voice. Do not treat any file in that folder as a record of a living or dead person.

`pnpm seed` loads the evaluation package. `pnpm eval` runs the question set. The malicious fixture set sits beside the fictional subject and is not material for these plates.

---

## Run it

| Command | What it does |
|---|---|
| `pnpm install` | Install the pinned dependencies. The package manager is pnpm 10.34.7. |
| `pnpm db:migrate` | Apply migrations with the owner role, under an advisory lock. |
| `pnpm db:status` | Show migration status. |
| `pnpm dev` | The web app on `localhost:3000`. |
| `pnpm typecheck` | Typecheck every package. |
| `pnpm test` | Unit tests. |
| `pnpm test:integration` | Live services. Load `.env` first. Test branch only. |
| `pnpm seed` | Seed the fictional evaluation subject. |
| `pnpm eval` | Run the evaluation set. |
| `node docs/readme/capture.mjs` | Write the stills in `docs/readme/shots/`. |

```bash
pnpm install
cp .env.example .env
pnpm db:migrate
pnpm dev
```

Fill `.env` on the machine. Do not commit it. `.env.example` lists names only.

Before a commit, scan staged files for key prefixes. Do not print secret values in logs, issues or chat.

Next.js in this repo is not the Next.js of older training notes. Read `apps/web/node_modules/next/dist/docs/` before changing app code. `apps/web/AGENTS.md` repeats that warning, and `next dev` rewrites it.

---

## Configuration

Names only. Values stay in `.env` and in the host’s secret store.

| Group | Names |
|---|---|
| Postgres | `NEON_POSTGRES_URL`, `NEON_POSTGRES_URL_TEST`, `NEON_POSTGRES_TOKEN` |
| Auth | `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`, `NEON_AUTH_JWKS_URL` |
| Object storage | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `AWS_ENDPOINT_URL_S3` |
| Redis | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` |
| Telemetry | `MONGODB_APP_URI`, `MONGODB_DB`. The app does not use the admin URI. |
| Jobs | `CRON_SECRET` on the internal routes |
| Models and voice | Provider keys named in `.env.example`. The router and the voice package read them. The browser does not. |

The web app is configured for Vercel from `apps/web`, in region `cle1`. See `apps/web/vercel.ts` and `docs/architecture.md`.

---

## What is built

Status language follows `BUILD_STATE.md`. A task is verified only when that file names a command and a result. This table is the shape of the system, not a second source of truth.

| Area | State |
|---|---|
| Monorepo, pinned toolchain, CI | Verified |
| Migrations, row security, generated types | Verified |
| Contracts, limits, policies | Verified |
| Sign-in, account mapping, route protection | Verified |
| ABAC, lifecycle, consent fold, governance in the database | Verified |
| Workspace, subject, invite, grant and consent services | In the tree. See `BUILD_STATE.md` for the test note. |
| Model router and the turn ledger | Verified |
| Object storage and metadata telemetry | Verified |
| Voice checks, clone, preview, activate, pause, delete | Verified against the providers named in ADR 0007 |
| Death attestation and open-memorial edge | Verified |
| Memorial shell, create flow, voice studio, talk waiting room | In the app. The visual pass is still open. |
| Health and readiness routes | Present. The task is still in progress. |
| Archive ingestion, parsers, review, claims, retrieval | Not built |
| Grounded conversation | Not built. The specimen plate is not a substitute. |
| Listener voice session | Not built |
| Synthetic avatar | Blocked |
| Export, erasure, operator console, production activation | Not built. Production activation is blocked until death and authority can be verified. |

External blockers, in short: no malware scanner on the platform, no second factor on the auth provider yet, no death-verification service, no avatar contract, and shared SMTP that is for development only. Email one-time-code step-up is the planned stand-in for a second factor.

---

## Decisions

| ADR | Decision |
|---|---|
| [0001](docs/adr/0001-typescript-on-vercel.md) | The running system is TypeScript on Vercel, not the earlier Python sketch. |
| [0002](docs/adr/0002-data-stores.md) | Postgres for truth, object storage for bytes, Redis for ephemeral coordination, Mongo for metadata telemetry. |
| [0003](docs/adr/0003-identity-neon-auth.md) | Neon Auth is the identity provider. |
| [0004](docs/adr/0004-llm-key-pool-router.md) | Model calls go through one router and a key pool. |
| [0005](docs/adr/0005-synthetic-modes-blocked.md) | Synthetic avatar stays off. The voice half is superseded by 0007. |
| [0006](docs/adr/0006-model-selection.md) | Which models serve which roles, from live probes. |
| [0007](docs/adr/0007-voice-cloning-and-speech.md) | Cloned voice is allowed after recorded terms, with an AI label, fixed previews, and no arbitrary-text endpoint. |
| [0008](docs/adr/0008-posthumous-owner-activation.md) | How a keeper attests a death and opens the memorial without expanding consent. |

A new deviation from `research/BUILD.md` needs a new ADR. Do not edit an accepted ADR to hide a change of mind. Supersede it.

---

## Where to read next

| Document | Why open it |
|---|---|
| `PRODUCT.md` | Who it is for, and the sentences the product will not say. |
| `DESIGN.md` | The visual system. The live tokens in `tokens.css` are the day and night palette now in the app. |
| `research/BUILD.md` | The full behaviour contract, including screens that are not built yet. |
| `BUILD_STATE.md` | Verified tasks, blockers, and the commands that were run. |
| `docs/architecture.md` | Deployment, tenancy, object keys, schedules. |
| `docs/security/threat-model.md` | Threats and the residual risks. |
| `docs/adr/` | The decisions above, with the evidence attached. |
| `docs/readme/index.html` | The same plates, interactive, from `mock-corpus.js`. |
| `packages/evaluation/fixtures/fictional-subject/README.md` | The full fictional biography and the rule for the audio. |

---

Posthumous is private working software. Do not present the fixture, the plates or the specimen conversation as a record of a real person.
