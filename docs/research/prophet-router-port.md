# Prophet NIM router — TypeScript porting specification

**Source (read-only):** `/Users/liamle/Downloads/prophet` — `src/prophet_agent/nim/*`, `settings.py`, `NIM.md`, tests listed in the research brief.  
**Target:** Next.js server / Vercel Fluid compute.  
**Evidence dates in source:** live NIM 2026-11-20 (`NIM.md` L6, `transport.py` L4); provider quirks mostly 2026-11-21 (`providers.py` comments); Gemini silence 2026-11-21 (`providers.py` L165–167); architecture table 2026-11-20 (`docs/prophet/ARCHITECTURE.md` L55–67).

---

## 1. Data model

### 1.1 `ModelInfo` and `CATALOG`

| Field | Semantics | Source |
| --- | --- | --- |
| `id` | Wire model id sent to vendor | `providers.py` L32–35 |
| `provider` | Key of `PROVIDERS` | `providers.py` L34 |
| `label` | Human label in Settings | `providers.py` L35 |

`CATALOG` is the **only** model list for Settings, planner, and usage UI (`providers.py` L38–75). `MODELS: dict[str, ModelInfo]` indexes by id (`providers.py` L76). `catalog_ids(provider)` returns ids in catalog order for one provider (`providers.py` L79–80).

**Catalog counts (tests):** nim 5, claude 4, openai 4, grok 3, gemini 6, matilda 1, openrouter 6, freerouter 4 — all ids unique (`test_model_settings.py` L34–39).

NIM default chain (planner order for nim provider): `NIM_DEFAULT_CHAIN` (`providers.py` L22–28) = Ultra → Super-VL → Nano-Omni → Laguna → GLM.

### 1.2 `Provider`

Frozen record per vendor (`providers.py` L84–103):

| Field | Default / notes | Source |
| --- | --- | --- |
| `name` | Stable id: `nim`, `claude`, … | `providers.py` L85 |
| `key_list_var` | Comma/space list env name | `providers.py` L87 |
| `key_prefix` | If set, read `{prefix}_1..9`; enables `multi_key` | `providers.py` L88, L106–107 |
| `key_aliases` | Extra list vars and indexed prefixes (e.g. `GEMINI_API_KEY`) | `providers.py` L98, L161–162 |
| `base_url` / `base_url_var` | Fixed URL or override env | `providers.py` L89–90, L115–119 |
| `default_models` | From `catalog_ids(name)` in `PROVIDERS` table | `providers.py` L136–209 |
| `probe_model` | Cheapest probe target | `providers.py` L92, L125–128 |
| `nim_extras` | NIM-only: `chat_template_kwargs`, GLM `reasoning_effort` | `providers.py` L93, `transport.py` L256–271 |
| `token_param` | `max_tokens` vs `max_completion_tokens` (OpenAI) | `providers.py` L94, L156 |
| `send_temperature` | If true, send `temperature: 0.2` | `providers.py` L95, `transport.py` L266–267 |
| `schema_mode` | `json_schema` (wire) or `prompt` (schema in system message) | `providers.py` L96 |
| `silence_s` | Read-idle cap before treating model as hung (Gemini 35s) | `providers.py` L97, L167 |
| `rpm` | Per-key requests/min; else transport default 30 | `providers.py` L99, `transport.py` L521–522 |
| `extra_headers` | e.g. OpenRouter `X-Title: Prophet` | `providers.py` L100, L197 |
| `shared_quota` | Account-wide limit: one pacing deque + 429 cools all keys | `providers.py` L101–102, L197; `transport.py` L527–529, L1126–1128 |

`resolve_base_url`: env var override strips trailing `/` (`providers.py` L115–119). `models()` returns catalog ids only — no per-env override (`providers.py` L121–123).

### 1.3 Key loading

**Algorithm** (`load_provider_keys`, `providers.py` L234–246):

1. Merge env: `{**load_dotenv_values(), **os.environ}` when `environ` is None; caller env wins when passed (`providers.py` L228–231, L239).
2. Split `key_list_var` and each `key_aliases` value on `[,\\s]+` (`providers.py` L241–242; same regex as `transport.py` L97 `_KEY_SPLIT` unused in loader — loader uses `re.split(r"[,\s]+", ...)`).
3. If `multi_key`, for each prefix in `(key_prefix, *key_aliases)` append `env[f"{prefix}_{i}"]` for `i` in `1..9` (`providers.py` L243–245).
4. `dict.fromkeys(strip non-empty)` — **dedupe, preserve order** (`providers.py` L246).

`load_keys(provider)` delegates to `load_provider_keys(PROVIDERS[provider], environ)` (`transport.py` L151–157).

