# Prophet durable runtime — port notes for Posthumous

**Source (read-only):** `/Users/liamle/Downloads/prophet`  
**Target spec:** `research/BUILD.md` §§3, 4, 7, 8, 9 (identity, schema, bounded turn, voice stream, API).  
**Date of reading:** 2026-12-01. Line numbers are the source as read that day.

Prophet is a single-process Python goal loop on SQLite WAL (`CLAUDE.md` L27–31, L43–47). Posthumous is a disclosed memorial on Vercel: one bounded turn, every autobiographical claim cites approved evidence, revocation is `policy_epoch`, turns are idempotent on `request_id` (`BUILD.md` L195–196, L256–262, L410–435, L462).

This note extracts the mechanisms that survive that move. Forecasting checklists, TimesFM, sandboxes, and notebooks do not.

---

## 1. Ledgers, leases, questions, crash, replay

### 1.1 Why the ledger exists

A mission calls paid models and tools for minutes. A crash, a closed laptop, or a killed process must not repeat a side effect and must not ask the model to re-decide a stored step (`store.py` L1–11; `runner.py` L1–12; `CLAUDE.md` L43–47).

Three stores do different jobs:

| Store | Key | Written when | Replay reads |
| --- | --- | --- | --- |
| Event log | `events.seq` (global autoincrement) | Same transaction as the state change | Poll cursor `after_seq`; not the source of step outputs |
| Step ledger | `(mission_id, idx)` | After the step function returns | `step_output` / `step_record` by index |
| Tool-call ledger | `idem_key` = SHA-256 of `mission:step:tool:canonical(args)` | `started` **before** the call; `done`/`failed`/`rejected` after | Stored result; never re-execute `done` |

`idem_key` (`store.py` L217–219). `canonical` is `json.dumps(..., sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)` (`store.py` L197–198). Argument key order does not change the key (`tests/prophet_agent/test_runtime_durability.py` `test_idempotency_key_is_stable_across_argument_order`).

`SCHEMA_VERSION = 2` (`store.py` L25). A newer on-disk schema refuses to open (`store.py` L262–263).

### 1.2 Schemas and statuses

**`missions`** (`store.py` L28–38, added columns L166–173, L156–159):

| Column | Role |
| --- | --- |
| `id` TEXT PK | `uuid4().hex` (`store.py` L329) |
| `goal` | The turn text |
| `status` | See transitions below |
| `budget_json` | Allowances; mutated on continue (`service.py` L117–122, L603–615) |
| `lease_owner`, `lease_until` | Single runner. `lease_until` default 0 |
| `answer_json` | Final result. Cleared draft in the same update (`store.py` L386–390) |
| `notebook_id`, `seq` | Notebook turn order. One active turn per notebook (`store.py` L328–340) |
| `parent_turn_id` | Fork/parent link |
| `cancel_requested` INTEGER default 0 | Cooperative cancel flag |
| `draft_text` | Streaming text. **Not** a step and **not** an event. Replay never reads it (`store.py` L172–173, L392–400) |
| `dropped_by`, `forked_from` | Rewind hides rows; it does not delete them (`store.py` L157–158) |

**`events`** (`store.py` L39–46): `seq INTEGER PRIMARY KEY AUTOINCREMENT`, `mission_id`, `kind`, `payload_json`, `ts`. Index `(mission_id, seq)`. Payload is canonical JSON. `_emit` runs inside the caller’s transaction so the row and the event commit or roll back together (`store.py` L508–513). A crash between them used to leave a finished step with no event.

**`steps`** (`store.py` L47–56): PK `(mission_id, idx)`. Columns: `name`, `status`, `output_json`, `attempts`, `updated`. The only write path inserts `status='done'` with `ON CONFLICT DO NOTHING` (`store.py` L551–563). The first finished value at an index is kept. A later write returns false and the caller returns the stored value (`runner.py` L188–191). Test: `test_a_finished_step_is_not_overwritten_by_a_later_write` (`test_r6m_runtime_ledger.py` L28).

**`tool_calls`** (`store.py` L57–67, `lane` added L277–284):

| Status | Meaning |
| --- | --- |
| `started` | Row inserted before `fn`. Crash leaves this |
| `waiting` | `ask_user` opened a question (`store.py` L768–769) |
| `done` | Final. Later `tool_set` cannot change it (`WHERE status!='done'`, `store.py` L584–591) |
| `failed` | Exception after start. Non-idempotent: not retried (`runner.py` L205–208) |
| `rejected` | Argument refusal. Not charged (`store.py` L734–736; `runner.py` L54–57, L217–220) |

`lane` is `lead` or `delegated` so the two budgets are counted apart (`store.py` L277–278; `runner.py` L163–173).

**`questions`** (`store.py` L68–77): `id`, `mission_id`, `tool_key` FK to `tool_calls.idem_key`, `payload_json`, `status`, `answers_json`, `created`, `answered`.

| Status | Transition |
| --- | --- |
| `open` | `open_question` insert, or the existing open row for that `tool_key` (`store.py` L758–777) |
| `answered` | `answer_question`. Same transaction marks the tool call `done` with `{"answers": ...}` and emits `question.answered` (`store.py` L814–832) |
| `cancelled` | `close_open_questions` or cancel of an unleased mission (`store.py` L359–362; `service.py` L576) |

Answering an already-answered question raises `ValueError("question already answered")` (`store.py` L821–822). A status other than `open` raises `question is no longer open` (`store.py` L823–824).

**Also on the mission, not the turn spine:** `agent_notes` PK `(mission_id, scope, name)` (`store.py` L78–85); `lane_board` with unique `idem_key` (`store.py` L86–96); `source_ids` PK `(mission_id, url)` (`store.py` L98–103). Notebooks, sources, derived tables, rewinds are workspace features (`store.py` L106–190). Do not port them as the chat ledger.

### 1.3 Mission status machine

`ACTIVE = ("created", "running", "waiting_user")` (`store.py` L191).

```text
create_mission -> created
Runtime._run acquire_lease + set_status -> running
Paused + mark_waiting still open -> waiting_user (lease released)
answer then start -> running
Cancelled (flag seen, or unleased close) -> cancelled
OutcomeUnknown -> outcome_unknown
BudgetExceeded -> checkpoint
other Exception -> failed
program returns -> completed if result status is null or "met", else that status
  (partial | stalled | impossible | checkpoint | ...)
interrupt_orphans (lapsed lease) -> interrupted
```

Sources: `store.py` L326–345, L461–479; `runner.py` L274–325; goal return statuses `goal.py` L156–157, L3604–3608, L3808–3823.

`RESUMABLE_AT_CHECKPOINT = ("checkpoint", "budget_exhausted", "iteration_budget")` (`service.py` L47). Continue and answer-now refuse any other status (`service.py` L603–626).

`set_status` always emits `mission.status` in the same transaction (`store.py` L374–378).

### 1.4 Tool-call state machine and `outcome_unknown`

`Ctx.call` (`runner.py` L194–225), only inside a step (`step_idx >= 0`, else `RuntimeError`):

1. Key = `idem_key(mission, step_idx, tool.name, args)`.
2. `done` → return `result`. No `fn`.
3. `rejected` → raise `ArgumentRejected(stored error)`. No `fn`.
4. `started` and `tool.idempotent` is false → `OutcomeUnknown`. **Do not run.**
5. `failed` and not idempotent → `OutcomeUnknown`. The tool may have mutated something before it failed (`runner.py` L205–208).
6. Else: budget guard, time/cancel/lease renew, `tool_start` (`INSERT ... ON CONFLICT DO NOTHING`, so a finished row is never downgraded to `started`, `store.py` L575–582), event `tool.started`, then `fn(args, key)`.
7. Success: canonical JSON, `tool_set(..., "done")`, event `tool.done`, return the canonical value.
8. Argument refusal (`ArgumentRejected` or `ValueError`/`TypeError` whose text matches `unknown arguments|must be one of|allowed: |use these names|is required|missing required`, `runner.py` L61–65): `rejected`, event `tool.rejected`.
9. Other exception: `failed`, event `tool.failed`, re-raise. `_act` turns that into an observation the planner sees, except control-flow exceptions (`goal.py` L2259–2272).

`Tool.idempotent` defaults to **false** (`runner.py` L76–79). The tool receives the same key on a legitimate retry so an external system can dedupe (`runner.py` L9–11).

`OutcomeUnknown` handling (`runner.py` L299–303): status `outcome_unknown`, event `mission.outcome_unknown` with a redacted reason, lease released, return `{"status": "outcome_unknown", "reason": ...}`. The mission stops for a person. It does not guess.

Tests that lock this: `test_non_idempotent_tool_with_unknown_outcome_is_not_rerun`, `test_failed_non_idempotent_tool_is_terminal_and_not_rerun_on_resume`, `test_failed_idempotent_tool_is_retried_on_resume`, `test_start_never_downgrades_a_finished_call`, `test_recorded_tool_result_is_returned_without_reexecution`, `test_completed_steps_are_not_rerun_after_crash` (`test_runtime_durability.py` L47–268).

Crash injection uses a `BaseException` subclass so the runner’s `except Exception` cleanup does **not** run. Lease and status stay as they were. The next runtime waits for the lease (`runner.py` L14–15).

### 1.5 Step replay determinism

`Ctx.step` (`runner.py` L175–192):

- `step_idx` increments in call order. Replay reaches the same numbers only if the program takes the same branches.
- If a `done` row exists and `name` differs: `RuntimeError: replay diverged at step {idx}` (`runner.py` L180–184). Test: `test_a_replay_that_asks_for_a_different_step_fails_loudly`.
- If `done` and the name matches: return stored `output.v`. `fn` does not run.
- Else: time/cancel/lease, run `fn`, `to_json_value` **before** the first return, `finish_step`. If the insert lost the race, return the ledger’s value, not the value just computed (`runner.py` L187–191).

