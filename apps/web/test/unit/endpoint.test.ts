import { describe, expect, it } from "vitest";
import {
  BACKCHANNEL_END_MS,
  BARGE_IN_CONVERGED_GRACE_MS,
  BARGE_IN_DUCK_MS,
  BARGE_IN_GAP_FRAMES,
  BARGE_IN_GRACE_MS,
  BARGE_IN_MS,
  BARGE_IN_RMS_FLOOR,
  CANDIDATE_MS,
  HESITANT_END_MS,
  INCOMPLETE_END_MS,
  INCOMPLETE_REEVAL_MS,
  LEXICAL_THRESHOLD_COMPLETE,
  LEXICAL_THRESHOLD_HESITANT,
  LEXICAL_THRESHOLD_NEUTRAL,
  MAX_UTTERANCE_MS,
  NOISE_FLOOR_MAX_RMS,
  NOISE_FLOOR_MIN_RMS,
  ONSET_RMS_FLOOR,
  SILENCE_END_MS,
  createEndpointer,
  lexicalState,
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

  it("blocks quiet ambient hum or clicks below ONSET_RMS_FLOOR from falsely opening a turn", () => {
    expect(ONSET_RMS_FLOOR).toBe(0.004);
    const ep = createEndpointer();
    const out: EndpointOutput[] = [];
    for (let t = 0; t < 500; t += STEP) {
      out.push(...ep.push({ type: "frame", tMs: t, speechProb: VOICED, rms: 0.001 }));
    }
    expect(out).toEqual([]);
    expect(ep.current).toBe("idle");
  });

  it("allows soft speech at or above ONSET_RMS_FLOOR to open a turn while idle", () => {
    const ep = createEndpointer();
    const quietOut: EndpointOutput[] = [];
    for (let t = 0; t < 256; t += STEP) {
      quietOut.push(...ep.push({ type: "frame", tMs: t, speechProb: VOICED, rms: 0.001 }));
    }
    expect(quietOut).toEqual([]);
    expect(ep.current).toBe("idle");

    const softOut: EndpointOutput[] = [];
    for (let t = 256; t < 448; t += STEP) {
      softOut.push(...ep.push({ type: "frame", tMs: t, speechProb: VOICED, rms: 0.006 }));
    }
    expect(kinds(softOut)).toEqual(["speechStart"]);
    expect(softOut[0]).toMatchObject({ type: "speechStart", startMs: 256 });
    expect(ep.current).toBe("speaking");
  });

  it("keeps quiet voiced frames inside an already-open turn without cutting soft trailing speech", () => {
    const ep = createEndpointer();
    const startOut: EndpointOutput[] = [];
    for (let t = 0; t < 200; t += STEP) {
      startOut.push(...ep.push({ type: "frame", tMs: t, speechProb: VOICED, rms: ONSET_RMS_FLOOR }));
    }
    expect(kinds(startOut)).toEqual(["speechStart"]);

    // Soft trailing syllables below ONSET_RMS_FLOOR still count as speech once the turn is open.
    const softOut: EndpointOutput[] = [];
    for (let t = 224; t < 2000; t += STEP) {
      softOut.push(...ep.push({ type: "frame", tMs: t, speechProb: VOICED, rms: 0.001 }));
    }
    expect(softOut).toEqual([]);
    expect(ep.current).toBe("speaking");
  });

  it("still applies the stricter BARGE_IN_RMS_FLOOR while the agent speaks", () => {
    const ep = createEndpointer();
    ep.push({ type: "agentSpeakingStart", tMs: 0 });
    const out: EndpointOutput[] = [];
    // Soft speech (0.006) passes ONSET_RMS_FLOOR (0.004) but stays below BARGE_IN_RMS_FLOOR (0.008).
    for (let t = 2000; t < 3000; t += STEP) {
      out.push(...ep.push({ type: "frame", tMs: t, speechProb: VOICED, rms: 0.006 }));
    }
    expect(out).toEqual([]);
    expect(ep.current).toBe("idle");
  });
});