**NIM-specific env names:** `NVIDIA_NIM_API_KEYS`, `NVIDIA_NIM_API_KEY_1..9` (`providers.py` L137–138; test `test_nim_transport.py` L642–645).

**Usable keys (Settings):** `usable_keys` = loaded keys minus slots whose persisted `key_checks` status is `invalid` (401/403 only) (`settings.py` L383–387, L99–105). `shared_client` uses `Settings().usable_keys(name)` (`transport.py` L1175–1176).

### 1.4 `shared_quota` semantics

When `Provider.shared_quota` is true (`openrouter` only in registry, `providers.py` L193–198):

- All keys share **one** `deque` of dispatch timestamps in `sent[key]` (`transport.py` L528–529).
- Pacing: `per_minute` slots refer to the **account**, not per key (`transport.py` L527–528; tests `test_nim_transport.py` L793–830).
- On HTTP **429**, `_cool` is applied to **every** key for that model with the same duration (`transport.py` L1126–1128).

OpenRouter: free models share daily quota; extra keys add rpm capacity, not daily quota (`providers.py` L187–189). `rpm=20`, `shared_quota=True` (`providers.py` L196–197).

### 1.5 Transport constants (defaults)

| Constant | Value | Role | Source |
| --- | ---: | --- | --- |
| `MAX_DISPATCH` | 7 | Dispatches per logical call | `transport.py` L46 |
| `MAX_KEYS_PER_MODEL` | 3 | Key attempts per model per pass | `transport.py` L47 |
| `MAX_RESHAPES` | 2 | Schema reshapes before demotion | `transport.py` L48 |
| `PER_MINUTE` | 30 | Default rpm if provider has none | `transport.py` L49 |
| `DEMOTE_S` | 120 | Model demotion duration | `transport.py` L50 |
| `RETIRE_S` | 600 | 401/403 key retirement | `transport.py` L51 |
| `COOL_*` | 10/30/120/30 | 5xx default, key errors, 402, 429 default | `transport.py` L52–55 |
| `RETRY_AFTER_CAP_S` | 120 | Cap on Retry-After | `transport.py` L56 |
| `STREAM_IDLE_S` | 120 | Default stream read idle | `transport.py` L59 |
| `BUDGET_S` | 420 | Wall-clock work budget | `transport.py` L60 |
| `ATTEMPT_BUDGET_S` | 240 | Per-attempt slice | `transport.py` L61 |
| `MAX_CONTINUATIONS` | 3 | Mid-stream / length continuations | `transport.py` L62 |
| `RATE_WAIT_MAX_S` | 60 | Max single rate-limit sleep | `transport.py` L66 |
| `RATE_WAIT_LIMIT_S` | 1800 | Total rate wait without checkpoint | `transport.py` L67 |
| `SILENCE_DEMOTE_S` | 600 | Hung model demotion | `transport.py` L68 |
| `NETWORK_WAIT_LIMIT_S` | 300 | Network outage wait cap | `transport.py` L73 |
| `DEPLETED_WAIT_S` | 3600 | Soonest cool > this → depleted | `transport.py` L81 |

---

## 2. Per-call algorithm

### 2.1 Model ordering

`_order(models)`: dedupe stripped non-empty ids, preserve first-seen order; sort key = `demoted[model] > now` (demoted **last**, never removed) (`transport.py` L877–880). Same as NIM.md §4.1 L192 (`NIM.md` L192).

Optional `allow(model)` budget gate runs first; models over token budget skipped; if chain empty → `Exhausted` (`transport.py` L588–595, `_budget_gate` L1147–1162).

### 2.2 Outer loop (`stream`)

Pseudocode mapped to `transport.py` L608–754:

1. `deadline = call_started + budget_s`; `hard_end = inf` if `checkpoint` else `call_started + budget_s + RATE_WAIT_LIMIT_S` (`transport.py` L596–600).
2. **Repeat passes** until break:
   - For each `model` in `chain` (copy at start of pass; `dead` removed after pass):
     - `shape = strict`, counters: `reshapes`, `tried`, `repairs`, `truncations`, `loops`, `dispatched`.
     - Inner: while `tried < MAX_KEYS_PER_MODEL` and `dispatched < MAX_DISPATCH`:
       - Raise `Exhausted` if `now >= deadline` (work budget) (`transport.py` L617–618).
       - `key = _acquire(...)`; on `_AllBusy` → `waitable`, break model inner (`transport.py` L621–625).
       - `dispatched++`, `tried++` (`transport.py` L627–628).
       - Build messages: schema-in-prompt if `schema_mode==prompt` or `shape.mode==json_object` (`transport.py` L629–633).
       - `attempt_deadline = min(deadline, now + ATTEMPT_BUDGET_S)` (`transport.py` L637).
       - Run `_attempt`; always `_release(key)` (`transport.py` L638–641).
       - **Outcomes:**
         - `ok` → join continuation if needed, `_record`, yield `done`, return (`transport.py` L644–649).
         - `429/503` → `waitable`, `rate_seen` (`transport.py` L651–652).
         - `network` → `waitable` (`transport.py` L653–654).
         - `hung` → add attempt elapsed to `waited` (`transport.py` L655–656).
         - `cut` → increment `cuts`; if `> MAX_CONTINUATIONS` → `NimError`; else append partial to messages with `CONTINUE_PROMPT`, refresh `deadline`, decrement `dispatched` and `tried` (continuation not counted) (`transport.py` L657–669).
         - `budget` → break model inner (`transport.py` L670–671).
         - `reshape` → if `> MAX_RESHAPES` demote + `dead`; else update `shape`, `tried--`, `reuse` same key (`transport.py` L672–681).
         - `truncated` + repeating tail → one `LOOP_PROMPT` repair else `dead` (`transport.py` L682–694).
         - `truncated` + room to double tokens → `opts.max_tokens * 2` capped `TRUNCATION_TOKEN_CAP` (`transport.py` L695–702).
         - `invalid` + repairs → up to `MAX_REPAIRS`; on 2nd repair switch strict→`json_object` (`transport.py` L703–714).
         - `model` → demote if flagged; if status not in `RATE_STATUSES`, `dead.add(model)` (`transport.py` L715–720).
         - `key` / `retire` → next key (implicit).
   - `chain = [m for m in chain if m not in dead]` (`transport.py` L723).
   - Rate/network wait: `_rate_wait`, cap by ceiling (`RATE_WAIT_LIMIT_S` or `NETWORK_WAIT_LIMIT_S` if network-only), sleep via `_wait`, extend `deadline` after wait (`transport.py` L724–744).
3. Terminal errors: `nim-unreachable`, `nim-rate-limited`, or `nim-exhausted`; last local schema failure → `SchemaViolation` (`transport.py` L746–754).

### 2.3 Demotion mechanics

- `_demote(model, seconds=DEMOTE_S)` sets `demoted[model] = now + seconds` (`transport.py` L935–937).
- **Reorder only:** demoted models still eligible when alone (`test_nim_transport.py` L309–318).
- 503 uses `_overload_duration`: 30×2^(n-1) capped 300, window 600s resets count; success clears `overload` map entry (`transport.py` L939–947, L645; tests L229–236).
- 413: next model, **no** demotion (`transport.py` L1107–1108; test L212–216).
- Empty reply: `demote=True` unless `finish_reason == "length"` (`transport.py` L1056–1060).

### 2.4 Key ranking (`_acquire`)

(`transport.py` L895–921)

1. Pool = `[only]` or keys with `bad[k] <= now` (`transport.py` L902–904).
2. **Shuffle** pool (`rng.shuffle`) (`transport.py` L905).
3. Purge each key's pacing deque (drop timestamps older than 60s) (`transport.py` L885–888, L907–908).
4. `ready` = keys with `_ready_at(k, model, now) <= now` (`transport.py` L908).
5. Sort ready by `(inflight[k], len(sent[k]))` — least loaded first; shuffle breaks ties (`transport.py` L910–913).
6. On pick: `sent[chosen].append(now)`, `inflight++` (**reservation at dispatch**) (`transport.py` L914–915).
7. If none ready: sleep until `soonest` ready time, bounded by `deadline`; past deadline → `_AllBusy` (`transport.py` L917–920).

`_ready_at = max(cool[(key,model)], pacing_window_open_at)` where window open = `now` if `len(sent) < per_minute` else `sent[0] + 60` (`transport.py` L890–893).

### 2.5 Cooldown and retirement

| Event | Action | Source |
| --- | --- | --- |
| 401, 403, 400+`_BAD_KEY` regex | `_retire(key)` → `bad[key]=now+RETIRE_S` | `transport.py` L1098–1101, L350–352 |
| 429 | `rate_cooldown(...)` then `_cool(key,model,wait)`; shared_quota → all keys | `transport.py` L1117–1128, L381–396 |
| 408, 425 | `COOL_KEY_S` (30) | `transport.py` L1119–1120 |
| 402 | `COOL_402_S` (120) | `transport.py` L1121–1122 |
| Other ≥400 classified as key | `COOL_DEFAULT_S` (10) | `transport.py` L1123–1125 |
| Transport / bad stream JSON | `COOL_KEY_S`, `network` flag on `NETWORK_ERRORS` | `transport.py` L1034–1041 |
| Read timeout, no bytes, `provider.silence_s` | Demote model `SILENCE_DEMOTE_S`, **no** key rotate | `transport.py` L1028–1031 |