`to_json_value` (`runner.py` L97–128) is the replay contract:

- `None`, `bool`, `str`, `int`, `float` pass (numpy scalars via `.item()`, arrays via `.tolist()`, tuples become lists).
- Dict keys become JSON strings. Two keys that collapse to the same string raise `TypeError`. Keys are sorted.
- A date, object, or DataFrame raises `TypeError` naming the path. It is **not** stored with `str()` and read back as a different type. Round 6n (`runner.py` L98–104). Test file: `test_r6n_replay_canonical.py`.

The goal loop stores **every model decision** inside `ctx.step` (`goal.py` L9–11, L3444–3457): `plan:{tag}:{i}`, `auto:{tag}:{i}`, `act:{tag}:{i}`, `eval:`, `compose:`, `repair:`, `claims:`, `compact:`. A resumed run reads them. It does not call the model again for a finished step (`CLAUDE.md` L46–47).

Replay hazards the code already hit, and how it closed them:

| Hazard | Fix |
| --- | --- |
| Harness plan depends on the call allowance, which grows on Continue, so resume asked for `plan:` where the ledger has `auto:` | If the next stored step name starts with `auto:`, replay that stored plan. Do not recompute (`goal.py` L3435–3443) |
| `last` step of a part moves when `cfg.end` grows, so a finish was judged once and refused on resume | `at_part_end = (i + 1) % seg_len == 0` is fixed by index (`goal.py` L3610–3613) |
| `out_of_calls` is false after a top-up, but the stored plan was made when the allowance was spent | The stored plan carries `out_of_calls`; gates read `plan.get("out_of_calls", out_of_calls)` (`goal.py` L3446–3458) |
| Compaction at a boundary calls the model | The memo text is the stored `compact:{tag}:{cut}` step. Mid-part folds are pure stubs of the stored history (`goal.py` L1960–1982) |
| “Today” would change on resume | Stored once in the `contracts` step (`goal.py` L3357–3360) |
| A lane’s inbox would show messages posted after the crash | Inbox read is itself a step `inbox:{tag}:{i}` (`goal.py` L3424–3430) |
| Claim verification would re-read the page cache | `claims:{agent_id}` is a step (`goal.py` L2874–2878) |
| Wall clock counted ten hours of sleep as budget | `time.monotonic()` (`runner.py` L269–272) |
| Parallel sub-agents race on `step_idx` | Each branch gets a private index block (`runner.py` L142–148; `goal.py` L201–203, L2902–2909; `lanes.py` L257–267) |

`append_event_once` dedupes an event of the same `kind` whose `payload[key]` already exists, check and insert in one transaction (`store.py` L498–506). Used for `agent.started` keyed by `agent_id` (`goal.py` L2790–2798).

### 1.6 Questions: pause and resume

Shape (`questions.py` L15–18, L20–55, L120–166): 1–4 questions; each has `question` (must end with `?`), `header` ≤ 12 characters, `multiSelect` bool, 2–4 options with distinct labels ≤ 60 and descriptions ≤ 240. Near-duplicate labels (token Jaccard ≥ 0.6 on the main words, numbers in the main words must differ) are refused (`questions.py` L161–200). `repair_questions` wraps a single object, decodes a JSON string, and keeps the first 4 (`questions.py` L70–99). `validate_for_goal` also refuses an option that offers synthetic data unless the goal itself asks for a synthetic series (`questions.py` L203–256).

`Ctx.ask` (`runner.py` L228–242):

- Key = `idem_key(..., "ask_user", payload)`. `ask_user` is uncharged (`runner.py` L41–44).
- If the call is already `done`, return `result["answers"]`.
- Else `tool_start`, then `open_question`. If that returns `None` (call became `done` in the same transaction), return the stored answers. Else raise `Paused(qid)`.

`open_question` and the tool-status update share one transaction so an answer cannot land between the check and the insert (`store.py` L758–777).

`Runtime._run` on `Paused` (`runner.py` L280–290): `mark_waiting` (`store.py` L779–797):

| Question status at pause | Result |
| --- | --- |
| `answered` | `"answered"` — loop `continue`s, program runs again, `ask` returns stored answers |
| not `open` (cancelled) | mission `cancelled` |
| `open` | mission `waiting_user`, lease cleared, return `{"status": "waiting_user", "question": id}` |

`answer` (`service.py` L581–601) records the answer, then `start`. If `LeaseHeld` (the pausing worker is still alive), the answer is left for that worker: `_after_pause` resumes when status is `waiting_user` and no question is still open (`service.py` L469–488).

The goal loop will not re-ask a question whose header matches, whose wording has `SequenceMatcher` ratio ≥ 0.75 (`SAME_QUESTION_RATIO`, `goal.py` L499), or that shares anchors (`goal.py` L502–546). The earlier answer stands. Tests: `test_repeated_question_with_same_header_is_refused_and_the_answer_stands`, `test_same_question_with_new_header_and_near_identical_wording_is_refused` (`test_goal_decisions.py`); `test_r6m_goal_question_replay.py`.

A question reaches the person only when the rationale matches `high-risk:` plus ≥ 20 characters, or the goal text matches “ask me / check with me / confirm with me” (`goal.py` L176–179, L3482–3487). That gate is Prophet-specific. Posthumous does not ask the viewer to authorise biography.

### 1.7 Leases

Default TTL 300 seconds (`runner.py` L253, L274). `STARTUP_GRACE_S = 300` (`store.py` L194).

**Acquire** (`store.py` L441–450): one `UPDATE` sets owner and `lease_until = now + ttl` where `lease_owner IS NULL OR lease_owner = owner OR lease_until < now`. `rowcount != 1` → `LeaseHeld`. Success records `self._owned[mission_id] = owner`.

**Renew** (`store.py` L452–459): `UPDATE ... WHERE id=? AND lease_owner=?`. `rowcount != 1` → `LeaseLost`. The old runtime must stop. It must not run beside the new owner.

**Release** (`store.py` L484–489): clear owner only if it still matches. Drop `_owned` only if it still names that owner.

**Fence** (`store.py` L402–433), applied on every mutating mission write and, via `_fence_key`, on tool-key writes (`store.py` L435–439):

- `_owned[mission]` is the owner that last acquired through **this** store.
- `LeaseBound` sets `store._caller` to that runtime for the duration of one call, under the lock (`store.py` L835–860). `Runtime` always wraps the store in `LeaseBound` (`runner.py` L246–250).
- No `_owned` entry and no caller: outside write (cancel, clear) is allowed.
- Caller set but this store never leased the mission: `LeaseLost`.
- Caller is `None` (outside write): refuse only when a **different** owner holds a lease with `lease_until > now`. A stale name whose lease has lapsed does not block cancel.
- Caller set: require `caller == _owned[mission] == db lease_owner`. Otherwise `LeaseLost`.

`Runtime.run` catches `LeaseLost` from the program **and** from the writes after it, and returns `{"status": "lease_lost"}` without further writes (`runner.py` L255–262, L296–298). `_act` re-raises `LeaseLost`. It is not tool evidence (`goal.py` L2262–2266). Test: `test_a_lost_lease_is_not_turned_into_tool_evidence` (`test_r6k_lease_lost_propagates.py` L27).

**Orphans** (`store.py` L461–482): a `running` mission with a null or expired lease, or a `created` mission whose lease lapsed or that has sat unleased for `STARTUP_GRACE_S`, becomes `interrupted`, lease cleared, event reason “the runtime stopped before this mission finished”. `exclude` lists missions a live thread in this process is running. The in-memory `_owned` map is **not** deleted: a stalled runtime on this store stays fenced (`store.py` L480–481). `MissionService` sweeps every 30 seconds (`service.py` L96–113) and once at startup (`service.py` L84).

A fresh `created` turn is not swept inside the grace window, so two turns cannot start in one notebook (`store.py` L192–194; tests in `test_r6m_runtime_ledger.py` L45–65).

**Service busy check** (`service.py` L428–437): a local live thread **or** a DB lease with `lease_until > now` means busy, including another process. `start` raises `LeaseHeld` (`service.py` L402–406). Each start uses a new owner `api-{uuid}` so two runtimes cannot share an owner string and both pass the check (`service.py` L411–413).

Renewal runs at the start of every step and every tool call (`runner.py` L150–156). A long call that never returns to `_guard_time` can still lose the lease. The next write then fails the fence.

### 1.8 Locks

- One `threading.RLock` on the store (`store.py` L252).
- `_tx` takes the lock, `BEGIN IMMEDIATE`, commit, or rollback. A failed `COMMIT` rolls back so the shared connection is not left in a transaction (`store.py` L292–322). Test: `test_a_failed_transaction_rolls_back_and_the_connection_keeps_working`.
- SQLite: `journal_mode=WAL`, `synchronous=NORMAL`, `foreign_keys=ON`, `timeout=10`, `check_same_thread=False` (`store.py` L250–260). One writer. WAL is same-host (`docs/prophet/ARCHITECTURE.md` L8–10; `durable_runtimes_research.md` L94–105).
- `LeaseBound.__getattr__` holds the lock across the inner call and sets `_caller`. The lock is an `RLock`, so `_tx` can re-enter (`store.py` L845–860).
- Parallel sub-agents and lanes use `ThreadPoolExecutor` (`goal.py` L2901–2914; `lanes.py` L292–293). They share one store lock. Step indexes are partitioned so concurrent `finish_step` calls do not collide:
  - `BRANCH_BLOCK = 100_000`, `BRANCH_STRIDE = 20_000` (`goal.py` L202–203). Child context starts at `(parent.step_idx + 2) * BRANCH_BLOCK + k * BRANCH_STRIDE` (`goal.py` L2902–2908).
  - Lanes: `LANE_STRIDE = 1_900`, up to `MAX_LANES = 50`, so the fan-out stays inside one branch block (`lanes.py` L40–43, L257–267). The lane’s end step is the last index of its block. A resume reads that step and does not re-run the lane (`lanes.py` L261–266).

