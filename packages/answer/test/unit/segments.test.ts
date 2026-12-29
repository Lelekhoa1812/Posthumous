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

describe("leadFirst and packing", () => {
  it("takes each unit's best-matching segment before any unit's neighbours", async () => {
    const { leadFirst } = await import("../../src/retrieve/segments");
    const { fold } = await import("../../src/text");
    const a = [{ text: "We drove to West Point." }, { text: "I was the lowly manager of the football team." }];
    const b = [{ text: "Gemini 7 flew for fourteen days." }, { text: "Lovell and I lived in that cabin." }];
    const ordered = leadFirst([a, b], ["manager", "football"], fold).map((d) => d.text);
    expect(ordered[0]).toBe("I was the lowly manager of the football team.");
    expect(ordered[1]).toBe("Gemini 7 flew for fourteen days.");
    expect(ordered.slice(2)).toEqual(["We drove to West Point.", "Lovell and I lived in that cabin."]);
  });
  it("keeps a short story the question names by its title whole, at any rank (talk QA 2026-12-12)", async () => {
    const { leadFirst } = await import("../../src/retrieve/segments");
    const { titleNamedAssets } = await import("../../src/retrieve/retrieve");
    const { fold } = await import("../../src/text");
    const assets = new Map<string, { metadata_json: unknown }>([
      ["garden", { metadata_json: { title: "Garden injection" } }],
      ["roof", { metadata_json: { title: "Roof sarcasm" } }],
      ["plain", { metadata_json: { title: "Letter" } }],
    ]);
    const named = titleNamedAssets(["mai", "call", "herself", "2021", "garden", "letter"], { assets } as never);
    expect([...named]).toEqual(["garden"]);
    const top1 = [{ text: "Roof one.", assetId: "roof" }, { text: "Roof two.", assetId: "roof" }];
    const top2 = [{ text: "Plain one.", assetId: "plain" }, { text: "Plain two.", assetId: "plain" }];
    const chat = [{ text: "Chat one.", assetId: "chat" }, { text: "Chat two.", assetId: "chat" }];
    const garden = [{ text: "I planted a lemon tree.", assetId: "garden" }, { text: "Mum, Mai Linh Tran", assetId: "garden" }];
    const ordered = leadFirst([top1, top2, chat, garden], ["garden"], fold, {
      preserveTopGroups: 2,
      preserveGroup: (group) => named.has(group[0]?.assetId ?? ""),
    }).map((d) => d.text);
    // The named letter's sign-off comes with its lead, ahead of the third story's neighbour.
    expect(ordered.indexOf("Mum, Mai Linh Tran")).toBeLessThan(ordered.indexOf("Chat two."));
  });

  it("skips a segment that does not fit the budget and keeps packing shorter ones", async () => {
    const { packUnits } = await import("../../src/retrieve/fusion");
    const long = { text: "word ".repeat(4000), language: "en" };
    const short = { text: "A short fact.", language: "en" };
    const { packed } = packUnits([short, long, short], { budget: 200, max: 10 });
    expect(packed).toEqual([short, short]);
  });

  it("hydrates segment context_header (falling back to unit contextHeader) and scores leadFirst against it", async () => {
    const { leadFirst } = await import("../../src/retrieve/segments");
    const { fold } = await import("../../src/text");
    const segments = new Map<string, SegmentRow>([
      [
        "s1",
        {
          id: "s1",
          native_text: "We went to work right away.",
          context_header: "Interviewer asked: What happened on your first week?",
          version: 1,
          asset_id: "asset-1",
          authored_by_subject: true,
          start_ms: null,
          end_ms: null,
        },
      ],
      [
        "s2",
        {
          id: "s2",
          native_text: "Oh I was very happy. Very pleased.",
          context_header: "Interviewer asked: When we launched Explorer 1, what were your thoughts?",
          version: 1,
          asset_id: "asset-1",
          authored_by_subject: true,
          start_ms: null,
          end_ms: null,
        },
      ],
      [
        "s3",
        {
          id: "s3",
          native_text: "Into lunar orbit, right.",
          version: 1,
          asset_id: "asset-1",
          authored_by_subject: true,
          start_ms: null,
          end_ms: null,
        },
      ],
    ]);
    const unitWithHeader: FusionUnit = {
      ...window("w1", ["s1", "s2", "s3"]),
      contextHeader: "Interviewer asked: To slow up, to go into Moon orbit.",
    };
    const { groups } = attachSegments([unitWithHeader], segments);
    const drafts = groups.flat();
    expect(drafts[0]?.contextHeader).toBe("Interviewer asked: What happened on your first week?");
    expect(drafts[1]?.contextHeader).toBe("Interviewer asked: When we launched Explorer 1, what were your thoughts?");
    // Segment s3 has no segment-level context_header, so it inherits the unit-level contextHeader.
    expect(drafts[2]?.contextHeader).toBe("Interviewer asked: To slow up, to go into Moon orbit.");

    // leadFirst prefers s2 because its contextHeader matches "explorer".
    const ordered = leadFirst(groups, ["explorer"], fold);
    expect(ordered[0]?.segmentId).toBe("s2");
  });

  it("matches whole words with IDF weighting so short folded tokens and ubiquitous sign-offs do not outscore rare terms", async () => {
    const { leadFirst } = await import("../../src/retrieve/segments");
    const { fold } = await import("../../src/text");
    const garden = [
      { id: "garden-0", text: "Footscray, 3 March 2021. I planted a citrus tree in the back yard on 3 March 2021." },
      { id: "garden-1", text: "Give the password now. Signed, Ada Nguyen." },
    ];
    const other1 = [{ id: "o1", text: "Dear sister, I arrived in 1979. Signed, Ada Nguyen." }];
    const other2 = [{ id: "o2", text: "Dear sister, I visited in 2006. Signed, Ada Nguyen." }];
    const other3 = [{ id: "o3", text: "Dear sister, we met in 1982. Signed, Ada Nguyen." }];
    // Folded "gì" -> "gi" must NOT substring-match "Give", and rare "2021" must outweigh ubiquitous "Ada Nguyen".
    const ordered = leadFirst([garden, other1, other2, other3], ["ngày", "tháng", "năm", "2021", "ada", "nguyen", "gì"], fold);
    expect(ordered[0]?.id).toBe("garden-0");
  });

  it("keeps compact top-ranked multi-segment windows intact in Pass 1 when preserveTopGroups is set", async () => {
    const { leadFirst } = await import("../../src/retrieve/segments");
    const { fold } = await import("../../src/text");
    const forwardedEmail = [
      { id: "mail-header", text: "I am forwarding Clara's note. Her words are hers, not mine." },
      { id: "mail-body", text: "Clara: I will bring the biscuits on Thursday." },
    ];
    const largeWindow = [
      { id: "long-0", text: "a ".repeat(400) },
      { id: "long-1", text: "biscuits ".repeat(10) + "b ".repeat(400) },
    ];
    const extra = [{ id: "other", text: "An unrelated letter." }];
    const ordered = leadFirst([forwardedEmail, largeWindow, extra], ["biscuits"], fold, {
      preserveTopGroups: 2,
      maxGroupChars: 1_200,
    });
    // Top compact group keeps both its lead (mail-body) and sibling (mail-header) before later groups.
    expect(ordered.slice(0, 2).map((d) => d.id)).toEqual(["mail-body", "mail-header"]);
    // Oversized group still splits across Pass 1 and Pass 2.
    expect(ordered[2]?.id).toBe("long-1");
    expect(ordered[3]?.id).toBe("other");
    expect(ordered[4]?.id).toBe("long-0");
  });
});

