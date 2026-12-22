import { describe, expect, it } from "vitest";
import { clarifyChoice, clarifyQuestion, type ClarifyInput } from "../../src/clarify";
import { clarifyEnvelope } from "../../src/envelope";
import { isContextDependent, outcomeOf, priorSegmentIdsFrom, priorTurnsFrom, retrievalText, toldSpansFrom } from "../../src/context";
import { pack, SEG, SEG_2, SNAP, TURN, unit } from "./pack";

/** Mock router (tests only): replies in order, one body per call. */
function mockRouter(bodies: unknown[]) {
  const calls: string[] = [];
  let index = 0;
  return {
    calls,
    router: {
      complete: async (opts: { messages: Array<{ content: string }> }) => {
        calls.push(opts.messages.map((message) => message.content).join("\n"));
        const body = bodies[index++];
        if (body === undefined) throw new Error("no more replies");
        return { text: JSON.stringify(body), provider: "mock", model: "mock-model" };
      },
    } as never,
  };
}

const hue = "Dì Lan khỏe. Năm 1998 tôi ra Huế thăm dì Lan. Trời mưa.";
const dalat = "Năm 2006 cả nhà đi Đà Lạt.";
const evidence = pack([
  unit({ unitId: "hue", segmentId: SEG, text: hue, sourceTitle: "Thư 1998" }),
  unit({ unitId: "dalat", segmentId: SEG_2, text: dalat, sourceTitle: "Thư 2006" }),
]);
const input: ClarifyInput = {
  question: "Kể chuyện chuyến đi của mẹ đi",
  context: "",
  pack: evidence,
  sources: new Map(evidence.units.map((item) => [item.unitId, { relation: null, title: item.sourceTitle, sourceDateText: null, timeFrom: null, sourceKind: "letter" as const, authoredBySubject: true }])),
  personWord: "mẹ",
  knownNames: ["Trần Mai Linh", "mẹ"],
  locale: "vi",
};
const offer = "Bạn muốn nghe về chuyến mẹ ra Huế năm 1998 hay chuyến cả nhà đi Đà Lạt năm 2006?";
const ask = {
  decision: "ask",
  options: [
    { story: "s1", label: "chuyến mẹ ra Huế năm 1998" },
    { story: "s2", label: "chuyến cả nhà đi Đà Lạt năm 2006" },
  ],
};
const entailed = { results: [{ id: "c1", entailed: true, reason: "the trip" }, { id: "c2", entailed: true, reason: "the trip" }] };