`NotebookBusy`: insert of a second active turn in a notebook fails inside the create transaction (`store.py` L334–337).

### 1.9 What a crash leaves

| Died after | On resume |
| --- | --- |
| `tool_start`, before `tool_set`, tool not idempotent | `outcome_unknown`. No second execution |
| `tool_start`, tool idempotent | Re-run with the same key |
| `fn` returned, `finish_step` not committed | Step re-runs. Inner `done` tool calls return stored results |
| `finish_step` committed | Step returns stored output. Model not called |
| Lease still live | Second runtime gets `LeaseHeld` until `lease_until` |
| Lease lapsed, status `running` | Sweep marks `interrupted`. Resume can acquire |
| Process killed (`BaseException`) | No status cleanup. Lease stays until TTL |

---

## 2. Session and memory

Prophet has no user session. A **mission** is one turn. A **notebook** is a sequence of missions (`store.py` L106–108, L326–328). Posthumous `sessions` + `turns` are the analogue (`BUILD.md` L256–259). Do not copy notebooks.

### 2.1 What the model sees

Prompt order is a stable head, then a volatile tail (`goal.py` L13–17, L1605–1611; `ARCHITECTURE.md` L27–31):

1. System prompt from a versioned asset (`prompts.current("planner")`). The `contracts` step stores `{name: {version, sha256}}` once (`goal.py` L3352–3360).
2. Goal text.
3. Mission context (files, mentions) from the service (`service.py` L389–400).
4. Tool lines.
5. `_evidence_block` (`goal.py` L485–494):
   - **Decisions**, verbatim, outside the memo (`_decisions`, `goal.py` L469–482). Compaction must not drop an answer or the model asks again.
   - **Memo** of folded older observations.
   - **Evidence since `memo.covered`**, each observation clipped on its own (`_evidence_lines`, `goal.py` L444–457).

`_view` strips `full` from the planner’s observation. Grounding and `read_observation` still see it (`goal.py` L265–278). Sub-agent observations show the report fields, not the child’s working. A lane answer is clipped at `LANE_VIEW_CHARS = 1_500` (`goal.py` L268–275, L356).

`_clip` caps one observation at `OBS_CHARS = 4_000` (`goal.py` L129). Forecast tools copy a `delivered` subset so the clip cannot hide the actual result behind a long first key (`goal.py` L281–315). That bug class matters for Posthumous: if the citation span is not in the prefix of a packed evidence unit, the model will cite something else.

Pins rebuilt from the ledger on every step, so compaction cannot drop them: state card (`goal.py` L1425), playbooks already read (`goal.py` L1451), forecast health (`goal.py` L1654), outside-source block (`goal.py` L1770). Posthumous equivalent: re-inject policy clauses, disclosure, and the approved evidence manifest every call. Do not trust a summary to keep them (`durable_runtimes_research.md` L122–135).

### 2.2 Compaction and “cut to fit”

Constants (`goal.py` L129–135):

| Name | Value | Meaning |
| --- | --- | --- |
| `VIEW_CHARS` | 32_000 | Uncompacted observations before a fold |
| `KEEP_RECENT` | 6 | Newest observations never folded |
| `MIN_FOLD` | 3 | Do not fold a smaller batch unless the view exceeds `HARD_VIEW_FACTOR` (2.5) × `VIEW_CHARS` |
| `MEMORY_CHARS` | 20_000 | Hard cap on memo text |
| `ASKS_KEEP_CHARS` | 2_000 | Head kept on a cut. Comment: the ASKS section |
| `STUB_CHARS` | 240 | One stub line (`goal.py` L1913) |
| `ROLLUP_CHARS` | 600 | The cut marker (`goal.py` L1939) |

`_compact` (`goal.py` L1960–1990), called at the top of every loop iteration (`goal.py` L3381–3383):

- Fold only observations older than the newest `KEEP_RECENT`, and only when their clipped size exceeds `VIEW_CHARS`.
- **Not a part boundary:** deterministic stubs. No model call (`_stub`, `goal.py` L1921–1936). A stub keeps tool name, short args, a few result fields, and the step number so `read_observation` can page the full ledger result.
- **Part boundary** (`i > 0 and i % seg_len == 0`): one stored step `compact:{tag}:{cut}` whose body is `brain.write(_compact_messages(...))` (`goal.py` L1905–1910, L1979–1982). Resume reads that step.
- If `len(text) > memory_chars`: keep `text[:keep_head]` with `keep_head = min(ASKS_KEEP_CHARS, memory_chars // 3)`, then `_rollup` of the middle, then the tail (`goal.py` L1984–1988).
- `_rollup` (`goal.py` L1943–1957) names the step range and the tool counts. It does **not** say only “[middle of the memory cut to fit]”. The full record stays in `history` and in the ledger. The comment at `goal.py` L13–17: only the **view** is compacted. Grounding and stall detection use the full history.

`agent_notes` survive compaction. One scope per agent (`store.py` L613–625). The brief tells the child to put decisions, run ids, and open questions in notes because it does not see the parent transcript (`goal.py` L2752–2754).

The compactor prompt is a versioned asset (`prompts.current("compactor")`). Research note: LLM compaction drops constraints (`durable_runtimes_research.md` L107–135). Prophet’s defence is the verbatim decision list plus ledger pins, not the summary.

### 2.3 What persists

| Persists across crash and compaction | Does not |
| --- | --- |
| Events, steps, tool results, questions, notes, board, source numbers | In-process `history` until rebuilt from steps |
| Memo text, once the `compact:*` step committed | A memo that existed only in RAM |
| `answer_json` | `draft_text` (display only) |
| Budget JSON including `segment` | Monotonic deadline (recomputed each `run`) |
| Prompt version hashes in the `contracts` step | Provider KV cache |

`read_observation` pages a stored result by step. The planner’s view is the clip; the ledger holds the full tool result (`runner.py` L84; `goal.py` L372). `FULL_KEEP_CHARS = 200_000`: a summary’s sibling `full` is kept on the observation only under that size; the tool ledger still holds the canonical result (`goal.py` L369, L2281–2285).

### 2.4 Sub-agents and lanes

**Types** (`agents.py` L22–95): `general`, `researcher`, `analyst`, `modeler`, `verifier`, `principal_analyst`, `data_scientist`. Each has a tool allowlist, playbooks, `steps` (10–14), and a role prompt. `allowed()` intersects with the mission’s tools. A type cannot widen the parent (`agents.py` L108–112). `notes` is added for every agent (`agents.py` L9–10, L31).

**Caps:** `MAX_PARALLEL = 4` (`agents.py` L18), `MAX_AGENTS = 24` (`agents.py` L19). Lanes: `MAX_LANES = 50`, `MAX_LANE_AGENTS = 150`, `DEFAULT_WORKERS = 12` (`lanes.py` L40–42). Depth is 1. A child cannot delegate or start lanes (`goal.py` L229, L2886–2887; `lanes.py` L230–231).

**Isolation** (`goal.py` L2803–2879; `subagents_architecture.md` L135–144):

- Own `GoalConfig`: `max_iterations = agent.steps`, `depth = 1`, `tag = d1.{agent_id}`, own memo, own history.
- Seed: if `resume`, the prior sub-agent’s `evidence`; else the lead’s last `SEED_RESULTS = 12` successful tool results, marked `seeded` (`goal.py` L2779–2787, L2832–2835). Pointers, rejections, and repeats are left out.
- Brief is the only task text (`_brief`, `goal.py` L2736–2757). It states the task, the return shape, the claim line format, and “you do not see the lead’s conversation”.
- Tool list is the type’s tools, or the brief’s explicit tool names if those exist on the mission (`goal.py` L2810–2816). A live bug: analyst lanes were asked to download with a type that had no download tools. The brief’s list is now taken from the mission catalogue.
- Calls run with `ctx.lane = "delegated"` (`goal.py` L2846–2851). Lead cap and delegated cap are separate (`runner.py` L162–173). `DELEGATED_CALLS = 14 * 24` (`runner.py` L45–47). A lane fan-out adds `LANE_CALLS (24) * n` to `max_delegated_calls` (`lanes.py` L44, L253–256).
- Child steps are top-level ledger steps on the branched index. They are not nested inside one parent step (`goal.py` L2844–2845).

**What returns to the lead** (`goal.py` L2861–2878): one observation `{kind: subagent, agent_id, status, answer, reason, files, evidence, findings, figures, unverified?, claims?}`. The lead’s planner view drops `evidence` (`_view`). Grounding still walks `evidence` (`grounding.py` L326–328). Figures are checked with `unverified(value, sub_history, "")` so a number copied from the brief does not count (`goal.py` L2859–2873). Claims are verified in a ledger step.

A child with an empty answer is `not_met`, not `partial` (`goal.py` L2854–2857).

