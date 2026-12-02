import { describe, expect, it } from "vitest";
import { encodeWav } from "../../src/audio/wav";
import { MemoryKeyStateStore, VoiceError } from "../../src/index";
import { createCloner, createSynthesiser } from "../../src/index";
import { loadSpeechKeys } from "../../src/keys";
import {
  assertBenchVoiceId,
  baseRespError,
  classifyBaseResp,
  looksVietnamese,
  minimaxBaseUrl,
  minimaxDeleteVoice,
  minimaxProbe,
  minimaxTts,
} from "../../src/providers/minimax";
import { json, mockFetch, mockUsageSink, type MockCall } from "./helpers";

// Mock fetch only. No MiniMax endpoint is called. Keys are fake and have the vendor's shape.
const MM_ENV: Record<string, string> = {
  MINIMAX_API_KEY_1: `mm-test-${"e5".repeat(20)}`,
  MINIMAX_API_KEY_2: `mm-test-${"f6".repeat(20)}`,
};
const KEYS = loadSpeechKeys("minimax", MM_ENV);
const KEY1 = KEYS[0]!;
const KEY2 = KEYS[1]!;
const KEY1_ONLY_ENV: Record<string, string> = { MINIMAX_API_KEY_1: KEY1.secret };

type Route = (c: MockCall) => Response | Promise<Response>;

function deps(route: Route, env: Record<string, string> = MM_ENV, random: () => number = () => 0.99) {
  const { fetchImpl, calls } = mockFetch(route);
  const usage = mockUsageSink();
  const state = new MemoryKeyStateStore();
  return { d: { env, fetchImpl, usage, state, random }, calls, usage, state };
}

/** A raw body, for int64 ids that JSON.stringify would round. */
function raw(status: number, text: string): Response {
  return new Response(text, { status, headers: { "content-type": "application/json" } });
}

function baseResp(code: number): Response {
  return json(200, { base_resp: { status_code: code, status_msg: "provider message that must not leak" } });
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function ttsBody(bytes: Uint8Array, extra: Record<string, unknown> = {}): Response {
  return json(200, {
    data: { audio: toHex(bytes), status: 2 },
    extra_info: { audio_size: bytes.byteLength, usage_characters: 10 },
    base_resp: { status_code: 0, status_msg: "success" },
    ...extra,
  });
}

function mp3Bytes(n = 300): Uint8Array {
  const b = new Uint8Array(n).fill(7);
  b[0] = 0xff;
  b[1] = 0xfb;
  return b;
}

const wavBytes = encodeWav(new Float32Array(8_000).fill(0.2), 16_000);
const twelveSeconds = { bytes: encodeWav(new Float32Array(16_000 * 12).fill(0.05), 16_000), mime: "audio/wav", filename: "a.wav", durationMs: 12_000 };

function bodyText(c: MockCall | undefined): string {
  return typeof c?.body === "string" ? c.body : "";
}

describe("minimax base url and labels", () => {
  it("defaults to the international host and accepts only the two vendor origins", () => {
    expect(minimaxBaseUrl({})).toBe("https://api.minimax.io");
    expect(minimaxBaseUrl({ MINIMAX_BASE_URL: "" })).toBe("https://api.minimax.io");
    expect(minimaxBaseUrl({ MINIMAX_BASE_URL: "https://api.minimaxi.com/" })).toBe("https://api.minimaxi.com");
    expect(() => minimaxBaseUrl({ MINIMAX_BASE_URL: "https://evil.example" })).toThrow(VoiceError);
    expect(() => minimaxBaseUrl({ MINIMAX_BASE_URL: "http://api.minimax.io" })).toThrow(VoiceError);
  });

  it("requires bench labels that satisfy the vendor voice_id rules", () => {
    expect(() => assertBenchVoiceId("bench-borman-mm1")).not.toThrow();
    expect(() => assertBenchVoiceId("pr-test-vi-01")).not.toThrow();
    expect(() => assertBenchVoiceId("Grandma Lan")).toThrow(/pr-test- or bench-/);
    expect(() => assertBenchVoiceId("replica-1a2b3c4d")).toThrow(/pr-test- or bench-/);
    expect(() => assertBenchVoiceId("bench-abcdefg-")).toThrow(/8 to 256/);
    expect(() => assertBenchVoiceId("bench-x")).toThrow(/8 to 256/);
    expect(() => assertBenchVoiceId("bench-x1")).not.toThrow();
  });

  it("loads one unnumbered MINIMAX_API_KEY alongside the numbered pool, without duplicates", () => {
    const keys = loadSpeechKeys("minimax", { MINIMAX_API_KEY: `mm-test-${"a1".repeat(20)}`, ...MM_ENV });
    expect(keys.map((k) => k.slot)).toEqual([1, 2, 0]);
    const dup = loadSpeechKeys("minimax", { MINIMAX_API_KEY: MM_ENV.MINIMAX_API_KEY_1, ...MM_ENV });
    expect(dup.map((k) => k.slot)).toEqual([1, 2]);
  });
});

describe("minimax error mapping", () => {
  it("maps base_resp codes to typed errors, with retry flags", () => {
    expect(classifyBaseResp(1004).code).toBe("auth");
    expect(classifyBaseResp(2049).code).toBe("auth");
    expect(classifyBaseResp(1002)).toEqual({ code: "rate_limited", retryable: true });
    expect(classifyBaseResp(1008)).toEqual({ code: "quota", retryable: false });
    expect(classifyBaseResp(2053).code).toBe("quota");
    expect(classifyBaseResp(2038)).toEqual({ code: "capability", retryable: false });
    expect(classifyBaseResp(2054).code).toBe("not_found");
    expect(classifyBaseResp(1043).code).toBe("invalid_audio");
    expect(classifyBaseResp(1026).code).toBe("invalid_request");
    expect(classifyBaseResp(987654)).toEqual({ code: "provider_error", retryable: false });
    expect(baseRespError({ base_resp: { status_code: 0 } }, null)).toBeNull();
    expect(baseRespError({ base_resp: { status_code: 1039 } }, "r1")).toMatchObject({ code: "rate_limited", vendorCode: "1039", requestId: "r1" });
  });

  it("maps an HTTP 200 base_resp failure on synthesis, and never echoes the vendor message", async () => {
    const { d } = deps(() => baseResp(1008));
    const err = await minimaxTts(KEY1, "bench-voice-1", "Hello there.", {}, d.fetchImpl).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VoiceError);
    expect(err).toMatchObject({ code: "quota", vendorCode: "1008", retryable: false });
    expect(String((err as Error).message)).not.toContain("provider message");
  });
});

