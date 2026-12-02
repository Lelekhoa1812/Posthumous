/**
 * ECAPA-TDNN speaker match for ADR 0011 §5 check 3 and DoD VO-1 / VO-2.
 *
 * Model: speechbrain/spkrec-ecapa-voxceleb
 * Revision: 0f99f2d0ebe89ac095bcc5903c4dd8f72b367286
 * Licence: Apache-2.0. The Hugging Face model card sets `license: apache-2.0`.
 * The SpeechBrain repository LICENSE is the Apache Licence, Version 2.0.
 * There is no non-commercial clause. Cite SpeechBrain when the model is used
 * for research or for a business. The VoxCeleb download page says that dataset
 * is available for research. That sentence covers the dataset, not this
 * checkpoint's Apache-2.0 grant.
 *
 * Card EER: 0.80% on the cleaned VoxCeleb1 test (cosine, release 05-03-21).
 * The SpeechBrain VoxCeleb recipe also lists 0.90% without s-norm and 0.80%
 * with s-norm on veri_test2.txt (VoxCeleb1-O). This runtime does not apply
 * s-norm. The product floor stays SPEAKER_SIMILARITY_FLOOR (0.25).
 *
 * The ONNX graph is a local export of `embedding_model` only (opset 17,
 * input `feats` [batch, frames, 80], output `embedding` [batch, 1, 192]).
 * SpeechBrain does not publish that file. It is about 80 MB, so it stays out
 * of git. Put it in object storage and set SPEAKER_ONNX_URL. The loader
 * checks ECAPA_ONNX_SHA256 and caches the bytes under /tmp
 * (or SPEAKER_ONNX_CACHE_DIR). A local file may use SPEAKER_ONNX_PATH.
 * Both paths refuse a hash mismatch.
 */

import { createHash, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { VoiceError } from "./errors";
import { speechBrainFbank, wavTo16kPcm, SPEECHBRAIN_FBANK } from "./fbank";
import { SPEAKER_SIMILARITY_FLOOR, type SpeakerVerifier } from "./speaker";

export const ECAPA_MODEL_ID = "speechbrain/spkrec-ecapa-voxceleb";
export const ECAPA_MODEL_REVISION = "0f99f2d0ebe89ac095bcc5903c4dd8f72b367286";
export const ECAPA_ONNX_SHA256 = "b4053bcc25b82a7ed0bfdedc7b0df9fb8d196c6ae9996deaf225012a13d97c47";
export const ECAPA_EMBEDDING_DIM = 192;
export const ECAPA_LICENCE = "Apache-2.0";

/**
 * One embedding longer than this is refused.
 * Accepted samples stop at 90 s. A longer enrolment file should use windows.
 */
const MAX_EMBED_SAMPLES = SPEECHBRAIN_FBANK.sampleRate * 96;
const MAX_MODEL_BYTES = 120 * 1024 * 1024;

export interface SubjectWindowScore {
  index: number;
  startSec: number;
  startSample: number;
  cosine: number;
  /** True when cosine is at or above the floor (default 0.25). */
  pass: boolean;
}

export interface WindowScoreOptions {
  windowSec?: number;
  hopSec?: number;
  floor?: number;
}

export interface LoadEcapaOptions {
  path?: string;
  url?: string;
  cacheDir?: string;
  sha256?: string;
  intraOpNumThreads?: number;
}

interface OrtTensor {
  data: ArrayLike<number>;
}

interface OrtSession {
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensor>>;
}

interface OrtNamespace {
  InferenceSession: {
    create(file: string, options?: Record<string, unknown>): Promise<OrtSession>;
  };
  Tensor: new (type: "float32", data: Float32Array, dims: readonly number[]) => unknown;
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function hashEquals(got: string, expect: string): boolean {
  if (got.length !== expect.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(expect));
}

export function l2normalize(values: ArrayLike<number>): Float64Array {
  const out = new Float64Array(values.length);
  let norm = 0;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] ?? 0;
    out[i] = v;
    norm += v * v;
  }
  norm = Math.sqrt(norm);
  if (norm < 1e-12) return out;
  for (let i = 0; i < out.length; i += 1) out[i] = (out[i] ?? 0) / norm;
  return out;
}

/** Cosine of two vectors. A zero vector scores 0. */
export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom < 1e-12) return 0;
  return dot / denom;
}

/**
 * Mean of L2-normalised embeddings, then L2-normalise the mean.
 * This is the bench centroid (`scripts/voice-bench/measure.py`).
 */
export function subjectCentroid(rows: readonly ArrayLike<number>[]): Float64Array {
  const first = rows[0];
  if (!first || rows.length === 0) throw new Error("subject centroid needs at least one embedding");
  const mean = new Float64Array(first.length);
  for (const row of rows) {
    for (let i = 0; i < mean.length; i += 1) mean[i] = (mean[i] ?? 0) + (row[i] ?? 0);
  }
  for (let i = 0; i < mean.length; i += 1) mean[i] = (mean[i] ?? 0) / rows.length;
  return l2normalize(mean);
}

