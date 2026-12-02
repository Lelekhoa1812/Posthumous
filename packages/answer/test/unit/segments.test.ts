import { describe, expect, it } from "vitest";
import { attachSegments, type SegmentRow } from "../../src/retrieve/segments";
import { applyDiversity, type FusionUnit } from "../../src/retrieve/fusion";

function seg(id: string, text: string | null, asset = "asset-1"): [string, SegmentRow] {
  return [
    id,
    {
      id,
      native_text: text,
      version: 2,
      asset_id: asset,
      authored_by_subject: true,
      start_ms: null,
      end_ms: null,
    },
  ];
}

function window(id: string, segmentIds: string[], score = 1): FusionUnit {
  return {
    id,
    unitKind: "SEGMENT_WINDOW",
    sourceSegmentIds: segmentIds,
    claimIds: [],
    text: segmentIds.map((s) => `[${s}]`).join(" "),
    language: "en",
    timeFrom: null,
    timeTo: null,
    authoredBySubject: true,
    score,
    ranks: { fts: 1 },
  };
}

describe("attachSegments (M3-1)", () => {
  it("emits every source segment of a window as its own draft, in source order", () => {
    const segments = new Map([
      seg("s1", "First segment about the farm."),
      seg("s2", "Second segment: I went to Hue in 1962."),
      seg("s3", "Third segment about the boat."),
    ]);
    const { groups, hiddenSegmentDrops } = attachSegments([window("w1", ["s1", "s2", "s3"])], segments);
    const drafts = groups.flat();

    expect(hiddenSegmentDrops).toBe(0);
    expect(drafts.map((d) => d.segmentId)).toEqual(["s1", "s2", "s3"]);
    expect(drafts.map((d) => d.text)).toEqual([
      "First segment about the farm.",
      "Second segment: I went to Hue in 1962.",
      "Third segment about the boat.",
    ]);
    // The answer sits in segment 2. Its draft must hold exactly that segment's text so offsets line up.
    expect(drafts[1]?.text.indexOf("Hue in 1962")).toBeGreaterThan(-1);
    expect(drafts.every((d) => d.segmentVersion === 2 && d.assetId === "asset-1")).toBe(true);
  });

  it("keeps the unit id on the first draft and gives later drafts their segment id as a unique key", () => {
    const segments = new Map([seg("s1", "one."), seg("s2", "two."), seg("s3", "three.")]);
    const drafts = attachSegments([window("w1", ["s1", "s2", "s3"])], segments).groups.flat();
    expect(drafts.map((d) => d.id)).toEqual(["w1", "s2", "s3"]);
    expect(new Set(drafts.map((d) => d.id)).size).toBe(drafts.length);
  });

  it("keeps rank order across units and dedupes a segment already emitted by a higher-ranked unit", () => {
    const segments = new Map([seg("s1", "one."), seg("s2", "two."), seg("s3", "three.")]);
    const { groups } = attachSegments(
      [window("w1", ["s1", "s2"], 2), window("w2", ["s2", "s3"], 1)],
      segments,
    );
    expect(groups.map((g) => g.map((d) => d.segmentId))).toEqual([["s1", "s2"], ["s3"]]);
    const keys = groups.flat().map((d) => d.id);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("counts invisible source segments in hiddenSegmentDrops and still emits the visible ones", () => {
    const segments = new Map([seg("s1", "one."), seg("s3", "three.")]);
    const { groups, hiddenSegmentDrops } = attachSegments([window("w1", ["s1", "s2", "s3"])], segments);
    expect(hiddenSegmentDrops).toBe(1);
    expect(groups.flat().map((d) => d.segmentId)).toEqual(["s1", "s3"]);
  });

  it("skips segments with no native text without counting them as hidden", () => {
    const segments = new Map([seg("s1", "one."), seg("s2", null)]);
    const { groups, hiddenSegmentDrops } = attachSegments([window("w1", ["s1", "s2"])], segments);
    expect(hiddenSegmentDrops).toBe(0);
    expect(groups.flat().map((d) => d.segmentId)).toEqual(["s1"]);
  });

  it("counts diversity per unit, so one window does not use up the asset cap for its own segments", () => {
    const segments = new Map([seg("s1", "a."), seg("s2", "b."), seg("s3", "c."), seg("s4", "d.")]);
    const groups = attachSegments(
      [window("w1", ["s1", "s2", "s3"], 3), window("w2", ["s4"], 2)],
      segments,
    ).groups;
    const kept = applyDiversity(groups.map((group) => ({ assetId: group[0]?.assetId ?? "", group })), 2);
    expect(kept.map((entry) => entry.group.length)).toEqual([3, 1]);
  });
});
