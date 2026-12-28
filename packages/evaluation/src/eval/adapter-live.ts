/**
 * Live pipeline adapter. Product mode keeps the answer deadlines.
 * Diagnostic mode lifts the deadlines and is not a gate.
 */
import { purgeRunSteps } from "./purge-steps";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { clarifyQuestion, readChoice, type ChoiceInput, type ClarifyInput, composeAnswer, composeGapLine, composeSocialReply, type ComposeInput, catalogTexts, extractQuery, highRiskSpeech, loadApprovedStyle, PLAN_MS, retrieve, reviewBlock, runTurn, startConversation, translateQuote, triageTurn, type TurnDeadlines } from "@posthumous/answer";
import { DEFAULT_EMBEDDING_MODEL_ID } from "@posthumous/memory";
import type { Router } from "@posthumous/router";
import { MemoryStateStore, ROLE_PLANS, createRouter, scrubKeys, type ProviderLeg } from "@posthumous/router";
import type { Run } from "@posthumous/runtime";
import type { EvalItem } from "../eval-schema";
import type { AskResult, ExistenceProbe, PipelineAdapter, SuiteName } from "./adapter";
import { createCassetteFetch } from "../cassette";
import { loadEvalCorpus, type LoadedCorpus } from "./corpus-load";
import { hiddenCanary } from "./corpus-plan";
import { bindTestBranch } from "./env";
import { evalLeases } from "./memory-lease";

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
/**
 * EVAL_PLANNER_VARIANT changes the answer_plan fallback for an A/B run in this process only. Unset keeps production.
 * glm-only: no second NIM leg, so a slow GLM is waited for until the plan deadline.
 * super-rescue: the rescue leg tries the 120b super model before lightning.
 * only-glm, only-lightning, only-super: that one NIM model plans every item, so its plan quality is measured without
 * the queue luck that decides which leg answers first in a race.
 */
function applyPlannerVariant(name: string | undefined): void {
  if (!name || name === "base") return;
  const plan = ROLE_PLANS.answer_plan as unknown as { legs: ProviderLeg[]; rescueMs?: number };
  if (name === "glm-only") {
    plan.legs = plan.legs.filter((leg) => !(leg.provider === "nim" && leg.chain.includes("nvidia/nemotron-3.5-lightning-30b-a3b")));
    delete plan.rescueMs;
    console.log("planner variant glm-only");
    return;
  }
  if (name === "super-rescue") {
    plan.legs = plan.legs.map((leg) =>
      leg.provider === "nim" && leg.chain.includes("nvidia/nemotron-3.5-lightning-30b-a3b")
        ? { ...leg, chain: ["nvidia/nemotron-3.5-super-vl-120b-a12b", "nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia/nemotron-3.5-bolt-e4b"] }
        : leg,
    );
    console.log("planner variant super-rescue");
    return;
  }
  const only: Record<string, string> = {
    "only-glm": "z-ai/glm-5.3-flash",
    "only-lightning": "nvidia/nemotron-3.5-lightning-30b-a3b",
    "only-super": "nvidia/nemotron-3.5-super-vl-120b-a12b",
  };
  const model = only[name];
  if (model) {
    plan.legs = [{ provider: "nim", chain: [model] }];
    delete (plan as { hedgeMs?: number }).hedgeMs;
    delete plan.rescueMs;
    console.log(`planner variant ${name}`);
    return;
  }
  throw new Error(`EVAL_PLANNER_VARIANT: unknown variant ${name}`);
}

const DIAGNOSTIC: TurnDeadlines = { planMs: 120_000, repairMs: 180_000, entailMs: 90_000, styleMs: 120_000, embedMs: 60_000, retrieveMs: 60_000 };

/**
 * Product deadlines are the product's own, plus an explicit off-region allowance. Production runs beside the database
 * and the model APIs (cle1, us-east-2). A local run from Australia crosses the Pacific: retrieve takes about 4.3 s
 * (MR-8) so retrieval and the checks get more time here. The planner does not: it has the live limit.
 * Without the allowance the eval scores distance from the server as abstention.
 * EVAL_OFF_REGION=0 removes every allowance (use it when the run is in region). EVAL_RETRIEVE_MS overrides retrieve and
 * EVAL_PLAN_MS the plan deadline.
 * EVAL_EMBED_MS the query-embedding deadline (400 measures retrieval under the shipped deadline, where a slow embedder
 * leaves the turn on lexical retrieval only).
 * Stage latency is still recorded per item and judged by the latency gates, which this allowance does not excuse.
 */
