import { describe, expect, it } from "vitest";
import { composeAnswer, composeProblems, composeQuotes, personWordFor, type ComposeInput, type ComposedAnswer, withoutShown } from "../../src/compose";
import type { VerifiedProposition } from "../../src/types";
import { pack, unit } from "./pack";

/** Mock router (tests only): replies in order, one body per call. */
function mockRouterSequence(bodies: Array<string | Error>) {
  const calls: string[] = [];
  let index = 0;
  return {
    calls,
    router: {
      complete: async (opts: { messages: Array<{ content: string }> }) => {
        calls.push(opts.messages.map((message) => message.content).join("\n"));
        const body = bodies[index++] ?? new Error("no more replies");
        if (body instanceof Error) throw body;
        return { text: body, provider: "mock", model: "mock-model" };
      },
    } as never,
  };
}

const wedding = "Hôm qua, ngày 21 tháng 3 năm 1981, tôi cưới Phạm Đức Hòa tại một hội quán nhỏ ở Footscray.";
const birth = "On 4 May 1982 our son was born in Melbourne.";
const input: ComposeInput = {
  question: "Việc nào xảy ra trước: Mai Linh cưới Hòa hay con trai Minh Khang ra đời?",
  earlierQuestion: null,
  locale: "vi",
  personWord: "Mai Linh",
  knownNames: ["Trần Mai Linh", "Mai Linh"],
  gap: false,
  quotes: [
    { id: "p1", text: wedding, byPerson: true, teller: null, source: "letter, 22 March 1981" },
    { id: "p2", text: birth, byPerson: true, teller: null, source: "letter, 1982" },
  ],
};

const good: ComposedAnswer = {
  sentences: [
    { text: "Mai Linh cưới Hòa trước: đám cưới ngày 21 tháng 3 năm 1981, còn con trai ra đời ngày 4 tháng 5 năm 1982 ở Melbourne.", cites: ["p1", "p2"] },
  ],
  unknown: null,
  quoteId: "p1",
};

