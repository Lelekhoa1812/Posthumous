import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { abstainEnvelope } from "../../src/envelope";
import { packCommitted, readCommitted } from "../../src/turn";
import { SNAP, TURN } from "./pack";

describe("committed replay", () => {
  it("restores the suggested questions and keeps route data off the client record", () => {
    const envelope = abstainEnvelope({ turnId: TURN, snapshotId: SNAP, policyEpoch: 1, locale: "en" });
    const suggestions = [{ text: "What happened in 1979?", unitId: "arrival" }];
    const stored = packCommitted(envelope, suggestions);
    expect(stored).toEqual({ envelope, suggestions });
    expect(readCommitted(stored)?.suggestions).toEqual(suggestions);
    expect(readCommitted(envelope)?.suggestions).toEqual([]);
    expect(readCommitted(envelope)?.envelope.outcome).toBe("ABSTAIN");
    const packed = JSON.stringify(stored);
    expect(packed).not.toContain("stageTimings");
    expect(packed).not.toContain("modelId");
    const source = readFileSync(new URL("../../src/turn.ts", import.meta.url), "utf8");
    const tells = [...source.matchAll(/tell\(\{[^}]*\}/g)].map((match) => match[0]);
    expect(tells.length).toBeGreaterThan(0);
    for (const call of tells) {
      expect(call).not.toMatch(/timing|model|reason/i);
    }
  });
});
