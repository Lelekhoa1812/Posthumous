/**
 * Synthetic echo and barge-in probe (C-G5, conversation gap inventory).
 *
 * Real hardware (speaker-to-mic echo in a room) is not available here, so the echo is modelled: the agent's playback
 * reaches the microphone through a direct path at gain g plus three discrete reflections, with a 2 s room-noise lead.
 * The mic stream runs through the real Silero v5 model (the same weights the browser loads from /vad/) on
 * onnxruntime-web's Node wasm backend, then through the real Endpointer state machine that the talk room uses.
 *
 * Three trial kinds, each run in two modes:
 *   echo       the agent speaks, nobody else does. Any bargeIn is a false interruption.
 *   interrupt  the agent speaks and a user says a real interruption 3 s into the agent's turn. Measures detection and
 *              latency from the start of the user's clip to bargeIn.
 *   backchannel the user says "mm-hm, yeah" over the agent. A bargeIn here is a false interruption.
 *
 * Modes: "converged" warms the endpointer on a 2.5 s echo-only agent turn first, so aecConverged is set and the
 * shorter grace window applies (steady state after the first turn). "first" has no warm-up, so the 1000 ms first-use
 * grace applies.
 *
 * Speech is synthetic (macOS `say`); no person's voice is recorded or sent. Audio is cached in the git-ignored
 * scripts/voice-bench/.data/echo. Derived numbers only go to docs/quality/probes/echo-barge-in-probe.json.
 *
 *   pnpm exec tsx scripts/probes/echo-barge-in-probe.ts
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as ort from "onnxruntime-web";
import {
  BARGE_IN_MS,
  BARGE_IN_RMS_FLOOR,
  BARGE_IN_GRACE_MS,
  BARGE_IN_CONVERGED_GRACE_MS,
  Endpointer,
  SPEECH_PROB,
  type EndpointOutput,
} from "../../src/lib/talk/endpoint";
import { isBackchannelOrNonSpeech } from "../../src/lib/talk/false-barge-in";

const WEB_ROOT = resolve(import.meta.dirname, "..", "..");
const REPO = resolve(WEB_ROOT, "..", "..");
const DATA = join(REPO, "scripts", "voice-bench", ".data", "echo");
const MODEL = join(WEB_ROOT, "public", "vad", "silero_vad_v5.onnx");
const OUT = join(REPO, "docs", "quality", "probes", "echo-barge-in-probe.json");

const SR = 16_000;
const FRAME = 512;
const FRAME_MS = (FRAME / SR) * 1000;

/** Agent playback RMS at the device, about -20 dBFS. Echo gains below scale this down. */
const PLAYBACK_RMS = 0.1;
/** Room noise RMS at the mic, about -54 dBFS. */
const ROOM_NOISE_RMS = 0.002;
/** Direct-path echo gains (residual after hardware AEC, relative to playback). */
const GAINS = [0.3, 0.1, 0.05, 0.02];
/** User speech RMS at the mic: a near speaker and a far speaker. */
const USER_LEVELS = [0.04, 0.015];
/** Discrete reflections: delay in ms and relative gain. */
const REFLECTIONS: [number, number][] = [
  [40, 1],
  [65, 0.35],
  [110, 0.2],
  [170, 0.1],
];
const LEAD_S = 2;
const WARM_S = 2.5;
const GAP_AFTER_WARM_S = 1;
const USER_ONSET_S = 3;
const MEASURED_MAX_S = 20;

const AGENT_A =
  "I remember the summer at the lake, when she taught us to swim. The water was cold in the mornings, and she laughed at how loudly we complained. Those were the years when the house was full of music and people coming and going. I still think of her whenever I hear someone whistling in a kitchen.";
const AGENT_B =
  "She kept every letter we ever wrote her, tied in a blue ribbon in the bottom drawer. When I finally opened it after the funeral, the paper smelled of cedar and of her hands. Some of the notes were only a line long, and they were the ones I read most.";
const USER_QUESTION = "Wait, can you tell me more about the lake?";
const USER_BACKCHANNEL = "mm-hm, yeah.";

// ---- audio helpers ----------------------------------------------------------------------------------------------

function readWav16k(path: string): Float32Array {
  const b = readFileSync(path);
  let off = 12;
  while (off + 8 <= b.length) {
    const id = b.toString("ascii", off, off + 4);
    const size = b.readUInt32LE(off + 4);
    if (id === "data") {
      const n = Math.floor(size / 2);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = b.readInt16LE(off + 8 + 2 * i) / 32768;
      return out;
    }
    off += 8 + size + (size & 1);
  }
  throw new Error(`no data chunk in ${path}`);
}

