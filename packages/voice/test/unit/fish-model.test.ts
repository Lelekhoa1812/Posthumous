import { describe, expect, it } from "vitest";
import { chooseFishModel, medianMs, resolveFishModel, type FishModelCandidate } from "../../src/fish-model";
import { FISH_DEFAULT_MEMORIAL_MODEL, FISH_FREE_MEMORIAL_MODEL, assertMemorialFishModel, fishLatencyFor, memorialFishModels } from "../../src/providers/fish";

const PAID = { FISH_AUDIO_ALLOW_PAID: "1" };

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

  it("falls back to the free default when no model was measured", () => {
    expect(FISH_DEFAULT_MEMORIAL_MODEL).toBe("s3-pro-free");
    expect(chooseFishModel([])).toBe(FISH_DEFAULT_MEMORIAL_MODEL);
    expect(chooseFishModel([pass("s2.1-pro", null), pass("s3-pro", null)])).toBe(FISH_DEFAULT_MEMORIAL_MODEL);
    const unmeasured: FishModelCandidate = { model: "s3-pro", medianTotalMs: null, likenessPass: false, roundTripPass: false };
    expect(chooseFishModel([unmeasured])).toBe(FISH_DEFAULT_MEMORIAL_MODEL);
  });

  it("breaks an exact speed tie in favour of the default", () => {
    expect(chooseFishModel([pass("s3-pro", 700), pass("s3-pro-free", 700)])).toBe("s3-pro-free");
    expect(chooseFishModel([pass("s3-pro-free", 700), pass("s2.1-pro", 700)])).toBe("s3-pro-free");
  });

  it("ignores candidates for models that are not memorial models, or not allowed", () => {
    expect(chooseFishModel([pass("s2.1-pro-free", 10), pass("s3-pro", 686)])).toBe("s3-pro");
    expect(chooseFishModel([pass("s2.1-pro-free", 10)])).toBe(FISH_DEFAULT_MEMORIAL_MODEL);
    expect(chooseFishModel([pass("s3-pro", 300), pass("s3-pro-free", 900)], memorialFishModels({}))).toBe("s3-pro-free");
    expect(chooseFishModel([pass("s3-pro", 300), pass("s3-pro-free", 900)], memorialFishModels(PAID))).toBe("s3-pro");
  });

  it("uses s2.1-pro for a single eligible s2.1-pro candidate", () => {
    expect(chooseFishModel([pass("s2.1-pro", 1655)])).toBe("s2.1-pro");
  });
});

describe("resolveFishModel and medianMs", () => {
  it("falls back to the free default for a replica with no recorded model, or a paid one while paid use is off", () => {
    expect(resolveFishModel(null)).toBe(FISH_DEFAULT_MEMORIAL_MODEL);
    expect(resolveFishModel(undefined)).toBe(FISH_DEFAULT_MEMORIAL_MODEL);
    expect(resolveFishModel("s3-pro")).toBe(FISH_DEFAULT_MEMORIAL_MODEL);
    expect(resolveFishModel("s3-pro", true)).toBe("s3-pro");
    expect(resolveFishModel("s3-pro-free")).toBe("s3-pro-free");
  });

  it("takes the median of measured times and ignores non-finite values", () => {
    expect(medianMs([])).toBeNull();
    expect(medianMs([5, 1, 3])).toBe(3);
    expect(medianMs([4, 1, 3, 2])).toBe(2.5);
    expect(medianMs([Number.NaN, 7])).toBe(7);
  });
});

describe("memorial model enforcement", () => {
  it("admits the free model always and the paid models only when paid use is on; refuses the old free bench model", () => {
    expect(() => assertMemorialFishModel(FISH_FREE_MEMORIAL_MODEL, {})).not.toThrow();
    expect(() => assertMemorialFishModel("s2.1-pro", {})).toThrow(/paid fish models are off/);
    expect(() => assertMemorialFishModel(" s3-pro ", {})).toThrow();
    expect(() => assertMemorialFishModel("s2.1-pro", PAID)).not.toThrow();
    expect(() => assertMemorialFishModel(" s3-pro ", PAID)).not.toThrow();
    expect(() => assertMemorialFishModel("s2.1-pro-free", PAID)).toThrow();
    expect(() => assertMemorialFishModel("s9-pro", PAID)).toThrow();
  });

  it("asks the free model for balanced latency, since low is not available on it", () => {
    expect(fishLatencyFor("s3-pro-free")).toBe("balanced");
    expect(fishLatencyFor("s3-pro")).toBe("low");
  });
});
