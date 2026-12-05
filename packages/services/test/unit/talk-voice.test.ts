import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  WAV_STREAM_PLACEHOLDER_SIZE,
  encodeWav,
  measureLoudness,
  parseWav,
  readWavInfoTags,
  SENTENCE_GAP_MS,
  speechSegments,
  spokenText,
  splitSpeechChunks,
} from "@posthumous/voice";

/**
 * Named mocks for this file:
 * - the database is a mock store. Each query resolves to the rows the test sets for its table; the SQL is covered by the integration suite.
 * - the ABAC decision is a mock. The decide() rules are covered in the core tests.
 * - the talk gate and session lookup are mocks, so each refusal can be set directly.
 * - the synthesiser and the byte cache are mocks injected through configureVoiceRuntimeForTests.
 * The spoken-text normalisation, the cache key and the SPEAK-only rule are the real code.
 */
const SESSION = "00000000-0000-4000-8000-0000000000d1";
const TURN = "00000000-0000-4000-8000-0000000000d2";
const SUBJECT = "00000000-0000-4000-8000-0000000000d3";
const WS = "00000000-0000-4000-8000-0000000000d4";
const VIEWER = "00000000-0000-4000-8000-0000000000d5";
const SNAP = "00000000-0000-4000-8000-0000000000d6";
const REPLICA = "00000000-0000-4000-8000-0000000000d7";
const FISH = "fish_audio:0123456789ab:voice_abc";
const DISPLAY = "The river market sold mangoes on Sunday mornings.";
const SPOKEN = "Your aunt shared a story. The river market sold mangoes on Sunday mornings.";

const fake: { rows: Record<string, Record<string, unknown>[]>; inserted: { table: string; values: Record<string, unknown> }[] } = {
  rows: {},
  inserted: [],
};
const abac: { deny: string | null; actions: string[] } = { deny: null, actions: [] };
const gate: { state: "open" | "closed" | "unpublished" } = { state: "open" };
const synthCalls: { text: string; language?: string }[] = [];
const byteStore = new Map<string, Uint8Array>();

vi.mock("@posthumous/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/db")>();
  const chain = (table: string) => {
    const api = {
      select: () => api,
      where: () => api,
      orderBy: () => api,
      executeTakeFirst: async () => fake.rows[table]?.[0],
      execute: async () => fake.rows[table] ?? [],
    };
    return api;
  };
  const tx = {
    selectFrom: (table: string) => chain(table),
    insertInto: (table: string) => ({
      values: (values: Record<string, unknown>) => ({
        execute: async () => {
          fake.inserted.push({ table, values });
          return [];
        },
      }),
    }),
  };
  return { ...actual, withActor: async (_actor: unknown, fn: (t: unknown) => unknown) => fn(tx) };
});

vi.mock("../../src/abac-context", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/abac-context")>();
  return {
    ...actual,
    requireAbac: async (_tx: unknown, _account: string, _subject: string, action: string) => {
      abac.actions.push(action);
      if (abac.deny) {
        const { ServiceError } = await import("../../src/errors");
        throw new ServiceError("forbidden", abac.deny);
      }
      return { workspaceId: WS, policyEpoch: 1 };
    },
  };
});

vi.mock("../../src/talk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/talk")>();
  return {
    ...actual,
    loadSession: async () => ({ id: SESSION, subject_id: SUBJECT, snapshot_id: SNAP, workspace_id: WS }),
    getTalkGate: async () => ({ state: gate.state, subjectId: SUBJECT, displayName: "Mai" }),
  };
});

const { configureVoiceRuntimeForTests } = await import("../../src/voice");
const { speakTalkLine, speakTalkCue, streamTalkLinePcm, estimateSeconds } = await import("../../src/talk-voice");

const utterance = (text: string, kind: "DIRECT" | "UNKNOWN" = "DIRECT") => ({ text, kind, claimIds: [], evidence: [] });

function turnRow(utterances: ReturnType<typeof utterance>[], speech: unknown, state = "COMMITTED") {
  return {
    id: TURN,
    state,
    output_envelope: {
      turnId: TURN,
      snapshotId: SNAP,
      policyEpoch: 1,
      mode: "MEMORIAL_TEXT",
      disclosure: "AI_REPRESENTATION",
      outcome: "ANSWER",
      utterances,
    },
    speech,
  };
}

