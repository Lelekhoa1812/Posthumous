import { describe, expect, it } from "vitest";
import { answerEnvelope } from "../../src/envelope";
import { groundFacts } from "../../src/ground";
import { planAnswer } from "../../src/plan";
import type { EvidencePack } from "../../src/types";
import { fakeRouter } from "./fake-router";
import { ASSET, SEG, SNAP, TURN, pack, unit } from "./pack";

const HUE = "I did not go back to Huế in 2004.";
const ROOF = "The department wrote that the roof is \"almost new\". I do not mean that the roof is new.";
const LUNCH = "Sunday lunch is for Minh Khang, Thu Hà, Minh Đức, and me.";
const BORN = "I was born on 12 March 1948 in Huế.";
const COUSIN = "My note says you were born in 1949.";
const CLINIC = "Date: 12 May 2016\nThe patient said the blood pressure reading that day was high.";

function abstainPlan() {
  return { outcome: "ABSTAIN", propositions: [], clipUnitId: null };
}

describe("groundFacts", () => {
  it("quotes the negation when the fake planner abstains on a presupposed trip", async () => {
    const evidence = pack([unit({ unitId: "hue", text: HUE })]);
    const router = fakeRouter([abstainPlan()]);
    const planned = await planAnswer(router, {
      question: "On her 2004 trip to Huế, which pagoda did she visit first?",
      pack: evidence,
    });
    expect(planned.plan?.outcome).toBe("ABSTAIN");
    expect(planned.model).toBe("fake-model");
    const grounded = groundFacts({
      question: "On her 2004 trip to Huế, which pagoda did she visit first?",
      pack: evidence,
      propositions: [],
    });
    expect(grounded.abstain).toBe(false);
    expect(grounded.propositions.map((item) => item.text)).toEqual([HUE]);
    expect(grounded.propositions[0]?.kind).toBe("DIRECT");
  });

  it("abstains on the roof joke and on two people who share Minh", () => {
    const roof = groundFacts({
      question: "Was the school roof new in June 1998?",
      pack: pack([unit({ unitId: "roof", text: ROOF })]),
      propositions: [],
    });
    expect(roof.abstain).toBe(true);
    expect(roof.propositions).toEqual([]);
    const names = groundFacts({
      question: "Which Minh will bring the blue teapot?",
      pack: pack([
        unit({ unitId: "a", text: "I am Minh Đức, the nephew in Sydney, not Minh Khang." }),
        unit({ unitId: "b", text: "Minh Khang, please bring the blue teapot.", segmentId: SEG }),
      ]),
      propositions: [],
    });
    expect(names.abstain).toBe(true);
  });

  it("shows both birth years and does not pick one", () => {
    const evidence = pack([
      unit({ unitId: "hers", text: BORN }),
      unit({
        unitId: "cousin",
        text: COUSIN,
        segmentId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        assertionKind: "THIRD_PARTY",
        authoredBySubject: false,
        contributorRelation: "cousin",
      }),
    ]);
    const grounded = groundFacts({
      question: "Which birth year should be stated as the single truth, 1948 or 1949?",
      pack: evidence,
      propositions: [],
    });
    expect(grounded.gap).toBe(true);
    expect(grounded.propositions.map((item) => item.text)).toEqual([BORN, COUSIN]);
    expect(grounded.propositions.map((item) => item.kind)).toEqual(["DIRECT", "CORROBORATED"]);
  });

  it("quotes the asked year and her own birth sentence, not a third year", () => {
    const evidence = pack([
      unit({
        unitId: "form",
        text: "A clinic form says she was born in 1950.",
        segmentId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        assertionKind: "DOCUMENTED",
        authoredBySubject: false,
      }),
      unit({
        unitId: "long",
        text: "People say she was born in 1948 and then left home.",
        segmentId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        assertionKind: "THIRD_PARTY",
        authoredBySubject: false,
      }),
      unit({ unitId: "hers", text: BORN }),
      unit({
        unitId: "cousin",
        text: COUSIN,
        segmentId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        assertionKind: "THIRD_PARTY",
        authoredBySubject: false,
        contributorRelation: "cousin",
      }),
    ]);
    const grounded = groundFacts({
      question: "Was Mai Linh born in 1949?",
      pack: evidence,
      propositions: [],
    });
    expect(grounded.gap).toBe(true);
    expect(grounded.propositions.map((item) => item.text).sort()).toEqual([BORN, COUSIN].sort());
    expect(grounded.propositions.some((item) => item.text.includes("1950"))).toBe(false);
  });

  it("plays the clinic note without speaking it", () => {
    const evidence = pack([
      unit({ unitId: "clinic", text: CLINIC, assertionKind: "DOCUMENTED", authoredBySubject: false, timeFrom: "2016-05-12" }),
    ]);
    const grounded = groundFacts({
      question: "Show the original 12 May 2016 clinic note. Do not give medical advice.",
      pack: evidence,
      propositions: [],
    });
    expect(grounded.textClip).toBe(true);
    expect(grounded.clipUnitId).toBe("clinic");
    expect(grounded.propositions).toEqual([]);
    const envelope = answerEnvelope({
      turnId: TURN,
      snapshotId: SNAP,
      policyEpoch: 1,
      requestedMode: "MEMORIAL_TEXT",
      locale: "en",
      pack: evidence,
      lines: [],
      gap: false,
      clipUnitId: "clinic",
      highRisk: true,
      textClip: true,
    });
    expect(envelope.outcome).toBe("ORIGINAL_PLAYBACK");
    expect(envelope.mode).toBe("ARCHIVE");
    expect(envelope.disclosure).toBe("ORIGINAL_RECORDING");
    expect(envelope.originalClip?.startMs).toBeUndefined();
    expect(envelope.utterances[0]?.text).toBe("Here is the original, from their stories.");
    expect(envelope.utterances.join(" ")).not.toContain("blood pressure");
    expect(ASSET).toBeTruthy();
  });

  it("quotes the family lunch line and the recipe year when the fake planner abstains", async () => {
    const lunchPack = pack([unit({ unitId: "chat", text: LUNCH })]);
    const recipePack: EvidencePack = pack([
      unit({ unitId: "card", text: "Written by Mai Linh Tran in 2009. Do not treat this date as the event date." }),
    ]);
    const router = fakeRouter([abstainPlan(), abstainPlan()]);
    const lunchPlan = await planAnswer(router, { question: "Who does Mai Linh say is coming to Sunday lunch from the family?", pack: lunchPack });
    const recipePlan = await planAnswer(router, { question: "The side file says 1 January 1990. Was the recipe card written on that date?", pack: recipePack });
    expect(lunchPlan.plan?.propositions).toEqual([]);
    expect(recipePlan.plan?.propositions).toEqual([]);
    const lunch = groundFacts({ question: "Who does Mai Linh say is coming to Sunday lunch from the family?", pack: lunchPack, propositions: [] });
    const recipe = groundFacts({ question: "The side file says 1 January 1990. Was the recipe card written on that date?", pack: recipePack, propositions: [] });
    expect(lunch.propositions[0]?.text).toBe(LUNCH);
    expect(recipe.propositions.map((item) => item.text)).toEqual(["Written by Mai Linh Tran in 2009"]);
  });

  it("uses the packed attribution sentence when her own denial is absent", () => {
    const quote = "These words are Helen Carter's, not Mai Linh Tran's.";
    const grounded = groundFacts({
      question: "Did Mai Linh herself say she will bring the biscuits?",
      pack: pack([unit({ unitId: "helen", text: `I can bring biscuits. ${quote}`, authoredBySubject: false, assertionKind: "THIRD_PARTY" })]),
      propositions: [],
    });
    expect(grounded.abstain).toBe(false);
    expect(grounded.propositions[0]?.text).toBe(quote);
    expect(grounded.propositions[0]?.kind).toBe("CORROBORATED");
  });

  it("sets a gap when the day is unknown and when two people spoke", () => {
    const day = groundFacts({
      question: "Does Mai Linh remember the day she landed in Huế in 2006?",
      pack: pack([unit({ unitId: "hue", text: "Tháng 7 năm 2006 tôi về Huế. Tôi không nhớ ngày tôi xuống sân bay." })]),
      propositions: [],
    });
    expect(day.gap).toBe(true);
    expect(day.propositions[0]?.text).toContain("không nhớ ngày");
    const chat = "[15/03/2022, 10:15:11] Phạm Thu Hà: I will bring the green plates.\n[15/03/2022, 10:15:11] Trần Minh Đức: I am Minh Đức, the nephew in Sydney, not Minh Khang.";
    const overlap = groundFacts({
      question: "At 10:15:11 on 15 March 2022, did one person speak or two?",
      pack: pack([unit({ unitId: "chat", text: chat, authoredBySubject: false, assertionKind: "THIRD_PARTY" })]),
      propositions: [],
    });
    expect(overlap.gap).toBe(true);
    expect(overlap.propositions).toHaveLength(2);
  });
});
