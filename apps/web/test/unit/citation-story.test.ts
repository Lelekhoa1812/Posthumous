import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { talkCopy } from "../../src/lib/i18n/talk";
import {
  citationSheetErrorVisible,
  citationSheetText,
  citationButtonExcerpt,
  citationSheetStatus,
  citationSheetTitle,
  citationStoryOpenable,
  citationStoryText,
} from "../../src/lib/talk/citation-story";
import { splitCitedExcerpt } from "../../src/lib/talk/cited-excerpt";

const talkRoom = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");

const STORY = "018f6b2e-7b6a-7000-8000-0000000000d1";

describe("citationStoryOpenable", () => {
  it("lets the listener open the cited story when a story id is available", () => {
    expect(citationStoryOpenable(STORY)).toBe(true);
  });

  it("does not offer to open a story when no story id is available", () => {
    expect(citationStoryOpenable(undefined)).toBe(false);
  });
});

describe("citationStoryText", () => {
  it("returns more of the story than the sheet window", () => {
    const story = `${"Before. ".repeat(80)}THE CITED SPAN ${"After. ".repeat(80)}`;
    expect(citationStoryText(story)?.includes("THE CITED SPAN")).toBe(true);
    expect((citationStoryText(story) ?? "").length).toBeGreaterThan(400);
  });
});

describe("citation sheet story open", () => {
  it("lets the listener open the cited story from the sheet when a story id is available", () => {
    expect(talkRoom.includes("citationStoryOpenable")).toBe(true);
    expect(talkRoom.includes("copy.openStory")).toBe(true);
  });

  it("keeps the cited span markable after more of the story is opened", () => {
    const sheet = {
      excerpt: "Before THE CITED SPAN after.",
      cited: "THE CITED SPAN",
      storyText: "Long before THE CITED SPAN and a good deal more of the story after it.",
    };
    const text = citationSheetText(sheet, true);
    expect(text).toBe(sheet.storyText);
    expect(splitCitedExcerpt(text, sheet.cited)).toEqual({
      before: "Long before ",
      cited: "THE CITED SPAN",
      after: " and a good deal more of the story after it.",
    });
    expect(talkRoom.includes("citationSheetText")).toBe(true);
  });

  it("shows the open-story error even when the sheet already has an excerpt", () => {
    expect(citationSheetErrorVisible(true, "That passage could not open. Try again.")).toBe(true);
    expect(citationSheetErrorVisible(true, "")).toBe(false);
    expect(talkRoom.includes("citationSheetErrorVisible")).toBe(true);
  });

  it("says the story is opening while more of it is loading", () => {
    const openAt = talkRoom.indexOf("copy.openStory");
    const openBlock = talkRoom.slice(openAt - 1300, openAt);
    expect(openAt).toBeGreaterThan(-1);
    expect(openBlock.includes("setSheetNote(copy.sheetLoading)")).toBe(true);
  });

  it("names more of the cited passage instead of promising the whole story", () => {
    expect(talkCopy("en").openStory).toBe("Open more of this passage");
    expect(talkCopy("vi").openStory).toBe("Mở thêm đoạn này");
    expect(talkCopy("en").sheetLoading).toBe("Opening more of this passage…");
    expect(talkCopy("vi").sheetLoading).toBe("Đang mở thêm đoạn này…");
  });

  it("says the cited passage is opening on the first tap, before more is requested", () => {
    expect(talkCopy("en").sheetOpening).toBe("Opening this passage…");
    expect(talkCopy("vi").sheetOpening).toBe("Đang mở đoạn này…");
    const firstOpen = talkRoom.slice(talkRoom.indexOf("async function openSource"), talkRoom.indexOf("async function openSource") + 400);
    expect(firstOpen.includes("setSheetNote(copy.sheetOpening)")).toBe(true);
    expect(firstOpen.includes("setSheetNote(copy.sheetLoading)")).toBe(false);
    expect(talkRoom.includes("citationSheetStatus")).toBe(true);
    expect(talkRoom.includes("citationSheetTitle")).toBe(true);
  });

  it("uses the citation story label on the dialog title while the passage is opening", () => {
    expect(citationSheetTitle(undefined, "Garden letter", "From their stories", (label) => `From ${label}`)).toBe("From Garden letter");
  });

  it("announces first-open loading in the sheet status", () => {
    expect(citationSheetStatus(false, "Opening this passage…")).toBe("Opening this passage…");
  });

  it("shows the cited excerpt on the citation button", () => {
    expect(citationButtonExcerpt("We sold mangoes on Sunday.")).toBe("We sold mangoes on Sunday.");
    expect(talkRoom.includes("citationButtonExcerpt(source.excerpt)")).toBe(true);
  });

  it("shortens a long cited excerpt on the citation button", () => {
    const excerpt = `${"mangoes ".repeat(20)}Sunday.`;
    const shown = citationButtonExcerpt(excerpt);
    expect(shown.endsWith("…")).toBe(true);
    expect(shown.length).toBeLessThan(excerpt.length);
  });

  it("names the cited passage when that passage cannot open", () => {
    expect(talkCopy("en").sheetError).toBe("That passage could not open. Try again.");
    expect(talkCopy("vi").sheetError).toBe("Chưa mở được đoạn đó. Hãy thử lại.");
    expect(talkCopy("en").storyHidden).toBe("That passage is not open to you.");
    expect(talkCopy("vi").storyHidden).toBe("Đoạn đó chưa mở cho bạn.");
  });
});