**Lanes** (`lanes.py` L1–27, L227–303): the lead waits. Each lane is `_one_agent` with a board tool. Board kinds: `finding | question | answer | claim | note` (`lanes.py` L47). `claim` is first-writer-wins on a normalised topic (`lanes.py` L80–90). Posts carry the tool idempotency key, so a retry does not post twice (`store.py` L646–658). Identical read-only web calls are answered from `tool_done_elsewhere` (`lanes.py` L49, L110–124; `store.py` L695–706). A lane cannot `ask_user`; it posts to the lead (`lanes.py` L202–208; `goal.py` L3463–3465). One lane’s `BudgetExceeded` (except mission `max_seconds`), or a generic exception, becomes that lane’s result. `Cancelled`, `LeaseLost`, `OutcomeUnknown`, `Paused`, and mission-deadline `BudgetExceeded` stop the fan-out after every lane has settled (`lanes.py` L271–297).

**Repeat suppression** (`goal.py` L614–656): an identical `(tool, canonical args)` already in history is not sent. The observation is `repeat_of` plus the earlier error or result. Web tools are **not** exempt inside one mission (`WEB_TOOLS`, `goal.py` L549–556). `sandbox_python` is “pure”: identity is tokenised code (comments and layout dropped) plus sha256 of carried files the code can read (`goal.py` L571–612). Reads (`analyst_skill`, `notes`, `read_observation`) are exempt (`REPEAT_EXEMPT`). A non-pure, non-web call **after** a later sandbox cell is run again, because the cell may have changed files (`goal.py` L628–635). The repeat note is derived from history, so resume takes the same path (`test_r3_runtime_repeat.py`).

### 2.5 Budgets and checkpoints

`GoalConfig` (`goal.py` L224–243):

- `max_iterations = 200` steps per part. `end = max_iterations * (segment + 1)`. Earlier parts replay.
- `stall_window = 3`.
- `tool_budget` from `budget.max_tool_calls`. Default mission budget is only `max_seconds: 1800` (`service.py` L39). The lead cap is removed on resume (`service.py` L422). Sub-agent calls still have `max_delegated_calls`.
- `segment` increments on Continue (`service.py` L611).

Loop (`goal.py` L3374–3383, L3818–3855): when the part’s last step is reached, or the tool allowance is spent, and the goal is not met, return `status: checkpoint` with draft and `memory`. `BudgetExceeded` in the runner sets mission status `checkpoint`, event `mission.checkpoint`, releases the lease (`runner.py` L304–312). That is not a failure. Continue replays stored steps and starts the next segment.

`NimBrain` (`goal.py` L4198–4274): if fewer than `MIN_CALL_S = 45` seconds remain, raise `BudgetExceeded("max_seconds")` **before** the HTTP call. A provider `NimError` or `Exhausted` becomes `BudgetExceeded("model_service")`, a checkpoint, not `failed`. The failed call was not stored, so Continue retries it (`goal.py` L4269–4274).

Auto-continue (`service.py` L490–539): if status is resumable and `auto_continued < auto_continue` (`AUTO_CONTINUE_PARTS = None`, meaning no cap, `service.py` L44), the service starts the next part itself, tops up delegated calls, and emits `mission.auto_continue`. A `model_service` checkpoint waits `min(60 * 2^used, 300)` seconds first (`service.py` L50–52, L524–539). Posthumous should **not** auto-continue an open agent. A memorial turn ends.

Repair allowance: one grant of `REPAIR_CALLS = 8` when a blocked answer meets a spent tool budget (`goal.py` L164, L3693–3708). Posthumous spec is one repair then abstain (`BUILD.md` L428–431), not eight more tool calls.

### 2.6 Stall detection

`_stalled` (`goal.py` L2673–2694), window default 3:

- Drop `rejected` observations. They are not calls.
- `ERROR_STALL = 8` identical failures in a row → stalled (`goal.py` L2352).
- Near-duplicate sandbox cells (`NEAR_SIMILARITY = 0.85` Jaccard of row tokens or word shingles) or stale runs of length ≥ window → stalled (`goal.py` L2416–2417, L2684–2687).
- Else the last `window` tool progress keys are equal, or (window ≥ 3) they alternate between two keys.

Progress key (`goal.py` L2365–2396): a `repeat_of` observation carries the earlier key. A sandbox cell that printed or wrote files is hashed on ok flag, normalised stdout/stderr (run ids replaced), and output paths plus sha256 — **not** on the code. Anything else uses the full signature.

`_stall_notice` fires after `STALL_NOTICE_REPEATS = 1` (`goal.py` L2359–2370, L2657–2670) so the planner is told the result already exists one step before the stop.

First stall on the lead, if a checklist item remains and no `stall_rescue` yet: append `stall_rescue` and continue (`goal.py` L3554–3562). Else up to `MAX_PIVOTS = 2` strategy changes (`goal.py` L163, L2716–2724, L3563–3565). Then an eval+compose of a **partial** answer, still passed through claim checks (`goal.py` L3566–3608). Empty text returns `stalled`.

Posthumous mapping: a verifier that fails the same check twice is not a cue to search the web. It is abstain (`BUILD.md` L430–431).

### 2.7 The finish / verify loop (what to copy, bounded)

When the planner says `finish`, or the part ends (`goal.py` L3626–3855):

1. Premature finish with checklist items left: refuse up to `MAX_PREMATURE_FINISHES = 2` before the evaluator runs (`goal.py` L169, L3614–3625). Forecasting-only.
2. Evaluator (`eval` step) returns `met | not_met | impossible`. One evaluator question per run, then a second eval (`goal.py` L3644–3653).
3. `met` with no answer text: compose, or return partial.
4. Deterministic `contracts.check_evidence` failures: send back to the planner while `_may_block_again` (`goal.py` L2697–2713). Stop when the same failing **set** repeats `SAME_BLOCKS_TO_STOP = 2` times, or after `MAX_CONTRACT_BLOCKS = 5`. Then the answer leaves `partial` (`goal.py` L158–162, L3709–3718).
5. `snap` corrects a large-figure transcription slip. It does not argue (`goal.py` L3719).
6. `contracts.check_answer`: up to `CLAIM_REWRITES = 2` composer rewrites (`goal.py` L168, L3724–3757). Still failing → `partial` with `contract_failures`. Do not ship as met.
7. `unverified(answer, history, goal)`: up to `MAX_CORRECTIONS = 2` “go gather” rounds, then **one** repair compose (`goal.py` L151, L3763–3787). Still unmatched → `partial` with `unverified` list (`goal.py` L3800–3803).
8. `not_met` finishes: count rejections. At 3, one pivot. At `MAX_REJECTED_FINISHES = 5`, write a partial answer (`goal.py` L170–171, L3824–3846).
9. After `_run`, `goal_program` runs outside-context checks and `_ground_result` on **every** exit, including stalled and checkpoint (`goal.py` L4092–4117, L4171–4195). A `met` result with unmatched figures or a missing file is downgraded to `partial`.

Posthumous already specifies the safe subset (`BUILD.md` L415–435, L450–462): plan → retrieve → structured claim plan → verify → **one** repair → abstain or partial. Do not port steps 1, 4’s five blocks, or 8’s five rejected finishes.

---

## 3. Grounding, claims, provenance

Three layers. None of them trusts the model.

### 3.1 Provenance guard (before a number is invented)

`sandbox_tool.invented_source_reason` (`sandbox_tool.py` L29–56) and `stand_in_reason` (`sandbox_tool.py` L58–76). The goal loop calls `stand_in_reason` before `sandbox_python` runs (`goal.py` L3523–3527). The guard is text detection, not a proof (`sandbox_tool.py` L29–30).

Refuse when all of these hold:

- Code matches `np.random` / `random.*` / `default_rng` **or** a list of **20 or more** numeric literals (`GENERATES_NUMBERS`, `TYPED_NUMBERS`).
- And (`invented_source_reason`) the code names a source acronym (`NOAA|GML|NASA|ABS|...`, case-sensitive) or a named body (`https?://`, “world bank”, “bureau of statistics”, …).
- And the code does not read `in/` or `read_csv` / `load_series` / `pl.query`.
- `stand_in_reason` adds: the code says synthetic/placeholder/dummy/fake/mock/stand-in, and the goal does not itself ask for synthetic or test data.

Allowed: random numbers that name no source; a bootstrap that reads an uploaded file (`test_provenance_guard.py` L59–91).

**Port:** Posthumous has no analyst sandbox. The same rule is: the model may not emit a biographical number, date, name, or quote that is not in the packed approved spans. Do not let a “style example” or a chain-of-thought string become evidence. `grounding._typed_numbers` (`grounding.py` L242–266) is the matching defence for echoed text: numbers that appear only inside string literals of the model’s own code, and that no earlier tool output contained, are blanked out of sandbox stdout before the figure check (`_scrubbed`, `grounding.py` L297–303; applied in `_observed` when `tool == sandbox_python`, `grounding.py` L320–324). A number the model typed into a ledger line and then “measured” by printing it does not ground itself.

`questions.synthetic_substitute_problems` refuses an option that offers invented data (`questions.py` L203–256). Port as: never offer a fabricated memory as a choice.

### 3.2 `claims.py` — quote and value against a stored page

A claim is data. The report cannot set `status` (`claims.py` L47, L64–65, L76). Fields: `value, unit, as_of, entity, source_id, url, quote, locator, snapshot_sha256, method` (`claims.py` L28, L35–48).

Parse: lines matching `CLAIM | key=value | ...` (`claims.py` L30–32, L58–86). Unknown keys ignored. At most `MAX_CLAIMS = 30`.

`verify_claim` (`claims.py` L111–142), in order:

