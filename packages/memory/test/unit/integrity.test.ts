import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkSnapshotIntegrity, compileRetrievalUnits, type CompileClaim, type CompileSegment } from "../../src/compile";
import type { CompiledUnit } from "../../src/types";

function compiled(partial: Partial<CompiledUnit>): CompiledUnit {
  return {
    unitKind: "CLAIM",
    sourceSegmentIds: ["s0"],
    claimIds: ["c1"],
    text: "x",
    textSha256: "00",
    sensitivity: "NORMAL",
    language: null,
    audienceId: null,
    timeFrom: null,
    timeTo: null,
    authoredBySubject: false,
    ...partial,
  };
}

function segment(partial: Partial<CompileSegment> & Pick<CompileSegment, "id" | "seq">): CompileSegment {
  return {
    subjectId: "sub",
    assetId: "asset",
    nativeText: "A short approved sentence about the garden.",
    reviewState: "APPROVED",
    authoredBySubject: true,
    audienceId: null,
    language: "en",
    timeFrom: "2004-08-01",
    timeTo: "2004-08-01",
    kind: "PARAGRAPH",
    version: 1,
    ...partial,
  };
}

function claim(partial: Partial<CompileClaim> & Pick<CompileClaim, "id">): CompileClaim {
  return {
    subjectId: "sub",
    statement: "The subject did not go back to Hue in 2004.",
    reviewState: "APPROVED",
    sensitivity: "NORMAL",
    assertionKind: "SUBJECT_DIRECT",
    audienceId: null,
    language: "en",
    timeFrom: "2004-01-01",
    timeTo: "2004-12-31",
    version: 1,
    supportSegmentIds: ["s0"],
    ...partial,
  };
}

describe("snapshot compile and integrity", () => {
  it("windows adjacent segments and keeps claims separate", () => {
    const units = compileRetrievalUnits({
      segments: [segment({ id: "s0", seq: 0 }), segment({ id: "s1", seq: 1 }), segment({ id: "s2", seq: 2, assetId: "other" })],
      claims: [claim({ id: "c1" })],
    });
    const windows = units.filter((unit) => unit.unitKind === "SEGMENT_WINDOW");
    expect(windows[0]?.sourceSegmentIds).toEqual(["s0", "s1"]);
    expect(windows[1]?.sourceSegmentIds).toEqual(["s2"]);
    expect(units.find((unit) => unit.unitKind === "CLAIM")).toMatchObject({ claimIds: ["c1"], sourceSegmentIds: ["s0"], authoredBySubject: true });
  });

  it("fails closed on rejected, restricted, unsupported and embedding mismatches", () => {
    const approved = segment({ id: "s0", seq: 0 });
    const units = compileRetrievalUnits({ segments: [approved], claims: [claim({ id: "c1" })] });
    expect(checkSnapshotIntegrity(units, { subjectId: "sub", segments: [approved], claims: [claim({ id: "c1" })], embeddingCount: units.length }).ok).toBe(true);

    const rejected = checkSnapshotIntegrity(units, {
      subjectId: "sub",
      segments: [segment({ id: "s0", seq: 0, reviewState: "REJECTED" })],
      claims: [claim({ id: "c1" })],
      embeddingCount: units.length,
    });
    expect(rejected.ok).toBe(false);
    expect(rejected.failures).toContain("rejected_content");

    const restricted = checkSnapshotIntegrity(
      [compiled({ text: "secret", language: "en", sensitivity: "HIGH_RISK" })],
      {
        subjectId: "sub",
        segments: [approved],
        claims: [claim({ id: "c1", reviewState: "RESTRICTED", sensitivity: "HIGH_RISK", assertionKind: "THIRD_PARTY" })],
        embeddingCount: 1,
      },
    );
    expect(restricted.failures).toContain("high_risk_restricted");

    const unsupported = checkSnapshotIntegrity(
      [compiled({})],
      {
        subjectId: "sub",
        segments: [approved],
        claims: [claim({ id: "c1", supportSegmentIds: [], assertionKind: "THIRD_PARTY" })],
        embeddingCount: 1,
      },
    );
    expect(unsupported.failures).toContain("claim_missing_support");

    const counted = checkSnapshotIntegrity(units, { subjectId: "sub", segments: [approved], claims: [claim({ id: "c1" })], embeddingCount: 0 });
    expect(counted.failures).toContain("embedding_count");
  });

  it("sets sensitivity from linked claims and hashes NFC text", () => {
    const units = compileRetrievalUnits({
      segments: [
        segment({ id: "s0", seq: 0, nativeText: "e\u0301" }),
        segment({ id: "s1", seq: 1, assetId: "other" }),
      ],
      claims: [
        claim({ id: "c1", sensitivity: "HIGH_RISK" }),
        claim({ id: "c2", sensitivity: "RESTRICTED", supportSegmentIds: ["s1"], reviewState: "RESTRICTED" }),
      ],
    });
    const first = units.find((unit) => unit.sourceSegmentIds.includes("s0") && unit.unitKind === "SEGMENT_WINDOW");
    const second = units.find((unit) => unit.sourceSegmentIds.includes("s1") && unit.unitKind === "SEGMENT_WINDOW");
    expect(first?.sensitivity).toBe("HIGH_RISK");
    expect(second?.sensitivity).toBe("RESTRICTED");
    expect(units.filter((unit) => unit.unitKind === "CLAIM").map((unit) => unit.sensitivity)).toEqual(["HIGH_RISK"]);
    expect(first?.text).toBe("e\u0301");
    expect(first?.textSha256).toBe(createHash("sha256").update("é").digest("hex"));
  });

  it("marks subject letters and subject speech, and leaves contributor text unmarked", () => {
    const subject = compileRetrievalUnits({
      segments: [segment({ id: "s0", seq: 0, authorship: "SUBJECT", kind: "PARAGRAPH" })],
      claims: [claim({ id: "c1" })],
    });
    expect(subject.find((unit) => unit.unitKind === "SEGMENT_WINDOW")?.authoredBySubject).toBe(true);
    expect(subject.find((unit) => unit.unitKind === "CLAIM")?.authoredBySubject).toBe(true);

    const speech = compileRetrievalUnits({
      segments: [segment({ id: "s0", seq: 0, kind: "UTTERANCE", authoredBySubject: true })],
      claims: [],
    });
    expect(speech[0]?.authoredBySubject).toBe(true);

    const contributor = compileRetrievalUnits({
      segments: [segment({ id: "s0", seq: 0, authorship: "CONTRIBUTOR", authoredBySubject: true })],
      claims: [claim({ id: "c1", assertionKind: "SUBJECT_DIRECT" })],
    });
    expect(contributor.every((unit) => unit.authoredBySubject === false)).toBe(true);
  });
});