**`rate_cooldown` precedence** (`transport.py` L381–396):

1. Body matches `_BILLING` → `BILLING_COOL_S` (3600) (`transport.py` L349, L386–387).
2. `_DAILY` quota text → min(`RESET_CAP_S`, seconds to UTC midnight) (`transport.py` L348, L388–389, L356–357).
3. `x-ratelimit-remaining==0` + `x-ratelimit-reset` (seconds, epoch s, or epoch ms) (`transport.py` L360–378, L390–392).
4. Google `"retryDelay":"Ns"` in body → min(300, N+1) (`transport.py` L353, L393–395).
5. `Retry-After` header → `_retry_after` capped 120 (`transport.py` L340–345, L396).

**Note:** `_classify_http` passes `time.time()` into `rate_cooldown` for 429 (`transport.py` L1118) while pacing uses `clock()` (monotonic) — port should use one clock for cooldown expiry display vs wall-clock quota math.

### 2.6 Dispatch budgets

- `MAX_DISPATCH` total per `stream()` call (`transport.py` L616, L46).
- `MAX_KEYS_PER_MODEL` per model per pass (`transport.py` L616).
- Reshape / repair / truncation retries decrement `tried` or `dispatched` as documented above (not new dispatch in some cases).

### 2.7 Pacing

60s sliding window, `per_minute` events per window per logical bucket (per key or shared) (`transport.py` L885–888, L521–522). Seventh call with rpm=2 waits ~60s (`test_nim_transport.py` L606–613).

### 2.8 Schema reshaping

- Wire schema: `strip_schema(schema, STRIP_ALWAYS | shape.drop)` (`transport.py` L285–288; `schema.py` L19–38).
- 400/422: `unimplemented_keys(body)` → reshape same key (`transport.py` L1109–1113, `schema.py` L41–50).
- Format error → `_Shape("json_object")` (`transport.py` L1114–1115, `schema.py` L53–55).
- Prompt mode: `_with_schema_hint` appends schema JSON to system message (`transport.py` L240–249, L629–633).
- Local validate always uses **original** `opts.schema` (`transport.py` L1061–1063; `schema.py` L58–67).
- `_json_slice` extracts JSON from prose; with schema, first value that validates wins (`transport.py` L451–474).
- Empty output failure: no text and no tool calls → model outcome (`transport.py` L1056–1060).

### 2.9 Streaming rules

- Always `stream: true`, `stream_options: { include_usage: true }` (`transport.py` L263–264).
- `live = schema is None and not tools` → yield `delta` as content arrives (`transport.py` L960–961, L1014–1016).
- Failover before first **released** token (`emitted` false); after emission → `cut` with partial (`transport.py` L1019–1021, L1034–1037, L1088–1089).
- `_BudgetSpent` / read timeout with `budget_bound` → no key penalty (`transport.py` L965–966, L1026–1027).
- `finish_reason error` with no text → synthetic stream error `upstream_unavailable` → 503 path (`transport.py` L1050–1055).
- Free-text `finish_reason length` → `cut` outcome (continue), not truncated schema path (`transport.py` L1074–1077).
- Tool deltas: `_accumulate` + `_tool_calls`; bad JSON args dropped (`transport.py` L293–337).
- `preview_text` for incremental UI (think hiding) — optional for port (`transport.py` L170–185).

### 2.10 Request body (`build_body`)

(`transport.py` L252–290)

- GLM: `max(max_tokens, GLM_MIN_TOKENS=1024)`, `reasoning_effort: low` (`transport.py` L256–258, L270–271).
- `thinking is False` + `nim_extras` → `chat_template_kwargs.enable_thinking: false` (`transport.py` L268–269).
- `thinking is None` → omit template kwargs (test L136–140).
- Tools present → omit `response_format` (`transport.py` L272–280).
- Schema on wire only if `schema_mode != "prompt"` and not tools (`transport.py` L281–289).
- Auth: `Bearer {key}` + `extra_headers` (`transport.py` L968–969).

### 2.11 Error classification matrix

HTTP (`_classify_http`, `transport.py` L1094–1129):

| Status | Outcome kind | Side effects |
| --- | --- | --- |
| 401, 403 | `retire` | `_retire` |
| 400 + bad key regex | `retire` | `_retire` |
| 503 | `model` | `_demote` with overload duration |
| 404, 410 | `model` | `demote=True` (global demotion via outcome handler — actually `_classify` sets demote flag; handler calls `_demote` when `out.demote`) — 404/410 return `demote=True` L1105–1106 |
| 413 | `model` | no demote flag |
| 400/422 schema | `reshape` or `model` | see above |
| 429, 408, 425, 402, other 5xx | `key` | `_cool` |
| Stream `error` frame | Maps via `_IN_STREAM_STATUS` (`transport.py` L89–93) then `_classify_http` |