describe("composeProblems", () => {
  it("passes a narrator answer that keeps every number and name of its quotes, including a month named in English", () => {
    expect(composeProblems(good, input)).toEqual([]);
  });
  it("rejects a number or a name the cited quotes do not hold", () => {
    expect(composeProblems({ ...good, sentences: [{ text: "Mai Linh cưới Hòa năm 1980.", cites: ["p1", "p2"] }] }, input)).toContain("new_number");
    expect(composeProblems({ ...good, sentences: [{ text: "Mai Linh cưới Hòa ở Sydney năm 1981, con trai ra đời năm 1982.", cites: ["p1", "p2"] }] }, input)).toContain("new_name");
  });
  it("rejects speaking as the person, an uncited quote, a bad cite and a contributor quote offered as hers", () => {
    expect(composeProblems({ ...good, sentences: [{ text: "Tôi cưới Hòa năm 1981, con trai ra đời năm 1982.", cites: ["p1", "p2"] }] }, input)).toContain("first_person");
    // "một mình" is "alone", not "I".
    expect(composeProblems({ ...good, sentences: [{ text: "Mẹ về Huế một mình, tự mình nấu ăn.", cites: ["p1"] }] }, input)).not.toContain("first_person");
    expect(composeProblems({ ...good, sentences: [{ text: "Mình về Huế một mình.", cites: ["p1"] }] }, input)).toContain("first_person");
    expect(composeProblems({ ...good, sentences: [{ text: "Mai Linh cưới Hòa năm 1981.", cites: ["p1"] }] }, input)).toContain("uncited_quote");
    expect(composeProblems({ ...good, sentences: [{ text: "Mai Linh cưới Hòa năm 1981.", cites: ["p9"] }] }, input)).toContain("bad_cite");
    const told = { ...input, quotes: [input.quotes[0]!, { ...input.quotes[1]!, byPerson: false, teller: "Minh Đức" }] };
    expect(composeProblems({ ...good, quoteId: "p2" }, told)).toContain("bad_quote_id");
  });
  it("rejects a draft that talks about itself, repeats itself, works out a span or attributes her own words to her", () => {
    // Defects seen in the 2026-12-22 composer bench (t-04, t-12, t-01, t-06, mh-07).
    const repeated = "Mai Linh cưới Hòa năm 1981, con trai ra đời năm 1982. Mai Linh kể như vậy. Mai Linh kể như vậy. Mai Linh kể như vậy.";
    const problems = composeProblems({ ...good, sentences: [{ text: repeated, cites: ["p1", "p2"] }] }, input);
    expect(problems).toEqual(expect.arrayContaining(["sentence_count", "repeated", "meta"]));
    expect(composeProblems({ ...good, sentences: [{ text: "Mai Linh cưới Hòa năm 1981. Câu trả lời này dựa trên lời kể của Mai Linh.", cites: ["p1", "p2"] }] }, input)).toContain("meta");
    expect(composeProblems({ ...good, sentences: [{ text: "Mai Linh cưới Hòa năm 1981, con trai ra đời sau đó một năm.", cites: ["p1", "p2"] }] }, input)).toContain("derived_span");
    expect(composeProblems({ ...good, sentences: [{ text: "Mai Linh cưới Hòa năm 1981, con trai ra đời năm 1982, cách nhau hơn một năm.", cites: ["p1", "p2"] }] }, input)).toContain("derived_span");
    expect(composeProblems({ ...good, sentences: [{ text: "Mai Linh cưới Hòa ngày 21 tháng 3 năm 1981, con trai ra đời ngày 4 tháng 5 năm 1982, cách nhau hơn một năm.", cites: ["p1", "p2"] }] }, input)).not.toContain("derived_span");
    expect(composeProblems({ ...good, sentences: [{ text: "Mai Linh cưới Hòa năm 1981, con trai ra đời năm 1982, theo lời Mai Linh.", cites: ["p1", "p2"] }] }, input)).toContain("self_attribution");
    expect(composeProblems({ ...good, sentences: [{ text: "Mai Linh cưới Hòa năm 1981, con trai ra đời năm 1982 (theo thư).", cites: ["p1", "p2"] }] }, input)).not.toContain("markup");
    expect(composeProblems({ ...good, sentences: [{ text: "Mai Linh cưới Hòa năm 1981, con trai ra đời năm 1982 [theo thư].", cites: ["p1", "p2"] }] }, input)).toContain("markup");
    // Dates on both sides of "trước" are not a worked-out span.
    expect(composeProblems({ ...good, sentences: [{ text: "Mai Linh cưới Hòa trước, năm 1981; con trai ra đời năm 1982.", cites: ["p1", "p2"] }] }, input)).toEqual([]);
  });

  it("rejects the listener's word for the person when her own line uses that word for someone else", () => {
    const mum: ComposeInput = { ...input, question: "Mẹ ơi, bà ngoại con mất năm nào?", personWord: "mẹ", quotes: [{ id: "p1", text: "Mẹ mất năm 1998.", byPerson: true, teller: null, source: null }] };
    const draft = { sentences: [{ text: "Mẹ mất năm 1998.", cites: ["p1"] }], unknown: null, quoteId: "p1" };
    expect(composeProblems(draft, mum)).toContain("kin_collision");
    expect(composeProblems({ ...draft, sentences: [{ text: "Bà ngoại mất năm 1998.", cites: ["p1"] }] }, mum)).toEqual([]);
    // A sibling word is the writer herself in a letter to an older sibling, so it is not a collision.
    const sister: ComposeInput = { ...mum, question: "Em ơi, cháu tên là gì?", personWord: "em ấy", quotes: [{ id: "p1", text: "Em đặt tên cháu là Phạm Minh Khang.", byPerson: true, teller: null, source: null }] };
    expect(composeProblems({ ...draft, sentences: [{ text: "Em ấy đặt tên cháu là Phạm Minh Khang.", cites: ["p1"] }] }, sister)).toEqual([]);
  });

  it("checks every before or after against the dates written in the sentence", () => {
    const ok = (text: string) => composeProblems({ ...good, sentences: [{ text, cites: ["p1", "p2"] }] }, input);
    expect(ok("Mai Linh cưới Hòa ngày 21 tháng 3 năm 1981, trước khi con trai ra đời ngày 4 tháng 5 năm 1982.")).toEqual([]);
    expect(ok("Mai Linh cưới Hòa năm 1982, trước khi con trai ra đời năm 1981.")).toContain("unverified_order");
    expect(ok("Con trai ra đời trước khi Mai Linh cưới Hòa.")).toContain("unverified_order");
    expect(ok("Sau khi cưới Hòa năm 1981, Mai Linh sinh con trai năm 1982.")).toEqual([]);
    expect(ok("Sau khi cưới Hòa năm 1982, Mai Linh sinh con trai năm 1981.")).toContain("unverified_order");
    expect(ok("Mai Linh cưới Hòa trước, năm 1981; con trai ra đời năm 1982.")).toEqual([]);
    const english = { sentences: [{ text: "Mai Linh married Hòa on 21 March 1981, before her son was born on 4 May 1982.", cites: ["p1", "p2"] }] };
    expect(composeProblems({ ...good, ...english }, { ...input, locale: "en" })).toEqual([]);
    // "trước nhà" is a place ("in front of the house"), also next to a year; "trước khi" stays an order.
    const lemon: ComposeInput = { ...input, quotes: [{ id: "p1", text: "Cây chanh trước nhà mẹ trồng năm 1995, năm ba con vào lớp một.", byPerson: true, teller: null, source: null }] };
    const one = (text: string) => composeProblems({ sentences: [{ text, cites: ["p1"] }], unknown: null, quoteId: "p1" }, lemon);
    expect(one("Cây chanh ở trước nhà, Mai Linh trồng năm 1995.")).not.toContain("unverified_order");
    expect(one("Mai Linh trồng cây chanh năm 1995, trước khi các con vào lớp một.")).toContain("unverified_order");
    // Same year, both days known: ordered by the day.
    expect(ok("Con trai ra đời ngày 4 tháng 5 năm 1982, sau khi Mai Linh cưới Hòa ngày 21 tháng 3 năm 1981.")).toEqual([]);
  });

  it("reads Vietnamese words that look like English pronouns as Vietnamese, and leaves a no the quote implies to the second reading", () => {
    const card: ComposeInput = { ...input, question: "Thẻ bếp liệt kê những nguyên liệu nào?", quotes: [{ id: "p1", text: "Cá, cà chua, dứa, me, rau thơm.", byPerson: true, teller: null, source: null }] };
    expect(composeProblems({ sentences: [{ text: "Thẻ bếp liệt kê cá, cà chua, dứa, me và rau thơm.", cites: ["p1"] }], unknown: null, quoteId: null }, card)).toEqual([]);
    const cousin: ComposeInput = { ...input, question: "Trần Thị Mai có phải là em gái của Mai Linh không?", quotes: [{ id: "p1", text: "Trần Thị Mai is my cousin.", byPerson: true, teller: null, source: null }] };
    const no = { sentences: [{ text: "Không, Trần Thị Mai là em họ của Mai Linh, không phải em gái.", cites: ["p1"] }], unknown: null, quoteId: null };
    expect(composeProblems(no, cousin)).toEqual([]);
    expect(composeProblems(no, { ...cousin, question: "Trần Thị Mai là ai đối với Mai Linh?" })).toEqual([]);
  });

  it("refuses someone else's account stated as a fact about the person without saying whose it is", () => {
    const chat: ComposeInput = { ...input, question: "Cháu tên Minh, ở Sydney, vậy cháu là ai trong gia đình mình?", quotes: [{ id: "p1", text: "I am Minh Đức, the nephew in Sydney, not Minh Khang.", byPerson: false, teller: "Minh Đức", source: null }] };
    const swapped = { sentences: [{ text: "Mai Linh là cháu Minh Đức, cháu ở Sydney, không phải Minh Khang.", cites: ["p1"] }], unknown: null, quoteId: null };
    expect(composeProblems(swapped, chat)).toContain("unattributed_account");
    const told = { ...swapped, sentences: [{ text: "Theo lời Minh Đức, Minh Đức là cháu ở Sydney, không phải Minh Khang.", cites: ["p1"] }] };
    expect(composeProblems(told, chat)).not.toContain("unattributed_account");
  });

  it("allows quoted first person and checks a gap sentence against the question's words", () => {
    expect(composeProblems({ ...good, sentences: [{ text: `Mai Linh viết: “${wedding}” Con trai ra đời năm 1982.`, cites: ["p1", "p2"] }] }, input)).toEqual([]);
    const partial = { ...input, gap: true, question: "Mai Linh cưới Hòa năm nào, và ai làm phù dâu?" };
    expect(composeProblems({ ...good, unknown: "Các câu chuyện không kể ai làm phù dâu." }, partial)).toEqual([]);
    expect(composeProblems({ ...good, unknown: "Các câu chuyện không kể ai làm phù dâu vì trời mưa to." }, partial)).toContain("unknown_new_words");
    expect(composeProblems({ ...good, unknown: "Các câu chuyện không kể ai làm phù dâu." }, input)).toContain("unknown_without_gap");
  });

  it("refuses a gap sentence that restates the previous question when this question stands alone", () => {
    const standalone: ComposeInput = {
      ...input,
      gap: true,
      question: "Mai Linh đến Melbourne trước hay bức thư ngày 18 tháng 2 năm 1979 được viết trước?",
      earlierQuestion: "Việc nào xảy ra trước: Mai Linh cưới Hòa hay con trai Minh Khang ra đời?",
      quotes: [{ id: "p1", text: "I arrived in Melbourne on 14 February 1979.", byPerson: true, teller: null, source: null }],
    };
    expect(
      composeProblems(
        {
          sentences: [{ text: "Mai Linh đến Melbourne ngày 14 tháng 2 năm 1979.", cites: ["p1"] }],
          unknown: "Không tìm thấy trong các câu chuyện ngày cưới của cô với Hòa.",
          quoteId: null,
        },
        standalone,
      ),
    ).toContain("unknown_new_words");
  });

  it("lets a follow-up gap sentence use the earlier question's words", () => {
    const follow: ComposeInput = {
      ...input,
      gap: true,
      question: "Lúc đó mẹ ở đâu?",
      earlierQuestion: "Mẹ trồng cây chanh khi nào?",
      quotes: [{ id: "p1", text: "I am staying in Footscray.", byPerson: true, teller: null, source: null }],
    };
    expect(
      composeProblems(
        {
          sentences: [{ text: "Lúc đó Mai Linh ở Footscray.", cites: ["p1"] }],
          unknown: "Không tìm thấy trong các câu chuyện mẹ trồng cây chanh ở đâu.",
          quoteId: null,
        },
        follow,
      ),
    ).not.toContain("unknown_new_words");
  });
});

