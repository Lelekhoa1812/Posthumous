import { describe, expect, it } from "vitest";
import { warmReply, warmReplyText, warmVariantTexts, WARM_LABEL, type WarmKind } from "../../src/warm";

const KINDS: WarmKind[] = ["greeting", "missing", "thanks", "farewell"];
const RELATIONS = ["child", "grandchild", "sibling", "spouse", "friend", "unknown"] as const;

describe("warm replies are persona style only (item 6, ST-1)", () => {
  it("is labelled PERSONA_STYLE, a STYLE_ONLY utterance with no claims or evidence", () => {
    const reply = warmReply({ kind: "greeting", locale: "en", seed: "turn-1", viewerRelation: null });
    expect(reply.label).toBe(WARM_LABEL);
    expect(WARM_LABEL).toBe("PERSONA_STYLE");
    expect(reply.kind).toBe("STYLE_ONLY");
    expect(reply.claimIds).toEqual([]);
    expect(reply.evidence).toEqual([]);
  });

  it("never adds a digit, a date, or a number to any warm variant", () => {
    for (const line of warmVariantTexts()) {
      expect(line, line).not.toMatch(/\d/);
    }
    for (const kind of KINDS) {
      for (const locale of ["en", "vi"] as const) {
        for (const relation of RELATIONS) {
          const text = warmReplyText({ kind, locale, seed: "s-42", viewerRelation: relation === "unknown" ? null : relation });
          expect(text, text).not.toMatch(/\d/);
        }
      }
    }
  });

  it("uses no proper names: only the first word and the pronoun I are capitalised", () => {
    for (const line of warmVariantTexts()) {
      const words = line.split(/\s+/).slice(1);
      for (const word of words) {
        const bare = word.replace(/[^\p{L}]/gu, "");
        if (!bare) continue;
        if (bare === "I") continue;
        expect(bare[0] === bare[0]!.toUpperCase() && bare[0] !== bare[0]!.toLowerCase(), line).toBe(false);
      }
    }
  });

  it("is deterministic for the same seed and varies across seeds", () => {
    const a = warmReplyText({ kind: "thanks", locale: "en", seed: "turn-A", viewerRelation: "child" });
    const b = warmReplyText({ kind: "thanks", locale: "en", seed: "turn-A", viewerRelation: "child" });
    expect(a).toBe(b);
    const seen = new Set(Array.from({ length: 40 }, (_, i) => warmReplyText({ kind: "thanks", locale: "en", seed: `t-${i}`, viewerRelation: null })));
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe("warm replies use the right address for the listener (P3-1, P3-2)", () => {
  it("addresses a child with con in English and con ơi in Vietnamese", () => {
    expect(warmReplyText({ kind: "greeting", locale: "en", seed: "x", viewerRelation: "child" })).toMatch(/^Love, /);
    expect(warmReplyText({ kind: "greeting", locale: "vi", seed: "x", viewerRelation: "child" })).toMatch(/^Con ơi, /);
  });

  it("addresses a grandchild with cháu in Vietnamese, never con", () => {
    expect(warmReplyText({ kind: "farewell", locale: "vi", seed: "x", viewerRelation: "grandchild" })).toMatch(/^Cháu ơi, /);
    expect(warmReplyText({ kind: "farewell", locale: "vi", seed: "x", viewerRelation: "grandchild" })).not.toMatch(/^Con /);
  });

  it("uses a neutral English address for a sibling and no Vietnamese kin word", () => {
    expect(warmReplyText({ kind: "greeting", locale: "en", seed: "x", viewerRelation: "sibling" })).toMatch(/^Dear, /);
    const vi = warmReplyText({ kind: "greeting", locale: "vi", seed: "x", viewerRelation: "sibling" });
    expect(vi).not.toMatch(/^(Chị|Anh|Em) /);
    expect(vi).not.toMatch(/ơi,/);
  });

  it("uses no kin word for a spouse or friend in Vietnamese", () => {
    for (const relation of ["spouse", "friend"]) {
      const vi = warmReplyText({ kind: "thanks", locale: "vi", seed: "x", viewerRelation: relation });
      expect(vi).not.toMatch(/ơi,/);
      expect(vi).not.toMatch(/^(Chồng|Vợ|Bạn|Anh|Chị|Em)/);
    }
    expect(warmReplyText({ kind: "thanks", locale: "en", seed: "x", viewerRelation: "spouse" })).toMatch(/^Love, /);
    expect(warmReplyText({ kind: "thanks", locale: "en", seed: "x", viewerRelation: "friend" })).toMatch(/^Dear, /);
  });

  it("gives no address when the relation is unknown", () => {
    for (const kind of KINDS) {
      for (const locale of ["en", "vi"] as const) {
        const text = warmReplyText({ kind, locale, seed: "x", viewerRelation: null });
        expect(text, text).not.toMatch(/^(Love|Dear|Con|Cháu|Mẹ|Ba) /);
        expect(text, text).not.toMatch(/ơi,/);
      }
    }
  });
});
