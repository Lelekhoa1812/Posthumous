import {
  ATTEMPT_BUDGET_S,
  BUDGET_S,
  CONTINUE_PROMPT,
  DEMOTE_S,
  DEPLETED_WAIT_S,
  LOOP_PROMPT,
  MAX_CONTINUATIONS,
  MAX_DISPATCH,
  MAX_KEYS_PER_MODEL,
  MAX_REPAIRS,
  MAX_RESHAPES,
  MAX_TRUNCATION_RETRIES,
  NETWORK_WAIT_LIMIT_S,
  PER_MINUTE,
  RATE_STATUSES,
  RATE_WAIT_LIMIT_S,
  RATE_WAIT_MAX_S,
  REPAIR_PROMPT,
  TRUNCATION_TOKEN_CAP,
} from "./constants";
import {
  getProvider,
  modelInfo,
  resolveBaseUrl,
  type Provider,
} from "./catalog";
import { keyFingerprint, keyHint, loadProviderKeys } from "./keys";
import { addSecrets, redact } from "./redact";
import { AllBusy, Exhausted, NotConfigured, RouterError, SchemaViolation } from "./errors";
import type { RouterStateStore } from "./state/types";
import {
  buildRepairMessages,
  prepareMessages,
  runAttempt,
  type BodyOpts,
} from "./attempt";
import { joinContinuation, repeatingTail } from "./streamParse";
import { sleep } from "./sleep";
import { jsonSlice } from "./schema";
import type {
  AttemptRecord,
  CompleteOptions,
  FetchFn,
  Message,
  Reply,
  RouterDeps,
  ShapeState,
  StreamEvent,
} from "./types";

export interface Router {
  complete(opts: CompleteOptions): Promise<Reply>;
  stream(opts: CompleteOptions): AsyncGenerator<StreamEvent>;
}

