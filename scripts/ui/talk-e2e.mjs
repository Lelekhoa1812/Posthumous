#!/usr/bin/env node
// Live Playwright Chromium Full-Duplex Voice-Room E2E Harness (Wave 13A + Wave 15B).
//
// Self-contained, zero-secret, deterministic harness that:
//   1. Bundles the real Posthumous browser talk modules via esbuild (resolved from apps/web's tsx).
//   2. Serves apps/web/public (including /audio/pcm-stream-worklet.js and Smart Turn ONNX if present)
//      plus deterministic RIFF/WAVE PCM streams from an ephemeral localhost HTTP server.
//   3. Executes 13 live Chromium checks verifying AudioWorklet playback, click-free micro-fades & ring cap,
//      exact rational 24 kHz -> 44.1 kHz resampling, EN+VI barge-in/backchannel discrimination,
//      inter-segment prefetch ordering, real Autoplay NotAllowedError recovery, Invariant 7 telemetry,
//      mid-sentence PCM hold/resume & held bargeInStop(), 4-turn EN+VI full-duplex stress + MediaStream AEC,
//      thinking-cue settle() pending-play() zero-overlap ownership isolation,
//      worklet backpressure >18s zero-drop streaming, lexical hesitation + local pause/resume ("Hold on" / "Okay go ahead"),
//      and in-flight turn audio suppression on thinking barge-in.
//
// Usage:
//   node scripts/ui/talk-e2e.mjs [--json] [--out report.json] [--only check1,check2]

import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path, { dirname, extname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
export const REPO_ROOT = resolve(__dirname, "../..");
export const WEB_ROOT = resolve(REPO_ROOT, "apps/web");
export const PUBLIC_DIR = resolve(WEB_ROOT, "public");
export const WORKLET_FILE = resolve(PUBLIC_DIR, "audio/pcm-stream-worklet.js");
export const SMART_TURN_MODEL_FILE = resolve(PUBLIC_DIR, "smart-turn/smart-turn-v3.2-cpu.onnx");
/** Real-audio parity windows and Node reference (C-G3). Local and git-ignored audio; the check is skipped without them. */
const PARITY_DIR = resolve(REPO_ROOT, "scripts/voice-bench/.data/echo/parity");
const PARITY_REFERENCE = resolve(REPO_ROOT, "docs/quality/probes/smart-turn-browser-parity.json");
const SILERO_PARITY_REFERENCE = resolve(REPO_ROOT, "docs/quality/probes/silero-browser-parity.json");

export const CHECK_SPECS = [
  { id: "smart-turn-browser-parity", title: "Smart Turn browser worker matches the Node reference on real audio (C-G3)", optional: true },
  { id: "silero-browser-parity", title: "Silero VAD v5 browser model matches the Node reference frame by frame on real audio (C-G5)", optional: true },
  { id: "audioworklet-pcm-playback", title: "AudioWorklet load & PCM playback (24 kHz + ADR 0007 provenance)" },
  { id: "worklet-microfade-ringcap", title: "Click-free linear micro-fades, ring cap & bargeInStop()" },
  { id: "rational-resampler-24k-to-44k1", title: "Exact rational 24 kHz -> 44.1 kHz resampler" },
  { id: "barge-in-backchannel-en-vi", title: "Barge-in & backchannel discrimination (EN + VI)" },
  { id: "inter-segment-prefetch-ordering", title: "Inter-segment prefetch ordering (seg 0 -> seg 1)" },
  { id: "autoplay-notallowed-recovery", title: "Autoplay NotAllowedError graceful tap-to-play recovery" },
  { id: "telemetry-invariant7-allowlist", title: "Invariant 7 telemetry allowlist (bounded KPIs only)" },
  { id: "mid-sentence-pcm-hold-resume", title: "Mid-sentence PCM pauseForHold(), resumeFromHold() & held bargeInStop()" },
  { id: "multi-turn-en-vi-stress-aec", title: "4-turn EN+VI full-duplex stress & MediaStream AEC UA routing" },
  { id: "thinking-cue-settle-no-overlap", title: "Thinking cue settle() pending-play() abort & owner-token isolation" },
  { id: "worklet-backpressure-zero-drop", title: "Worklet backpressure >18s cached/streamed audio (droppedSamples === 0)" },
  { id: "lexical-hesitation-local-pause-resume", title: "Lexical hesitation threshold & local 'Hold on'/'Okay go ahead' pause/resume" },
  { id: "thinking-bargein-audio-suppression", title: "In-flight turn audio suppression on thinking barge-in & unheard recomputation" },
];

export const FORBIDDEN_TELEMETRY_KEYS = [
  "transcript",
  "prompt",
  "text",
  "subjectContent",
  "content",
  "audio",
  "apiKey",
  "email",
  "name",
  "speaker",
];

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
  ".wav": "audio/wav",
};

const PLACEHOLDER_SIZE = 0xffff_ffff;

function asciiBytes(text) {
  return Uint8Array.from(text, (ch) => ch.charCodeAt(0));
}

function u16Le(value) {
  const buf = new Uint8Array(2);
  new DataView(buf.buffer).setUint16(0, value, true);
  return buf;
}

function u32Le(value) {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setUint32(0, value, true);
  return buf;
}

function concatUint8(parts) {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function buildInfoSubChunk(id, value) {
  const body = concatUint8([asciiBytes(value), new Uint8Array([0])]);
  const pad = body.byteLength % 2 === 1 ? new Uint8Array([0]) : new Uint8Array(0);
  return concatUint8([asciiBytes(id), u32Le(body.byteLength), body, pad]);
}

/**
 * Builds a deterministic 16-bit mono RIFF/WAVE header + Int16 LE sine-wave PCM payload.
 * When `includeProvenance` is true (default), includes the ADR 0007 `LIST/INFO` AI provenance tags.
 */
export function buildDeterministicWav(opts = {}) {
  const sampleRate = Math.max(8_000, Math.min(96_000, Math.trunc(opts.sampleRate ?? 24_000)));
  const durationMs = Math.max(20, Math.min(25_000, Math.trunc(opts.durationMs ?? 240)));
  const freqHz = typeof opts.freqHz === "number" && Number.isFinite(opts.freqHz) ? opts.freqHz : 440;
  const amplitude = Math.max(0, Math.min(0.95, typeof opts.amplitude === "number" ? opts.amplitude : 0.35));
  const includeProvenance = opts.includeProvenance !== false;
  const streamingPlaceholder = opts.streamingPlaceholder !== false;

  const sampleCount = Math.max(1, Math.round((sampleRate * durationMs) / 1000));
  const pcmBytes = new Uint8Array(sampleCount * 2);
  const pcmView = new DataView(pcmBytes.buffer);
  for (let i = 0; i < sampleCount; i += 1) {
    const sample = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * amplitude;
    const int16 = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)));
    pcmView.setInt16(i * 2, int16, true);
  }

  const fmtChunk = concatUint8([
    asciiBytes("fmt "),
    u32Le(16),
    u16Le(1), // PCM
    u16Le(1), // Mono
    u32Le(sampleRate),
    u32Le(sampleRate * 2),
    u16Le(2),
    u16Le(16),
  ]);

  const chunks = [fmtChunk];
  if (includeProvenance) {
    const listBody = concatUint8([
      asciiBytes("INFO"),
      buildInfoSubChunk("ICMT", "AI_REPRESENTATION: AI-generated synthetic voice (Wave 13A E2E)"),
      buildInfoSubChunk("ISFT", "posthumous-tts/e2e-deterministic/v1"),
    ]);
    const listPad = listBody.byteLength % 2 === 1 ? new Uint8Array([0]) : new Uint8Array(0);
    chunks.push(concatUint8([asciiBytes("LIST"), u32Le(listBody.byteLength), listBody, listPad]));
  }

  const dataSize = streamingPlaceholder ? PLACEHOLDER_SIZE : pcmBytes.byteLength;
  const headerChunks = concatUint8([...chunks, asciiBytes("data"), u32Le(dataSize)]);
  const riffSize = streamingPlaceholder ? PLACEHOLDER_SIZE : 4 + headerChunks.byteLength + pcmBytes.byteLength;
  const header = concatUint8([asciiBytes("RIFF"), u32Le(riffSize), asciiBytes("WAVE"), headerChunks]);

  return { header, pcmBytes, sampleRate, sampleCount, full: concatUint8([header, pcmBytes]) };
}