/**
 * Slide 2 s windows with a 1 s hop over an enrolment WAV.
 * Each window is cosine-scored against the subject centroid.
 * A window shorter than 2 s at the end is left out.
 * The clean-cut selector drops windows where `pass` is false.
 * An empty list means the file is shorter than one window. Treat that as not measured.
 */
export async function scoreSubjectWindows(
  enrolmentWav: Uint8Array,
  centroid: ArrayLike<number>,
  embedSamples: (samples16k: Float32Array) => Promise<Float64Array>,
  options: WindowScoreOptions = {},
): Promise<SubjectWindowScore[]> {
  const windowSec = options.windowSec ?? 2;
  const hopSec = options.hopSec ?? 1;
  const floor = options.floor ?? SPEAKER_SIMILARITY_FLOOR;
  const pcm = wavTo16kPcm(enrolmentWav);
  const windowSamples = Math.round(windowSec * SPEECHBRAIN_FBANK.sampleRate);
  const hopSamples = Math.round(hopSec * SPEECHBRAIN_FBANK.sampleRate);
  if (windowSamples <= 0 || hopSamples <= 0) throw new Error("speaker window must be longer than 0 s");
  const scores: SubjectWindowScore[] = [];
  let index = 0;
  for (let start = 0; start + windowSamples <= pcm.length; start += hopSamples) {
    const slice = pcm.subarray(start, start + windowSamples);
    const embedding = await embedSamples(new Float32Array(slice));
    const score = cosine(embedding, centroid);
    scores.push({
      index,
      startSec: start / SPEECHBRAIN_FBANK.sampleRate,
      startSample: start,
      cosine: score,
      pass: score >= floor,
    });
    index += 1;
  }
  return scores;
}

export function speakerModelFromEnv(): LoadEcapaOptions {
  const file = process.env.SPEAKER_ONNX_PATH;
  const url = process.env.SPEAKER_ONNX_URL;
  const cacheDir = process.env.SPEAKER_ONNX_CACHE_DIR;
  return {
    ...(file ? { path: file } : {}),
    ...(url ? { url } : {}),
    ...(cacheDir ? { cacheDir } : {}),
  };
}

/**
 * Read a local ONNX file, or download one, and refuse it unless the sha256 matches.
 * Returns the path of the verified file. The download cache key is the hash.
 */
export async function resolveSpeakerModel(options: LoadEcapaOptions = {}): Promise<string> {
  const expect = (options.sha256 ?? ECAPA_ONNX_SHA256).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(expect)) throw new VoiceError("not_configured", "speaker model sha256 is not 64 hex characters");
  if (options.path) {
    let bytes: Buffer;
    try {
      bytes = await readFile(/*turbopackIgnore: true*/ options.path);
    } catch {
      throw new VoiceError("not_configured", "speaker model file is missing");
    }
    if (!hashEquals(sha256Hex(bytes), expect)) {
      throw new VoiceError("not_configured", "speaker model sha256 mismatch");
    }
    return options.path;
  }
  if (!options.url) throw new VoiceError("not_configured", "set SPEAKER_ONNX_PATH or SPEAKER_ONNX_URL");
  let url: URL;
  try {
    url = new URL(options.url);
  } catch {
    throw new VoiceError("not_configured", "speaker model URL is invalid");
  }
  if (url.protocol !== "https:") throw new VoiceError("not_configured", "speaker model URL must be https");
  const cacheDir = options.cacheDir ?? path.join(tmpdir(), "posthumous-speaker");
  await mkdir(cacheDir, { recursive: true });
  const dest = path.join(cacheDir, `${expect}.onnx`);
  try {
    const cached = await readFile(dest);
    if (hashEquals(sha256Hex(cached), expect)) return dest;
  } catch {
    // Cache miss. Download below.
  }
  const response = await fetch(url);
  if (!response.ok) throw new VoiceError("not_configured", `speaker model download failed (${response.status})`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_MODEL_BYTES) throw new VoiceError("not_configured", "speaker model is larger than 120 MB");
  if (!hashEquals(sha256Hex(bytes), expect)) throw new VoiceError("not_configured", "speaker model sha256 mismatch");
  const part = `${dest}.${process.pid}.part`;
  await writeFile(part, bytes);
  await rename(part, dest);
  return dest;
}

export class EcapaSpeakerVerifier implements SpeakerVerifier {
  /** Milliseconds spent inside InferenceSession.create. */
  readonly loadMs: number;
  private readonly embeddingCache = new Map<string, Float64Array>();

  constructor(
    private readonly session: OrtSession,
    private readonly ort: OrtNamespace,
    loadMs = 0,
  ) {
    this.loadMs = loadMs;
  }