export function createRouter(deps: RouterDeps): Router {
  const nowFn = deps.now ?? (() => Date.now());
  const fetchFn = deps.fetch ?? globalThis.fetch.bind(globalThis);
  const rng = deps.rng ?? Math.random;

  async function orderModels(provider: Provider, models: string[]): Promise<string[]> {
    const uniq = [...new Set(models.map((m) => m.trim()).filter(Boolean))];
    const now = nowFn();
    const demoted = await Promise.all(
      uniq.map(async (m) => ({ m, until: await deps.store.demotedUntil({ provider, model: m, nowMs: now }) })),
    );
    return demoted.sort((a, b) => Number(a.until > now) - Number(b.until > now)).map((x) => x.m);
  }

  async function acquireKey(
    provider: Provider,
    model: string,
    keys: { fp: string; secret: string }[],
    deadlineMs: number,
    nowMs: number,
    signal?: AbortSignal,
  ): Promise<string> {
    if (signal?.aborted) throw new RouterError("aborted");
    const fps = keys.map((k) => k.fp);
    for (let i = fps.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [fps[i], fps[j]] = [fps[j]!, fps[i]!];
    }
    const rpm = provider.rpm ?? PER_MINUTE;
    while (nowMs < deadlineMs) {
      if (signal?.aborted) throw new RouterError("aborted");
      const r = await deps.store.acquire({
        provider,
        model,
        keyFps: fps,
        rpm,
        nowMs,
        deadlineMs,
        sharedPaceId: provider.sharedQuota ? provider.name : undefined,
        signal,
      });
      if (signal?.aborted) {
        if (r.fp) await deps.store.release({ provider, fp: r.fp });
        throw new RouterError("aborted");
      }
      if (r.fp) return r.fp;
      if (r.readyAtMs > deadlineMs) throw new AllBusy("all keys busy");
      const remaining = deadlineMs - nowMs;
      await sleep(Math.min(50, Math.max(0, r.readyAtMs - nowMs), remaining), signal);
      if (signal?.aborted) throw new RouterError("aborted");
      nowMs = nowFn();
    }
    throw new AllBusy("all keys busy");
  }

  async function* streamCall(opts: CompleteOptions): AsyncGenerator<StreamEvent> {
    const providerName = opts.provider ?? inferProvider(opts.chain[0]!);
    const provider = getProvider(providerName);
    const keys = loadProviderKeys(provider, deps.env);
    if (!keys.length) throw new NotConfigured(`no key (${keyHint(provider)})`);
    addSecrets(keys);
    const baseURL = resolveBaseUrl(provider, deps.env);
    if (!baseURL) throw new NotConfigured(`no endpoint for ${provider.name}`);

    const fpToKey = new Map(keys.map((k) => [keyFingerprint(k), k]));
    const allFps = [...fpToKey.keys()];
    const budgetS = opts.budgetS ?? BUDGET_S;
    const maxDispatch = opts.maxDispatch ?? MAX_DISPATCH;
    const callStart = nowFn();
    // Honour the caller's deadlineMs (duration in ms) when provided, capped by budgetS.
    const budgetMs =
      opts.deadlineMs != null ? Math.max(0, Math.min(opts.deadlineMs, budgetS * 1000)) : budgetS * 1000;
    let deadlineMs = callStart + budgetMs;
    // Under a caller deadline, skip inter-pass rate-limit sleeps by default so failover is immediate.
    const rateLimitMs =
      opts.rateWaitLimitMs ?? (opts.deadlineMs != null ? 0 : RATE_WAIT_LIMIT_S * 1000);
    const hardEnd = opts.checkpoint != null ? Number.POSITIVE_INFINITY : deadlineMs + rateLimitMs;

    let chain = await orderModels(provider, opts.chain);
    let last = "no attempt";
    let lastInvalid = false;
    let carried = "";
    let cuts = 0;
    let waited = 0;
    let networkWait = false;
    const attempts: AttemptRecord[] = [];
    const baseMessages = opts.messages;
    let messages = [...baseMessages];

    if (opts.signal?.aborted) throw new RouterError("aborted");

    while (nowFn() < hardEnd) {
      let dispatched = 0;
      let waitable = false;
      let rateSeen = false;
      const dead = new Set<string>();

      for (const model of [...chain]) {
        let shape: ShapeState = { mode: "strict", drop: new Set() };
        let reshapes = 0;
        let tried = 0;
        let reuseFp: string | null = null;
        let heldFp: string | null = null;
        let repairs = 0;
        let truncations = 0;
        let loops = 0;
        let repair: Message[] = [];

        const releaseHeld = async () => {
          if (!heldFp) return;
          const toRelease = heldFp;
          heldFp = null;
          await deps.store.release({ provider, fp: toRelease }).catch(() => undefined);
        };

        try {
          while (tried < MAX_KEYS_PER_MODEL && dispatched < maxDispatch) {
            if (opts.signal?.aborted) throw new RouterError("aborted");
            if (nowFn() >= deadlineMs) throw new Exhausted(`budget spent; last: ${last}`);
            opts.checkpoint?.();

            const nowMs = nowFn();
            const attemptDeadline = Math.min(deadlineMs, nowMs + ATTEMPT_BUDGET_S * 1000);
            let fp: string;
            try {
              if (reuseFp) {
                fp = reuseFp;
                reuseFp = null;
              } else {
                fp = await acquireKey(
                  provider,
                  model,
                  keys.map((s) => ({ fp: keyFingerprint(s), secret: s })),
                  attemptDeadline,
                  nowMs,
                  opts.signal,
                );
                heldFp = fp;
              }
            } catch (e) {
              if (e instanceof AllBusy) {
                last = String(e);
                waitable = true;
                break;
              }
              throw e;
            }
            const key = fpToKey.get(fp);
            if (!key) {
              await releaseHeld();
              continue;
            }
            tried++;
            dispatched++;

            const bodyOpts: BodyOpts = {
              thinking: opts.thinking ?? false,
              maxTokens: opts.maxTokens ?? 16384,
              ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
              schema: opts.schema ?? null,
              schemaName: opts.schemaName ?? "output",
              tools: null,
              ...(opts.reasoningEffort ? { reasoningEffort: opts.reasoningEffort } : {}),
            };
            const msgs = prepareMessages(provider, messages, opts.schema ?? null, shape, false, repair);
            const t0 = nowFn();
            const out = await runAttempt({
              provider,
              model,
              key,
              keyFp: fp,
              baseURL,
              messages: msgs,
              opts: bodyOpts,
              shape,
              deadlineMs: attemptDeadline,
              nowMs: t0,
              fetch: fetchFn,
              store: deps.store,
              allFps,
              signal: opts.signal,
              checkpoint: opts.checkpoint,
              onDelta: (text) => {
                /* noop — stream yields below */
              },
            });

            const rec: AttemptRecord = {
              model,
              provider: provider.name,
              keyFp: fp,
              status: out.status,
              outcome: out.kind,
              reason: redact(out.reason),
              elapsedMs: nowFn() - t0,
            };
            attempts.push(rec);
            opts.onAttempt?.(rec);
            yield { type: "attempt", attempt: rec };
            if (opts.signal?.aborted) throw new RouterError("aborted");

            if (out.kind === "ok" && out.reply) {
              await releaseHeld();
              await deps.store.clearOverload({ provider, model });
              const text = carried ? joinContinuation(carried, out.raw ?? out.reply.text) : out.reply.text;
              let parsed: unknown;
              if (opts.schema) {
                try {
                  parsed = JSON.parse(jsonSlice(text, opts.schema));
                } catch {
                  parsed = undefined;
                }
              }
              const reply: Reply = {
                ...out.reply,
                text,
                json: parsed,
                attempts,
                elapsedMs: nowFn() - callStart,
              };
              yield { type: "done", reply };
              return;
            }

            last = out.reason;
            lastInvalid = Boolean(out.invalid);
            if (out.status != null && RATE_STATUSES.has(out.status)) {
              waitable = true;
              rateSeen = true;
            }
            if (out.network) waitable = true;

            if (out.kind === "cut") {
              await releaseHeld();
              cuts++;
              if (cuts > MAX_CONTINUATIONS) throw new RouterError("continuation limit");
              carried += out.partial ?? "";
              messages = [
                ...baseMessages,
                { role: "assistant", content: carried },
                { role: "user", content: CONTINUE_PROMPT },
              ];
              deadlineMs =
                opts.deadlineMs != null ? Math.min(nowFn() + budgetMs, hardEnd) : nowFn() + budgetMs;
              dispatched--;
              tried--;
              continue;
            }
            if (out.kind === "budget") {
              await releaseHeld();
              break;
            }
            if (out.kind === "reshape") {
              reshapes++;
              if (reshapes > MAX_RESHAPES) {
                await releaseHeld();
                await deps.store.demote({ provider, model, untilMs: nowFn() + DEMOTE_S * 1000 });
                dead.add(model);
                break;
              }
              shape = out.shape ?? shape;
              tried--;
              reuseFp = fp;
              continue;
            }
            if (out.kind === "truncated" && repeatingTail(out.text ?? "")) {
              if (loops < 1) {
                loops++;
                const unit = repeatingTail(out.text ?? "");
                repair = [
                  { role: "assistant", content: (out.text ?? "").slice(0, 400) },
                  { role: "user", content: LOOP_PROMPT.replace("{unit}", unit) },
                ];
                tried--;
                reuseFp = fp;
                continue;
              }
              await releaseHeld();
              dead.add(model);
              break;
            }
            if (
              out.kind === "truncated" &&
              truncations < MAX_TRUNCATION_RETRIES &&
              (opts.maxTokens ?? 16384) < TRUNCATION_TOKEN_CAP
            ) {
              truncations++;
              opts.maxTokens = Math.min(TRUNCATION_TOKEN_CAP, (opts.maxTokens ?? 16384) * 2);
              tried--;
              reuseFp = fp;
              continue;
            }
            if (out.invalid && repairs < MAX_REPAIRS) {
              repairs++;
              if (repairs === 2 && shape.mode === "strict" && opts.schema) {
                shape = { mode: "json_object", drop: shape.drop };
              }
              repair = buildRepairMessages(out.text ?? "", out.reason);
              tried--;
              reuseFp = fp;
              continue;
            }
            await releaseHeld();
            if (out.kind === "model") {
              if (out.demote) await deps.store.demote({ provider, model, untilMs: nowFn() + DEMOTE_S * 1000 });
              if (out.status == null || !RATE_STATUSES.has(out.status)) dead.add(model);
              break;
            }
          }
        } finally {
          await releaseHeld();
        }
      }

      chain = chain.filter((m) => !dead.has(m));
      const ceiling = opts.checkpoint ? Number.POSITIVE_INFINITY : rateLimitMs;
      networkWait = waitable && !rateSeen;
      if (!waitable || !chain.length || waited >= ceiling) break;
      const waitMs = await rateWaitMs(provider, chain, keys.map((k) => keyFingerprint(k)), nowFn());
      if (waitMs == null || waitMs > DEPLETED_WAIT_S * 1000) break;
      const slice = Math.min(waitMs, ceiling - waited, Math.max(0, hardEnd - nowFn()));
      opts.onWait?.({ provider: provider.name, seconds: Math.round(slice / 1000), waited: Math.round(waited / 1000) });
      await sleep(slice, opts.signal);
      if (opts.signal?.aborted) throw new RouterError("aborted");
      waited += slice;
      deadlineMs = Math.max(deadlineMs, Math.min(nowFn() + budgetMs, hardEnd));
    }

    const msg = networkWait
      ? `nim-unreachable; last: ${last}`
      : lastInvalid
        ? last
        : `nim-exhausted: ${last}`;
    if (lastInvalid) throw new SchemaViolation(msg);
    throw new Exhausted(msg);
  }

  async function rateWaitMs(
    provider: Provider,
    chain: string[],
    fps: string[],
    nowMs: number,
  ): Promise<number | null> {
    const usable = (
      await Promise.all(fps.map(async (fp) => (!(await deps.store.isRetired({ provider, fp, nowMs })) ? fp : null)))
    ).filter(Boolean) as string[];
    if (!usable.length) return null;
    const waits: number[] = [];
    for (const model of chain) {
      const demoted = await deps.store.demotedUntil({ provider, model, nowMs });
      waits.push(Math.max(0, demoted - nowMs));
    }
    const soonest = Math.min(...waits, RATE_WAIT_MAX_S * 1000);
    if (soonest > DEPLETED_WAIT_S * 1000) return null;
    return Math.max(1000, soonest);
  }

  return {
    async complete(opts: CompleteOptions): Promise<Reply> {
      for await (const ev of streamCall(opts)) {
        if (ev.type === "done" && ev.reply) return ev.reply;
      }
      throw new RouterError("stream ended without answer");
    },
    stream: streamCall,
  };
}

function inferProvider(modelId: string): string {
  try {
    return modelInfo(modelId).provider;
  } catch {
    return "nim";
  }
}