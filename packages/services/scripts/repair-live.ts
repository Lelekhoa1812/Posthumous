/**
 * Live probe (free tier, synthetic fixture pack): what does the planner do with a complaint that the last answer
 * missed the question, or a correction, when it sees the earlier turn as context? Prints outcome and whether the
 * quoted unit is the one the earlier answer used. No model text is printed.
 * Run: set -a; source .env; set +a; apps/web/node_modules/.bin/tsx packages/services/scripts/repair-live.ts
 */
import { historyBlock, isContextDependent, planAnswer, retrievalText, verifyPlan, type EvidencePack, type PriorTurn } from "@posthumous/answer";
import { RedisStateStore, createRouter } from "@posthumous/router";
import { redisKeyNamespace } from "@posthumous/store-scope";

const unit = (unitId: string, text: string, title: string, date: string) => ({
  unitId, unitKind: "SEGMENT_WINDOW", segmentId: `00000000-0000-4000-8000-${unitId.padStart(12, "0")}`,
  assetId: "00000000-0000-4000-8000-0000000000f1", segmentVersion: 1, text, claimIds: [], assertionKind: "SUBJECT_DIRECT",
  authoredBySubject: true, contributorRelation: null, sourceTitle: title, sourceDateText: date, timeFrom: null, timeTo: null,
  timePrecision: null, startMs: null, endMs: null, score: 0.9, ranks: { fts: 1, vector: 1 },
});
const fullPack = {
  snapshotId: "00000000-0000-4000-8000-0000000000f0",
  units: [
    unit("a1", "The river market sold mangoes on Sunday mornings, and I carried the basket for my mother.", "Sunday market", "1968"),
    unit("a2", "My father fixed bicycles in a shed behind the house. He whistled while he worked.", "The shed", "1971"),
    unit("a3", "We moved to Footscray in the winter of 1979. The first thing I bought was a warm coat.", "Arrival", "1979"),
  ],
  claims: [], conflicts: [], tokenEstimate: 120,
} as unknown as EvidencePack;

const history: PriorTurn[] = [{ question: "What did the river market sell?", answer: ["The river market sold mangoes on Sunday mornings, and I carried the basket for my mother."] }];
const router = createRouter({ store: new RedisStateStore(redisKeyNamespace()), env: process.env as Record<string, string> });

const newRoutes = process.env.PROBE_SET === "newroutes";
const cases = (newRoutes
  ? [
      "Did you forgive your brother?",
      "Did you forgive your mother?",
      "Bà có tha thứ cho anh trai không?",
      "How did your father die?",
      "How did your mother die?",
      "Bà mất như thế nào?",
      "Are you really from Footscray?",
      "Are you really from Hue?",
      "What should I know about your childhood?",
      "What should I call you?",
      "What would you tell me about the market?",
      "Con đi học về rồi, bà kể chuyện cái chợ đi.",
    ]
  : process.env.PROBE_SET === "more" || process.env.PROBE_SET === "more-extra"
  ? [
      "Tell me more about that same subject. Only stories about that subject count.",
      "Tell me more about that same subject. Only stories about that subject count.",
      "Tell me more about that same subject. Only stories about that subject count.",
    ]
  : process.env.PROBE_SET === "told"
  ? ["Tell me a story from your life.", "Kể cho con nghe một chuyện ngày xưa đi.", "Tell me a story from your life."]
  : process.env.PROBE_SET === "another"
  ? ["Tell me another story.", "Tell me something else.", "What else?", "Tell me a story.", "Kể chuyện khác đi.", "Còn gì nữa không?", "Tell me more."]
  : process.env.PROBE_SET === "open"
  ? ["Tell me a story from your life.", "Kể cho con nghe một chuyện ngày xưa đi.", "Tell me a story from your life.", "Kể cho con nghe một chuyện ngày xưa đi."]
  : process.env.PROBE_SET === "meta"
  ? [
      "Are you real?",
      "Are you an AI?",
      "Is this really you, Grandma?",
      "Who made you?",
      "Where do your answers come from?",
      "Can you hear me?",
      "Are you still there?",
      "What can I ask you?",
      "I don't know what to ask.",
      "Tell me a story.",
      "Are you happy?",
      "Do you remember me?",
      "Bà có thật không?",
      "Kể cho con nghe một chuyện đi.",
    ]
  : process.env.PROBE_SET === "social"
  ? [
      "Hi Grandma.",
      "Hello, it's me, Lan.",
      "Good morning.",
      "I miss you.",
      "I love you.",
      "We all miss you so much.",
      "Goodbye.",
      "Good night, Grandma.",
      "Bye for now.",
      "Chào bà.",
      "Con nhớ bà lắm.",
      "Con thương bà.",
      "Tạm biệt bà.",
      "Happy birthday, Dad.",
    ]
  : [
      "No, that's not what I asked.",
      "That's not what I meant.",
      "You misunderstood me.",
      "No, I meant what your father did.",
      "Sorry, I was asking about your father.",
      "Không phải, ý tôi là cha bạn làm nghề gì.",
      "Ý con không phải vậy.",
      "Thank you.",
      "That's lovely.",
      "Okay.",
      "I see.",
      "Wow, that's beautiful.",
      "Cảm ơn bà.",
      "Dạ con hiểu rồi.",
    ]);
async function main() {
  for (const q of cases) {
    // PROBE_SET=told: the turn's filter for an open story request, with the market story (a1) already told.
    const more = process.env.PROBE_SET === "more" || process.env.PROBE_SET === "more-extra";
    const extra = unit("a4", "At the market my mother always bargained for the fish, and the sellers called her by name.", "Sunday market", "1969");
    const pack = newRoutes
      ? ({ ...fullPack, units: [...fullPack.units, unit("a5", "I forgave my brother after many years. We met at the station and neither of us spoke at first.", "My brother", "1985"), unit("a6", "My father died in the spring of 1990 after a long illness. The whole street came to the funeral.", "My father", "1990")] } as EvidencePack)
      : more
      ? ({ ...fullPack, units: [...fullPack.units.filter((u) => u.unitId !== "a1"), ...(process.env.PROBE_SET === "more-extra" ? [extra] : [])] } as EvidencePack)
      : process.env.PROBE_SET === "told" ? ({ ...fullPack, units: fullPack.units.filter((u) => u.unitId !== "a1") } as EvidencePack) : fullPack;
    const locale = /[ạảãàáâăêôơưđ]/i.test(q) ? "vi" : "en";
    const ctx = isContextDependent(q, locale, history);
    const attempt = await planAnswer(router, { question: q, pack, context: ctx ? historyBlock(history) : "" }, { deadlineMs: 6000 });
    const v = attempt.plan ? verifyPlan(attempt.plan, pack, { highRisk: false }) : null;
    const units = attempt.plan?.propositions.flatMap((p) => p.support.map((s) => s.unitId)) ?? [];
    console.log(JSON.stringify({ q, contextDependent: ctx, lookup: retrievalText(q, history, locale) === q ? "own" : "joined", outcome: attempt.plan?.outcome ?? "none", units: [...new Set(units)], accepted: v?.checks.filter((c) => c.accepted).length ?? 0 }));
  }
}
main().then(() => process.exit(0), (e) => { console.error("probe failed", e instanceof Error ? e.name : "error"); process.exit(1); });
