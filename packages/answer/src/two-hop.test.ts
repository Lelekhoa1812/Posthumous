import { describe, expect, it } from "vitest";
import { resolveTwoHop } from "./resolve-two-hop";
import { citeProposition, citation, mergeTwoHopPacks, unitsByHop } from "./two-hop-pack";
import { isTrap, noTrap, subjectSelfLineTrap, wrongPersonTrap } from "./trap";
import { factLines, factLinesFrom, isMatchable } from "./factline";
import { personBlock } from "./person-block";
import type { AnswerLine } from "./envelope";
import type { EvidencePack, EvidenceUnit, PackedClaim, Proposition, VerifiedProposition } from "./types";

function unit(
  id: string,
  text: string,
  opts?: Partial<EvidenceUnit>,
): EvidenceUnit {
  return {
    unitId: id,
    unitKind: "SEGMENT_WINDOW",
    segmentId: `seg-${id}`,
    assetId: `00000000-0000-4000-8000-${id.padStart(12, "0")}`,
    segmentVersion: 1,
    text,
    contextHeader: null,
    claimIds: opts?.claimIds ?? [],
    assertionKind: "SUBJECT_DIRECT",
    authoredBySubject: true,
    contributorRelation: null,
    sourceTitle: "Test Source",
    sourceDateText: "2024",
    timeFrom: null,
    timeTo: null,
    timePrecision: "YEAR",
    startMs: null,
    endMs: null,
    score: 0.9,
    ranks: { fts: 1 },
    ...opts,
  };
}

function claim(id: string, segmentIds: string[] = []): PackedClaim {
  return {
    claimId: id,
    statement: `Claim ${id}`,
    predicate: "asserts",
    polarity: "POSITIVE",
    modality: "ASSERTED",
    sensitivity: "NORMAL",
    assertionKind: "SUBJECT_DIRECT",
    segmentIds,
  };
}

function pack(
  units: EvidenceUnit[],
  claims: PackedClaim[] = [],
  conflicts: Array<[string, string]> = [],
): EvidencePack {
  return {
    snapshotId: "snap-123",
    units,
    claims,
    conflicts,
    tokenEstimate: 120,
  };
}

function verifiedProp(
  id: string,
  text: string,
  quote: string,
  unitId: string,
): VerifiedProposition {
  return {
    id,
    text,
    kind: "DIRECT",
    claimIds: [],
    directQuote: true,
    evidence: [
      {
        unitId,
        segmentId: `seg-${unitId}`,
        assetId: `00000000-0000-4000-8000-${unitId.padStart(12, "0")}`,
        version: 1,
        charStart: 0,
        charEnd: quote.length,
        quote,
      },
    ],
  };
}

describe("FactLine Extraction (factline.ts)", () => {
  it("extracts FactLine from a verified proposition with quote and topic tokens", () => {
    const prop = verifiedProp("p1", "For Thu Hà", "For Thu Hà", "u1");
    const line = factLines(prop);
    expect(line).not.toBeNull();
    expect(line?.id).toBe("p1");
    expect(line?.text).toBe("For Thu Hà");
    expect(line?.quote).toBe("For Thu Hà");
    expect(line?.unitId).toBe("u1");
    expect(line?.tokens).toContain("thu");
  });

  it("extracts all matchable fact lines from propositions", () => {
    const props = [
      verifiedProp("p1", "For Thu Hà", "For Thu Hà", "u1"),
      verifiedProp("p2", "Born in Huế in 1986.", "Born in Huế in 1986.", "u2"),
    ];
    const lines = factLinesFrom(props);
    expect(lines).toHaveLength(2);
    expect(isMatchable(lines[0]!)).toBe(true);
    expect(isMatchable(lines[1]!)).toBe(true);
  });

  it("filters out empty or disclaimer-only quotes in factLines", () => {
    const emptyProp: VerifiedProposition = {
      id: "p1",
      text: "",
      kind: "DIRECT",
      claimIds: [],
      directQuote: false,
      evidence: [],
    };
    expect(factLines(emptyProp)).toBeNull();
  });
});