describe("endpoint: end of turn", () => {
  it("does not end on a 1 s silent pause inside a long utterance (default window is SILENCE_END_MS)", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[3000, VOICED]]);
    const pause = feed(ep, speech.next, [[1000, SILENT]]);
    expect(pause.out.filter((o) => o.type === "turnEnded")).toEqual([]);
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
    expect(hesitate.out.filter((o) => o.type === "turnEnded")).toEqual([]);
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
    // The pause asks for a verdict on the way; no verdict arrives here, so the window ends the turn.
    expect(kinds(first.out.filter((o) => o.type !== "endCandidate"))).toEqual(["speechStart", "turnEnded"]);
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

  it("ducks at BARGE_IN_DUCK_MS and emits bargeIn once user speech reaches BARGE_IN_MS, with the agent position", () => {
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
    expect(kinds(speech.out)).toEqual(["bargeInDuck", "bargeIn", "speechStart"]);
    const duck = speech.out[0]!;
    expect(duck.tMs).toBeGreaterThanOrEqual(speechStart + BARGE_IN_DUCK_MS);
    expect(duck.tMs).toBeLessThan(speechStart + BARGE_IN_DUCK_MS + STEP);
    expect(ep.current).toBe("speaking");
  });

  it("does not emit a second bargeIn in the same user turn", () => {
    const ep = createEndpointer();
    ep.push({ type: "agentSpeakingStart", tMs: 0 });
    const speech = feed(ep, 0, [[1000, VOICED], [200, SILENT], [600, VOICED]]);
    expect(speech.out.filter((o) => o.type === "bargeIn")).toHaveLength(1);
  });

  it("bridges a dip between words, up to BARGE_IN_GAP_FRAMES, without restarting the confirmation", () => {
    const ep = createEndpointer();
    ep.push({ type: "agentSpeakingStart", tMs: 0 });
    const quiet = feed(ep, 0, [[1000, SILENT]]);
    const dipMs = BARGE_IN_GAP_FRAMES * STEP;
    const speech = feed(ep, quiet.next, [[200, VOICED], [dipMs, SILENT], [400, VOICED]]);
    const barge = speech.out.find((o) => o.type === "bargeIn");
    expect(barge).toBeDefined();
    if (!barge || barge.type !== "bargeIn") throw new Error("expected bargeIn");
    // Counted from the run start, the dip included: confirmation at BARGE_IN_MS, not BARGE_IN_MS after the dip.
    expect(barge.tMs).toBeLessThan(quiet.next + BARGE_IN_MS + 2 * STEP);
  });

  it("resets the confirmation when the dip is longer than the bridge", () => {
    const ep = createEndpointer();
    ep.push({ type: "agentSpeakingStart", tMs: 0 });
    const quiet = feed(ep, 0, [[1000, SILENT]]);
    const dipMs = (BARGE_IN_GAP_FRAMES + 1) * STEP;
    const speech = feed(ep, quiet.next, [[200, VOICED], [dipMs, SILENT], [200, VOICED]]);
    expect(speech.out.some((o) => o.type === "bargeIn")).toBe(false);
  });

  it("treats a normal onset as speech again once the agent stops", () => {
    const ep = createEndpointer();
    ep.push({ type: "agentSpeakingStart", tMs: 0 });
    ep.push({ type: "agentSpeakingStop", tMs: 500 });
    const { out } = feed(ep, 500, [[200, VOICED]]);
    expect(kinds(out)).toEqual(["speechStart"]);
  });

  it("ducks then clears for a backchannel between BARGE_IN_DUCK_MS and BARGE_IN_MS, and never interrupts", () => {
    const ep = createEndpointer();
    ep.push({ type: "agentSpeakingStart", tMs: 0 });
    const { out } = feed(ep, 2000, [[400, VOICED], [1000, SILENT]]);
    expect(kinds(out)).toEqual(["bargeInDuck", "bargeInCleared"]);
    expect(ep.current).toBe("idle");
  });

  it("reports the bounds of a cleared sound, so a short 'what?' can be transcribed for a repair request", () => {
    const ep = createEndpointer();
    ep.push({ type: "agentSpeakingStart", tMs: 0 });
    const { out } = feed(ep, 2000, [[400, VOICED], [1000, SILENT]]);
    const cleared = out.find((o) => o.type === "bargeInCleared");
    expect(cleared).toEqual({ type: "bargeInCleared", tMs: 2448, startMs: 2000, endMs: 2384 });
  });

  it("does not count speech inside the grace window after the agent starts, then counts from its end", () => {
    const ep = createEndpointer();
    ep.push({ type: "agentSpeakingStart", tMs: 0 });
    const echo = feed(ep, 0, [[700, VOICED], [200, SILENT]]);
    expect(echo.out).toEqual([]);
    const ep2 = createEndpointer();
    ep2.push({ type: "agentSpeakingStart", tMs: 0 });
    const held = feed(ep2, 500, [[1200, VOICED]]);
    const barge = held.out.find((o) => o.type === "bargeIn");
    if (!barge || barge.type !== "bargeIn") throw new Error("expected bargeIn");
    expect(barge.tMs).toBeGreaterThanOrEqual(BARGE_IN_GRACE_MS + BARGE_IN_MS);
    expect(barge.startMs).toBe(500);
  });

  it("ignores quiet voiced frames below the loudness floor while the agent speaks", () => {
    const ep = createEndpointer();
    ep.push({ type: "agentSpeakingStart", tMs: 0 });
    const out: EndpointOutput[] = [];
    for (let t = 2000; t < 3200; t += STEP) out.push(...ep.push({ type: "frame", tMs: t, speechProb: VOICED, rms: BARGE_IN_RMS_FLOOR / 2 }));
    expect(out).toEqual([]);
    for (let t = 3200; t < 3800; t += STEP) out.push(...ep.push({ type: "frame", tMs: t, speechProb: VOICED, rms: BARGE_IN_RMS_FLOOR * 4 }));
    expect(kinds(out)).toEqual(["bargeInDuck", "bargeIn", "speechStart"]);
  });

  it("tolerates a one-frame VAD dip inside an interruption", () => {
    const ep = createEndpointer();
    ep.push({ type: "agentSpeakingStart", tMs: 0 });
    const { out } = feed(ep, 2000, [[320, VOICED], [32, SILENT], [320, VOICED]]);
    expect(kinds(out)).toEqual(["bargeInDuck", "bargeIn", "speechStart"]);
  });

  it("clears a duck when the agent stops speaking", () => {
    const ep = createEndpointer();
    ep.push({ type: "agentSpeakingStart", tMs: 0 });
    feed(ep, 2000, [[320, VOICED]]);
    expect(kinds(ep.push({ type: "agentSpeakingStop", tMs: 2320 }))).toEqual(["bargeInCleared"]);
  });

  it("does not emit bargeIn when the agent is silent", () => {
    const ep = createEndpointer();
    const { out } = feed(ep, 0, [[400, VOICED]]);
    expect(kinds(out)).toEqual(["speechStart"]);
  });
});

