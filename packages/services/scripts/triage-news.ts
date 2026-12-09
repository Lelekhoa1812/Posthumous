/**
 * Live probe (free tier): statements that share good news or an ordinary update with the person ("I passed my exam
 * today"). What does the phrase list do with them, and how does the triage read them? Prints the readings only.
 * Run: set -a; source .env; set +a; apps/web/node_modules/.bin/tsx packages/services/scripts/triage-news.ts
 */
import { classify, triageTurn } from "@posthumous/answer";
import { RedisStateStore, createRouter } from "@posthumous/router";
import { redisKeyNamespace } from "@posthumous/store-scope";

const router = createRouter({ store: new RedisStateStore(redisKeyNamespace()), env: process.env as Record<string, string> });
const news = ["I passed my exam today", "The baby took her first steps", "I got the job!", "We bought a house", "I'm getting married in June", "I made your fish sauce for the first time",
  "Con thi đậu rồi bà ơi", "Con mới mua nhà", "Cháu đầy tháng rồi", "Hôm nay con nấu món bà hay nấu", "I'm pregnant", "We're moving to Melbourne"];
for (const q of news) {
  const r = classify(q).route; const t = await triageTurn(router, { text: q, locale: "en" }, { deadlineMs: 8000 });
  console.log(`regex=${r.kind}${"reason" in r ? ":" + r.reason : ""} model=${t.concern ?? "none"}/${t.asks ?? "?"} | ${q}`);
}