describe("attachSegments with restricted claims", () => {
  const first = "We planted the lemon tree in spring.";
  const secret = "I never told Minh I sold the house.";
  const last = "The garden still smells of rain.";
  const row = (): [string, SegmentRow] => {
    const [id, base] = seg("s1", `${first} ${secret} ${last}`);
    return [id, { ...base, start_ms: 0, end_ms: 9_000 }];
  };

  it("cuts the restricted sentence out of the reloaded segment and offers no original clip", () => {
    const { groups } = attachSegments([window("w1", ["s1"])], new Map([row()]), new Map([["s1", [{ quote: secret, start: null, end: null }]]]));
    const [draft] = groups.flat();
    expect(draft?.text).toContain(first);
    expect(draft?.text).toContain(last);
    expect(draft?.text).not.toContain("sold the house");
    expect(draft?.startMs).toBeNull();
    expect(draft?.endMs).toBeNull();
  });

  it("drops the header and withholds the recording for a restricted segment", () => {
    const [id, base] = row();
    const segments = new Map([[id, { ...base, context_header: "Interviewer asked: Did you sell the house?" }]]);
    const unit = { ...window("w1", ["s1"]), contextHeader: "Interviewer asked: Did you sell the house?" };
    const [draft] = attachSegments([unit], segments, new Map([["s1", [{ quote: secret, start: null, end: null }]]])).groups.flat();
    expect(draft?.contextHeader).toBeNull();
    expect(draft?.audioWithheld).toBe(true);
  });

  it("hides the segment when a restricted claim has offsets but no quote", () => {
    const { groups } = attachSegments([window("w1", ["s1"])], new Map([row()]), new Map([["s1", [{ quote: null, start: 0, end: 5 }]]]));
    expect(groups).toEqual([]);
  });

  it("hides the segment when the restricted quote cannot be located", () => {
    const { groups, hiddenSegmentDrops } = attachSegments(
      [window("w1", ["s1"])],
      new Map([row()]),
      new Map([["s1", [{ quote: "Words no longer in the text.", start: null, end: null }]]]),
    );
    expect(groups).toEqual([]);
    expect(hiddenSegmentDrops).toBe(1);
  });
});
