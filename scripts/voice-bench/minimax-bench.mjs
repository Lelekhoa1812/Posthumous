#!/usr/bin/env node
// MiniMax head-to-head bench (ADR 0009 amendment 1). Mirrors the Fish bench flow: clone one voice from a consented
// sample, speak fixed probe lines in Vietnamese and English, record the provider id. Paid. Refuses to run unless
// MINIMAX_BENCH=1 and a key is set, and never calls the vendor without --yes.
//
// Usage:
//   MINIMAX_BENCH=1 node scripts/voice-bench/minimax-bench.mjs --sample <clone.wav> --label bench-<name> [--model speech-2.8-hd] [--yes]
//
// The request shapes mirror packages/voice/src/providers/minimax.ts. Keep the two in step.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");
const OUT = path.join(HERE, ".data", "minimax");
const CLONES = path.join(REPO, "research_notes", "voice-bench", "clones.json");

const HOSTS = new Set(["https://api.minimax.io", "https://api.minimaxi.com"]);
/** USD per million characters, from the official pay-as-you-go page read 2026-12-02. */
const PRICE_PER_M = { "speech-2.8-hd": 100, "speech-2.8-turbo": 60 };
/** Rapid voice cloning: charged once, on first synthesis. */
const CLONE_FEE_USD = 1.5;
const PROBES = [
  { name: "vi", language: "Vietnamese", text: "Chào con, hôm nay trời đẹp quá. Mẹ đang nhớ con nhiều." },
  { name: "en", language: "English", text: "Hello, this is a short test of the cloned voice." },
];

function fail(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}