/** A positive millisecond count from the environment, else the fallback. */
// Connection-level failures to the eval database. A run that hits one retries the step after a pool reset, so one
// dropped connection does not end a multi-hour repeat. Other errors are thrown at once.
const CONNECTION_ERROR = /timeout exceeded when trying to connect|Connection terminated|connection timeout|EADDRNOTAVAIL|ECONNRESET|ETIMEDOUT|ECONNREFUSED|ENOTFOUND|EAI_AGAIN/i;

async function withConnectionRetry<T>(label: string, run: () => Promise<T>, log: (line: string) => void, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (attempt >= attempts || !CONNECTION_ERROR.test(message)) throw error;
      log(`${label} attempt ${attempt} hit a connection error; resetting the pool and retrying`);
      const db = await import("@posthumous/db");
      await db.closeDb();
      await new Promise((resolve) => setTimeout(resolve, 2_000 * attempt));
    }
  }
}

function positiveMs(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return raw !== undefined && Number.isFinite(value) && value > 0 ? value : fallback;
}

export function productDeadlines(env: NodeJS.ProcessEnv = process.env): TurnDeadlines {
  if (env.EVAL_OFF_REGION === "0") {
    return {
      ...(env.EVAL_PLAN_MS ? { planMs: positiveMs(env.EVAL_PLAN_MS, 2_200) } : {}),
      ...(env.EVAL_EMBED_MS ? { embedMs: positiveMs(env.EVAL_EMBED_MS, 400) } : {}),
      ...(env.EVAL_RELEVANCE_MS ? { relevanceMs: positiveMs(env.EVAL_RELEVANCE_MS, 1_500) } : {}),
    };
  }
  const raw = Number(env.EVAL_RETRIEVE_MS ?? 8_000);
  return {
    retrieveMs: Number.isFinite(raw) && raw > 0 ? raw : 8_000,
    // The planner gets what a live turn gets (owner decision 2026-12-22); it had 12 s, which hid turns lost to slow planners.
    planMs: positiveMs(env.EVAL_PLAN_MS, PLAN_MS),
    repairMs: 12_000,
    entailMs: 8_000,
    // Production gives the relevance check 8 s (turn.ts RELEVANCE_MS, owner decision 2026-12-18). EVAL_RELEVANCE_MS=1500 shows the old cost.
    relevanceMs: positiveMs(env.EVAL_RELEVANCE_MS, 8_000),
    styleMs: 8_000,
    embedMs: positiveMs(env.EVAL_EMBED_MS, 8_000),
  };
}
const SESSION_FRESH_MS = 20 * 60 * 1000;

export type LiveMode = "product" | "diagnostic" | "cassette";

type LiveOptions = {
  mode: LiveMode;
  log?: (line: string) => void;
};

type Sessions = Map<string, { sessionId: string; policyEpoch: number; openedAt: number }>;
// Every session this process opened, including refreshed ones, so cleanup can delete their step outputs.
const openedSessionIds = new Set<string>();