const plan = (lines: unknown[]) => ({ locale: "en", lines });

const replicaRow = { id: REPLICA, workspace_id: WS, opaque_provider_ref: FISH, state: "ACTIVE" };

function freshState() {
  fake.rows = {
    turns: [
      turnRow([utterance(DISPLAY)], plan([{ text: DISPLAY, voice: "SPEAK", speakText: SPOKEN, caption: null }])),
    ],
    replicas: [replicaRow],
    speech_usage: [],
  };
  fake.inserted = [];
  abac.deny = null;
  abac.actions = [];
  gate.state = "open";
  synthCalls.length = 0;
  byteStore.clear();
}

const request = { sessionId: SESSION, turnId: TURN, lineIndex: 0 };
const actor = { accountId: VIEWER, traceId: "trace-1" };

beforeEach(() => {
  freshState();
  configureVoiceRuntimeForTests({
    // Named mock synthesiser: returns two seconds of silent WAV and records the text it was asked to speak.
    synthesiser: {
      async speak(_ref: unknown, text: string, opts?: { language?: string }) {
        synthCalls.push({ text, language: opts?.language });
        return { bytes: encodeWav(new Float32Array(48_000), 24_000), mime: "audio/wav" };
      },
    } as never,
    // Named mock byte cache, same contract as the preview cache.
    previewCache: {
      async read(key: string) {
        return byteStore.get(key) ?? null;
      },
      async write(key: string, bytes: Uint8Array) {
        byteStore.set(key, bytes);
      },
    } as never,
  });
});

describe("speakTalkLine: the gate and the committed turn", () => {
  it("refuses a closed talk", async () => {
    gate.state = "closed";
    await expect(speakTalkLine(actor, request)).rejects.toMatchObject({ message: "talk_closed" });
    expect(synthCalls).toHaveLength(0);
  });

  it("refuses an unpublished memorial", async () => {
    gate.state = "unpublished";
    await expect(speakTalkLine(actor, request)).rejects.toMatchObject({ message: "talk_unpublished" });
  });

  it("refuses a turn that is not committed or not in this session", async () => {
    fake.rows.turns = [turnRow([utterance(DISPLAY)], null, "PROCESSING")];
    await expect(speakTalkLine(actor, request)).rejects.toMatchObject({ message: "turn_unknown" });
    fake.rows.turns = [];
    await expect(speakTalkLine(actor, request)).rejects.toMatchObject({ message: "turn_unknown" });
  });

  it("refuses a line index the committed turn does not have", async () => {
    await expect(speakTalkLine(actor, { ...request, lineIndex: 3 })).rejects.toMatchObject({ message: "line_not_found" });
  });

  it("rejects a malformed request before any read", async () => {
    await expect(speakTalkLine(actor, { ...request, lineIndex: -1 })).rejects.toThrow();
    expect(synthCalls).toHaveLength(0);
  });
});

describe("speakTalkLine: only SPEAK lines are spoken", () => {
  it("refuses a TEXT_ONLY line", async () => {
    fake.rows.turns = [turnRow([utterance(DISPLAY)], plan([{ text: DISPLAY, voice: "TEXT_ONLY", speakText: null, caption: null }]))];
    await expect(speakTalkLine(actor, request)).rejects.toMatchObject({ message: "line_not_speakable" });
    expect(synthCalls).toHaveLength(0);
  });

  it("refuses a turn with no stored speech plan", async () => {
    fake.rows.turns = [turnRow([utterance(DISPLAY)], null)];
    await expect(speakTalkLine(actor, request)).rejects.toMatchObject({ message: "line_not_speakable" });
  });

  it("refuses an ungrounded utterance even when a SPEAK line has the same text", async () => {
    fake.rows.turns = [
      turnRow([utterance("I do not have a story for that.", "UNKNOWN")], plan([{ text: "I do not have a story for that.", voice: "SPEAK", speakText: "I do not have a story for that.", caption: null }])),
    ];
    await expect(speakTalkLine(actor, request)).rejects.toMatchObject({ message: "line_not_speakable" });
    expect(synthCalls).toHaveLength(0);
  });
});

