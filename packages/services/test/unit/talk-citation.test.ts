import { describe, expect, it } from "vitest";
import { ServiceError } from "../../src/errors";
import { enforceTurnRate, type TurnWindowStore } from "../../src/talk";
import { talkAccess } from "../../src/talk-access";
import { inspectTalkAudio } from "../../src/talk-audio";
import { citationStoryId, resolveCitation, spanExcerpt, storyWindow } from "../../src/talk-view";

const UNIT_A = "00000000-0000-4000-8000-0000000000b1";
const UNIT_B = "00000000-0000-4000-8000-0000000000b2";
const now = new Date("2026-06-01T00:00:00.000Z");
const live = { action: "MEMORIAL_TEXT", revokedAt: null, validFrom: "2026-01-01T00:00:00.000Z", expiresAt: null };

describe("citation spans (T3-3, T3-15)", () => {
  const text = "The river market sold mangoes. Her letters came every spring.";

  it("resolves the cited span from the one unit that holds it", () => {
    const resolved = resolveCitation([{ unitId: UNIT_A, text }], { charStart: 0, charEnd: 29 });
    expect(resolved).toEqual({ unitId: UNIT_A, excerpt: "The river market sold mangoes", charStart: 0, charEnd: 29 });
  });

  it("refuses a span when two overlapping units disagree on it, rather than guessing a story", () => {
    const other = "Another story. The river market sold mangoes.";
    expect(resolveCitation([{ unitId: UNIT_A, text }, { unitId: UNIT_B, text: other }], { charStart: 0, charEnd: 29 })).toBeNull();
  });

  it("accepts overlapping units that agree on the span", () => {
    const resolved = resolveCitation([{ unitId: UNIT_A, text }, { unitId: UNIT_B, text }], { charStart: 0, charEnd: 29 });
    expect(resolved?.unitId).toBe(UNIT_A);
  });

  it("returns null when the offsets do not fit the text or are missing", () => {
    expect(resolveCitation([{ unitId: UNIT_A, text }], { charStart: 40, charEnd: 999 })).toBeNull();
    expect(resolveCitation([{ unitId: UNIT_A, text }], { charStart: 5, charEnd: 5 })).toBeNull();
    expect(resolveCitation([{ unitId: UNIT_A, text }], {})).toBeNull();
    expect(resolveCitation([], { charStart: 0, charEnd: 10 })).toBeNull();
  });

  it("the sheet window keeps the whole span and adds context within 400 characters", () => {
    const long = `${"x ".repeat(300)}THE CITED SPAN ${"y ".repeat(300)}`;
    const start = long.indexOf("THE CITED SPAN");
    const end = start + "THE CITED SPAN".length;
    const window = storyWindow(long, start, end);
    expect(window).toContain("THE CITED SPAN");
    expect(window!.length).toBeLessThanOrEqual(400);
    expect(storyWindow(text, 0, 999)).toBeNull();
  });

  it("returns the cited span itself so the sheet can mark it inside the window", () => {
    expect(spanExcerpt(text, 0, 29)).toBe("The river market sold mangoes");
  });

  it("returns the story id when the cited unit maps to an asset", () => {
    expect(citationStoryId(UNIT_A)).toBe(UNIT_A);
  });

  it("omits the story id when the cited unit has no asset", () => {
    expect(citationStoryId(null)).toBeUndefined();
  });
});

describe("lifecycle gate (T3-2)", () => {
  it("closes talk for frozen, deletion-pending and deleted subjects, stewards included", () => {
    for (const lifecycleState of ["FROZEN", "DELETION_PENDING", "DELETED"]) {
      expect(talkAccess({ roles: ["OWNER"], grants: [], now, published: true, lifecycleState })).toBe("closed");
      expect(talkAccess({ roles: ["VIEWER"], grants: [live], now, published: true, lifecycleState })).toBe("closed");
    }
  });

  it("leaves an active subject to the usual rules", () => {
    expect(talkAccess({ roles: ["VIEWER"], grants: [live], now, published: true, lifecycleState: "ACTIVE_MEMORIAL" })).toBe("open");
    expect(talkAccess({ roles: ["OWNER"], grants: [], now, published: false, lifecycleState: "ACTIVE_MEMORIAL" })).toBe("unpublished");
  });
});

describe("turn rate (T3-10)", () => {
  /** Named mock: an in-memory turn window. The production store counts the turns table. */
  class MockTurnWindow implements TurnWindowStore {
    readonly hits: number[] = [];
    async countSince(_key: { viewerId: string; subjectId: string }, sinceMs: number): Promise<number> {
      return this.hits.filter((at) => at >= sinceMs).length;
    }
  }

  const key = { viewerId: "00000000-0000-4000-8000-0000000000c1", subjectId: "00000000-0000-4000-8000-0000000000c2" };

  it("admits ten turns a minute and refuses the eleventh with a stable code", async () => {
    const store = new MockTurnWindow();
    const base = Date.parse("2026-06-01T00:00:00.000Z");
    for (let i = 0; i < 10; i += 1) {
      await enforceTurnRate(store, key, 10, base + i * 1000);
      store.hits.push(base + i * 1000);
    }
    const refused = await enforceTurnRate(store, key, 10, base + 10_000).catch((err: unknown) => err);
    expect(refused).toBeInstanceOf(ServiceError);
    expect((refused as ServiceError).message).toBe("rate_limited");
  });

  it("admits again once the earlier turns are more than a minute old", async () => {
    const store = new MockTurnWindow();
    const base = Date.parse("2026-06-01T00:00:00.000Z");
    store.hits.push(...Array.from({ length: 10 }, (_, i) => base + i));
    await expect(enforceTurnRate(store, key, 10, base + 61_000)).resolves.toBeUndefined();
  });
});

describe("audio types (T3-30)", () => {
  it("refuses ogg as a type, since no reader measures it", () => {
    const bytes = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 0, 0, 0]);
    expect(inspectTalkAudio(bytes, "audio/ogg")).toEqual({ ok: false, code: "audio_type" });
  });
});
