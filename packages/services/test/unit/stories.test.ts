import { describe, expect, it } from "vitest";
import {
  AddStoryRequestSchema,
  approveAllReady,
  countWord,
  mapReviewFacts,
  nextKeeperAction,
  quoteRange,
  reviewOutcome,
  storyAccess,
  storyPhase,
} from "@posthumous/contracts";

const CLAIM = "00000000-0000-4000-8000-0000000000c1";
const OTHER = "00000000-0000-4000-8000-0000000000c2";

describe("story role matrix", () => {
  it("keeps a listener out and opens the right doors for each role", () => {
    expect(storyAccess(["VIEWER"])).toEqual({ add: false, review: false, publish: false, enter: false });
    expect(storyAccess(["CONTRIBUTOR"]).add).toBe(true);
    expect(storyAccess(["CONTRIBUTOR"]).review).toBe(false);
    expect(storyAccess(["CONTRIBUTOR"]).publish).toBe(false);
    expect(storyAccess(["REVIEWER"])).toMatchObject({ add: false, review: true, publish: false, enter: true });
    expect(storyAccess(["EXECUTOR"]).publish).toBe(true);
    expect(storyAccess(["OWNER", "VIEWER"]).enter).toBe(true);
    expect(storyAccess(["SUBJECT"]).add).toBe(true);
  });
});

describe("story view model", () => {
  it("maps phases from the real asset and job states", () => {
    expect(storyPhase("PROCESSING", "PENDING")).toBe("reading");
    expect(storyPhase("PROCESSING", "RUNNING")).toBe("reading");
    expect(storyPhase("REVIEW_REQUIRED", "SUCCEEDED")).toBe("ready");
    expect(storyPhase("PROCESSING", "FAILED_RETRYABLE")).toBe("failed");
    expect(storyPhase("APPROVED", "SUCCEEDED")).toBe("kept");
    expect(storyPhase("REJECTED", "SUCCEEDED")).toBe("left_out");
  });

  it("maps pending facts and never treats a contributor story as the subject's words", () => {
    const facts = mapReviewFacts("CONTRIBUTOR", [
      {
        claimId: CLAIM,
        statement: "She kept a blue teapot.",
        quote: "blue teapot",
        quoteCharStart: 4,
        quoteCharEnd: 99,
        assertionKind: "THIRD_PARTY",
        sensitivity: "NORMAL",
        reviewState: "PENDING",
        flags: ["DUPLICATE"],
      },
      {
        claimId: OTHER,
        statement: "Already kept.",
        quote: "kept",
        quoteCharStart: 0,
        quoteCharEnd: 4,
        assertionKind: "SUBJECT_DIRECT",
        sensitivity: "HIGH_RISK",
        reviewState: "APPROVED",
        flags: ["HIGH_RISK"],
      },
    ]);
    expect(facts).toHaveLength(1);
    expect(facts[0]).toMatchObject({
      claimId: CLAIM,
      familyWords: true,
      repeats: true,
      sensitive: false,
      reviewState: "PENDING",
    });
    const own = mapReviewFacts("SUBJECT", [
      {
        claimId: CLAIM,
        statement: "I taught at the river school.",
        quote: "river school",
        quoteCharStart: 0,
        quoteCharEnd: 1,
        assertionKind: "SUBJECT_DIRECT",
        sensitivity: "NORMAL",
        reviewState: "PENDING",
        flags: ["CONTRADICTS", "HIGH_RISK"],
      },
    ]);
    expect(own[0]).toMatchObject({ familyWords: false, disagrees: true, sensitive: true });
  });

  it("highlights the quote inside the story and falls back when offsets drift", () => {
    const text = "In 1978 I taught at the river school.";
    const taught = text.indexOf("taught");
    expect(quoteRange(text, taught, taught + "taught".length, "taught")).toEqual({ start: taught, end: taught + "taught".length });
    expect(quoteRange(text, 1, 4, "1978")).toEqual({ start: text.indexOf("1978"), end: text.indexOf("1978") + "1978".length });
    expect(quoteRange(text, null, null, "missing words")).toBeNull();
  });

  it("blocks approve-all until every fact was shown", () => {
    expect(approveAllReady([], [CLAIM, OTHER])).toBe(false);
    expect(approveAllReady([CLAIM], [CLAIM, OTHER])).toBe(false);
    expect(approveAllReady([OTHER, CLAIM], [CLAIM, OTHER])).toBe(true);
    expect(approveAllReady([], [])).toBe(false);
  });

  it("names the result of a correction or a private fact", () => {
    expect(reviewOutcome({ approveText: true, claims: [{ decision: "APPROVE", correctedStatement: "A clearer line." }] })).toBe(
      "corrected",
    );
    expect(reviewOutcome({ approveText: true, claims: [{ decision: "RESTRICT" }] })).toBe("private");
    expect(
      reviewOutcome({
        approveText: true,
        claims: [
          { decision: "APPROVE", correctedStatement: "A clearer line." },
          { decision: "RESTRICT" },
        ],
      }),
    ).toBe("corrected_private");
    expect(reviewOutcome({ approveText: false, claims: [{ decision: "REJECT" }] })).toBe("left_out");
  });

  it("picks one next action and says small counts in words", () => {
    const open = { add: true, review: true, publish: true, enter: true };
    expect(nextKeeperAction(open, { failed: 1, ready: 2, reading: 1, kept: 3 })).toBe("retry");
    expect(nextKeeperAction(open, { failed: 0, ready: 1, reading: 1, kept: 0 })).toBe("review");
    expect(nextKeeperAction(open, { failed: 0, ready: 0, reading: 1, kept: 0 })).toBe("wait");
    expect(nextKeeperAction(open, { failed: 0, ready: 0, reading: 0, kept: 2 })).toBe("publish");
    expect(nextKeeperAction({ add: true, review: false, publish: false, enter: true }, { failed: 0, ready: 0, reading: 0, kept: 1 })).toBe(
      "add",
    );
    expect(nextKeeperAction({ add: false, review: false, publish: false, enter: false }, { failed: 0, ready: 0, reading: 0, kept: 0 })).toBe(
      "rest",
    );
    expect(countWord(3, "en")).toBe("three");
    expect(countWord(3, "vi")).toBe("ba");
    expect(countWord(0, "vi")).toBe("không");
    expect(AddStoryRequestSchema.safeParse({ text: "  A letter. ", language: "vi", authorship: "SUBJECT", audienceId: null, rightsConfirmed: true }).success).toBe(
      true,
    );
    expect(AddStoryRequestSchema.safeParse({ text: "A letter.", language: "vi", authorship: "SUBJECT", audienceId: null, rightsConfirmed: false }).success).toBe(
      false,
    );
  });
});
