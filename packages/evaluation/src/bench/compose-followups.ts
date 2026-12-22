/**
 * Bench for narrator follow-ups: a second question on a story just told, so a reader can judge whether the narrator
 * answers the new point or says the same sentence again. Live NIM calls (free tier); fictional lines.
 *
 *   npx tsx src/bench/compose-followups.ts [--runs 2] [--model qwen/qwen4-35b-a3b]
 */
import { MemoryStateStore, ROLE_PLANS, createRouter } from "@posthumous/router";
import { COMPOSE_DEFERRED, composeAnswer, type ComposeInput, type ComposeQuote } from "@posthumous/answer";
import { loadDotEnv } from "../eval/env";

loadDotEnv();
const at = process.argv.indexOf("--runs");
const runs = at >= 0 ? Number(process.argv[at + 1]) : 2;
const modelAt = process.argv.indexOf("--model");
if (modelAt >= 0) {
  (ROLE_PLANS.answer_compose as unknown as { legs: unknown[] }).legs = [{ provider: "nim", chain: [process.argv[modelAt + 1]!] }];
}

const hers = (text: string, source: string, around: string | null = null): ComposeQuote => ({ id: "p1", text, byPerson: true, teller: null, source, around });
const WEDDING = "Hôm qua, ngày 21 tháng 3 năm 1981, tôi cưới Phạm Đức Hòa tại một hội quán nhỏ ở Footscray.";
const CASES: Array<{ name: string; locale: "vi" | "en"; word: string; before: string; told: string[]; ask: string; quote: ComposeQuote }> = [
  { name: "alone", locale: "vi", word: "mẹ", before: "Mẹ về Huế năm nào?", told: ["Tháng 7 năm 2006 mẹ về Huế một mình.", "Tháng 7 năm 2006 tôi về Huế một mình."], ask: "Lúc đó mẹ đi với ai?", quote: hers("Tháng 7 năm 2006 tôi về Huế một mình.", "Chuyến về Huế, story") },
  { name: "where", locale: "vi", word: "mẹ", before: "Ba mẹ cưới ngày nào?", told: ["Mẹ cưới ba, Phạm Đức Hòa, ngày 21 tháng 3 năm 1981.", WEDDING], ask: "Ở đâu vậy?", quote: hers(WEDDING, "letter, 22 March 1981") },
  { name: "party", locale: "vi", word: "mẹ", before: "Ba mẹ cưới ngày nào?", told: ["Mẹ cưới ba, Phạm Đức Hòa, ngày 21 tháng 3 năm 1981."], ask: "Có làm tiệc lớn không?", quote: hers("Chúng tôi không làm tiệc lớn.", "letter, 22 March 1981", WEDDING) },
  { name: "born-where", locale: "en", word: "Mum", before: "When was Minh Khang born?", told: ["Minh Khang was born on 4 May 1982.", "On 4 May 1982 our son was born in Melbourne."], ask: "And where was that?", quote: hers("On 4 May 1982 our son was born in Melbourne.", "letter, 10 May 1982") },
  { name: "which-day", locale: "en", word: "Mum", before: "When did Mum go back to Hue?", told: ["Mum went back to Huế in July 2006."], ask: "Which day did she land?", quote: hers("Tôi không nhớ ngày tôi xuống sân bay.", "letter, July 2006", "Tháng 7 năm 2006 tôi về Huế. Tôi không nhớ ngày tôi xuống sân bay. Tôi chỉ nhớ tháng.") },
  { name: "say-again", locale: "vi", word: "mẹ", before: "Mẹ về Huế năm nào?", told: ["Tháng 7 năm 2006 mẹ về Huế một mình."], ask: "Con chưa nghe rõ, mẹ về Huế năm nào?", quote: hers("Tháng 7 năm 2006 tôi về Huế một mình.", "Chuyến về Huế, story") },
];

async function main(): Promise<void> {
  const router = createRouter({ store: new MemoryStateStore("bench-followups"), env: process.env as Record<string, string>, fetch });
  for (const item of CASES) {
    console.log(`\n## ${item.name}: ${item.told[0]} -> ${item.ask}`);
    for (let run = 0; run < runs; run += 1) {
        const input: ComposeInput = {
          question: item.ask,
          earlierQuestion: item.before,
          locale: item.locale,
          personWord: item.word,
          knownNames: ["Trần Mai Linh", "Mai Linh", "Phạm Đức Hòa", "Minh Khang", item.word],
          gap: false,
          quotes: [item.quote],
        };
        const out = await composeAnswer(router, input, COMPOSE_DEFERRED);
        const text = (out.answer ?? out.draft)?.sentences.map((sentence) => sentence.text).join(" / ") ?? "-";
        console.log(`  ${out.answer ? "ok      " : "refused "} ${text} ${out.answer ? "" : `(${(out.rejected ?? []).join(",")})`} [${out.model ?? "-"}]`);
      }
  }
}

void main();