describe("speakTalkLine: permission, replica and allowance", () => {
  it("refuses when ABAC does not allow the memorial voice", async () => {
    abac.deny = "consent_required";
    await expect(speakTalkLine(actor, request)).rejects.toMatchObject({ message: "voice_not_permitted" });
    expect(abac.actions).toEqual(["memorial_voice"]);
    expect(synthCalls).toHaveLength(0);
  });

  it("refuses unless the subject has exactly one ACTIVE voice", async () => {
    fake.rows.replicas = [replicaRow, { ...replicaRow, id: "00000000-0000-4000-8000-0000000000e1" }];
    await expect(speakTalkLine(actor, request)).rejects.toMatchObject({ message: "voice_unavailable" });
    fake.rows.replicas = [];
    await expect(speakTalkLine(actor, request)).rejects.toMatchObject({ message: "voice_unavailable" });
  });

  it("refuses a voice that is not held by Fish", async () => {
    fake.rows.replicas = [{ ...replicaRow, opaque_provider_ref: "elevenlabs:0123456789ab:voice_abc" }];
    await expect(speakTalkLine(actor, request)).rejects.toMatchObject({ message: "voice_unavailable" });
    expect(synthCalls).toHaveLength(0);
  });

  it("refuses when today's synthetic voice minutes plus this line exceed the allowance", async () => {
    // config/limits.yaml: synthetic_voice_minutes_per_viewer_day is 10, so 600 seconds. 599 used plus a short line is over.
    fake.rows.speech_usage = [{ units: "599", unit_kind: "audio_seconds", feature: "tts", created_at: new Date() }];
    await expect(speakTalkLine(actor, request)).rejects.toMatchObject({ message: "voice_quota_exceeded" });
    expect(synthCalls).toHaveLength(0);
  });

  it("does not count yesterday's usage against today", async () => {
    const yesterday = new Date(Date.now() - 36 * 60 * 60 * 1000);
    fake.rows.speech_usage = [{ units: "600", unit_kind: "audio_seconds", feature: "tts", created_at: yesterday }];
    const out = await speakTalkLine(actor, request);
    expect(out.aiLabel).toBe(true);
  });
});

