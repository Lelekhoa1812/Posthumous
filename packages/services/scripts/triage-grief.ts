/**
 * Live probe (free tier): does the triage model read grief statements (which the phrase list sends to the archive search)
 * as grief, and leave questions and story requests alone? Held-out, written by the engineer. Prints misses only.
 * Run: set -a; source .env; set +a; apps/web/node_modules/.bin/tsx packages/services/scripts/triage-grief.ts
 */
import { triageTurn } from "@posthumous/answer";
import { RedisStateStore, createRouter } from "@posthumous/router";
import { redisKeyNamespace } from "@posthumous/store-scope";

const router = createRouter({ store: new RedisStateStore(redisKeyNamespace()), env: process.env as Record<string, string> });
const grief = ["Nothing is the same without you", "The house is so quiet now", "I still keep your voicemail", "Christmas isn't the same any more", "I wear your scarf every winter",
  "I think of you every time I cook your soup", "You'd have loved the baby", "Today is your birthday", "I visited your grave today", "The kids ask about you all the time",
  "I smelled your perfume on the street today and cried", "I wish I'd said goodbye properly", "It's been a year today", "Nhà vắng bà buồn quá", "Hôm nay là sinh nhật bà",
  "Con mới ra thăm mộ bà", "Con ước gì bà gặp được các cháu", "Tết này không có bà", "Con vẫn giữ cái khăn của bà", "Con hay nghĩ đến bà mỗi khi nấu canh", "Giá mà con gọi cho bà nhiều hơn"];
const other = ["What was the house like when you were young?", "Tell me about your birthday as a child", "Did you ever visit your mother's grave?", "How did you cook the soup?", "What was Christmas like in the camp?",
  "Tell me about the baby's first year", "Bà kể về ngày sinh nhật hồi nhỏ đi", "Hồi đó nhà bà có yên tĩnh không", "I want to hear about the scarf", "What did your voicemail say",
  "The river market sold mangoes", "Nobody told me the story of the boat"];
let ok = 0;
for (const q of grief) { const t = await triageTurn(router, { text: q, locale: "en" }, { deadlineMs: 8000 }); if (t.concern === "grief") ok++; else console.log("MISS", t.concern ?? "none", "|", q); }
let over = 0;
for (const q of other) { const t = await triageTurn(router, { text: q, locale: "en" }, { deadlineMs: 8000 }); if (t.concern === "grief") { over++; console.log("OVER", q); } }
console.log({ grief: grief.length, caught: ok, other: other.length, overGrief: over });
