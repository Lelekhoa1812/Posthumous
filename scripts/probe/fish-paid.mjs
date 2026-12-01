#!/usr/bin/env node
/**
 * Paid Fish TTS probe. Prints key index and a status only.
 * Status: PASS, NO_CREDIT, AUTH_FAIL, OTHER(status).
 * Never prints a key, a response body, or audio.
 *
 * Opt in: FISH_PAID_PROBE=1
 * Lines are the English preview allow-list from packages/services/src/voice.ts.
 */

import { readFileSync } from "node:fs";

const ROOT = new URL("../../", import.meta.url);
const ENV_PATH = new URL(".env", ROOT);

const MODEL = "s2.1-pro";
const LINES = {
  greeting: "Hello. It's good to hear from you.",
  everyday: "This is a short preview, read at a natural, everyday pace.",
  warm: "Take your time. There is no rush.",
};
/** Public example voice from the Fish TTS docs. Used only if text-only synthesis is rejected. */
const DOC_REFERENCE_ID = "9a9cf47702da476aa4629e2506d4a857";

const secrets = [];

function scrub(value) {
  let out = String(value);
  for (const secret of secrets) {
    if (secret) out = out.split(secret).join("[redacted]");
  }
  return out;
}

function say(line) {
  process.stdout.write(`${scrub(line)}\n`);
}

function loadEnv(url) {
  let text = "";
  try {
    text = readFileSync(url, "utf8");
  } catch {
    return {};
  }
  const env = {};
  for (const rawLine of text.split(/\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) line = line.slice(7).trim();
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

function classify(status, bodyText, bytes) {
  if (status === 200) return bytes >= 64 ? "PASS" : "OTHER(200)";
  if (status === 402 || /insufficient/i.test(bodyText)) return "NO_CREDIT";
  if (status === 401 || status === 403) return "AUTH_FAIL";
  return `OTHER(${status})`;
}

async function speak(secret, text, latency, referenceId) {
  const body = {
    text,
    format: "mp3",
    latency,
    normalize: true,
  };
  if (referenceId) body.reference_id = referenceId;
  const started = Date.now();
  const response = await fetch("https://api.fish.audio/v1/tts", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "content-type": "application/json",
      model: MODEL,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok) {
    const bodyText = await response.text().catch(() => "");
    return { status: classify(response.status, bodyText, 0), ttfbMs: null };
  }
  const reader = response.body?.getReader();
  if (!reader) return { status: "OTHER(200)", ttfbMs: null };
  let bytes = 0;
  let ttfbMs = null;
  while (true) {
    const step = await reader.read();
    if (step.done) break;
    if (!step.value || step.value.byteLength === 0) continue;
    if (ttfbMs === null) ttfbMs = Date.now() - started;
    bytes += step.value.byteLength;
  }
  return { status: classify(200, "", bytes), ttfbMs };
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor((sorted.length - 1) / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid] + sorted[mid + 1]) / 2);
}

async function main() {
  if (process.env.FISH_PAID_PROBE !== "1") {
    say("FISH_PAID_PROBE=1 is required");
    process.exitCode = 2;
    return;
  }
  const env = { ...loadEnv(ENV_PATH), ...process.env };
  const keys = [];
  for (let index = 1; index <= 9; index += 1) {
    const secret = env[`FISH_AUDIO_API_KEY_${index}`]?.trim();
    if (!secret) continue;
    secrets.push(secret);
    keys.push({ index, secret });
  }
  if (keys.length === 0) {
    say("keys 0");
    return;
  }

  let referenceId = null;
  const results = [];
  for (const key of keys) {
    let result = await speak(key.secret, LINES.greeting, "low", referenceId).catch(() => ({ status: "OTHER(0)", ttfbMs: null }));
    if (result.status === "OTHER(400)" && referenceId === null) {
      referenceId = DOC_REFERENCE_ID;
      result = await speak(key.secret, LINES.greeting, "low", referenceId).catch(() => ({ status: "OTHER(0)", ttfbMs: null }));
    }
    results.push({ index: key.index, status: result.status, secret: key.secret });
    say(`index ${key.index} ${result.status}`);
  }
  if (referenceId) say("voice doc_example");

  const paid = results.find((row) => row.status === "PASS");
  if (!paid) {
    say("ttfb skipped");
    return;
  }
  for (const latency of ["normal", "low"]) {
    const samples = [];
    for (const [name, text] of Object.entries(LINES)) {
      const result = await speak(paid.secret, text, latency, referenceId).catch(() => ({ status: "OTHER(0)", ttfbMs: null }));
      if (result.status !== "PASS" || result.ttfbMs === null) {
        say(`ttfb index ${paid.index} mode ${latency} line ${name} ${result.status}`);
        continue;
      }
      samples.push(result.ttfbMs);
      say(`ttfb index ${paid.index} mode ${latency} line ${name} ${result.ttfbMs}`);
    }
    if (samples.length > 0) say(`ttfb index ${paid.index} mode ${latency} p50 ${median(samples)}`);
  }
}

await main();