/** The last voiced frame before the silence that starts at `silenceStart`, for the 32 ms test step. */
function lastVoicedBefore(silenceStart: number) {
  return silenceStart - STEP;
}

describe("endpoint: learned end-of-turn verdict", () => {
  it("asks for a verdict once per pause, once trailing silence reaches CANDIDATE_MS", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[3000, VOICED]]);
    const lastVoiced = lastVoicedBefore(speech.next);
    const quiet = feed(ep, speech.next, [[600, SILENT]]);
    const candidates = quiet.out.filter((o) => o.type === "endCandidate");
    expect(candidates).toHaveLength(1);
    const candidate = candidates[0]!;
    if (candidate.type !== "endCandidate") throw new Error("expected endCandidate");
    expect(candidate.startMs).toBe(0);
    expect(candidate.endMs).toBe(lastVoiced);
    expect(candidate.tMs - lastVoiced).toBeGreaterThanOrEqual(CANDIDATE_MS);
    expect(candidate.tMs - lastVoiced).toBeLessThan(CANDIDATE_MS + STEP);

    // Silence keeps going inside the same pause: no second candidate.
    const more = feed(ep, quiet.next, [[300, SILENT]]);
    expect(more.out.filter((o) => o.type === "endCandidate")).toEqual([]);
    expect(ep.current).toBe("trailing-silence");
  });

  it("does not ask during a short breath, before CANDIDATE_MS", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[3000, VOICED]]);
    const breath = feed(ep, speech.next, [[CANDIDATE_MS - STEP, SILENT]]);
    expect(breath.out).toEqual([]);
  });

  it("a complete verdict ends the turn now, with reason model, well before the fixed window", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[3000, VOICED]]);
    const lastVoiced = lastVoicedBefore(speech.next);
    const quiet = feed(ep, speech.next, [[600, SILENT]]);
    const verdictAt = quiet.next - STEP;
    const out = ep.push({ type: "turnVerdict", tMs: verdictAt, complete: true });
    expect(out).toHaveLength(1);
    const end = out[0]!;
    if (end.type !== "turnEnded") throw new Error("expected turnEnded");
    expect(end.reason).toBe("model");
    expect(end.endMs).toBe(lastVoiced);
    expect(end.speechMs).toBe(lastVoiced);
    expect(end.tMs).toBe(verdictAt);
    expect(end.tMs - lastVoiced).toBeLessThan(SILENCE_END_MS);
    expect(ep.current).toBe("ended");
  });

  it("an incomplete verdict keeps a reminiscing pause inside the turn past the fixed window", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[3000, VOICED]]);
    const quiet = feed(ep, speech.next, [[600, SILENT]]);
    expect(ep.push({ type: "turnVerdict", tMs: quiet.next - STEP, complete: false })).toEqual([]);

    // Two seconds of additional silence (2.6 s total): past SILENCE_END_MS, inside INCOMPLETE_END_MS (3 s).
    const pause = feed(ep, quiet.next, [[2000, SILENT]]);
    expect(pause.out.filter((o) => o.type === "turnEnded")).toEqual([]);
    expect(ep.current).toBe("trailing-silence");

    // The speaker carries on: still the same turn, no new speechStart.
    const resumed = feed(ep, pause.next, [[800, VOICED]]);
    expect(resumed.out).toEqual([]);
    expect(ep.current).toBe("speaking");
  });

  it("an incomplete verdict ends at INCOMPLETE_END_MS with reason incomplete_window, not the fallback", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[3000, VOICED]]);
    const lastVoiced = lastVoicedBefore(speech.next);
    const quiet = feed(ep, speech.next, [[600, SILENT]]);
    ep.push({ type: "turnVerdict", tMs: quiet.next - STEP, complete: false });
    const long = feed(ep, quiet.next, [[INCOMPLETE_END_MS + 200, SILENT]]);
    const ended = long.out.filter((o) => o.type === "turnEnded");
    expect(ended).toHaveLength(1);
    const end = ended[0]!;
    if (end.type !== "turnEnded") throw new Error("expected turnEnded");
    expect(end.reason).toBe("incomplete_window");
    expect(end.tMs - lastVoiced).toBeGreaterThanOrEqual(INCOMPLETE_END_MS);
    expect(end.tMs - lastVoiced).toBeLessThan(INCOMPLETE_END_MS + STEP);
  });

  it("the verdict applies to one pause: after speech resumes, the next pause asks again", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[3000, VOICED]]);
    const quiet = feed(ep, speech.next, [[600, SILENT]]);
    ep.push({ type: "turnVerdict", tMs: quiet.next - STEP, complete: false });
    const resumed = feed(ep, quiet.next, [[400, VOICED]]);
    expect(resumed.out).toEqual([]);
    const next = feed(ep, resumed.next, [[600, SILENT]]);
    expect(next.out.filter((o) => o.type === "endCandidate")).toHaveLength(1);
    const verdict = ep.push({ type: "turnVerdict", tMs: next.next - STEP, complete: true });
    expect(verdict).toHaveLength(1);
    expect(verdict[0]).toMatchObject({ type: "turnEnded", reason: "model" });
  });

  it("a second verdict for the same pause is ignored", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[3000, VOICED]]);
    const quiet = feed(ep, speech.next, [[600, SILENT]]);
    ep.push({ type: "turnVerdict", tMs: quiet.next - STEP, complete: false });
    expect(ep.push({ type: "turnVerdict", tMs: quiet.next - STEP, complete: true })).toEqual([]);
    expect(ep.current).toBe("trailing-silence");
  });

  it("with no verdict, the fixed window still ends the turn, reason silence", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[3000, VOICED]]);
    const lastVoiced = lastVoicedBefore(speech.next);
    const quiet = feed(ep, speech.next, [[SILENCE_END_MS + 200, SILENT]]);
    const ended = quiet.out.filter((o) => o.type === "turnEnded");
    expect(ended).toHaveLength(1);
    expect(quiet.out.filter((o) => o.type === "endCandidate")).toHaveLength(1);
    const end = ended[0]!;
    if (end.type !== "turnEnded") throw new Error("expected turnEnded");
    expect(end.reason).toBe("silence");
    expect(end.tMs - lastVoiced).toBeGreaterThanOrEqual(SILENCE_END_MS);
    expect(end.tMs - lastVoiced).toBeLessThan(SILENCE_END_MS + STEP);
  });

  it("a late complete verdict after the turn ended is ignored", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[3000, VOICED]]);
    const quiet = feed(ep, speech.next, [[SILENCE_END_MS + 200, SILENT]]);
    expect(quiet.out.some((o) => o.type === "turnEnded")).toBe(true);
    expect(ep.push({ type: "turnVerdict", tMs: quiet.next, complete: true })).toEqual([]);
    // The feed kept sending silence after the end, so the machine is idle again; the verdict did nothing.
    expect(ep.current).toBe("idle");
  });

  it("a verdict while the user is still speaking, or before any pause, is ignored", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[2000, VOICED]]);
    expect(ep.push({ type: "turnVerdict", tMs: speech.next, complete: true })).toEqual([]);
    expect(ep.current).toBe("speaking");
    // The fixed window still applies to the pause that follows.
    const quiet = feed(ep, speech.next, [[SILENCE_END_MS + 200, SILENT]]);
    const end = quiet.out.find((o) => o.type === "turnEnded");
    expect(end).toMatchObject({ reason: "silence" });
  });

  it("a verdict that arrives after the speaker resumed is ignored", () => {
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[3000, VOICED]]);
    const quiet = feed(ep, speech.next, [[600, SILENT]]);
    const resumed = feed(ep, quiet.next, [[200, VOICED]]);
    expect(resumed.out).toEqual([]);
    expect(ep.push({ type: "turnVerdict", tMs: resumed.next, complete: true })).toEqual([]);
    expect(ep.current).toBe("speaking");
  });

  it("an agent-speaking backchannel does not ask for a verdict", () => {
    const ep = createEndpointer();
    ep.push({ type: "agentSpeakingStart", tMs: 0 });
    const { out } = feed(ep, 0, [[200, VOICED], [800, SILENT]]);
    expect(out.filter((o) => o.type === "endCandidate")).toEqual([]);
  });
});