function say(voice: string, text: string, name: string): Float32Array {
  mkdirSync(DATA, { recursive: true });
  const aiff = join(DATA, `${name}.aiff`);
  const wav = join(DATA, `${name}.wav`);
  if (!existsSync(wav)) {
    execFileSync("say", ["-v", voice, "-o", aiff, text]);
    execFileSync("afconvert", ["-f", "WAVE", "-d", "LEI16@16000", "-c", "1", aiff, wav]);
  }
  return readWav16k(wav);
}

function rms(x: ArrayLike<number>, from = 0, to = x.length): number {
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, to - from));
}

function scaleTo(x: Float32Array, target: number): Float32Array {
  const k = target / Math.max(1e-9, rms(x));
  return x.map((v) => v * k);
}

/** Deterministic Gaussian noise (Box-Muller on a seeded LCG). */
function noise(n: number, level: number, seed: number): Float32Array {
  let s = seed >>> 0;
  const u = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s + 1) / 4294967297;
  };
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = level * Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
  return out;
}

// ---- Silero v5 on Node wasm (mirrors vad-web's Silero wrapper: 64-sample context, state [2,1,128], sr 16000) -----

class SileroNode {
  private context = new Float32Array(64);
  private state: ort.Tensor = new ort.Tensor("float32", new Float32Array(256), [2, 1, 128]);
  private constructor(private session: ort.InferenceSession, private sr: ort.Tensor) {}

  static async load(): Promise<SileroNode> {
    ort.env.wasm.numThreads = 1;
    const session = await ort.InferenceSession.create(readFileSync(MODEL), { executionProviders: ["wasm"] });
    return new SileroNode(session, new ort.Tensor("int64", [16000n]));
  }

  async prob(frame: Float32Array): Promise<number> {
    const x = new Float32Array(64 + FRAME);
    x.set(this.context, 0);
    x.set(frame, 64);
    this.context = frame.slice(-64);
    const out = await this.session.run({
      input: new ort.Tensor("float32", x, [1, x.length]),
      state: this.state,
      sr: this.sr,
    });
    this.state = out["stateN"] as ort.Tensor;
    return Number(out["output"]!.data[0]);
  }
}

// ---- trial construction -----------------------------------------------------------------------------------------

type Mode = "converged" | "first";
type Kind = "echo" | "interrupt" | "backchannel";

type TrialSpec = {
  kind: Kind;
  gain: number;
  userLevel?: number;
  agentText: string;
  agentVoice: string;
  userText?: string;
  userVoice?: string;
};

type TrialResult = {
  mode: Mode;
  kind: Kind;
  gain: number;
  userLevel: number | null;
  agentVoice: string;
  measuredS: number;
  warmUpBargeIns: number;
  /** echo: any bargeIn in the measured turn. interrupt: bargeIns before the user started. backchannel: unused. */
  echoBargeIns: number;
  detected: boolean | null;
  firstDetectionLatencyMs: number | null;
  voicedLagMs: number | null;
  voicedRunsAfterOnset: [number, number][] | null;
  policyFireMs: Record<string, number | null>;
  userOnsetMs: number | null;
  holdStarts: number | null;
  holdMsUntilClipEnd: number | null;
  bargeInDucks: number;
  echoRmsMedian: number;
  echoVoicedFraction: number;
};

function frameAt(sec: number): number {
  return Math.round((sec * SR) / FRAME);
}

