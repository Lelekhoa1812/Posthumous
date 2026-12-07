// Downloads the Pipecat Smart Turn v3 end-of-turn model into public/smart-turn/ and checks its sha256.
// Runs before dev and build. The output is gitignored; the URL and sha256 below are pinned.
//
// Fail closed on integrity: a file whose sha256 does not match is never written, and the script exits 1.
// Fail open on availability: if the download fails (offline, host down), the script warns and exits 0. The app then
// keeps the fixed silence windows for hands-free end-of-turn, as it did before the model existed.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = join(appRoot, "public", "smart-turn");

/** Must match SMART_TURN_MODEL_URL in src/lib/talk/smart-turn-core.ts. Source: huggingface.co/pipecat-ai/smart-turn-v3 (BSD-2-Clause). */
const MODEL = {
  name: "smart-turn-v3.2-cpu.onnx",
  url: "https://huggingface.co/pipecat-ai/smart-turn-v3/resolve/main/smart-turn-v3.2-cpu.onnx",
  sha256: "2bb026316b14a660486a75b1733cd3fbab8c2fd0314dc9af7be49f8cca967e4f",
  bytes: 8679182,
};

const file = join(target, MODEL.name);
const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

mkdirSync(target, { recursive: true });

if (existsSync(file) && sha256(readFileSync(file)) === MODEL.sha256) {
  console.log(`Smart Turn model present and verified (${MODEL.name})`);
  process.exit(0);
}
// A stale or unverified file must not be served.
rmSync(file, { force: true });

let buffer;
try {
  const response = await fetch(MODEL.url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MODEL.bytes * 2) throw new Error("unexpected model size");
  buffer = Buffer.from(await response.arrayBuffer());
} catch (error) {
  console.warn(`Smart Turn model not downloaded (${error instanceof Error ? error.message : "unknown error"}). Hands-free uses the fixed silence windows.`);
  process.exit(0);
}

const digest = sha256(buffer);
if (digest !== MODEL.sha256) {
  console.error(`Smart Turn model sha256 mismatch: expected ${MODEL.sha256}, got ${digest}. Not written.`);
  process.exit(1);
}

const temp = `${file}.partial`;
writeFileSync(temp, buffer);
renameSync(temp, file);
console.log(`Smart Turn model downloaded and verified to public/smart-turn (${buffer.length} bytes)`);