describe("Two-Hop Resolution (resolve-two-hop.ts)", () => {
  it("resolves a two-hop question with first hop naming person and second hop describing person", () => {
    const u1 = unit("u1", "The greeting card was written for Phạm Thu Hà.");
    const u2 = unit("u2", "Phạm Thu Hà was born in Huế on August 19, 1986.");
    const ep = pack([u1, u2]);

    const props = [
      verifiedProp("p1", "The card was written for Phạm Thu Hà.", "written for Phạm Thu Hà", "u1"),
      verifiedProp("p2", "She was born in Huế.", "born in Huế", "u2"),
    ];

    const result = resolveTwoHop({
      question: "Who was the card for, and when was that person born?",
      pack: ep,
      propositions: props,
    });

    expect(result.trap).toBeNull();
    expect(result.first).not.toBeNull();
    expect(result.first?.part).toBe(1);
    expect(result.first?.unitId).toBe("u1");
    expect(result.first?.matchedBy).toContain("pham");
    expect(result.first?.matchedBy).toContain("thu");

    expect(result.second).not.toBeNull();
    expect(result.second?.part).toBe(2);
    expect(result.second?.unitId).toBe("u2");

    expect(result.pack).not.toBeNull();
    expect(result.pack?.units).toHaveLength(2);
  });

  it("returns no_person trap when no proper-name person is found in first hop", () => {
    const u1 = unit("u1", "The card was written in blue ink.");
    const ep = pack([u1]);
    const props = [verifiedProp("p1", "Written in blue ink.", "blue ink", "u1")];

    const result = resolveTwoHop({
      question: "Who was the card for, and when was that person born?",
      pack: ep,
      propositions: props,
    });

    expect(result.first).toBeNull();
    expect(result.second).toBeNull();
    expect(result.pack).toBeNull();
    expect(result.trap).not.toBeNull();
    expect(result.trap?.kind).toBe("no_person");
    expect(result.trap?.part).toBe(1);
  });

  it("returns no_person trap for part 2 when second hop record is missing", () => {
    const u1 = unit("u1", "The card was written for Phạm Thu Hà.");
    const ep = pack([u1]);
    const props = [
      verifiedProp("p1", "The card was written for Phạm Thu Hà.", "written for Phạm Thu Hà", "u1"),
    ];

    const result = resolveTwoHop({
      question: "Who was the card for, and when was that person born?",
      pack: ep,
      propositions: props,
    });

    expect(result.first).not.toBeNull();
    expect(result.second).toBeNull();
    expect(result.pack).toBeNull();
    expect(result.trap).not.toBeNull();
    expect(result.trap?.kind).toBe("no_person");
    expect(result.trap?.part).toBe(2);
  });

  it("merges secondPack when provided", () => {
    const u1 = unit("u1", "Card written for Minh Khang.");
    const u3 = unit("u3", "Minh Khang worked as a civil engineer in Da Nang.");
    const u2 = unit("u2", "Minh Khang recorded a birthday message for his grandchildren.");
    const firstEp = pack([u1, u3]);
    const secondEp = pack([u2]);

    const props = [
      verifiedProp("p1", "Card for Minh Khang.", "Minh Khang", "u1"),
      verifiedProp("p2", "Minh Khang worked as a civil engineer in Da Nang.", "worked as a civil engineer", "u3"),
    ];

    const result = resolveTwoHop({
      question: "Who was the note for, and what was his occupation?",
      pack: firstEp,
      propositions: props,
      secondPack: secondEp,
    });

    expect(result.trap).toBeNull();
    expect(result.first?.unitId).toBe("u1");
    expect(result.second?.unitId).toBe("u3");
    expect(result.pack?.units).toHaveLength(3);
    expect(result.pack?.secondHopUnits).toEqual(["u2"]);
  });
});

