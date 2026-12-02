/**
 * Scripted conversation scenarios and a simulator that drives the real endpointer with them. Test-only: no audio, no
 * provider calls. The scripted judge is an oracle that knows the ground truth, so it measures the endpointer's use of a
 * verdict, not the quality of any end-of-turn model.
 */
import { createEndpointer, type EndpointOutput } from "../../src/lib/talk/endpoint";
import { FRAME_MS, type ScenarioCategory, type ScenarioRun, type ScriptedFrame, type TruthKind } from "../../src/lib/talk/conversation-metrics";

/** Assumed time for the end-of-turn judge to answer an endCandidate. Not measured: a stated budget. */
export const SIMULATED_JUDGE_DELAY_MS = 300;

const PROB: Record<TruthKind, number> = {
  speech: 0.95,
  interrupt: 0.95,
  backchannel: 0.95,
  hesitant: 0.45,
  silence: 0.05,
};

export interface Segment {
  truth: TruthKind;
  ms: number;
}

export interface Scenario {
  id: string;
  category: ScenarioCategory;
  /** The memorial's voice is playing from t = 0 for the whole scenario. */
  agentSpeaks?: boolean;
  segments: Segment[];
}

const seg = (truth: TruthKind, ms: number): Segment => ({ truth, ms });

export const SCENARIOS: Scenario[] = [
  {
    id: "clean-answer",
    category: "turn",
    segments: [seg("speech", 2400), seg("silence", 2000)],
  },
  {
    id: "short-yes",
    category: "turn",
    segments: [seg("speech", 416), seg("silence", 3200)],
  },
  {
    id: "reminiscing-short-silent-pause",
    category: "turn",
    segments: [seg("speech", 3000), seg("silence", 1200), seg("speech", 2000), seg("silence", 2000)],
  },
  {
    id: "hesitation-mid-thought",
    category: "hesitation",
    segments: [seg("speech", 2000), seg("hesitant", 2000), seg("speech", 1500), seg("silence", 2000)],
  },
  {
    id: "hesitation-long-tolerance",
    category: "hesitation",
    segments: [seg("speech", 3000), seg("hesitant", 2400), seg("speech", 1000), seg("silence", 2000)],
  },
  {
    id: "um-then-answer",
    category: "hesitation",
    segments: [seg("speech", 600), seg("hesitant", 2000), seg("speech", 1600), seg("silence", 2000)],
  },
  {
    // Known gap without a verdict: a silent mid-thought pause longer than SILENCE_END_MS ends the turn.
    id: "reminiscing-long-silent-pause",
    category: "known-gap",
    segments: [seg("speech", 3000), seg("silence", 2000), seg("speech", 1500), seg("silence", 3200)],
  },
  {
    id: "barge-in-long-interrupt",
    category: "barge-in",
    agentSpeaks: true,
    segments: [seg("silence", 1024), seg("interrupt", 1280), seg("silence", 3200)],
  },
  {
    id: "barge-in-short-interrupt",
    category: "barge-in",
    agentSpeaks: true,
    segments: [seg("silence", 3072), seg("interrupt", 800), seg("silence", 3200)],
  },
  {
    id: "backchannel-160ms",
    category: "backchannel",
    agentSpeaks: true,
    segments: [seg("silence", 1024), seg("backchannel", 160), seg("silence", 1536)],
  },
  {
    id: "backchannel-256ms",
    category: "backchannel",
    agentSpeaks: true,
    segments: [seg("silence", 1024), seg("backchannel", 256), seg("silence", 1536)],
  },
  {
    id: "cough",
    category: "noise",
    segments: [seg("silence", 512), seg("backchannel", FRAME_MS), seg("silence", 1024)],
  },
  {
    id: "mm-64ms",
    category: "noise",
    segments: [seg("silence", 512), seg("backchannel", 64), seg("silence", 1024)],
  },
];

/**
 * Runs one scenario through a fresh endpointer. With `judge`, each endCandidate is answered after
 * SIMULATED_JUDGE_DELAY_MS with complete when no speech follows that pause, otherwise incomplete.
 */
export function runScenario(scenario: Scenario, options: { judge: boolean }): ScenarioRun {
  const frames: ScriptedFrame[] = [];
  let t = 0;
  for (const s of scenario.segments) {
    const count = Math.round(s.ms / FRAME_MS);
    for (let i = 0; i < count; i += 1) {
      frames.push({ tMs: t, speechProb: PROB[s.truth], truth: s.truth });
      t += FRAME_MS;
    }
  }

  const ep = createEndpointer();
  const outputs: EndpointOutput[] = [];
  if (scenario.agentSpeaks) ep.push({ type: "agentSpeakingStart", tMs: 0, positionMs: 0 });

  let pending: { at: number; complete: boolean } | null = null;
  for (const f of frames) {
    if (pending && pending.at <= f.tMs) {
      outputs.push(...ep.push({ type: "turnVerdict", tMs: pending.at, complete: pending.complete }));
      pending = null;
    }
    const produced = ep.push({ type: "frame", tMs: f.tMs, speechProb: f.speechProb });
    outputs.push(...produced);
    if (options.judge) {
      for (const o of produced) {
        if (o.type !== "endCandidate") continue;
        const moreToSay = frames.some(
          (g) => g.tMs > o.endMs && (g.truth === "speech" || g.truth === "interrupt"),
        );
        pending = { at: o.tMs + SIMULATED_JUDGE_DELAY_MS, complete: !moreToSay };
      }
    }
  }

  return {
    id: scenario.id,
    category: scenario.category,
    withVerdict: options.judge,
    frames,
    outputs,
  };
}

/** The mid-pause ms of a scenario's hesitant segments, for the tolerance check. */
export function hesitantPauses(scenario: Scenario): number[] {
  return scenario.segments.filter((s) => s.truth === "hesitant").map((s) => s.ms);
}
