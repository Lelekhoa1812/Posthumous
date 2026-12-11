/**
 * Live probe (free tier): does the relevance judge drop a true, cited line about the subject herself when the
 * question asks about someone else ("Has Thu Hà married?" answered with "I married Phạm Đức Hòa")? Controls must
 * stay kept. Prints the verdicts only.
 * Run: set -a; source .env; set +a; apps/web/node_modules/.bin/tsx packages/services/scripts/relevance-person.ts [runs]
 */
import { checkRelevance } from "@posthumous/answer";
import { RedisStateStore, createRouter } from "@posthumous/router";
import { redisKeyNamespace } from "@posthumous/store-scope";

const router = createRouter({ store: new RedisStateStore(redisKeyNamespace()), env: process.env as Record<string, string> });
const WEDDING = "Hôm qua, ngày 21 tháng 3 năm 1981, tôi cưới Phạm Đức Hòa tại một hội quán nhỏ ở Footscray.";
const BORN = "I was born on 12 March 1948 in Huế.";
const SON = "On 4 May 1982 our son was born in Melbourne.";
const HUSBAND = "Tôi gọi Hòa là chồng.";
const LETTER = "Footscray, ngày 22 tháng 3 năm 1981\n\nChị Bích thương,\n\n" + WEDDING + " Tôi gọi Hòa là chồng. Tôi không gọi Hòa là con.\n\nChúng tôi không làm tiệc lớn. Chiếc nhẫn là của mẹ.\n\nEm của chị,\nTrần Thị Mai Linh";
const cases: { q: string; line: string; subject: boolean; keep: boolean; unitText?: string }[] = [
  { q: "Thu Hà đã kết hôn chưa?", line: WEDDING, subject: true, keep: false, unitText: LETTER },
  { q: "Thu Hà đã kết hôn chưa?", line: HUSBAND, subject: true, keep: false, unitText: LETTER },
  { q: "Has Thu Hà married?", line: HUSBAND, subject: true, keep: false, unitText: LETTER },
  { q: "Bà gọi ông Hòa là gì?", line: HUSBAND, subject: true, keep: true, unitText: LETTER },
  { q: "Chị Bích đã lấy chồng chưa?", line: WEDDING, subject: true, keep: false, unitText: LETTER },
  { q: "Bà cưới ông năm nào?", line: WEDDING, subject: true, keep: true, unitText: LETTER },
  { q: "Thu Hà đã kết hôn chưa?", line: WEDDING, subject: true, keep: false },
  { q: "Has Thu Hà married?", line: WEDDING, subject: true, keep: false },
  { q: "When was Minh Khang's wife born?", line: BORN, subject: true, keep: false },
  { q: "Where was cousin Mai born?", line: BORN, subject: true, keep: false },
  { q: "Did Minh Khang marry in Footscray?", line: WEDDING, subject: true, keep: false },
  { q: "Khi nào bà cưới ông?", line: WEDDING, subject: true, keep: true },
  { q: "When did Mai Linh marry Hòa?", line: WEDDING, subject: true, keep: true },
  { q: "Where were you born?", line: BORN, subject: true, keep: true },
  { q: "When was Minh Khang born?", line: SON, subject: true, keep: true },
  { q: "Did you have a big wedding?", line: WEDDING, subject: true, keep: true },
  { q: "Did she plant the lemon tree before or after she retired?", line: "I retired on 13 December 2019.", subject: true, keep: true },
  { q: "Did she plant the lemon tree before or after she retired?", line: "I planted a lemon tree in the back yard on 3 March 2021.", subject: true, keep: true },
  { q: "Did her mother die before she retired?", line: "I retired on 13 December 2019.", subject: true, keep: true },
  { q: "Which came first, the 2009 kitchen card or the lemon tree planted in 2021?", line: "Written by Mai Linh Tran in 2009", subject: false, keep: true },
  { q: "Which came first, her 2004 letter saying she had not gone back to Huế, or her July 2006 visit?", line: "In July 2006 I finally went back to Huế.", subject: true, keep: true },
  { q: "Cái nào trước, thiệp bếp năm 2009 hay cây chanh trồng năm 2021?", line: "I planted a lemon tree in the back yard on 3 March 2021.", subject: true, keep: true },
  { q: "Which came first, the 2009 kitchen card or the lemon tree planted in 2021?", line: "Minh Khang, please bring the blue teapot to Sunday lunch.", subject: true, keep: false },
  { q: "Mẹ cưới ba ở đâu vậy?", line: WEDDING, subject: true, keep: true },
];
const runs = Number(process.argv[2] ?? 1);
let ok = 0;
let total = 0;
const tally: Record<string, { ok: number; total: number }> = {};
for (let run = 0; run < runs; run++) {
  for (const c of cases) {
    const pack = {
      units: [{ unitId: "u1", segmentId: "s1", assetId: "a1", version: 1, text: c.unitText ?? c.line, authoredBySubject: c.subject, sourceTitle: "Letter", contextHeader: null }],
    } as never;
    const prop = { id: "p1", text: c.line, kind: "DIRECT" as const, claimIds: [], directQuote: true, evidence: [{ unitId: "u1", segmentId: "s1", assetId: "a1", version: 1, charStart: (c.unitText ?? c.line).indexOf(c.line), charEnd: (c.unitText ?? c.line).indexOf(c.line) + c.line.length, quote: c.line }] };
    const out = await checkRelevance(router, { question: c.q, context: "", propositions: [prop as never], pack, subjectName: "Trần Thị Mai Linh" }, { deadlineMs: 8000 });
    const verdict = out.verdicts?.get("p1") ?? "none";
    const kept = verdict !== "unrelated" && verdict !== "none";
    const good = kept === c.keep;
    total++;
    if (good) ok++;
    const by = out.provider ?? "none";
    tally[by] ??= { ok: 0, total: 0 };
    tally[by].total++;
    if (good) tally[by].ok++;
    console.log(`${good ? "ok " : "BAD"} ${by} want=${c.keep ? "keep" : "drop"} got=${verdict} | ${c.q}`);
  }
}
console.log({ ok, total, byProvider: tally });
process.exit(0);