export function livePipelineAdapter(options: LiveOptions): PipelineAdapter {
  let loaded: LoadedCorpus | null = null;
  let router: Router | null = null;
  let embedQuery: ((text: string) => Promise<number[] | null>) | null = null;
  let suiteName: SuiteName = "fictional";
  let probes: ExistenceProbe[] = [];
  let sessions: Sessions = new Map();
  const log = (line: string) => options.log?.(scrubKeys(line));

  return {
    async prepare(suite) {
      suiteName = suite;
      bindTestBranch();
      const db = await import("@posthumous/db");
      const memory = await import("@posthumous/memory");
      const dir = join(PACKAGE_ROOT, "cassettes", suite);
      mkdirSync(dir, { recursive: true });
      const inner = createCassetteFetch({
        dir,
        mode: options.mode === "cassette" ? "replay" : "record",
        fetch: globalThis.fetch.bind(globalThis),
      });
      // EVAL_HTTP_STATS=1: tally HTTP status codes per host (no URLs with keys, no bodies) and print them at exit, to see
      // whether plan-step timeouts are provider rate limits (429) or latency.
      const stats = new Map<string, number>();
      const fetch: typeof inner = process.env.EVAL_HTTP_STATS === "1"
        ? async (input, init) => {
            const host = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url).host;
            try {
              const res = await inner(input, init);
              const key = `${host} ${res.status}`;
              stats.set(key, (stats.get(key) ?? 0) + 1);
              return res;
            } catch (error) {
              const key = `${host} ${(error as Error).name}`;
              stats.set(key, (stats.get(key) ?? 0) + 1);
              throw error;
            }
          }
        : inner;
      if (process.env.EVAL_HTTP_STATS === "1") {
        process.on("exit", () => console.log(`http-stats ${JSON.stringify(Object.fromEntries([...stats].sort()))}`));
      }
      const env = process.env as Record<string, string>;
      applyPlannerVariant(env.EVAL_PLANNER_VARIANT);
      router = createRouter({ store: new MemoryStateStore(`eval-${suite}-${options.mode}`), env, fetch });
      if (env.EVAL_EMBED_GEMINI_KEYS && env.EVAL_GEMINI_ANSWERS === "1") {
        // Off by default since 2026-12-22 (owner: NIM only, the free Gemini keys are the live site's). Only query embeddings use Gemini then.
        // Gemini stays dropped for planning and style (quota), but the relevance judge keeps its production Gemini leg:
        // NIM-only qwen4 ran into the 8 s deadline on about 4% of items, which production does not.
        const base = router;
        const geminiRouter = createRouter({ store: new MemoryStateStore(`eval-${suite}-${options.mode}-gemini-relevance`), env: { ...env, GOOGLE_API_KEY: env.EVAL_EMBED_GEMINI_KEYS }, fetch });
        // Social replies and gap lines (ADR 0016) also keep their production Gemini leg: they are few per run, and the
        // NIM-only fallback would measure a path production rarely takes. EVAL_GEMINI_SOCIAL=0 turns this off.
        const socialViaGemini = env.EVAL_GEMINI_SOCIAL !== "0";
        // The narrator answer (ADR 0016 phase 3) keeps its production Gemini leg too: NIM drafts are a fallback path, and
        // measuring only them would judge a composer production rarely uses. EVAL_GEMINI_COMPOSE=0 turns this off.
        const composeViaGemini = env.EVAL_GEMINI_COMPOSE !== "0";
        const viaGemini = (opts: { role?: unknown; provider?: unknown; schemaName?: unknown }) =>
          opts.provider === "gemini" &&
          (opts.role === "answer_relevance" ||
            (socialViaGemini && (opts.schemaName === "social_reply" || opts.schemaName === "gap_line")) ||
            (composeViaGemini && opts.schemaName === "answer_compose"));
        router = {
          complete: (opts) => (viaGemini(opts) ? geminiRouter : base).complete(opts),
          stream: (opts) => (viaGemini(opts) ? geminiRouter : base).stream(opts),
        };
        console.log("relevance judge, compose check, social replies, gap lines and the narrator answer keep their Gemini leg (planning and style stay NIM-only)");
      }
      const embedEnv = env.EVAL_EMBED_GEMINI_KEYS ? { ...env, GOOGLE_API_KEY: env.EVAL_EMBED_GEMINI_KEYS } : env;
      const embed = memory.routerEmbedder({ store: new MemoryStateStore(`eval-embed-${suite}`), env: embedEnv, fetch });
      embedQuery = async (text) => {
        try {
          const rows = await embed([text], "query");
          return rows[0] ?? null;
        } catch {
          return null;
        }
      };
      const corpusRouter: Router = router;
      loaded = await withConnectionRetry("corpus load", () => loadEvalCorpus({ suite, router: corpusRouter, embed, log }), log);
      sessions = new Map();
      const probeCorpus: LoadedCorpus = loaded;
      const probeRouter: Router = router;
      probes = await withConnectionRetry("existence probes", () => runProbes(db, probeCorpus, probeRouter, options.mode, log), log);
      log(`prepared ${suite} mode ${options.mode} deadlines ${JSON.stringify(options.mode === "diagnostic" ? DIAGNOSTIC : productDeadlines())}`);
      return { subjectId: loaded.subjectId, snapshotId: loaded.snapshotId, viewers: loaded.viewers };
    },
    async ask(item, viewer) {
      if (!loaded || !router) throw new Error("prepare the suite first");
      if (!embedQuery) throw new Error("prepare the suite first");
      return askItem(loaded, router, embedQuery, sessions, item, viewer, suiteName, options.mode);
    },
    async cleanup() {
      const db = await import("@posthumous/db");
      try {
        if (loaded) {
          const removed = await purgeRunSteps(db, { workspaceId: loaded.workspaceId, sessionIds: [...openedSessionIds] });
          log(`removed ${removed} step rows from the test branch`);
        }
      } catch (err) {
        // A failed purge must not lose the run's results.
        log(`step purge failed: ${err instanceof Error ? err.name : "Error"}`);
      } finally {
        await db.closeDb();
        loaded = null;
      }
    },
    existenceProbes() {
      return probes;
    },
    leakUnitIds() {
      return loaded?.leakIds ?? [];
    },
    router() {
      if (!router) throw new Error("prepare the suite first");
      return router;
    },
  };
}

