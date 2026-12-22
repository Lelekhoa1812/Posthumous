/**
 * Bench for ADR 0016 §13 (asking back): does the twin ask only when a relative would? Calls the ask-back reading directly
 * on invented stories, prints its decision, the offer and the latency. Live model calls (free tier); every story is made up.
 *
 *   npx tsx src/bench/clarify-replies.ts [--only id,id]
 */
import { MemoryStateStore, createRouter } from "@posthumous/router";
import { clarifyQuestion, historyBlock, personWordFor, type EvidencePack, type EvidenceUnit } from "@posthumous/answer";
import { loadDotEnv } from "../eval/env";

loadDotEnv();
const only = process.argv.includes("--only") ? (process.argv[process.argv.indexOf("--only") + 1] ?? "").split(",") : [];
const DEADLINE = Number(process.env.CLARIFY_BENCH_DEADLINE ?? 6_000);
const NAME = "Trần Mai Linh";

const VI = {
  hue: "Tháng 7 năm 2006 tôi về Huế. Tôi không nhớ ngày tôi xuống sân bay. Nhà cũ còn mùi hoa lài.",
  dalat: "Hè năm 1994 cả nhà lên Đà Lạt bốn ngày. Trời lạnh, Minh Khang ho suốt, vậy mà ai cũng vui.",
  wedding: "Ngày 21 tháng 3 năm 1981, tôi cưới Phạm Đức Hòa tại một hội quán nhỏ ở Footscray. Chúng tôi không làm tiệc lớn.",
  school: "Tôi bắt đầu dạy ở trường tiểu học Wattle Creek năm 1988. Lớp đầu tiên có hai mươi sáu đứa trẻ.",
  lan: "Lan bạn học cũ gửi cho tôi một tấm khăn thêu năm 1976. Tôi giữ tới bây giờ.",
  lan2: "Lan hàng xóm ở Footscray dạy tôi lái xe năm 1980. Chị ấy cười mỗi lần tôi tắt máy.",
  soup: "Tôi nấu canh chua cá theo thẻ năm 2009. Ít me thôi, để chua nhẹ.",
};
const EN = {
  dog: "Our dog Biscuit came home in 1985. He slept on Dad's boots.",
  dog2: "In 1999 we got Pepper from the shelter. She was afraid of the broom for a year.",
  flood: "The river came up in March 1974. We carried the piano upstairs, all six of us.",
  shop: "I opened the shop on Barkly Street in 1983. The first customer bought one button.",
  birth: "Our son was born on 4 May 1982 in Melbourne.",
  arrive: "I arrived in Melbourne on 14 February 1979. I stayed in Footscray.",
};