In-stream codes (`transport.py` L89–93):

| Code | Mapped status |
| --- | ---: |
| `invalid_api_key` | 401 |
| `insufficient_scope` | 403 |
| `model_forbidden`, `model_not_found` | 404 |
| `rate_limit_exceeded`, `quota_exhausted` | 429 |
| `upstream_unavailable` | 503 |
| `upstream_invalid_output` | 502 |
| `upstream_request_rejected`, `unsupported_*`, `invalid_request` | 400 |
| unknown | 502 |

### 2.12 Redaction

- `NimError` / `Exhausted` / `SchemaViolation` construct with `redact(message)` (`errors.py` L37–53).
- Patterns: `nvapi-…`, vendor sk-/AIza/xai-, Bearer tokens, named secret query/json fields (`errors.py` L6–17, L20–34).
- Exhaustion logs use `redact(raw, 200)` on bodies (`transport.py` L977, L1068).
- `verify_models` strips key literals from errors (`model_checks.py` L87–88).
- `__repr__` never includes keys (`transport.py` L550–551).

---

## 3. Provider quirk table

| Provider | Quirk | Verified (source) |
| --- | --- | --- |
| **NIM** | Invalid key → **403** on chat (not 401); GET /models accepts bad keys — probe must be 1-token chat | 2026-11-20 `NIM.md` L217, L299–301; `ARCHITECTURE.md` L60 |
| **NIM** | No rate-limit headers on success; client pacing ~30 rpm/key | 2026-11-20 `NIM.md` L236–237 |
| **NIM** | `nim_extras`: thinking off, GLM min tokens + low reasoning | `providers.py` L140; live GLM 74–100s `ARCHITECTURE.md` L63–67 |
| **Claude** | OpenAI-compat at `api.anthropic.com/v1`; **no temperature** (400 if &lt;1); `schema_mode: prompt` | 2026-11-21 `providers.py` L142–149 |
| **OpenAI** | `max_completion_tokens`, no temperature | 2026-11-21 `providers.py` L151–156 |
| **Gemini** | OpenAI layer URL; multi-key `GOOGLE_API_KEY` + `GEMINI_API_KEY_*`; bad key **400** `API_KEY_INVALID` retires key | 2026-11-21 `providers.py` L158–170; test `test_nim_transport.py` L845–853 |
| **Gemini** | `silence_s=35`: read timeout demotes model, no key rotation | 2026-11-21 `providers.py` L165–167 |
| **Gemini** | `json_schema` drops free-form objects → prompt-only schema | 2026-11-21 `providers.py` L168–170; `test_providers.py` L273–282 |
| **Grok** | `api.x.ai/v1`, default temperature 0.2, json_schema on wire | 2026-11-21 `providers.py` L172–177 |
| **Matilda** | `matilda.maincode.com`; no temperature/top_p/stop/reasoning_effort; accepts `stream_options` | 2026-11-21 `providers.py` L178–185; `test_providers.py` L179–205 |
| **OpenRouter** | `OPEN_ROUTER_API_KEY_1..9`; `:free` models; **shared_quota** + rpm 20; `X-Title: Prophet`; prompt schema | 2026-11-21 `providers.py` L187–198; `test_providers.py` L428–471 |
| **FreeRouter** | Single `FREEROUTE_API_KEY`; aliases `fr-*`; rejects unknown body fields; **HTTP 200 + SSE error frame** | 2026-11-21 `providers.py` L199–208; `test_providers.py` L308–407 |
| **FreeRouter** | `invalid_api_key` frame → retire; after tokens emitted → continue not failover | `test_providers.py` L350–407 |

---

## 4. Settings layer (multi-tenant web app)

Persisted in `data/settings.json` (`settings.py` L8–11):

| Concern | Behaviour | Source |
| --- | --- | --- |
| **Enabled providers** | `llm.providers.{name}.enabled`; legacy `llm.provider` turns only one on | `settings.py` L222–255, L286–291 |
| **Enabled models** | `llm.models.{id}.enabled`; default on if unset | `settings.py` L293–295 |
| **Key checks** | `key_checks.{provider}[{slot,status,http_status}]`; 401/403 → invalid, excluded from `usable_keys` | `settings.py` L83, L379–419 |
| **Budgets** | `llm.budgets.{model}.{1d,7d,30d}`; null = no limit; ≥1 integer; gate in `shared_client` | `settings.py` L112–115, L266–278, `transport.py` L1147–1162 |
| **Planner choice** | First enabled+ready provider in `PROVIDERS` order; chain = enabled catalog models; pin model keeps provider | `settings.py` L326–352 |
| **Keys storage** | Written to tenant `.env` (mode 600), not returned in API; masked display | `settings.py` L429–493, L90–96 |
| **Shared client reset** | On settings/keys change → `reset_shared_client` | `settings.py` L151, L418, L445 |