describe("speakTalkLine: audio", () => {
  it("speaks the committed speech string through spokenText, not the screen text", async () => {
    const out = await speakTalkLine(actor, request);
    // The synthesiser receives the spoken form of the committed speech string, chunk by chunk.
    const expected = splitSpeechChunks(spokenText(SPOKEN, "en")).map((chunk) => chunk.text);
    expect(synthCalls.map((call) => call.text)).toEqual(expected);
    expect(synthCalls.some((call) => call.text.includes("Your aunt shared a story"))).toBe(true);
    expect(synthCalls.every((call) => call.language === "en")).toBe(true);
    expect(out.mime).toBe("audio/wav");
    expect(out.aiLabel).toBe(true);
    expect(out.durationMs).toBeGreaterThan(0);
    // Provenance: headers say AI-generated, and the WAV container carries the same disclosure in LIST/INFO.
    expect(out.headers["x-ai-generated"]).toBe("true");
    expect(out.headers["x-ai-disclosure"]).toBe("AI_REPRESENTATION");
    expect(out.headers["x-ai-generator"]).toMatch(/^posthumous-tts\/fish_audio\//);
    expect(Buffer.from(out.bytes).includes(Buffer.from("AI_REPRESENTATION"))).toBe(true);
    expect(Buffer.from(out.bytes).includes(Buffer.from("posthumous-tts/fish_audio/"))).toBe(true);
  });

  it("reuses the cached audio for the same line", async () => {
    const first = await speakTalkLine(actor, request);
    const chunks = splitSpeechChunks(spokenText(SPOKEN, "en")).length;
    expect(synthCalls).toHaveLength(chunks);
    const second = await speakTalkLine(actor, request);
    expect(synthCalls).toHaveLength(chunks);
    expect(Array.from(second.bytes)).toEqual(Array.from(first.bytes));
  });

  it("records the delivered seconds for the viewer, on every delivery", async () => {
    await speakTalkLine(actor, request);
    await speakTalkLine(actor, request);
    const usage = fake.inserted.filter((row) => row.table === "speech_usage");
    expect(usage).toHaveLength(2);
    expect(usage[0]?.values).toMatchObject({
      workspace_id: WS,
      account_id: VIEWER,
      provider: "fish_audio",
      key_fp: "0123456789ab",
      feature: "tts",
      unit_kind: "audio_seconds",
      status: "OK",
    });
    expect(Number(usage[0]?.values.units)).toBeGreaterThanOrEqual(1);
  });

  it("reserves estimated seconds before calling synthesis so concurrent requests cannot race past the daily cap", async () => {
    let usageCountAtSynth = -1;
    configureVoiceRuntimeForTests({
      synthesiser: {
        async speak(_ref: unknown, text: string, opts?: { language?: string }) {
          usageCountAtSynth = fake.inserted.filter((row) => row.table === "speech_usage").length;
          synthCalls.push({ text, language: opts?.language });
          return { bytes: encodeWav(new Float32Array(48_000), 24_000), mime: "audio/wav" };
        },
      } as never,
      previewCache: {
        async read(key: string) {
          return byteStore.get(key) ?? null;
        },
        async write(key: string, bytes: Uint8Array) {
          byteStore.set(key, bytes);
        },
      } as never,
    });
    await speakTalkLine(actor, request);
    expect(usageCountAtSynth).toBe(1);
  });

  it("estimates a line at 150 words a minute, at least one second", () => {
    expect(estimateSeconds("")).toBe(1);
    expect(estimateSeconds(Array.from({ length: 150 }, () => "word").join(" "))).toBe(60);
  });
});

describe("speakTalkLine: per-sentence segments", () => {
  const segments = () => speechSegments(splitSpeechChunks(spokenText(SPOKEN, "en")));

  it("synthesises only the asked segment, so the first sentence can play before the rest exists", async () => {
    expect(segments().length).toBe(2);
    const first = await speakTalkLine(actor, { ...request, segment: 0 });
    expect(synthCalls.map((call) => call.text)).toEqual(segments()[0]!.chunks.map((chunk) => chunk.text));
    expect(first.segmentCount).toBe(2);
    expect(first.gapAfterMs).toBe(SENTENCE_GAP_MS);
    const last = await speakTalkLine(actor, { ...request, segment: 1 });
    expect(last.gapAfterMs).toBe(0);
    expect(synthCalls.map((call) => call.text).join(" ")).toBe(segments().flatMap((segment) => segment.chunks.map((chunk) => chunk.text)).join(" "));
  });

  it("caches segments apart from the whole line and records usage per delivery", async () => {
    await speakTalkLine(actor, { ...request, segment: 0 });
    await speakTalkLine(actor, { ...request, segment: 0 });
    expect(synthCalls).toHaveLength(segments()[0]!.chunks.length);
    await speakTalkLine(actor, request);
    expect(synthCalls.length).toBeGreaterThan(segments()[0]!.chunks.length);
    expect(fake.inserted.filter((row) => row.table === "speech_usage")).toHaveLength(3);
  });

  it("refuses a segment the line does not have, before any synthesis", async () => {
    await expect(speakTalkLine(actor, { ...request, segment: 5 })).rejects.toMatchObject({ message: "segment_not_found" });
    expect(synthCalls).toHaveLength(0);
    await expect(speakTalkLine(actor, { ...request, segment: -1 })).rejects.toThrow();
  });

  it("whole-line requests are unchanged", async () => {
    const out = await speakTalkLine(actor, request);
    expect(out.segmentCount).toBe(2);
    expect(out.gapAfterMs).toBe(0);
  });
});

describe("speakTalkCue: catalogue words only", () => {
  const cue = { sessionId: SESSION, locale: "en", cueIndex: 0 };

  it("speaks a fixed catalogue cue, labelled AI, and counts the seconds", async () => {
    const audio = await speakTalkCue(actor, cue);
    expect(audio.aiLabel).toBe(true);
    expect(audio.mime).toBe("audio/wav");
    expect(synthCalls).toHaveLength(1);
    expect(synthCalls[0]!.text).toMatch(/one moment/i);
    expect(abac.actions).toContain("memorial_voice");
    expect(fake.inserted.some((row) => row.table === "speech_usage")).toBe(true);
  });

  it("wraps an unknown position to a catalogue line and never takes words from the request", async () => {
    await speakTalkCue(actor, { ...cue, cueIndex: 7 });
    expect(synthCalls[0]!.text).toMatch(/just a moment/i);
    await expect(speakTalkCue(actor, { ...cue, text: "anything" })).rejects.toThrow();
  });

  it("speaks the Vietnamese catalogue line for a Vietnamese room", async () => {
    await speakTalkCue(actor, { ...cue, locale: "vi" });
    expect(synthCalls[0]!.language).toBe("vi");
    expect(synthCalls[0]!.text).toContain("chờ một chút");
  });

  it("is refused by the same gates as a line", async () => {
    gate.state = "closed";
    await expect(speakTalkCue(actor, cue)).rejects.toMatchObject({ message: "talk_closed" });
    gate.state = "open";
    abac.deny = "no_voice";
    await expect(speakTalkCue(actor, cue)).rejects.toMatchObject({ message: "voice_not_permitted" });
    abac.deny = null;
    fake.rows.replicas = [];
    await expect(speakTalkCue(actor, cue)).rejects.toMatchObject({ message: "voice_unavailable" });
    expect(synthCalls).toHaveLength(0);
  });
});

function sineInt16Pcm(seconds: number, sampleRate: number, amplitude: number, freqHz = 440): Uint8Array {
  const count = Math.round(seconds * sampleRate);
  const buf = new Uint8Array(count * 2);
  const view = new DataView(buf.buffer);
  for (let i = 0; i < count; i += 1) {
    const sample = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * amplitude;
    const int16 = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)));
    view.setInt16(i * 2, int16, true);
  }
  return buf;
}

