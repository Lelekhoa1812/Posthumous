import { describe, expect, it } from "vitest";
import {
  BARGE_IN_MS,
  HESITANT_END_MS,
  MAX_UTTERANCE_MS,
  SILENCE_END_MS,
  createEndpointer,
  type EndpointOutput,
  type Endpointer,
} from "../../src/lib/talk/endpoint";

const STEP = 32;
const VOICED = 0.95;
const SILENT = 0.05;
const HESITANT = 0.45;

/** Feeds consecutive frames for each [durationMs, prob] segment, starting at `from`. Returns outputs and the next time. */
function feed(ep: Endpointer, from: number, segments: [number, number][], step = STEP) {
  const out: EndpointOutput[] = [];
  let t = from;
  for (const [ms, prob] of segments) {
    const end = t + ms;
    while (t < end) {
      out.push(...ep.push({ type: "frame", tMs: t, speechProb: prob }));
      t += step;
    }
  }
  return { out, next: t };
}

function kinds(out: EndpointOutput[]) {
  return out.map((o) => o.type);
}

describe("endpoint: turn start", () => {
  it("does not start a turn before 120 ms of voiced frames, and starts at the first voiced frame", () => {
    const ep = createEndpointer();
    const early = feed(ep, 0, [[96, VOICED]]);
    expect(early.out).toEqual([]);
    expect(ep.current).toBe("idle");

    const onset = feed(ep, early.next, [[64, VOICED]]);
    expect(kinds(onset.out)).toEqual(["speechStart"]);
    expect(onset.out[0]).toMatchObject({ type: "speechStart", startMs: 0 });
    expect(ep.current).toBe("speaking");
  });

  it("restarts the onset run when a hesitant frame breaks it", () => {
    const ep = createEndpointer();
    const { out } = feed(ep, 0, [[96, VOICED], [32, HESITANT], [96, VOICED]]);
    expect(out).toEqual([]);
    expect(ep.current).toBe("idle");
  });

  it("ignores a cough: a single loud frame", () => {
    const ep = createEndpointer();
    const { out } = feed(ep, 0, [[32, 0.97], [1000, SILENT]]);
    expect(out).toEqual([]);
    expect(ep.current).toBe("idle");
  });

  it("ignores a two-frame blip such as \"mm\"", () => {
    const ep = createEndpointer();
    const { out } = feed(ep, 0, [[64, 0.9], [1000, SILENT]]);
    expect(out).toEqual([]);
    expect(ep.current).toBe("idle");
  });
});

describe("endpoint: end of turn", () => {
  it("does not end on a 1 s silent pause inside a long utterance (default window is SILENCE_END_MS)", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[3000, VOICED]]);
    const pause = feed(ep, speech.next, [[1000, SILENT]]);
    expect(pause.out).toEqual([]);
    expect(ep.current).toBe("trailing-silence");
  });

  it("ends after the default silence window on a long utterance", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[3000, VOICED]]);
    const lastVoiced = speech.next - STEP;
    const silence = feed(ep, speech.next, [[SILENCE_END_MS + 300, SILENT]]);
    const ended = silence.out.filter((o) => o.type === "turnEnded");
    expect(ended).toHaveLength(1);
    const end = ended[0]!;
    if (end.type !== "turnEnded") throw new Error("expected turnEnded");
    expect(end.endMs).toBe(lastVoiced);
    expect(end.reason).toBe("silence");
    expect(end.tMs - lastVoiced).toBeGreaterThanOrEqual(SILENCE_END_MS);
    expect(end.tMs - lastVoiced).toBeLessThan(SILENCE_END_MS + STEP);
    expect(end.startMs).toBe(0);
    // Silence keeps arriving after the end, so the machine has moved on to idle.
    expect(ep.current).toBe("idle");
  });

  it("reports ended on the frame that closes the turn", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[3000, VOICED]]);
    const quiet = feed(ep, speech.next, [[SILENCE_END_MS, SILENT]]);
    expect(quiet.out.filter((o) => o.type === "turnEnded")).toHaveLength(1);
    expect(ep.current).toBe("ended");
  });

  it("stretches a short yes to the hesitant window", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[320, VOICED]]);
    const lastVoiced = speech.next - STEP;
    // Silence past the default window but inside the stretched one.
    const quiet = feed(ep, speech.next, [[SILENCE_END_MS + 500, SILENT]]);
    expect(quiet.out.filter((o) => o.type === "turnEnded")).toEqual([]);

    const tail = feed(ep, quiet.next, [[HESITANT_END_MS - SILENCE_END_MS, SILENT]]);
    const ended = tail.out.find((o) => o.type === "turnEnded");
    expect(ended).toBeDefined();
    if (!ended || ended.type !== "turnEnded") throw new Error("expected turnEnded");
    expect(ended.tMs - lastVoiced).toBeGreaterThanOrEqual(HESITANT_END_MS);
    expect(ended.tMs - lastVoiced).toBeLessThan(HESITANT_END_MS + STEP);
    expect(ended.speechMs).toBe(lastVoiced);
  });

  it("keeps a reminiscing pause inside one turn when the speaker hesitated", () => {
    const ep = createEndpointer();
    const first = feed(ep, 0, [[3000, VOICED]]);
    // Two seconds of hesitant frames: longer than the default window, inside the hesitant one.
    const hesitate = feed(ep, first.next, [[2000, HESITANT]]);
    expect(hesitate.out).toEqual([]);
    const resumed = feed(ep, hesitate.next, [[1000, VOICED]]);
    expect(resumed.out).toEqual([]);
    expect(ep.current).toBe("speaking");

    const done = feed(ep, resumed.next, [[HESITANT_END_MS + 200, SILENT]]);
    const ends = [...done.out].filter((o) => o.type === "turnEnded");
    expect(ends).toHaveLength(1);
    expect(ends[0]).toMatchObject({ type: "turnEnded", startMs: 0, reason: "silence" });
  });

  it("does not stretch for a single transition frame that drops through the hesitant band", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[3000, VOICED]]);
    const lastVoiced = speech.next - STEP;
    const decay = feed(ep, speech.next, [[32, HESITANT]]);
    expect(decay.out).toEqual([]);
    const quiet = feed(ep, decay.next, [[SILENCE_END_MS + 200, SILENT]]);
    const ended = quiet.out.find((o) => o.type === "turnEnded");
    expect(ended).toBeDefined();
    if (!ended || ended.type !== "turnEnded") throw new Error("expected turnEnded");
    expect(ended.tMs - lastVoiced).toBeLessThan(HESITANT_END_MS);
  });

  it("ends a turn at the 60 s cap, matching the server limit", () => {
    const ep = createEndpointer();
    const { out } = feed(ep, 0, [[MAX_UTTERANCE_MS + 2000, VOICED]]);
    expect(out.filter((o) => o.type === "turnEnded")).toHaveLength(1);
    const ended = out.filter((o) => o.type === "turnEnded");
    expect(ended).toHaveLength(1);
    const end = ended[0]!;
    if (end.type !== "turnEnded") throw new Error("expected turnEnded");
    expect(end.reason).toBe("max_length");
    expect(end.startMs).toBe(0);
    expect(end.tMs).toBe(MAX_UTTERANCE_MS);
    expect(end.speechMs).toBe(MAX_UTTERANCE_MS);
  });

  it("does not cut speech just under the cap", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[MAX_UTTERANCE_MS - 1000, VOICED]]);
    const quiet = feed(ep, speech.next, [[1500, SILENT]]);
    const ended = quiet.out.filter((o) => o.type === "turnEnded");
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ reason: "silence" });
  });

  it("starts a new turn after the last one ended", () => {
    const ep = createEndpointer();
    const first = feed(ep, 0, [[2000, VOICED], [1600, SILENT]]);
    expect(kinds(first.out)).toEqual(["speechStart", "turnEnded"]);
    const second = feed(ep, first.next, [[800, VOICED]]);
    expect(kinds(second.out)).toEqual(["speechStart"]);
    expect(second.out[0]).toMatchObject({ startMs: first.next });
  });
});

