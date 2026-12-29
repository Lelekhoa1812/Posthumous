import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  checkSnapshotIntegrity,
  compileRetrievalUnits,
  embedCompiledUnits,
  embeddingTextForUnit,
  type CompileClaim,
  type CompileSegment,
} from "../../src/compile";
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

  it("propagates contextHeader without altering verbatim text and includes it in embedding inputs", async () => {
    const vanguardPrompt = "Interviewer asked: We tried to launch Vanguard in December and it failed. What were your concerns?";
    const explorerPrompt = "Interviewer asked: When we launched Explorer 1, what were your thoughts then?";
    const s0 = segment({
      id: "s0",
      seq: 0,
      kind: "UTTERANCE",
      nativeText: "When are we going to catch up?",
      contextHeader: vanguardPrompt,
    });
    const s1 = segment({
      id: "s1",
      seq: 1,
      kind: "UTTERANCE",
      nativeText: "Oh I was very happy. Very pleased.",
      contextHeader: explorerPrompt,
    });
    const units = compileRetrievalUnits({
      segments: [s0, s1],
      claims: [claim({ id: "c1", statement: "Borman was pleased when Explorer 1 launched.", supportSegmentIds: ["s1"] })],
    });

    const windows = units.filter((unit) => unit.unitKind === "SEGMENT_WINDOW");
    // Distinct interviewer headers must not merge into one blended window.
    expect(windows).toHaveLength(2);
    expect(windows[0]?.text).toBe("When are we going to catch up?");
    expect(windows[0]?.contextHeader).toBe(vanguardPrompt);
    expect(windows[1]?.text).toBe("Oh I was very happy. Very pleased.");
    expect(windows[1]?.contextHeader).toBe(explorerPrompt);

    // Claims inherit the supporting segment's context header when none is set directly.
    const claimUnit = units.find((unit) => unit.unitKind === "CLAIM");
    expect(claimUnit?.contextHeader).toBe(explorerPrompt);
    expect(claimUnit?.text).toBe("Borman was pleased when Explorer 1 launched.");

    // Embedding input prepends contextHeader while verbatim text remains untouched.
    expect(embeddingTextForUnit(windows[0]!)).toBe(`${vanguardPrompt}\nWhen are we going to catch up?`);
    expect(windows[0]?.textSha256).toBe(
      createHash("sha256").update(`${vanguardPrompt}\nWhen are we going to catch up?`).digest("hex"),
    );

    const seenInputs: string[] = [];
    const mockEmbed = async (inputs: string[]) => {
      seenInputs.push(...inputs);
      return inputs.map(() => [0.1, 0.2]);
    };
    const vectors = await embedCompiledUnits(mockEmbed, windows);
    expect(vectors).toHaveLength(2);
    expect(seenInputs[0]).toBe(`${vanguardPrompt}\nWhen are we going to catch up?`);
    expect(seenInputs[1]).toBe(`${explorerPrompt}\nOh I was very happy. Very pleased.`);
    expect(windows[0]?.text).toBe("When are we going to catch up?");
  });

  it("cuts a restricted claim's sentence out of the rebuilt window and keeps the rest", () => {
    const first = "We planted the lemon tree in spring.";
    const secret = "I never told Minh I sold the house.";
    const last = "The garden still smells of rain.";
    const text = `${first} ${secret} ${last}`;
    const start = text.indexOf(secret);
    const input = {
      segments: [segment({ id: "s0", seq: 0, nativeText: text })],
      claims: [
        claim({
          id: "c-hidden",
          reviewState: "RESTRICTED",
          statement: "The subject sold the house without telling Minh.",
          evidence: [{ segmentId: "s0", quote: secret, start, end: start + secret.length }],
        }),
      ],
    };
    const window = compileRetrievalUnits(input).find((unit) => unit.unitKind === "SEGMENT_WINDOW");
    expect(window?.text).toContain(first);
    expect(window?.text).toContain(last);
    expect(window?.text).not.toContain("sold the house");
    expect(window?.sensitivity).toBe("NORMAL");
  });

  it("hides the whole segment when the restricted quote cannot be located", () => {
    const units = compileRetrievalUnits({
      segments: [segment({ id: "s0", seq: 0, nativeText: "The text was edited after extraction." })],
      claims: [
        claim({
          id: "c-hidden",
          reviewState: "RESTRICTED",
          evidence: [{ segmentId: "s0", quote: "Words that are no longer there.", start: 0, end: 10 }],
        }),
        claim({ id: "c-ok" }),
      ],
    });
    expect(units).toEqual([]);
  });

  it("hides the whole segment when a restricted claim has no evidence quote at all", () => {
    const units = compileRetrievalUnits({
      segments: [segment({ id: "s0", seq: 0 })],
      claims: [claim({ id: "c-hidden", reviewState: "RESTRICTED" })],
    });
    expect(units).toEqual([]);
  });

  it("drops the context header of a segment it had to cut", () => {
    const secret = "I never told Minh I sold the house.";
    const window = compileRetrievalUnits({
      segments: [segment({ id: "s0", seq: 0, nativeText: `We planted a tree. ${secret}`, contextHeader: "Interviewer asked: Did you sell the house?" })],
      claims: [claim({ id: "c-hidden", reviewState: "RESTRICTED", evidence: [{ segmentId: "s0", quote: secret, start: null, end: null }] })],
    }).find((unit) => unit.unitKind === "SEGMENT_WINDOW");
    expect(window?.contextHeader).toBeNull();
  });

  it("drops an approved claim unit that quotes the cut sentence", () => {
    const first = "We planted the lemon tree in spring.";
    const secret = "I never told Minh I sold the house.";
    const text = `${first} ${secret}`;
    const units = compileRetrievalUnits({
      segments: [segment({ id: "s0", seq: 0, nativeText: text })],
      claims: [
        claim({ id: "c-hidden", reviewState: "RESTRICTED", evidence: [{ segmentId: "s0", quote: secret, start: null, end: null }] }),
        claim({ id: "c-same", statement: "The subject sold the house.", evidence: [{ segmentId: "s0", quote: "I sold the house", start: null, end: null }] }),
        claim({ id: "c-other", statement: "The subject planted a lemon tree.", evidence: [{ segmentId: "s0", quote: first, start: null, end: null }] }),
      ],
    });
    expect(units.flatMap((unit) => unit.claimIds)).toEqual(["c-other"]);
  });
});
