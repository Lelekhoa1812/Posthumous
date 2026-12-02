import { describe, expect, it } from "vitest";
import { chooseFishModel, medianMs, resolveFishModel, type FishModelCandidate } from "../../src/fish-model";
import { FISH_PAID_MODEL, assertMemorialFishModel } from "../../src/providers/fish";

const pass = (model: string, medianTotalMs: number | null): FishModelCandidate => ({
  model,
  medianTotalMs,
  likenessPass: true,
  roundTripPass: true,
});

describe("chooseFishModel", () => {
  it("picks the faster model when both pass likeness and the round trip", () => {
    expect(chooseFishModel([pass("s2.1-pro", 1655), pass("s3-pro", 686)])).toBe("s3-pro");
    expect(chooseFishModel([pass("s3-pro", 686), pass("s2.1-pro", 1655)])).toBe("s3-pro");
  });

  it("keeps s2.1-pro when s3-pro is faster but fails likeness", () => {
    const s3Fails: FishModelCandidate = { model: "s3-pro", medianTotalMs: 686, likenessPass: false, roundTripPass: true };
    expect(chooseFishModel([pass("s2.1-pro", 1655), s3Fails])).toBe("s2.1-pro");
  });

  it("never chooses a model that failed the round trip, even when it is faster", () => {
    const s3BadRoundTrip: FishModelCandidate = { model: "s3-pro", medianTotalMs: 300, likenessPass: true, roundTripPass: false };
    expect(chooseFishModel([pass("s2.1-pro", 1655), s3BadRoundTrip])).toBe("s2.1-pro");
    const s2BadRoundTrip: FishModelCandidate = { model: "s2.1-pro", medianTotalMs: 100, likenessPass: true, roundTripPass: false };
    expect(chooseFishModel([s2BadRoundTrip, pass("s3-pro", 686)])).toBe("s3-pro");
  });

  it("falls back to s2.1-pro when neither model was measured", () => {
    expect(chooseFishModel([])).toBe(FISH_PAID_MODEL);
    expect(chooseFishModel([pass("s2.1-pro", null), pass("s3-pro", null)])).toBe(FISH_PAID_MODEL);
    const unmeasured: FishModelCandidate = { model: "s3-pro", medianTotalMs: null, likenessPass: false, roundTripPass: false };
    expect(chooseFishModel([unmeasured])).toBe(FISH_PAID_MODEL);
  });

  it("breaks an exact speed tie in favour of the paid default", () => {
    expect(chooseFishModel([pass("s3-pro", 700), pass("s2.1-pro", 700)])).toBe("s2.1-pro");
    expect(chooseFishModel([pass("s2.1-pro", 700), pass("s3-pro", 700)])).toBe("s2.1-pro");
  });

  it("ignores candidates for models that are not memorial models", () => {
    expect(chooseFishModel([pass("s2.1-pro-free", 10), pass("s3-pro", 686)])).toBe("s3-pro");
    expect(chooseFishModel([pass("s2.1-pro-free", 10)])).toBe(FISH_PAID_MODEL);
  });

  it("uses s2.1-pro for a single eligible s2.1-pro candidate", () => {
    expect(chooseFishModel([pass("s2.1-pro", 1655)])).toBe("s2.1-pro");
  });
});

describe("resolveFishModel and medianMs", () => {
  it("falls back to the paid default for a replica with no recorded model", () => {
    expect(resolveFishModel(null)).toBe(FISH_PAID_MODEL);
    expect(resolveFishModel(undefined)).toBe(FISH_PAID_MODEL);
    expect(resolveFishModel("s3-pro")).toBe("s3-pro");
  });

  it("takes the median of measured times and ignores non-finite values", () => {
    expect(medianMs([])).toBeNull();
    expect(medianMs([5, 1, 3])).toBe(3);
    expect(medianMs([4, 1, 3, 2])).toBe(2.5);
    expect(medianMs([Number.NaN, 7])).toBe(7);
  });
});

describe("memorial model enforcement", () => {
  it("admits s2.1-pro and s3-pro, and refuses the free bench model", () => {
    expect(() => assertMemorialFishModel("s2.1-pro")).not.toThrow();
    expect(() => assertMemorialFishModel(" s3-pro ")).not.toThrow();
    expect(() => assertMemorialFishModel("s2.1-pro-free")).toThrow();
    expect(() => assertMemorialFishModel("s9-pro")).toThrow();
  });
});