**For serverless multi-tenant:** replace file-backed `settings.json` + local `.env` with per-tenant store (DB/KV); keep same semantics for `usable_keys`, budgets, and planner gating. Usage ledger (`usage.py`, referenced L1141–1160) should be per-tenant SQLite or shared DB, not process-local.

---

## 5. Test cases → Vitest behavioural assertions

### 5.1 `tests/prophet_agent/test_nim_transport.py`

1. Happy path uses first model and first key; caches usage.cached_tokens.
2. Think blocks and json fences stripped from final text.
3. Lone `</think>` keeps following text (clean_text).
4. Default thinking off; GLM gets low reasoning_effort and max_tokens ≥ 1024.
5. thinking=null omits chat_template_kwargs.
6. Parametrize 402/408/425/5xx/418: cool key for that model only with expected seconds.
7. 429 honours Retry-After; per-model cooldown isolation.
8. Retry-After capped at 120s.
9. 429 without header → 30s cool.
10. 401/403 retire key for RETIRE_S; not retried until window passes.
11. ConnectError cools key 30s, tries next key.
12. Invalid stream JSON cools key 30s.
13. 413 tries next model without demotion.
14. 404/410 demote DEMOTE_S; 503 demote 30s first overload.
15. Repeated 503 escalates 30→300s; quiet window resets; success clears overload state.
16. Daily quota 429 cools until UTC midnight; billing 429 cools 3600s.
17. Google retryDelay and X-RateLimit-Reset headers drive cooldown.
18. All keys cooling > DEPLETED_WAIT → `_rate_wait` None.
19. finish_reason error empty → 503 demotion path, not empty demotion.
20. Schema truncated by length doubles max_tokens, no repair turns.
21. repair_hint messages per failure category.
22. Demoted model sorted last but still callable alone.
23. Other 400 → next model, no demotion.
24. Empty + length → next model no demote; empty + stop → demote.
25. Unimplemented keys reshape twice same key/model; caller schema unchanged.
26. Format error → json_object + schema in system prompt.
27. Schema violation repairs twice per model then SchemaViolation; repair turns quoted.
28. Invalid JSON prose repaired on same model.
29. Bare prose on schema call repaired.
30. All-keys 429 waits and retries past MAX_DISPATCH.
31. 503 cascade then wait until model recovers.
32. All keys 403 → Exhausted, redacted body, no infinite loop.
33. Rate limit never clears → Exhausted after RATE_WAIT_LIMIT_S.
34. Local schema uses original (minItems enforced after strip).
35. Property named `title` kept; keyword `title` stripped at root.
36. Tool call deltas assembled; broken call dropped; tools omit response_format.
37. stream yields deltas then done.
38. Cut stream after delta continues same model with assistant partial + CONTINUE_PROMPT.
39. Continuation limit raises NimError; no failover to M2.
40. Read error before first token fails over to M2.
41. Exhaustion redacts keys; max 3 keys per model on 500.
42. At most 7 dispatches per call.
43. budget_s caps attempt; read timeout ≤ budget.
44. Pacing waits when rpm exceeded.
45. Repeated same unimplemented keyword exhausts without demote.
46. Third new unimplemented keyword demotes after 2 reshapes.
47. load_keys dedupes list + indexed env vars.
48. No keys → NotConfigured names env hints only.
49. repr has no key material.
50. All requests stream=true; probe included.
51. probe returns status once, no retry.
52. NimError redacts nvapi-like substrings.
53. Slow first model fails over with ATTEMPT_BUDGET slice.
54. Single slow model exhausts budget.
55. silence_s provider: one try per hung model, demote, next model first on follow-up call.
56. checkpoint cancels rate-limit wait.
57. With checkpoint, rate wait can exceed RATE_WAIT_LIMIT_S; on_wait dict shape.
58. JSON embedded in prose extracted before schema check.
59. shared_quota pacing waits on shared window.
60. Per-key rpm allows parallel keys.
61. shared_quota 429 cools all keys for model.
62. Two failed strict replies switch to json_object + prompt schema.
63. Google-style 400 invalid API key retires key.
64. _AllBusy waits out long cooldown within call (100s).
65. Free-text length finish continues with JOIN semantics.
66. Repeating tail loop prompt once then failover to M2.
67. repeating_tail detector behaviour.
68. Short network outage waited out; long → nim-unreachable.

