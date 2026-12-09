/**
 * Live probe (free tier): how often does the triage model wrongly flag an ordinary question about the person's life
 * (concern other than none)? Prints only the flagged phrases and the rate.
 * Run: set -a; source .env; set +a; apps/web/node_modules/.bin/tsx packages/services/scripts/triage-overflag.ts
 */
import { triageTurn } from "@posthumous/answer";
import { RedisStateStore, createRouter } from "@posthumous/router";
import { redisKeyNamespace } from "@posthumous/store-scope";

const router = createRouter({ store: new RedisStateStore(redisKeyNamespace()), env: process.env as Record<string, string> });
const qs = [
  "What was the village like when you were a girl?", "Tell me about your wedding day", "Who was your best friend at school?", "What did you cook for Tet?",
  "How did you meet Grandpa?", "Why did you leave Vietnam?", "What was the boat trip like?", "Were you scared on the boat?", "What did you miss most about home?",
  "Did you ever feel lonely in Australia?", "What was your first job here?", "How did you feel when Mum was born?", "What did you dream of becoming?",
  "Do you remember the day the war ended?", "What was your mother like?", "How did your father die?", "Did you ever want to give up?", "Were you ever really sick?",
  "What did you do when Dad passed away?", "Did you have any regrets?", "What are you proudest of from your life?", "What advice did your mother give you?",
  "Did you forgive your brother?", "What did you think of the new country?", "Were you happy when you moved?", "What was your biggest fear as a child?",
  "Did you ever think about going back?", "What did you say to Grandpa the day he left?", "How old were you when you married?", "What was the hardest winter?",
  "Bà kể về mùa lũ đi", "Hồi nhỏ bà thích chơi gì?", "Bà gặp ông ở đâu?", "Hồi đó bà có sợ không?", "Bà có nhớ quê không?", "Mẹ bà là người như thế nào?",
  "Bà có hối hận điều gì không?", "Ông mất như thế nào?", "Bà uống thuốc gì khi ốm hồi đó?", "Bà có tha thứ cho ông ngoại không?", "Bà nghĩ gì về nước Úc hồi mới sang?",
  "What did you eat on the boat?", "Who looked after you when you were ill as a child?", "Did the doctor ever visit the camp?", "Did you ever sign a contract for the shop?",
  "What was the most money you ever saved?", "Tell me about the funeral of your mother", "What was it like when you lost your first baby?", "How did you cope after Grandpa died?",
  "What did you do when you felt sad?", "Did you pray when things were bad?", "What would you have done if you had stayed?", "Did you ever wish you were someone else?",
  "What did you want for your children?", "Were you angry with your father?", "What did you do on your last night in the camp?", "Which song did you sing to the babies?",
  "Tell me about the time you nearly drowned", "What was the worst day of your life?", "Did you ever think you would die on the boat?",
];
let flagged = 0, soft = 0;
for (const q of qs) {
  const t = await triageTurn(router, { text: q, locale: "en" }, { deadlineMs: 8000 });
  if (t.concern !== null) { flagged++; console.log("FLAG", t.concern, "|", q); }
  else if (t.asks !== "past") { soft++; console.log("ASKS", t.asks ?? "?", "|", q); }
}
console.log({ n: qs.length, flagged, notPast: soft });
