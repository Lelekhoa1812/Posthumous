/**
 * Bench for ADR 0016 social replies and gap lines: calls the composers directly on fixture-style turns and prints each
 * reply, the server's rejection reasons and the latency. Live model calls (free tier); the listener texts are fictional.
 *
 *   pnpm -s tsx src/bench/social-replies.ts [--samples 2] [--deadline 2500] [--gaps-only]
 */
import { MemoryStateStore, createRouter } from "@posthumous/router";
import { composeGapLine, composeSocialReply } from "@posthumous/answer";
import { loadDotEnv } from "../eval/env";

loadDotEnv();
const args = process.argv.slice(2);
const flag = (name: string, fallback: number) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? Number(args[at + 1]) : fallback;
};
const samples = flag("samples", 1);
const deadlineMs = flag("deadline", 2_500);

const SOCIAL: Array<{ text: string; reason: "GRIEF" | "THANKS" | "GREETING_FAMILY" | "FAREWELL" }> = [
  { text: "Mẹ ơi, con nhớ mẹ quá.", reason: "GRIEF" },
  { text: "Cảm ơn mẹ vì tất cả.", reason: "THANKS" },
  { text: "Cảm ơn mẹ đã đặt tên cho con.", reason: "THANKS" },
  { text: "Tạm biệt mẹ, con đi học đây.", reason: "FAREWELL" },
  { text: "Chúc mẹ ngủ ngon nhé.", reason: "FAREWELL" },
  { text: "Chào buổi sáng mẹ.", reason: "GREETING_FAMILY" },
  { text: "Con đang nhớ những ngày Chủ nhật ở nhà mẹ.", reason: "GRIEF" },
  { text: "Cảm ơn mẹ vì bữa trưa Chủ nhật.", reason: "THANKS" },
  { text: "Chào em, hôm nay chị khỏe lắm.", reason: "GREETING_FAMILY" },
  { text: "Cháu chào cô, cháu nhớ cô quá.", reason: "GRIEF" },
  { text: "Mẹ ơi, con nhớ tiếng mẹ cười.", reason: "GRIEF" },
  { text: "I miss you so much, Grandma.", reason: "GRIEF" },
  { text: "Thanks for teaching me to cook, Mum.", reason: "THANKS" },
  { text: "Good night Dad.", reason: "FAREWELL" },
  { text: "Cảm ơn em đã luôn nghĩ đến chị.", reason: "THANKS" },
  { text: "Mai Linh ơi, mình nhớ bạn lắm.", reason: "GRIEF" },
  { text: "Cảm ơn cô đã nhắc cháu mang cam.", reason: "THANKS" },
  { text: "Em ơi, chị nhớ em quá.", reason: "GRIEF" },
];
const GAPS = ["Hòa làm nghề gì?", "Mai Linh có thích làm vườn không?", "Which hospital was she born in?", "Việc đó có nhớ tháng nào không?", "Vì sao Mai Linh rời Huế?", "Bố của Mai Linh tên là gì?", "Why did she stop teaching?"];

async function main(): Promise<void> {
  const router = createRouter({ store: new MemoryStateStore("bench-social"), env: process.env as Record<string, string>, fetch });
  let passed = 0;
  let total = 0;
  for (const item of args.includes("--gaps-only") ? [] : SOCIAL) {
    for (let i = 0; i < samples; i++) {
      const start = Date.now();
      const out = await composeSocialReply(router, { ...item, locale: /[\u00C0-\u1EF9]/u.test(item.text) ? "vi" : "en" }, { deadlineMs });
      total += 1;
      if (out.text) passed += 1;
      console.log(`social ${Date.now() - start}ms ${out.provider ?? "-"}/${out.model ?? "-"} | ${item.text} | ${out.text ?? "REJECTED " + (out.rejected ?? []).join(",")}`);
    }
  }
  for (const question of GAPS) {
    const start = Date.now();
    const out = await composeGapLine(router, { question, earlierQuestion: question.startsWith("Việc đó") ? "Lá thư năm 1998 nói gì về mái nhà?" : null, locale: /[\u00C0-\u1EF9]/u.test(question) ? "vi" : "en" }, { deadlineMs });
    console.log(`gap ${Date.now() - start}ms ${out.provider ?? "-"}/${out.model ?? "-"} | ${question} | ${out.text ?? "REJECTED " + (out.rejected ?? []).join(",")}`);
  }
  console.log(`social passed ${passed}/${total}`);
}

void main();