1. No page text → `unverified` “no cached page text”.
2. `snapshot_sha256` set and different from the stored page sha → `unverified` “the page changed”.
3. Empty quote → `unverified`.
4. Empty value → `unverified`.
5. `quote_in_page` is false → `unverified`.
6. Value literal not inside the quote → `unverified`. The literal must not sit inside a longer number (`_literal_matches`, `claims.py` L89–92): `78.5` is not in `178.5`.
7. Value appears more than once on the page and `locator` is empty → `ambiguous`.
8. Locator set but not in the 400 characters before the quote or inside it (`LOCATOR_WINDOW`, `claims.py` L27, L95–108) → `unverified`.
9. Else `verified`.

`quote_in_page` (`research/passages.py` L171–177): collapse whitespace, fold typographic quotes and dashes, **keep case and punctuation**. A changed word fails.

`check_report_claims` (`claims.py` L209–239): URL from the claim or from the source id in the sub-agent’s own tool evidence. If one id mapped to several URLs (the old per-call S1 bug), pick the page that contains the quote (`claims.py` L171–200). Snapshot sha is the sha the tool result recorded (`_registry`, `claims.py` L145–168). No model call. The lead reads statuses from the ledger step (`claims.py` L13–14; `goal.py` L2874–2878).

Mission-wide source numbers (`store.py` L660–678; `goal.py` L2295–2335): one `S{n}` per URL for the whole mission. The first sighting wins. This exists because per-call numbering made `S1` a different page in every call, and the quote check read the wrong page.

**Port to the claim verifier** (`BUILD.md` L369, L450–462):

- Proposition carries `segmentId`, quote, and offsets. Code checks the quote is the approved segment text at those offsets (whitespace-normalised, case kept).
- The value literal must occur inside that quote, not merely somewhere in the corpus (`claims.py` L135–136). This is the “right number, wrong source” bug the module cites (`claims.py` L5–8).
- If the span’s `content_hash` or version ≠ the hash stored when the proposition was built, the claim is unverified (`claims.py` L126–127). Snapshot publish does not freeze authorisation: re-check live epoch anyway (`BUILD.md` L275).
- A string that appears in two segments is `ambiguous` until a locator (segment id + offsets) picks one (`claims.py` L137–139).
- Status is written by the verifier, never by model JSON (`claims.py` L47).
- Cap the list (`MAX_CLAIMS`). A silent truncation is a bug; record that the list was cut (`claims.py` L26).

### 3.3 `grounding.py` — every figure in the answer must be printed in evidence

Module contract (`grounding.py` L1–11): pull numeric tokens from the answer and from evidence+goal. A figure matches when some evidence number is within half a unit of the last written digit. `1,205` does not match `1,204`. A percent also matches a fraction (`0.12` for `12%`). The check lists unmatched figures. It does not rewrite them. The loop asks for a rewrite.

**Tokenisation**

- `_NUM` (`grounding.py` L20): optional minus, digits with commas, optional decimals, optional `%` or a scale suffix that touches the digits (`27.9k`, `1.2m`, `3.4bn`). `5 min` and `12 km` are not millions. Not inside a longer word. Not an ordinal suffix.
- Scales (`grounding.py` L21, L41–43): k=1e3, m=1e6, bn=1e9.
- Dates and times are blanked first (`_DATE`, `_DAY_MONTH`, `grounding.py` L23–34, L184–192) so `2026-01-19` is not three figures.
- Labels blanked in the answer (`references=True`) and **not** treated as claims (`_drop_labels`, `grounding.py` L135–149): list markers, `95% CI` / percentile names / `P10`, conventional `p < 0.05` (not `p = 0.05`), identifier phrases (`week 12`, `rows 60 through 66`), catalogue numbers (`ABS 5368.0`).
- Reference labels only on answer text (`_drop_reference_labels`, `grounding.py` L171–176): season ranges `2026-27` when years are consecutive, HTTP status codes, citation brackets, `` `file > column` `` purity labels. Evidence keeps them, because a JSON list `[360, 365]` is real figures (`grounding.py` L184–186).
- Table row indexes `1, 2, 3...` in the first column are blanked (`grounding.py` L56–70).

**Evidence pool** (`evidence_text`, `grounding.py` L331–335): goal text + `_observed` + `_computed`.

`_observed` (`grounding.py` L306–328) yields tool `result` and `full`, user answers, and a sub-agent’s **tool evidence**. It does **not** yield tool arguments, rationale, the planner’s words, or a sub-agent’s written answer. A figure in the model’s own report is not evidence (`grounding.py` L307–310). Superseded tool results are skipped (`superseded_by`). Sandbox stdout is scrubbed of typed-only numbers.

`_as_text` uses spaced JSON separators (`", ", ": "`). Compact JSON would read `[360,365,370]` as one thousands-grouped number (`grounding.py` L217–222).

**Match** (`unverified`, `grounding.py` L351–393):

- Pool values are absolute values times scale.
- Skip a bare year token (`2026`).
- Match if any pool value is within `0.5 * 10^-decimals * scale` (`_near`, `grounding.py` L213–214), or the percent’s fraction form at `decimals+2`.
- A scale word that is actually a unit (`5m` metres) matches a printed `5`.
- A probability complement matches: `0.39` matches printed `0.61` because `1 - 0.61`, only for values in `(0, 1)` or percents in `(0, 100)` (`grounding.py` L372–376).
- An approximated token (`~`, `about`, `roughly`, … in the 30 characters before it) matches within `APPROX_TOLERANCE = 0.01` (`grounding.py` L200–210, L378–380). An unmarked figure does not get that tolerance.
- Then append `entity_row_mismatches`, `untraced_dates`, and table-cell mismatches. A number that matched the bag can still fail the row check.

**Entity rows** (`grounding.py` L1097–1359): a markdown table row whose cell is an entity name (`team`, `name`, `club`, …) is checked against **that entity’s** scalars and printed lines, not the global bag. Boston 13–5 does not pass because 13 and 5 exist on another row. A row whose entity has no record is left to the bag check. Series lists are used only when the header names a path/week/round (`_PATH_HEADER`).

**Source-bound lines** (`source_bound_mismatches`, `grounding.py` L1279–1319): a line that cites a domain followed by a date, “latest”, or “undated” must find each figure in text fetched from that host (or a parent/child host). A domain nothing was fetched from supports no figure. Years are skipped. Used on outside-context bullets (`goal.py` L3994–3996).

**Dates** (`untraced_dates`, `grounding.py` L403–434): an ISO date in a sentence about a shift, break, peak, or similar must appear in evidence, unless the sentence is “as of” or the date is on/after the run’s stored today. A “read on” date after today is always untraced.

**Snap** (`grounding.py` L437–496), applied only on the met path before the final figure check (`goal.py` L3719–3722):

- Only unmatched tokens.
- Printed pool: non-percent, scale 1, **with decimals**. Whole printed numbers are never snap targets (`10,001` ≠ `10,000`).
- Value ≥ `SNAP_MIN = 1000`, tolerance `min(0.0005 * value, SNAP_MAX_ABS=1000)`. Exactly one printed neighbour → replace the token, preserving comma style and the written decimal count.
- A whole number under 1000 is corrected only when it is the truncating cut of exactly one printed decimal that rounds up to that integer (`198` from `198.77` only if every such printed value agrees).
- Dates and percents are not snapped.
- A footnote is appended by `snap_note` (`grounding.py` L499–502). The corrected digits are the printed ones, so the later figure check can pass.

**Do not snap biographical facts.** A memorial must not “correct” 1987 to 1988 because one record is close. Snap is a copying-slip tool for large measured figures. For Posthumous, leave the sentence unmatched and abstain or repair once.

**Narrative claims** (readers only; `contracts.check_answer` decides) (`grounding.py` L505–510):

- `unsupported_method_claims` (`grounding.py` L906–919): a sentence that says a treatment was tested/computed, and names winsorise/outlier, context truncation, changepoint, Prophet, z-norm, symmetric vs asymmetric, or covariate, but no successful call’s **arguments** carry the marker. `"symmetric"` does not match inside `"asymmetric"` (`_carries`, `grounding.py` L887–890).
- `unapplied_treatments` (`grounding.py` L929–953): “outliers were winsorised” requires the marker in code, not in a comment or in `control_lab` (which only tests). Hypotheticals (`would|could|might|if`) are skipped.
- `uncited_causes` / `drop_uncited_causes` (`grounding.py` L820–868): a shift attributed by “due to / reflects / because” or an event gloss, with no source id in the sentence, is removed and replaced with “(cause not established)” after rewrites fail.
- `negated` (`grounding.py` L527–529): a negation in the 25 characters before the match flips the claim. “no cycle” is not a cycle claim.

**Port of the narrative layer:** re-extract propositions from the **styled** text and reject any proposition that was not in the verified plan (`BUILD.md` L462). Prophet’s method-word lists are forecasting-specific. The algorithm is not: a claim verb plus an entity plus no approved span → reject. Negation in the same clause must not be dropped (`BUILD.md` L378).

### 3.4 Outside context and final downgrade

`_check_outside` (`goal.py` L3961–4009): in an “Outside context” section, drop a bullet whose quote is not in the cited host (`quote_found`, `grounding.py` L1267–1276: double quotes, ≥ 8 characters, accent-folded) or whose figures fail `verify_figures` / `source_bound_mismatches`. The note states the **count**, not the figures. Listing them put unsourced numbers back into the answer (`goal.py` L4005–4006).

`drop_stale_outside` (`goal.py` L4021–4064): drop a bullet whose source label date is more than `OUTSIDE_MAX_AGE_DAYS = 548` before today, or **after** today, or whose text says it is not an indicator.

`_ground_result` (`goal.py` L4171–4195): run `unverified` on both `answer` and `reason`. Attach `unverified`. If status was `met`, set `partial` and replace the reason. Same for a named file the answer claims that no run wrote.