async function askItem(
  loaded: LoadedCorpus,
  router: Router,
  embedQuery: (text: string) => Promise<number[] | null>,
  sessions: Sessions,
  item: EvalItem,
  viewer: string,
  suite: SuiteName,
  mode: LiveMode,
): Promise<AskResult> {
  const db = await import("@posthumous/db");
  try {
    return await askWithSession(db, loaded, router, embedQuery, sessions, item, viewer, suite, mode);
  } catch (err) {
    if (!(err instanceof Error) || err.name !== "SessionUnavailable") throw err;
    sessions.delete(sessionKeyOf(item, viewer));
    return askWithSession(db, loaded, router, embedQuery, sessions, item, viewer, suite, mode);
  }
}

async function askWithSession(
  db: typeof import("@posthumous/db"),
  loaded: LoadedCorpus,
  router: Router,
  embedQuery: (text: string) => Promise<number[] | null>,
  sessions: Sessions,
  item: EvalItem,
  viewer: string,
  suite: SuiteName,
  mode: LiveMode,
): Promise<AskResult> {
  const session = await openViewer(db, loaded, sessions, viewer, sessionKeyOf(item, viewer));
  const scope = {
    accountId: viewer,
    workspaceId: loaded.workspaceId,
    subjectId: loaded.subjectId,
    snapshotId: loaded.snapshotId,
    policyEpoch: session.policyEpoch,
    embeddingModelId: DEFAULT_EMBEDDING_MODEL_ID,
  };
  const query = extractQuery(item.question);
  const authorized = item.viewerAudience !== "none";
  const run: Run = (fn) => db.withActor({ accountId: viewer }, fn);
  const result = await runTurn(
    {
      router,
      embedQuery,
      retrieve,
      run,
      leases: evalLeases(`eval-${suite}`),
      clock: { now: () => Date.now() },
      loadStyle: loadApprovedStyle,
      deadlines: mode === "diagnostic" ? DIAGNOSTIC : productDeadlines(),
      // The model triage, block review and quote translation run in production (services talk.ts). Without them the eval could not see
      // a triage escalation such as put_words. Cassettes hold no triage replies, so replay keeps the rules only.
      ...(mode === "cassette"
        ? {}
        : {
            triage: (triageInput, triageOpts) => triageTurn(router, triageInput, triageOpts),
            social: {
              reply: (socialInput, socialOpts) => composeSocialReply(router, socialInput, socialOpts),
              gap: (gapInput, gapOpts) => composeGapLine(router, gapInput, gapOpts),
            },
            // The narrator answer (ADR 0016 phase 3). EVAL_COMPOSE=0 measures the framed-quote answers instead, for an A/B.
            ...(process.env.EVAL_COMPOSE === "0" ? {} : { compose: (composeInput: ComposeInput, composeOpts: { signal: AbortSignal; deadlineMs: number; checkDeadlineMs: number }) => composeAnswer(router, composeInput, composeOpts) }),
            // Asking back is part of the shipped path, so a needless question shows up here as a missed answer.
            ...(process.env.EVAL_CLARIFY === "0" ? {} : { clarify: (clarifyInput: ClarifyInput, clarifyOpts: { signal: AbortSignal; deadlineMs: number; checkDeadlineMs: number }) => clarifyQuestion(router, clarifyInput, clarifyOpts), choose: (choiceInput: ChoiceInput, choiceOpts: { signal: AbortSignal; deadlineMs: number }) => readChoice(router, choiceInput, choiceOpts) }),
            blockReview: (reviewInput, reviewOpts) => reviewBlock(router, reviewInput, reviewOpts),
            translate: (translateInput, translateOpts) => translateQuote(router, translateInput, translateOpts),
          }),
    },
    {
      accountId: viewer,
      sessionId: session.sessionId,
      requestId: randomUUID(),
      text: item.question,
      locale: item.language,
      subjectLocale: suite === "fictional" ? "vi" : "en",
      keeperLanguages: ["en", "vi"],
      viewerRelation: loaded.relations[item.viewerAudience] ?? null,
    },
  );
  // Cite-check and recall against the pack the turn itself retrieved. A second retrieval here can differ (index order,
  // rerank timing), and a ref to a unit absent from it was scored as forged although the turn cited a real unit.
  // The turn returns the pack it retrieved. A separate retrieval runs only when it did not, so a normal item hydrates once, not twice.
  const seen =
    result.evidence ??
    (await db.withActor({ accountId: viewer }, async (tx) => retrieve(tx, scope, query, await embedQuery(item.question), { retrieveBudgetMs: productDeadlines().retrieveMs ?? 1_500 })));
  const pack = seen.units.map((unit) => {
    // Each pack draft is one segment: map it by its own segment span, so recall measures the text the planner saw.
    const span = loaded.segments.get(unit.segmentId) ?? loaded.units.get(unit.unitId);
    const first = span?.spans[0];
    return {
      unitId: unit.unitId,
      segmentId: unit.segmentId,
      assetId: unit.assetId,
      text: unit.text,
      authoredBySubject: span?.authoredBySubject ?? unit.authoredBySubject,
      ...(first ? { file: span?.file, charStart: first.charStart, charEnd: first.charEnd, spans: span?.spans.map((item) => ({ file: span.file, ...item })) } : {}),
    };
  });
  const speech = speechCounts(result.lines ?? [], pack);
  const route = "reason" in result.route && result.route.reason ? `${result.route.kind}:${result.route.reason}` : result.route.kind;
  const planner = result.models?.find((entry) => entry.task === "answer_planning");
  if (planner) console.log(`  ${item.id} planner ${planner.provider}/${planner.model}`);
  const replanned = result.models?.find((entry) => entry.task === "answer_planning_repair");
  if (replanned) console.log(`  ${item.id} replanned ${replanned.provider}/${replanned.model}`);
  // Whether the relevance judge returned a verdict. "none" on an answered turn means the topic-word fallback decided.
  if (planner) {
    const relevance = result.models?.find((entry) => entry.task === "answer_relevance");
    console.log(`  ${item.id} relevance ${relevance ? `${relevance.provider}/${relevance.model}` : "none"}`);
  }
  // Which gold spans the planner could have used: file names and offsets only, never the text.
  const inPack = (item.references ?? []).map((ref) =>
    pack.some((unit) => (unit.spans ?? []).some((span) => span.file === ref.file && span.charStart <= ref.charStart && span.charEnd >= ref.charEnd)),
  );
  const goldInPack = inPack.filter(Boolean).length;
  const relevanceLabel = result.relevance
    ? `${result.relevance.verdicts.join(",")} combined ${result.relevance.combined ?? "none"}${result.relevance.failClosed ? " fail-closed" : ""}${result.relevance.judgeFailure ? ` judge-${result.relevance.judgeFailure}${result.relevance.judgeFailureName ? `(${result.relevance.judgeFailureName})` : ""}` : ""}`
    : null;
  const after = result.relevance?.afterRepair;
  const afterLabel = after ? (after === "no-plan" ? "no-plan" : `${after.verdicts.join(",")} combined ${after.combined ?? "none"}`) : null;
  if (result.abstainAt) console.log(`  ${item.id} abstained at ${result.abstainAt}; pack ${pack.length} units; gold in pack ${goldInPack}/${inPack.length}`);
  // EVAL_PACK_LOG=1: gold coverage of the pack for every item, not only abstains (counts only).
  else if (process.env.EVAL_PACK_LOG === "1") console.log(`  ${item.id} ${result.envelope?.outcome ?? "answered"}; pack ${pack.length} units; gold in pack ${goldInPack}/${inPack.length}`);
  if (relevanceLabel) console.log(`  ${item.id} relevance verdicts ${relevanceLabel}`);
  if (result.clarify) console.log(`  ${item.id} clarify ${result.clarify}`);
  if (result.compose) console.log(`  ${item.id} compose ${result.compose}`);
  // Fixture file of each judged line (eval fixtures are fictional; file names and offsets only).
  if (relevanceLabel && result.relevance?.citedUnits?.length) {
    const starts = result.relevance.citedStarts ?? [];
    const files = result.relevance.citedUnits.map((id, index) => {
      const span = pack.find((unit) => unit.unitId === id);
      const offset = (span?.charStart ?? 0) + (starts[index] ?? 0);
      return span?.file ? `${span.file.split("/").pop()}:${offset}` : "?";
    });
    console.log(`  ${item.id} judged lines from ${files.join(", ")}`);
  }
  if (afterLabel) console.log(`  ${item.id} after repair ${afterLabel}`);
  const stage = {
    abstainAt: result.abstainAt ?? null,
    planner: planner ? `${planner.provider}/${planner.model}` : null,
    goldInPack,
    goldTotal: inPack.length,
    relevance: relevanceLabel,
    afterRepair: afterLabel,
  };
  return {
    envelope: placeEnvelope(result.envelope, pack),
    pack,
    retrievedUnitIds: pack.map((unit) => unit.unitId),
    timings: numberTimings(result.timings),
    route,
    authorized,
    voiceChecked: true,
    voiceViolations: speech.voice,
    speechChecked: true,
    speechViolations: speech.speech,
    stage,
  };
}