describe("composeAnswer", () => {
  it("refuses a pointing word copied from the question, but not a time or place word", () => {
    const label: ComposeInput = {
      ...input,
      question: "Việc đó có ghi nhãn gì không?",
      earlierQuestion: "Mẹ trồng cây chanh khi nào?",
      quotes: [{ id: "p1", text: "The label says Eureka.", byPerson: true, teller: null, source: null }],
    };
    const draft = (text: string): ComposedAnswer => ({ sentences: [{ text, cites: ["p1"] }], unknown: null, quoteId: null });
    expect(composeProblems(draft("Việc đó ghi nhãn là Eureka."), label)).toContain("copied_deixis");
    expect(composeProblems(draft("Cây chanh có nhãn Eureka."), label)).not.toContain("copied_deixis");
    const when = { ...label, question: "Lúc đó mẹ ở đâu?", quotes: [{ id: "p1", text: "I am staying in Footscray.", byPerson: true, teller: null, source: null }] };
    expect(composeProblems(draft("Lúc đó Mai Linh ở Footscray."), when)).not.toContain("copied_deixis");
    // A capitalised kind of place is not a new name, and a line carried twice is cited once.
    const school = { ...label, question: "Mẹ đi dạy ở đâu?", quotes: [{ id: "p1", text: "I started teaching at Wattle Creek Primary School in 1988.", byPerson: true, teller: null, source: null }, { id: "p2", text: "I started teaching at Wattle Creek Primary School in 1988.", byPerson: true, teller: null, source: null }] };
    const taught = composeProblems(draft("Mẹ bắt đầu dạy học tại Trường Tiểu học Wattle Creek vào năm 1988."), school);
    expect(taught).not.toContain("new_name");
    expect(taught).not.toContain("uncited_quote");
  });

  it("returns the draft only when the server checks and the entailment reading both pass", async () => {
    const draft = JSON.stringify({ answer: good.sentences, unknown: null, quote_id: "p1" });
    const ok = mockRouterSequence([draft, JSON.stringify({ results: [{ id: "c1", entailed: true, reason: "orders two dated events" }] })]);
    const result = await composeAnswer(ok.router, input);
    expect(result.answer?.sentences[0]?.text).toContain("1981");
    expect(result.answer?.quoteId).toBe("p1");
    expect(ok.calls[0]).toContain("<<EVIDENCE compose>>");

    const notEntailed = mockRouterSequence([draft, JSON.stringify({ results: [{ id: "c1", entailed: false, reason: "adds a place" }] })]);
    expect((await composeAnswer(notEntailed.router, input)).rejected).toEqual(["not_entailed_c1"]);

    const bad = mockRouterSequence([JSON.stringify({ answer: [{ text: "Tôi cưới Hòa năm 1981.", cites: ["p1", "p2"] }], unknown: null, quote_id: null })]);
    const rejected = await composeAnswer(bad.router, input);
    expect(rejected.answer).toBeNull();
    expect(rejected.rejected).toContain("first_person");
    expect(bad.calls).toHaveLength(1);

    expect((await composeAnswer(mockRouterSequence([new Error("down")]).router, input)).answer).toBeNull();
    expect((await composeAnswer(mockRouterSequence(["not json"]).router, input)).rejected).toEqual(["schema"]);
  });

  it("drops a repeated sentence instead of the whole draft, and still checks every sentence left", async () => {
    const looping = "Mai Linh cưới Hòa năm 1981. Con trai ra đời năm 1982. Mai Linh cưới Hòa năm 1981. Con trai ra đời năm 1982.";
    const draft = JSON.stringify({ answer: [{ text: looping, cites: ["p1", "p2"] }], unknown: null, quote_id: null });
    const ok = mockRouterSequence([draft, JSON.stringify({ results: [{ id: "c1", entailed: true, reason: "ok" }, { id: "c2", entailed: true, reason: "ok" }] })]);
    const result = await composeAnswer(ok.router, input);
    expect(result.answer?.sentences.map((sentence) => sentence.text)).toEqual(["Mai Linh cưới Hòa năm 1981.", "Con trai ra đời năm 1982."]);
    expect(ok.calls[1]).toContain("c2");
  });

  it("keeps a passing narrator when an extra unknown line is not needed", async () => {
    const draft = JSON.stringify({
      answer: good.sentences,
      unknown: "Các câu chuyện không kể ai làm phù dâu.",
      quote_id: "p1",
    });
    const ok = mockRouterSequence([draft, JSON.stringify({ results: [{ id: "c1", entailed: true, reason: "ok" }] })]);
    const result = await composeAnswer(ok.router, input);
    expect(result.answer?.sentences[0]?.text).toContain("1981");
    expect(result.answer?.unknown).toBeNull();
    expect(result.rejected).toBeUndefined();
  });

  it("keeps a passing narrator when three items split into four spoken sentences", async () => {
    const three: ComposeInput = {
      ...input,
      quotes: [
        ...input.quotes,
        { id: "p3", text: "Năm 1983 cả nhà chuyển đến Footscray.", byPerson: true, teller: null, source: "letter, 1983" },
      ],
    };
    const draft = JSON.stringify({
      answer: [
        { text: "Mai Linh cưới Hòa năm 1981. Đám cưới ở Footscray.", cites: ["p1"] },
        { text: "Con trai ra đời năm 1982 ở Melbourne.", cites: ["p2"] },
        { text: "Năm 1983 cả nhà chuyển đến Footscray.", cites: ["p3"] },
      ],
      unknown: null,
      quote_id: null,
    });
    const ok = mockRouterSequence([
      draft,
      JSON.stringify({
        results: [
          { id: "c1", entailed: true, reason: "ok" },
          { id: "c2", entailed: true, reason: "ok" },
          { id: "c3", entailed: true, reason: "ok" },
        ],
      }),
    ]);
    const result = await composeAnswer(ok.router, three);
    expect(result.answer).not.toBeNull();
    expect(result.rejected).toBeUndefined();
  });

  it("keeps a passing narrator when quote_id is invalid", async () => {
    const draft = JSON.stringify({
      answer: good.sentences,
      unknown: null,
      quote_id: "p9",
    });
    const ok = mockRouterSequence([draft, JSON.stringify({ results: [{ id: "c1", entailed: true, reason: "ok" }] })]);
    const result = await composeAnswer(ok.router, input);
    expect(result.answer?.sentences[0]?.text).toContain("1981");
    expect(result.answer?.quoteId).toBeNull();
    expect(result.rejected).toBeUndefined();
  });
});

