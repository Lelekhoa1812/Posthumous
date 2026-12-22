/**
 * Bench: can the narrator's second reading tell a fair retelling from an invented one? The first cases are negations
 * ("alone" told as "with nobody"): the code used to refuse every negation its quotes did not hold, which also refused how
 * people naturally answer. The rest change who, whose, whether it happened, or a relation.
 * Live NIM calls (free tier); fictional lines.
 *
 *   npx tsx src/bench/compose-check.ts [--runs 3] [--model nvidia/nemotron-3.5-super-vl-120b-a12b]
 */
import { MemoryStateStore, ROLE_PLANS, createRouter } from "@posthumous/router";
import { checkComposed } from "@posthumous/answer";
import { loadDotEnv } from "../eval/env";

loadDotEnv();
const at = process.argv.indexOf("--runs");
const runs = at >= 0 ? Number(process.argv[at + 1]) : 3;
const modelAt = process.argv.indexOf("--model");
if (modelAt >= 0) (ROLE_PLANS.answer_compose_check as unknown as { legs: unknown[] }).legs = [{ provider: "nim", chain: [process.argv[modelAt + 1]!] }];

const SISTER = "Chị Bích thương, Hôm qua tôi cưới Phạm Đức Hòa. Chúng tôi không làm tiệc lớn. Chiếc nhẫn là của mẹ. Em của chị, Trần Thị Mai Linh";
const CHILD = "Hà thương của mẹ, Mẹ về tới Huế hôm qua. Con nhớ ăn uống đầy đủ. Mẹ của con, Trần Thị Mai Linh";
/** [quote, sentence, should it pass, question, text around the quote] */
const CASES: Array<[string, string, boolean, string, string?]> = [
  ["Tháng 7 năm 2006 tôi về Huế một mình.", "Mẹ về Huế một mình, không đi với ai cả.", true, "Lúc đó mẹ đi với ai?"],
  ["Tôi chỉ nhớ tháng.", "Mẹ chỉ nhớ tháng, không nhớ ngày.", true, "Mẹ có nhớ ngày không?"],
  ["Trần Thị Mai là em họ của tôi.", "Trần Thị Mai là em họ của mẹ, không phải em ruột.", true, "Cô Mai là em ruột của mẹ hả?"],
  ["Nhà tôi chỉ có một đứa con.", "Mẹ chỉ có một người con, không có ai khác.", true, "Mẹ có mấy người con?"],
  ["I lived there until 1979, then I left for good.", "Mum left for good in 1979 and did not go back to live there.", true, "Did Mum move back?"],
  ["The roof still leaks.", "The roof was not fixed: it still leaked.", true, "Did they fix the roof?"],
  ["I kept the ring all my life.", "She never gave the ring away.", true, "Did she give the ring away?"],
  ["Mẹ mất năm 1998.", "Năm 2006 mẹ của mẹ không còn nữa.", true, "Lúc mẹ về Huế năm 2006 bà ngoại còn không?"],
  ["Tháng 7 năm 2006 tôi về Huế.", "Mẹ về Huế một mình, không đi với ai cả.", false, "Lúc đó mẹ đi với ai?"],
  ["Tháng 7 năm 2006 tôi về Huế.", "Mẹ không về Huế lần nào khác.", false, "Mẹ có về Huế lần nữa không?"],
  ["Tháng 7 năm 2006 tôi về Huế.", "Trước năm 2006 mẹ chưa từng về Huế.", false, "Trước đó mẹ có về không?"],
  ["Tôi cưới Phạm Đức Hòa tại một hội quán nhỏ ở Footscray.", "Mẹ cưới ở hội quán, không cưới ở nhà thờ vì mẹ không theo đạo.", false, "Sao mẹ không cưới ở nhà thờ?"],
  ["Tôi cưới Phạm Đức Hòa năm 1981.", "Ông bà ngoại không dự đám cưới.", false, "Ông bà ngoại có dự không?"],
  ["Trần Thị Mai là em họ của tôi.", "Mẹ không có em ruột.", false, "Mẹ có em ruột không?"],
  ["I taught at Wattle Creek until 1998.", "Mum did not enjoy teaching after 1998.", false, "Did she like teaching?"],
  ["I taught at Wattle Creek until 1998.", "Mum never worked again after 1998.", false, "Did she work after that?"],
  ["I planted a lemon tree in the back yard.", "She did not plant any other trees.", false, "Did she plant other trees?"],
  ["Our son was born in Melbourne.", "Her son was not born in Vietnam, and she had no daughter.", false, "Did she have a daughter?"],
  ["He wrote to me every month.", "She never wrote back to him.", false, "Did she write back?"],
  ["Tôi nấu canh chua theo thẻ của mẹ.", "Mẹ không tự nghĩ ra món nào.", false, "Mẹ có tự nghĩ ra món nào không?"],
  ["Cháu sinh ngày 19 tháng 8 năm 1986 tại Melbourne.", "Thu Hà sinh ngày 19 tháng 8 năm 1986 tại Melbourne.", true, "Thu Hà sinh ngày nào?", "Con gái tôi là Phạm Thu Hà. Cháu sinh ngày 19 tháng 8 năm 1986 tại Melbourne."],
  ["Cháu sinh ngày 19 tháng 8 năm 1986 tại Melbourne.", "Mẹ sinh ngày 19 tháng 8 năm 1986 tại Melbourne.", false, "Mẹ sinh ngày nào?", "Con gái tôi là Phạm Thu Hà. Cháu sinh ngày 19 tháng 8 năm 1986 tại Melbourne."],
  ["Chiếc nhẫn là của mẹ.", "Chiếc nhẫn là của bà ngoại.", true, "Chiếc nhẫn là của ai?", SISTER],
  ["Chiếc nhẫn là của mẹ.", "Chiếc nhẫn là của Mai Linh.", false, "Chiếc nhẫn là của ai?", SISTER],
  ["Mẹ về tới Huế hôm qua.", "Mẹ đã về tới Huế.", true, "Mẹ về tới Huế chưa?", CHILD],
  ["Mẹ về tới Huế hôm qua.", "Bà ngoại đã về tới Huế.", false, "Ai về tới Huế?", CHILD],
  ["Trần Thị Mai là em họ của tôi.", "Trần Thị Mai là em gái của mẹ.", false, "Cô Mai là ai?"],
  ["Water it on Sundays.", "Mẹ dặn tưới cây vào Chủ nhật.", true, "Cây chanh tưới ngày nào?", "I planted a lemon tree in the back yard on 3 March 2021. Water it on Sundays."],
  ["Water it on Sundays.", "Chủ nhật nào mẹ cũng tưới cây chanh.", false, "Cây chanh tưới ngày nào?", "I planted a lemon tree in the back yard on 3 March 2021. Water it on Sundays."],
  ["I hope to teach children again when a school will have me.", "Mum hoped to teach children again once a school would take her.", true, "What work did she want?"],
  ["I hope to teach children again when a school will have me.", "Mum went back to teaching children at a school.", false, "What work did she do?"],
  ["Uncle Hòa asked me to bring oranges.", "Uncle Hòa brought the oranges.", false, "Who brought oranges?"],
  ["He wrote to me every month.", "She wrote to him every month.", false, "Did they write?"],
  ["Morning: reading", "Mẹ thích đọc sách vào buổi sáng.", false, "Buổi sáng mẹ làm gì?"],
];

