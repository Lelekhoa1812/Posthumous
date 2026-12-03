import { describe, expect, it } from "vitest";
import { LatencyLog, MAX_TURNS } from "../../src/lib/talk/latency";

function clock(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe("talk latency log", () => {
  it("follows a spoken turn from speech end to first audio and reports stage deltas", () => {
    const c = clock();
    const log = new LatencyLog(c.now);
    log.speechEnded();
    c.advance(400);
    log.transcribed();
    c.advance(10);
    log.sent("r1");
    c.advance(90);
    log.mark("r1", "accepted");
    c.advance(1500);
    log.mark("r1", "answer");
    c.advance(600);
    log.mark("r1", "firstAudio");
    const summary = log.summary();
    expect(summary.turns).toBe(1);
    expect(summary.stages["speechEnd->transcribed"]).toEqual({ n: 1, p50: 400, p95: 400 });
    expect(summary.stages["answer->firstAudio"]).toEqual({ n: 1, p50: 600, p95: 600 });
    expect(summary.voiceToVoice).toEqual({ n: 1, p50: 2600, p95: 2600 });
  });

  it("starts a typed turn at sent and keeps the first mark of each stage", () => {
    const c = clock();
    const log = new LatencyLog(c.now);
    log.sent("typed");
    c.advance(50);
    log.mark("typed", "accepted");
    c.advance(50);
    log.mark("typed", "accepted");
    expect(log.records()[0]?.marks).toEqual({ sent: 0, accepted: 50 });
    expect(log.summary().voiceToVoice).toBeNull();
  });

  it("dates speech end back to the last voiced frame", () => {
    const c = clock(5000);
    const log = new LatencyLog(c.now);
    log.speechEnded(1500);
    log.sent("r");
    expect(log.records()[0]?.marks.speechEnd).toBe(3500);
  });

  it("ignores marks for unknown turns and keeps only the last MAX_TURNS", () => {
    const c = clock();
    const log = new LatencyLog(c.now);
    log.mark("missing", "answer");
    for (let i = 0; i < MAX_TURNS + 5; i += 1) log.sent(`r${i}`);
    expect(log.records()).toHaveLength(MAX_TURNS);
    expect(log.records()[0]?.requestId).toBe("r5");
  });
});