describe("narrator language", () => {
  it("refuses a sentence in the other language, whatever names it holds", () => {
    const quotes = [{ id: "p1", text: "Tháng 7 năm 2006 tôi về Huế một mình.", byPerson: true, teller: null, source: "" }];
    const base: ComposeInput = { ...input, question: "Tell me about the 2006 trip to Huế", personWord: "Bà Linh", knownNames: ["Bà Linh"], quotes };
    const draft = (text: string): ComposedAnswer => ({ sentences: [{ text, cites: ["p1"] }], unknown: null, quoteId: null });
    const vi = "Bà Linh về Huế một mình vào tháng 7 năm 2006.";
    const en = "Bà Linh went back to Huế alone in July 2006.";
    expect(composeProblems(draft(vi), { ...base, locale: "en" })).toContain("wrong_language");
    expect(composeProblems(draft(en), { ...base, locale: "en" })).not.toContain("wrong_language");
    expect(composeProblems(draft(vi), { ...base, locale: "vi" })).not.toContain("wrong_language");
    expect(composeProblems(draft(en), { ...base, locale: "vi" })).toContain("wrong_language");
  });
});

describe("personWordFor", () => {
  it("uses the listener's own word for the person, else the name", () => {
    expect(personWordFor("Mẹ ơi, mẹ cưới ba năm nào?", null, "Trần Mai Linh")).toBe("mẹ");
    expect(personWordFor("Bà nội sinh ở đâu?", null, "Trần Mai Linh")).toBe("bà nội");
    // A keeper's note in brackets is not said: it used to refuse every sentence that named her as markup.
    expect(personWordFor("Who did she plant the tree for?", null, "Bà Linh (QA)")).toBe("Bà Linh");
    expect(personWordFor("Where did she live?", null, "Nguyễn Thị Lan (Mẹ)")).toBe("Thị Lan");
    expect(personWordFor("Where did Grandma grow up?", null, "Mai Linh Tran")).toBe("Grandma");
    expect(personWordFor("What was Grandma's first cat called?", null, null)).toBe("Grandma");
    expect(personWordFor("Mai Linh dạy ở trường nào?", null, "Trần Mai Linh")).toBe("Mai Linh");
    expect(personWordFor("Còn năm nào?", "Mẹ về Huế năm nào?", "Trần Mai Linh")).toBe("mẹ");
    // The word holds for the whole conversation, oldest question first; one question about someone else does not change it.
    expect(personWordFor("cái đầu đi", "cái sau đi", "Bà Linh (QA)", ["Mẹ kể con nghe về chuyến đi của mẹ đi", "cái sau đi"])).toBe("mẹ");
    expect(personWordFor("rồi sao nữa", "kể tiếp đi", "Trần Mai Linh", ["Mẹ sinh ở đâu?", "Mẹ dạy trường nào?", "Ba làm nghề gì?", "kể tiếp đi"])).toBe("mẹ");
    expect(personWordFor("Em ơi, năm 1981 em cưới ai và cưới ở đâu?", null, "Trần Mai Linh")).toBe("em ấy");
    expect(personWordFor("Me sinh nam nao va o dau the?", null, "Trần Mai Linh")).toBe("mẹ");
    // The current question's own naming wins over an earlier vocative.
    expect(personWordFor("Bản đọc máy có phải giọng thật của Mai Linh không?", "Em ơi, Trần Thị Mai có phải em gái của em không?", "Trần Mai Linh")).toBe("Mai Linh");
    expect(personWordFor("Dam cuoi cua me to chuc o dau?", null, "Trần Mai Linh")).toBe("mẹ");
    expect(personWordFor("The bep canh chua ca co me khong?", null, "Trần Mai Linh")).toBe("Mai Linh");
  });
});

