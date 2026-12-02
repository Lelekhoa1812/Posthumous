import { describe, expect, it } from "vitest";
import { groundFacts } from "../../src/ground";
import { PLANNER_PROMPT } from "../../src/prompts";
import { pack, unit } from "./pack";

describe("archive playback matches any requested day (M3-4)", () => {
  const letter = () =>
    pack([
      unit({
        unitId: "letter",
        text: "Dear family, the farm was sold in the spring.",
        assertionKind: "DOCUMENTED",
        authoredBySubject: false,
        timeFrom: "1979-03-03",
      }),
    ]);

  it("plays the unit whose date matches an English day named in the question, for any year", () => {
    const grounded = groundFacts({ question: "Show the original 3 March 1979 letter.", pack: letter(), propositions: [] });
    expect(grounded.textClip).toBe(true);
    expect(grounded.clipUnitId).toBe("letter");
  });

  it("plays the unit whose date matches an ISO day named in the question", () => {
    const grounded = groundFacts({ question: "Play the original letter from 1979-03-03.", pack: letter(), propositions: [] });
    expect(grounded.textClip).toBe(true);
    expect(grounded.clipUnitId).toBe("letter");
  });

  it("plays the unit for a Vietnamese day (ngày d tháng m năm y)", () => {
    const grounded = groundFacts({ question: "Cho xem ghi chú gốc ngày 3 tháng 3 năm 1979.", pack: letter(), propositions: [] });
    expect(grounded.textClip).toBe(true);
    expect(grounded.clipUnitId).toBe("letter");
  });

  it("does not clip when the named day matches no unit", () => {
    const grounded = groundFacts({ question: "Show the original 4 March 1979 letter.", pack: letter(), propositions: [] });
    expect(grounded.textClip).toBe(false);
    expect(grounded.clipUnitId).toBeNull();
  });
});

describe("planner prompt carries no corpus-specific rules (M3-4)", () => {
  it("names no fixture subject, place, date or object from the eval corpus", () => {
    const text = PLANNER_PROMPT.text.toLowerCase();
    for (const term of ["pagoda", "television", "fictional", "minh", "roof", "helen", "hòa", "1998", "2016", "sydney"]) {
      expect(text, term).not.toContain(term);
    }
  });
});