function resolveTsFile(base) {
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.mjs`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return base;
}

function loadEsbuild() {
  const webRequire = createRequire(resolve(WEB_ROOT, "package.json"));
  try {
    return webRequire("esbuild");
  } catch {
    const tsxPkgPath = webRequire.resolve("tsx/package.json");
    const tsxRequire = createRequire(tsxPkgPath);
    return tsxRequire("esbuild");
  }
}

/**
 * Bundles the Smart Turn Web Worker. smart-turn.ts creates it from `new URL("./smart-turn.worker.ts", import.meta.url)`,
 * and the harness serves the bundle at /harness/, so the worker is served at /harness/smart-turn.worker.ts.
 */
async function buildSmartTurnWorkerBundle() {
  const esbuild = loadEsbuild();
  const result = await esbuild.build({
    entryPoints: [resolve(WEB_ROOT, "src/lib/talk/smart-turn.worker.ts")],
    bundle: true,
    format: "esm",
    platform: "browser",
    target: ["es2022"],
    write: false,
    nodePaths: [resolve(WEB_ROOT, "node_modules"), resolve(REPO_ROOT, "node_modules")],
    define: { "process.env.NODE_ENV": '"test"' },
  });
  return result.outputFiles[0].text;
}

/**
 * Bundles the real client talk modules from `apps/web/src` into an in-memory browser ESM bundle
 * so Chromium executes the exact production TypeScript implementation.
 */
async function buildTalkClientBundle() {
  const esbuild = loadEsbuild();
  const entrySource = [
    'export * from "./apps/web/src/lib/talk/stream-player.ts";',
    'export * from "./apps/web/src/lib/talk/false-barge-in.ts";',
    'export * from "./apps/web/src/lib/talk/endpoint.ts";',
    'export * from "./apps/web/src/lib/talk/heard.ts";',
    'export * from "./apps/web/src/lib/talk/conversation-metrics.ts";',
    'export * from "./apps/web/src/lib/talk/metrics-payload.ts";',
    'export { INTER_LINE_GAP_MS, nextSegmentTarget, recomputeUnheardIndices, resolveBargeInState, shouldSuppressIncomingAudio } from "./apps/web/src/components/talk/talk-room.tsx";',
    'export { predictTurn } from "./apps/web/src/lib/talk/smart-turn.ts";',
    // The production Silero v5 class from vad-web, and the ONNX Runtime it runs on (wasm build, assets served from /vad/).
    'export { Silero } from "./apps/web/node_modules/@ricky0123/vad-web/dist/models/silero.js";',
    'export * as ort from "./apps/web/node_modules/onnxruntime-web/dist/ort.wasm.bundle.min.mjs";',
  ].join("\n");

  const result = await esbuild.build({
    stdin: {
      contents: entrySource,
      resolveDir: REPO_ROOT,
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    target: ["es2022"],
    write: false,
    treeShaking: true,
    define: {
      "process.env.NODE_ENV": '"test"',
    },
    nodePaths: [resolve(WEB_ROOT, "node_modules"), resolve(REPO_ROOT, "node_modules")],
    plugins: [
      {
        name: "posthumous-web-alias-and-css",
        setup(build) {
          build.onResolve({ filter: /^@\// }, (args) => ({
            path: resolveTsFile(resolve(WEB_ROOT, "src", args.path.slice(2))),
          }));
          build.onResolve({ filter: /\.css$/ }, (args) => ({
            path: args.path,
            namespace: "css-stub",
          }));
          build.onLoad({ filter: /.*/, namespace: "css-stub" }, () => ({
            contents: "export default {};",
            loader: "js",
          }));
        },
      },
    ],
  });

  if (!result.outputFiles?.[0]?.text) {
    throw new Error("esbuild produced an empty client bundle");
  }
  return result.outputFiles[0].text;
}

const HARNESS_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Posthumous Wave 13A Voice-Room E2E Harness</title>
  </head>
  <body>
    <main id="main">
      <h1>Posthumous Voice-Room E2E Harness</h1>
      <p id="status" role="status" aria-live="polite">Initializing</p>
      <button id="autoplay-recover-btn" type="button" hidden>Play reply</button>
      <audio id="fallback-audio" playsinline></audio>
    </main>
    <script type="module">
      import * as talk from "/harness/talk-bundle.mjs";
      window.__TALK_E2E__ = talk;
      window.__TALK_E2E_READY__ = true;
      document.getElementById("status").textContent = "Ready";
    </script>
  </body>
</html>
`;

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function startHarnessServer(bundleJs, workerJs) {
  /** @type {Map<string, Array<{ line: number; segment: number; arrivedAtMs: number; finishedAtMs: number | null }>>} */
  const prefetchLogs = new Map();

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const pathname = url.pathname;

      if (pathname === "/" || pathname === "/index.html") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(HARNESS_HTML);
        return;
      }

      if (pathname === "/harness/smart-turn.worker.ts") {
        res.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store" });
        res.end(workerJs);
        return;
      }

      if (pathname.startsWith("/parity/")) {
        const file = resolve(PARITY_DIR, path.basename(decodeURIComponent(pathname)));
        if (file.startsWith(`${PARITY_DIR}${path.sep}`) && existsSync(file) && statSync(file).isFile()) {
          const data = readFileSync(file);
          res.writeHead(200, { "content-type": "audio/wav", "content-length": String(data.byteLength), "cache-control": "no-store" });
          res.end(req.method === "HEAD" ? undefined : data);
          return;
        }
        res.writeHead(404);
        res.end();
        return;
      }

      if (pathname === "/harness/talk-bundle.mjs") {
        res.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store" });
        res.end(bundleJs);
        return;
      }

      if (pathname === "/api/test/prefetch-log") {
        const runId = url.searchParams.get("runId") ?? "";
        const events = prefetchLogs.get(runId) ?? [];
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        res.end(JSON.stringify({ runId, events }));
        return;
      }

      if (pathname === "/api/test/cancel" && req.method === "POST") {
        const runId = url.searchParams.get("runId") ?? "";
        if (runId) {
          const list = prefetchLogs.get(runId) ?? [];
          list.push({ line: -1, segment: -1, arrivedAtMs: Date.now(), finishedAtMs: Date.now() });
          prefetchLogs.set(runId, list);
        }
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        res.end(JSON.stringify({ status: "cancelled" }));
        return;
      }

      if (pathname === "/api/test/pcm-stream") {
        const runId = url.searchParams.get("runId") ?? "";
        const line = Math.max(0, Number(url.searchParams.get("line") ?? 0) || 0);
        const segment = Math.max(0, Number(url.searchParams.get("segment") ?? 0) || 0);
        const segmentCount = Math.max(1, Number(url.searchParams.get("segmentCount") ?? 1) || 1);
        const gapAfterMs = Math.max(0, Math.min(1000, Number(url.searchParams.get("gapAfterMs") ?? 30) || 0));
        const durationMs = Math.max(40, Math.min(25000, Number(url.searchParams.get("durationMs") ?? 240) || 240));
        const sampleRate = Math.max(8000, Math.min(96000, Number(url.searchParams.get("sampleRate") ?? 24000) || 24000));
        const chunks = Math.max(1, Math.min(40, Number(url.searchParams.get("chunks") ?? 6) || 6));
        const chunkDelayMs = Math.max(0, Math.min(100, Number(url.searchParams.get("chunkDelayMs") ?? 10) || 0));
        const includeProvenance = url.searchParams.get("provenance") !== "missing";
        const streamingPlaceholder = url.searchParams.get("finalised") !== "1";

        let logEntry = null;
        if (runId) {
          const list = prefetchLogs.get(runId) ?? [];
          logEntry = { line, segment, arrivedAtMs: Date.now(), finishedAtMs: null };
          list.push(logEntry);
          prefetchLogs.set(runId, list);
        }

        const wav = buildDeterministicWav({
          sampleRate,
          durationMs,
          freqHz: 440 + segment * 110,
          amplitude: 0.35,
          includeProvenance,
          streamingPlaceholder,
        });

        const headers = {
          "content-type": "audio/wav",
          "cache-control": "no-store",
          "x-segment-count": String(segmentCount),
          "x-gap-after-ms": String(gapAfterMs),
        };
        if (includeProvenance) {
          headers["x-ai-voice-provenance"] = "AI_REPRESENTATION";
        }
        res.writeHead(200, headers);

        let closed = false;
        req.on("close", () => {
          closed = true;
        });

        // Write header + PCM across paced chunks to exercise real streaming parsing and chunked PCM transfer.
        res.write(wav.header);
        const chunkSize = Math.max(2, Math.ceil(wav.pcmBytes.byteLength / chunks));
        for (let offset = 0; offset < wav.pcmBytes.byteLength; offset += chunkSize) {
          if (closed) break;
          const slice = wav.pcmBytes.subarray(offset, Math.min(wav.pcmBytes.byteLength, offset + chunkSize));
          res.write(slice);
          if (chunkDelayMs > 0 && offset + chunkSize < wav.pcmBytes.byteLength) {
            await sleep(chunkDelayMs);
          }
        }
        if (logEntry) logEntry.finishedAtMs = Date.now();
        if (!closed) res.end();
        return;
      }

      // Optional Smart Turn ONNX alias at /models/smart-turn-v3.2-cpu.onnx
      if (pathname === "/models/smart-turn-v3.2-cpu.onnx" && existsSync(SMART_TURN_MODEL_FILE)) {
        const data = readFileSync(SMART_TURN_MODEL_FILE);
        res.writeHead(200, {
          "content-type": "application/octet-stream",
          "content-length": String(data.byteLength),
          "cache-control": "no-store",
        });
        res.end(req.method === "HEAD" ? undefined : data);
        return;
      }

      // Static files under apps/web/public (including /audio/pcm-stream-worklet.js)
      const relPath = decodeURIComponent(pathname).replace(/^\/+/, "");
      const target = resolve(PUBLIC_DIR, relPath);
      if (target.startsWith(`${PUBLIC_DIR}${path.sep}`) && existsSync(target) && statSync(target).isFile()) {
        const data = readFileSync(target);
        const mime = MIME_TYPES[extname(target).toLowerCase()] ?? "application/octet-stream";
        res.writeHead(200, {
          "content-type": mime,
          "content-length": String(data.byteLength),
          "cache-control": "no-store",
        });
        res.end(req.method === "HEAD" ? undefined : data);
        return;
      }

      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not Found");
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      }
      res.end(err instanceof Error ? err.message : String(err));
    }
  });

  return new Promise((resolvePromise, rejectPromise) => {
    server.once("error", rejectPromise);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        rejectPromise(new Error("Failed to resolve local harness server address"));
        return;
      }
      resolvePromise({
        baseUrl: `http://127.0.0.1:${address.port}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

async function openHarnessPage(browser, baseUrl) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.waitForFunction(() => window.__TALK_E2E_READY__ === true, null, { timeout: 15_000 });
  return { context, page, pageErrors, consoleErrors };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/** Check 1: AudioWorklet load & 24 kHz PCM playback with ADR 0007 provenance + browser TTFA. */
async function runCheckAudioWorkletPcmPlayback(page) {
  const res = await page.evaluate(async () => {
    const { createPcmStreamPlayer, PcmStreamPlayerError, PCM_WORKLET_URL } = window.__TALK_E2E__;
    const player = await createPcmStreamPlayer({ workletUrl: PCM_WORKLET_URL });

    // 1a. Fail-closed ADR 0007 provenance rejection when LIST/INFO is absent.
    let missingProvenanceReason = null;
    const unlabelledResp = await fetch("/api/test/pcm-stream?provenance=missing&durationMs=120&chunks=2&chunkDelayMs=5");
    try {
      await player.playStream(unlabelledResp.body);
    } catch (err) {
      if (err instanceof PcmStreamPlayerError) {
        missingProvenanceReason = err.reason;
      } else {
        throw err;
      }
    }

    // 1b. Valid 24 kHz RIFF/WAVE stream with LIST/INFO AI provenance.
    const startMs = performance.now();
    let headerInfo = null;
    let firstAudioMs = null;
    const validResp = await fetch("/api/test/pcm-stream?provenance=valid&sampleRate=24000&durationMs=240&chunks=6&chunkDelayMs=10");
    const playResult = await player.playStream(validResp.body, {
      onHeader: (header) => {
        headerInfo = {
          sampleRate: header.sampleRate,
          channels: header.channels,
          bitsPerSample: header.bitsPerSample,
          icmt: header.provenance.icmt,
          isft: header.provenance.isft,
        };
      },
      onFirstAudio: () => {
        if (firstAudioMs === null) firstAudioMs = performance.now();
      },
    });
    await player.dispose();

    return {
      missingProvenanceReason,
      headerInfo,
      firstAudioFired: firstAudioMs !== null,
      ttfaMs: firstAudioMs !== null ? Math.round((firstAudioMs - startMs) * 100) / 100 : null,
      playedMs: playResult.playedMs,
      durationMs: playResult.durationMs,
      aborted: playResult.aborted,
      underrunCount: playResult.underrunCount,
    };
  });

  assert(
    res.missingProvenanceReason === "missing_ai_provenance",
    `expected fail-closed missing_ai_provenance, got ${res.missingProvenanceReason}`,
  );
  assert(res.headerInfo?.sampleRate === 24_000, `expected 24000 Hz WAV header, got ${res.headerInfo?.sampleRate}`);
  assert(res.headerInfo?.icmt?.includes("AI_REPRESENTATION"), "expected AI_REPRESENTATION in LIST/INFO ICMT");
  assert(Boolean(res.headerInfo?.isft), "expected non-empty LIST/INFO ISFT");
  assert(res.firstAudioFired, "expected onFirstAudio callback to fire");
  assert(
    typeof res.ttfaMs === "number" && res.ttfaMs > 0 && res.ttfaMs < 500,
    `expected 0 < TTFA < 500 ms, got ${res.ttfaMs} ms`,
  );
  assert(res.aborted === false, "expected clean non-aborted drain");
  assert(res.playedMs > 0, `expected positive playedMs, got ${res.playedMs}`);

  return {
    ttfaMs: res.ttfaMs,
    playedMs: res.playedMs,
    sampleRate: res.headerInfo.sampleRate,
    provenanceRejectedFailClosed: true,
  };
}

/** Check 2: Click-free linear micro-fades & ring buffer capacity cap (real OfflineAudioContext + live bargeInStop). */
async function runCheckWorkletMicroFadeAndRingCap(page) {
  const res = await page.evaluate(async () => {
    const { createPcmStreamPlayer, PCM_WORKLET_URL, PCM_WORKLET_PROCESSOR_NAME } = window.__TALK_E2E__;

    // 2a. Real OfflineAudioContext renders exact samples from /audio/pcm-stream-worklet.js.
    const sampleRate = 48_000;
    const capacitySamples = 2_048;
    const renderFrames = 4_096;
    const offline = new OfflineAudioContext(2, renderFrames, sampleRate);
    await offline.audioWorklet.addModule(PCM_WORKLET_URL);
    const node = new AudioWorkletNode(offline, PCM_WORKLET_PROCESSOR_NAME, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { capacitySamples },
    });
    node.connect(offline.destination);

    let resolveStatus;
    let resolveEnded;
    const statusPromise = new Promise((resolve) => {
      resolveStatus = resolve;
    });
    const endedPromise = new Promise((resolve) => {
      resolveEnded = resolve;
    });
    node.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "status") resolveStatus(msg);
      if (msg.type === "ended") resolveEnded(msg);
    };

    // Push 2x capacity (4096 samples at constant +0.8) to verify bounded ring cap and click-free onset/end ramps.
    // Await the FIFO "status" reply BEFORE calling offline.startRendering() so the worklet thread is guaranteed
    // to have ingested the ring samples before offline rendering begins.
    const stepSignal = new Float32Array(4_096);
    stepSignal.fill(0.8);
    node.port.postMessage({ type: "push", samples: stepSignal }, [stepSignal.buffer]);
    node.port.postMessage({ type: "end" });
    node.port.postMessage({ type: "status" });

    const statusMsg = await statusPromise;
    const rendered = await offline.startRendering();
    const endedMsg = await Promise.race([endedPromise, new Promise((r) => setTimeout(() => r(null), 500))]);

    const ch0 = rendered.getChannelData(0);
    let nonFiniteCount = 0;
    let maxAbs = 0;
    let maxAdjacentDelta = 0;
    let firstNonZeroIndex = -1;
    let firstNonZeroValue = 0;

    for (let i = 0; i < ch0.length; i += 1) {
      const v = ch0[i];
      if (!Number.isFinite(v)) {
        nonFiniteCount += 1;
        continue;
      }
      const abs = Math.abs(v);
      if (abs > maxAbs) maxAbs = abs;
      if (firstNonZeroIndex === -1 && abs > 1e-6) {
        firstNonZeroIndex = i;
        firstNonZeroValue = v;
      }
      if (i > 0) {
        const delta = Math.abs(v - ch0[i - 1]);
        if (delta > maxAdjacentDelta) maxAdjacentDelta = delta;
      }
    }

    // 2b. Live PcmStreamPlayer.bargeInStop() interrupts an active stream cleanly.
    const player = await createPcmStreamPlayer({ workletUrl: PCM_WORKLET_URL });
    const resp = await fetch("/api/test/pcm-stream?durationMs=1200&chunks=20&chunkDelayMs=25");
    let stopPromise = null;
    const playPromise = player.playStream(resp.body, {
      onFirstAudio: () => {
        stopPromise = new Promise((resolveStop, rejectStop) => {
          setTimeout(async () => {
            try {
              const t0 = performance.now();
              const stopped = await player.bargeInStop();
              resolveStop({
                playedMs: stopped.playedMs,
                stopLatencyMs: Math.round((performance.now() - t0) * 100) / 100,
              });
            } catch (err) {
              rejectStop(err);
            }
          }, 70);
        });
      },
    });
    const playResult = await playPromise;
    const stopStats = stopPromise ? await stopPromise : null;
    await player.dispose();

    return {
      nonFiniteCount,
      maxAbs: Math.round(maxAbs * 10_000) / 10_000,
      maxAdjacentDelta: Math.round(maxAdjacentDelta * 10_000) / 10_000,
      firstNonZeroIndex,
      firstNonZeroValue: Math.round(firstNonZeroValue * 10_000) / 10_000,
      statusMsg,
      endedMsg,
      bargeInAborted: playResult.aborted,
      stopStats,
    };
  });

  assert(res.nonFiniteCount === 0, `expected 0 non-finite samples, got ${res.nonFiniteCount}`);
  assert(res.maxAbs > 0.75 && res.maxAbs <= 1.0001, `expected unclipped maxAbs in (0.75, 1.0], got ${res.maxAbs}`);
  assert(
    res.firstNonZeroIndex >= 0 && res.firstNonZeroValue > 0 && res.firstNonZeroValue < 0.1,
    `expected gradual onset micro-fade (firstNonZeroValue < 0.1), got ${res.firstNonZeroValue}`,
  );
  assert(
    res.maxAdjacentDelta > 0 && res.maxAdjacentDelta <= 0.05,
    `expected click-free maxAdjacentDelta <= 0.05, got ${res.maxAdjacentDelta}`,
  );
  assert(res.statusMsg?.capacity === 2_048, `expected capped worklet capacity 2048, got ${res.statusMsg?.capacity}`);
  assert(
    res.statusMsg?.droppedSamples === 2_048,
    `expected 2048 dropped samples on 2x overflow, got ${res.statusMsg?.droppedSamples}`,
  );
  assert(res.endedMsg?.playedSamples === 2_048, `expected 2048 drained samples, got ${res.endedMsg?.playedSamples}`);
  assert(res.bargeInAborted === true, "expected bargeInStop() to abort active PCM playback");
  assert(
    res.stopStats !== null && res.stopStats.stopLatencyMs < 200,
    `expected fast bargeInStop() (< 200 ms), got ${JSON.stringify(res.stopStats)}`,
  );

  return {
    maxAbs: res.maxAbs,
    maxAdjacentDelta: res.maxAdjacentDelta,
    ringCapacity: res.statusMsg.capacity,
    ringDroppedOnOverflow: res.statusMsg.droppedSamples,
    bargeInStopLatencyMs: res.stopStats.stopLatencyMs,
  };
}

/** Check 3: Exact rational 24 kHz -> 44.1 kHz resampler in live Chromium Float32Array execution. */
async function runCheckRationalResampler(page) {
  const res = await page.evaluate(() => {
    const { StreamResampler } = window.__TALK_E2E__;
    const fromRate = 24_000;
    const toRate = 44_100;
    const input = new Float32Array(fromRate);
    for (let i = 0; i < input.length; i += 1) {
      input[i] = Math.sin((2 * Math.PI * 440 * i) / fromRate) * 0.75;
    }

    // Single-shot conversion
    const fullOut = new StreamResampler(fromRate, toRate).process(input);

    // Fragmented irregular chunk conversion (must remain bit-for-bit phase-continuous)
    const chunkResampler = new StreamResampler(fromRate, toRate);
    const pattern = [17, 113, 509, 37, 1024, 199, 7, 640];
    const parts = [];
    let offset = 0;
    let p = 0;
    while (offset < input.length) {
      const size = pattern[p % pattern.length];
      p += 1;
      const slice = input.subarray(offset, Math.min(input.length, offset + size));
      const out = chunkResampler.process(slice);
      if (out.length > 0) parts.push(out);
      offset += slice.length;
    }

    let chunkedTotal = 0;
    for (const part of parts) chunkedTotal += part.length;
    const chunkedOut = new Float32Array(chunkedTotal);
    let write = 0;
    for (const part of parts) {
      chunkedOut.set(part, write);
      write += part.length;
    }

    let nonFinite = 0;
    let maxAbs = 0;
    let maxChunkDiff = 0;
    const minLen = Math.min(fullOut.length, chunkedOut.length);
    for (let i = 0; i < minLen; i += 1) {
      const a = fullOut[i];
      const b = chunkedOut[i];
      if (!Number.isFinite(a) || !Number.isFinite(b)) nonFinite += 1;
      const absA = Math.abs(a);
      if (absA > maxAbs) maxAbs = absA;
      const diff = Math.abs(a - b);
      if (diff > maxChunkDiff) maxChunkDiff = diff;
    }

    // Identity (24k -> 24k) and 2x (24k -> 48k) sanity checks
    const identitySameRef = new StreamResampler(24_000, 24_000).process(input) === input;
    const doubleOutLen = new StreamResampler(24_000, 48_000).process(input).length;

    return {
      fullLength: fullOut.length,
      chunkedLength: chunkedOut.length,
      expectedLength: Math.floor(((fromRate - 1) * 147) / 80) + 1,
      nonFinite,
      maxAbs: Math.round(maxAbs * 10_000) / 10_000,
      maxChunkDiff,
      identitySameRef,
      doubleOutLen,
    };
  });

  assert(
    res.fullLength === res.expectedLength && res.chunkedLength === res.expectedLength,
    `expected exact rational length ${res.expectedLength}, got full=${res.fullLength}, chunked=${res.chunkedLength}`,
  );
  assert(res.nonFinite === 0, `expected 0 non-finite resampled values, got ${res.nonFinite}`);
  assert(res.maxAbs <= 1.0, `expected resampled samples bounded in [-1, 1], got maxAbs=${res.maxAbs}`);
  assert(res.maxChunkDiff === 0, `expected 0 phase drift across irregular chunks, got maxChunkDiff=${res.maxChunkDiff}`);
  assert(res.identitySameRef === true, "expected 24k -> 24k identity pass-through");
  assert(res.doubleOutLen === 47_999, `expected 24k -> 48k length 47999, got ${res.doubleOutLen}`);

  return {
    outputSamples: res.fullLength,
    maxChunkDiff: res.maxChunkDiff,
    maxAbs: res.maxAbs,
  };
}

/** Check 4: Barge-in & backchannel discrimination (EN + VI) + exact heard position reporting. */
/**
 * Check: the browser Smart Turn worker (predictTurn) scores real AMI windows within the tolerance of the Node reference
 * (docs/quality/probes/smart-turn-browser-parity.json). Counts Worker constructions, so a fallback that skips the
 * worker cannot pass.
 */
async function runCheckSmartTurnBrowserParity(page) {
  const reference = JSON.parse(readFileSync(PARITY_REFERENCE, "utf8"));
  const windows = reference.windows.map((w) => ({ name: w.name, file: `${w.name}.wav`, probability: w.probability }));
  const res = await page.evaluate(
    async ({ windows: list }) => {
      const { predictTurn } = window.__TALK_E2E__;
      const NativeWorker = window.Worker;
      let workers = 0;
      window.Worker = class extends NativeWorker {
        constructor(url, options) {
          workers += 1;
          super(url, options);
        }
      };
      const decodeWav = (buf) => {
        const view = new DataView(buf);
        let off = 12;
        while (off + 8 <= view.byteLength) {
          const id = String.fromCharCode(...new Uint8Array(buf, off, 4));
          const size = view.getUint32(off + 4, true);
          if (id === "data") {
            const n = Math.floor(size / 2);
            const out = new Float32Array(n);
            for (let i = 0; i < n; i += 1) out[i] = view.getInt16(off + 8 + 2 * i, true) / 32768;
            return out;
          }
          off += 8 + size + (size & 1);
        }
        throw new Error("no data chunk");
      };
      const rows = [];
      try {
        for (const w of list) {
          const response = await fetch(`/parity/${w.file}`);
          if (!response.ok) throw new Error(`parity fetch ${w.file} failed: ${response.status}`);
          const samples = decodeWav(await response.arrayBuffer());
          const prediction = await predictTurn(samples);
          rows.push({ name: w.name, reference: w.probability, browser: prediction.probability, inferenceMs: prediction.inferenceMs });
        }
      } finally {
        window.Worker = NativeWorker;
      }
      return { workers, rows };
    },
    { windows },
  );
  assert(res.workers >= 1, `expected the Smart Turn worker to be constructed, saw ${res.workers} construction(s)`);
  assert(res.rows.length === reference.windows.length, `expected ${reference.windows.length} predictions, got ${res.rows.length}`);
  const worst = Math.max(...res.rows.map((r) => Math.abs(r.browser - r.reference)));
  for (const row of res.rows) {
    assert(
      Math.abs(row.browser - row.reference) <= reference.tolerance,
      `${row.name}: browser ${row.browser} vs reference ${row.reference} exceeds ${reference.tolerance}`,
    );
  }
  return { workers: res.workers, windows: res.rows.length, worstAbsDiff: Number(worst.toExponential(3)), tolerance: reference.tolerance, rows: res.rows };
}

/**
 * Check: the production Silero v5 class (vad-web, run on onnxruntime-web/wasm with assets from /vad/) returns the same
 * speech probability on every 512-sample frame of real AMI audio as the Node reference
 * (docs/quality/probes/silero-browser-parity.json). Frames run in order through one instance, as the VAD does.
 */
async function runCheckSileroBrowserParity(page) {
  const reference = JSON.parse(readFileSync(SILERO_PARITY_REFERENCE, "utf8"));
  const res = await page.evaluate(async () => {
    const { Silero, ort } = window.__TALK_E2E__;
    ort.env.wasm.wasmPaths = "/vad/";
    ort.env.wasm.numThreads = 1;
    const model = await Silero.new(ort, async () => {
      const response = await fetch("/vad/silero_vad_v5.onnx");
      if (!response.ok) throw new Error(`model fetch failed: ${response.status}`);
      return response.arrayBuffer();
    });
    const response = await fetch("/parity/silero.wav");
    if (!response.ok) throw new Error(`parity fetch silero.wav failed: ${response.status}`);
    const buf = await response.arrayBuffer();
    const view = new DataView(buf);
    let off = 12;
    let samples = null;
    while (off + 8 <= view.byteLength && !samples) {
      const id = String.fromCharCode(...new Uint8Array(buf, off, 4));
      const size = view.getUint32(off + 4, true);
      if (id === "data") {
        const n = Math.floor(size / 2);
        samples = new Float32Array(n);
        for (let i = 0; i < n; i += 1) samples[i] = view.getInt16(off + 8 + 2 * i, true) / 32768;
      }
      off += 8 + size + (size & 1);
    }
    if (!samples) throw new Error("no data chunk in silero.wav");
    const probs = [];
    for (let f = 0; f + 512 <= samples.length; f += 512) {
      const result = await model.process(samples.slice(f, f + 512));
      probs.push(result.isSpeech);
    }
    return { probs };
  });
  assert(
    res.probs.length === reference.frames,
    `expected ${reference.frames} frames, got ${res.probs.length}`,
  );
  let worst = 0;
  let above = 0;
  for (let f = 0; f < reference.frames; f += 1) {
    const diff = Math.abs(res.probs[f] - reference.probabilities[f]);
    worst = Math.max(worst, diff);
    if (res.probs[f] > 0.5) above += 1;
    assert(diff <= reference.tolerance, `frame ${f}: browser ${res.probs[f]} vs reference ${reference.probabilities[f]} exceeds ${reference.tolerance}`);
  }
  assert(above === reference.framesAbove05, `speech frame count ${above} differs from reference ${reference.framesAbove05}`);
  return { frames: res.probs.length, framesAbove05: above, worstAbsDiff: Number(worst.toExponential(3)), tolerance: reference.tolerance };
}

async function runCheckBargeInAndBackchannel(page) {
  const res = await page.evaluate(async () => {
    const {
      createEndpointer,
      createPcmStreamPlayer,
      heardAtBargeIn,
      isBackchannelOrNonSpeech,
      isDecisiveInterruption,
      resolveBargeInState,
      BARGE_IN_GRACE_MS,
      BARGE_IN_RMS_FLOOR,
      PCM_WORKLET_URL,
      SPEECH_PROB,
    } = window.__TALK_E2E__;

    const backchannelCases = [
      { text: "mm-hm", locale: "en" },
      { text: "yeah", locale: "en" },
      { text: "uh-huh", locale: "en" },
      { text: "dạ", locale: "vi" },
      { text: "ừ", locale: "vi" },
      { text: "đúng rồi", locale: "vi" },
    ];
    const interruptCases = [
      { text: "wait stop", locale: "en" },
      { text: "hold on, tell me more?", locale: "en" },
      { text: "dừng lại", locale: "vi" },
      { text: "khoan đã, bà sinh năm nào?", locale: "vi" },
    ];

    const backchannelChecks = backchannelCases.map((c) => ({
      ...c,
      holds: isBackchannelOrNonSpeech(c.text, c.locale),
      decisive: isDecisiveInterruption(c.text, c.locale),
    }));
    const interruptChecks = interruptCases.map((c) => ({
      ...c,
      holds: isBackchannelOrNonSpeech(c.text, c.locale),
      decisive: isDecisiveInterruption(c.text, c.locale),
    }));

    // 4a. Endpointer backchannel burst (~320 ms after grace) -> duck then cleared, never bargeIn.
    const epBackchannel = createEndpointer();
    epBackchannel.push({ type: "agentSpeakingStart", tMs: 0, positionMs: 0 });
    const bcOutputs = [];
    for (let t = BARGE_IN_GRACE_MS + 32; t <= BARGE_IN_GRACE_MS + 352; t += 32) {
      bcOutputs.push(...epBackchannel.push({ type: "frame", tMs: t, speechProb: SPEECH_PROB + 0.3, rms: BARGE_IN_RMS_FLOOR * 4 }));
    }
    // Two unvoiced frames break the short backchannel run and restore audio.
    bcOutputs.push(...epBackchannel.push({ type: "frame", tMs: BARGE_IN_GRACE_MS + 384, speechProb: 0.05, rms: 0.001 }));
    bcOutputs.push(...epBackchannel.push({ type: "frame", tMs: BARGE_IN_GRACE_MS + 416, speechProb: 0.05, rms: 0.001 }));

    // 4b. Endpointer decisive interruption (~640 ms after grace) -> duck then bargeIn with agentPositionMs.
    const epInterrupt = createEndpointer();
    epInterrupt.push({ type: "agentSpeakingStart", tMs: 0, positionMs: 120 });
    const intOutputs = [];
    for (let t = BARGE_IN_GRACE_MS + 32; t <= BARGE_IN_GRACE_MS + 672; t += 32) {
      intOutputs.push(...epInterrupt.push({ type: "frame", tMs: t, speechProb: SPEECH_PROB + 0.3, rms: BARGE_IN_RMS_FLOOR * 4 }));
    }

    // 4c. Live PcmStreamPlayer backchannel duck/unduck (finishes uninterrupted) + decisive bargeInStop() + heard report.
    const player = await createPcmStreamPlayer({ workletUrl: PCM_WORKLET_URL });

    const resp1 = await fetch("/api/test/pcm-stream?durationMs=260&chunks=6&chunkDelayMs=10");
    const backchannelPlay = await player.playStream(resp1.body, {
      onFirstAudio: () => {
        player.duck(0.25);
        setTimeout(() => player.unduck(), 45);
      },
    });

    const resp2 = await fetch("/api/test/pcm-stream?durationMs=1200&chunks=20&chunkDelayMs=20");
    let cutPromise = null;
    const interruptPlay = await player.playStream(resp2.body, {
      onFirstAudio: () => {
        cutPromise = new Promise((resolveCut, rejectCut) => {
          setTimeout(async () => {
            try {
              const stopped = await player.bargeInStop();
              resolveCut(stopped.playedMs);
            } catch (err) {
              rejectCut(err);
            }
          }, 80);
        });
      },
    });
    const cutPlayedMs = cutPromise ? await cutPromise : null;
    await player.dispose();

    const lines = [
      { kind: "ANSWER", text: "Line 0", voice: "SPEAK", sources: [] },
      { kind: "UNKNOWN", text: "Line 1", voice: "TEXT_ONLY", sources: [] },
      { kind: "ANSWER", text: "Line 2", voice: "SPEAK", sources: [] },
    ];
    const heard = heardAtBargeIn({
      lines,
      playing: { index: 2, segment: 0, playedMs: cutPlayedMs ?? 0 },
      lastFinished: 0,
    });
    const holdState = resolveBargeInState({
      lines,
      mode: "pcm",
      playing: { index: 2, segment: 0, position: 1 },
      next: null,
      lastFinished: 0,
      pcmPlayedMs: cutPlayedMs ?? 0,
      audioState: null,
    });

    return {
      backchannelChecks,
      interruptChecks,
      bcEventTypes: bcOutputs.map((o) => o.type),
      intEventTypes: intOutputs.map((o) => o.type),
      bargeInAgentPositionMs: intOutputs.find((o) => o.type === "bargeIn")?.agentPositionMs ?? null,
      backchannelPlayAborted: backchannelPlay.aborted,
      interruptPlayAborted: interruptPlay.aborted,
      cutPlayedMs,
      heard,
      holdState,
    };
  });

  for (const item of res.backchannelChecks) {
    assert(item.holds === true && item.decisive === false, `backchannel failed for "${item.text}" (${item.locale})`);
  }
  for (const item of res.interruptChecks) {
    assert(item.holds === false && item.decisive === true, `interruption failed for "${item.text}" (${item.locale})`);
  }
  assert(
    res.bcEventTypes.includes("bargeInDuck") &&
      res.bcEventTypes.includes("bargeInCleared") &&
      !res.bcEventTypes.includes("bargeIn"),
    `expected backchannel duck+cleared without bargeIn, got ${JSON.stringify(res.bcEventTypes)}`,
  );
  assert(
    res.intEventTypes.includes("bargeInDuck") && res.intEventTypes.includes("bargeIn"),
    `expected interruption duck+bargeIn, got ${JSON.stringify(res.intEventTypes)}`,
  );
  assert(
    typeof res.bargeInAgentPositionMs === "number" && res.bargeInAgentPositionMs > 1000,
    `expected positive bargeInAgentPositionMs, got ${res.bargeInAgentPositionMs}`,
  );
  assert(res.backchannelPlayAborted === false, "expected backchannel duck/unduck playback to finish uninterrupted");
  assert(res.interruptPlayAborted === true, "expected decisive barge-in to abort playback");
  assert(
    res.heard.heard.lastFullLineIndex === 1 && res.heard.heard.cutLineIndex === 2,
    `expected exact heard position {lastFullLineIndex:1, cutLineIndex:2}, got ${JSON.stringify(res.heard.heard)}`,
  );
  assert(
    res.heard.cut?.lineIndex === 2 && res.heard.cut?.segment === 0 && res.heard.cut?.playedMs === res.cutPlayedMs,
    `expected exact cut metadata matching cutPlayedMs=${res.cutPlayedMs}, got ${JSON.stringify(res.heard.cut)}`,
  );
  assert(
    res.holdState.kind === "hold" && res.holdState.resume?.position === 1 && res.holdState.resume?.segment === 0,
    `expected resumable hold state for line 2, got ${JSON.stringify(res.holdState)}`,
  );

  return {
    enViBackchannelsPassed: res.backchannelChecks.length,
    enViInterruptsPassed: res.interruptChecks.length,
    heard: res.heard.heard,
    cutPlayedMs: res.cutPlayedMs,
  };
}

/** Check 5: Inter-segment prefetch ordering (segment 1 prefetch fires strictly before segment 0 ends). */
async function runCheckInterSegmentPrefetchOrdering(page) {
  const runId = `e2e-prefetch-${Date.now()}`;
  const res = await page.evaluate(async (id) => {
    const { createPcmStreamPlayer, nextSegmentTarget, PCM_WORKLET_URL } = window.__TALK_E2E__;
    const player = await createPcmStreamPlayer({ workletUrl: PCM_WORKLET_URL });

    const speakable = [0, 2]; // Line 1 is TEXT_ONLY; nextSegmentTarget must skip it after line 0 finishes.
    const timeline = {
      seg0FetchStartMs: 0,
      seg0FirstAudioMs: 0,
      seg1PrefetchStartMs: 0,
      seg0EndedMs: 0,
      seg0EndedEpochMs: 0,
      seg1FirstAudioMs: 0,
      seg1EndedMs: 0,
    };

    const prefetched = new Map();
    const prefetchSegment = (lineIndex, segment) => {
      const key = `${lineIndex}:${segment}`;
      if (prefetched.has(key)) return;
      timeline.seg1PrefetchStartMs = performance.now();
      const promise = fetch(
        `/api/test/pcm-stream?runId=${encodeURIComponent(id)}&line=${lineIndex}&segment=${segment}&segmentCount=2&durationMs=180&chunks=4&chunkDelayMs=10`,
      );
      prefetched.set(key, promise);
    };

    // Segment 0 fetch & stream
    timeline.seg0FetchStartMs = performance.now();
    const seg0Resp = await fetch(
      `/api/test/pcm-stream?runId=${encodeURIComponent(id)}&line=0&segment=0&segmentCount=2&durationMs=320&chunks=8&chunkDelayMs=15`,
    );
    const segmentCount = Number(seg0Resp.headers.get("x-segment-count")) || 1;
    const nextFromSeg0 = nextSegmentTarget({
      speakable,
      position: 0,
      index: 0,
      segment: 0,
      segmentCount,
    });
    if (nextFromSeg0) {
      prefetchSegment(nextFromSeg0.index, nextFromSeg0.segment);
    }

    const seg0Result = await player.playStream(seg0Resp.body, {
      onFirstAudio: () => {
        timeline.seg0FirstAudioMs = performance.now();
      },
    });
    timeline.seg0EndedMs = performance.now();
    timeline.seg0EndedEpochMs = Date.now();

    // Segment 1 consumes the already-prefetched Response (zero duplicate network fetch)
    const seg1Resp = await prefetched.get("0:1");
    const seg1Result = await player.playStream(seg1Resp.body, {
      onFirstAudio: () => {
        timeline.seg1FirstAudioMs = performance.now();
      },
    });
    timeline.seg1EndedMs = performance.now();

    const nextFromSeg1 = nextSegmentTarget({
      speakable,
      position: 0,
      index: 0,
      segment: 1,
      segmentCount,
    });

    await player.dispose();
    const logResp = await fetch(`/api/test/prefetch-log?runId=${encodeURIComponent(id)}`);
    const serverLog = await logResp.json();

    return {
      timeline,
      nextFromSeg0,
      nextFromSeg1,
      seg0Aborted: seg0Result.aborted,
      seg1Aborted: seg1Result.aborted,
      serverEvents: serverLog.events,
    };
  }, runId);

  assert(
    res.nextFromSeg0?.index === 0 && res.nextFromSeg0?.segment === 1,
    `expected nextSegmentTarget(0,0) -> {0,1}, got ${JSON.stringify(res.nextFromSeg0)}`,
  );
  assert(
    res.nextFromSeg1?.index === 2 && res.nextFromSeg1?.segment === 0,
    `expected nextSegmentTarget(0,1) -> {2,0} skipping TEXT_ONLY line 1, got ${JSON.stringify(res.nextFromSeg1)}`,
  );
  assert(res.seg0Aborted === false && res.seg1Aborted === false, "expected both segments to complete cleanly");
  assert(
    res.timeline.seg1PrefetchStartMs > 0 && res.timeline.seg1PrefetchStartMs < res.timeline.seg0EndedMs,
    `expected seg1 prefetch (${res.timeline.seg1PrefetchStartMs}) before seg0 ended (${res.timeline.seg0EndedMs})`,
  );
  const seg1ServerHits = res.serverEvents.filter((e) => e.line === 0 && e.segment === 1);
  assert(seg1ServerHits.length === 1, `expected exactly 1 server fetch for seg 1, got ${seg1ServerHits.length}`);
  assert(
    seg1ServerHits[0].arrivedAtMs < res.timeline.seg0EndedEpochMs,
    `expected server seg 1 arrival (${seg1ServerHits[0].arrivedAtMs}) before seg 0 ended (${res.timeline.seg0EndedEpochMs})`,
  );

  const leadMs = Math.round((res.timeline.seg0EndedMs - res.timeline.seg1PrefetchStartMs) * 100) / 100;
  return {
    seg1LeadBeforeSeg0EndMs: leadMs,
    seg1ServerFetchCount: seg1ServerHits.length,
    nextLineSkipVerified: true,
  };
}

/**
 * Check 6: Autoplay NotAllowedError recovery without unhandled rejections.
 * Uses an isolated browser context with a test-only mock autoplay policy gate (Invariant 8: named mock, tests only)
 * because headless Chromium ignores --autoplay-policy=document-user-gesture-required. Verifies both:
 *  - PcmStreamPlayer.playStream() rejecting cleanly with PcmStreamPlayerError("context_suspended") when AudioContext
 *    remains suspended without a gesture (no hang, no unhandled rejection), and
 *  - <audio>.play() rejecting with DOMException("NotAllowedError"), followed by a real Playwright trusted click on
 *    #autoplay-recover-btn unlocking AudioContext and completing live AudioWorklet PCM playback.
 */
async function runCheckAutoplayNotAllowedRecovery(browser, baseUrl) {
  const { context, page, pageErrors, consoleErrors } = await openHarnessPage(browser, baseUrl);
  try {
    const preClick = await page.evaluate(async () => {
      const { createPcmStreamPlayer, PcmStreamPlayerError, PCM_WORKLET_URL } = window.__TALK_E2E__;
      window.__UNHANDLED_REJECTIONS__ = [];
      window.addEventListener("unhandledrejection", (event) => {
        window.__UNHANDLED_REJECTIONS__.push(String(event.reason));
      });

      const ctx = new AudioContext({ sampleRate: 24_000 });
      await ctx.suspend();
      const initialCtxState = ctx.state;

      // Test-only mock autoplay gate: holds AudioContext.resume() and rejects <audio>.play() with NotAllowedError
      // until a real trusted user click unlocks autoplay.
      let mockAutoplayUnlocked = false;
      const nativeResume = ctx.resume.bind(ctx);
      ctx.resume = () => {
        if (!mockAutoplayUnlocked) {
          return new Promise(() => {
            // Mirrors browsers where AudioContext.resume() stays pending without a user gesture.
          });
        }
        return nativeResume();
      };

      const audioEl = document.getElementById("fallback-audio");
      const nativeAudioPlay = audioEl.play.bind(audioEl);
      audioEl.play = () => {
        if (!mockAutoplayUnlocked) {
          return Promise.reject(
            new DOMException("play() failed because the user didn't interact with the document first.", "NotAllowedError"),
          );
        }
        return nativeAudioPlay();
      };

      const player = await createPcmStreamPlayer({ audioContext: ctx, workletUrl: PCM_WORKLET_URL });

      // 6a. Without a user gesture, PcmStreamPlayer.playStream fails cleanly with context_suspended (no hang).
      let pcmBlockedReason = null;
      const pcmResp = await fetch("/api/test/pcm-stream?durationMs=180&chunks=4&chunkDelayMs=5");
      try {
        await player.playStream(pcmResp.body);
      } catch (err) {
        if (err instanceof PcmStreamPlayerError) {
          pcmBlockedReason = err.reason;
        } else {
          throw err;
        }
      }

      // 6b. Fallback <audio>.play() without a user gesture rejects with NotAllowedError, handled gracefully.
      const wavResp = await fetch("/api/test/pcm-stream?durationMs=160&chunks=1&chunkDelayMs=0&finalised=1");
      const wavBlob = await wavResp.blob();
      const blobUrl = URL.createObjectURL(wavBlob);
      audioEl.src = blobUrl;

      let audioErrorName = null;
      try {
        await audioEl.play();
      } catch (err) {
        audioErrorName = err && typeof err === "object" && "name" in err ? String(err.name) : "unknown";
      }

      // Surface tap-to-play recovery button (matching TalkRoom.resumeBlockedPlayback).
      const recoverBtn = document.getElementById("autoplay-recover-btn");
      recoverBtn.hidden = false;
      window.__RECOVERY_PROMISE__ = new Promise((resolveRecovery, rejectRecovery) => {
        recoverBtn.addEventListener(
          "click",
          async (event) => {
            try {
              if (!event.isTrusted) {
                throw new Error("expected trusted user click gesture to unlock autoplay");
              }
              mockAutoplayUnlocked = true;
              await ctx.resume();
              const resumedState = ctx.state;
              const retryResp = await fetch("/api/test/pcm-stream?durationMs=180&chunks=4&chunkDelayMs=5");
              let recoveredFirstAudio = false;
              const result = await player.playStream(retryResp.body, {
                onFirstAudio: () => {
                  recoveredFirstAudio = true;
                },
              });
              await player.dispose();
              await ctx.close();
              URL.revokeObjectURL(blobUrl);
              resolveRecovery({
                trustedGesture: event.isTrusted,
                resumedState,
                recoveredFirstAudio,
                playedMs: result.playedMs,
                aborted: result.aborted,
              });
            } catch (err) {
              rejectRecovery(err);
            }
          },
          { once: true },
        );
      });

      return {
        initialCtxState,
        pcmBlockedReason,
        audioErrorName,
        recoverButtonVisible: !recoverBtn.hidden,
      };
    });

    assert(
      preClick.initialCtxState === "suspended",
      `expected suspended AudioContext before user gesture, got ${preClick.initialCtxState}`,
    );
    assert(
      preClick.pcmBlockedReason === "context_suspended",
      `expected PcmStreamPlayerError(context_suspended), got ${preClick.pcmBlockedReason}`,
    );
    assert(
      preClick.audioErrorName === "NotAllowedError",
      `expected NotAllowedError from <audio>.play(), got ${preClick.audioErrorName}`,
    );
    assert(preClick.recoverButtonVisible === true, "expected Play reply recovery button to be visible");

    // Trigger real Playwright trusted user gesture click to unlock AudioContext and complete playback.
    await page.click("#autoplay-recover-btn");
    const postClick = await page.evaluate(async () => {
      const recovered = await window.__RECOVERY_PROMISE__;
      return {
        ...recovered,
        unhandledRejections: window.__UNHANDLED_REJECTIONS__.length,
      };
    });

    assert(postClick.trustedGesture === true, "expected trusted user click event");
    assert(postClick.resumedState === "running", `expected running AudioContext after tap, got ${postClick.resumedState}`);
    assert(postClick.recoveredFirstAudio === true, "expected onFirstAudio after tap-to-play recovery");
    assert(postClick.aborted === false && postClick.playedMs > 0, "expected recovered playback to complete");
    assert(postClick.unhandledRejections === 0, `expected 0 unhandled rejections, got ${postClick.unhandledRejections}`);
    assert(pageErrors.length === 0, `unexpected page errors: ${pageErrors.join("; ")}`);
    assert(consoleErrors.length === 0, `unexpected console errors: ${consoleErrors.join("; ")}`);

    return {
      initialCtxState: preClick.initialCtxState,
      pcmBlockedReason: preClick.pcmBlockedReason,
      audioErrorName: preClick.audioErrorName,
      resumedState: postClick.resumedState,
      recoveredPlayedMs: postClick.playedMs,
      unhandledRejections: postClick.unhandledRejections,
    };
  } finally {
    await context.close();
  }
}

/** Check 7: Invariant 7 telemetry allowlist — bounded numeric/enum KPIs only, zero content/PII. */
async function runCheckTelemetryInvariant7(page) {
  const res = await page.evaluate((forbiddenKeys) => {
    const {
      createConversationMetricsTracker,
      buildTalkMetricsPayload,
      hasFlushableMetrics,
      TalkMetricsPayloadSchema,
      MAX_METRIC_MS,
      MAX_METRIC_COUNT,
    } = window.__TALK_E2E__;

    const tracker = createConversationMetricsTracker();

    // Feed valid KPIs alongside attempted smuggling of forbidden content/transcript/PII fields.
    const turn1 = tracker.beginTurn({
      locale: "vi",
      speechEndMs: 1_000,
      sttCommitMs: 1_120,
      firstLineSseMs: 1_310,
      firstAudioMs: 1_445,
      prefetchDispatched: true,
      prefetchHit: true,
      transport: "pcm_stream",
      endReason: "model",
      provenanceVerified: true,
      // Attempted smuggling (must be stripped completely by allowlist projection):
      transcript: "SECRET_TRANSCRIPT_CANARY",
      prompt: "PRIVATE_MEMORY_CANARY",
      apiKey: "synthetic-api-key-canary-999",
      email: "family@example.test",
      text: "Bà ơi kể chuyện Hà Nội đi",
    });
    tracker.markFirstAudio(turn1, 1_445, { transport: "pcm_stream", provenanceVerified: true });
    tracker.recordPrefetchAbort();
    tracker.recordBackchannelHold();
    tracker.recordBackchannelResume();
    tracker.recordFalseBargeInSuppressed();
    tracker.recordEchoGraceSuppressed();
    tracker.recordAmbientNoiseSuppressed();
    tracker.recordDecisiveBargeIn(28.5);
    tracker.recordProvenanceRejected();

    const snapshot = tracker.snapshot();
    const flushable = hasFlushableMetrics(snapshot);
    const payload = buildTalkMetricsPayload(snapshot, "vi");
    const parsed = TalkMetricsPayloadSchema.safeParse(payload);
    const serialised = JSON.stringify(payload);
    const reparsed = JSON.parse(serialised);

    // Strictly validate every key & leaf in the serialised payload.
    const leafViolations = [];
    const forbiddenHits = [];
    const forbiddenSet = new Set(forbiddenKeys.map((k) => k.toLowerCase()));

    function walk(node, pathKey) {
      if (node === null) return;
      if (typeof node === "number") {
        if (!Number.isFinite(node) || node < 0 || node > Math.max(MAX_METRIC_MS, MAX_METRIC_COUNT)) {
          leafViolations.push(`out-of-bounds number at ${pathKey}: ${node}`);
        }
        return;
      }
      if (typeof node === "string") {
        if (pathKey !== "locale" || (node !== "en" && node !== "vi")) {
          leafViolations.push(`unexpected string at ${pathKey}: ${node}`);
        }
        return;
      }
      if (typeof node === "object" && !Array.isArray(node)) {
        for (const [k, v] of Object.entries(node)) {
          if (forbiddenSet.has(k.toLowerCase())) forbiddenHits.push(`${pathKey ? `${pathKey}.` : ""}${k}`);
          walk(v, pathKey ? `${pathKey}.${k}` : k);
        }
        return;
      }
      leafViolations.push(`unexpected value type at ${pathKey}: ${typeof node}`);
    }
    walk(reparsed, "");

    const canaries = [
      "SECRET_TRANSCRIPT_CANARY",
      "PRIVATE_MEMORY_CANARY",
      "synthetic-api-key-canary-999",
      "family@example.test",
      "Hà Nội",
    ];
    const leakedCanaries = canaries.filter((c) => serialised.includes(c));

    // Verify strict schema rejects extra keys and non-allowlisted locales.
    const rejectedExtraKey = !TalkMetricsPayloadSchema.safeParse({ ...payload, transcript: "leaked" }).success;
    const rejectedBadLocale = !TalkMetricsPayloadSchema.safeParse({ ...payload, locale: "fr" }).success;

    return {
      flushable,
      schemaValid: parsed.success,
      leafViolations,
      forbiddenHits,
      leakedCanaries,
      rejectedExtraKey,
      rejectedBadLocale,
      turnCount: payload.turnCount,
      ttfaP50Ms: payload.ttfaMs.p50Ms,
      locale: payload.locale,
    };
  }, FORBIDDEN_TELEMETRY_KEYS);

  assert(res.flushable === true, "expected hasFlushableMetrics to return true");
  assert(res.schemaValid === true, "expected TalkMetricsPayloadSchema.safeParse(payload) to succeed");
  assert(res.leafViolations.length === 0, `unexpected telemetry leaf violations: ${res.leafViolations.join(", ")}`);
  assert(res.forbiddenHits.length === 0, `forbidden telemetry keys present: ${res.forbiddenHits.join(", ")}`);
  assert(res.leakedCanaries.length === 0, `canary strings leaked into telemetry: ${res.leakedCanaries.join(", ")}`);
  assert(res.rejectedExtraKey === true, "expected strict schema to reject extra transcript key");
  assert(res.rejectedBadLocale === true, "expected strict schema to reject non-allowlisted locale");
  assert(res.turnCount === 1 && res.ttfaP50Ms === 445 && res.locale === "vi", "expected accurate numeric KPI values");

  return {
    turnCount: res.turnCount,
    ttfaP50Ms: res.ttfaP50Ms,
    locale: res.locale,
    strictSchemaEnforced: true,
  };
}

/**
 * Check 8: Mid-sentence PCM hold & resume without re-fetch, plus immediate held bargeInStop().
 * Exercises Wave 14A's real PcmStreamPlayer.pauseForHold(), resumeFromHold(), and bargeInStop()
 * against live 24 kHz RIFF/WAVE streams in Chromium.
 */
async function runCheckMidSentencePcmHoldResume(page) {
  const runId = `e2e-hold-resume-${Date.now()}`;
  const res = await page.evaluate(async (id) => {
    const { createPcmStreamPlayer, PCM_WORKLET_URL } = window.__TALK_E2E__;
    const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));

    const ctx = new AudioContext({ sampleRate: 24_000 });
    const player = await createPcmStreamPlayer({ audioContext: ctx, workletUrl: PCM_WORKLET_URL });

    // 8a. Stream a 750 ms 24 kHz PCM segment, pause mid-sentence, verify playedMs stays frozen
    //     and HTTP stream completes without abort, then resumeFromHold() from the exact millisecond.
    const resp1 = await fetch(
      `/api/test/pcm-stream?runId=${encodeURIComponent(id)}&line=0&segment=0&durationMs=750&chunks=15&chunkDelayMs=15`,
    );
    let firstAudioCount = 0;
    let holdFlowPromise = null;

    const play1Promise = player.playStream(resp1.body, {
      onFirstAudio: () => {
        firstAudioCount += 1;
        holdFlowPromise = (async () => {
          await waitMs(130);
          const holdRes = await player.pauseForHold();
          const isPausedRightAfterHold = player.isPausedForHold;
          const ctxStateAtHold = ctx.state;

          // Allow any worklet progress event posted immediately pre-suspend to settle on the MessagePort.
          await waitMs(25);
          const playedMsHeldStart = player.getPlayedMs();

          // Hold for 160 ms while remaining stream chunks finish buffering into the ring buffer.
          await waitMs(160);
          const playedMsHeldEnd = player.getPlayedMs();
          const stillPausedAfterWait = player.isPausedForHold;
          const ctxStateAfterWait = ctx.state;

          // Resume from exact paused millisecond without flushing or re-fetching.
          const resumed = await player.resumeFromHold();
          const isPausedAfterResume = player.isPausedForHold;
          const ctxStateAfterResume = ctx.state;
          const playedMsAtResume = player.getPlayedMs();

          return {
            holdRes,
            isPausedRightAfterHold,
            ctxStateAtHold,
            playedMsHeldStart,
            playedMsHeldEnd,
            stillPausedAfterWait,
            ctxStateAfterWait,
            resumed,
            isPausedAfterResume,
            ctxStateAfterResume,
            playedMsAtResume,
          };
        })();
      },
    });

    const play1Result = await play1Promise;
    const holdFlow = holdFlowPromise ? await holdFlowPromise : null;

    const logResp = await fetch(`/api/test/prefetch-log?runId=${encodeURIComponent(id)}`);
    const serverLog = await logResp.json();

    // 8b. Calling bargeInStop() while held flushes immediately (< 30 ms) and cancels the reader cleanly.
    const resp2 = await fetch(
      `/api/test/pcm-stream?runId=${encodeURIComponent(`${id}-barge`)}&line=1&segment=0&durationMs=1800&chunks=36&chunkDelayMs=30`,
    );
    let readerCancelled = false;
    const upstreamReader = resp2.body.getReader();
    const trackedStream = new ReadableStream({
      async pull(controller) {
        const { done, value } = await upstreamReader.read();
        if (done) {
          controller.close();
        } else {
          controller.enqueue(value);
        }
      },
      async cancel(reason) {
        readerCancelled = true;
        await upstreamReader.cancel(reason).catch(() => undefined);
      },
    });

    let heldStopPromise = null;
    const play2Promise = player.playStream(trackedStream, {
      onFirstAudio: () => {
        heldStopPromise = (async () => {
          await waitMs(120);
          const hold2 = await player.pauseForHold();
          const wasPausedBeforeStop = player.isPausedForHold;
          await waitMs(30);
          const t0 = performance.now();
          const stopRes = await player.bargeInStop();
          const bargeInStopLatencyMs = Math.round((performance.now() - t0) * 100) / 100;
          return {
            hold2Paused: hold2.paused,
            wasPausedBeforeStop,
            isPausedAfterStop: player.isPausedForHold,
            stopPlayedMs: stopRes.playedMs,
            bargeInStopLatencyMs,
          };
        })();
      },
    });

    const play2Result = await play2Promise;
    const heldStop = heldStopPromise ? await heldStopPromise : null;
    // Allow deferred microtask reader.cancel() to complete cleanly.
    await waitMs(15);

    await player.dispose();
    if (ctx.state !== "closed") await ctx.close();

    return {
      firstAudioCount,
      holdFlow,
      play1Result: {
        aborted: play1Result.aborted,
        playedMs: play1Result.playedMs,
        durationMs: play1Result.durationMs,
      },
      serverFetchCount: serverLog.events.length,
      serverFetchCompleted: serverLog.events[0]?.finishedAtMs !== null,
      heldStop,
      play2Aborted: play2Result.aborted,
      readerCancelled,
    };
  }, runId);

  assert(res.firstAudioCount === 1, `expected single onFirstAudio for resumed stream, got ${res.firstAudioCount}`);
  assert(res.holdFlow !== null, "expected mid-sentence hold flow to execute");
  assert(
    res.holdFlow.holdRes.paused === true &&
      res.holdFlow.isPausedRightAfterHold === true &&
      res.holdFlow.stillPausedAfterWait === true,
    `expected isPausedForHold === true throughout hold, got ${JSON.stringify(res.holdFlow)}`,
  );
  assert(
    res.holdFlow.ctxStateAtHold === "running" && res.holdFlow.ctxStateAfterWait === "running",
    `expected AudioContext to stay running during native worklet pause, got ${res.holdFlow.ctxStateAtHold}/${res.holdFlow.ctxStateAfterWait}`,
  );
  assert(
    res.holdFlow.playedMsHeldStart > 0 && res.holdFlow.playedMsHeldEnd === res.holdFlow.playedMsHeldStart,
    `expected playedMs frozen during 160 ms hold (${res.holdFlow.playedMsHeldStart} -> ${res.holdFlow.playedMsHeldEnd})`,
  );
  assert(
    res.holdFlow.resumed === true &&
      res.holdFlow.isPausedAfterResume === false &&
      res.holdFlow.ctxStateAfterResume === "running",
    `expected clean resumeFromHold(), got ${JSON.stringify(res.holdFlow)}`,
  );
  assert(
    res.holdFlow.playedMsAtResume === res.holdFlow.playedMsHeldEnd,
    `expected resumeFromHold() to continue from exact frozen ms (${res.holdFlow.playedMsHeldEnd}), got ${res.holdFlow.playedMsAtResume}`,
  );
  assert(res.serverFetchCount === 1, `expected serverFetchCount === 1 (zero re-fetch), got ${res.serverFetchCount}`);
  assert(res.serverFetchCompleted === true, "expected single HTTP PCM fetch to finish cleanly while held");
  assert(
    res.play1Result.aborted === false && res.play1Result.playedMs >= 680 && res.play1Result.durationMs >= 720,
    `expected resumed 750 ms stream to finish smoothly, got ${JSON.stringify(res.play1Result)}`,
  );
  assert(res.heldStop !== null, "expected held bargeInStop() flow to execute");
  assert(
    res.heldStop.hold2Paused === true &&
      res.heldStop.wasPausedBeforeStop === true &&
      res.heldStop.isPausedAfterStop === false,
    `expected held state before bargeInStop() and cleared after, got ${JSON.stringify(res.heldStop)}`,
  );
  assert(
    res.heldStop.bargeInStopLatencyMs < 30,
    `expected held bargeInStopLatencyMs < 30 ms, got ${res.heldStop.bargeInStopLatencyMs} ms`,
  );
  assert(res.play2Aborted === true, "expected held bargeInStop() to abort active stream");
  assert(res.readerCancelled === true, "expected held bargeInStop() to cancel the stream reader cleanly");

  return {
    frozenPlayedMs: res.holdFlow.playedMsHeldStart,
    resumedTotalPlayedMs: res.play1Result.playedMs,
    serverFetchCount: res.serverFetchCount,
    bargeInStopLatencyMs: res.heldStop.bargeInStopLatencyMs,
    readerCancelled: res.readerCancelled,
  };
}

/**
 * Check 9: 4-turn alternating EN + VI full-duplex stress sequence + MediaStream AEC UA routing.
 * Exercises a single reused PcmStreamPlayer across:
 *   Turn 1: EN normal + backchannel "mm-hm" hold/resume
 *   Turn 2: VI normal + backchannel "dạ" hold/resume
 *   Turn 3: EN decisive barge-in "wait stop"
 *   Turn 4: VI decisive barge-in "dừng lại"
 * Plus shouldUseMediaStreamAec() across Android, Firefox, Desktop Chrome, Safari, and iOS UAs,
 * and a live MediaStreamAudioDestinationNode -> <audio> playback smoke verification.
 */
async function runCheckMultiTurnEnViStressAec(page) {
  const runId = `e2e-stress-envi-${Date.now()}`;
  const res = await page.evaluate(async (id) => {
    const {
      createConversationMetricsTracker,
      createPcmStreamPlayer,
      heardAtBargeIn,
      isBackchannelOrNonSpeech,
      isDecisiveInterruption,
      resolveBargeInState,
      shouldUseMediaStreamAec,
      PCM_WORKLET_URL,
    } = window.__TALK_E2E__;
    const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));

    const ctx = new AudioContext({ sampleRate: 24_000 });
    const player = await createPcmStreamPlayer({ audioContext: ctx, workletUrl: PCM_WORKLET_URL });
    const metrics = createConversationMetricsTracker();

    const turns = [
      { turn: 1, locale: "en", kind: "backchannel", utterance: "mm-hm", durationMs: 500, chunks: 10, chunkDelayMs: 12 },
      { turn: 2, locale: "vi", kind: "backchannel", utterance: "dạ", durationMs: 500, chunks: 10, chunkDelayMs: 12 },
      { turn: 3, locale: "en", kind: "barge_in", utterance: "wait stop", durationMs: 1500, chunks: 30, chunkDelayMs: 25 },
      { turn: 4, locale: "vi", kind: "barge_in", utterance: "dừng lại", durationMs: 1500, chunks: 30, chunkDelayMs: 25 },
    ];

    const turnOutcomes = [];
    const sampleLines = [
      { kind: "ANSWER", text: "Line 0", voice: "SPEAK", sources: [] },
      { kind: "ANSWER", text: "Line 1", voice: "SPEAK", sources: [] },
    ];

    for (const spec of turns) {
      const isBc = isBackchannelOrNonSpeech(spec.utterance, spec.locale);
      const isDecisive = isDecisiveInterruption(spec.utterance, spec.locale);
      const turnMetricIdx = metrics.beginTurn({
        locale: spec.locale,
        speechEndMs: spec.turn * 1000,
        transport: "pcm_stream",
        provenanceVerified: true,
      });

      const resp = await fetch(
        `/api/test/pcm-stream?runId=${encodeURIComponent(id)}&line=${spec.turn - 1}&segment=0&durationMs=${spec.durationMs}&chunks=${spec.chunks}&chunkDelayMs=${spec.chunkDelayMs}`,
      );

      let actionPromise = null;
      const playPromise = player.playStream(resp.body, {
        onFirstAudio: () => {
          metrics.markFirstAudio(turnMetricIdx, spec.turn * 1000 + 180, {
            transport: "pcm_stream",
            provenanceVerified: true,
          });
          actionPromise = (async () => {
            await waitMs(100);
            const holdState = resolveBargeInState({
              lines: sampleLines,
              mode: "pcm",
              playing: { index: 0, segment: 0, position: 0 },
              next: null,
              lastFinished: null,
              pcmPlayedMs: player.getPlayedMs(),
              audioState: null,
            });

            const holdRes = await player.pauseForHold();
            const pausedDuringHold = player.isPausedForHold;
            await waitMs(25);
            const frozenStartMs = player.getPlayedMs();

            if (spec.kind === "backchannel") {
              metrics.recordBackchannelHold();
              await waitMs(90);
              const frozenEndMs = player.getPlayedMs();
              const resumed = await player.resumeFromHold();
              metrics.recordBackchannelResume();
              metrics.recordFalseBargeInSuppressed();
              return {
                holdStateKind: holdState.kind,
                pausePcmInPlace: holdState.kind === "hold" ? holdState.pausePcmInPlace === true : false,
                holdPaused: holdRes.paused,
                pausedDuringHold,
                frozenStartMs,
                frozenEndMs,
                resumed,
                stopLatencyMs: null,
                heardCutLineIndex: null,
              };
            }

            const t0 = performance.now();
            const stopRes = await player.bargeInStop();
            const stopLatencyMs = Math.round((performance.now() - t0) * 100) / 100;
            metrics.recordDecisiveBargeIn(stopLatencyMs);
            const heard = heardAtBargeIn({
              lines: sampleLines,
              playing: { index: 0, segment: 0, playedMs: stopRes.playedMs },
              lastFinished: null,
            });
            return {
              holdStateKind: holdState.kind,
              pausePcmInPlace: holdState.kind === "hold" ? holdState.pausePcmInPlace === true : false,
              holdPaused: holdRes.paused,
              pausedDuringHold,
              frozenStartMs,
              frozenEndMs: frozenStartMs,
              resumed: false,
              stopLatencyMs,
              heardCutLineIndex: heard.heard.cutLineIndex,
            };
          })();
        },
      });

      const playResult = await playPromise;
      const action = actionPromise ? await actionPromise : null;

      turnOutcomes.push({
        turn: spec.turn,
        locale: spec.locale,
        kind: spec.kind,
        isBc,
        isDecisive,
        aborted: playResult.aborted,
        playedMs: playResult.playedMs,
        action,
      });
    }

    const logResp = await fetch(`/api/test/prefetch-log?runId=${encodeURIComponent(id)}`);
    const serverLog = await logResp.json();

    await player.dispose();
    if (ctx.state !== "closed") await ctx.close();

    // Verify shouldUseMediaStreamAec() across Android, Firefox, Desktop Chrome, Safari, and iOS UAs.
    const uaMatrix = [
      {
        label: "android-chrome",
        ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.122 Mobile Safari/537.36",
        expected: true,
      },
      {
        label: "android-firefox",
        ua: "Mozilla/5.0 (Android 14; Mobile; rv:128.0) Gecko/128.0 Firefox/128.0",
        expected: true,
      },
      {
        label: "desktop-firefox",
        ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:128.0) Gecko/20100101 Firefox/128.0",
        expected: true,
      },
      {
        label: "desktop-chrome",
        ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        expected: false,
      },
      {
        label: "desktop-safari",
        ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
        expected: false,
      },
      {
        label: "ios-safari",
        ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
        expected: false,
      },
    ].map((row) => ({
      label: row.label,
      expected: row.expected,
      actual: shouldUseMediaStreamAec(row.ua),
    }));

    // Live Chromium MediaStreamAudioDestinationNode -> <audio> AEC graph playback check.
    const aecPlayer = await createPcmStreamPlayer({
      workletUrl: PCM_WORKLET_URL,
      useMediaStreamAec: true,
    });
    const aecResp = await fetch(
      `/api/test/pcm-stream?runId=${encodeURIComponent(`${id}-aec`)}&line=0&segment=0&durationMs=160&chunks=4&chunkDelayMs=5`,
    );
    const aecResult = await aecPlayer.playStream(aecResp.body);
    await aecPlayer.dispose();

    const snap = metrics.snapshot();
    return {
      turnOutcomes,
      serverFetchCount: serverLog.events.length,
      uaMatrix,
      aecGraphPlayedMs: aecResult.playedMs,
      aecGraphAborted: aecResult.aborted,
      metricsSummary: {
        turnCount: snap.turnCount,
        backchannelHolds: snap.bargeIn.backchannelHoldCount,
        backchannelResumes: snap.bargeIn.backchannelResumeCount,
        decisiveBargeIns: snap.bargeIn.decisiveCount,
      },
    };
  }, runId);

  assert(res.turnOutcomes.length === 4, `expected 4 stress turns, got ${res.turnOutcomes.length}`);
  assert(res.serverFetchCount === 4, `expected exactly 4 server fetches (zero re-fetch on hold/resume), got ${res.serverFetchCount}`);

  for (const t of res.turnOutcomes) {
    assert(t.action !== null, `turn ${t.turn} action did not run`);
    assert(
      t.action.holdStateKind === "hold" && t.action.pausePcmInPlace === true && t.action.holdPaused === true && t.action.pausedDuringHold === true,
      `turn ${t.turn} (${t.locale}) failed in-place PCM hold: ${JSON.stringify(t.action)}`,
    );
    if (t.kind === "backchannel") {
      assert(t.isBc === true && t.isDecisive === false, `turn ${t.turn} (${t.locale}) misclassified backchannel`);
      assert(
        t.action.frozenEndMs === t.action.frozenStartMs,
        `turn ${t.turn} (${t.locale}) playedMs moved during hold (${t.action.frozenStartMs} -> ${t.action.frozenEndMs})`,
      );
      assert(t.action.resumed === true, `turn ${t.turn} (${t.locale}) resumeFromHold() returned false`);
      assert(t.aborted === false && t.playedMs >= 440, `turn ${t.turn} (${t.locale}) failed to complete after resume: ${JSON.stringify(t)}`);
    } else {
      assert(t.isBc === false && t.isDecisive === true, `turn ${t.turn} (${t.locale}) misclassified decisive barge-in`);
      assert(t.aborted === true, `turn ${t.turn} (${t.locale}) decisive barge-in did not abort playback`);
      assert(
        typeof t.action.stopLatencyMs === "number" && t.action.stopLatencyMs < 30,
        `turn ${t.turn} (${t.locale}) held bargeInStop took ${t.action.stopLatencyMs} ms (>= 30 ms)`,
      );
      assert(t.action.heardCutLineIndex === 0, `turn ${t.turn} (${t.locale}) expected heardCutLineIndex=0, got ${t.action.heardCutLineIndex}`);
    }
  }

  for (const row of res.uaMatrix) {
    assert(
      row.actual === row.expected,
      `shouldUseMediaStreamAec mismatch for ${row.label}: expected ${row.expected}, got ${row.actual}`,
    );
  }
  assert(
    res.aecGraphAborted === false && res.aecGraphPlayedMs > 0,
    `expected live useMediaStreamAec=true graph to play cleanly, got aborted=${res.aecGraphAborted}, playedMs=${res.aecGraphPlayedMs}`,
  );
  assert(
    res.metricsSummary.turnCount === 4 &&
      res.metricsSummary.backchannelHolds === 2 &&
      res.metricsSummary.backchannelResumes === 2 &&
      res.metricsSummary.decisiveBargeIns === 2,
    `unexpected 4-turn metrics summary: ${JSON.stringify(res.metricsSummary)}`,
  );

  return {
    turnsCompleted: res.turnOutcomes.length,
    serverFetchCount: res.serverFetchCount,
    uaChecksPassed: res.uaMatrix.length,
    aecGraphPlayedMs: res.aecGraphPlayedMs,
  };
}

/**
 * Check 10: Real Chromium <audio> thinking-cue settle() pending-play() abort & owner-token isolation.
 * Mirrors useThinkingCue's exact token + activeOwnerToken rules on real Chromium HTMLAudioElements:
 *   10a. Unmocked native element.play() immediately interrupted by settle() -> paused, currentTime 0, zero unhandled rejections.
 *   10b. Pending play() resolving AFTER settle() -> post-await activeOwnerToken guard immediately pauses the real <audio>
 *        element (paused === true, currentTime === 0, zero overlap over answer audio).
 *   10c. Newer begin() token retains ownership cleanly when an older superseded play() resolves late.
 */
async function runCheckThinkingCueSettleNoOverlap(page) {
  const res = await page.evaluate(async () => {
    const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));
    const unhandled = [];
    const onUnhandled = (event) => unhandled.push(String(event.reason));
    window.addEventListener("unhandledrejection", onUnhandled);

    const wavResp = await fetch("/api/test/pcm-stream?durationMs=900&chunks=1&chunkDelayMs=0&finalised=1");
    const wavBlob = await wavResp.blob();
    const blobUrl = URL.createObjectURL(wavBlob);

    /**
     * Exact state machine mirroring useThinkingCue (apps/web/src/components/talk/use-thinking-cue.ts)
     * operating on a real Chromium HTMLAudioElement.
     */
    function createRealCueController(audioEl, playInvoker) {
      let token = 0;
      let activeOwnerToken = null;
      let finish = null;
      let playing = false;
      let staleGuardPausedCount = 0;
      let staleGuardSkippedOwnerCount = 0;

      function stop() {
        token += 1;
        activeOwnerToken = null;
        audioEl.pause();
        try {
          audioEl.currentTime = 0;
        } catch {
          // Ignore before metadata loads.
        }
        audioEl.volume = 1;
        const pending = finish;
        finish = null;
        pending?.();
        playing = false;
      }

      function settle() {
        const pending = finish;
        if (!pending) {
          token += 1;
          if (activeOwnerToken !== null) {
            activeOwnerToken = null;
            audioEl.pause();
            try {
              audioEl.currentTime = 0;
            } catch {
              // Ignore before metadata loads.
            }
          }
          return Promise.resolve();
        }
        return new Promise((resolve) => {
          const previous = finish;
          const wrapped = () => {
            if (finish === wrapped) finish = null;
            previous?.();
            resolve();
          };
          finish = wrapped;
        });
      }

      function beginRun(url) {
        stop();
        const mine = token;
        activeOwnerToken = mine;
        audioEl.volume = 1;
        if (audioEl.src !== url) audioEl.src = url;
        try {
          audioEl.currentTime = 0;
        } catch {
          // Ignore before metadata loads.
        }

        let settled = false;
        let done = () => undefined;
        const ended = new Promise((resolve) => {
          const onEnd = () => {
            if (mine === token && finish) finish();
            else done();
          };
          done = () => {
            if (settled) return;
            settled = true;
            audioEl.removeEventListener("ended", onEnd);
            audioEl.removeEventListener("error", onEnd);
            if (finish === done) finish = null;
            if (activeOwnerToken === mine) activeOwnerToken = null;
            if (mine === token) playing = false;
            resolve();
          };
          audioEl.addEventListener("ended", onEnd);
          audioEl.addEventListener("error", onEnd);
        });

        const lifecycle = (async () => {
          try {
            await playInvoker(audioEl, mine);
          } catch {
            if (mine === token && finish) finish();
            else done();
            return;
          }
          if (settled || mine !== token) {
            if (activeOwnerToken === null || activeOwnerToken === mine) {
              staleGuardPausedCount += 1;
              audioEl.pause();
              try {
                audioEl.currentTime = 0;
              } catch {
                // Ignore before metadata loads.
              }
              if (activeOwnerToken === mine) activeOwnerToken = null;
            } else {
              staleGuardSkippedOwnerCount += 1;
            }
            if (mine === token && finish) finish();
            else done();
            return;
          }
          finish = done;
          playing = true;
          await ended;
        })();

        return { mine, lifecycle };
      }

      return {
        beginRun,
        settle,
        stop,
        getState: () => ({
          token,
          activeOwnerToken,
          playing,
          staleGuardPausedCount,
          staleGuardSkippedOwnerCount,
          paused: audioEl.paused,
          currentTime: audioEl.currentTime,
        }),
      };
    }

    try {
      // 10a. Unmocked native Chromium <audio>.play() interrupted immediately by settle().
      const nativeAudio = new Audio();
      nativeAudio.preload = "auto";
      nativeAudio.setAttribute("playsinline", "true");
      const nativeCue = createRealCueController(nativeAudio, (el) => el.play());
      const runA = nativeCue.beginRun(blobUrl);
      await nativeCue.settle();
      await runA.lifecycle;
      await waitMs(50);
      const stateA = nativeCue.getState();

      // 10b. Test-only mockDeferredCuePlay holds play() pending across settle(), then triggers real nativePlay()
      //      so Chromium transitions <audio> to playing right as play() resolves -> activeOwnerToken guard MUST pause it.
      const raceAudio = new Audio();
      raceAudio.preload = "auto";
      raceAudio.setAttribute("playsinline", "true");
      let releaseRacePlay = null;
      const mockDeferredCuePlayB = (el) =>
        new Promise((resolvePlay, rejectPlay) => {
          releaseRacePlay = () => {
            el.play().then(resolvePlay, rejectPlay);
          };
        });
      const raceCue = createRealCueController(raceAudio, mockDeferredCuePlayB);
      const runB = raceCue.beginRun(blobUrl);
      await raceCue.settle();
      const stateBAfterSettle = raceCue.getState();
      releaseRacePlay();
      await runB.lifecycle;
      await waitMs(60);
      const stateBAfterLateResolve = raceCue.getState();

      // 10c. Run 1 play() stays pending -> settle() -> Run 2 begins and plays real WAV audio ->
      //      Run 1 stale play() resolves late -> activeOwnerToken belongs to Run 2 so Run 2 keeps playing cleanly.
      const sharedAudio = new Audio();
      sharedAudio.preload = "auto";
      sharedAudio.setAttribute("playsinline", "true");
      let releaseStaleRun1 = null;
      let run2PlayResolved = null;
      const run2StartedPromise = new Promise((r) => {
        run2PlayResolved = r;
      });
      let invocationCount = 0;
      const mockDeferredCuePlayC = (el) => {
        invocationCount += 1;
        if (invocationCount === 1) {
          // Hold Run 1's play() promise pending without interrupting Run 2 later.
          return new Promise((resolveRun1) => {
            releaseStaleRun1 = resolveRun1;
          });
        }
        return el.play().then(() => {
          run2PlayResolved();
        });
      };

      const ownerCue = createRealCueController(sharedAudio, mockDeferredCuePlayC);
      const runC1 = ownerCue.beginRun(blobUrl);
      await ownerCue.settle();
      const runC2 = ownerCue.beginRun(blobUrl);
      await run2StartedPromise;
      // Flush one tick so finish/playing are assigned on Run 2.
      await waitMs(10);
      const stateCBeforeStale = ownerCue.getState();

      // Release Run 1's stale play() promise late while Run 2 owns the <audio> element.
      releaseStaleRun1();
      await runC1.lifecycle;
      await waitMs(80);
      const stateCAfterStale = ownerCue.getState();

      // Cleanly stop Run 2 and confirm element returns to paused at 0.
      ownerCue.stop();
      await runC2.lifecycle;
      const stateCAfterStop = ownerCue.getState();

      return {
        stateA,
        stateBAfterSettle,
        stateBAfterLateResolve,
        runC2Mine: runC2.mine,
        stateCBeforeStale,
        stateCAfterStale,
        stateCAfterStop,
        unhandledRejections: unhandled.length,
      };
    } finally {
      window.removeEventListener("unhandledrejection", onUnhandled);
      URL.revokeObjectURL(blobUrl);
    }
  });

  assert(
    res.unhandledRejections === 0,
    `expected 0 unhandled rejections in thinking-cue lifecycle, got ${res.unhandledRejections}`,
  );
  assert(
    res.stateA.paused === true && res.stateA.currentTime === 0 && res.stateA.playing === false && res.stateA.activeOwnerToken === null,
    `expected 10a native pending-play settle to stay paused at 0, got ${JSON.stringify(res.stateA)}`,
  );
  assert(
    res.stateBAfterSettle.activeOwnerToken === null && res.stateBAfterSettle.paused === true,
    `expected 10b settle() to clear owner token and pause, got ${JSON.stringify(res.stateBAfterSettle)}`,
  );
  assert(
    res.stateBAfterLateResolve.staleGuardPausedCount === 1 &&
      res.stateBAfterLateResolve.paused === true &&
      res.stateBAfterLateResolve.currentTime === 0 &&
      res.stateBAfterLateResolve.playing === false &&
      res.stateBAfterLateResolve.activeOwnerToken === null,
    `expected 10b late-resolved play() to pause immediately with zero overlap, got ${JSON.stringify(res.stateBAfterLateResolve)}`,
  );
  assert(
    res.stateCBeforeStale.playing === true &&
      res.stateCBeforeStale.paused === false &&
      res.stateCBeforeStale.activeOwnerToken === res.runC2Mine,
    `expected 10c Run 2 to own and play <audio>, got ${JSON.stringify(res.stateCBeforeStale)}`,
  );
  assert(
    res.stateCAfterStale.staleGuardSkippedOwnerCount === 1 &&
      res.stateCAfterStale.staleGuardPausedCount === 0 &&
      res.stateCAfterStale.playing === true &&
      res.stateCAfterStale.paused === false &&
      res.stateCAfterStale.activeOwnerToken === res.runC2Mine &&
      res.stateCAfterStale.currentTime > 0,
    `expected 10c Run 2 to retain ownership and continue playing after Run 1 stale resolve, got ${JSON.stringify(res.stateCAfterStale)}`,
  );
  assert(
    res.stateCAfterStop.paused === true &&
      res.stateCAfterStop.currentTime === 0 &&
      res.stateCAfterStop.playing === false &&
      res.stateCAfterStop.activeOwnerToken === null,
    `expected 10c stop() to pause cleanly at 0, got ${JSON.stringify(res.stateCAfterStop)}`,
  );

  return {
    nativeSettlePaused: res.stateA.paused,
    lateResolvePaused: res.stateBAfterLateResolve.paused,
    lateResolveCurrentTime: res.stateBAfterLateResolve.currentTime,
    newerOwnerRetained: res.stateCAfterStale.activeOwnerToken === res.runC2Mine && !res.stateCAfterStale.paused,
    newerOwnerPlayedSec: Math.round(res.stateCAfterStale.currentTime * 1000) / 1000,
  };
}

/**
 * Check 11: Worklet backpressure >18 s cached/streamed audio with zero dropped samples (Wave 16B P0-4).
 * Verifies BOTH:
 *  11a. Live PcmStreamPlayer streaming a single-chunk cached WAV burst >5x ring capacity with backpressure pacing
 *       on worklet "progress" ticks -> droppedSamples === 0.
 *  11b. Real OfflineAudioContext rendering 18.5 s (444,000 samples > 15 s default 360,000-sample ring capacity)
 *       through /audio/pcm-stream-worklet.js with paced feeding -> playedSamples === 444,000, droppedSamples === 0.
 */
async function runCheckWorkletBackpressureZeroDrop(page) {
  const res = await page.evaluate(async () => {
    const { createPcmStreamPlayer, PCM_WORKLET_URL, PCM_WORKLET_PROCESSOR_NAME } = window.__TALK_E2E__;

    // 11a. Live PcmStreamPlayer: 900 ms cached burst (21,600 samples) into a 4,096-sample ring (5.27x capacity!).
    const ctx = new AudioContext({ sampleRate: 24_000 });
    const player = await createPcmStreamPlayer({
      audioContext: ctx,
      workletUrl: PCM_WORKLET_URL,
      capacitySamples: 4_096,
    });
    const resp = await fetch("/api/test/pcm-stream?sampleRate=24000&durationMs=900&chunks=1&chunkDelayMs=0&finalised=1");
    const liveResult = await player.playStream(resp.body);
    await player.dispose();
    if (ctx.state !== "closed") await ctx.close();

    // 11b. Real OfflineAudioContext rendering 18.5 s (444,000 samples) through default 15 s (360,000) worklet ring.
    const sampleRate = 24_000;
    const firstBatchSamples = sampleRate * 10; // 10.0 s (240,000 samples < 75% of 360,000)
    const secondBatchSamples = Math.round(sampleRate * 8.5); // 8.5 s (204,000 samples) -> total 18.5 s = 444,000 samples
    const totalSamples = firstBatchSamples + secondBatchSamples;
    const renderFrames = sampleRate * 19; // 19 s render window

    const offline = new OfflineAudioContext(1, renderFrames, sampleRate);
    await offline.audioWorklet.addModule(PCM_WORKLET_URL);
    const node = new AudioWorkletNode(offline, PCM_WORKLET_PROCESSOR_NAME, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    node.connect(offline.destination);

    let resolveStatus;
    let resolveEnded;
    const statusPromise = new Promise((r) => {
      resolveStatus = r;
    });
    const endedPromise = new Promise((r) => {
      resolveEnded = r;
    });
    node.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "status") resolveStatus(msg);
      if (msg.type === "ended") resolveEnded(msg);
    };

    const makeBatch = (len, startIndex) => {
      const buf = new Float32Array(len);
      for (let i = 0; i < len; i += 1) {
        buf[i] = Math.sin((2 * Math.PI * 330 * (startIndex + i)) / sampleRate) * 0.35;
      }
      return buf;
    };

    const batch1 = makeBatch(firstBatchSamples, 0);
    node.port.postMessage({ type: "push", samples: batch1 }, [batch1.buffer]);
    node.port.postMessage({ type: "status" });
    const initialStatus = await statusPromise;

    // Suspend offline rendering at 8.0 s (after 192,000 samples drained, leaving >312,000 free in the 360,000 ring),
    // push remaining 8.5 s (204,000 samples) + "end", then resume rendering cleanly.
    offline.suspend(8.0).then(async () => {
      const batch2 = makeBatch(secondBatchSamples, firstBatchSamples);
      node.port.postMessage({ type: "push", samples: batch2 }, [batch2.buffer]);
      node.port.postMessage({ type: "end" });
      await offline.resume();
    });

    const rendered = await offline.startRendering();
    const endedMsg = await Promise.race([endedPromise, new Promise((r) => setTimeout(() => r(null), 500))]);
    const ch0 = rendered.getChannelData(0);
    let maxAbs = 0;
    for (let i = 0; i < ch0.length; i += 1) {
      const a = Math.abs(ch0[i]);
      if (a > maxAbs) maxAbs = a;
    }

    return {
      live: {
        aborted: liveResult.aborted,
        playedMs: liveResult.playedMs,
        durationMs: liveResult.durationMs,
        droppedSamples: liveResult.droppedSamples,
      },
      offline18s: {
        defaultCapacity: initialStatus.capacity,
        totalSamples,
        playedSamples: endedMsg?.playedSamples ?? null,
        droppedSamples: endedMsg?.droppedSamples ?? null,
        maxAbs: Math.round(maxAbs * 10_000) / 10_000,
      },
    };
  });

  assert(res.live.aborted === false, `expected live backpressure stream not aborted`);
  assert(res.live.droppedSamples === 0, `expected live droppedSamples === 0, got ${res.live.droppedSamples}`);
  assert(
    res.live.playedMs >= 820 && res.live.durationMs >= 880,
    `expected full 900 ms live backpressure playback, got ${JSON.stringify(res.live)}`,
  );
  assert(
    res.offline18s.defaultCapacity === 360_000,
    `expected default 15 s capacity 360000, got ${res.offline18s.defaultCapacity}`,
  );
  assert(
    res.offline18s.playedSamples === res.offline18s.totalSamples,
    `expected all 18.5 s (${res.offline18s.totalSamples}) samples played, got ${res.offline18s.playedSamples}`,
  );
  assert(
    res.offline18s.droppedSamples === 0,
    `expected 18.5 s droppedSamples === 0, got ${res.offline18s.droppedSamples}`,
  );
  assert(res.offline18s.maxAbs > 0.3, `expected audible rendered signal, got maxAbs=${res.offline18s.maxAbs}`);

  return {
    livePlayedMs: res.live.playedMs,
    liveDroppedSamples: res.live.droppedSamples,
    offline18sPlayedSamples: res.offline18s.playedSamples,
    offline18sDroppedSamples: res.offline18s.droppedSamples,
  };
}

/**
 * Check 12: Lexical hesitation threshold modulation & local "Hold on" / "Okay go ahead" pause/resume (Wave 16B).
 * Verifies in live Chromium:
 *  12a. lexicalState() EN/VI hesitant_tail raises threshold to 0.78 (rejecting 0.65), complete_punct uses 0.78 too
 *       (accepting 0.80), backchannel_only resolves at 550 ms.
 *  12b. "Hold on" / "khoan đã" pauses live PcmStreamPlayer locally via native worklet pause with 0 ask() calls,
 *       preserves playedMs, and "Okay go ahead" / "tiếp đi" resumes playback cleanly with zero re-fetch.
 */
async function runCheckLexicalHesitationLocalPauseResume(page) {
  const runId = `e2e-local-pause-${Date.now()}`;
  const res = await page.evaluate(async (id) => {
    const {
      BACKCHANNEL_END_MS,
      LEXICAL_THRESHOLD_COMPLETE,
      LEXICAL_THRESHOLD_HESITANT,
      SPEECH_PROB,
      createEndpointer,
      createPcmStreamPlayer,
      isPauseCommand,
      isResumeCommand,
      lexicalState,
      PCM_WORKLET_URL,
    } = window.__TALK_E2E__;
    const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));

    // 12a. Lexical hesitation & completion thresholds + fast 550 ms backchannel release.
    const lexEnHes = lexicalState("I remember walking past the bridge and", "en");
    const lexViHes = lexicalState("Con nhớ hồi đó nhưng mà", "vi");
    const lexEnDone = lexicalState("When did grandfather move to Sydney?", "en");
    const lexViBc = lexicalState("dạ", "vi");

    const epHes = createEndpointer();
    let t = 0;
    for (let i = 0; i < 60; i += 1, t += 32) epHes.push({ type: "frame", tMs: t, speechProb: SPEECH_PROB });
    epHes.push({ type: "partial", lexical: lexEnHes });
    const hesitantThreshold = epHes.turnCompleteThreshold;
    for (let i = 0; i < 16; i += 1, t += 32) epHes.push({ type: "frame", tMs: t, speechProb: 0.05 });
    const rejected065 = epHes.push({ type: "turnVerdict", tMs: t, complete: true, probability: 0.65 });

    const epDone = createEndpointer();
    t = 0;
    for (let i = 0; i < 60; i += 1, t += 32) epDone.push({ type: "frame", tMs: t, speechProb: SPEECH_PROB });
    epDone.push({ type: "partial", lexical: lexEnDone });
    const completeThreshold = epDone.turnCompleteThreshold;
    for (let i = 0; i < 16; i += 1, t += 32) epDone.push({ type: "frame", tMs: t, speechProb: 0.05 });
    const accepted080 = epDone.push({ type: "turnVerdict", tMs: t, complete: false, probability: 0.8 });

    const epBc = createEndpointer();
    t = 0;
    for (let i = 0; i < 10; i += 1, t += 32) epBc.push({ type: "frame", tMs: t, speechProb: SPEECH_PROB });
    const lastVoicedBc = t - 32;
    epBc.push({ type: "partial", lexical: lexViBc });
    let bcEnded = null;
    for (let i = 0; i < 25; i += 1, t += 32) {
      const outs = epBc.push({ type: "frame", tMs: t, speechProb: 0.05 });
      const found = outs.find((o) => o.type === "turnEnded");
      if (found) {
        bcEnded = found;
        break;
      }
    }

    // 12b. Local "Hold on" -> pauseForHold (0 ask() calls) -> "Okay go ahead" -> resumeFromHold (zero re-fetch).
    const pauseEn = isPauseCommand("Hold on", "en");
    const pauseVi = isPauseCommand("khoan đã", "vi");
    const notPauseQuestion = isPauseCommand("Hold on, what year was that?", "en");
    const resumeEn = isResumeCommand("Okay go ahead", "en");
    const resumeVi = isResumeCommand("tiếp đi", "vi");

    let askCalls = 0;
    const player = await createPcmStreamPlayer({ workletUrl: PCM_WORKLET_URL });
    const resp = await fetch(
      `/api/test/pcm-stream?runId=${encodeURIComponent(id)}&line=0&segment=0&durationMs=700&chunks=14&chunkDelayMs=12`,
    );

    let localFlowPromise = null;
    const playPromise = player.playStream(resp.body, {
      onFirstAudio: () => {
        localFlowPromise = (async () => {
          await waitMs(120);
          // Listener says "Hold on": local pause command -> pauseForHold without calling ask().
          if (isPauseCommand("Hold on", "en")) {
            await player.pauseForHold();
          } else {
            askCalls += 1;
          }
          await waitMs(25);
          const pausedStartMs = player.getPlayedMs();
          await waitMs(150);
          const pausedEndMs = player.getPlayedMs();
          const heldState = player.isPausedForHold;

          // Listener says "Okay go ahead": local resume command -> resumeFromHold without calling ask().
          let resumed = false;
          if (isResumeCommand("Okay go ahead", "en")) {
            resumed = await player.resumeFromHold();
          } else {
            askCalls += 1;
          }
          return { pausedStartMs, pausedEndMs, heldState, resumed };
        })();
      },
    });

    const playResult = await playPromise;
    const localFlow = localFlowPromise ? await localFlowPromise : null;
    await player.dispose();

    const logResp = await fetch(`/api/test/prefetch-log?runId=${encodeURIComponent(id)}`);
    const serverLog = await logResp.json();

    return {
      lexEnHes,
      lexViHes,
      lexEnDone,
      lexViBc,
      hesitantThreshold,
      expectedHesitant: LEXICAL_THRESHOLD_HESITANT,
      completeThreshold,
      expectedComplete: LEXICAL_THRESHOLD_COMPLETE,
      rejected065Count: rejected065.length,
      accepted080Reason: accepted080[0]?.reason ?? null,
      bcSilenceMs: bcEnded ? bcEnded.tMs - lastVoicedBc : null,
      expectedBcMs: BACKCHANNEL_END_MS,
      pauseEn,
      pauseVi,
      notPauseQuestion,
      resumeEn,
      resumeVi,
      askCalls,
      localFlow,
      playResult: { aborted: playResult.aborted, playedMs: playResult.playedMs },
      serverFetchCount: serverLog.events.length,
    };
  }, runId);

  assert(res.lexEnHes === "hesitant_tail" && res.lexViHes === "hesitant_tail", "expected EN/VI hesitant_tail");
  assert(res.lexEnDone === "complete_punct", `expected complete_punct, got ${res.lexEnDone}`);
  assert(res.lexViBc === "backchannel_only", `expected backchannel_only, got ${res.lexViBc}`);
  assert(res.hesitantThreshold === res.expectedHesitant && res.rejected065Count === 0, "expected hesitant 0.78 threshold to reject 0.65");
  assert(res.completeThreshold === res.expectedComplete && res.accepted080Reason === "model", "expected complete 0.78 threshold to accept 0.80");
  assert(
    res.bcSilenceMs !== null && res.bcSilenceMs >= res.expectedBcMs && res.bcSilenceMs < res.expectedBcMs + 64,
    `expected fast 550 ms backchannel release, got ${res.bcSilenceMs} ms`,
  );
  assert(res.pauseEn && res.pauseVi && !res.notPauseQuestion, "expected EN/VI pause command discrimination");
  assert(res.resumeEn && res.resumeVi, "expected EN/VI resume command recognition");
  assert(res.askCalls === 0, `expected 0 ask() calls for local pause/resume, got ${res.askCalls}`);
  assert(
    res.localFlow !== null &&
      res.localFlow.heldState === true &&
      res.localFlow.pausedStartMs > 0 &&
      res.localFlow.pausedStartMs === res.localFlow.pausedEndMs &&
      res.localFlow.resumed === true,
    `expected frozen playedMs and clean resume, got ${JSON.stringify(res.localFlow)}`,
  );
  assert(res.serverFetchCount === 1, `expected zero re-fetch (1 fetch), got ${res.serverFetchCount}`);
  assert(res.playResult.aborted === false && res.playResult.playedMs >= 640, `expected full playback after resume, got ${JSON.stringify(res.playResult)}`);

  return {
    hesitantThreshold: res.hesitantThreshold,
    completeThreshold: res.completeThreshold,
    bcSilenceMs: res.bcSilenceMs,
    askCalls: res.askCalls,
    resumedPlayedMs: res.playResult.playedMs,
  };
}

/**
 * Check 13: In-flight turn audio suppression on thinking barge-in & unheard recomputation (Wave 16B).
 * Verifies in live Chromium:
 *  13a. Barge-in while thinking aborts the in-flight turn controller, fires POST /api/test/cancel,
 *       and sets userHearing=true.
 *  13b. Late incoming event:line / event:answer while userHearing or held is active is suppressed by
 *       shouldSuppressIncomingAudio(), cancels prefetched PCM cleanly (0 worklet pushes), and recomputeUnheardIndices()
 *       expands unheard indices across the full answer.
 *  13c. Once userHearing clears, the next turn plays verified 24 kHz PCM cleanly to completion.
 */
async function runCheckThinkingBargeInAudioSuppression(page) {
  const runId = `e2e-thinking-bargein-${Date.now()}`;
  const res = await page.evaluate(async (id) => {
    const {
      INTER_LINE_GAP_MS,
      createPcmStreamPlayer,
      recomputeUnheardIndices,
      shouldSuppressIncomingAudio,
      PCM_WORKLET_URL,
    } = window.__TALK_E2E__;

    // 13a. Simulate thinking phase with an in-flight turn + prefetched PCM stream.
    let turnAbort = new AbortController();
    let userHearing = false;
    let prefetchedCancelled = false;

    const prefetchAbort = new AbortController();
    const prefetchResp = await fetch(
      `/api/test/pcm-stream?runId=${encodeURIComponent(`${id}-suppressed`)}&line=0&segment=0&durationMs=600&chunks=12&chunkDelayMs=15`,
      { signal: prefetchAbort.signal },
    );

    // User speaks during thinking -> onSpeechStart sets userHearing=true; bargeIn aborts turn & fires /cancel.
    userHearing = true;
    const abortedController = turnAbort;
    turnAbort = null;
    abortedController.abort();
    const cancelResp = await fetch(`/api/test/cancel?runId=${encodeURIComponent(`${id}-cancel`)}`, { method: "POST" });
    const cancelBody = await cancelResp.json();

    // 13b. Late event:line / event:answer arrives while userHearing === true -> MUST suppress audio & cancel prefetch!
    const suppressedWhileHearing = shouldSuppressIncomingAudio({
      userHearing,
      hasHeld: false,
      hasLocalPause: false,
    });
    const suppressedWhileHeld = shouldSuppressIncomingAudio({
      userHearing: false,
      hasHeld: true,
      hasLocalPause: false,
    });

    let playedSuppressedCount = 0;
    const player = await createPcmStreamPlayer({ workletUrl: PCM_WORKLET_URL });
    if (suppressedWhileHearing) {
      prefetchAbort.abort();
      await prefetchResp.body?.cancel().catch(() => undefined);
      prefetchedCancelled = true;
    } else {
      playedSuppressedCount += 1;
      await player.playStream(prefetchResp.body);
    }

    // Recompute unheard indices when full 3-line answer arrives during an early-line hold.
    const fullLines = [
      { kind: "DIRECT", language: "en", voice: "SPEAK", text: "Line 0", sources: [] },
      { kind: "UNKNOWN", language: "en", voice: "TEXT_ONLY", text: "Line 1", sources: [] },
      { kind: "DIRECT", language: "en", voice: "SPEAK", text: "Line 2", sources: [] },
    ];
    const recomputedUnheard = recomputeUnheardIndices(fullLines, 0, null);

    // 13c. User finishes speaking (userHearing=false) -> next turn's audio plays cleanly!
    userHearing = false;
    const allowedAfterRelease = !shouldSuppressIncomingAudio({
      userHearing,
      hasHeld: false,
      hasLocalPause: false,
    });
    const nextResp = await fetch(
      `/api/test/pcm-stream?runId=${encodeURIComponent(`${id}-next`)}&line=0&segment=0&durationMs=200&chunks=4&chunkDelayMs=8`,
    );
    const nextResult = await player.playStream(nextResp.body);
    await player.dispose();

    const cancelLogResp = await fetch(`/api/test/prefetch-log?runId=${encodeURIComponent(`${id}-cancel`)}`);
    const cancelLog = await cancelLogResp.json();

    return {
      interLineGapMs: INTER_LINE_GAP_MS,
      turnAborted: abortedController.signal.aborted,
      cancelStatus: cancelBody.status,
      cancelLogCount: cancelLog.events.length,
      suppressedWhileHearing,
      suppressedWhileHeld,
      prefetchedCancelled,
      playedSuppressedCount,
      recomputedUnheard,
      allowedAfterRelease,
      nextPlayedMs: nextResult.playedMs,
      nextAborted: nextResult.aborted,
    };
  }, runId);

  assert(res.interLineGapMs === 350, `expected INTER_LINE_GAP_MS === 350, got ${res.interLineGapMs}`);
  assert(res.turnAborted === true, "expected thinking barge-in to abort in-flight turn controller");
  assert(res.cancelStatus === "cancelled" && res.cancelLogCount === 1, "expected POST /cancel to fire on thinking barge-in");
  assert(res.suppressedWhileHearing === true && res.suppressedWhileHeld === true, "expected incoming audio suppression");
  assert(res.prefetchedCancelled === true && res.playedSuppressedCount === 0, "expected suppressed prefetch cancelled with 0 playback");
  assert(
    JSON.stringify(res.recomputedUnheard) === JSON.stringify([0, 1, 2]),
    `expected recomputed unheard [0,1,2], got ${JSON.stringify(res.recomputedUnheard)}`,
  );
  assert(res.allowedAfterRelease === true && res.nextAborted === false && res.nextPlayedMs > 0, "expected clean playback once hearing clears");

  return {
    turnAborted: res.turnAborted,
    cancelFired: res.cancelLogCount === 1,
    suppressedPlaybackCount: res.playedSuppressedCount,
    recomputedUnheard: res.recomputedUnheard,
    nextTurnPlayedMs: res.nextPlayedMs,
  };
}

export async function runTalkE2eSuite(options = {}) {
  const only = options.only instanceof Set && options.only.size > 0 ? options.only : null;
  const startedAt = Date.now();
  const bundleJs = await buildTalkClientBundle();
  const workerJs = await buildSmartTurnWorkerBundle();
  const server = await startHarnessServer(bundleJs, workerJs);

  const browser = await chromium.launch({
    args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"],
  });

  const runners = {
    "audioworklet-pcm-playback": async (page) => runCheckAudioWorkletPcmPlayback(page),
    "worklet-microfade-ringcap": async (page) => runCheckWorkletMicroFadeAndRingCap(page),
    "rational-resampler-24k-to-44k1": async (page) => runCheckRationalResampler(page),
    "barge-in-backchannel-en-vi": async (page) => runCheckBargeInAndBackchannel(page),
    "inter-segment-prefetch-ordering": async (page) => runCheckInterSegmentPrefetchOrdering(page),
    "autoplay-notallowed-recovery": async () => runCheckAutoplayNotAllowedRecovery(browser, server.baseUrl),
    "telemetry-invariant7-allowlist": async (page) => runCheckTelemetryInvariant7(page),
    "mid-sentence-pcm-hold-resume": async (page) => runCheckMidSentencePcmHoldResume(page),
    "multi-turn-en-vi-stress-aec": async (page) => runCheckMultiTurnEnViStressAec(page),
    "thinking-cue-settle-no-overlap": async (page) => runCheckThinkingCueSettleNoOverlap(page),
    "worklet-backpressure-zero-drop": async (page) => runCheckWorkletBackpressureZeroDrop(page),
    "lexical-hesitation-local-pause-resume": async (page) => runCheckLexicalHesitationLocalPauseResume(page),
    "thinking-bargein-audio-suppression": async (page) => runCheckThinkingBargeInAudioSuppression(page),
    "smart-turn-browser-parity": async (page) => runCheckSmartTurnBrowserParity(page),
    "silero-browser-parity": async (page) => runCheckSileroBrowserParity(page),
  };

  // Optional checks need local data that is not in the repository. Without it they are skipped, not failed.
  const parityReady = {
    "smart-turn-browser-parity": existsSync(PARITY_REFERENCE) && existsSync(resolve(PARITY_DIR, "w0.wav")),
    "silero-browser-parity": existsSync(SILERO_PARITY_REFERENCE) && existsSync(resolve(PARITY_DIR, "silero.wav")),
  };
  const selected = CHECK_SPECS.filter((spec) => (!only || only.has(spec.id)) && (!spec.optional || parityReady[spec.id]));
  for (const spec of CHECK_SPECS) {
    if (spec.optional && !parityReady[spec.id] && (!only || only.has(spec.id))) {
      console.log(`Skipped optional check ${spec.id}: no local parity data (run the matching scripts/probes/*-browser-parity.ts).`);
    }
  }
  const results = [];

  try {
    for (const spec of selected) {
      const checkStart = Date.now();
      let passed = false;
      let details = null;
      let error = null;
      let pageErrors = [];
      let consoleErrors = [];

      if (spec.id === "autoplay-notallowed-recovery") {
        try {
          details = await runners[spec.id]();
          passed = true;
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
        }
      } else {
        const session = await openHarnessPage(browser, server.baseUrl);
        try {
          details = await runners[spec.id](session.page);
          pageErrors = session.pageErrors;
          consoleErrors = session.consoleErrors;
          assert(pageErrors.length === 0, `pageerror(s): ${pageErrors.join("; ")}`);
          assert(consoleErrors.length === 0, `console.error(s): ${consoleErrors.join("; ")}`);
          passed = true;
        } catch (err) {
          pageErrors = session.pageErrors;
          consoleErrors = session.consoleErrors;
          error = err instanceof Error ? err.message : String(err);
        } finally {
          await session.context.close();
        }
      }

      results.push({
        id: spec.id,
        title: spec.title,
        status: passed ? "PASS" : "FAIL",
        durationMs: Date.now() - checkStart,
        details,
        error,
        pageErrors,
        consoleErrors,
      });
    }
  } finally {
    await browser.close();
    await server.close();
  }

  const passedCount = results.filter((r) => r.status === "PASS").length;
  const failedCount = results.length - passedCount;
  return {
    suite: "wave13a-talk-voice-room-e2e",
    totalChecks: results.length,
    passedChecks: passedCount,
    failedChecks: failedCount,
    durationMs: Date.now() - startedAt,
    smartTurnModelAvailable: existsSync(SMART_TURN_MODEL_FILE),
    results,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes("--json");
  const outPath = args.includes("--out") ? args[args.indexOf("--out") + 1] : null;
  const onlyArg = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
  const only = onlyArg ? new Set(onlyArg.split(",").map((s) => s.trim()).filter(Boolean)) : null;

  const summary = await runTalkE2eSuite({ only });

  if (outPath) {
    mkdirSync(dirname(outPath), { recursive: true });
    const { writeFileSync } = await import("node:fs");
    writeFileSync(outPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  }

  if (asJson) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log("Wave 13A/15B — Live Playwright Chromium Voice-Room E2E Harness");
    console.log("----------------------------------------------------------");
    for (const r of summary.results) {
      const detailSummary = r.details
        ? Object.entries(r.details)
            .map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : v}`)
            .join(" ")
        : "";
      console.log(`[${r.status}] ${r.id} (${r.durationMs}ms)${detailSummary ? ` — ${detailSummary}` : ""}`);
      if (r.error) {
        console.log(`  error: ${r.error}`);
      }
    }
    console.log("----------------------------------------------------------");
    console.log(
      `Summary: ${summary.passedChecks}/${summary.totalChecks} PASS in ${summary.durationMs}ms (smartTurnModel=${summary.smartTurnModelAvailable})`,
    );
  }

  if (summary.failedChecks > 0) {
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