describe("endpoint: lexical state, adaptive noise floor, fast backchannel release and post-convergence grace (Wave 16B)", () => {
  it("classifies EN & VI hesitant tails, complete punctuation, pure backchannels, and neutral partials", () => {
    expect(lexicalState("I remember going to the river and", "en")).toBe("hesitant_tail");
    expect(lexicalState("Tell me about the, um", "en")).toBe("hesitant_tail");
    expect(lexicalState("We used to walk...", "en")).toBe("hesitant_tail");
    expect(lexicalState("Con nhớ hồi đó nhưng mà", "vi")).toBe("hesitant_tail");
    expect(lexicalState("Bà kể về", "vi")).toBe("hesitant_tail");

    expect(lexicalState("When did grandfather move to Sydney?", "en")).toBe("complete_punct");
    expect(lexicalState("Tell me about the Sunday market.", "en")).toBe("complete_punct");
    expect(lexicalState("Ông ngoại sinh năm nào?", "vi")).toBe("complete_punct");

    expect(lexicalState("mm-hm", "en")).toBe("backchannel_only");
    expect(lexicalState("yeah", "en")).toBe("backchannel_only");
    expect(lexicalState("dạ", "vi")).toBe("backchannel_only");
    expect(lexicalState("đúng rồi", "vi")).toBe("backchannel_only");

    expect(lexicalState("Tell me about the Sunday market", "en")).toBe("neutral");
    expect(lexicalState("", "en")).toBe("neutral");
  });

  it("modulates Smart Turn probability threshold (0.78 hesitant / 0.78 complete / 0.50 neutral) and extends silence on hesitant tails", () => {
    // Hesitant tail rejects a 0.65 probability (needs >= 0.78) and stays open past SILENCE_END_MS.
    const epHesitant = createEndpointer();
    const s1 = feed(epHesitant, 0, [[2000, VOICED]]);
    epHesitant.push({ type: "partial", lexical: "hesitant_tail" });
    expect(epHesitant.turnCompleteThreshold).toBe(LEXICAL_THRESHOLD_HESITANT);
    const q1 = feed(epHesitant, s1.next, [[500, SILENT]]);
    expect(epHesitant.push({ type: "turnVerdict", tMs: q1.next - STEP, complete: true, probability: 0.65 })).toEqual([]);
    expect(epHesitant.current).toBe("trailing-silence");

    // Complete punctuation accepts a 0.80 probability (>= 0.78) immediately.
    const epComplete = createEndpointer();
    const s2 = feed(epComplete, 0, [[2000, VOICED]]);
    epComplete.push({ type: "partial", lexical: "complete_punct" });
    expect(epComplete.turnCompleteThreshold).toBe(LEXICAL_THRESHOLD_COMPLETE);
    const q2 = feed(epComplete, s2.next, [[500, SILENT]]);
    const verdict = epComplete.push({ type: "turnVerdict", tMs: q2.next - STEP, complete: false, probability: 0.80 });
    expect(verdict).toHaveLength(1);
    expect(verdict[0]).toMatchObject({ type: "turnEnded", reason: "model" });

    // Neutral uses 0.50.
    const epNeutral = createEndpointer();
    expect(epNeutral.turnCompleteThreshold).toBe(LEXICAL_THRESHOLD_NEUTRAL);
  });

  it("caps INCOMPLETE_END_MS at 3000 ms with a single 1200 ms re-eval (skipped on hesitant tails)", () => {
    expect(INCOMPLETE_END_MS).toBe(3000);
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[2000, VOICED]]);
    const q1 = feed(ep, speech.next, [[450, SILENT]]);
    const incompleteAt = q1.next - STEP;
    expect(ep.push({ type: "turnVerdict", tMs: incompleteAt, complete: false })).toEqual([]);

    // After INCOMPLETE_REEVAL_MS (1200 ms), emits one re-eval endCandidate that accepts a complete verdict.
    const reevalWindow = feed(ep, q1.next, [[INCOMPLETE_REEVAL_MS + 64, SILENT]]);
    expect(reevalWindow.out.filter((o) => o.type === "endCandidate")).toHaveLength(1);
    const resolved = ep.push({ type: "turnVerdict", tMs: reevalWindow.next - STEP, complete: true });
    expect(resolved).toHaveLength(1);
    expect(resolved[0]).toMatchObject({ type: "turnEnded", reason: "model" });

    // Hesitant tail skips the 1200 ms re-eval to let the speaker think calmly.
    const epHes = createEndpointer();
    const sHes = feed(epHes, 0, [[2000, VOICED]]);
    epHes.push({ type: "partial", lexical: "hesitant_tail" });
    const qHes = feed(epHes, sHes.next, [[450, SILENT]]);
    epHes.push({ type: "turnVerdict", tMs: qHes.next - STEP, complete: false });
    const waitHes = feed(epHes, qHes.next, [[INCOMPLETE_REEVAL_MS + 200, SILENT]]);
    expect(waitHes.out.filter((o) => o.type === "endCandidate")).toEqual([]);
  });

  it("resolves pure backchannels at BACKCHANNEL_END_MS (550 ms) instead of 2.8-5.0 s", () => {
    expect(BACKCHANNEL_END_MS).toBe(550);
    const ep = createEndpointer();
    const speech = feed(ep, 0, [[320, VOICED]]);
    const lastVoiced = speech.next - STEP;
    ep.push({ type: "partial", lexical: "backchannel_only" });
    const quiet = feed(ep, speech.next, [[640, SILENT]]);
    const ended = quiet.out.find((o) => o.type === "turnEnded");
    expect(ended).toBeDefined();
    if (!ended || ended.type !== "turnEnded") throw new Error("expected turnEnded");
    expect(ended.tMs - lastVoiced).toBeGreaterThanOrEqual(BACKCHANNEL_END_MS);
    expect(ended.tMs - lastVoiced).toBeLessThan(BACKCHANNEL_END_MS + STEP);
  });

  it("adapts noiseFloorRms EMA clamped to [0.003, 0.025] for bargeInFloor and shortens post-convergence grace", () => {
    const ep = createEndpointer();
    // Feed noisy idle unvoiced frames (rms = 0.04 -> clamped to 0.025) so noiseFloorRms rises cleanly.
    let t = 0;
    for (let i = 0; i < 120; i += 1) {
      ep.push({ type: "frame", tMs: t, speechProb: SILENT, rms: 0.04 });
      t += STEP;
    }
    expect(ep.currentNoiseFloorRms).toBeGreaterThan(0.02);
    expect(ep.currentNoiseFloorRms).toBeLessThanOrEqual(NOISE_FLOOR_MAX_RMS);
    expect(ep.currentBargeInFloor).toBeGreaterThan(BARGE_IN_RMS_FLOOR * 3);

    // Feed very quiet idle frames (rms = 0.0001 -> clamped to 0.003).
    for (let i = 0; i < 200; i += 1) {
      ep.push({ type: "frame", tMs: t, speechProb: SILENT, rms: 0.0001 });
      t += STEP;
    }
    expect(ep.currentNoiseFloorRms).toBeGreaterThanOrEqual(NOISE_FLOOR_MIN_RMS);
    expect(ep.currentBargeInFloor).toBe(BARGE_IN_RMS_FLOOR);

    // First agent turn converges AEC after BARGE_IN_GRACE_MS.
    const epGrace = createEndpointer();
    epGrace.push({ type: "agentSpeakingStart", tMs: 0 });
    feed(epGrace, 0, [[BARGE_IN_GRACE_MS + 100, SILENT]]);
    epGrace.push({ type: "agentSpeakingStop", tMs: BARGE_IN_GRACE_MS + 100 });

    // Second agent turn uses shorter BARGE_IN_CONVERGED_GRACE_MS (300 ms).
    const turn2Start = BARGE_IN_GRACE_MS + 200;
    epGrace.push({ type: "agentSpeakingStart", tMs: turn2Start });
    const barge2 = feed(epGrace, turn2Start, [[BARGE_IN_CONVERGED_GRACE_MS + BARGE_IN_MS + 64, VOICED]]);
    const bargeEvent = barge2.out.find((o) => o.type === "bargeIn");
    expect(bargeEvent).toBeDefined();
    if (!bargeEvent || bargeEvent.type !== "bargeIn") throw new Error("expected bargeIn");
    expect(bargeEvent.tMs - turn2Start).toBeLessThan(BARGE_IN_GRACE_MS);
  });
});