async function drainReadable(stream: ReadableStream<Uint8Array>): Promise<{ chunks: Uint8Array[]; bytes: Uint8Array }> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      if (step.value) {
        chunks.push(step.value);
        total += step.value.byteLength;
      }
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { chunks, bytes };
}

describe("streamTalkLinePcm: streaming PCM with provenance, loudness and gates", () => {
  const pcmCalls: { text: string; language: string; sampleRate: number }[] = [];

  beforeEach(() => {
    pcmCalls.length = 0;
  });

  it("streams a RIFF header with LIST/INFO provenance before upstream EOF", async () => {
    let releaseTail!: () => void;
    const tailGate = new Promise<void>((resolve) => {
      releaseTail = resolve;
    });
    const pcmChunk = sineInt16Pcm(0.6, 24_000, 0.12);

    configureVoiceRuntimeForTests({
      // Named mock PCM streamer: pauses before yielding the second chunk so header-before-EOF is observable.
      pcmStreamer: async (req) => {
        pcmCalls.push({ text: req.text, language: req.language, sampleRate: req.sampleRate });
        return {
          sampleRate: 24_000,
          ttfbMs: 12,
          requestId: "req-stream-1",
          stream: {
            async *[Symbol.asyncIterator]() {
              yield pcmChunk.subarray(0, pcmChunk.byteLength / 2);
              await tailGate;
              yield pcmChunk.subarray(pcmChunk.byteLength / 2);
            },
          },
        };
      },
      previewCache: {
        async read(key: string) {
          return byteStore.get(key) ?? null;
        },
        async write(key: string, bytes: Uint8Array) {
          byteStore.set(key, bytes);
        },
      } as never,
    });

    const out = await streamTalkLinePcm(actor, { ...request, segment: 0 });
    expect(out.aiLabel).toBe(true);
    expect(out.mime).toBe("audio/wav");
    expect(out.cached).toBe(false);
    expect(out.sampleRate).toBe(24_000);
    expect(out.segmentCount).toBe(2);
    expect(out.gapAfterMs).toBe(SENTENCE_GAP_MS);
    expect(out.headers["x-ai-generated"]).toBe("true");
    expect(out.headers["x-ai-disclosure"]).toBe("AI_REPRESENTATION");
    expect(out.headers["x-ai-generator"]).toMatch(/^posthumous-tts\/fish_audio\//);
    expect(out.headers["x-ai-generated-at"]).toBeTruthy();
    expect(out.headers["content-credentials"]).toContain("trainedAlgorithmicMedia");

    // First chunk must arrive immediately with RIFF/WAVE + LIST/INFO provenance while upstream is still paused.
    const reader = out.stream.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);
    const headerBytes = first.value!;
    expect(String.fromCharCode(...headerBytes.subarray(0, 4))).toBe("RIFF");
    expect(new DataView(headerBytes.buffer, headerBytes.byteOffset, headerBytes.byteLength).getUint32(4, true)).toBe(
      WAV_STREAM_PLACEHOLDER_SIZE,
    );
    const tags = readWavInfoTags(headerBytes);
    expect(tags.ICMT).toContain("AI_REPRESENTATION");
    expect(tags.ISFT).toMatch(/^posthumous-tts\/fish_audio\//);
    // Nothing cached yet before EOF.
    expect(byteStore.size).toBe(0);

    // Unblock upstream and drain the remainder of the stream.
    releaseTail();
    while (!(await reader.read()).done) {
      // drain
    }
    reader.releaseLock();
    const settled = await out.done;
    expect(settled.completed).toBe(true);
    expect(settled.durationMs).toBeGreaterThan(400);
    expect(byteStore.size).toBe(1);
  });

  it("normalises quiet 24 kHz PCM to ~-16 LUFS and caches a finalised WAV on clean EOF", async () => {
    // Quiet -32 dBFS 440 Hz tone (1.5 s) split across odd-byte chunk boundaries.
    const quietPcm = sineInt16Pcm(1.5, 24_000, 0.025);

    configureVoiceRuntimeForTests({
      pcmStreamer: async (req) => {
        pcmCalls.push({ text: req.text, language: req.language, sampleRate: req.sampleRate });
        return {
          sampleRate: 24_000,
          ttfbMs: 8,
          requestId: "req-stream-2",
          stream: {
            async *[Symbol.asyncIterator]() {
              // Deliberately split on odd byte boundaries to exercise odd-byte carry end-to-end.
              yield quietPcm.subarray(0, 9_501);
              yield quietPcm.subarray(9_501, 27_333);
              yield quietPcm.subarray(27_333);
            },
          },
        };
      },
      previewCache: {
        async read(key: string) {
          return byteStore.get(key) ?? null;
        },
        async write(key: string, bytes: Uint8Array) {
          byteStore.set(key, bytes);
        },
      } as never,
    });

    const first = await streamTalkLinePcm(actor, { ...request, segment: 0 });
    await drainReadable(first.stream);
    const firstDone = await first.done;
    expect(firstDone.completed).toBe(true);
    expect(pcmCalls).toHaveLength(1);
    expect(byteStore.size).toBe(1);

    // The cached WAV must have finalised (non-placeholder) RIFF and data sizes, LIST/INFO tags, and ~-16 LUFS loudness.
    const cachedWav = Array.from(byteStore.values())[0]!;
    const cachedView = new DataView(cachedWav.buffer, cachedWav.byteOffset, cachedWav.byteLength);
    expect(cachedView.getUint32(4, true)).toBe(cachedWav.byteLength - 8);
    const cachedTags = readWavInfoTags(cachedWav);
    expect(cachedTags.ICMT).toContain("AI_REPRESENTATION");
    expect(cachedTags.ISFT).toMatch(/^posthumous-tts\/fish_audio\//);

    const parsed = parseWav(cachedWav, { minMs: 500 });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const loudness = measureLoudness(parsed.wav.samples, parsed.wav.sampleRate);
      expect(loudness.integratedLufs).toBeGreaterThan(-18.5);
      expect(loudness.integratedLufs).toBeLessThan(-13.5);
      expect(loudness.truePeakDbtp).toBeLessThanOrEqual(-0.9);
    }

    // Second request hits the cache in a single chunk without invoking Fish again.
    const second = await streamTalkLinePcm(actor, { ...request, segment: 0 });
    expect(second.cached).toBe(true);
    const { chunks, bytes } = await drainReadable(second.stream);
    expect(chunks).toHaveLength(1);
    expect(Array.from(bytes)).toEqual(Array.from(cachedWav));
    expect(pcmCalls).toHaveLength(1);
  });

  it("enforces all gate, SPEAK-only, ABAC, replica and quota checks before streaming", async () => {
    configureVoiceRuntimeForTests({
      pcmStreamer: async (req) => {
        pcmCalls.push({ text: req.text, language: req.language, sampleRate: req.sampleRate });
        return {
          sampleRate: 24_000,
          ttfbMs: 5,
          requestId: "req-stream-gate",
          stream: {
            async *[Symbol.asyncIterator]() {
              yield sineInt16Pcm(0.5, 24_000, 0.1);
            },
          },
        };
      },
      previewCache: {
        async read() {
          return null;
        },
        async write() {
          return;
        },
      } as never,
    });

    gate.state = "closed";
    await expect(streamTalkLinePcm(actor, request)).rejects.toMatchObject({ message: "talk_closed" });

    gate.state = "unpublished";
    await expect(streamTalkLinePcm(actor, request)).rejects.toMatchObject({ message: "talk_unpublished" });
    gate.state = "open";

    abac.deny = "consent_required";
    await expect(streamTalkLinePcm(actor, request)).rejects.toMatchObject({ message: "voice_not_permitted" });
    abac.deny = null;

    fake.rows.turns = [turnRow([utterance(DISPLAY)], plan([{ text: DISPLAY, voice: "TEXT_ONLY", speakText: null, caption: null }]))];
    await expect(streamTalkLinePcm(actor, request)).rejects.toMatchObject({ message: "line_not_speakable" });
    freshState();

    fake.rows.replicas = [];
    await expect(streamTalkLinePcm(actor, request)).rejects.toMatchObject({ message: "voice_unavailable" });
    freshState();

    fake.rows.speech_usage = [{ units: "599", unit_kind: "audio_seconds", feature: "tts", created_at: new Date() }];
    await expect(streamTalkLinePcm(actor, request)).rejects.toMatchObject({ message: "voice_quota_exceeded" });
    freshState();

    await expect(streamTalkLinePcm(actor, { ...request, segment: 9 })).rejects.toMatchObject({ message: "segment_not_found" });
    expect(pcmCalls).toHaveLength(0);
  });

  it("reserves estimated seconds upfront and appends positive duration overrun after EOF", async () => {
    // Segment 0 is 5 words -> estimated 2 seconds. Stream 5 seconds of PCM so an overrun of 3 seconds is appended.
    const longPcm = sineInt16Pcm(5.0, 24_000, 0.1);
    let usageAtOpen = -1;

    configureVoiceRuntimeForTests({
      pcmStreamer: async (req) => {
        usageAtOpen = fake.inserted.filter((row) => row.table === "speech_usage").length;
        pcmCalls.push({ text: req.text, language: req.language, sampleRate: req.sampleRate });
        return {
          sampleRate: 24_000,
          ttfbMs: 5,
          requestId: "req-stream-quota",
          stream: {
            async *[Symbol.asyncIterator]() {
              yield longPcm;
            },
          },
        };
      },
      previewCache: {
        async read() {
          return null;
        },
        async write() {
          return;
        },
      } as never,
    });

    const out = await streamTalkLinePcm(actor, { ...request, segment: 0 });
    expect(usageAtOpen).toBe(1);
    await drainReadable(out.stream);
    await out.done;

    const usageRows = fake.inserted.filter((row) => row.table === "speech_usage");
    expect(usageRows).toHaveLength(2);
    const totalRecorded = usageRows.reduce((sum, row) => sum + Number(row.values.units), 0);
    expect(totalRecorded).toBe(5);
  });

  it("does not cache partial audio when the reader cancels before EOF", async () => {
    const pcmChunk = sineInt16Pcm(1.0, 24_000, 0.1);
    configureVoiceRuntimeForTests({
      pcmStreamer: async () => ({
        sampleRate: 24_000,
        ttfbMs: 5,
        requestId: "req-stream-cancel",
        stream: {
          async *[Symbol.asyncIterator]() {
            yield pcmChunk.subarray(0, pcmChunk.byteLength / 2);
            yield pcmChunk.subarray(pcmChunk.byteLength / 2);
          },
        },
      }),
      previewCache: {
        async read(key: string) {
          return byteStore.get(key) ?? null;
        },
        async write(key: string, bytes: Uint8Array) {
          byteStore.set(key, bytes);
        },
      } as never,
    });

    const out = await streamTalkLinePcm(actor, { ...request, segment: 0 });
    const reader = out.stream.getReader();
    await reader.read(); // read header only
    await reader.cancel();
    const settled = await out.done;
    expect(settled.completed).toBe(false);
    expect(byteStore.size).toBe(0);
  });
});
