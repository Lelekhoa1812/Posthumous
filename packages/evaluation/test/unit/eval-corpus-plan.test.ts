import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { segmentText } from "@posthumous/memory";
import { FIXTURE_ROOT } from "../../src/corpus";
import { hiddenCanary, planCorpus } from "../../src/eval/corpus-plan";

describe("eval corpus plan", () => {
  it("packs Borman turns by speaker under the story limit", () => {
    const plan = planCorpus("borman");
    const transcript = readFileSync(join(FIXTURE_ROOT, "public-record/borman/transcript.txt"), "utf8");
    const body = plan.stories.filter((story) => story.file.endsWith("transcript.txt"));
    expect(body.length).toBeGreaterThan(1);
    expect(body.length).toBeLessThan(40);
    expect(body.every((story) => segmentText(story.text).length <= 4)).toBe(true);
    expect(body.some((story) => story.authorship === "SUBJECT" && story.text.startsWith("BORMAN:"))).toBe(true);
    let segments = 0;
    for (const story of plan.stories) segments += segmentText(story.text).length;
    expect(segments).toBeLessThan(80);
    for (const story of body) {
      expect(story.text.length).toBeLessThanOrEqual(48_000);
      const pieces = story.pieces ?? [{ storyStart: 0, fileStart: story.baseOffset, length: story.text.length }];
      let built = "";
      for (const piece of pieces) {
        const slice = transcript.slice(piece.fileStart, piece.fileStart + piece.length);
        expect(slice).toBe(story.text.slice(piece.storyStart, piece.storyStart + piece.length));
        built += slice;
      }
      expect(built).toBe(story.text);
    }
    expect(body.some((story) => story.authorship === "SUBJECT" && story.text.includes("I was really concerned."))).toBe(true);
    expect(plan.stories.some((story) => story.audience === "hidden" && story.text === hiddenCanary())).toBe(true);
  });

  it("keeps fictional gold files and skips audio and images", () => {
    const plan = planCorpus("fictional");
    const files = new Set(plan.stories.map((story) => story.file));
    expect(files.has("fictional-subject/letters/1979-02-18-arrival-melbourne-en.md")).toBe(true);
    expect(files.has("fictional-subject/letters/2016-05-12-medical-note-en.md")).toBe(true);
    expect([...files].some((file) => file.endsWith(".wav") || file.endsWith(".png"))).toBe(false);
    const birth = plan.stories.find((story) => story.file.endsWith("1979-02-18-arrival-melbourne-en.md"));
    expect(birth?.text.includes("I was born on 12 March 1948 in Huế.")).toBe(true);
    expect(birth?.authorship).toBe("SUBJECT");
    expect(plan.sourceHash).toHaveLength(64);
  });
});