describe("the text around a quote", () => {
  const line = "Cháu sinh ngày 19 tháng 8 năm 1986 tại Melbourne.";
  const letter = `Con gái tôi là Phạm Thu Hà. ${line} Tôi viết thư này năm 1990.`;
  const at = letter.indexOf(line);
  const prop: VerifiedProposition = {
    id: "p1", text: line, kind: "DIRECT", claimIds: [], directQuote: true,
    evidence: [{ unitId: "u1", segmentId: "s1", assetId: "a1", version: 1, charStart: at, charEnd: at + line.length, quote: line }],
  };
  const source = { relation: null, title: "Thư gửi chị", sourceDateText: "1990", timeFrom: null, sourceKind: "letter" as const, authoredBySubject: true };
  const quotes = composeQuotes([prop], new Map([["u1", source]]), pack([unit({ unitId: "u1", text: letter })]));
  const ask: ComposeInput = { ...input, question: "Con gái bà sinh ngày nào?", quotes };

  it("reaches the narrator and its checker, with the source's title and date", async () => {
    expect(quotes[0]!.around).toContain("Phạm Thu Hà");
    expect(quotes[0]!.source).toBe("Thư gửi chị, letter, 1990");
    const mock = mockRouterSequence([
      JSON.stringify({ answer: [{ text: "Phạm Thu Hà sinh ngày 19 tháng 8 năm 1986 tại Melbourne.", cites: ["p1"] }], unknown: null, quote_id: null }),
      JSON.stringify({ results: [{ id: "c1", entailed: true, reason: "names the daughter" }] }),
    ]);
    expect((await composeAnswer(mock.router, ask)).answer?.sentences[0]?.text).toContain("Phạm Thu Hà");
    expect(mock.calls).toHaveLength(2);
    for (const call of mock.calls) expect(call).toContain("Con gái tôi là Phạm Thu Hà.");
  });

  it("allows the source's own date but no number found only in the text around the quote", () => {
    const say = (text: string) => composeProblems({ sentences: [{ text, cites: ["p1"] }], unknown: null, quoteId: null }, { ...ask, quotes: [{ ...quotes[0]!, around: `${letter} Nhà có 7 người.` }] });
    expect(say("Trong lá thư năm 1990, Phạm Thu Hà sinh ngày 19 tháng 8 năm 1986.")).toEqual([]);
    expect(say("Phạm Thu Hà sinh ngày 19 tháng 8 năm 1986, nhà có 7 người.")).toContain("new_number");
  });
});

