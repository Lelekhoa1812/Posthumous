import { describe, expect, it } from "vitest";
import { checkSnapshotIntegrity, compileRetrievalUnits, type CompileClaim, type CompileSegment } from "../../src/compile";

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
      [{ unitKind: "CLAIM", sourceSegmentIds: ["s0"], claimIds: ["c1"], text: "secret", language: "en", audienceId: null, timeFrom: null, timeTo: null, authoredBySubject: false }],
      {
        subjectId: "sub",
        segments: [approved],
        claims: [claim({ id: "c1", reviewState: "RESTRICTED", sensitivity: "HIGH_RISK", assertionKind: "THIRD_PARTY" })],
        embeddingCount: 1,
      },
    );
    expect(restricted.failures).toContain("high_risk_restricted");

    const unsupported = checkSnapshotIntegrity(
      [{ unitKind: "CLAIM", sourceSegmentIds: ["s0"], claimIds: ["c1"], text: "x", language: null, audienceId: null, timeFrom: null, timeTo: null, authoredBySubject: false }],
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
});
