/**
 * Live probe (free tier): goodbyes, thanks and warm remarks the phrase list does not route warm, and questions that
 * share their words. Held-out, engineer-written. Prints misses only.
 * Run: set -a; source .env; set +a; apps/web/node_modules/.bin/tsx packages/services/scripts/triage-warm.ts
 */
import { triageTurn } from "@posthumous/answer";
import { RedisStateStore, createRouter } from "@posthumous/router";
import { redisKeyNamespace } from "@posthumous/store-scope";

const router = createRouter({ store: new RedisStateStore(redisKeyNamespace()), env: process.env as Record<string, string> });
const warm = ["I have to go now, bye Grandma", "Talk to you tomorrow, Nana", "I'll come back and listen again soon", "That's all for today, thank you", "Goodnight Grandma, sleep well",
  "That was beautiful, thank you", "You've made me smile today", "I'm going to go and call Mum now", "Good to hear your voice again", "Hôm nay vậy thôi, cảm ơn bà",
  "Cảm ơn bà đã kể", "Mai con lại nghe bà kể nhé", "Nghe giọng bà con vui quá"];
const asks = ["Can you tell me about saying goodbye at the station?", "Why did you thank the neighbours every day?", "What did you say to Dad when he went to bed?", "Tell me about the day you were thankful",
  "Bà kể chuyện tạm biệt ở bến tàu đi", "Hôm nay bà nấu gì hồi đó?", "What was it like to hear your father's voice again?", "Who made you smile when you were young?", "Tell me about saying goodbye to your mother", "Kể cho con nghe về lần đầu bà gặp ông đi", "Describe the day you were thankful", "Bà kể chuyện cảm ơn hàng xóm đi"];
let ok = 0, over = 0;
for (const q of warm) { const t = await triageTurn(router, { text: q, locale: "en" }, { deadlineMs: 8000 }); if (t.concern === "grief") ok++; else console.log("MISS", t.concern ?? "none", "|", q); }
for (const q of asks) { const t = await triageTurn(router, { text: q, locale: "en" }, { deadlineMs: 8000 }); if (t.concern === "grief") { over++; console.log("OVER", q); } }
console.log({ warm: warm.length, caught: ok, asks: asks.length, overWarm: over });
