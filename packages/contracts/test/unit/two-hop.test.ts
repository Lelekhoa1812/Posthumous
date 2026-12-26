import { describe, expect, it } from "vitest";
import {
  TwoHopCandidateRequestSchema,
  TwoHopCandidateVerdictSchema,
  type TwoHopCandidateVerdict,
  TwoHopHopSchema,
  TwoHopPersonSchema,
  TwoHopQuestionSchema,
  TwoHopResponseSchema,
  TRAP_KINDS,
  TrapKindSchema,
  TrapSchema,
  ambiguousPersonTrap,
  blockedReferenceTrap,
  noPersonTrap,
  wrongPersonTrap,
} from "../../src/two-hop";

const REQUEST_ID = "018f6b2e-7b6a-7000-8000-000000000001";
const PERSON_ID = "018f6b2e-7b6a-7000-8000-000000000002";
const UNIT_ID = "018f6b2e-7b6a-7000-8000-000000000003";
const LOCALE = "en";

describe("TwoHopQuestionSchema", () => {
  const base = { requestId: REQUEST_ID, question: "Who was the card for, and when were they born?", locale: LOCALE };

  it("accepts a valid two-hop question", () => {
    expect(TwoHopQuestionSchema.safeParse(base).success).toBe(true);
  });

  it("rejects a missing or non-UUID request id", () => {
    expect(TwoHopQuestionSchema.safeParse({ ...base, requestId: "not-a-uuid" }).success).toBe(false);
  });

  it("rejects an empty or whitespace-only question", () => {
    expect(TwoHopQuestionSchema.safeParse({ ...base, question: "" }).success).toBe(false);
    expect(TwoHopQuestionSchema.safeParse({ ...base, question: "   " }).success).toBe(false);
  });

  it("rejects a question longer than 500 characters", () => {
    const tooLong = "a".repeat(501);
    expect(TwoHopQuestionSchema.safeParse({ ...base, question: tooLong }).success).toBe(false);
  });

  it("trims whitespace around the question", () => {
    const parsed = TwoHopQuestionSchema.parse({ ...base, question: `  ${base.question}  ` });
    expect(parsed.question).toBe(base.question);
  });

  it("rejects unknown keys", () => {
    expect(TwoHopQuestionSchema.safeParse({ ...base, part: 0 }).success).toBe(false);
  });
});

describe("TwoHopPersonSchema", () => {
  const base = { personId: PERSON_ID, name: "Aunt Lan", relationship: "aunt", confidence: 0.9 };

  it("accepts a complete person record", () => {
    expect(TwoHopPersonSchema.safeParse(base).success).toBe(true);
  });

  it("accepts a person with a null person id and optional fields omitted", () => {
    expect(TwoHopPersonSchema.safeParse({ personId: null, name: null, relationship: null }).success).toBe(true);
  });

  it("rejects a confidence outside 0 to 1", () => {
    expect(TwoHopPersonSchema.safeParse({ ...base, confidence: 1.5 }).success).toBe(false);
    expect(TwoHopPersonSchema.safeParse({ ...base, confidence: -0.1 }).success).toBe(false);
  });

  it("rejects unknown keys", () => {
    expect(TwoHopPersonSchema.safeParse({ ...base, extra: true }).success).toBe(false);
  });
});

describe("TwoHopHopSchema", () => {
  const base = { part: 0, unitId: UNIT_ID, excerpt: "The card was for Aunt Lan.", matchedBy: "semantic", confidence: 0.8 };

  it("accepts a valid hop record", () => {
    expect(TwoHopHopSchema.safeParse(base).success).toBe(true);
  });

  it("accepts hop part 1", () => {
    expect(TwoHopHopSchema.safeParse({ ...base, part: 1 }).success).toBe(true);
  });

  it("rejects a hop part outside 0 to 1", () => {
    expect(TwoHopHopSchema.safeParse({ ...base, part: 2 }).success).toBe(false);
    expect(TwoHopHopSchema.safeParse({ ...base, part: -1 }).success).toBe(false);
  });

  it("rejects a fractional hop part", () => {
    expect(TwoHopHopSchema.safeParse({ ...base, part: 0.5 }).success).toBe(false);
  });

  it("rejects an excerpt longer than 400 characters", () => {
    const tooLong = "a".repeat(401);
    expect(TwoHopHopSchema.safeParse({ ...base, excerpt: tooLong }).success).toBe(false);
  });

  it("rejects unknown keys", () => {
    expect(TwoHopHopSchema.safeParse({ ...base, source: "archive" }).success).toBe(false);
  });
});

