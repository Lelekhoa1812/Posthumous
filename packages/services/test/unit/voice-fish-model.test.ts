import { describe, expect, it } from "vitest";
import type { CleanCut, FishModelCandidate, VoiceRef } from "@posthumous/voice";
import { selectFishModelForCut, selectFishModelWithProbes, type FishModelProbeInput, type FishModelProbeRunner } from "../../src/voice";

const REF: VoiceRef = { provider: "fish_audio", keyFp: "abcdef123456", voiceId: "voice-1" } as VoiceRef;
const REFERENCE = {
  referenceAudio: [new Uint8Array([1])],
  heldOutAudio: [new Uint8Array([2])],
  bandLimited: false,
  heldOutShort: false,
};

type Script = Partial<Omit<FishModelCandidate, "model">> | "throws";

/**
 * TEST DOUBLE, named so no reader mistakes it for production. It answers each model's probe from a fixed script and
 * records every call. It never reaches Fish, so these tests make no paid call.
 */
function scriptedFishProbeTestDouble(scripts: Record<string, Script>) {
  const calls: FishModelProbeInput[] = [];
  const run: FishModelProbeRunner = async (input) => {
    calls.push(input);
    const script = scripts[input.model] ?? {};
    if (script === "throws") throw new Error("scripted probe failure");
    return { model: input.model, medianTotalMs: null, likenessPass: false, roundTripPass: false, ...script };
  };
  return { run, calls };
}

/** Paid models are probed only when the operator opts in (FISH_AUDIO_ALLOW_PAID=1). Most cases below compare them. */
const input = { replicaId: "replica-1", ref: REF, languages: ["en", "vi"] as const, reference: REFERENCE, env: { FISH_AUDIO_ALLOW_PAID: "1" } };
const freeOnly = { replicaId: "replica-1", ref: REF, languages: ["en", "vi"] as const, reference: REFERENCE, env: {} };

describe("selectFishModelWithProbes (test double, no paid calls)", () => {
  it("probes only the free model while paid use is off, and keeps it when it passes", async () => {
    const double = scriptedFishProbeTestDouble({ "s3-pro-free": { medianTotalMs: 1200, likenessPass: true, roundTripPass: true } });
    const out = await selectFishModelWithProbes(freeOnly, double.run);
    expect(double.calls.map((c) => c.model)).toEqual(["s3-pro-free"]);
    expect(out.model).toBe("s3-pro-free");
  });

  it("probes every memorial model once each, in order, with the same reference and lines, when paid use is on", async () => {
    const double = scriptedFishProbeTestDouble({});
    await selectFishModelWithProbes(input, double.run);
    expect(double.calls.map((c) => c.model)).toEqual(["s3-pro-free", "s2.1-pro", "s3-pro"]);
    for (const call of double.calls) {
      expect(call.replicaId).toBe("replica-1");
      expect(call.ref).toBe(REF);
      expect(call.languages).toEqual(["en", "vi"]);
      expect(call.reference).toBe(REFERENCE);
    }
  });

  it("keeps s3-pro when both pass and s3-pro is faster", async () => {
    const double = scriptedFishProbeTestDouble({
      "s2.1-pro": { medianTotalMs: 1655, likenessPass: true, roundTripPass: true },
      "s3-pro": { medianTotalMs: 686, likenessPass: true, roundTripPass: true },
    });
    const out = await selectFishModelWithProbes(input, double.run);
    expect(out.model).toBe("s3-pro");
    expect(out.candidates.map((c) => c.model)).toEqual(["s3-pro-free", "s2.1-pro", "s3-pro"]);
  });

  it("falls back to s2.1-pro when s3-pro fails likeness, however fast it is", async () => {
    const double = scriptedFishProbeTestDouble({
      "s2.1-pro": { medianTotalMs: 1655, likenessPass: true, roundTripPass: true },
      "s3-pro": { medianTotalMs: 686, likenessPass: false, roundTripPass: true },
    });
    expect((await selectFishModelWithProbes(input, double.run)).model).toBe("s2.1-pro");
  });

  it("falls back to the free default when no model was measured", async () => {
    const double = scriptedFishProbeTestDouble({});
    expect((await selectFishModelWithProbes(input, double.run)).model).toBe("s3-pro-free");
  });

  it("treats a probe that throws as unmeasured, so s3-pro is not chosen on its failure", async () => {
    const double = scriptedFishProbeTestDouble({
      "s2.1-pro": { medianTotalMs: 1655, likenessPass: true, roundTripPass: true },
      "s3-pro": "throws",
    });
    const out = await selectFishModelWithProbes(input, double.run);
    expect(out.model).toBe("s2.1-pro");
    expect(out.candidates[2]).toEqual({ model: "s3-pro", medianTotalMs: null, likenessPass: false, roundTripPass: false });
  });

  it("never chooses s3-pro when it failed the round trip, even if faster and likeness-clean", async () => {
    const double = scriptedFishProbeTestDouble({
      "s2.1-pro": { medianTotalMs: 1655, likenessPass: true, roundTripPass: true },
      "s3-pro": { medianTotalMs: 300, likenessPass: true, roundTripPass: false },
    });
    expect((await selectFishModelWithProbes(input, double.run)).model).toBe("s2.1-pro");
  });

  it("keeps s2.1-pro on an exact speed tie", async () => {
    const double = scriptedFishProbeTestDouble({
      "s2.1-pro": { medianTotalMs: 900, likenessPass: true, roundTripPass: true },
      "s3-pro": { medianTotalMs: 900, likenessPass: true, roundTripPass: true },
    });
    expect((await selectFishModelWithProbes(input, double.run)).model).toBe("s2.1-pro");
  });
});

describe("selectFishModelForCut: the rebuilt cut must be the one the replica was built with (ADR 0011)", () => {
  const cut = {
    sha256: "a".repeat(64),
    samples: new Float32Array(24_000),
    sampleRate: 24_000,
    heldOut: [{ samples: new Float32Array(24_000), sampleRate: 24_000 }],
    heldOutMs: 1_000,
    bandLimited: false,
  } as unknown as CleanCut;
  const base = { replicaId: "replica-1", ref: REF, languages: ["en"] as const, env: {} };

  it("probes nothing and chooses nothing when the hash differs or no cut can be rebuilt", async () => {
    const double = scriptedFishProbeTestDouble({});
    expect(await selectFishModelForCut({ ...base, cut, expectedSha: "b".repeat(64) }, double.run)).toBeNull();
    expect(await selectFishModelForCut({ ...base, cut: null, expectedSha: "a".repeat(64) }, double.run)).toBeNull();
    expect(double.calls).toHaveLength(0);
  });

  it("probes with the rebuilt audio when the hash matches", async () => {
    const double = scriptedFishProbeTestDouble({});
    const out = await selectFishModelForCut({ ...base, cut, expectedSha: "a".repeat(64) }, double.run);
    expect(out?.model).toBe("s3-pro-free");
    expect(double.calls).toHaveLength(1);
    expect(double.calls[0]!.reference.heldOutAudio).toHaveLength(1);
  });
});
