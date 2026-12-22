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
const cases: Array<[question: string, line: string, unit: string, right: boolean]> = [
  ["Me nghi day vao ngay nao?", TREE, LETTER, false],
  ["Mẹ nghỉ dạy vào ngày nào?", TREE, LETTER, false],
  ["Cay chanh phai tuoi vao ngay nao?", TREE, LETTER, false],
  ["Cây chanh phải tưới vào ngày nào?", TREE, LETTER, false],
  ["Me nghi day vao ngay nao?", RETIRED, RETIRED, true],
  ["Cay chanh phai tuoi vao ngay nao?", "Water it on Sundays.", LETTER, true],
  ["Me trong cay chanh ngay nao?", TREE, LETTER, true],
];
const RUNS = 6;
const router = createRouter({ store: new MemoryStateStore("bench-relevance-dates"), env: process.env as Record<string, string>, fetch });

async function main(): Promise<void> {
  for (const [question, line, text, right] of cases) {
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
