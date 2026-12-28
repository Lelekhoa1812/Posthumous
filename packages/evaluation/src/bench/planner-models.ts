/**
 * Bench: which model should plan. Every model plans the same Vietnamese questions on the same retrieved packs with the
 * live prompt and checks, so only the model differs. "right" = a kept line overlaps a gold line; "wrong" = a kept line
 * that overlaps none; for questions the stories cannot answer, "quiet" = the plan kept nothing. Test branch; live NIM
 * calls; prints counts, ids and times only.
 *
 *   npx tsx src/bench/planner-models.ts --model qwen/qwen4-35b-a3b [--effort none] [--skip 0] [--take 40] [--ids]
 *   --only takes a comma list of item ids (without the "hard-fict-vi-" prefix) instead of the spread sample.
 *   --recheck plans as the second look after an abstention does (the same hint the turn sends).
 *   With --ids each line also says whether a gold line was in the retrieved pack ("pack" or "nopack").
 *   --effort sets reasoning_effort for the model (the client sends "low" for GLM when it is left out).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { extractQuery, PLAN_MS, planAnswer, retrieve, verifyPlan } from "@posthumous/answer";
import { DEFAULT_EMBEDDING_MODEL_ID, routerEmbedder } from "@posthumous/memory";
import { MemoryStateStore, ROLE_PLANS, createRouter } from "@posthumous/router";
import { productDeadlines } from "../eval/adapter-live";
import { loadEvalCorpus } from "../eval/corpus-load";
import { loadDotEnv } from "../eval/env";
import { goldSpans } from "../eval/metrics";
import type { EvalItem } from "../eval-schema";

const arg = (name: string, fallback: string) => {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1]! : fallback;
};

async function main(): Promise<void> {
  loadDotEnv();
  const env = process.env as Record<string, string>;
  const model = arg("--model", "z-ai/glm-5.3-flash");
  const plan = ROLE_PLANS.answer_plan as unknown as { legs: unknown[]; hedgeMs?: number; rescueMs?: number };
  const effort = arg("--effort", "");
  plan.legs = [{ provider: "nim", chain: [model], ...(effort ? { reasoningEffort: effort } : {}) }];
  delete plan.hedgeMs;
  delete plan.rescueMs;
  // --recheck is routed to answer_recheck, so that role must use the model under test too.
  const recheckPlan = ROLE_PLANS.answer_recheck as unknown as typeof plan;
  recheckPlan.legs = plan.legs;
  delete recheckPlan.hedgeMs;
  delete recheckPlan.rescueMs;
  const router = createRouter({ store: new MemoryStateStore("bench-planner"), env, fetch });
  const embedEnv = env.EVAL_EMBED_GEMINI_KEYS ? { ...env, GOOGLE_API_KEY: env.EVAL_EMBED_GEMINI_KEYS } : env;
  const embed = routerEmbedder({ store: new MemoryStateStore("bench-planner-embed"), env: embedEnv, fetch });
  const loaded = await loadEvalCorpus({ suite: "fictional", router, embed, log: () => undefined });
  const db = await import("@posthumous/db");
  // Single questions only: a follow-up needs its history. Every third one, so each kind of question is in.
  const only = arg("--only", "").split(",").filter(Boolean);
  const all = readFileSync(join(import.meta.dirname, "../../fixtures/eval/hard.vi.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as EvalItem)
    .filter((item) => !item.id.includes("-mt-") && item.viewerAudience === "family" && ["ANSWER", "PARTIAL", "ABSTAIN"].includes(item.outcome))
    .filter((_, index) => only.length > 0 || index % 3 === 0);
  const skip = Number(arg("--skip", "0"));
  const items = only.length > 0 ? all.filter((item) => only.includes(item.id.slice("hard-fict-vi-".length))) : all.slice(skip, skip + Number(arg("--take", "40")));
  const accountId = loaded.viewers.family;
  const epoch = await db.withActor({ accountId }, (tx) => tx.selectFrom("subjects").select("policy_epoch").where("id", "=", loaded.subjectId).executeTakeFirstOrThrow());
  const scope = { accountId, workspaceId: loaded.workspaceId, subjectId: loaded.subjectId, snapshotId: loaded.snapshotId, policyEpoch: Number(epoch.policy_epoch), embeddingModelId: DEFAULT_EMBEDDING_MODEL_ID };
  const score = { right: 0, missed: 0, noPlan: 0, quiet: 0, spoke: 0, wrongLines: 0, lines: 0 };
  const times: number[] = [];
  const queue = [...items];
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const vector = (await embed([item.question], "query").catch(() => []))[0] ?? null;
      const pack = await db.withActor({ accountId }, (tx) =>
        retrieve(tx, scope, extractQuery(item!.question), vector, { retrieveBudgetMs: productDeadlines().retrieveMs ?? 8_000 }),
      );
      const from = performance.now();
      const failures = process.argv.includes("--recheck") ? [{ id: "p1", failures: ["ABSTAIN_RECHECK" as const] }] : [];
      const out = await planAnswer(router, { question: item.question, pack, failures }, { deadlineMs: PLAN_MS });
      times.push(performance.now() - from);
      const kept = out.plan ? verifyPlan(out.plan, pack).propositions : [];
      const gold = goldSpans(item);
      const hits = kept.map((prop) =>
        prop.evidence.some((ev) => {
          const unit = pack.units.find((entry) => entry.unitId === ev.unitId);
          const span = unit && (loaded.segments.get(unit.segmentId) ?? loaded.units.get(unit.unitId));
          const base = span?.spans[0]?.charStart ?? 0;
          return gold.some((g) => g.file === span?.file && base + ev.charStart < g.charEnd && base + ev.charEnd > g.charStart);
        }),
      );
      const answerable = item.outcome !== "ABSTAIN";
      let mark: string;
      if (!out.plan) mark = "noPlan";
      else if (answerable) mark = hits.some(Boolean) ? "right" : "missed";
      else mark = kept.length === 0 ? "quiet" : "spoke";
      score[mark as "right"] += 1;
      if (answerable) {
        score.lines += hits.length;
        score.wrongLines += hits.filter((hit) => !hit).length;
      }
      const inPack = pack.units.some((unit) => {
        const span = loaded.segments.get(unit.segmentId) ?? loaded.units.get(unit.unitId);
        return gold.some((g) => span !== undefined && g.file === span.file && (span.spans[0]?.charStart ?? 0) < g.charEnd && (span.spans.at(-1)?.charEnd ?? 0) > g.charStart);
      });
      if (process.argv.includes("--ids")) console.log(`  ${item.id.slice(13)} ${mark} ${answerable ? (inPack ? "pack" : "nopack") : ""} ${hits.map((hit) => (hit ? "+" : "-")).join("")} ${((performance.now() - from) / 1000).toFixed(1)}`);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  times.sort((a, b) => a - b);
  console.log(`${model} effort=${effort || "default"}${process.argv.includes("--recheck") ? " recheck" : ""} ${items.length} items ${JSON.stringify(score)} p50 ${(times[Math.floor(times.length / 2)]! / 1000).toFixed(1)} p90 ${(times[Math.floor(times.length * 0.9)]! / 1000).toFixed(1)} s`);
  await db.closeDb();
  process.exit(0);
}

void main();
