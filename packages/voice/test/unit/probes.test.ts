import { describe, expect, it } from "vitest";
import { EN_EXTRA_PROBES, ROUND_TRIP_PROBES, VI_TONE_CARRIER_PROBES, toneCoverage } from "../../src/metrics/probes";

describe("approval probes", () => {
  it("adds four English lines to the round-trip list", () => {
    expect(EN_EXTRA_PROBES).toHaveLength(4);
    for (const line of EN_EXTRA_PROBES) {
      expect(ROUND_TRIP_PROBES.en).toContain(line);
    }
    expect(ROUND_TRIP_PROBES.en).toHaveLength(10);
  });

  it("adds seven Vietnamese tone carriers and covers every tone", () => {
    expect(VI_TONE_CARRIER_PROBES).toHaveLength(7);
    for (const line of VI_TONE_CARRIER_PROBES) {
      expect(ROUND_TRIP_PROBES.vi).toContain(line);
    }
    expect(ROUND_TRIP_PROBES.vi).toHaveLength(13);
    const cov = toneCoverage(VI_TONE_CARRIER_PROBES);
    for (const count of Object.values(cov)) {
      expect(count).toBeGreaterThan(0);
    }
  });
});