describe("endpoint: agent speaking and barge-in", () => {
  it("ignores a backchannel while the agent speaks and does not stop it", () => {
    const ep = createEndpointer();
    ep.push({ type: "agentSpeakingStart", tMs: 0, positionMs: 0 });
    const { out } = feed(ep, 0, [[200, VOICED], [1000, SILENT]]);
    expect(out).toEqual([]);
    expect(ep.current).toBe("idle");
  });

  it("emits bargeIn once user speech reaches 300 ms during agent speech, with the agent position", () => {
    const ep = createEndpointer();
    ep.push({ type: "agentSpeakingStart", tMs: 0, positionMs: 4000 });
    const quiet = feed(ep, 0, [[1000, SILENT]]);
    expect(quiet.out).toEqual([]);
    const speechStart = quiet.next;
    const speech = feed(ep, speechStart, [[600, VOICED]]);
    const barge = speech.out.find((o) => o.type === "bargeIn");
    expect(barge).toBeDefined();
    if (!barge || barge.type !== "bargeIn") throw new Error("expected bargeIn");
    expect(barge.tMs).toBeGreaterThanOrEqual(speechStart + BARGE_IN_MS);
    expect(barge.tMs).toBeLessThan(speechStart + BARGE_IN_MS + STEP);
    expect(barge.startMs).toBe(speechStart);
    expect(barge.agentPositionMs).toBe(4000 + barge.tMs);
    expect(kinds(speech.out)).toEqual(["bargeIn", "speechStart"]);
    expect(ep.current).toBe("speaking");
  });

  it("does not emit a second bargeIn in the same user turn", () => {
    const ep = createEndpointer();
    ep.push({ type: "agentSpeakingStart", tMs: 0 });
    const speech = feed(ep, 0, [[1000, VOICED], [200, SILENT], [600, VOICED]]);
    expect(speech.out.filter((o) => o.type === "bargeIn")).toHaveLength(1);
  });

  it("treats a normal onset as speech again once the agent stops", () => {
    const ep = createEndpointer();
    ep.push({ type: "agentSpeakingStart", tMs: 0 });
    ep.push({ type: "agentSpeakingStop", tMs: 500 });
    const { out } = feed(ep, 500, [[200, VOICED]]);
    expect(kinds(out)).toEqual(["speechStart"]);
  });

  it("does not emit bargeIn when the agent is silent", () => {
    const ep = createEndpointer();
    const { out } = feed(ep, 0, [[400, VOICED]]);
    expect(kinds(out)).toEqual(["speechStart"]);
  });
});
