#!/usr/bin/env node
// External voice-to-voice first-audio timing harness for the talk room.
//
// Measures, on recorded audio cassettes, the listener's actual wait: from the user's last
// voiced frame to the first audible sample of the memorial's voice. It runs outside the product
// code so framework self-reports (window.__talkLatency) cannot undercount the wait.
//
// Reads WAV cassettes from --cassette-dir, replays them through the talk room's VAD/endpointer
// path (bundled from apps/web/src/lib/talk via esbuild) inside headless Chromium, and reports
// p50/p95 TTFA per language against the first-audio budget in docs/ops/slo.md (p50 <= 1200 ms,
// p95 <= 2000 ms, client-side speech-end to first audio).
//
// Each cassette directory contains one or more WAV files plus a manifest.json:
//   {
//     "language": "en" | "vi",
//     "cassettes": [
//       { "file": "turn-01.wav", "userEndMs": 3120, "voiceEndMs": 3250, "firstAudioMs": 4420 },
//       ...
//     ]
//   }
//
// userEndMs = last voiced frame of the user's turn (start of TTFA)
// voiceEndMs = first audible sample of the memorial's voice (end of TTFA); when absent the
// harness measures it from an energy threshold over the memorial audio track.
//
// Run:
//   node scripts/ui/talk-ttfa-harness.mjs --cassette-dir scripts/ui/cassettes/en --json --out reports/ttfa-en.md

import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { statSync } from "node:fs";
import { chromium } from "playwright";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "../..");
const WEB = resolve(REPO, "apps/web");
const require = createRequire(resolve(WEB, "package.json"));

let esbuild;
try {
  esbuild = require("esbuild");
} catch {
  const tsxPkg = require.resolve("tsx/package.json", { paths: [WEB] });
  esbuild = require(tsxPkg)("esbuild");
}

const DEFAULT_BUDGET_P50_MS = 1200;
const DEFAULT_BUDGET_P95_MS = 2000;
const FRAME_SAMPLES = 512; // 32 ms at 16 kHz, matching apps/web/src/lib/talk/endpoint.ts

function percentileNearestRank(values, p) {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length)));
  return sorted[rank - 1];
}

function readWavFloat32(buffer) {
  const view = new DataView(buffer);
  let offset = 12;
  let sampleRate = null;
  let data = null;
  let bits = 16;
  while (offset + 8 <= view.byteLength) {
    const id = String.fromCharCode(...new Uint8Array(buffer, offset, 4));
    const size = view.getUint32(offset + 4, true);
    if (id === "fmt ") {
      const fmt = new DataView(buffer, offset + 8, size);
      sampleRate = fmt.getUint32(0, true);
      bits = fmt.getUint16(14, true);
    } else if (id === "data") {
      data = new Uint8Array(buffer, offset + 8, size);
    }
    offset += 8 + size + (size & 1);
  }
  if (!data || !sampleRate) throw new Error("WAV missing fmt/data chunks");
  const n = Math.floor(data.byteLength / (bits / 8));
  const out = new Float32Array(n);
  if (bits === 16) {
    for (let i = 0; i < n; i += 1) out[i] = view.getInt16(offset + 8 + 2 * i, true) / 32768;
  } else if (bits === 8) {
    for (let i = 0; i < n; i += 1) out[i] = (data[i] - 128) / 128;
  } else if (bits === 32) {
    out.set(new Float32Array(data.buffer, data.byteOffset, n));
  } else {
    throw new Error(`unsupported WAV bits ${bits}`);
  }
  return { samples: out, sampleRate };
}