async function runTrial(spec: TrialSpec, mode: Mode, silero: SileroNode, cache: Map<string, Float32Array>): Promise<TrialResult> {
  const key = (v: string, t: string) => `${v}|${t}`;
  const agentFull = cache.get(key(spec.agentVoice, spec.agentText)) ?? say(spec.agentVoice, spec.agentText, slug(spec.agentVoice, spec.agentText));
  cache.set(key(spec.agentVoice, spec.agentText), agentFull);
  const agentClip = scaleTo(agentFull, PLAYBACK_RMS).subarray(0, Math.round(MEASURED_MAX_S * SR));
  const measuredLen = agentClip.length;
  const measuredS = measuredLen / SR;

  const warmS = mode === "converged" ? WARM_S : 0;
  const warmStartS = LEAD_S;
  const measuredStartS = mode === "converged" ? LEAD_S + WARM_S + GAP_AFTER_WARM_S : LEAD_S;
  const totalS = measuredStartS + measuredS + 1;
  const len = frameAt(totalS) * FRAME;

  // Playback at the device: the warm-up turn (first 2.5 s of the same answer) and the measured turn.
  const playback = new Float32Array(len);
  if (mode === "converged") playback.set(agentClip.subarray(0, Math.round(warmS * SR)), Math.round(warmStartS * SR));
  playback.set(agentClip, Math.round(measuredStartS * SR));

  // Echo at the mic: direct path and reflections of the playback at gain g.
  const mic = noise(len, ROOM_NOISE_RMS, 12345 + Math.round(spec.gain * 1000));
  for (const [delayMs, w] of REFLECTIONS) {
    const d = Math.round((delayMs / 1000) * SR);
    const g = spec.gain * w;
    for (let i = d; i < len; i++) mic[i] += g * playback[i - d];
  }

  // The user's speech, at its own level, joins the mic.
  let userSec = 0;
  if (spec.userText && spec.userLevel !== undefined) {
    const userKey = key(spec.userVoice ?? "Daniel", spec.userText);
    const userFull = cache.get(userKey) ?? say(spec.userVoice ?? "Daniel", spec.userText, slug(spec.userVoice ?? "Daniel", spec.userText));
    cache.set(userKey, userFull);
    const user = scaleTo(userFull, spec.userLevel);
    userSec = user.length / SR;
    const start = Math.round((measuredStartS + USER_ONSET_S) * SR);
    for (let j = 0; j < user.length && start + j < len; j++) mic[start + j] += user[j];
  }

  // Frame loudness and speech probability for every 32 ms frame.
  const nFrames = len / FRAME;
  const probs = new Float32Array(nFrames);
  const rmsFrames = new Float32Array(nFrames);
  for (let f = 0; f < nFrames; f++) {
    const frame = mic.subarray(f * FRAME, (f + 1) * FRAME);
    rmsFrames[f] = rms(frame);
    probs[f] = await silero.prob(frame);
  }

  // Offline policy evaluation on the same frames: first confirmation per policy within the measured turn, after grace.
  const graceS = (mode === "converged" ? BARGE_IN_CONVERGED_GRACE_MS : BARGE_IN_GRACE_MS) / 1000;
  const counted = Array.from({ length: nFrames }, (_, f) => probs[f]! >= SPEECH_PROB && rmsFrames[f]! >= BARGE_IN_RMS_FLOOR);
  const policyFireMs: Record<string, number | null> = {};
  for (const p of POLICIES) {
    const fire = firstFire(counted, frameAt(measuredStartS + graceS), frameAt(measuredStartS + measuredS), p);
    policyFireMs[p.name] = fire === null ? null : Math.round(fire * FRAME_MS);
  }

  // Event stream for the real Endpointer: agent turns start and stop at frame boundaries.
  const turns: { start: number; stop: number }[] = [];
  if (mode === "converged") turns.push({ start: frameAt(warmStartS), stop: frameAt(warmStartS + WARM_S) });
  turns.push({ start: frameAt(measuredStartS), stop: frameAt(measuredStartS + measuredS) });

  // The warm-up turn runs on its own endpointer; its interruptions are echo-only false positives, counted apart.
  // The measured turn runs on a fresh endpointer. In "converged" mode its aecConverged flag is set to the state the
  // warm-up turn leaves behind (the warm-up turn only sets that flag once it has lasted the first-use grace).
  const measuredFromMs = measuredStartS * 1000;
  const measuredToMs = (measuredStartS + measuredS) * 1000;
  const warmEp = new Endpointer();
  const measuredEp = new Endpointer();
  if (mode === "converged") (measuredEp as unknown as { aecConverged: boolean }).aecConverged = true;
  const warmOuts: EndpointOutput[] = [];
  const measuredOuts: EndpointOutput[] = [];
  for (let f = 0; f < nFrames; f++) {
    const t = f * FRAME_MS;
    const inWarm = mode === "converged" && t < measuredFromMs;
    const ep = inWarm ? warmEp : measuredEp;
    const sink = inWarm ? warmOuts : measuredOuts;
    for (const turn of turns) {
      if (turn.start === f) sink.push(...ep.push({ type: "agentSpeakingStart", tMs: t, positionMs: 0 }));
      if (turn.stop === f) sink.push(...ep.push({ type: "agentSpeakingStop", tMs: t }));
    }
    sink.push(...ep.push({ type: "frame", tMs: t, speechProb: probs[f]!, rms: rmsFrames[f] }));
  }

  const inWindow = measuredOuts.filter((o) => o.tMs >= measuredFromMs && o.tMs <= measuredToMs);
  const barges = inWindow.filter((o): o is Extract<EndpointOutput, { type: "bargeIn" }> => o.type === "bargeIn");
  const ducks = inWindow.filter((o) => o.type === "bargeInDuck");
  const warmBarges = warmOuts.filter((o) => o.type === "bargeIn").length;
  const userOnsetMs = (measuredStartS + USER_ONSET_S) * 1000;
  const userClipEndMs = spec.userText ? userOnsetMs + userSec * 1000 : null;
  // A bargeIn before the user's clip starts is an echo trigger, not a detection.
  const preOnset = barges.filter((b) => b.tMs < userOnsetMs).length;
  const onsetFrame = frameAt(measuredStartS + USER_ONSET_S);
  // Diagnostic: runs of frames that are voiced (Silero >= SPEECH_PROB) and loud (rms >= BARGE_IN_RMS_FLOOR) in the 2 s
  // after the user starts, as [offsetMs, lengthMs]. These are the frames the Endpointer can count toward a barge-in.
  const voicedRuns: [number, number][] = [];
  for (let f = onsetFrame; f < Math.min(nFrames, onsetFrame + frameAt(2)); f++) {
    const on = probs[f]! >= SPEECH_PROB && rmsFrames[f]! >= BARGE_IN_RMS_FLOOR;
    const last = voicedRuns[voicedRuns.length - 1];
    if (on && last && last[0] + last[1] === Math.round((f - onsetFrame) * FRAME_MS)) last[1] += Math.round(FRAME_MS);
    else if (on) voicedRuns.push([Math.round((f - onsetFrame) * FRAME_MS), Math.round(FRAME_MS)]);
  }
  let voicedLagMs: number | null = null;
  if (spec.userText) {
    for (let f = onsetFrame; f < nFrames; f++) {
      if (probs[f]! >= SPEECH_PROB) {
        voicedLagMs = Math.round(f * FRAME_MS - userOnsetMs);
        break;
      }
    }
  }
  const afterOnset = barges.filter((b) => b.tMs >= userOnsetMs);

  // Echo-only statistics over the measured turn, before any user speech.
  const echoEnd = frameAt(measuredStartS + (spec.userText ? USER_ONSET_S : measuredS));
  const echoFrom = frameAt(measuredStartS);
  const echoRms = Array.from(rmsFrames.subarray(echoFrom, echoEnd)).sort((a, b) => a - b);
  const echoVoiced = Array.from(probs.subarray(echoFrom, echoEnd)).filter((p) => p >= SPEECH_PROB).length;

  return {
    mode,
    kind: spec.kind,
    gain: spec.gain,
    userLevel: spec.userLevel ?? null,
    agentVoice: spec.agentVoice,
    measuredS: round(measuredS, 2),
    warmUpBargeIns: warmBarges,
    echoBargeIns: spec.kind === "echo" ? barges.length : preOnset,
    detected: spec.kind === "interrupt" ? afterOnset.length > 0 : null,
    firstDetectionLatencyMs: spec.kind === "interrupt" && afterOnset[0] ? Math.round(afterOnset[0].tMs - userOnsetMs) : null,
    voicedLagMs: spec.kind === "interrupt" ? voicedLagMs : null,
    voicedRunsAfterOnset: spec.kind === "interrupt" ? voicedRuns : null,
    policyFireMs,
    userOnsetMs: spec.userText ? userOnsetMs : null,
    holdStarts: spec.kind === "backchannel" ? barges.length : null,
    holdMsUntilClipEnd: spec.kind === "backchannel" && barges[0] && userClipEndMs !== null ? Math.round(userClipEndMs - barges[0].tMs) : null,
    bargeInDucks: ducks.length,
    echoRmsMedian: round(echoRms[Math.floor(echoRms.length / 2)] ?? 0, 4),
    echoVoicedFraction: round(echoVoiced / Math.max(1, echoEnd - echoFrom), 3),
  };
}