describe("minimax text to speech (mock fetch)", () => {
  it("sends the documented WAV request shape and decodes hex", async () => {
    const { d, calls } = deps(() => ttsBody(wavBytes));
    const out = await createSynthesiser(d).speak({ provider: "minimax", keyFp: KEY1.fp, voiceId: "bench-voice-1" }, "Hello there.", { format: "wav" });
    expect(out.mime).toBe("audio/wav");
    expect(Buffer.from(out.bytes).equals(Buffer.from(wavBytes))).toBe(true);
    const call = calls[0];
    expect(call?.url).toBe("https://api.minimax.io/v1/t2a_v2");
    expect(call?.method).toBe("POST");
    expect(call?.headers.authorization).toBe(`Bearer ${KEY1.secret}`);
    expect(call?.headers["content-type"]).toBe("application/json");
    const body = JSON.parse(bodyText(call)) as Record<string, unknown>;
    expect(body).toMatchObject({
      model: "speech-2.8-hd",
      text: "Hello there.",
      stream: false,
      output_format: "hex",
      voice_setting: { voice_id: "bench-voice-1", speed: 1, vol: 1, pitch: 0 },
      audio_setting: { sample_rate: 32000, format: "wav", channel: 1 },
    });
    expect((body.audio_setting as Record<string, unknown>).bitrate).toBeUndefined();
    expect(body.language_boost).toBeUndefined();
    expect(bodyText(call)).not.toContain(KEY1.secret);
  });

  it("sends a bitrate for MP3 playback", async () => {
    const { d, calls } = deps(() => ttsBody(mp3Bytes()));
    const out = await createSynthesiser(d).speak({ provider: "minimax", keyFp: KEY1.fp, voiceId: "bench-voice-1" }, "Hello there.");
    expect(out.mime).toBe("audio/mpeg");
    const body = JSON.parse(bodyText(calls[0])) as { audio_setting: Record<string, unknown> };
    expect(body.audio_setting).toMatchObject({ format: "mp3", bitrate: 128000 });
  });

  it("asks for Vietnamese language_boost when the text is Vietnamese, and not for plain English", async () => {
    const vi = "Chào em, hôm nay trời đẹp quá.";
    expect(looksVietnamese(vi)).toBe(true);
    expect(looksVietnamese("Hello there, how are you today?")).toBe(false);
    const { d, calls } = deps(() => ttsBody(mp3Bytes()));
    await minimaxTts(KEY1, "bench-voice-1", vi, {}, d.fetchImpl);
    await minimaxTts(KEY1, "bench-voice-1", "Hello there.", {}, d.fetchImpl);
    await minimaxTts(KEY1, "bench-voice-1", "Hello there.", { language: "en" }, d.fetchImpl);
    expect(JSON.parse(bodyText(calls[0])).language_boost).toBe("Vietnamese");
    expect(JSON.parse(bodyText(calls[1])).language_boost).toBeUndefined();
    expect(JSON.parse(bodyText(calls[2])).language_boost).toBe("English");
  });

  it("refuses text over the memorial limit and empty text without calling the vendor", async () => {
    const { d, calls } = deps(() => ttsBody(mp3Bytes()));
    await expect(createSynthesiser(d).speak({ provider: "minimax", keyFp: KEY1.fp, voiceId: "v1" }, "a".repeat(1501))).rejects.toMatchObject({ code: "invalid_request" });
    await expect(createSynthesiser(d).speak({ provider: "minimax", keyFp: KEY1.fp, voiceId: "v1" }, "   ")).rejects.toMatchObject({ code: "invalid_request" });
    expect(calls).toHaveLength(0);
  });

  it("rejects malformed hex as a schema error", async () => {
    const { d } = deps(() => json(200, { data: { audio: "zz11", status: 2 }, base_resp: { status_code: 0 } }));
    await expect(minimaxTts(KEY1, "v1", "Hi.", {}, d.fetchImpl)).rejects.toMatchObject({ code: "schema" });
  });

  it("treats cut output as tts_truncated: short WAV, short declared size, incomplete status, and a cut body", async () => {
    const cutWav = wavBytes.subarray(0, wavBytes.byteLength - 1_000);
    const shortWav = await minimaxTts(KEY1, "v1", "Hi.", { format: "wav" }, deps(() => ttsBody(cutWav)).d.fetchImpl).catch((e: unknown) => e);
    expect(shortWav).toMatchObject({ code: "tts_truncated", retryable: true });

    const declaredMore = await minimaxTts(
      KEY1,
      "v1",
      "Hi.",
      {},
      deps(() => json(200, { data: { audio: toHex(mp3Bytes(100)), status: 2 }, extra_info: { audio_size: 500 }, base_resp: { status_code: 0 } })).d.fetchImpl,
    ).catch((e: unknown) => e);
    expect(declaredMore).toMatchObject({ code: "tts_truncated" });

    const notDone = await minimaxTts(
      KEY1,
      "v1",
      "Hi.",
      {},
      deps(() => json(200, { data: { audio: toHex(mp3Bytes()), status: 1 }, base_resp: { status_code: 0 } })).d.fetchImpl,
    ).catch((e: unknown) => e);
    expect(notDone).toMatchObject({ code: "tts_truncated" });

    const cutBody = await minimaxTts(KEY1, "v1", "Hi.", {}, deps(() => new Response('{"data":{"audio":"ff', { status: 200 })).d.fetchImpl).catch((e: unknown) => e);
    expect(cutBody).toMatchObject({ code: "tts_truncated" });
  });
});