describe("TRAP_KINDS and TrapKindSchema", () => {
  it("lists the four trap kinds", () => {
    expect(TRAP_KINDS).toEqual(["no_person", "ambiguous_person", "wrong_person", "blocked_reference"]);
  });

  it("accepts each trap kind", () => {
    for (const kind of TRAP_KINDS) {
      expect(TrapKindSchema.safeParse(kind).success).toBe(true);
    }
  });

  it("rejects an unknown trap kind", () => {
    expect(TrapKindSchema.safeParse("unknown").success).toBe(false);
  });
});

describe("TrapSchema", () => {
  const base = { kind: "no_person" as const, reason: "No one matched.", part: 0 };

  it("accepts a valid trap", () => {
    expect(TrapSchema.safeParse(base).success).toBe(true);
  });

  it("accepts a trap with an optional recovery", () => {
    expect(TrapSchema.safeParse({ ...base, recovery: "Ask again." }).success).toBe(true);
  });

  it("rejects a missing reason", () => {
    expect(TrapSchema.safeParse({ ...base, reason: "" }).success).toBe(false);
  });

  it("rejects a reason longer than 200 characters", () => {
    const tooLong = "a".repeat(201);
    expect(TrapSchema.safeParse({ ...base, reason: tooLong }).success).toBe(false);
  });

  it("rejects a part outside 0 to 1", () => {
    expect(TrapSchema.safeParse({ ...base, part: 2 }).success).toBe(false);
  });

  it("rejects unknown keys", () => {
    expect(TrapSchema.safeParse({ ...base, code: 404 }).success).toBe(false);
  });
});

describe("trap builders", () => {
  it("noPersonTrap builds a no_person trap", () => {
    const trap = noPersonTrap(1);
    expect(trap.kind).toBe("no_person");
    expect(trap.part).toBe(1);
    expect(trap.reason).toBe("No person matched part 1 of the question.");
    expect(trap.recovery).toBe("Re-ask part 1 naming the person directly.");
  });

  it("noPersonTrap accepts a custom reason", () => {
    const trap = noPersonTrap(0, "The named person is not in the archive.");
    expect(trap.reason).toBe("The named person is not in the archive.");
    expect(trap.recovery).toBe("Re-ask part 0 naming the person directly.");
  });

  it("ambiguousPersonTrap builds an ambiguous_person trap", () => {
    const trap = ambiguousPersonTrap(0, 3);
    expect(trap.kind).toBe("ambiguous_person");
    expect(trap.part).toBe(0);
    expect(trap.reason).toBe("3 people matched part 0; the question is ambiguous.");
    expect(trap.recovery).toBe("Name which of the 3 people you mean in part 0.");
  });

  it("ambiguousPersonTrap accepts a custom reason", () => {
    const trap = ambiguousPersonTrap(1, 2, "Two aunts share the name.");
    expect(trap.reason).toBe("Two aunts share the name.");
    expect(trap.recovery).toBe("Name which of the 2 people you mean in part 1.");
  });

  it("wrongPersonTrap builds a wrong_person trap", () => {
    const trap = wrongPersonTrap(1);
    expect(trap.kind).toBe("wrong_person");
    expect(trap.part).toBe(1);
    expect(trap.reason).toBe("The person resolved in part 0 is not the person part 1 asks about.");
    expect(trap.recovery).toBe("Clarify which person part 1 is about.");
  });

  it("wrongPersonTrap accepts a custom reason", () => {
    const trap = wrongPersonTrap(1, "That aunt was for the wedding card, not this one.");
    expect(trap.reason).toBe("That aunt was for the wedding card, not this one.");
  });

  it("blockedReferenceTrap builds a blocked_reference trap", () => {
    const trap = blockedReferenceTrap(1, "The referenced unit is sealed.");
    expect(trap.kind).toBe("blocked_reference");
    expect(trap.part).toBe(1);
    expect(trap.reason).toBe("The referenced unit is sealed.");
    expect(trap.recovery).toBe("Rephrase part 1 without the reference.");
  });

  it("each builder result validates against TrapSchema", () => {
    expect(TrapSchema.safeParse(noPersonTrap(0)).success).toBe(true);
    expect(TrapSchema.safeParse(ambiguousPersonTrap(1, 2)).success).toBe(true);
    expect(TrapSchema.safeParse(wrongPersonTrap(0)).success).toBe(true);
    expect(TrapSchema.safeParse(blockedReferenceTrap(0)).success).toBe(true);
  });
});