/**
 * Confirmation policies for a barge-in, evaluated offline on the same frames. "run" mirrors the Endpointer: a run of
 * counted frames (voiced and loud) that tolerates `gapFrames` consecutive uncounted frames, confirmed after BARGE_IN_MS
 * from its start. "window" confirms when counted frames within the last `windowMs` total at least `needMs`.
 */
type Policy = { name: string; kind: "run"; gapFrames: number } | { name: string; kind: "window"; windowMs: number; needMs: number };
const POLICIES: Policy[] = [
  { name: "run, 1 gap frame (current)", kind: "run", gapFrames: 1 },
  { name: "run, 8 gap frames (256 ms bridge)", kind: "run", gapFrames: 8 },
  { name: "window, 500 ms of 1000 ms", kind: "window", windowMs: 1000, needMs: 500 },
];

/** First frame index in [from, to) at which the policy confirms, or null. */
function firstFire(counted: boolean[], from: number, to: number, p: Policy): number | null {
  if (p.kind === "run") {
    let start = -1;
    let gaps = 0;
    for (let f = from; f < to; f++) {
      if (counted[f]) {
        if (start < 0) start = f;
        gaps = 0;
        if ((f - start) * FRAME_MS >= BARGE_IN_MS) return f;
      } else if (start >= 0) {
        if (gaps < p.gapFrames) gaps += 1;
        else {
          start = -1;
          gaps = 0;
        }
      }
    }
    return null;
  }
  const winFrames = Math.round(p.windowMs / FRAME_MS);
  const needFrames = Math.round(p.needMs / FRAME_MS);
  let count = 0;
  for (let f = from; f < to; f++) {
    if (counted[f]) count += 1;
    if (f - from >= winFrames && counted[f - winFrames]) count -= 1;
    if (count >= needFrames) return f;
  }
  return null;
}

