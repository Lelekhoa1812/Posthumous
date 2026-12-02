// Copies the in-browser VAD runtime (Silero model, AudioWorklet, onnxruntime-web WASM) into public/vad/.
// Runs before dev and build. The output is gitignored; the package versions are pinned in package.json.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// Resolve through the packages' entry points: vad-web does not export its package.json.
const requireFromApp = createRequire(join(appRoot, "package.json"));
const vadEntry = requireFromApp.resolve("@ricky0123/vad-web");
const ortEntry = createRequire(vadEntry).resolve("onnxruntime-web/wasm");

const vadDist = dirname(vadEntry);
const ortDist = dirname(ortEntry);
const target = join(appRoot, "public", "vad");

/** The model must match the one MicVAD loads: model "v5" in src/lib/talk/voice-detector.ts. */
const files = [
  [vadDist, "vad.worklet.bundle.min.js"],
  [vadDist, "silero_vad_v5.onnx"],
  [ortDist, "ort-wasm-simd-threaded.mjs"],
  [ortDist, "ort-wasm-simd-threaded.wasm"],
];

mkdirSync(target, { recursive: true });
for (const [from, name] of files) {
  copyFileSync(join(from, name), join(target, name));
}
console.log(`VAD assets copied to public/vad (${files.length} files)`);