describe("minimax clone and delete (mock fetch)", () => {
  const cloneRoute: Route = (c) => {
    if (c.url.endsWith("/v1/files/upload")) {
      return raw(200, '{"file":{"file_id":205123456789012345678,"purpose":"voice_clone"},"base_resp":{"status_code":0,"status_msg":"success"}}');
    }
    if (c.url.endsWith("/v1/voice_clone")) return json(200, { input_sensitive: false, base_resp: { status_code: 0, status_msg: "success" } });
    return json(500, {});
  };

  it("uploads with purpose voice_clone, then clones with the int64 file_id kept exact", async () => {
    const { d, calls } = deps(cloneRoute);
    const r = await createCloner(d).clone({ label: "bench-borman-mm1", samples: [twelveSeconds], language: "en", prefer: "minimax" });
    // The default test random keeps key order, so the first configured key is used.
    expect(r.ref).toEqual({ provider: "minimax", keyFp: KEY1.fp, voiceId: "bench-borman-mm1" });
    const upload = calls[0];
    expect(upload?.url).toBe("https://api.minimax.io/v1/files/upload");
    expect((upload?.body as FormData).get("purpose")).toBe("voice_clone");
    expect(upload?.headers.authorization).toMatch(/^Bearer mm-test-/);
    const clone = calls.find((c) => c.url.endsWith("/v1/voice_clone"));
    const text = bodyText(clone);
    expect(text).toContain('"file_id":205123456789012345678');
    const body = JSON.parse(text) as Record<string, unknown>;
    expect(body).toMatchObject({ voice_id: "bench-borman-mm1", need_noise_reduction: false, need_volume_normalization: false, language_boost: "English" });
    expect(text).not.toContain(KEY2.secret);
  });

  it("sends the prompt sample as clone_prompt with its file id kept exact", async () => {
    const prompt = { bytes: encodeWav(new Float32Array(16_000 * 5).fill(0.05), 16_000), mime: "audio/wav", filename: "p.wav", durationMs: 5_000 };
    const { d, calls } = deps(cloneRoute);
    await createCloner(d).clone({ label: "bench-prompt-01", samples: [twelveSeconds], language: "vi", prefer: "minimax" });
    await minimaxCloneWithPrompt(d, prompt);
    const clone = calls.filter((c) => c.url.endsWith("/v1/voice_clone")).pop();
    expect(bodyText(clone)).toContain('"prompt_audio":205123456789012345678');
    expect(JSON.parse(bodyText(clone)).clone_prompt).toMatchObject({ prompt_text: "Xin chào." });
  });

  it("refuses a bad label, a memorial clone, and audio outside 10 seconds to 5 minutes, without calling the vendor", async () => {
    const { d, calls } = deps(cloneRoute);
    const cloner = createCloner(d);
    await expect(cloner.clone({ label: "Grandma Lan", samples: [twelveSeconds], language: "vi", prefer: "minimax" })).rejects.toMatchObject({ code: "invalid_request" });
    await expect(cloner.clone({ label: "bench-abc-", samples: [twelveSeconds], language: "vi", prefer: "minimax" })).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      cloner.clone({ label: "bench-memorial-1", samples: [twelveSeconds], language: "en", prefer: "minimax", memorial: true }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const short = { ...twelveSeconds, bytes: encodeWav(new Float32Array(16_000 * 4).fill(0.05), 16_000), durationMs: 4_000 };
    await expect(cloner.clone({ label: "bench-short-01", samples: [short], language: "en", prefer: "minimax" })).rejects.toMatchObject({ code: "invalid_audio" });
    expect(calls).toHaveLength(0);
  });

  it("fails over on a rate limit and cools the limited key for cloning", async () => {
    const { d, state } = deps((c) => {
      if (c.headers.authorization === `Bearer ${KEY1.secret}`) return baseResp(1002);
      return cloneRoute(c);
    });
    const r = await createCloner(d).clone({ label: "bench-failover-1", samples: [twelveSeconds], language: "en", prefer: "minimax" });
    expect(r.ref.keyFp).toBe(KEY2.fp);
    expect(await state.coolUntil("minimax", KEY1.fp, "clone")).toBeGreaterThan(Date.now());
  });

  it("maps 2038 on clone to a capability error that cools the key for a day", async () => {
    const { d, state } = deps((c) => {
      if (c.url.endsWith("/v1/files/upload")) return cloneRoute(c);
      return baseResp(2038);
    }, KEY1_ONLY_ENV);
    await expect(createCloner(d).clone({ label: "bench-verify-1", samples: [twelveSeconds], language: "en", prefer: "minimax" })).rejects.toMatchObject({
      code: "exhausted",
    });
    expect(await state.coolUntil("minimax", KEY1.fp, "clone")).toBeGreaterThan(Date.now() + 23 * 3600 * 1000);
  });

  it("flags sensitive clone input and fails closed", async () => {
    const { d } = deps((c) => {
      if (c.url.endsWith("/v1/files/upload")) return cloneRoute(c);
      return json(200, { input_sensitive: { type: 3 }, base_resp: { status_code: 0 } });
    }, KEY1_ONLY_ENV);
    const err = await createCloner(d).clone({ label: "bench-sensitive-1", samples: [twelveSeconds], language: "en", prefer: "minimax" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VoiceError);
    // Input problems are not the key's fault, so the pool does not fail over or cool the key.
    expect(err).toMatchObject({ code: "invalid_audio" });
  });

  it("deletes a clone with the documented body, treating 2054 as already gone and refusing 2042 as gone", async () => {
    const { d, calls } = deps(() => json(200, { voice_id: "bench-voice-1", base_resp: { status_code: 0 } }));
    await minimaxDeleteVoice(KEY1, "bench-voice-1", {}, d.fetchImpl);
    expect(calls[0]?.url).toBe("https://api.minimax.io/v1/delete_voice");
    expect(JSON.parse(bodyText(calls[0]))).toEqual({ voice_type: "voice_cloning", voice_id: "bench-voice-1" });

    const gone = deps(() => json(200, { base_resp: { status_code: 2054 } }));
    await expect(minimaxDeleteVoice(KEY1, "bench-voice-1", {}, gone.d.fetchImpl)).resolves.toMatchObject({ value: true });
    const http404 = deps(() => json(404, {}));
    await expect(minimaxDeleteVoice(KEY1, "bench-voice-1", {}, http404.d.fetchImpl)).resolves.toMatchObject({ value: true });

    const otherAccount = deps(() => json(200, { base_resp: { status_code: 2042 } }));
    await expect(minimaxDeleteVoice(KEY1, "bench-voice-1", {}, otherAccount.d.fetchImpl)).rejects.toMatchObject({ code: "invalid_request" });
  });

  it("deletes through the pinned key only, and removes the voice via the pool", async () => {
    const { d, calls } = deps(() => json(200, { base_resp: { status_code: 0 } }));
    await createCloner(d).remove({ provider: "minimax", keyFp: KEY2.fp, voiceId: "bench-voice-1" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.headers.authorization).toBe(`Bearer ${KEY2.secret}`);
  });
});

describe("minimax voice listing and probe (mock fetch)", () => {
  it("lists cloned voices by id", async () => {
    const { d, calls } = deps(() => json(200, { voice_cloning: [{ voice_id: "bench-a-1", description: [], created_time: "2026-12-01" }], base_resp: { status_code: 0 } }));
    const { minimaxListCloned } = await import("../../src/providers/minimax");
    const out = await minimaxListCloned(KEY1, {}, d.fetchImpl);
    expect(out.value).toEqual(["bench-a-1"]);
    expect(JSON.parse(bodyText(calls[0]))).toEqual({ voice_type: "voice_cloning" });
  });

  it("probes with one read-only list call and reports clone verification as unknown", async () => {
    const ok = deps(() => json(200, { voice_cloning: [], base_resp: { status_code: 0 } }));
    const probe = await minimaxProbe(KEY1, {}, ok.d.fetchImpl);
    expect(probe.value).toEqual({ authenticated: true, clonedVoices: 0, cloneVerified: "unknown" });
    expect(ok.calls).toHaveLength(1);
    expect(ok.calls[0]?.url).toBe("https://api.minimax.io/v1/get_voice");

    const refused = deps(() => baseResp(1004));
    const bad = await minimaxProbe(KEY1, {}, refused.d.fetchImpl);
    expect(bad.value.authenticated).toBe(false);
  });
});

describe("minimax keeps keys out of errors and synthesis cooling", () => {
  it("cools the pinned key after a rate limit and reports exhaustion on the next call", async () => {
    const { d, state } = deps(() => baseResp(1002));
    const synth = createSynthesiser(d);
    const ref = { provider: "minimax" as const, keyFp: KEY1.fp, voiceId: "bench-voice-1" };
    // The pool reports every failed key set as exhausted, and names the last vendor code in the message.
    const first = await synth.speak(ref, "Hello there.").catch((e: unknown) => e);
    expect(first).toMatchObject({ code: "exhausted" });
    expect(String((first as Error).message)).toContain("last: rate_limited");
    expect(await state.coolUntil("minimax", KEY1.fp, "tts")).toBeGreaterThan(Date.now());
    await expect(synth.speak(ref, "Hello there.")).rejects.toMatchObject({ code: "exhausted" });
  });

  it("never puts the key in an error message", async () => {
    const { d } = deps(() => new Response(`oops ${KEY1.secret}`, { status: 500 }));
    const err = await minimaxTts(KEY1, "v1", "Hi.", {}, d.fetchImpl).catch((e: unknown) => e);
    expect(String((err as Error).message)).not.toContain(KEY1.secret);
    expect(JSON.stringify(err)).not.toContain(KEY1.secret);
  });

  it("refuses a memorial playback on a MiniMax replica without calling the vendor", async () => {
    const { d, calls } = deps(() => ttsBody(mp3Bytes()));
    await expect(
      createSynthesiser(d).speak({ provider: "minimax", keyFp: KEY1.fp, voiceId: "v1" }, "Hello.", { audience: "memorial" }),
    ).rejects.toMatchObject({ code: "not_configured" });
    expect(calls).toHaveLength(0);
  });
});

/** Second clone in the same test uses the prompt path directly, so the call count stays readable. */
async function minimaxCloneWithPrompt(d: ReturnType<typeof deps>["d"], prompt: { bytes: Uint8Array; mime: string; filename: string; durationMs: number }) {
  const { minimaxCreateVoice } = await import("../../src/providers/minimax");
  return minimaxCreateVoice(
    KEY2,
    "bench-prompt-02",
    [twelveSeconds],
    { promptAudio: { audio: prompt, transcript: "Xin chào." }, language: "vi" },
    d.fetchImpl,
  );
}
