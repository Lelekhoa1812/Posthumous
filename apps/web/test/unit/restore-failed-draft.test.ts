import { describe, expect, it } from "vitest";
import { draftAfterCommittedRestore, restoreFailedDraft } from "../../src/lib/talk/restore-failed-draft";

describe("restoreFailedDraft", () => {
  it("puts the failed question back when the composer is empty", () => {
    expect(restoreFailedDraft("When did she plant the lemon tree?", "")).toBe("When did she plant the lemon tree?");
  });

  it("leaves a follow-up the listener already typed", () => {
    expect(restoreFailedDraft("When did she plant the lemon tree?", "And the garden?")).toBe("And the garden?");
  });
});

describe("draftAfterCommittedRestore", () => {
  it("leaves a follow-up the listener already typed", () => {
    expect(draftAfterCommittedRestore("And the garden?")).toBe("And the garden?");
  });

  it("leaves an empty composer empty", () => {
    expect(draftAfterCommittedRestore("")).toBe("");
  });
});