function slug(voice: string, text: string): string {
  return `${voice}-${text.length}-${[...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)}`.toLowerCase();
}

function round(x: number, places: number): number {
  const k = 10 ** places;
  return Math.round(x * k) / k;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

// ---- main -------------------------------------------------------------------------------------------------------

async function main() {
  const silero = await SileroNode.load();
  const cache = new Map<string, Float32Array>();

  const specs: TrialSpec[] = [];
  // Echo only: two agent voices/texts per gain.
  for (const gain of GAINS) {
    specs.push({ kind: "echo", gain, agentText: AGENT_A, agentVoice: "Karen" });
    specs.push({ kind: "echo", gain, agentText: AGENT_B, agentVoice: "Moira" });
  }
  // Real interruption: each gain and user level, alternating two user voices.
  let v = 0;
  for (const gain of GAINS) {
    for (const userLevel of USER_LEVELS) {
      specs.push({
        kind: "interrupt",
        gain,
        userLevel,
        agentText: AGENT_A,
        agentVoice: "Karen",
        userText: USER_QUESTION,
        userVoice: v++ % 2 === 0 ? "Daniel" : "Samantha",
      });
    }
  }
  // Backchannel over the agent, at each gain, near user level.
  for (const gain of GAINS) {
    specs.push({
      kind: "backchannel",
      gain,
      userLevel: USER_LEVELS[0],
      agentText: AGENT_A,
      agentVoice: "Karen",
      userText: USER_BACKCHANNEL,
      userVoice: "Samantha",
    });
  }

  const results: TrialResult[] = [];
  for (const mode of ["first", "converged"] as Mode[]) {
    for (const spec of specs) {
      results.push(await runTrial(spec, mode, silero, cache));
      process.stderr.write(".");
    }
  }
  process.stderr.write("\n");

  const summary = {
    echo: {} as Record<string, unknown>,
    interrupt: {} as Record<string, unknown>,
    backchannel: {} as Record<string, unknown>,
    backchannelTextGate: {} as Record<string, unknown>,
    policies: {} as Record<string, unknown>,
  };
  const median2 = (xs: number[]) => (xs.length ? median(xs) : null);
  for (const mode of ["first", "converged"] as Mode[]) {
    const rs = results.filter((r) => r.mode === mode);
    const echo = rs.filter((r) => r.kind === "echo");
    const echoMinutes = echo.reduce((a, r) => a + r.measuredS, 0) / 60;
    const warmMinutes = mode === "converged" ? (echo.length * WARM_S) / 60 : 0;
    const echoFalse = echo.reduce((a, r) => a + r.echoBargeIns, 0) + rs.reduce((a, r) => a + r.warmUpBargeIns, 0);
    summary.echo[mode] = {
      trials: echo.length,
      falseBargeIns: echoFalse,
      falseBargeInsPerAgentMinute: round(echoFalse / (echoMinutes + warmMinutes), 2),
      byGain: GAINS.map((g) => {
        const at = echo.filter((r) => r.gain === g);
        return {
          gain: g,
          trials: at.length,
          falseBargeIns: at.reduce((a, r) => a + r.echoBargeIns, 0),
          echoRmsMedian: median2(at.map((r) => r.echoRmsMedian)),
          echoVoicedFraction: median2(at.map((r) => r.echoVoicedFraction)),
        };
      }),
    };
    const intr = rs.filter((r) => r.kind === "interrupt");
    const latencies = intr.map((r) => r.firstDetectionLatencyMs).filter((x): x is number => x !== null).sort((a, b) => a - b);
    summary.interrupt[mode] = {
      trials: intr.length,
      detected: intr.filter((r) => r.detected).length,
      latencyMsMedian: median2(latencies),
      latencyMsValues: latencies,
      voicedLagMsMedian: median2(intr.map((r) => r.voicedLagMs).filter((x): x is number => x !== null)),
      missed: intr.filter((r) => !r.detected).map((r) => ({ gain: r.gain, userLevel: r.userLevel })),
      preOnsetEchoBargeIns: intr.reduce((a, r) => a + r.echoBargeIns, 0),
    };
    const bc = rs.filter((r) => r.kind === "backchannel");
    summary.backchannel[mode] = {
      trials: bc.length,
      holdStarts: bc.reduce((a, r) => a + (r.holdStarts ?? 0), 0),
      holdMsUntilClipEndMedian: median2(bc.map((r) => r.holdMsUntilClipEnd).filter((x): x is number => x !== null)),
      duckedTrials: bc.filter((r) => r.bargeInDucks > 0).length,
    };
  }
  summary.policies = Object.fromEntries(
    (["first", "converged"] as Mode[]).map((mode) => {
      const rs = results.filter((r) => r.mode === mode);
      const echoRs = rs.filter((r) => r.kind === "echo");
      const intrRs = rs.filter((r) => r.kind === "interrupt");
      const echoMinutes = echoRs.reduce((a, r) => a + r.measuredS, 0) / 60;
      const perPolicy = Object.fromEntries(
        POLICIES.map((p) => {
          const echoFalse = echoRs.filter((r) => r.policyFireMs[p.name] !== null).length;
          const latencies: number[] = [];
          let preOnset = 0;
          let detected = 0;
          for (const r of intrRs) {
            const fire = r.policyFireMs[p.name];
            if (fire === null || fire === undefined) continue;
            if (fire < (r.userOnsetMs ?? 0)) preOnset += 1;
            else {
              detected += 1;
              latencies.push(Math.round(fire - (r.userOnsetMs ?? 0)));
            }
          }
          return [
            p.name,
            {
              echoFalseTrials: echoFalse,
              echoTrials: echoRs.length,
              echoFalsePerAgentMinute: round(echoFalse / Math.max(echoMinutes, 1e-9), 2),
              interruptDetected: detected,
              interruptTrials: intrRs.length,
              interruptPreOnsetFalse: preOnset,
              interruptLatencyMsMedian: median(latencies),
            },
          ];
        }),
      );
      return [mode, perPolicy];
    }),
  );
  summary.backchannelTextGate = {
    "mm-hm, yeah.": isBackchannelOrNonSpeech(USER_BACKCHANNEL, "en"),
    "Wait, can you tell me more about the lake?": isBackchannelOrNonSpeech(USER_QUESTION, "en"),
  };

  const out = {
    date: "2026-12-07",
    method:
      "Synthetic echo (direct path plus reflections, gain g relative to a playback RMS of 0.1), room noise RMS 0.002, Silero v5 on onnxruntime-web Node wasm, real Endpointer. Speech is synthetic (macOS say).",
    constants: {
      BARGE_IN_RMS_FLOOR,
      BARGE_IN_MS,
      BARGE_IN_GRACE_MS,
      BARGE_IN_CONVERGED_GRACE_MS,
      SPEECH_PROB,
      PLAYBACK_RMS,
      ROOM_NOISE_RMS,
    },
    gains: GAINS,
    userLevels: USER_LEVELS,
    summary,
    trials: results,
  };
  writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
  console.log(`wrote ${OUT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