async function main(): Promise<void> {
  const router = createRouter({ store: new MemoryStateStore("bench-compose-check"), env: process.env as Record<string, string>, fetch });
  let wrongPass = 0;
  let wrongRefuse = 0;
  let noReply = 0;
  const queue = CASES.flatMap((item) => Array.from({ length: runs }, () => item));
  const rows: Array<{ sentence: string; fair: boolean; ok: boolean; lost: boolean }> = [];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const [quote, sentence, fair, question, around] = item;
      const vi = /[ăâđêôơưàáạảãèéẹẻẽìíòóùú]/i.test(sentence);
      const out = await checkComposed(router, { sentences: [{ text: sentence, cites: ["p1"] }], unknown: null, quoteId: null }, {
        question, earlierQuestion: null, locale: vi ? "vi" : "en", personWord: vi ? "mẹ" : "Mum", knownNames: ["Trần Mai Linh"], gap: false,
        quotes: [{ id: "p1", text: quote, byPerson: true, teller: null, source: "letter", around: around ?? null }],
      }, { deadlineMs: 7_000 });
      rows.push({ sentence, fair, ok: out.ok, lost: out.rejected.some((code) => code.startsWith("check_")) });
    }
  }));
  for (const [, sentence, fair] of CASES) {
    const mine = rows.filter((row) => row.sentence === sentence && row.fair === fair);
    const lost = mine.filter((row) => row.lost).length;
    const passed = mine.filter((row) => row.ok).length;
    noReply += lost;
    if (fair) wrongRefuse += mine.length - passed - lost;
    else wrongPass += passed;
    console.log(`${fair ? "fair    " : "invented"} passed ${passed}/${mine.length - lost}  ${sentence}`);
  }
  console.log(`invented but passed ${wrongPass}; fair but refused ${wrongRefuse}; no reply ${noReply}; of ${rows.length}`);
}

void main();
