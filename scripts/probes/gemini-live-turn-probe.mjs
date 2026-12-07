/**
 * Live probe of Gemini Live automatic activity detection (turn ending) on synthetic speech.
 *
 * Measures, per condition (server default vs explicit silenceDurationMs 500 / 800 / 2000):
 *   latencyMs = wall-clock time from the end of the spoken clip to the first model audio chunk.
 * With the same clip and silence sent in real time, the gap is the server's end-of-speech wait plus generation.
 *
 * Uses the Gemini key from .env (GEMINI_API_KEY_1). The key is never printed or written to output.
 * Speech is synthetic (macOS `say`), so no recorded person's voice is sent. Writes derived numbers only to
 * docs/quality/probes/gemini-live-turn-probe.json.
 *
 *   node scripts/probes/gemini-live-turn-probe.mjs [--repeats 4]
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const REPO = join(here, "..", "..");
const OUT = join(REPO, "docs", "quality", "probes", "gemini-live-turn-probe.json");
const MODEL = process.env.GEMINI_LIVE_MODEL ?? "models/gemini-3.1-flash-live-preview";
const repeats = Number(process.argv.includes("--repeats") ? process.argv[process.argv.indexOf("--repeats") + 1] : 4);

function readKey() {
  const env = readFileSync(join(REPO, ".env"), "utf8");
  const m = env.match(/^GEMINI_API_KEY_1=(.*)$/m);
  if (!m) throw new Error("GEMINI_API_KEY_1 missing from .env");
  return m[1].replace(/^["']|["']$/g, "").trim();
}

const PHRASES = [
  "Did grandfather ever mention the bridge at Vung Tau?",
  "I remember the summer we drove to the coast with the windows down.",
  "What did she cook for the family dinner on Sunday?",
  "We moved to Sydney the year my brother started school.",
];

/** 16 kHz mono 16-bit PCM of a synthetic phrase, via macOS say and afconvert. */
function synthesise(text, dir, name) {
  const aiff = join(dir, `${name}.aiff`);
  const wav = join(dir, `${name}.wav`);
  execFileSync("say", ["-o", aiff, text]);
  execFileSync("afconvert", ["-f", "WAVE", "-d", "LEI16@16000", "-c", "1", aiff, wav]);
  const buf = readFileSync(wav);
  let off = 12;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === "data") return buf.subarray(off + 8, off + 8 + size);
    off += 8 + size + (size % 2);
  }
  throw new Error("no data chunk");
}

const CHUNK_MS = 100;
const BYTES_PER_MS = 32; // 16 kHz * 2 bytes / 1000

function automaticActivityDetection(condition) {
  if (condition === "default") return undefined;
  return { silenceDurationMs: Number(condition.replace("silence", "")) };
}

async function runOne({ key, pcm, condition }) {
  const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(key)}`;
  const ws = new WebSocket(url);
  const aad = automaticActivityDetection(condition);
  const setup = {
    model: MODEL,
    generationConfig: { responseModalities: ["AUDIO"] },
    ...(aad ? { realtimeInputConfig: { automaticActivityDetection: aad } } : {}),
  };
  let firstAudioAt = null;
  let turnComplete = false;
  let error = null;
  let setupDone;
  const setupPromise = new Promise((resolve) => (setupDone = resolve));
  const done = new Promise((resolve) => {
    ws.onmessage = async (ev) => {
      const text = typeof ev.data === "string" ? ev.data : Buffer.from(await ev.data.arrayBuffer()).toString("utf8");
      let msg;
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }
      if (msg.setupComplete) setupDone();
      if (msg.error) {
        error = msg.error.message ?? "error";
        resolve();
      }
      const parts = msg.serverContent?.modelTurn?.parts ?? [];
      if (parts.some((p) => p.inlineData?.data) && firstAudioAt === null) firstAudioAt = performance.now();
      if (msg.serverContent?.turnComplete) {
        turnComplete = true;
        resolve();
      }
    };
    ws.onerror = () => {
      error = error ?? "socket error";
      resolve();
    };
    ws.onclose = () => resolve();
  });
  await new Promise((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error("socket open failed"));
  });
  ws.send(JSON.stringify({ setup }));
  await Promise.race([setupPromise, done, new Promise((r) => setTimeout(r, 15000))]);
  if (error) {
    ws.close();
    return { error };
  }
  // Speech in real time, then silence in real time until the first model audio or a timeout.
  const speechBytes = pcm.length;
  let sent = 0;
  const send = (bytes) => {
    ws.send(JSON.stringify({ realtimeInput: { audio: { mimeType: "audio/pcm;rate=16000", data: Buffer.from(bytes).toString("base64") } } }));
  };
  const silence = Buffer.alloc(CHUNK_MS * BYTES_PER_MS);
  while (sent < speechBytes) {
    const end = Math.min(sent + CHUNK_MS * BYTES_PER_MS, speechBytes);
    send(pcm.subarray(sent, end));
    sent = end;
    await new Promise((r) => setTimeout(r, CHUNK_MS));
  }
  const speechEndAt = performance.now();
  const deadline = speechEndAt + 8000;
  while (firstAudioAt === null && !error && !turnComplete && performance.now() < deadline) {
    send(silence);
    await new Promise((r) => setTimeout(r, CHUNK_MS));
  }
  ws.close();
  await Promise.race([done, new Promise((r) => setTimeout(r, 500))]);
  return {
    latencyMs: firstAudioAt === null ? null : Math.round(firstAudioAt - speechEndAt),
    turnComplete,
    error,
  };
}

async function main() {
  const key = readKey();
  const dir = mkdtempSync(join(tmpdir(), "gemini-live-probe-"));
  const conditions = ["default", "silence500", "silence800", "silence2000"];
  const results = [];
  for (const condition of conditions) {
    for (let r = 0; r < repeats; r += 1) {
      const phrase = PHRASES[r % PHRASES.length];
      const pcm = synthesise(phrase, dir, `${condition}-${r}`);
      const outcome = await runOne({ key, pcm, condition });
      results.push({ condition, phraseIndex: r % PHRASES.length, speechMs: Math.round(pcm.length / BYTES_PER_MS), ...outcome });
      process.stdout.write(`${condition} #${r}: ${outcome.error ? "error" : `latency ${outcome.latencyMs} ms`}\n`);
    }
  }
  const summary = {};
  for (const condition of conditions) {
    const ok = results.filter((x) => x.condition === condition && typeof x.latencyMs === "number").map((x) => x.latencyMs).sort((a, b) => a - b);
    const med = ok.length ? ok[Math.floor(ok.length / 2)] : null;
    summary[condition] = { n: ok.length, medianMs: med, minMs: ok[0] ?? null, maxMs: ok[ok.length - 1] ?? null, errors: results.filter((x) => x.condition === condition && x.error).length };
  }
  const out = { model: MODEL, date: new Date().toISOString().slice(0, 10), speech: "synthetic (macOS say)", repeats, summary, results };
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error("probe failed:", err.message);
  process.exit(1);
});