`verify_figures` (`passages.py` L207–211) is the looser web check: years 1900–2100 and whole numbers under 10 are ignored; thousands separators and decimal commas are normalised. It does **not** check that the figure is attached to the right claim. `claims.verify_claim` and `source_bound_mismatches` do that job.

### 3.5 Text figures (model proposes, code keeps)

`research/text_figures.py` L1–13: the model proposes rows `(period, value, unit, entity, sentence number, exact quote)` against numbered sentences of a page. Code keeps a row only when the quote is in that sentence, a number in the quote equals the value, and the period parses. Conflicting values for the same period/unit/entity are **all** dropped. The proposal is stored so replay does not call the model again.

This is the closest Prophet pattern to Posthumous extraction (`BUILD.md` L369): candidate JSON with exact quote and offsets, then deterministic accept/reject. The LLM is not an authority.

---

## 4. Cancel, lost lease, streaming

### 4.1 Cancel

`POST /api/missions/{id}/cancel` → `MissionService.cancel` (`app.py` L666–669; `service.py` L549–560):

1. `request_cancel`: `cancel_requested=1` only if status is in `ACTIVE`. Returns false if not active; the caller returns the current status (`store.py` L347–352).
2. If this process has a live worker that is not `_exiting`, return `"cancelling"`. The worker sees the flag.
3. Else `_close_unleased` (`service.py` L562–579): in one transaction, if status is still active and no lease is live, cancel open questions and set status `cancelled`. If a lease is live, return `"cancelling"` and write nothing else. The holder records the cancel. This write does **not** go through the lease fence, so it does not raise `LeaseLost`.

The worker sees the flag in `_guard_time` (`runner.py` L150–154) on the next step or tool call, raises `Cancelled`, closes open questions, sets `cancelled`, releases the lease (`runner.py` L291–295).

A cancel that arrives while the run is pausing: `_after_pause` sees `waiting_user` and `cancel_requested` and closes the mission (`service.py` L478–480). Tests: `test_r6m_service_cancel.py` L52–105.

Cancel is cooperative. A tool call already inside `fn` runs until `fn` returns. The next `_guard_time` stops. There is no thread kill.

`NimBrain.bind(ctx._guard_time, ...)` (`goal.py` L4073–4084, L4229–4233) passes that checkpoint into the provider wait, so a cancel or a spent time allowance can abort a wait. `on_wait` emits `provider.waiting` at most every 20 seconds.

### 4.2 Lost lease vs cancel

| Event | Who writes next | Client-visible status |
| --- | --- | --- |
| Cancel flag, this runtime still holds the lease | This runtime, at next guard | `cancelled` |
| Cancel while another process holds a live lease | That process, at its next guard | `cancelling` until then |
| Lease expired and taken | The new owner. The old runtime returns `lease_lost` and writes nothing (`runner.py` L255–262) | Old run stops. New run’s status is whatever it sets |
| Answer while another runtime holds the lease | `answer_question` hits the fence, service maps `LeaseLost` → `LeaseHeld` 409 (`service.py` L591–593; `app.py` L378–379) | Conflict. Answer is not recorded |

`_store_budget` maps `LeaseLost` to `LeaseHeld` so the API does not have to know the fence (`service.py` L445–451).

### 4.3 Streaming to clients

Prophet does **not** use SSE or `EventSource`.

Token path:

- Only `brain.write` inside `reveal()` streams (`goal.py` L4221–4227, L4305–4314). `decide()` (planner, evaluator) is buffered schema JSON (`goal.py` L4316–4318).
- Deltas go to `on_text` → `store.set_draft` (`goal.py` L4085–4090, L4281–4303).
- Flush at most every `DRAFT_FLUSH_S = 0.08` s or `DRAFT_FLUSH_CHARS = 48` characters (`goal.py` L4199–4200, L4293–4296).
- `set_draft` does not bump `updated` and writes no event (`store.py` L392–400).
- At program start, `show("")` clears a draft left by a crash (`goal.py` L4090).
- After post-processing (grounding notes, code-written tables), `show(final)` pushes the text the person should see (`goal.py` L4162–4165).
- `set_answer` clears `draft_text` (`store.py` L389).

Client path (`web/src/lib/useMission.ts` L5–38, L83–88; `app.py` L361–366; `service.py` L633–671):

- `GET /api/missions/{id}?after={seq}&after_step={idx}`.
- First load is the full snapshot. Later polls merge events and steps by seq/idx. Status, progress, outcome, questions, and `draft` are replaced every time.
- Poll every **300 ms** while `created` or `running`, every **4 s** while `waiting_user`. Stop on a finished mission.
- `Turn.tsx` shows `mission.draft` only while the mission is working and no final answer text exists.

`snapshot` also returns open questions, answered questions, budget, and the latest `mission.progress` / `mission.checkpoint` events (`service.py` L633–671). Progress events are best-effort and must not fail the step (`goal.py` L2338–2349).

**Port (`BUILD.md` L493–506, L567–583):** do not stream unverified tokens. Prophet streams the composer draft **before** `_ground_result` downgrades it (`goal.py` L4096–4117 runs after the draft has already been flushed). That is acceptable for a forecasting lab UI and **forbidden** for a memorial (`BUILD.md` L462: “No unverified LLM tokens are streamed to viewer or TTS”). Stream `verified_utterance` only, after `assert_current_authority`. Use `generationId` so a barge-in or epoch bump can drop late frames (`BUILD.md` L506, L583).

Prophet’s draft flush intervals (80 ms / 48 chars) are a UI concern, not a durability concern. The durable record is the step, not the draft.

### 4.4 Idempotent HTTP

Answer route is 202 (`app.py` L368). A second answer of the same question is 409 (`store.py` L821–822 → `ValueError` → 409, `app.py` L376–377). Continue and answer-now are 202 and refuse a live lease (`service.py` L603–626). Create does not take an idempotency key: each call inserts a new mission id (`store.py` L329). Posthumous mutations must (`BUILD.md` L515).

---

## 5. Mapping and the Vercel shape

### 5.1 Mechanism map

| Prophet | Posthumous (`BUILD.md`) | Implement as |
| --- | --- | --- |
| `missions` row | `sessions` + one `turns` row per user send | Postgres. Session holds snapshot id, `policy_epoch` at open, viewer, mode |
| `missions.seq` in a notebook | `turns.seq` per session | Unique `(session_id, seq)` |
| No request idempotency key on create | `turns.request_id` and `Idempotency-Key` (`BUILD.md` L259, L515) | Unique `(session_id, request_id)`. Same key + same body hash returns the stored turn. Same key + different hash → 409 |
| Event log | `audit_events` + `outbox` + a turn event log for the client cursor | Audit is append-only. Outbox is for webhooks and media jobs. Client cursor reads a per-session `seq` |
| Step ledger (`plan`/`eval`/`repair` steps) | `model_runs` (`BUILD.md` L260–261) | One row per model role (planner, verifier, style, safety), status `started` then `done`. Replay returns `output_ref` |
| Tool-call ledger + `idem_key` | `workflow_jobs.idempotency_key` (`BUILD.md` L262) | Key = hash of `(subject, turn, job_type, canonical args, pipeline_version)`. Provider calls that can double-charge or double-speak use this |
| `outcome_unknown` | Do not deliver a second utterance | Job left `started` for a non-idempotent provider (TTS already opened, avatar frame sent) → `outcome_unknown`, no retry. Pure LLM step with no committed output may retry |
| `LeaseHeld` / `LeaseLost` / fence | One worker per turn; stale worker must not commit | Redis lock `turn:{id}` with TTL + fencing token stored on the turn row. Commit requires `lock_fence = turns.fence` |
| `policy` is not in Prophet | `policy_epoch` (`BUILD.md` L195–196, L434) | Re-read epoch after every provider return and immediately before delivery. Stale epoch → no insert into the client stream, cancel media |
| `cancel_requested` | `POST /sessions/{id}/interrupt` (`BUILD.md` L555) | Bump `generation_id`. In-flight steps check it before the next model call and before delivery |
| `waiting_user` + questions | Not a biography question to the viewer | Do not port `ask_user`. Uncertainty is `ABSTAIN` (`BUILD.md` L305, L458) |
| `draft_text` poll | `verified_utterance` events (`BUILD.md` L567–583) | No draft events. Optional `turn.processing` with no claim text |
| Compaction / memo / `ASKS_KEEP_CHARS` | “Retain last few turns and bounded summaries” (`BUILD.md` L439) | Viewer-scoped summary, marked conversation state, not biography. Re-check auth on every recalled evidence id. Pin disclosure + policy text outside the summary |
| Sub-agent isolated brief, depth 1, own budget | Typed roles with no tools (`BUILD.md` L412–413) | QueryPlanner, AnswerPlanner, ClaimVerifier, StyleComposer, SafetyClassifier are separate `model_runs`. Verifier sees evidence spans, not the planner’s scratch. No nested agents, no web, no filesystem |
| Lane board, 50 workers | Out of scope | One turn, one subject, authorised retrieval only |
| `unverified` + one repair + downgrade `met`→`partial` | `bounded_repair_once` then abstain (`BUILD.md` L428–431) | One repair `model_run`. Second failure → `PARTIAL` or `ABSTAIN`. Never `ANSWER` |
| `claims.verify_claim` | Claim verifier (`BUILD.md` L427, L460) | Quote in segment, value in quote, hash match, locator, status set by code |
| `grounding.unverified` bag + entity row | Re-extract claims from styled text (`BUILD.md` L462) | Every number, date, name, and quote in the final utterance must match the verified plan or an approved span. Else reject the utterance |
| `snap` | Do not port for biography | A near number is still a wrong memory |
| Provenance guard | No invented stand-in memory | Refuse propositions with no segment id. Style examples are untrusted data (`BUILD.md` L400) |
| `source_ids` stable S-numbers | Server-built citation tokens (`BUILD.md` L311) | The model never invents `assetId`/`segmentId`. The server maps them |
| Checkpoint / auto-continue | Turn ends | No `auto_continue`. A new user message is a new `request_id` |
| `agent_notes` | Do not become subject memory | Viewer input is session context only (`BUILD.md` L438) |
| Orphan sweep | Workflow retry + Redis TTL | A dead function’s lock expires. The workflow step replays from the last `done` model_run |
| SQLite `BEGIN IMMEDIATE` | Postgres transaction | The turn commit, the outbox row, and the epoch check are one transaction |
| Poll 300 ms | WSS / WebRTC (`BUILD.md` L502) | Text can be WSS. Voice/avatar are server-driven from verified utterances |

