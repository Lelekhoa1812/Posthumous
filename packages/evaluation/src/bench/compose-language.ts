/**
 * Bench: does the narrator write in the asked language when her words are in the other one? Invented stories, live model
 * calls (free tier). Prints each draft's language, whether it was accepted, and a total.
 *
 *   npx tsx src/bench/compose-language.ts [--reps 2]
 */
import { MemoryStateStore, createRouter } from "@posthumous/router";
import { composeAnswer, type ComposeInput } from "@posthumous/answer";
import { loadDotEnv } from "../eval/env";

loadDotEnv();
const at = process.argv.indexOf("--reps");
const reps = at >= 0 ? Number(process.argv[at + 1]) : 2;
const HUE = "Tháng 7 năm 2006 tôi về Huế một mình. Nhà cũ vẫn còn mùi hoa lài. Tôi ngồi ngoài hiên cả buổi chiều, chẳng làm gì cả.";
const DALAT = "Hè năm 1994 cả nhà lên Đà Lạt bốn ngày. Trời lạnh, thằng út ho suốt, vậy mà ai cũng vui. Tôi mua một cái khăn len màu nâu.";
const SHOP = "I opened the shop on Bell Street in 1987. Your uncle painted the sign and spelled my name wrong.";
const ITEMS: Array<[locale: "en" | "vi", question: string, word: string, quote: string]> = [
  ["en", "Tell me about the 2006 solo trip back to Huế", "Bà Linh", HUE],
  ["en", "What did Mum do in Đà Lạt?", "Mum", DALAT],
  ["en", "When did Grandma go back to Huế?", "Grandma", HUE],
  ["en", "What did she buy on the family trip?", "Linh", DALAT],
  ["vi", "Mẹ mở tiệm ở đường Bell Street năm nào?", "mẹ", SHOP],
  ["vi", "Ai sơn cái bảng hiệu cho bà?", "bà", SHOP],
];
const isVi = (text: string) => (text.match(/(?<![\p{L}])\p{Ll}*[ăâêôơưđàáảãạèéẻẽẹìíỉĩịòóỏõọùúủũụỳýỷỹỵắằẳẵặấầẩẫậếềểễệốồổỗộớờởỡợứừửữự]\p{Ll}*/gu) ?? []).length >= 2;

async function main() {
  const router = createRouter({ store: new MemoryStateStore("compose-lang"), env: process.env as Record<string, string>, fetch });
  const jobs = Array.from({ length: reps }, () => ITEMS).flat();
  const rows = await Promise.all(jobs.map(async ([locale, question, personWord, text]) => {
    const input: ComposeInput = { question, earlierQuestion: null, locale, personWord, knownNames: ["Bà Linh", personWord], gap: false, quotes: [{ id: "p1", text, byPerson: true, teller: null, source: "" }] };
    const out = await composeAnswer(router, input, { deadlineMs: 15_000, checkDeadlineMs: 15_000 });
    const draft = (out.answer ?? out.draft)?.sentences.map((item) => item.text).join(" ") ?? "";
    return { locale, right: draft ? isVi(draft) === (locale === "vi") : null, ok: out.answer !== null, why: out.rejected?.join(",") ?? "", draft };
  }));
  for (const row of rows) console.log(row.locale, row.right === null ? "no draft " : row.right ? "right    " : "WRONG    ", row.ok ? "accepted" : `refused(${row.why})`, "|", row.draft);
  const drafted = rows.filter((row) => row.right !== null);
  console.log(`right language ${drafted.filter((row) => row.right).length}/${drafted.length}; wrong and accepted ${rows.filter((row) => row.right === false && row.ok).length}; accepted ${rows.filter((row) => row.ok).length}/${rows.length}`);
}
void main();
