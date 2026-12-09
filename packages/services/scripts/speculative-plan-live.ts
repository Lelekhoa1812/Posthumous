/**
 * Live probe for speculative answer planning (C-G14). Free-tier providers only.
 *
 * Runs the real planner through the real router three ways on a synthetic fixture pack (no subject content):
 *   1. cold:  the turn plans after the final transcript (today's path without speculation);
 *   2. hit:   planning starts on the partial transcript, the final transcript arrives `COMMIT_GAP_MS` later
 *             and takes the speculation;
 *   3. miss:  the final transcript differs, the speculation is aborted and the turn plans afresh.
 * Prints timings and whether the reused plan passed `verifyPlan`. Prints no prompt or model text.
 *
 * Run: set -a; source .env; set +a; apps/web/node_modules/.bin/tsx packages/services/scripts/speculative-plan-live.ts
 */
import { performance } from "node:perf_hooks";
import { planAnswer, verifyPlan, type EvidencePack } from "@posthumous/answer";
import { RedisStateStore, createRouter } from "@posthumous/router";
import { redisKeyNamespace } from "@posthumous/store-scope";
import { resetSpeculationForTests, speculationStats, startSpeculativePlan, takeSpeculativePlan, awaitSpeculation } from "../src/talk-speculate";

const COMMIT_GAP_MS = Number(process.env.COMMIT_GAP_MS ?? 700);
const PLAN_MS = 5_000;

const unit = (unitId: string, text: string, title: string, date: string) => ({
  unitId,
  unitKind: "SEGMENT_WINDOW",
  segmentId: `00000000-0000-4000-8000-${unitId.padStart(12, "0")}`,
  assetId: "00000000-0000-4000-8000-0000000000f1",
  segmentVersion: 1,
  text,
  claimIds: [],
  assertionKind: "SUBJECT_DIRECT",
  authoredBySubject: true,
  contributorRelation: null,
  sourceTitle: title,
  sourceDateText: date,
  timeFrom: null,
  timeTo: null,
  timePrecision: null,
  startMs: null,
  endMs: null,
  score: 0.9,
  ranks: { fts: 1, vector: 1 },
});

// Synthetic fixture memories written for this probe.
const pack = {
  snapshotId: "00000000-0000-4000-8000-0000000000f0",
  units: [
    unit("a1", "The river market sold mangoes on Sunday mornings, and I carried the basket for my mother.", "Sunday market", "1968"),
    unit("a2", "My father fixed bicycles in a shed behind the house. He whistled while he worked.", "The shed", "1971"),
    unit("a3", "We moved to Footscray in the winter of 1979. The first thing I bought was a warm coat.", "Arrival", "1979"),
  ],
  claims: [],
  conflicts: [],
  tokenEstimate: 120,
} as unknown as EvidencePack;

const router = createRouter({ store: new RedisStateStore(redisKeyNamespace()), env: process.env as Record<string, string> });
const scope = { accountId: "probe", sessionId: "probe" };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Accepted propositions over total, read from the verifier's result without printing any text. */
function shape(result: ReturnType<typeof verifyPlan> | null): string {
  if (!result) return "-";
  return `${result.propositions.length}/${result.checks.length} ok, repair=${result.needsRepair}`;
}

async function cold(question: string) {
  const t = performance.now();
  const attempt = await planAnswer(router, { question, pack, context: "" }, { deadlineMs: PLAN_MS });
  return { ms: Math.round(performance.now() - t), attempt };
}

async function main() {
  resetSpeculationForTests();
  const partial = "what did the river market sell on sunday mornings";
  const final = "What did the river market sell on Sunday mornings?";
  const rows: Record<string, unknown>[] = [];
  for (let round = 0; round < 3; round += 1) {
    const c = await cold(final);
    const coldVerified = c.attempt.plan ? verifyPlan(c.attempt.plan, pack, { highRisk: false }) : null;
    rows.push({ round, path: "cold", turnPlanMs: c.ms, plan: Boolean(c.attempt.plan), outcome: c.attempt.plan?.outcome, props: c.attempt.plan?.propositions.length ?? 0, verifiedLines: shape(coldVerified), provider: c.attempt.provider });

    const specStart = performance.now();
    startSpeculativePlan(scope, { question: partial, pack, context: "" }, (signal) => planAnswer(router, { question: partial, pack, context: "" }, { signal, deadlineMs: PLAN_MS }));
    await sleep(COMMIT_GAP_MS);
    const t = performance.now();
    const taken = takeSpeculativePlan(scope, { question: final, pack: JSON.parse(JSON.stringify(pack)), context: "" });
    const hit = taken ? await awaitSpeculation(taken, new AbortController().signal) : (await cold(final)).attempt;
    const verified = hit.plan ? verifyPlan(hit.plan, pack, { highRisk: false }) : null;
    rows.push({
      round,
      path: "hit",
      took: Boolean(taken),
      turnPlanMs: Math.round(performance.now() - t),
      specTotalMs: Math.round(performance.now() - specStart),
      plan: Boolean(hit.plan),
      outcome: hit.plan?.outcome,
      props: hit.plan?.propositions.length ?? 0,
      verifiedLines: shape(verified),
      provider: hit.provider,
    });

    startSpeculativePlan(scope, { question: partial, pack, context: "" }, (signal) => planAnswer(router, { question: partial, pack, context: "" }, { signal, deadlineMs: PLAN_MS }));
    await sleep(COMMIT_GAP_MS);
    const missTaken = takeSpeculativePlan(scope, { question: "Where did your father fix bicycles?", pack, context: "" });
    const m = await cold("Where did your father fix bicycles?");
    rows.push({ round, path: "miss", took: Boolean(missTaken), turnPlanMs: m.ms, plan: Boolean(m.attempt.plan), provider: m.attempt.provider });
  }
  console.table(rows);
  console.log("stats", speculationStats());
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error("probe failed", error instanceof Error ? error.name : "error");
    process.exit(1);
  },
);