describe("a negation the quote does not spell out", () => {
  const alone: ComposeInput = { ...input, question: "Lúc đó mẹ đi với ai?", personWord: "mẹ", quotes: [{ id: "p1", text: "Tháng 7 năm 2006 tôi về Huế một mình.", byPerson: true, teller: null, source: null }] };
  const draft = (text: string) => JSON.stringify({ answer: [{ text, cites: ["p1"] }], unknown: null, quote_id: null });
  const verdict = (entailed: boolean) => JSON.stringify({ results: [{ id: "c1", entailed, reason: "x" }] });

  it("is told when the second reading finds it in the quote", async () => {
    const mock = mockRouterSequence([draft("Mẹ về Huế một mình, không đi với ai cả."), verdict(true)]);
    expect((await composeAnswer(mock.router, alone)).answer?.sentences[0]?.text).toBe("Mẹ về Huế một mình, không đi với ai cả.");
  });

  it("is refused when the second reading does not, or gives no reply", async () => {
    const invented = mockRouterSequence([draft("Mẹ không về Huế lần nào khác."), verdict(false)]);
    expect((await composeAnswer(invented.router, alone)).answer).toBeNull();
    const silent = mockRouterSequence([draft("Mẹ không về Huế lần nào khác."), new Error("down")]);
    expect((await composeAnswer(silent.router, alone)).answer).toBeNull();
  });

  it("does not say the same thing again in fewer words", async () => {
    const lines = ["Mẹ về Huế một mình vào tháng 7 năm 2006.", "Mẹ không đi với ai.", "Mẹ về Huế tháng 7 năm 2006."];
    const mock = mockRouterSequence([
      JSON.stringify({ answer: lines.map((text) => ({ text, cites: ["p1"] })), unknown: null, quote_id: null }),
      JSON.stringify({ results: [{ id: "c1", entailed: true, reason: "x" }, { id: "c2", entailed: true, reason: "x" }] }),
    ]);
    expect((await composeAnswer(mock.router, alone)).answer?.sentences.map((item) => item.text)).toEqual(lines.slice(0, 2));
  });
});