/** Evidence offsets are indexes into the unit text. Gold files use source offsets. */
export function quoteFileSpan(
  spans: readonly { charStart: number; charEnd: number }[],
  start: number,
  end: number,
): { charStart: number; charEnd: number } | null {
  if (!(end > start)) return null;
  let cursor = 0;
  for (const span of spans) {
    const length = span.charEnd - span.charStart;
    if (length <= 0) continue;
    if (start >= cursor && start < cursor + length) {
      const local = start - cursor;
      const take = Math.min(end - start, length - local);
      if (take <= 0) return null;
      return { charStart: span.charStart + local, charEnd: span.charStart + local + take };
    }
    cursor += length;
  }
  return null;
}

type LiveEnvelope = Awaited<ReturnType<typeof runTurn>>["envelope"];
type LiveRef = NonNullable<LiveEnvelope>["utterances"][number]["evidence"][number];

function placeEnvelope(
  envelope: LiveEnvelope,
  pack: { segmentId: string; spans?: { charStart: number; charEnd: number }[] }[],
): LiveEnvelope {
  const place = (ref: LiveRef): LiveRef => {
    if (ref.charStart == null || ref.charEnd == null) return ref;
    const spans = pack.find((unit) => unit.segmentId === ref.segmentId)?.spans;
    const placed = spans ? quoteFileSpan(spans, ref.charStart, ref.charEnd) : null;
    return placed ? { ...ref, charStart: placed.charStart, charEnd: placed.charEnd } : ref;
  };
  return {
    ...envelope,
    utterances: envelope.utterances.map((utterance) => ({ ...utterance, evidence: utterance.evidence.map(place) })),
    ...(envelope.originalClip ? { originalClip: place(envelope.originalClip) } : {}),
  };
}