function loadDotEnv(file) {
  let text = "";
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return;
  }
  for (const raw of text.split("\n")) {
    const line = raw.trim().replace(/^export\s+/, "");
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

function args(argv) {
  const out = { yes: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--yes") out.yes = true;
    else if (a === "--sample") out.sample = argv[++i];
    else if (a === "--label") out.label = argv[++i];
    else if (a === "--model") out.model = argv[++i];
    else fail(`unknown argument: ${a}`, 2);
  }
  return out;
}

/** Duration and format from the WAV header. Rejects anything the vendor would refuse, before a paid call. */
function wavInfo(bytes) {
  const ascii = (s, n) => String.fromCharCode(...bytes.subarray(s, s + n));
  if (bytes.byteLength < 44 || ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WAVE") fail("sample is not a RIFF/WAVE file");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let fmt = null;
  while (offset + 8 <= bytes.byteLength) {
    const id = ascii(offset, 4);
    const size = view.getUint32(offset + 4, true);
    if (id === "fmt ") {
      fmt = {
        channels: view.getUint16(offset + 10, true),
        rate: view.getUint32(offset + 12, true),
        bits: view.getUint16(offset + 22, true),
      };
    }
    if (id === "data") {
      if (!fmt) fail("sample has no fmt chunk");
      const frames = size / (fmt.channels * (fmt.bits / 8));
      return { ...fmt, durationMs: Math.round((frames / fmt.rate) * 1000) };
    }
    offset += 8 + size + (size % 2);
  }
  fail("sample has no data chunk");
}

async function main() {
  loadDotEnv(path.join(REPO, ".env"));
  const opts = args(process.argv.slice(2));

  if (process.env.MINIMAX_BENCH !== "1") fail("refused: set MINIMAX_BENCH=1 to run the MiniMax bench (paid provider).", 2);
  if (!opts.label || !/^(pr-test|bench)-[A-Za-z0-9_-]{1,}$/.test(opts.label)) {
    fail("refused: --label must start with pr-test- or bench- (ADR 0009).", 2);
  }
  if (!/^[A-Za-z][A-Za-z0-9_-]{6,254}[A-Za-z0-9]$/.test(opts.label)) fail("refused: label is not a valid MiniMax voice_id.", 2);
  if (!opts.sample) fail("refused: --sample <wav> is required.", 2);

  const keys = [];
  for (let slot = 1; slot <= 9; slot += 1) {
    const v = process.env[`MINIMAX_API_KEY_${slot}`]?.trim();
    if (v) keys.push({ slot, secret: v });
  }
  const single = process.env.MINIMAX_API_KEY?.trim();
  if (single && !keys.some((k) => k.secret === single)) keys.push({ slot: 0, secret: single });
  if (keys.length === 0) fail("refused: no MINIMAX_API_KEY_1..9 or MINIMAX_API_KEY is set.", 2);
  const key = keys[0];

  const base = (process.env.MINIMAX_BASE_URL?.trim() || "https://api.minimax.io").replace(/\/+$/, "");
  if (!HOSTS.has(base)) fail("refused: MINIMAX_BASE_URL must be https://api.minimax.io or https://api.minimaxi.com.", 2);

  const model = opts.model ?? "speech-2.8-hd";
  if (!PRICE_PER_M[model]) fail(`refused: unknown model ${model}. Use speech-2.8-hd or speech-2.8-turbo.`, 2);

  const sampleBytes = new Uint8Array(readFileSync(opts.sample));
  const info = wavInfo(sampleBytes);
  if (info.durationMs < 10_000 || info.durationMs > 300_000) fail("refused: clone sample must be 10 seconds to 5 minutes.", 2);
  if (sampleBytes.byteLength > 20 * 1024 * 1024) fail("refused: clone sample is over 20 MB.", 2);

  const chars = PROBES.reduce((n, p) => n + [...p.text].length, 0);
  const estimate = (chars * PRICE_PER_M[model]) / 1_000_000 + CLONE_FEE_USD;
  console.log(`MiniMax bench plan (${model}, host ${base})`);
  console.log(`  clone label:     ${opts.label}`);
  console.log(`  sample:          ${path.basename(opts.sample)}, ${(info.durationMs / 1000).toFixed(1)} s, ${info.rate} Hz`);
  console.log(`  probe lines:     ${PROBES.length} (${chars} characters across ${PROBES.map((p) => p.language).join(" and ")})`);
  console.log(`  estimated cost:  about USD ${estimate.toFixed(2)} (clone ${CLONE_FEE_USD} once on first synthesis, plus ${chars} characters)`);
  console.log("  free-tier allowance: not stated on the official pricing page; the account may bill these calls.");

  if (!opts.yes) {
    console.log("\nNo call was made. Re-run with --yes to confirm the paid calls above.");
    process.exit(0);
  }

  const headers = { authorization: `Bearer ${key.secret}` };
  const post = async (pathname, init) => {
    const res = await fetch(`${base}${pathname}`, { method: "POST", ...init, headers: { ...headers, ...(init.headers ?? {}) } });
    const text = await res.text();
    if (!res.ok) fail(`minimax HTTP ${res.status} on ${pathname}`);
    // int64 file ids are kept as digits, not rounded by JSON.
    const body = JSON.parse(text.replace(/"(file_id)"\s*:\s*(\d{1,25})(?=\s*[,}])/g, '"$1":"$2"'));
    const code = Number(body?.base_resp?.status_code ?? 0);
    if (code !== 0) fail(`minimax base_resp ${code} on ${pathname} (see the vendor code table)`);
    return body;
  };

  const form = new FormData();
  form.append("purpose", "voice_clone");
  form.append("file", new Blob([sampleBytes], { type: "audio/wav" }), path.basename(opts.sample));
  const uploaded = await post("/v1/files/upload", { body: form });
  const fileId = String(uploaded.file.file_id);
  if (!/^\d{1,25}$/.test(fileId)) fail("minimax returned a non-numeric file id");

  const clonePayload = JSON.stringify({
    file_id: fileId,
    voice_id: opts.label,
    need_noise_reduction: false,
    need_volume_normalization: false,
  }).replace(`"file_id":"${fileId}"`, `"file_id":${fileId}`);
  const cloned = await post("/v1/voice_clone", { body: clonePayload, headers: { "content-type": "application/json" } });
  if (cloned.input_sensitive && cloned.input_sensitive !== false && cloned.input_sensitive.type !== 0) {
    fail("minimax flagged the sample as sensitive; the clone was not used.");
  }

  const dir = path.join(OUT, opts.label);
  mkdirSync(dir, { recursive: true });
  const written = [];
  let billed = 0;
  for (const probe of PROBES) {
    const body = {
      model,
      text: probe.text,
      stream: false,
      voice_setting: { voice_id: opts.label, speed: 1, vol: 1, pitch: 0 },
      audio_setting: { sample_rate: 32000, format: "wav", channel: 1 },
      output_format: "hex",
      language_boost: probe.language,
    };
    const res = await post("/v1/t2a_v2", { body: JSON.stringify(body), headers: { "content-type": "application/json" } });
    const audio = Buffer.from(res.data.audio, "hex");
    if (audio.subarray(0, 4).toString("ascii") !== "RIFF") fail(`probe ${probe.name} is not a WAV body`);
    const file = path.join(dir, `${probe.name}.wav`);
    writeFileSync(file, audio);
    written.push(path.relative(REPO, file));
    billed += Number(res.extra_info?.usage_characters ?? 0);
  }

  const registry = existsSync(CLONES) ? JSON.parse(readFileSync(CLONES, "utf8")) : { subject: "test", privateTest: true, clones: [] };
  if (registry.clones.some((c) => c.label === opts.label)) fail(`clones.json already has ${opts.label}; pick a new label.`);
  registry.clones.push({ label: opts.label, provider: "minimax", voiceId: opts.label, status: "created", model });
  writeFileSync(CLONES, `${JSON.stringify(registry, null, 2)}\n`);

  console.log(`\nDone. Clone ${opts.label} created on key slot ${key.slot}.`);
  console.log(`  probe audio (gitignored): ${written.join(", ")}`);
  console.log(`  characters billed by the vendor: ${billed}`);
  console.log(`  recorded in ${path.relative(REPO, CLONES)} (no keys).`);
}

main().catch((e) => fail(`bench failed: ${e?.code ?? "error"}`));
