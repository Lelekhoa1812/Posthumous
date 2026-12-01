import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readObjectBytes } from "@posthumous/storage";
import { ECAPA_ONNX_SHA256, loadEcapaSpeakerVerifier, speakerModelFromEnv, type SpeakerVerifier } from "@posthumous/voice";

/** Written once by an operator with STORE_SCOPE=production. Preview reads the same key; the weights are Apache-2.0. */
export const SPEAKER_MODEL_OBJECT_KEY = `models/speaker/ecapa-tdnn-${ECAPA_ONNX_SHA256}.onnx`;
const MAX_MODEL_BYTES = 120 * 1024 * 1024;

let loaded: SpeakerVerifier | undefined;
let pending: Promise<SpeakerVerifier | undefined> | null = null;

export function loadedSpeakerVerifier(): SpeakerVerifier | undefined {
  return loaded;
}

/**
 * Loads the pinned ECAPA model once per instance. A failure resolves to undefined:
 * the clone then records the speaker score as not measured, and strict activation refuses it.
 */
export function ensureSpeakerVerifier(): Promise<SpeakerVerifier | undefined> {
  if (loaded) return Promise.resolve(loaded);
  pending ??= load().then(
    (verifier) => {
      loaded = verifier;
      return verifier;
    },
    (err: unknown) => {
      pending = null;
      console.warn("speaker model unavailable:", err instanceof Error ? err.message : "unknown error");
      return undefined;
    },
  );
  return pending;
}

async function load(): Promise<SpeakerVerifier> {
  const fromEnv = speakerModelFromEnv();
  if (fromEnv.path || fromEnv.url) return loadEcapaSpeakerVerifier(fromEnv);
  const file = await cachedModelFile();
  try {
    return await loadEcapaSpeakerVerifier({ path: file });
  } catch (err) {
    await rm(file, { force: true });
    throw err;
  }
}

async function cachedModelFile(): Promise<string> {
  const file = path.join(tmpdir(), "posthumous-speaker", `${ECAPA_ONNX_SHA256}.onnx`);
  const present = await stat(file).then((s) => s.isFile(), () => false);
  if (present) return file;
  const bytes = await readObjectBytes({ key: SPEAKER_MODEL_OBJECT_KEY, maxBytes: MAX_MODEL_BYTES });
  await mkdir(path.dirname(file), { recursive: true });
  const part = `${file}.${process.pid}.part`;
  await writeFile(part, bytes);
  await rename(part, file);
  return file;
}