describe("Two-Hop Pack Building & Tagging (two-hop-pack.ts)", () => {
  it("merges two evidence packs tagging units and claims with hop origin", () => {
    const u1 = unit("u1", "First unit text.", { claimIds: ["c1"] });
    const u2 = unit("u2", "Second unit text.", { claimIds: ["c2"] });
    const c1 = claim("c1", ["seg-u1"]);
    const c2 = claim("c2", ["seg-u2"]);

    const p1 = pack([u1], [c1]);
    const p2 = pack([u2], [c2]);

    const merged = mergeTwoHopPacks(p1, p2);

    expect(merged.units).toHaveLength(2);
    expect(merged.units[0]).toMatchObject({ unitId: "u1", hop: "first" });
    expect(merged.units[1]).toMatchObject({ unitId: "u2", hop: "second" });
    expect(merged.secondHopUnits).toEqual(["u2"]);

    expect(merged.claims).toHaveLength(2);
    expect(merged.claims[0]).toMatchObject({ claimId: "c1", hop: "first" });
    expect(merged.claims[1]).toMatchObject({ claimId: "c2", hop: "second" });
  });

  it("does not duplicate units or segments existing in first pack", () => {
    const u1 = unit("u1", "Common unit text.");
    const p1 = pack([u1]);
    const p2 = pack([u1]);

    const merged = mergeTwoHopPacks(p1, p2);
    expect(merged.units).toHaveLength(1);
    expect(merged.secondHopUnits).toEqual([]);
  });

  it("computes citation char offsets correctly", () => {
    const u1 = unit("u1", "The quick brown fox jumps over the lazy dog.", { claimIds: [] });
    const p1 = pack([u1]);
    const merged = mergeTwoHopPacks(p1, pack([]));

    const unitMap = new Map(merged.units.map((u) => [u.unitId, u]));
    const c = citation({ unitId: "u1", quote: "brown fox" }, unitMap);

    expect(c).not.toBeNull();
    expect(c?.unitId).toBe("u1");
    expect(c?.quote).toBe("brown fox");
    expect(c?.charStart).toBe(10);
    expect(c?.charEnd).toBe(19);
    expect(c?.hop).toBe("first");
  });

  it("citeProposition attaches citations to proposition support entries", () => {
    const u1 = unit("u1", "Phạm Thu Hà was born in Huế.");
    const mergedPack = mergeTwoHopPacks(pack([u1]), pack([]));

    const rawProp: Proposition = {
      id: "p1",
      text: "She was born in Huế.",
      kind: "DIRECT",
      support: [{ unitId: "u1", quote: "born in Huế" }],
      claimIds: [],
      directQuote: true,
    };

    const cited = citeProposition(rawProp, mergedPack);
    expect(cited.citations).toHaveLength(1);
    expect(cited.citations[0]?.quote).toBe("born in Huế");
    expect(cited.citations[0]?.hop).toBe("first");
  });

  it("unitsByHop separates cited units by first vs second hop", () => {
    const u1 = unit("u1", "Unit 1 text.");
    const u2 = unit("u2", "Unit 2 text.");
    const mergedPack = mergeTwoHopPacks(pack([u1]), pack([u2]));

    const citations = [
      citation({ unitId: "u1", quote: "Unit 1" }, new Map(mergedPack.units.map((u) => [u.unitId, u])))!,
      citation({ unitId: "u2", quote: "Unit 2" }, new Map(mergedPack.units.map((u) => [u.unitId, u])))!,
    ];

    const grouped = unitsByHop(citations, mergedPack);
    expect(grouped.first).toHaveLength(1);
    expect(grouped.first[0]?.unitId).toBe("u1");
    expect(grouped.second).toHaveLength(1);
    expect(grouped.second[0]?.unitId).toBe("u2");
  });
});