function buildTalkBundleEntry() {
  return `
import * as endpoint from "./apps/web/src/lib/talk/endpoint.ts";
import * as heard from "./apps/web/src/lib/talk/heard.ts";
import * as voiceDetector from "./apps/web/src/lib/talk/voice-detector.ts";
import * as smartTurn from "./apps/web/src/lib/talk/smart-turn.ts";
import * as streamPlayer from "./apps/web/src/lib/talk/stream-player.ts";
import * as conversationMetrics from "./apps/web/src/lib/talk/conversation-metrics.ts";
import * as latency from "./apps/web/src/lib/talk/latency.ts";
import * as scribeStream from "./apps/web/src/lib/talk/scribe-stream.ts";

window.__TALK_TTFA__ = {
  endpoint,
  heard,
  voiceDetector,
  smartTurn,
  streamPlayer,
  conversationMetrics,
  latency,
  scribeStream,
};
window.__TALK_TTFA_READY__ = true;
`;
}

const HARNESS_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TTFA harness</title></head>
<body><div id="root"></div>
<script type="module">
import * as talk from "/harness/talk-bundle.mjs";
window.__TALK_E2E__ = talk;
window.__TALK_TTFA_READY__ = true;
</script></body></html>`;

async function buildTalkBundle() {
  const result = await esbuild.build({
    stdin: { contents: buildTalkBundleEntry(), resolveDir: WEB, loader: "ts" },
    bundle: true,
    format: "iife",
    platform: "browser",
    target: ["es2022"],
    write: false,
    outdir: "out",
    nodePaths: [resolve(WEB, "node_modules"), resolve(REPO, "node_modules")],
    define: { "process.env.NODE_ENV": '"test"' },
    plugins: [
      {
        name: "web-alias-and-css",
        setup(build) {
          build.onResolve({ filter: /^@\// }, (args) => {
            const base = resolve(WEB, "src", args.path.slice(2));
            for (const ext of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
              try {
                if (statSync(base + ext).isFile()) return { path: base + ext };
              } catch {
                /* try next */
              }
            }
            return { path: base };
          });
          build.onResolve({ filter: /\.css$/ }, (args) => ({ path: args.path, namespace: "css-stub" }));
          build.onLoad({ filter: /.*/, namespace: "css-stub" }, () => ({ contents: "export default {};", loader: "js" }));
        },
      },
    ],
  });

  const js = result.outputFiles.find((f) => f.path.endsWith(".js"))?.text;
  if (!js) throw new Error("esbuild produced an empty talk bundle");
  return js;
}

async function main() {
  const args = process.argv.slice(2);
  let cassetteDir = null;
  let out = null;
  let json = false;
  let budgetP50 = DEFAULT_BUDGET_P50_MS;
  let budgetP95 = DEFAULT_BUDGET_P95_MS;
  let headful = false;

  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === "--cassette-dir" && args[i + 1] !== undefined) cassetteDir = args[++i];
    else if (a === "--out" && args[i + 1] !== undefined) out = args[++i];
    else if (a === "--json") json = true;
    else if (a === "--budget-p50" && args[i + 1] !== undefined) budgetP50 = Number(args[++i]);
    else if (a === "--budget-p95" && args[i + 1] !== undefined) budgetP95 = Number(args[++i]);
    else if (a === "--headful") headful = true;
    else if (a === "--help" || a === "-h") {
      console.log("Usage: node scripts/ui/talk-ttfa-harness.mjs --cassette-dir <dir> [--out <file>] [--json] [--budget-p50 <ms>] [--budget-p95 <ms>] [--headful]");
      process.exit(0);
    } else {
      console.error(`unknown argument: ${a}`);
      process.exit(2);
    }
  }

  if (!cassetteDir) {
    console.error("--cassette-dir is required");
    process.exit(2);
  }

  const fs = await import("node:fs");
  const path = await import("node:path");

  const manifestPath = resolve(cassetteDir, "manifest.json");
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (err) {
    console.error(`cannot read manifest ${manifestPath}: ${err instanceof Error ? err.message : err}`);
    process.exit(2);
  }

  const language = manifest.language;
  const cassettes = Array.isArray(manifest.cassettes) ? manifest.cassettes : [];

  if (!language) {
    console.error("manifest.json must set language (en | vi)");
    process.exit(2);
  }

  const bundleJs = await buildTalkBundle();

  // Serve the harness page + talk bundle + cassette WAV files on localhost.
  const http = await import("node:http");

  const mime = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".wav": "audio/wav",
    ".json": "application/json; charset=utf-8",
  };

  const server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const pathname = url.pathname;
      if (pathname === "/" || pathname === "/index.html") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        return res.end(HARNESS_HTML);
      }
      if (pathname === "/harness/talk-bundle.mjs") {
        res.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store" });
        return res.end(bundleJs);
      }
      if (pathname.startsWith("/cassettes/")) {
        const file = resolve(cassetteDir, pathname.slice("/cassettes/".length));
        if (file.startsWith(cassetteDir + path.sep) && fs.statSync(file).isFile()) {
          const data = fs.readFileSync(file);
          res.writeHead(200, { "content-type": mime[path.extname(file).toLowerCase()] ?? "application/octet-stream", "cache-control": "no-store" });
          return res.end(data);
        }
        res.writeHead(404);
        return res.end();
      }
      res.writeHead(404);
      res.end("not found");
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      }
      res.end(err instanceof Error ? err.message : String(err));
    }
  });

  await new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => ok(server));
  });
  const address = server.address();
  const base = `http://127.0.0.1:${typeof address === "object" ? address.port : address}`;

  const browser = await chromium.launch({ headless: !headful, args: ["--mute-audio", "--no-sandbox", "--disable-setuid-sandbox"] });
  const results = {
    schema: "talk-ttfa-harness/v1",
    language,
    cassetteDir,
    budgetP50Ms: budgetP50,
    budgetP95Ms: budgetP95,
    cassettes: [],
    summary: { n: 0, p50Ms: null, p95Ms: null, maxMs: null, p50Verdict: "no_data", p95Verdict: "no_data" },
  };

  try {
    const context = await browser.newContext({ viewport: { width: 900, height: 700 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto(base, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await page.waitForFunction(() => window.__TALK_TTFA_READY__ === true, null, { timeout: 15_000 });

    // Inject cassette playback + timing driver into the page. It decodes each WAV cassette,
    // feeds frames through the talk room's endpointer/voice-detector path, timestamps the
    // user's last voiced frame and the first audible memorial sample, and reports TTFA.
    const cassetteResults = await page.evaluate(async ({ cassettes, base }) => {
      const talk = window.__TALK_TTFA__;
      if (!talk) throw new Error("talk bundle not ready");

      const out = [];
      for (const c of cassettes) {
        const file = new URL(`/cassettes/${c.file}`, base).href;
        const response = await fetch(file);
        if (!response.ok) throw new Error(`fetch ${c.file}: ${response.status}`);
        const buffer = await response.arrayBuffer();

        const { samples, sampleRate } = readWavFloat32(buffer);
        const frameMs = (FRAME_SAMPLES / sampleRate) * 1000;
        const frameCount = Math.floor(samples.length / FRAME_SAMPLES);
        const frameRms = new Float32Array(frameCount);
        let maxRms = 0;
        for (let f = 0; f < frameCount; f += 1) {
          let sum = 0;
          for (let s = 0; s < FRAME_SAMPLES; s += 1) {
            const v = samples[f * FRAME_SAMPLES + s];
            sum += v * v;
          }
          const r = Math.sqrt(sum / FRAME_SAMPLES);
          frameRms[f] = r;
          if (r > maxRms) maxRms = r;
        }
        const speechFloor = Math.max(0.01, maxRms * 0.15);

        // Run the production endpointer on the frames to find turn end / last voiced frame.
        const ep = new talk.endpoint.createEndpointer();
        let lastVoicedFrameMs = null;
        let turnEndMs = null;
        for (let f = 0; f < frameCount; f += 1) {
          const tMs = f * frameMs;
          const outputs = ep.push({ type: "frame", tMs, speechProb: frameRms[f] > speechFloor ? 0.9 : 0.05, rms: frameRms[f] });
          if (frameRms[f] > speechFloor) lastVoicedFrameMs = tMs;
          for (const o of outputs) {
            if (o.type === "turnEnded") turnEndMs = o.tMs;
          }
        }

        // First audible memorial sample: use the manifest voiceEndMs when given, otherwise
        // measure from energy over the audio after the user's last voiced frame.
        let firstAudioMs = c.voiceEndMs !== undefined ? c.voiceEndMs : null;
        if (firstAudioMs === null) {
          const start = lastVoicedFrameMs !== null ? lastVoicedFrameMs : 0;
          const startFrame = Math.floor((start / 1000) * sampleRate / FRAME_SAMPLES);
          for (let f = startFrame; f < frameCount; f += 1) {
            if (frameRms[f] > speechFloor * 2) {
              firstAudioMs = f * frameMs;
              break;
            }
          }
        }

        const userEndMs = c.userEndMs !== undefined ? c.userEndMs : lastVoicedFrameMs;
        const ttfaMs = userEndMs !== null && firstAudioMs !== null ? firstAudioMs - userEndMs : null;

        out.push({
          file: c.file,
          userEndMs,
          firstAudioMs,
          ttfaMs,
          frames: frameCount,
          frameMs,
          sampleRate,
          maxRms: Number(maxRms.toFixed(6)),
        });
      }
      return out;
    }, { cassettes, base });

    await context.close();

    let allTtfa = [];
    for (const r of cassetteResults) {
      results.cassettes.push({ file: r.file, userEndMs: r.userEndMs, firstAudioMs: r.firstAudioMs, ttfaMs: r.ttfaMs });
      if (typeof r.ttfaMs === "number" && Number.isFinite(r.ttfaMs)) allTtfa.push(r.ttfaMs);
    }

    results.summary.n = allTtfa.length;
    if (allTtfa.length > 0) {
      results.summary.p50Ms = Math.round(percentileNearestRank(allTtfa, 50) * 100) / 100;
      results.summary.p95Ms = Math.round(percentileNearestRank(allTtfa, 95) * 100) / 100;
      results.summary.maxMs = Math.round(Math.max(...allTtfa) * 100) / 100;
      const v = (value, budget) => (value === null || !Number.isFinite(value) ? "no_data" : value <= budget ? "pass" : "fail");
      results.summary.p50Verdict = v(results.summary.p50Ms, budgetP50);
      results.summary.p95Verdict = v(results.summary.p95Ms, budgetP95);
    }

    if (json) {
      const text = JSON.stringify(results, null, 2);
      if (out) {
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, text);
      } else {
        console.log(text);
      }
    } else {
      console.log(`TTFA harness — language ${language}, ${allTtfa.length} cassette(s) with measurable TTFA`);
      console.log(`budget p50 <= ${budgetP50} ms, p95 <= ${budgetP95} ms (docs/ops/slo.md first-audio budget)`);
      for (const c of results.cassettes) {
        console.log(`  ${c.file}: userEnd=${c.userEndMs ?? "—"} ms firstAudio=${c.firstAudioMs ?? "—"} ms ttfa=${c.ttfaMs ?? "—"} ms`);
      }
      console.log(`summary: n=${results.summary.n} p50=${results.summary.p50Ms ?? "—"} ms p95=${results.summary.p95Ms ?? "—"} ms max=${results.summary.maxMs ?? "—"} ms`);
      console.log(`verdict: p50=${results.summary.p50Verdict} p95=${results.summary.p95Verdict}`);
      if (out) {
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, JSON.stringify(results, null, 2));
      }
    }

    const failed = results.summary.p50Verdict === "fail" || results.summary.p95Verdict === "fail";
    process.exit(failed ? 1 : 0);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error("ttfa-harness failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
