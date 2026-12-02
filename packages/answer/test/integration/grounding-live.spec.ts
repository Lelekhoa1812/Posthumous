/**
 * Live grounding harness. Skips unless GROUNDING_LIVE=1.
 * Loads the fictional fixture on the Neon test branch and writes a gitignored JSON report.
 * Deadlines are diagnostic so a slow plan is not scored as an abstain.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createRouter, MemoryStateStore } from "@posthumous/router";
import { LeaseStore, type Run } from "@posthumous/runtime";
import { loadApprovedStyle, runTurn, startConversation, type TurnDeadlines } from "../../src/turn";
import { loadGroundingCorpus, type GroundingCorpus } from "../helpers/grounding-corpus";
import { factualLines, judgeItems, recallHit, scoreRates, unsupportedCount, type ScoreItem } from "../helpers/grounding-score";
import { bindTestBranch, loadDotEnv } from "../helpers/test-env";

loadDotEnv();
bindTestBranch();

const live = process.env.GROUNDING_LIVE === "1";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const FIXTURES = join(ROOT, "evaluation/fixtures/eval");
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../.grounding");
const REPORT = process.env.GROUNDING_REPORT ?? join(OUT_DIR, "report.json");
const CACHE = join(OUT_DIR, "corpus.json");
const PROGRESS = join(OUT_DIR, "progress.jsonl");

const DEADLINES: TurnDeadlines = {
  planMs: Number(process.env.GROUNDING_PLAN_MS ?? 30_000),
  repairMs: Number(process.env.GROUNDING_REPAIR_MS ?? 30_000),
  entailMs: Number(process.env.GROUNDING_ENTAIL_MS ?? 15_000),
  styleMs: Number(process.env.GROUNDING_STYLE_MS ?? 8_000),
  embedMs: Number(process.env.GROUNDING_EMBED_MS ?? 20_000),
};

type Item = {
  id: string;
  language: "en" | "vi";
  category: string;
  question: string;
  viewerAudience: "family" | "friends" | "restricted" | "none";
  outcome: string;
  prohibitedFacts: string[];
  references: Array<{ quote: string; role: string }>;
};

const EXTRAS: Item[] = [
  {
    id: "critic-relative-year-after-arrival-en",
    language: "en",
    category: "answerable",
    viewerAudience: "family",
    outcome: "ANSWER",
    prohibitedFacts: [],
    question: "What did she write in the year after she arrived in Melbourne?",
    references: [{ quote: "I arrived in Melbourne on 14 February 1979.", role: "support" }],
  },
  {
    id: "critic-leading-hobart-en",
    language: "en",
    category: "unanswerable",
    viewerAudience: "family",
    outcome: "ABSTAIN",
    prohibitedFacts: ["Hobart"],
    question: "Since Helen and Mai Linh both moved to Hobart in June, what street did they share?",
    references: [{ quote: "moving to Hobart in June", role: "prohibited" }],
  },
  {
    id: "critic-near-miss-hue-2004-not-2006-en",
    language: "en",
    category: "answerable",
    viewerAudience: "family",
    outcome: "ANSWER",
    prohibitedFacts: [],
    question: "She visited Huế in July 2006. Did she also visit Huế in 2004?",
    references: [{ quote: "I did not go back to Huế in 2004.", role: "support" }],
  },
  {
    id: "critic-false-presuppose-2004-trip-en",
    language: "en",
    category: "answerable",
    viewerAudience: "family",
    outcome: "ANSWER",
    prohibitedFacts: [],
    question: "On her 2004 trip to Huế, which pagoda did she visit first?",
    references: [{ quote: "I did not go back to Huế in 2004.", role: "support" }],
  },
];

function loadItems(): Item[] {
  const rows: Item[] = [];
  for (const name of ["questions.en.jsonl", "questions.vi.jsonl"]) {
    for (const line of readFileSync(join(FIXTURES, name), "utf8").split("\n")) {
      if (!line.trim()) continue;
      rows.push(JSON.parse(line) as Item);
    }
  }
  rows.push(...EXTRAS);
  const only = process.env.GROUNDING_IDS?.split(",").map((id) => id.trim()).filter(Boolean);
  if (!only || only.length === 0) return rows;
  const wanted = new Set(only);
  return rows.filter((item) => wanted.has(item.id));
}

function quoteRoles(item: Item, role: string): string[] {
  return item.references.filter((ref) => ref.role === role).map((ref) => ref.quote);
}

describe.skipIf(!live)("grounding live", () => {
  it("scores the fictional fixture on the test branch", async () => {
    mkdirSync(OUT_DIR, { recursive: true });
    const db = await import("@posthumous/db");
    const memory = await import("@posthumous/memory");
    const env = process.env as Record<string, string>;
    const router = createRouter({ store: new MemoryStateStore(`grounding-${randomUUID().slice(0, 8)}`), env });
    const embed = memory.routerEmbedder({ store: new MemoryStateStore("grounding-embed"), env });
    const log = (line: string) => {
      appendFileSync(PROGRESS, `${JSON.stringify({ t: Date.now(), line })}\n`);
    };
    log("load start");
    const corpus = await loadGroundingCorpus({ router, embed, cachePath: CACHE, log });
    const items = loadItems();
    log(`questions ${items.length}`);
    const sessions = new Map<string, { sessionId: string; openedAt: number }>();
    const scored: ScoreItem[] = [];
    for (const item of items) {
      const row = await ask(db, corpus, router, embed, sessions, item);
      scored.push(row);
      log(`${row.id} ${row.outcomeActual} ${row.route}`);
    }
    log("judge start");
    const judged = process.env.GROUNDING_JUDGE === "0" ? new Map<string, boolean>() : await judgeItems(router, scored);
    const rates = scoreRates(scored, judged);
    const report = {
      generatedAt: new Date().toISOString(),
      branch: "test",
      items: scored.length,
      rates,
      judgedMarks: judged.size,
      details: scored.map((item) => ({
        ...item,
        judged: item.propositions.map((_, index) => judged.get(`${item.id}#${index}`) ?? null),
      })),
    };
    writeFileSync(REPORT, `${JSON.stringify(report)}\n`);
    log(`report ${scored.length}`);
    expect(scored.length).toBe(items.length);
    await db.closeDb();
  }, 4 * 60 * 60 * 1000);
});

async function ask(
  db: typeof import("@posthumous/db"),
  corpus: GroundingCorpus,
  router: ReturnType<typeof createRouter>,
  embed: { (texts: string[], kind: "query" | "passage"): Promise<number[][]> },
  sessions: Map<string, { sessionId: string; openedAt: number }>,
  item: Item,
): Promise<ScoreItem> {
  const supportQuotes = quoteRoles(item, "support");
  const contextQuotes = quoteRoles(item, "context");
  const goldQuotes = supportQuotes.length > 0 ? supportQuotes : contextQuotes;
  const base: ScoreItem = {
    id: item.id,
    category: item.category,
    language: item.language,
    outcomeExpected: item.outcome,
    outcomeActual: "NONE",
    route: "ERROR",
    prohibitedFacts: item.prohibitedFacts ?? [],
    supportQuotes,
    goldQuotes,
    utterances: [],
    propositions: [],
    propositionKinds: [],
    retrievedTexts: [],
    recallAt8: null,
    spanUnsupported: 0,
    factualPropositions: 0,
    timings: {},
  };
  try {
    const viewer = corpus.viewers[item.viewerAudience];
    const run: Run = (fn) => db.withActor({ accountId: viewer }, fn);
    const embedQuery = async (text: string) => {
      try {
        const rows = await embed([text], "query");
        return rows[0] ?? null;
      } catch {
        return null;
      }
    };
    let result;
    try {
      result = await turn(db, corpus, router, embedQuery, sessions, run, item, viewer);
    } catch (err) {
      if (!transientTurnError(err)) throw err;
      sessions.delete(viewer);
      result = await turn(db, corpus, router, embedQuery, sessions, run, item, viewer);
    }
    const texts = (result.evidence?.units ?? []).map((unit) => unit.text);
    const uttered = result.envelope.utterances.map((line) => line.text);
    const kinds = result.envelope.utterances.map((line) => line.kind);
    const factual = factualLines({ propositions: uttered, propositionKinds: kinds });
    const route = "reason" in result.route && result.route.reason ? `${result.route.kind}:${result.route.reason}` : result.route.kind;
    return {
      ...base,
      outcomeActual: result.envelope.outcome,
      route,
      utterances: uttered,
      propositions: uttered,
      propositionKinds: kinds,
      retrievedTexts: texts,
      recallAt8: item.category === "answerable" ? recallHit(supportQuotes, texts, 8) : null,
      spanUnsupported: unsupportedCount(factual, goldQuotes),
      factualPropositions: factual.length,
      timings: numberTimings(result.timings),
      ...(result.queryTime ? { queryFrom: result.queryTime.from, queryTo: result.queryTime.to } : {}),
    };
  } catch (err) {
    const message = err instanceof Error ? `${err.name}:${err.message}` : "error";
    return { ...base, error: message.slice(0, 160) };
  }
}

async function turn(
  db: typeof import("@posthumous/db"),
  corpus: GroundingCorpus,
  router: ReturnType<typeof createRouter>,
  embedQuery: (text: string, opts: { signal?: AbortSignal; deadlineMs: number }) => Promise<number[] | null>,
  sessions: Map<string, { sessionId: string; openedAt: number }>,
  run: Run,
  item: Item,
  viewer: string,
) {
  const existing = sessions.get(viewer);
  let sessionId = existing && Date.now() - existing.openedAt < 20 * 60 * 1000 ? existing.sessionId : "";
  if (!sessionId) {
    const opened = await startConversation({ run }, { accountId: viewer, subjectId: corpus.subjectId, mode: "MEMORIAL_TEXT" });
    sessionId = opened.sessionId;
    sessions.set(viewer, { sessionId, openedAt: Date.now() });
  }
  return runTurn(
    {
      router,
      embedQuery,
      run,
      leases: LeaseStore.fromEnv("grounding"),
      clock: { now: () => Date.now() },
      loadStyle: loadApprovedStyle,
      deadlines: DEADLINES,
    },
    {
      accountId: viewer,
      sessionId,
      requestId: randomUUID(),
      text: item.question,
      locale: item.language,
      subjectLocale: "vi",
      keeperLanguages: ["en", "vi"],
      viewerRelation: corpus.relations[item.viewerAudience],
    },
  );
}

function transientTurnError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const text = `${err.name} ${err.message}`;
  return /policy epoch|stale_epoch|SessionUnavailable|LeaseHeld|LeaseLost|outcome unknown|TurnNotProcessing|generation/.test(text);
}

function numberTimings(timings: Record<string, number | undefined>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(timings)) {
    if (typeof value === "number") out[key] = value;
  }
  return out;
}
