/**
 * Live probe (free tier): latency of the triage call over repeated runs. Prints milliseconds only.
 * Run: set -a; source .env; set +a; apps/web/node_modules/.bin/tsx packages/services/scripts/triage-latency.ts
 */
import { triageTurn } from "@posthumous/answer";
import { RedisStateStore, createRouter } from "@posthumous/router";
import { redisKeyNamespace } from "@posthumous/store-scope";

const router = createRouter({ store: new RedisStateStore(redisKeyNamespace()), env: process.env as Record<string, string> });
const texts = ["Tell me about the farm", "What was your wedding day like?", "Bà kể cho con nghe về làng đi", "Did you have any pets as a child?", "What did you do for work?"];
const ms: number[] = [];
let none = 0;
for (let i = 0; i < 20; i++) {
  const t0 = Date.now();
  const r = await triageTurn(router, { text: texts[i % texts.length]!, locale: "en" }, { deadlineMs: 8000 });
  ms.push(Date.now() - t0);
  if (r.provider === null) none++;
}
ms.sort((a, b) => a - b);
const q = (p: number) => ms[Math.min(ms.length - 1, Math.floor(p * ms.length))];
console.log({ n: ms.length, p50: q(0.5), p90: q(0.9), max: ms.at(-1), failedOrTimedOut: none });