describe("Trap Blocking (trap.ts)", () => {
  it("wrongPersonTrap returns null when askedRelation matches subjectName", () => {
    const match = wrongPersonTrap({
      askedRelation: "Phạm Thu Hà",
      subjectName: "Phạm Thu Hà",
      viewerName: "Nguyen Van A",
      answerLines: [],
    });
    expect(match).toBeNull();
    expect(isTrap(match)).toBe(false);
  });

  it("wrongPersonTrap returns TRAP_WRONG_PERSON when askedRelation is a different person", () => {
    const match = wrongPersonTrap({
      askedRelation: "Mai Linh Tran",
      subjectName: "Phạm Thu Hà",
      viewerName: "Nguyen Van A",
      answerLines: [],
    });
    expect(isTrap(match)).toBe(true);
    if (match) {
      expect(match.trap.kind).toBe("wrong-person");
      expect(match.trap.code).toBe("TRAP_WRONG_PERSON");
    }
  });

  it("wrongPersonTrap returns TRAP_SELF_AS_VIEWER when askedRelation matches viewerName", () => {
    const match = wrongPersonTrap({
      askedRelation: "Nguyen Van A",
      subjectName: "Phạm Thu Hà",
      viewerName: "Nguyen Van A",
      answerLines: [],
    });
    expect(isTrap(match)).toBe(true);
    if (match) {
      expect(match.trap.kind).toBe("wrong-person");
      expect(match.trap.code).toBe("TRAP_SELF_AS_VIEWER");
    }
  });

  it("wrongPersonTrap returns null when inputs are incomplete", () => {
    expect(noTrap()).toBeNull();
    expect(
      wrongPersonTrap({
        askedRelation: null,
        subjectName: "Phạm Thu Hà",
        viewerName: "Nguyen Van A",
        answerLines: [],
      }),
    ).toBeNull();
  });

  it("subjectSelfLineTrap drops answer lines with first-person self references as subject", () => {
    const lines: AnswerLine[] = [
      { text: "I was born in 1986.", kind: "DIRECT", claimIds: [], evidence: [] },
    ];
    const match = subjectSelfLineTrap({
      subjectName: "Phạm Thu Hà",
      answerLines: lines,
    });
    expect(isTrap(match)).toBe(true);
    if (match) {
      expect(match.trap.kind).toBe("self-line");
      expect(match.trap.code).toBe("TRAP_SUBJECT_SELF_LINE");
    }
  });

  it("subjectSelfLineTrap allows third-person answer lines", () => {
    const lines: AnswerLine[] = [
      { text: "Phạm Thu Hà was born in 1986.", kind: "DIRECT", claimIds: [], evidence: [] },
    ];
    const match = subjectSelfLineTrap({
      subjectName: "Phạm Thu Hà",
      answerLines: lines,
    });
    expect(match).toBeNull();
  });
});

describe("Person Block (person-block.ts)", () => {
  it("blocks when question asks for a milestone of another named person", () => {
    const verdict = personBlock({
      subjectName: "Phạm Thu Hà",
      namedPersons: ["Mai Linh Tran"],
      question: "When was Mai Linh Tran born?",
    });
    expect(verdict.kind).toBe("block");
    if (verdict.kind === "block") {
      expect(verdict.reason).toBe("OTHER_PERSON");
      expect(verdict.named).toBe("Mai Linh Tran");
    }
  });

  it("allows when question names the subject person", () => {
    const verdict = personBlock({
      subjectName: "Phạm Thu Hà",
      namedPersons: ["Phạm Thu Hà"],
      question: "When was Phạm Thu Hà born?",
    });
    expect(verdict.kind).toBe("allow");
  });

  it("allows when question names another person but does not ask for a milestone", () => {
    const verdict = personBlock({
      subjectName: "Phạm Thu Hà",
      namedPersons: ["Mai Linh Tran"],
      question: "What story did Mai Linh Tran tell?",
    });
    expect(verdict.kind).toBe("allow");
  });
});