### 5.2 `tests/prophet_agent/test_providers.py`

1. Key env var ordering and aliases (Gemini, Claude single, Matilda indexed).
2. Gemini endpoint and model chain; no 2.5 models.
3. Gemini body: max_tokens, no response_format, temperature 0.2.
4. Gemini client fails over past 403 key.
5. multi_key flags per provider.
6. Vendor-specific build_body: OpenAI max_completion_tokens, Claude prompt mode, NIM extras.
7. Claude/OpenAI omit temperature; Grok keeps 0.2.
8. Catalog chains and probe targets match registry.
9. Grok URL and Bearer header.
10. OpenAI client hits correct URL with Bearer.
11. Matilda default endpoint/model.
12. MATILDA_BASE_URL override strips trailing slash.
13. Matilda body bans sampling fields; json_schema strict.
14. Matilda rotates on 429.
15. active_provider survives agent limit updates; unknown provider rejected.
16. set_keys writes .env, masks keys, clears indexed aliases.
17. Single-key providers reject multiple keys.
18. planner_problem when grok has no keys.
19. Gemini schema_mode prompt has no response_format.
20. FreeRouter single key, four aliases, endpoint.
21. FREEROUTE_BASE_URL override.
22. FreeRouter minimal body fields only.
23. FreeRouter rate_limit error frame fails over key.
24. FreeRouter invalid_api_key frame retires key.
25. FreeRouter error after text continues same model.
26. Pinned fr-auto stays in freerouter chain; default planner prefers nim when both ready.
27. OpenRouter six :free models, rpm 20, shared_quota, X-Title.
28. OpenRouter loads OPEN_ROUTER_API_KEY_1..2.
29. OpenRouter prompt mode + headers on request.
30. OpenRouter rotates past 429.

### 5.3 `tests/prophet_agent/test_model_settings.py`

1. Catalog provider counts and unique ids.
2. Usage ledger rolling 1d/7d/30d windows.
3. Event exactly one day old excluded from 1d window.
4. reset_at timestamps derived from oldest event in window.
5. Bogus token counts stored as zero usage.
6. Ledger summary includes budgets and resets.
7. ledger_for singleton per data folder.
8. Unknown provider/model/budget refused on update.
9. Budgets persist; null window = no limit.
10. Disabled model/provider cannot be chosen.
11. Legacy llm.provider disables other providers.
12. key_status maps HTTP to valid/invalid/untested.
13. Invalid key check removes from usable_keys; 200 restores.
14. 429 key check stays usable (untested).
15. verify_models one HTTP call per model when provider requested.
16. Failed verify redacts key from stored error.
17. Provider not in verify list → untested, no HTTP.
18. verify_models writes row for every catalog model.

---

## 6. TypeScript module design (serverless + Redis)

### 6.1 Proposed modules

```
packages/llm-router/
  catalog.ts          // ModelInfo, PROVIDERS, CATALOG (port providers.py)
  keys.ts             // loadProviderKeys, env precedence
  schema.ts           // stripSchema, validate, unimplementedKeys
  redact.ts           // port errors.py
  buildBody.ts        // build_body
  streamParse.ts      // SSE accumulator, tool deltas, cleanText
  cooldown.ts         // rateCooldown, classifyHttp, inStreamStatus map
  client.ts           // NimClient.stream/complete/checkModel/probe
  shared.ts           // getSharedClient(provider, tenantId)
  state-redis.ts      // pacing, cool, bad, demoted, overload, inflight
```

Keep **stateless** per request handler; inject `RouterStateStore` interface.

### 6.2 Must be shared (Redis / Upstash REST)

Prophet keeps all of this in `NimClient` memory (`transport.py` L526–534). For many Fluid instances:

| State | Key pattern | TTL | Atomic update |
| --- | --- | --- | --- |
| Pacing window | `llm:{tenant}:{provider}:pace` (ZSET score=timestamp) | 120s max member age | `ZADD` + `ZREMRANGEBYSCORE now-60` + `ZCARD` vs rpm in Lua |
| Cooldown (key,model) | `llm:{tenant}:{provider}:cool:{keyFp}:{model}` | `EX` = cooldown seconds | `SET` with EX |
| Retired key | `llm:{tenant}:{provider}:bad:{keyFp}` | 600 (RETIRE_S) | `SET` EX |
| Demoted model | `llm:{tenant}:{provider}:demote:{model}` | 120–600 | `SET` EX |
| Overload count | `llm:{tenant}:{provider}:overload:{model}` | 600 window | `HINCRBY` + `EXPIRE` or Lua per NIM.md 4.5 |
| Inflight | `llm:{tenant}:{provider}:inflight:{keyFp}` | short (e.g. 300) | `INCR`/`DECR` with guard |

