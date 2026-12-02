import { describe, expect, it } from "vitest";
import type { FishModelCandidate, VoiceRef } from "@posthumous/voice";
import { selectFishModelWithProbes, type FishModelProbeInput, type FishModelProbeRunner } from "../../src/voice";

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

const input = { replicaId: "replica-1", ref: REF, languages: ["en", "vi"] as const, reference: REFERENCE };

describe("selectFishModelWithProbes (test double, no paid calls)", () => {
  it("probes both models once each, in order, with the same reference and lines", async () => {
    const double = scriptedFishProbeTestDouble({});
    await selectFishModelWithProbes(input, double.run);
    expect(double.calls.map((c) => c.model)).toEqual(["s2.1-pro", "s3-pro"]);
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
    expect(out.candidates.map((c) => c.model)).toEqual(["s2.1-pro", "s3-pro"]);
  });

  it("falls back to s2.1-pro when s3-pro fails likeness, however fast it is", async () => {
    const double = scriptedFishProbeTestDouble({
      "s2.1-pro": { medianTotalMs: 1655, likenessPass: true, roundTripPass: true },
      "s3-pro": { medianTotalMs: 686, likenessPass: false, roundTripPass: true },
    });
    expect((await selectFishModelWithProbes(input, double.run)).model).toBe("s2.1-pro");
  });

  it("falls back to s2.1-pro when neither model was measured", async () => {
    const double = scriptedFishProbeTestDouble({});
    expect((await selectFishModelWithProbes(input, double.run)).model).toBe("s2.1-pro");
  });

  it("treats a probe that throws as unmeasured, so s3-pro is not chosen on its failure", async () => {
    const double = scriptedFishProbeTestDouble({
      "s2.1-pro": { medianTotalMs: 1655, likenessPass: true, roundTripPass: true },
      "s3-pro": "throws",
    });
    const out = await selectFishModelWithProbes(input, double.run);
    expect(out.model).toBe("s2.1-pro");
    expect(out.candidates[1]).toEqual({ model: "s3-pro", medianTotalMs: null, likenessPass: false, roundTripPass: false });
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