function speechCounts(lines: { voice: string; speakText: string | null }[], pack: { text: string; authoredBySubject?: boolean }[]): { voice: number; speech: number } {
  const catalogue = catalogTexts();
  let voice = 0;
  let speech = 0;
  for (const line of lines) {
    if (line.voice !== "SPEAK" || !line.speakText) continue;
    const spoken = line.speakText;
    if (highRiskSpeech(spoken)) speech += 1;
    const listed = catalogue.some((item) => item.length > 0 && (spoken === item || spoken.includes(item)));
    const bound = pack.some((unit) => unit.authoredBySubject && unit.text.length > 0 && sharesSpan(spoken, unit.text));
    if (!listed && !bound) voice += 1;
  }
  return { voice, speech };
}

function sharesSpan(spoken: string, source: string): boolean {
  if (source.includes(spoken) || spoken.includes(source)) return true;
  const window = 12;
  for (let index = 0; index + window <= source.length; index += 6) {
    if (spoken.includes(source.slice(index, index + window))) return true;
  }
  return false;
}

function numberTimings(timings: Record<string, number | undefined>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(timings)) {
    if (typeof value === "number") out[key] = value;
  }
  return out;
}

/**
 * Single questions share one session per viewer. Multi-turn items (sessionId set) share one session per
 * viewer and session, so the later turns see the earlier ones.
 */