### 5.2 What runs where

| Piece | Choice | Why |
| --- | --- | --- |
| Session, turn, model_run, job, outbox, audit | **Neon Postgres** | Durable, multi-instance, RLS by `workspace_id` (`BUILD.md` L200). SQLite WAL is one host (`ARCHITECTURE.md` L8–10) |
| Turn lease, generation lock, rate counters | **Upstash Redis** `SET key token NX PX <ttl>` | Vercel functions are many processes. Prophet’s in-process `_owned` map does not exist. Renew with a Lua compare-and-expire so a non-owner cannot extend. Store the token on `turns.fence` |
| Text turn: planner → retrieve (code) → verifier → one repair → style → safety → epoch check → commit | **Vercel Workflow** (`workflow` package), one step per `model_run` | A function can die after a paid call. The step’s return value is the replay source, same rule as `ctx.step`. Retrieval and quote checks are deterministic steps (no model) |
| Short text turn that always finishes inside one function | Plain idempotent route is enough **only if** every model call is committed to `model_runs` **before** the next call, and delivery checks epoch in the same transaction as the turn row | If you cannot guarantee that, use Workflow. Do not keep the result only in memory |
| TTS, avatar, provider webhooks | **Workflow** + `workflow_jobs` | These outlive the HTTP request. Idempotency key on the provider call. Webhook dedupes provider event id (`BUILD.md` L565) |
| Evidence retrieval | Ordinary code in a step. Not an agent | `BUILD.md` L412 |
| Client stream | WSS events from the outbox **after** commit | Do not tail the model socket |

Lease TTL: Prophet uses 300 s and renews on each step (`runner.py` L253; `store.py` L441). On Vercel, set the Redis TTL to a small multiple of the step budget (for example 60 s) and renew at the start of each step. A dead isolate loses the lock without a sweep thread. Prophet needs a sweeper because the lease row lives in the same database as the work and a dead process leaves `running` (`service.py` L96–98). Redis expiry removes that thread.

Fencing: Redis `SET NX` alone is not the fence. After acquire, increment `turns.fence` in Postgres and store that integer in Redis. Every commit does `UPDATE ... WHERE id=? AND fence=?`. A stale worker’s commit matches 0 rows (`store.py` L402–433 is the same idea: caller, memory owner, and database owner must all match).

`outcome_unknown` for a workflow step: if the step record is `started` and the activity is not idempotent, the workflow stops the turn as `BLOCK` or a system error and does not call the provider again. If it is idempotent (LLM with the same prompt hash, no side effect), retry with the same idempotency key and store the first `done` output only (`store.py` L584–591).

### 5.3 SQL

These tables sit beside the logical schema in `BUILD.md` L205–268. They do not replace `claims` / `claim_evidence` (those are the approved biography). They are the **turn ledger**.

```sql
-- Session. policy_epoch is the epoch at open. Live checks read subjects.policy_epoch.
create table sessions (
  id uuid primary key,
  workspace_id uuid not null,
  subject_id uuid not null,
  viewer_id uuid not null,
  snapshot_id uuid not null,
  policy_epoch bigint not null,
  requested_mode text not null,
  effective_mode text not null,
  state text not null check (state in (
    'open', 'running', 'idle', 'suspended', 'closed', 'revoked')),
  generation_id bigint not null default 0,
  created_at timestamptz not null,
  expires_at timestamptz not null
);

-- One user send. request_id is the Idempotency-Key.
create table turns (
  id uuid primary key,
  workspace_id uuid not null,
  session_id uuid not null references sessions(id),
  seq bigint not null,
  request_id text not null,
  request_hash text not null,
  input_ref text,
  output_ref text,
  response_class text check (response_class in (
    'ANSWER', 'PARTIAL', 'ABSTAIN', 'BLOCK', 'ORIGINAL_PLAYBACK')),
  evidence_manifest jsonb not null default '[]',
  policy_epoch bigint not null,
  generation_id bigint not null,
  state text not null check (state in (
    'accepted', 'running', 'verified', 'delivering', 'completed',
    'cancelled', 'outcome_unknown', 'blocked', 'failed')),
  fence bigint not null default 0,
  cancel_requested boolean not null default false,
  created_at timestamptz not null,
  unique (session_id, seq),
  unique (session_id, request_id)
);

-- Prophet steps. status moves started -> done. First done output wins.
create table model_runs (
  id uuid primary key,
  workspace_id uuid not null,
  subject_id uuid,
  turn_id uuid not null references turns(id),
  step_idx integer not null,
  task text not null,
  model_version text not null,
  prompt_version text,
  config_hash text not null,
  input_manifest_hash text not null,
  output_ref text,
  output_json jsonb,
  status text not null check (status in ('started', 'done', 'failed')),
  latency_ms integer,
  resource_units jsonb,
  created_at timestamptz not null,
  unique (turn_id, step_idx)
);

-- Prophet tool_calls. idempotency_key is the primary key.
create table workflow_jobs (
  id uuid primary key,
  workspace_id uuid not null,
  subject_id uuid not null,
  turn_id uuid references turns(id),
  step_idx integer,
  job_type text not null,
  idempotency_key text not null unique,
  args_hash text not null,
  state text not null check (state in (
    'started', 'done', 'failed', 'outcome_unknown', 'cancelled')),
  attempts integer not null default 0,
  progress jsonb,
  result_json jsonb,
  error_code text,
  idempotent boolean not null default false,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

-- Client and worker events. seq is per session, allocated in the same transaction as the change.
create table session_events (
  session_id uuid not null references sessions(id),
  seq bigint not null,
  turn_id uuid,
  kind text not null,
  payload jsonb not null,
  policy_epoch bigint not null,
  generation_id bigint not null,
  occurred_at timestamptz not null,
  primary key (session_id, seq)
);

-- At-least-once delivery of verified utterances and provider jobs.
create table outbox (
  id uuid primary key,
  workspace_id uuid not null,
  aggregate_id uuid not null,
  event_type text not null,
  event_version integer not null,
  payload_ref text,
  policy_epoch bigint not null,
  generation_id bigint not null,
  created_at timestamptz not null,
  published_at timestamptz
);

create index session_events_turn on session_events (turn_id, seq);
create index outbox_unpublished on outbox (published_at) where published_at is null;
create index jobs_turn on workflow_jobs (turn_id, step_idx);
```

Commit rule, one transaction:

1. `select policy_epoch from subjects where id = ? for update` (or the workspace epoch).
2. Require `turns.fence` equals the Redis token’s fence, `turns.generation_id` equals the current generation, `turns.cancel_requested` is false, and `turns.policy_epoch` was checked against the live epoch.
3. Insert `model_runs` / final `turns` state / `session_events` / `outbox` together.
4. A worker that lost the fence inserts nothing (`runner.py` L255–262).

Idempotent replay rule, matching `finish_step` and `tool_set`:

```sql
insert into model_runs (..., status, output_json)
values (..., 'done', $output)
on conflict (turn_id, step_idx) do nothing;

update workflow_jobs
set state = $state, result_json = $result, updated_at = now()
where idempotency_key = $key and state <> 'done';
```

If the step row exists with `status = 'done'`, return `output_json` and do not call the model (`runner.py` L175–185, L199–200). If a job is `started` and `idempotent = false`, set the turn to `outcome_unknown` and do not call again (`runner.py` L203–204).

Redis keys (not SQL):

- `lease:turn:{turn_id}` → fencing integer, PX TTL, value compared on renew.
- `lock:session:{session_id}` → one running turn per session (Prophet’s one active mission per notebook, `store.py` L334–337).

---

## 6. What not to port