`keyFp` = SHA-256 prefix of secret (never store raw key in Redis). For **shared_quota** providers, use one pace ZSET per provider account, not per key (`transport.py` L528–529).

**Acquire algorithm in Redis:** Lua script: shuffle candidate key fps server-side from ordered list; for each, check `bad`, `cool`, `ZCARD pace`; pick first ready; `ZADD pace now`; `INCR inflight`. Mirror `transport.py` L895–921.

**429 shared_quota:** single Lua sets cool keys for all key fps with same TTL (`transport.py` L1126–1128).

Reference **NIM.md §4.5** (`NIM.md` L245–254): FreeRouter persists credential health, model bindings cooldown, overload breaker with TTL 15m, admission leases, quota ledger — port should align breaker semantics (success only clears if after last failure).

### 6.3 Can stay in-memory (per instance)

- HTTP connection pool (fetch/undici Agent with keep-alive limits matching `transport.py` L535–538).
- Parsed `Provider` / catalog (read-only).
- Per-request generators, message copies, shape state.
- Optional: short-lived cache of decrypted keys for tenant (5m TTL per NIM.md F4 recommendation).

### 6.4 Tenant boundaries

- Redis keys **must** include `tenantId` (or org id) — Prophet is single-tenant files today.
- Settings: `usable_keys`, budgets, enabled flags → DB row per tenant.
- `reset_shared_client` equivalent: invalidate local Agent cache on settings webhook.

---

## 7. Gaps, bugs, and port fixes

| Issue | Detail | Source |
| --- | --- | --- |
| **Clock mix** | 429 cooldown uses `time.time()` in `_classify_http` but pacing uses monotonic `clock()` | `transport.py` L1118 vs L521 |
| **Freerouter multi-key** | `Provider.multi_key` false but tests use 2 keys — works if keys passed to constructor; env loader returns one key | `providers.py` L206; `test_providers.py` L350+ |
| **OpenRouter shared_quota** | Daily quota is account-wide but only 429 path fans out cool; pacing shared — correct; document that daily limit is not modeled separately | `providers.py` L188–189 |
| **No GET /models probe** | Fixed in Prophet (`check_model` / `probe` use chat) — do not regress | `NIM.md` F9, `transport.py` L853–873 |
| **Schema repair raises SchemaViolation** | Distinct from Exhausted when last failure was local validation | `transport.py` L752–754 |
| **NIM.md vs Prophet 429** | Doc says Quotient ignores Retry-After; Prophet honours it — port Prophet behaviour | `NIM.md` L216 vs `transport.py` L1117–1118 |
| **Think-only streams** | NIM.md §5 rule 6: reasoning-only failure — Prophet does not filter reasoning fields explicitly in transport; rely on empty content check | `NIM.md` L286–287; gap if provider streams reasoning in separate field |
| **rate_cooldown wall clock** | Daily reset uses `now_epoch` from caller — use UTC wall clock in serverless | `transport.py` L356–357, L1118 |
| **Process-wide client** | `_SHARED` dict is single-tenant; mandatory Redis for Vercel scale | `transport.py` L1134–1178 |
| **Key refresh** | Settings rotation clears `bad` only via time or manual re-check; no automatic re-probe on retire expiry in transport — re-admit after RETIRE_S is enough | `transport.py` L902, L190–194 tests |
| **jsonschema in TS** | Use Ajv with same “first error path” message shape as `schema.py` L58–65 |

**Fixed vs Quotient (propagate):** F1 wall budget, F2 non-blocking acquire, F3 Retry-After, F4 timed retire, F5 length empty handling, F6 full usage — all implemented in Prophet (`transport.py` header L3–16, `ARCHITECTURE.md` L48–53).

---

## Appendix A — `Reply` and hooks

`Reply`: text, tool_calls, model, finish_reason, usage (prompt/completion/cached/reasoning), key_slot (1-based), elapsed_s (`transport.py` L103–111).

`on_reply` must not throw to caller (`transport.py` L827–834). Default hook writes usage ledger (`transport.py` L1138–1144).

---

## Appendix B — Architecture cross-check

`docs/prophet/ARCHITECTURE.md` §3 affirms NIM.md §4 with F1–F6 fixes (`ARCHITECTURE.md` L46–53): wall-clock budget, non-blocking acquire, Retry-After cap 120s, 10m key retirement, demotion rules, 413 no demotion, usage retained.

---

*End of specification.*