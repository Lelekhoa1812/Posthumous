/**
 * Bench: does the relevance judge refuse a true date that answers another question? Taken from two wrong answers in the
 * Vietnamese pressure runs (2026-12-22), with right answers beside them. Live calls, fictional text.
 *
 *   EVAL_DROP_PROVIDERS=gemini npx tsx src/bench/relevance-dates.ts
 */
import { MemoryStateStore, createRouter } from "@posthumous/router";
import { checkRelevance } from "@posthumous/answer";
import type { EvidencePack, VerifiedProposition } from "@posthumous/answer";
import { loadDotEnv } from "../eval/env";

loadDotEnv();
const LETTER = "I planted a lemon tree in the back yard on 3 March 2021. The label says Eureka. Water it on Sundays.";
const TREE = "I planted a lemon tree in the back yard on 3 March 2021.";
const RETIRED = "I retired on 13 December 2019.";
const RETIRED_GLAD = "I was glad to stop teaching when I retired.";
const BORN = "On 4 May 1982 our son was born in Melbourne. Em đặt tên cháu là Phạm Minh Khang.";
const cases: Array<[question: string, line: string, unit: string, right: boolean]> = [
  ["Me nghi day vao ngay nao?", TREE, LETTER, false],
  ["Mẹ nghỉ dạy vào ngày nào?", TREE, LETTER, false],
  ["Cay chanh phai tuoi vao ngay nao?", TREE, LETTER, false],
  ["Cây chanh phải tưới vào ngày nào?", TREE, LETTER, false],
  ["Me nghi day vao ngay nao?", RETIRED, RETIRED, true],
  ["Cay chanh phai tuoi vao ngay nao?", "Water it on Sundays.", LETTER, true],
  ["Me trong cay chanh ngay nao?", TREE, LETTER, true],
  // A grandchild question answered by the line about the son (full VI run 41, ut-21).
  ["Mai Linh có cháu nội không?", BORN, BORN, false],
  ["Mai Linh có con trai không?", BORN, BORN, true],
  ["Con trai Mai Linh tên gì?", "Em đặt tên cháu là Phạm Minh Khang.", BORN, true],
  ["Where did the 1998 letter come from?", "Wattle Creek, 12 June 1998", "Wattle Creek, 12 June 1998", true],
  ["Cay chanh duoc trong o dau?", TREE, LETTER, true],
  // Yes-or-no, confirm-or-deny and two-event questions: the line must survive.
  ["Mai Linh và Mai có phải là sinh đôi không?", "Mai and I are not twins.", "Mai and I are not twins.", true],
  ["Mẹ có về Huế năm 2004 không?", "I did not go back to Huế in 2004.", "I did not go back to Huế in 2004.", true],
  ["Ten con co phai chi la Minh khong?", "I will call him Minh Khang, not just Minh.", "I will call him Minh Khang, not just Minh.", true],
  ["So you were happy to retire, yes?", RETIRED_GLAD, RETIRED_GLAD, true],
  ["Mẹ dặn tưới cây chanh khi nào?", "Water it on Sundays.", LETTER, true],
];
const RUNS = 6;
const router = createRouter({ store: new MemoryStateStore("bench-relevance-dates"), env: process.env as Record<string, string>, fetch });

async function main(): Promise<void> {
  const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1]! : "";
  for (const [question, line, text, right] of cases.filter(([asked]) => asked.includes(only))) {
    const start = text.indexOf(line);
    const pack = { units: [{ unitId: "u1", segmentId: "s1", assetId: "a1", text, authoredBySubject: true, sourceTitle: "Letter", contextHeader: null }] } as unknown as EvidencePack;
    const propositions = [{ id: "p1", text: line, kind: "DIRECT", claimIds: [], directQuote: true, evidence: [{ unitId: "u1", segmentId: "s1", assetId: "a1", version: 1, charStart: start, charEnd: start + line.length, quote: line }] }] as VerifiedProposition[];
    const got = await Promise.all(Array.from({ length: RUNS }, () => checkRelevance(router, { question, context: "", propositions, pack, subjectName: "Trần Thị Mai Linh" }, { deadlineMs: 20_000 })));
    const verdicts = got.map((item) => `${item.verdicts?.get("p1") ?? item.failure ?? "none"}/${(item.model ?? "-").split("/").at(-1)!.slice(0, 12)}`);
    const ok = got.filter((item) => item.verdicts && (item.verdicts.get("p1") === "answers") === right).length;
    console.log(`${ok}/${got.filter((item) => item.verdicts).length} ${question} | ${line} (should ${right ? "answer" : "not answer"}) ${verdicts.join(" ")}`);
  }
}

void main();