describe("clarifyQuestion", () => {
  it("offers both stories, each resting on an exact quote, after the checks and the entailment reading", async () => {
    const { router, calls } = mockRouter([ask, entailed]);
    const result = await clarifyQuestion(router, input);
    expect(result.code).toBe("ask");
    expect(result.ask?.offer).toBe(offer);
    expect(result.ask?.labels).toEqual(["chuyến mẹ ra Huế năm 1998", "chuyến cả nhà đi Đà Lạt năm 2006"]);
    expect(result.ask?.propositions.map((item) => item.evidence[0]?.unitId)).toEqual(["hue", "dalat"]);
    // The citation is the sentence that says it, not the whole letter.
    expect(result.ask?.propositions[0]?.evidence[0]?.quote).toBe("Năm 1998 tôi ra Huế thăm dì Lan.");
    expect(calls).toHaveLength(2);
  });

  it("answers instead of asking when the question is clear, one story is left, or the model does not reply", async () => {
    expect((await clarifyQuestion(mockRouter([{ decision: "clear", options: [] }]).router, input)).code).toBe("clear");
    const one = mockRouter([ask]);
    expect((await clarifyQuestion(one.router, { ...input, pack: pack([evidence.units[0]!]) })).code).toBe("one_story");
    expect(one.calls).toHaveLength(0);
    expect(await clarifyQuestion(mockRouter([]).router, input)).toMatchObject({ ask: null, code: "call" });
  });

  it("refuses an offer that invents a choice, a year, a place or a second story", async () => {
    const code = async (patch: Record<string, unknown>) => (await clarifyQuestion(mockRouter([{ ...ask, ...patch }, entailed]).router, input)).code;
    expect(await code({ options: [ask.options[0], { story: "s7", label: "chuyến cả nhà đi Đà Lạt năm 2006" }] })).toBe("unknown_story");
    expect(await code({ options: [ask.options[0], { ...ask.options[0] }] })).toBe("same_story");
    expect(await code({ options: [ask.options[0]] })).toBe("option_count");
    // One detail that is not in that story refuses the question, even when the other story has it.
    expect(await code({ options: [ask.options[0], { ...ask.options[1], label: "chuyến cả nhà đi Đà Lạt năm 2007" }] })).toContain("new_number");
    expect(await code({ options: [ask.options[0], { ...ask.options[1], label: "chuyến đi Sài Gòn" }] })).toContain("new_name");
    expect(await code({ options: [ask.options[0], { ...ask.options[1], label: ask.options[0]!.label }] })).toBe("same_label");
    expect(await code({ options: [ask.options[0], { ...ask.options[1], label: "chuyến nào? Đà Lạt" }] })).toBe("option_count");
    const unread = mockRouter([ask, { results: [{ id: "c1", entailed: true, reason: "the trip" }, { id: "c2", entailed: false, reason: "no trip" }] }]);
    expect((await clarifyQuestion(unread.router, input)).code).toBe("not_entailed_c2");
  });

  it("builds an envelope that cites every story it names", async () => {
    const result = await clarifyQuestion(mockRouter([ask, entailed]).router, input);
    const text = offer;
    const line = { text, kind: "DIRECT" as const, claimIds: [], evidence: result.ask!.propositions.flatMap((item) => item.evidence) };
    const base = { turnId: TURN, snapshotId: SNAP, policyEpoch: 1, requestedMode: "MEMORIAL_TEXT", pack: evidence };
    const envelope = clarifyEnvelope({ ...base, line });
    expect(envelope).toMatchObject({ outcome: "CLARIFY", disclosure: "AI_REPRESENTATION", utterances: [{ text, retold: true }] });
    expect(envelope?.utterances[0]?.evidence.map((ref) => ref.segmentId)).toEqual([SEG, SEG_2]);
    expect(clarifyEnvelope({ ...base, line: { ...line, evidence: line.evidence.slice(0, 1) } })).toBeNull();
  });

  it("turns a tapped choice into a question a person would type", () => {
    expect(clarifyChoice("chuyến mẹ ra Huế năm 1998", "vi")).toBe("Kể về chuyến mẹ ra Huế năm 1998");
    expect(clarifyChoice("the Huế trip.", "en")).toBe("Tell me about the Huế trip");
  });
});

describe("the reply to an ask-back", () => {
  const rows = [
    {
      request_id: "r1",
      input_text: "Kể chuyện chuyến đi của mẹ đi",
      output_envelope: { envelope: { outcome: "CLARIFY", utterances: [{ text: offer, kind: "DIRECT", evidence: [{ segmentId: SEG, charStart: 0, charEnd: 5 }] }] }, suggestions: [] },
    },
  ];
  it("reads a short reply as the choice, with the offered stories as its topic", () => {
    const history = priorTurnsFrom(rows);
    expect(history).toEqual([{ question: "Kể chuyện chuyến đi của mẹ đi", answer: [offer], askedBack: true }]);
    for (const reply of ["cái đầu", "Huế", "cả hai", "năm 2006"]) {
      expect(isContextDependent(reply, "vi", history)).toBe(true);
      expect(retrievalText(reply, history, "vi")).toContain("Đà Lạt");
    }
    expect(isContextDependent("the first one", "en", history)).toBe(true);
    // A full new question is not a choice.
    expect(isContextDependent("Mai Linh đã dạy học ở trường nào trước khi nghỉ hưu ở Melbourne", "vi", history)).toBe(false);
  });
  it("does not count an offered story as told", () => {
    expect(outcomeOf(rows[0])).toBe("CLARIFY");
    expect(priorSegmentIdsFrom(rows)).toEqual([]);
    expect(toldSpansFrom(rows).size).toBe(0);
  });
});
