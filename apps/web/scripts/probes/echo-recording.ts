/**
 * Real-hardware echo probe (C-G5). Takes a mono 16 kHz WAV recorded from the microphone while the agent's audio played
 * through the speakers (no other speaker in the room), plays it through the real Silero v5 model and the real
 * Endpointer as if the agent were speaking, and reports false barge-ins. Any bargeIn here is a false interruption.
 *
 *   ffmpeg -f avfoundation -i ":1" -t 11 -ac 1 -ar 16000 -c:a pcm_s16le rec.wav   (play the clip to the speakers meanwhile)
 *   pnpm exec tsx scripts/probes/echo-recording.ts <rec.wav> [playbackStartS] [playbackLenS]
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as ort from "onnxruntime-web";
import { BARGE_IN_RMS_FLOOR, Endpointer, SPEECH_PROB, type EndpointOutput } from "../../src/lib/talk/endpoint";

const FRAME = 512;
const FRAME_MS = 32;
async function main(): Promise<void> {
const [file, startArg, lenArg] = process.argv.slice(2);
if (!file) throw new Error("usage: echo-recording.ts <rec.wav> [playbackStartS] [playbackLenS]");
const b = readFileSync(file);
const n = (b.length - 44) / 2;
const x = new Float32Array(n);
for (let i = 0; i < n; i++) x[i] = b.readInt16LE(44 + 2 * i) / 32768;

ort.env.wasm.numThreads = 1;
const session = await ort.InferenceSession.create(readFileSync(resolve(__dirname, "../../public/vad/silero_vad_v5.onnx")), { executionProviders: ["wasm"] });
let ctx = new Float32Array(64);
let state: ort.Tensor = new ort.Tensor("float32", new Float32Array(256), [2, 1, 128]);
const nFrames = Math.floor(n / FRAME);
const probs = new Float32Array(nFrames);
const rms = new Float32Array(nFrames);
for (let f = 0; f < nFrames; f++) {
  const fr = x.slice(f * FRAME, (f + 1) * FRAME);
  const inp = new Float32Array(576);
  inp.set(ctx);
  inp.set(fr, 64);
  ctx = fr.slice(-64);
  const out = await session.run({ input: new ort.Tensor("float32", inp, [1, 576]), state, sr: new ort.Tensor("int64", [16000n]) });
  state = out["stateN"] as ort.Tensor;
  probs[f] = Number(out["output"]!.data[0]);
  let s = 0;
  for (const v of fr) s += v * v;
  rms[f] = Math.sqrt(s / FRAME);
}
// Playback window: given, else the first sustained run of frames above the lead-in noise.
const lead = [...rms.slice(0, 30)].sort((a, c) => a - c)[15]!;
const startF = startArg ? Math.round((Number(startArg) * 1000) / FRAME_MS) : rms.findIndex((v, i) => i > 30 && v > lead * 3 && rms[i + 1]! > lead * 3 && rms[i + 2]! > lead * 3);
const lenF = lenArg ? Math.round((Number(lenArg) * 1000) / FRAME_MS) : Math.min(nFrames - startF, Math.round(8000 / FRAME_MS));
const active = [...rms.slice(startF, startF + lenF)].filter((v) => v > lead * 3);
const echoRms = Math.sqrt(active.reduce((a, v) => a + v * v, 0) / Math.max(1, active.length));
const report: Record<string, unknown> = { file, frames: nFrames, playbackStartS: +((startF * FRAME_MS) / 1000).toFixed(2), playbackLenS: +((lenF * FRAME_MS) / 1000).toFixed(2), leadNoiseRms: +lead.toFixed(4), echoActiveRms: +echoRms.toFixed(4), floor: BARGE_IN_RMS_FLOOR };
let voicedLoud = 0;
for (let f = startF; f < startF + lenF; f++) if (probs[f]! >= SPEECH_PROB && rms[f]! >= BARGE_IN_RMS_FLOOR) voicedLoud++;
report.voicedAndLoudFrames = voicedLoud;
for (const mode of ["first", "converged"] as const) {
  const ep = new Endpointer();
  if (mode === "converged") (ep as unknown as { aecConverged: boolean }).aecConverged = true;
  const outs: EndpointOutput[] = [];
  for (let f = 0; f < nFrames; f++) {
    const t = f * FRAME_MS;
    if (f === startF) outs.push(...ep.push({ type: "agentSpeakingStart", tMs: t, positionMs: 0 }));
    if (f === startF + lenF) outs.push(...ep.push({ type: "agentSpeakingStop", tMs: t }));
    outs.push(...ep.push({ type: "frame", tMs: t, speechProb: probs[f]!, rms: rms[f]! }));
  }
  const barges = outs.filter((o) => o.type === "bargeIn");
  report[mode] = { falseBargeIns: barges.length, ducks: outs.filter((o) => o.type === "bargeInDuck").length, firstBargeInAtMs: barges[0] ? Math.round(barges[0].tMs - startF * FRAME_MS) : null };
}
console.log(JSON.stringify(report, null, 1));
}
void main();