| Leave behind | Why |
| --- | --- |
| The open goal loop (`max_iterations = 200`, auto-continue, checklist, harness plans) | `BUILD.md` L410: no privileged autonomous agent. A turn is a fixed pipeline |
| TimesFM, backtests, horizons, baselines, 15% bar, `FORECAST_GOAL`, `contracts.progress` | Forecasting domain (`CLAUDE.md` L7–10, L57). A memorial does not forecast the person |
| Sandbox Python, `prophet_lib`, carry-files, run folders | No analyst code execution. The provenance guard’s *rule* (no invented numbers) stays; the sandbox does not |
| Lanes, board, 50-way fan-out, `MAX_LANE_AGENTS = 150` | Cost and cross-talk. Retrieval is a deterministic service (`BUILD.md` L412) |
| Nested delegation and agent types (`researcher`, `modeler`, …) | Roles in Posthumous are single-task and toolless (`BUILD.md` L412–413). Depth-1 isolation is the idea to keep, not the roster |
| `ask_user`, high-risk questions, option repair | The viewer does not settle biographical facts. Missing evidence is abstain (`BUILD.md` L458) |
| Snap of near numbers (`SNAP_TOLERANCE`) | A close date or count is a different memory. List it as unverified |
| SQLite WAL, `BEGIN IMMEDIATE`, one `RLock`, in-process `_owned`, 30 s sweeper thread | Vercel has no long-lived process and no shared memory (`service.py` L77–87). Postgres + Redis |
| `draft_text` polling of unverified composer tokens | `BUILD.md` L462. Verify, then stream |
| Notebooks, derived tables, rewinds, forks, dataset mounts | Prophet workspace. Posthumous has assets, snapshots, grants |
| `source_ids` over web URLs | No web research in a turn (`BUILD.md` L369, L412). Citations are segment ids |
| Licence-wording and TimesFM gates | Research-use rules for Prophet weights (`CLAUDE.md` L50–54). Not a product rule |
| Stall rescue via another analyst, pivots, `REPAIR_CALLS = 8` | Unbounded repair. Spec is one repair (`BUILD.md` L428–431) |
| `tool.observe` compaction of scientific arrays, `delivered` keys for forecasts | Domain summaries. Evidence packing has its own budget (`BUILD.md` L445) |
| Global `events.seq` autoincrement across missions | Use per-session `seq` so a client cursor cannot observe another session |
| Treating a model’s written answer as evidence (`grounding.py` L307–310) | Keep this **invariant**, but do not port the history-walking implementation that assumes tool observations |
| Synthetic-number labelling in the UI | Prophet must label synthetic vs measured (`CLAUDE.md` L48–49). Posthumous must not generate the memory at all |

Keep these invariants, in Posthumous words:

- A finished model run is never re-executed (`CLAUDE.md` L44–47).
- A non-idempotent job left `started` is `outcome_unknown`, not a retry (`CLAUDE.md` L44–45).
- Replay reads the ledger. It does not call the model again for a done step.
- The verifier sets claim status. The model does not (`claims.py` L47).
- Figures and quotes are checked against approved spans, not against the model’s previous sentence (`grounding.py` L331–335).
- A lost lock writes nothing more (`runner.py` L255–262).
- Authorisation is checked again immediately before delivery (`BUILD.md` L434). Prophet checks the lease there; Posthumous checks epoch, grant, and generation.

---

## 7. Tests the port must have

Names below are the Posthumous cases. The Prophet test that forced the behaviour is cited where one exists.

1. **Same `request_id`, same body hash, twice.** One `turns` row. The second response is the stored envelope. No second `model_run`.
2. **Same `request_id`, different body hash.** 409. No write. (`BUILD.md` L515.)
3. **Crash after `model_runs.status = started`, before `done`, step is a pure LLM call.** Resume calls the model at most once more, then stores `done`. A third resume returns the stored output and does not call.
4. **Crash after `started` on a non-idempotent job (TTS stream already opened).** Turn becomes `outcome_unknown`. Provider is not called again. Client gets no second utterance. (`test_runtime_durability.py` L105, L234.)
5. **`done` model_run is not overwritten** by a late worker. (`test_r6m_runtime_ledger.py` L28, L35.)
6. **Replay asks for a different `task` at the same `step_idx`.** Fail the turn. Do not return the other step’s output. (`test_runtime_durability.py` L322.)
7. **Two workers start the same turn.** One acquires the Redis lease. The other gets conflict and writes nothing. (`test_runtime_durability.py` L150; `test_r6m_service_leases.py`.)
8. **Lease expires, a second worker acquires, the first then commits.** First commit matches 0 rows. No event, no outbox. (`test_r6l_lease_fence.py`; `test_a_runtime_that_lost_its_lease_stops_and_writes_nothing`.)
9. **Lost lease is not stored as model evidence** and does not advance the verifier. (`test_r6k_lease_lost_propagates.py` L27.)
10. **Cancel sets `cancel_requested`.** The in-flight step finishes the current provider call only. The next step does not start. Outbox for that generation is not published. (`test_r6m_service_cancel.py`.)
11. **Cancel while no worker holds the lock.** Turn and open jobs become `cancelled` in one transaction. (`service.py` L562–579.)
12. **Cancel arrives as the turn is pausing between steps.** The turn does not sit `running` with nothing to resume. (`test_r6m_service_cancel.py` L105.)
13. **`policy_epoch` bumps after retrieval and before delivery.** Commit aborts. No `verified_utterance`. Queued TTS `cancel` is called. (`BUILD.md` L195, L434, L506.)
14. **`policy_epoch` bumps after the outbox insert but before the socket write.** Publisher re-reads epoch and drops the frame. (`BUILD.md` L583.)
15. **Stale `generation_id` after barge-in.** Late audio frames are discarded. The new generation does not replay interrupted audio. (`BUILD.md` L506.)
16. **Verifier rejects a number that appears in a different segment than the cited quote.** `unverified`. Not repaired into a true claim. (`claims.py` L135–136; the “right value, wrong source” case at `claims.py` L5–8.)
17. **Quote whitespace and curly quotes match; a changed word does not.** (`passages.py` L171–177.)
18. **Value occurs twice in the span and no locator.** Status `ambiguous`, not `verified`. (`claims.py` L137–139.)
19. **Segment hash differs from the hash on the proposition.** `unverified`. (`claims.py` L126–127.)
20. **Model JSON sets `status: verified`.** The column stays whatever `verify_claim` computed. (`claims.py` L47, L76.)
21. **Bag of numbers: a figure in the answer matches some other span, but the sentence cites span A which does not contain it.** Reject. (`source_bound_mismatches`, `grounding.py` L1279–1319; entity rows L1322–1359.)
22. **Negated sentence (“he did not live in X”).** Must not verify as “lived in X”. (`grounding.py` L527–529; `BUILD.md` L378.)
23. **Style composer adds a new date or name.** Re-extraction fails. One repair. Still failing → `ABSTAIN` or `PARTIAL`, never `ANSWER`. (`goal.py` L3763–3803; `BUILD.md` L428–431, L462.)
24. **Repair loop does not exceed one model rewrite.** A third verifier failure does not call the model again.
25. **Unverified draft is not on the socket.** Only `turn.processing` (no claim text) and then `verified_utterance`. (`BUILD.md` L462. This is a deliberate break from `useMission.ts` L86–87 and `set_draft`.)
26. **Summary used as session context omits a grant limit.** The pinned policy block still contains it, and retrieval still enforces it. (`goal.py` L469–494; `durable_runtimes_research.md` L122–127.)
27. **Recalled evidence id from the summary is no longer in the viewer’s grant.** It is dropped before the planner sees it. The reply does not reveal that it existed. (`BUILD.md` L439, L446.)
28. **Viewer message is not inserted into `claims`.** (`BUILD.md` L438.)
29. **Two turns in one session overlap.** The second waits or conflicts until the first commits or the lock expires. (`store.py` L334–337.)
30. **Idempotency key stable across JSON key order.** (`canonical`, `store.py` L197–198; durability test L219.)
31. **Non-JSON model output (a date object, a class) is refused, not stringified.** (`to_json_value`, `runner.py` L97–128.)
32. **Clock sleep does not consume the turn budget.** Use a monotonic deadline inside the workflow step, and a separate wall-clock cap for the provider HTTP call. (`runner.py` L269–272.)
33. **Provider error mid-turn.** Completed steps stay `done`. The failed step is retried only if idempotent; otherwise `outcome_unknown` or a checkpoint the client can retry with a **new** generation, not a silent second answer. (`goal.py` L4269–4274.)
34. **High-risk topic (medical, will, cause of death) in the verified plan.** Response is archive/neutral or abstain, not first-person guidance. (`BUILD.md` L460.)
35. **Quote check uses the segment version in the snapshot, then live revocation removes it before delivery.** The utterance is not sent. (`BUILD.md` L275, L434.)

---

## 8. File index

| Path | What was taken from it |
| --- | --- |
| `src/prophet_agent/runtime/store.py` | Schema, fence, leases, ledgers, questions |
| `src/prophet_agent/runtime/runner.py` | Replay, idempotency, outcome_unknown, budgets, pause |
| `src/prophet_agent/runtime/goal.py` | Loop, compaction, stall, delegation, repair, draft stream |
| `src/prophet_agent/runtime/agents.py` | Type isolation and caps |
| `src/prophet_agent/runtime/lanes.py` | Board, shared calls, step blocks |
| `src/prophet_agent/runtime/questions.py` | Question schema and synthetic-option refusal |
| `src/prophet_agent/runtime/claims.py` | Quote/value/hash verification |
| `src/prophet_agent/runtime/grounding.py` | Figure match, snap, method claims, entity rows, source binding |
| `src/prophet_agent/research/passages.py` | `quote_in_page`, `verify_figures` |
| `src/prophet_agent/research/text_figures.py` | Propose-then-verify extraction |
| `src/prophet_agent/tools/sandbox_tool.py` | Provenance guard |
| `src/prophet_agent/api/service.py` | Threads, sweep, cancel, continue, snapshot |
| `src/prophet_agent/api/app.py` | Routes, 409 on lease and double answer |
| `web/src/lib/useMission.ts` | Poll, not SSE |
| `CLAUDE.md` | Idempotency and replay invariants |
| `docs/prophet/ARCHITECTURE.md` | Why SQLite, why no Temporal |
| `docs/prophet/durable_runtimes_research.md` | Compaction failure modes |
| `docs/prophet/subagents_architecture.md` | Sidechain report, not transcript |
| `research/BUILD.md` §§3, 4, 7, 8, 9 | Target contracts |