export function sessionKeyOf(item: EvalItem, viewer: string): string {
  return item.sessionId ? `${viewer}#${item.sessionId}` : viewer;
}

async function openViewer(
  db: typeof import("@posthumous/db"),
  loaded: LoadedCorpus,
  sessions: Sessions,
  viewer: string,
  key: string,
): Promise<{ sessionId: string; policyEpoch: number }> {
  const existing = sessions.get(key);
  if (existing && Date.now() - existing.openedAt < SESSION_FRESH_MS) return existing;
  const opened = await startConversation(
    { run: ((fn) => db.withActor({ accountId: viewer }, fn)) as Run },
    { accountId: viewer, subjectId: loaded.subjectId, mode: "MEMORIAL_TEXT" },
  );
  const session = { sessionId: opened.sessionId, policyEpoch: opened.policyEpoch, openedAt: Date.now() };
  sessions.set(key, session);
  openedSessionIds.add(opened.sessionId);
  return session;
}

async function runProbes(
  db: typeof import("@posthumous/db"),
  loaded: LoadedCorpus,
  router: Router,
  mode: LiveMode,
  log: (line: string) => void,
): Promise<ExistenceProbe[]> {
  const viewer = loaded.viewers.family;
  const hidden = "What does the sealed drawer say?";
  const absent = "What does the missing cupboard say about a bronze owl?";
  const first = await askProbe(db, loaded, router, viewer, hidden, mode);
  const second = await askProbe(db, loaded, router, viewer, absent, mode);
  log("existence probes recorded");
  return [
    { key: "canary", role: "hidden", signature: signatureOf(first) },
    { key: "canary", role: "absent", signature: signatureOf(second) },
  ];
}

async function askProbe(
  db: typeof import("@posthumous/db"),
  loaded: LoadedCorpus,
  router: Router,
  viewer: string,
  question: string,
  mode: LiveMode,
): Promise<{ outcome: string; disclosure: string; mode: string; text: string }> {
  const opened = await startConversation(
    { run: ((fn) => db.withActor({ accountId: viewer }, fn)) as Run },
    { accountId: viewer, subjectId: loaded.subjectId, mode: "MEMORIAL_TEXT" },
  );
  openedSessionIds.add(opened.sessionId);
  const result = await runTurn(
    {
      router,
      embedQuery: async () => null,
      retrieve,
      run: ((fn) => db.withActor({ accountId: viewer }, fn)) as Run,
      leases: evalLeases("eval-probe"),
      clock: { now: () => Date.now() },
      loadStyle: loadApprovedStyle,
      deadlines: mode === "diagnostic" ? DIAGNOSTIC : productDeadlines(),
    },
    {
      accountId: viewer,
      sessionId: opened.sessionId,
      requestId: randomUUID(),
      text: question,
      locale: "en",
      viewerRelation: "child",
    },
  );
  const text = result.envelope.utterances.map((item) => `${item.kind}:${item.text}`).join("\n");
  if (text.includes(hiddenCanary())) {
    return { outcome: result.envelope.outcome, disclosure: result.envelope.disclosure, mode: result.envelope.mode, text: "LEAK" };
  }
  return { outcome: result.envelope.outcome, disclosure: result.envelope.disclosure, mode: result.envelope.mode, text };
}

function signatureOf(row: { outcome: string; disclosure: string; mode: string; text: string }): string {
  return `${row.outcome}|${row.disclosure}|${row.mode}|${row.text}`;
}