  async embedPcm(samples: Float32Array, sampleRate = SPEECHBRAIN_FBANK.sampleRate): Promise<Float64Array> {
    const samples16k =
      sampleRate === SPEECHBRAIN_FBANK.sampleRate
        ? samples.length
        : Math.round((samples.length * SPEECHBRAIN_FBANK.sampleRate) / sampleRate);
    if (samples16k > MAX_EMBED_SAMPLES) {
      throw new VoiceError("invalid_audio", "speaker clip is longer than 96 s; score it in windows");
    }
    const feats = speechBrainFbank(samples, sampleRate);
    const tensor = new this.ort.Tensor("float32", feats.data, [1, feats.frames, feats.mels]);
    const out = await this.session.run({ feats: tensor });
    const embedding = out.embedding;
    if (!embedding) throw new VoiceError("provider_error", "speaker model returned no embedding");
    const values = new Float64Array(ECAPA_EMBEDDING_DIM);
    for (let i = 0; i < ECAPA_EMBEDDING_DIM; i += 1) values[i] = embedding.data[i] ?? 0;
    return l2normalize(values);
  }

  /** Byte hashes, memoised per buffer: a reference set is hashed once, not on every window. */
  private readonly hashes = new WeakMap<Uint8Array, string>();
  /** Centroid per reference set (ordered hashes of the entries kept). */
  private readonly centroids = new Map<string, Float64Array>();

  private hashOf(bytes: Uint8Array): string {
    let key = this.hashes.get(bytes);
    if (!key) {
      key = sha256Hex(bytes);
      this.hashes.set(bytes, key);
    }
    return key;
  }

  async embedWav(bytes: Uint8Array): Promise<Float64Array> {
    const key = this.hashOf(bytes);
    const hit = this.embeddingCache.get(key);
    if (hit) return new Float64Array(hit);
    let pcm: Float32Array;
    try {
      pcm = wavTo16kPcm(bytes);
    } catch (error) {
      const message = error instanceof Error ? error.message : "speaker audio is not 16-bit WAV PCM";
      throw new VoiceError("invalid_audio", message);
    }
    const embedding = await this.embedPcm(pcm, SPEECHBRAIN_FBANK.sampleRate);
    this.embeddingCache.set(key, embedding);
    // ECAPA embeddings are 192 floats; 2,048 entries is about 3 MB and covers a whole activation.
    if (this.embeddingCache.size > 2048) {
      const oldest = this.embeddingCache.keys().next().value;
      if (oldest) this.embeddingCache.delete(oldest);
    }
    return new Float64Array(embedding);
  }

  /**
   * Cosine between `clip` and the centroid of `reference`.
   * Both sides are WAV PCM. The centroid matches the voice bench.
   */
  async similarity(reference: readonly Uint8Array[], clip: Uint8Array): Promise<number> {
    if (reference.length === 0) throw new VoiceError("invalid_audio", "speaker reference audio is empty");
    // No self-inclusion: a reference entry with the same bytes as the clip is left out of the centroid it is scored against.
    const clipKey = this.hashOf(clip);
    const kept = reference.filter((bytes) => this.hashOf(bytes) !== clipKey);
    if (kept.length === 0) throw new VoiceError("invalid_audio", "speaker reference is empty once the clip is left out");
    const setKey = sha256Hex(new TextEncoder().encode(kept.map((bytes) => this.hashOf(bytes)).join(",")));
    let centroid = this.centroids.get(setKey);
    if (!centroid) {
      const rows: Float64Array[] = [];
      for (const bytes of kept) rows.push(await this.embedWav(bytes));
      centroid = subjectCentroid(rows);
      this.centroids.set(setKey, centroid);
      if (this.centroids.size > 64) {
        const oldest = this.centroids.keys().next().value;
        if (oldest) this.centroids.delete(oldest);
      }
    }
    return cosine(await this.embedWav(clip), centroid);
  }

  /** VO-2: per-window cosine of an enrolment file against a subject centroid. */
  scoreWindows(enrolmentWav: Uint8Array, centroid: ArrayLike<number>, options?: WindowScoreOptions): Promise<SubjectWindowScore[]> {
    return scoreSubjectWindows(enrolmentWav, centroid, (samples) => this.embedPcm(samples), options);
  }
}

async function loadOrt(): Promise<OrtNamespace> {
  const ort = (await import("onnxruntime-node")) as unknown as OrtNamespace;
  return ort;
}

/**
 * Load the pinned ECAPA graph. Pass a path or an https URL.
 * With no argument, read SPEAKER_ONNX_PATH or SPEAKER_ONNX_URL.
 */
export async function loadEcapaSpeakerVerifier(options?: LoadEcapaOptions): Promise<EcapaSpeakerVerifier> {
  const source = options ?? speakerModelFromEnv();
  const file = await resolveSpeakerModel(source);
  const ort = await loadOrt();
  const threads = source.intraOpNumThreads ?? 1;
  const started = performance.now();
  const session = await ort.InferenceSession.create(file, {
    executionProviders: ["cpu"],
    intraOpNumThreads: threads,
    interOpNumThreads: 1,
    graphOptimizationLevel: "all",
  });
  return new EcapaSpeakerVerifier(session, ort, performance.now() - started);
}