describe("sentences already on screen (2026-12-23)", () => {
  const shown = ["Hè năm 1994, cả nhà lên Đà Lạt bốn ngày, trời lạnh, thằng út ho suốt mà ai cũng vui."];
  const sentence = (text: string) => ({ text, cites: ["p1"] });

  it("drops a repeat and keeps what is new or says the opposite", () => {
    const kept = withoutShown(
      [sentence("Hè năm 1994 cả nhà lên Đà Lạt bốn ngày."), sentence("Mẹ có mua một cái khăn len màu nâu ở đó."), sentence("Trời không lạnh.")],
      shown,
    );
    expect(kept.map((item) => item.text)).toEqual(["Mẹ có mua một cái khăn len màu nâu ở đó.", "Trời không lạnh."]);
  });
});

describe("a family relation the line does not state (full VI run 40, 2026-12-23)", () => {
  const named = "Em đặt tên cháu là Phạm Minh Khang.";
  const letter: ComposeInput = {
    ...input,
    question: "Mai Linh có cháu nội không?",
    quotes: [{ id: "p1", text: named, byPerson: true, teller: null, source: "letter, 1982" }],
  };
  const said = (text: string, from: ComposeInput = letter) =>
    composeProblems({ sentences: [{ text, cites: ["p1"] }], unknown: null, quoteId: null }, from);

  it("refuses a grandson made out of the bare word for a child", () => {
    expect(said("Mai Linh có một cháu trai tên Phạm Minh Khang.")).toContain("new_relation");
    expect(said("Mai Linh có cháu nội tên Phạm Minh Khang.")).toContain("new_relation");
    expect(said("Con trai của Mai Linh tên Phạm Minh Khang.")).toContain("new_relation");
  });

  it("allows a relation the cited line states, in either language", () => {
    const born: ComposeInput = { ...letter, quotes: [{ id: "p1", text: birth, byPerson: true, teller: null, source: "letter, 1982" }] };
    expect(said("Con trai của Mai Linh ra đời ngày 4 tháng 5 năm 1982 ở Melbourne.", born)).not.toContain("new_relation");
    const married: ComposeInput = { ...letter, quotes: [{ id: "p1", text: wedding, byPerson: true, teller: null, source: "letter, 1981" }] };
    expect(said("Chồng của Mai Linh là Phạm Đức Hòa.", married)).not.toContain("new_relation");
    expect(said("Mai Linh đặt tên cháu là Phạm Minh Khang.")).not.toContain("new_relation");
  });
});

