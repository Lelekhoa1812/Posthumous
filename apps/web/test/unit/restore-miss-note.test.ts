import { describe, expect, it } from "vitest";
import { restoreMissNote } from "../../src/lib/talk/restore-miss-note";

const kept = "Your words are in the composer. The previous answer is still being recovered.";
const dropped = "The typed words stay. The spoken words were not kept while the previous answer is recovered.";

describe("restoreMissNote", () => {
  it("clears a restore-speech note after the lookup misses", () => {
    expect(restoreMissNote(kept, [kept, dropped])).toBe("");
  });

  it("keeps a different note the listener still needs", () => {
    expect(restoreMissNote("Reply copied.", [kept, dropped])).toBe("Reply copied.");
  });
});