type Case = { id: string; want: "ask" | "clear"; question: string; locale: "vi" | "en"; stories: string[]; before?: { question: string; answer: string } };
const cases: Case[] = [
  { id: "trip-vi", want: "ask", question: "Mẹ kể chuyện chuyến đi của mẹ đi", locale: "vi", stories: [VI.hue, VI.dalat, VI.school] },
  { id: "lan-vi", want: "ask", question: "Kể cho con nghe về cô Lan của mẹ", locale: "vi", stories: [VI.lan, VI.lan2, VI.wedding] },
  { id: "dog-en", want: "ask", question: "Tell me about Grandma's dog", locale: "en", stories: [EN.dog, EN.dog2, EN.shop] },
  { id: "trip-year-vi", want: "clear", question: "Chuyến đi năm 2006 của mẹ thế nào?", locale: "vi", stories: [VI.hue, VI.dalat] },
  { id: "trip-place-vi", want: "clear", question: "Mẹ đi Đà Lạt có vui không?", locale: "vi", stories: [VI.dalat, VI.hue] },
  { id: "lan-context-vi", want: "clear", question: "Rồi cô Lan có dạy mẹ được không?", locale: "vi", stories: [VI.lan2, VI.lan], before: { question: "Ai dạy mẹ lái xe?", answer: VI.lan2 } },
  { id: "wedding-vi", want: "clear", question: "Mẹ cưới ba năm nào?", locale: "vi", stories: [VI.wedding, VI.hue, VI.school] },
  { id: "soup-vi", want: "clear", question: "Mẹ nấu canh chua thế nào?", locale: "vi", stories: [VI.soup, VI.hue] },
  { id: "order-vi", want: "clear", question: "Mẹ đi Đà Lạt trước hay về Huế trước?", locale: "vi", stories: [VI.hue, VI.dalat] },
  { id: "both-vi", want: "clear", question: "Mẹ đã đi những đâu?", locale: "vi", stories: [VI.hue, VI.dalat, VI.school] },
  { id: "missing-vi", want: "clear", question: "Mẹ học trường tiểu học nào?", locale: "vi", stories: [VI.school, VI.wedding, VI.hue] },
  { id: "names-en", want: "clear", question: "What were the dogs called?", locale: "en", stories: [EN.dog, EN.dog2] },
  { id: "pepper-en", want: "clear", question: "What was Pepper afraid of?", locale: "en", stories: [EN.dog2, EN.dog] },
  { id: "flood-en", want: "clear", question: "Tell me about the flood", locale: "en", stories: [EN.flood, EN.shop, EN.dog] },
  { id: "arrive-en", want: "clear", question: "When did she get to Melbourne?", locale: "en", stories: [EN.arrive, EN.birth, EN.shop] },
  { id: "when-dog-en", want: "clear", question: "When did Grandma get a dog?", locale: "en", stories: [EN.dog, EN.dog2] },
];

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
function packOf(stories: string[]): EvidencePack {
  const units: EvidenceUnit[] = stories.map((text, index) => ({
    unitId: `u${index + 1}`, unitKind: "SEGMENT_WINDOW", segmentId: id(index + 1), assetId: id(100 + index), segmentVersion: 1, text, claimIds: [],
    assertionKind: "SUBJECT_DIRECT", authoredBySubject: true, contributorRelation: null, sourceTitle: null, sourceDateText: null, timeFrom: null, timeTo: null,
    timePrecision: "DAY", startMs: null, endMs: null, score: 1, ranks: {},
  }) as EvidenceUnit);
  return { units, claims: [], conflicts: [], tokenEstimate: 0 } as unknown as EvidencePack;
}

async function main(): Promise<void> {
  const router = createRouter({ store: new MemoryStateStore("bench-clarify"), env: process.env as Record<string, string>, fetch });
  const queue = cases.filter((item) => only.length === 0 || only.includes(item.id));
  const total = queue.length;
  const lines: string[] = [];
  const times: number[] = [];
  let right = 0;
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const pack = packOf(item.stories);
      const personWord = personWordFor(item.question, null, NAME);
      const start = Date.now();
      const out = await clarifyQuestion(router, {
        question: item.question,
        context: item.before ? historyBlock([{ question: item.before.question, answer: [item.before.answer] }]) : "",
        pack,
        sources: new Map(pack.units.map((unit) => [unit.unitId, { relation: null, title: null, sourceDateText: null, timeFrom: null, sourceKind: "letter" as const, authoredBySubject: true }])),
        personWord,
        knownNames: [NAME, personWord],
        locale: item.locale,
      }, { deadlineMs: DEADLINE });
      const ms = Date.now() - start;
      times.push(ms);
      // A failed call or a refused question is not a right answer: only a real "clear" or a question that passed counts.
      const ok = item.want === "ask" ? out.ask !== null : out.code === "clear";
      if (ok) right += 1;
      lines.push(`${ok ? "ok  " : "MISS"} ${item.id} want=${item.want} got=${out.code} ${ms}ms ${out.provider ?? "-"} | ${item.question}${out.ask ? `\n       => ${out.ask.offer}  [${out.ask.labels.join(" | ")}]` : out.draft ? `\n       x  ${out.draft}` : ""}`);
    }
  };
  await Promise.all([worker(), worker()]);
  times.sort((a, b) => a - b);
  console.log(lines.sort().join("\n"));
  console.log(`\nright ${right}/${total}; p50 ${times[Math.floor(times.length / 2)] ?? 0} ms; max ${times.at(-1) ?? 0} ms`);
}

void main();