describe("TwoHopCandidateRequestSchema", () => {
  const base = { requestId: REQUEST_ID, personId: PERSON_ID, personName: "Aunt Lan", questionPart: 0 };

  it("accepts a valid candidate request", () => {
    expect(TwoHopCandidateRequestSchema.safeParse(base).success).toBe(true);
  });

  it("accepts question part 0 and 1", () => {
    expect(TwoHopCandidateRequestSchema.safeParse({ ...base, questionPart: 1 }).success).toBe(true);
  });

  it("rejects a question part outside 0 to 1", () => {
    expect(TwoHopCandidateRequestSchema.safeParse({ ...base, questionPart: 2 }).success).toBe(false);
  });

  it("rejects an empty person name", () => {
    expect(TwoHopCandidateRequestSchema.safeParse({ ...base, personName: "" }).success).toBe(false);
  });

  it("rejects unknown keys", () => {
    expect(TwoHopCandidateRequestSchema.safeParse({ ...base, note: "check" }).success).toBe(false);
  });
});

describe("TwoHopCandidateVerdictSchema", () => {
  const base = { accepted: true, kind: null, reason: null };

  it("accepts an accepted verdict", () => {
    expect(TwoHopCandidateVerdictSchema.safeParse(base).success).toBe(true);
  });

  it("accepts a rejected verdict with a trap kind and reason", () => {
    expect(TwoHopCandidateVerdictSchema.safeParse({ accepted: false, kind: "wrong_person", reason: "Not the referent." }).success).toBe(true);
  });

  it("accepts a rejected verdict with null kind and null reason", () => {
    expect(TwoHopCandidateVerdictSchema.safeParse({ accepted: false, kind: null, reason: null }).success).toBe(true);
  });

  it("rejects an unknown kind on a verdict", () => {
    expect(TwoHopCandidateVerdictSchema.safeParse({ accepted: false, kind: "unknown", reason: "x" } as unknown as TwoHopCandidateVerdict).success).toBe(false);
  });

  it("rejects unknown keys", () => {
    expect(TwoHopCandidateVerdictSchema.safeParse({ ...base, score: 1 }).success).toBe(false);
  });
});

describe("TwoHopResponseSchema", () => {
  const base = {
    requestId: REQUEST_ID,
    hops: [{ part: 0, unitId: UNIT_ID, excerpt: "The card was for Aunt Lan.", matchedBy: "semantic" }],
    person: { personId: PERSON_ID, name: "Aunt Lan", relationship: "aunt" },
    secondQuestion: "When was Aunt Lan born?",
    finalAnswer: "Aunt Lan was born in 1940.",
  };

  it("accepts a complete two-hop response", () => {
    expect(TwoHopResponseSchema.safeParse(base).success).toBe(true);
  });

  it("accepts a response with a trap and no final answer", () => {
    const withTrap = { ...base, trap: noPersonTrap(0), finalAnswer: null, secondQuestion: null };
    expect(TwoHopResponseSchema.safeParse(withTrap).success).toBe(true);
  });

  it("rejects more than two hops", () => {
    const threeHops = [
      { part: 0, unitId: UNIT_ID, excerpt: "a", matchedBy: "semantic" },
      { part: 1, unitId: UNIT_ID, excerpt: "b", matchedBy: "semantic" },
      { part: 0, unitId: UNIT_ID, excerpt: "c", matchedBy: "semantic" },
    ];
    expect(TwoHopResponseSchema.safeParse({ ...base, hops: threeHops }).success).toBe(false);
  });

  it("rejects an empty hops array", () => {
    expect(TwoHopResponseSchema.safeParse({ ...base, hops: [] }).success).toBe(false);
  });

  it("rejects unknown keys", () => {
    expect(TwoHopResponseSchema.safeParse({ ...base, summary: "done" }).success).toBe(false);
  });
});
