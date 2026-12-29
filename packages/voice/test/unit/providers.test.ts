import { describe, expect, it } from "vitest";
import {
  MemoryKeyStateStore,
  VoiceError,
  classify,
  FISH_DEFAULT_MEMORIAL_MODEL,
  FISH_PCM_DEFAULT_SAMPLE_RATE,
  createCloner,
  createSynthesiser,
  createTranscriber,
  fishTtsPcmStream,
  formatVoiceRef,
  isMemorialSlot,
  loadSpeechKeys,
  memorialSlots,
  parseVoiceRef,
  parseWav,
  replicaLabelPrefix,
  scrubKeysForTest,
  voiceSettings,
} from "./surface";
import { TEST_ENV, audio, json, keyOf, mockFetch, mockUsageSink } from "./helpers";

const wavInput = { bytes: new Uint8Array(1000), mime: "audio/wav", filename: "a.wav", durationMs: 4200 };
const scribeOk = { language_code: "vie", language_probability: 0.99, text: " Xin chào ", words: [{ text: "Xin", start: 0.1, end: 0.4, type: "word" }, { text: " ", type: "spacing" }] };

function deps(route: Parameters<typeof mockFetch>[0], env: Record<string, string> = TEST_ENV) {
  const { fetchImpl, calls } = mockFetch(route);
  const usage = mockUsageSink();
  const state = new MemoryKeyStateStore();
  return { d: { env, fetchImpl, usage, state, random: () => 0 }, calls, usage, state };
}

describe("keys", () => {
  it("keeps the free memorial model as the default and treats a blank memorial list as no keys", () => {
    expect(voiceSettings({}).fishTtsModel).toBe(FISH_DEFAULT_MEMORIAL_MODEL);
    expect(voiceSettings({ FISH_AUDIO_TTS_MODEL: "s2.1-pro-free" }).fishTtsModel).toBe("s2.1-pro-free");
    expect([...memorialSlots(undefined)]).toEqual([]);
    expect([...memorialSlots("2, 4,9,0,10,x")].sort()).toEqual([2, 4, 9]);
    expect(isMemorialSlot(2, "1,2")).toBe(true);
    expect(isMemorialSlot(3, "")).toBe(false);
  });

  it("loads numbered slots, dedupes, fingerprints and scrubs secrets", () => {
    const keys = loadSpeechKeys("elevenlabs", { ...TEST_ENV, ELEVENLABS_API_KEY_3: TEST_ENV.ELEVENLABS_API_KEY_1 });
    expect(keys.map((k) => k.slot)).toEqual([1, 2]);
    expect(keys[0]?.fp).toMatch(/^[0-9a-f]{12}$/);
    expect(scrubKeysForTest(`x ${TEST_ENV.FISH_AUDIO_API_KEY_1} y`)).not.toContain(TEST_ENV.FISH_AUDIO_API_KEY_1);
  });

  it("round-trips voice refs and rejects malformed ones", () => {
    const ref = { provider: "fish_audio" as const, keyFp: "0123456789ab", voiceId: "180205aae7124925" };
    expect(parseVoiceRef(formatVoiceRef(ref))).toEqual(ref);
    expect(parseVoiceRef("fish_audio:short:id")).toBeNull();
    expect(parseVoiceRef("other:0123456789ab:id")).toBeNull();
  });
});

describe("classify", () => {
  const h = (o: Record<string, string> = {}) => new Headers(o);
  it("maps vendor statuses", () => {
    expect(classify(402, h(), { status: 402, message: "Insufficient API credit for this model." }).code).toBe("quota");
    expect(classify(401, h(), { detail: { status: "quota_exceeded" } }).code).toBe("quota");
    expect(classify(401, h(), { detail: { status: "invalid_api_key" } }).code).toBe("auth");
    expect(classify(400, h(), { message: "Reference Audio is not valid, please check your reference audio" }).code).toBe("invalid_audio");
    const r = classify(429, h({ "retry-after": "7" }), null);
    expect([r.code, r.retryable, r.retryAfterS]).toEqual(["rate_limited", true, 7]);
    expect(classify(503, h(), null).retryable).toBe(true);
    expect(classify(422, h(), null).code).toBe("invalid_request");
    expect(classify(403, h(), { detail: { status: "missing_permissions" } }).code).toBe("capability");
  });
});

describe("transcriber", () => {
  it("returns a normalised Scribe transcript and records audio seconds", async () => {
    const { d, calls, usage } = deps(() => json(200, scribeOk));
    const t = await createTranscriber(d).transcribe(wavInput, { language: "vi" });
    expect(t).toMatchObject({ text: "Xin chào", language: "vi", provider: "elevenlabs" });
    expect(t.words).toEqual([{ text: "Xin", startMs: 100, endMs: 400, speaker: null }]);
    expect(calls[0]?.url).toBe("https://api.elevenlabs.io/v1/speech-to-text");
    expect(usage.events).toEqual([expect.objectContaining({ status: "OK", units: 4.2, unitKind: "audio_seconds", feature: "stt_batch" })]);
  });

  it("fails over on 429 and cools the limited key", async () => {
    const limited = TEST_ENV.ELEVENLABS_API_KEY_2;
    const { d, usage, state } = deps((c) => (keyOf(c.headers) === limited ? json(429, {}, { "retry-after": "30" }) : json(200, scribeOk)));
    const t = await createTranscriber(d).transcribe(wavInput, { language: "vi" });
    expect(t.text).toBe("Xin chào");
    expect(usage.events.map((e) => e.status)).toEqual(["RATE_LIMITED", "OK"]);
    const fp = loadSpeechKeys("elevenlabs", TEST_ENV)[1]?.fp ?? "";
    expect(await state.coolUntil("elevenlabs", fp, "stt")).toBeGreaterThan(Date.now());
  });

  it("does not fail over on bad audio", async () => {
    const { d, calls } = deps(() => json(422, { detail: { status: "invalid_file" } }));
    await expect(createTranscriber(d).transcribe(wavInput)).rejects.toMatchObject({ code: "invalid_request" });
    expect(calls).toHaveLength(1);
  });

  it("uses Fish only for English after Scribe is exhausted, and rejects the wrong script", async () => {
    let fishText = "hello there";
    const { d, calls } = deps((c) =>
      c.url.includes("elevenlabs") ? json(401, { detail: { status: "quota_exceeded" } }) : json(200, { text: fishText, duration: 2, segments: [] }),
    );
    const stt = createTranscriber(d);
    await expect(stt.transcribe(wavInput, { language: "vi" })).rejects.toMatchObject({ code: "exhausted" });
    expect(calls.some((c) => c.url.includes("fish"))).toBe(false);
    const ok = await createTranscriber({ ...d, state: new MemoryKeyStateStore() }).transcribe(wavInput, { language: "en" });
    expect(ok).toMatchObject({ provider: "fish_audio", language: "en", text: "hello there" });
    fishText = "今日天氣好靚，過嚟食飯啦。";
    await expect(createTranscriber({ ...d, state: new MemoryKeyStateStore() }).transcribe(wavInput, { language: "en" })).rejects.toMatchObject({
      code: "wrong_language",
    });
  });

  it("reports exhaustion with a retry hint when every key rests", async () => {
    const { d } = deps(() => json(429, {}, { "retry-after": "40" }));
    const err = await createTranscriber(d).transcribe(wavInput).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VoiceError);
    expect((err as VoiceError).code).toBe("exhausted");
    const again = await createTranscriber(d).transcribe(wavInput).catch((e: unknown) => e);
    expect((again as VoiceError).retryAfterS).toBeGreaterThanOrEqual(30);
  });
});

describe("cloner", () => {
  const sample = { ...wavInput, transcript: "Xin chào" };

  it("uses Fish when no ElevenLabs key can clone, picks the least-loaded account, keeps it private", async () => {
    const fishB = TEST_ENV.FISH_AUDIO_API_KEY_2;
    const { d, calls } = deps((c) => {
      if (c.url.endsWith("/v1/user/subscription")) return json(200, { tier: "free", character_count: 0, character_limit: 10000, can_use_instant_voice_cloning: false, voice_slots_used: 0, voice_limit: 3 });
      if (c.url.includes("/model?self=true")) return json(200, { total: keyOf(c.headers) === fishB ? 0 : 4 });
      if (c.url.endsWith("/model") && c.method === "POST") return json(201, { _id: "voice123", state: "trained", visibility: "private", languages: ["vi"] });
      return json(500, {});
    });
    const r = await createCloner(d).clone({ label: "replica-1a2b3c4d", samples: [sample], language: "vi" });
    expect(r.ref.provider).toBe("fish_audio");
    expect(r.ref.voiceId).toBe("voice123");
    expect(r.ref.keyFp).toBe(loadSpeechKeys("fish_audio", TEST_ENV)[1]?.fp);
    const create = calls.find((c) => c.method === "POST" && c.url.endsWith("/model"));
    const form = create?.body as FormData;
    expect(form.get("visibility")).toBe("private");
    expect(form.get("train_mode")).toBe("fast");
    expect(form.getAll("texts")).toEqual(["Xin chào"]);
  });

  it("prefers ElevenLabs when a key can clone", async () => {
    const { d } = deps((c) => {
      if (c.url.endsWith("/v1/user/subscription")) return json(200, { tier: "creator", character_count: 0, character_limit: 100000, can_use_instant_voice_cloning: true, voice_slots_used: 1, voice_limit: 30 });
      if (c.url.endsWith("/v1/voices/add")) return json(200, { voice_id: "el_voice" });
      return json(500, {});
    });
    const r = await createCloner(d).clone({ label: "replica-1a2b3c4d", samples: [sample], language: "en" });
    expect(r.ref).toMatchObject({ provider: "elevenlabs", voiceId: "el_voice" });
  });

  it("deletes a Fish voice from a pinned account and treats 404 as gone", async () => {
    const { d, calls } = deps(() => json(404, { message: "not found" }));
    const fp = loadSpeechKeys("fish_audio", TEST_ENV)[0]?.fp ?? "";
    await createCloner(d).remove({ provider: "fish_audio", keyFp: fp, voiceId: "gone" });
    expect(calls).toHaveLength(1);
    expect(keyOf(calls[0]?.headers ?? {})).toBe(TEST_ENV.FISH_AUDIO_API_KEY_1);
  });

  it("builds a memorial clone on Fish only, and only on a listed key", async () => {
    const env = { ...TEST_ENV, FISH_AUDIO_MEMORIAL_KEY_INDEXES: "2" };
    const { d, calls } = deps((c) => {
      if (c.url.includes("elevenlabs")) {
        return json(200, {
          tier: "creator",
          character_count: 0,
          character_limit: 100000,
          can_use_instant_voice_cloning: true,
          voice_slots_used: 0,
          voice_limit: 30,
          voice_id: "el_voice",
        });
      }
      if (c.url.includes("/model?self=true")) return json(200, { total: 1 });
      if (c.url.endsWith("/model") && c.method === "POST") {
        return json(201, { _id: "voice123", state: "trained", visibility: "private", languages: ["en"] });
      }
      return json(500, {});
    }, env);
    const r = await createCloner(d).clone({ label: "replica-1a2b3c4d", samples: [sample], language: "en", memorial: true });
    expect(r.ref.provider).toBe("fish_audio");
    expect(r.ref.keyFp).toBe(loadSpeechKeys("fish_audio", env)[1]?.fp);
    expect(calls.some((c) => c.url.includes("elevenlabs"))).toBe(false);
  });

  it("refuses a memorial clone that asks for ElevenLabs, and an empty memorial pool", async () => {
    const { d, calls } = deps(() => json(200, { voice_id: "el_voice" }), { ...TEST_ENV, FISH_AUDIO_MEMORIAL_KEY_INDEXES: "1,2" });
    await expect(
      createCloner(d).clone({ label: "replica-1a2b3c4d", samples: [sample], language: "en", memorial: true, prefer: "elevenlabs" }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const empty = deps(() => json(500, {}), TEST_ENV);
    await expect(createCloner(empty.d).clone({ label: "replica-1a2b3c4d", samples: [sample], language: "en", memorial: true })).rejects.toMatchObject({
      code: "not_configured",
    });
    expect(calls).toHaveLength(0);
    expect(empty.calls).toHaveLength(0);
  });

  it("refuses labels that could carry a name", async () => {
    const { d } = deps(() => json(500, {}));
    await expect(createCloner(d).clone({ label: "Grandma Lan", samples: [sample], language: "vi" })).rejects.toMatchObject({ code: "invalid_request" });
  });

  it("labels clones with the random tail of the replica id", () => {
    expect(replicaLabelPrefix("019ad3f0-1c2b-7e4a-9f10-a1b2c3d4e5f6")).toBe("pm-a1b2c3d4e5f6-");
    expect(() => replicaLabelPrefix("not-a-uuid")).toThrow();
  });

  it("sweeps only voices whose title starts with one replica's prefix, on every Fish account", async () => {
    const prefix = "pm-a1b2c3d4e5f6-";
    const { d, calls } = deps((call) => {
      if (call.method === "DELETE") return json(200, {});
      const owner = keyOf(call.headers) === TEST_ENV.FISH_AUDIO_API_KEY_1 ? "one" : "two";
      return json(200, {
        has_more: false,
        items:
          owner === "one"
            ? [{ _id: "m1", title: `${prefix}0a1b2c3d` }, { _id: "m2", title: "pm-ffffffffffff-00000000" }]
            : [{ _id: "m3", title: `${prefix}9z8y7x6w` }],
      });
    });
    const removed = await createCloner(d).sweep(prefix);
    expect(removed).toBe(2);
    const deletes = calls.filter((c) => c.method === "DELETE").map((c) => c.url.split("/").pop());
    expect(deletes.sort()).toEqual(["m1", "m3"]);
    expect(calls.find((c) => c.method === "GET")?.url).toContain(`title=${encodeURIComponent(prefix)}`);
  });

  it("refuses a sweep prefix that could match more than one replica", async () => {
    const { d, calls } = deps(() => json(200, { items: [] }));
    await expect(createCloner(d).sweep("pm-")).rejects.toMatchObject({ code: "invalid_request" });
    await expect(createCloner(d).sweep("pm-a1b2c3d4-")).rejects.toMatchObject({ code: "invalid_request" });
    expect(calls).toHaveLength(0);
  });
});

describe("synthesiser", () => {
  it("speaks through the owning account with the default model header", async () => {
    const { d, calls, usage } = deps(() => audio());
    const fp = loadSpeechKeys("fish_audio", TEST_ENV)[1]?.fp ?? "";
    const out = await createSynthesiser(d).speak({ provider: "fish_audio", keyFp: fp, voiceId: "v1" }, "  Chào con  ", { speed: 2 });
    expect(out.mime).toBe("audio/mpeg");
    expect(calls[0]?.headers.model).toBe(FISH_DEFAULT_MEMORIAL_MODEL);
    expect(keyOf(calls[0]?.headers ?? {})).toBe(TEST_ENV.FISH_AUDIO_API_KEY_2);
    const body = JSON.parse(String(calls[0]?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ text: "Chào con", reference_id: "v1", latency: "normal", prosody: { speed: 1.3, volume: 0 } });
    expect(body.chunk_length).toBeUndefined();
    expect(usage.events[0]).toMatchObject({ feature: "tts", units: 8, unitKind: "characters" });
  });

  it("refuses the free model and bench-only keys for memorial playback", async () => {
    const fp = loadSpeechKeys("fish_audio", TEST_ENV)[1]?.fp ?? "";
    const voice = { provider: "fish_audio" as const, keyFp: fp, voiceId: "v1" };
    const free = deps(() => audio(), { ...TEST_ENV, FISH_AUDIO_TTS_MODEL: "s2.1-pro-free", FISH_AUDIO_MEMORIAL_KEY_INDEXES: "1,2" });
    await expect(createSynthesiser(free.d).speak(voice, "Hello.", { audience: "memorial" })).rejects.toMatchObject({ code: "invalid_request" });
    expect(free.calls).toHaveLength(0);

    const benchOnly = deps(() => audio(), { ...TEST_ENV, FISH_AUDIO_MEMORIAL_KEY_INDEXES: "1" });
    await expect(createSynthesiser(benchOnly.d).speak(voice, "Hello.", { audience: "memorial" })).rejects.toMatchObject({ code: "not_configured" });
    expect(benchOnly.calls).toHaveLength(0);

    const allowed = deps(() => audio(), { ...TEST_ENV, FISH_AUDIO_MEMORIAL_KEY_INDEXES: "2" });
    await createSynthesiser(allowed.d).speak(voice, "Hello.", { audience: "memorial" });
    const body = JSON.parse(String(allowed.calls[0]?.body)) as Record<string, unknown>;
    expect(allowed.calls[0]?.headers.model).toBe(FISH_DEFAULT_MEMORIAL_MODEL);
    // The free model has no low latency mode.
    expect(body).toMatchObject({ latency: "balanced", chunk_length: 100, normalize: true, format: "mp3" });
  });

  it("speaks memorial audio with the per-voice model it is given, refuses paid models unless allowed, and refuses the old free model", async () => {
    const fp = loadSpeechKeys("fish_audio", TEST_ENV)[1]?.fp ?? "";
    const voice = { provider: "fish_audio" as const, keyFp: fp, voiceId: "v1" };
    const chosen = deps(() => audio(), { ...TEST_ENV, FISH_AUDIO_MEMORIAL_KEY_INDEXES: "2", FISH_AUDIO_ALLOW_PAID: "1" });
    await createSynthesiser(chosen.d).speak(voice, "Hello.", { audience: "memorial", model: "s3-pro" });
    expect(chosen.calls[0]?.headers.model).toBe("s3-pro");
    expect(JSON.parse(String(chosen.calls[0]?.body))).toMatchObject({ latency: "low" });

    const paidOff = deps(() => audio(), { ...TEST_ENV, FISH_AUDIO_MEMORIAL_KEY_INDEXES: "2" });
    await expect(createSynthesiser(paidOff.d).speak(voice, "Hello.", { audience: "memorial", model: "s3-pro" })).rejects.toMatchObject({
      code: "invalid_request",
    });
    expect(paidOff.calls).toHaveLength(0);

    const free = deps(() => audio(), { ...TEST_ENV, FISH_AUDIO_MEMORIAL_KEY_INDEXES: "2" });
    await expect(createSynthesiser(free.d).speak(voice, "Hello.", { audience: "memorial", model: "s2.1-pro-free" })).rejects.toMatchObject({
      code: "invalid_request",
    });
    expect(free.calls).toHaveLength(0);
  });

  it("forwards prosody.normalize_loudness separately from top-level text normalize", async () => {
    const { d, calls } = deps(() => audio());
    const fp = loadSpeechKeys("fish_audio", TEST_ENV)[0]?.fp ?? "";
    await createSynthesiser(d).speak(
      { provider: "fish_audio", keyFp: fp, voiceId: "v1" },
      "On 12 May 1984.",
      { normalize: true, normalizeLoudness: false, speed: 1.05 },
    );
    const body = JSON.parse(String(calls[0]?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      normalize: true,
      prosody: { speed: 1.05, volume: 0, normalize_loudness: false },
    });
  });

  it("refuses a voice whose account is not configured, and over-long text", async () => {
    const { d } = deps(() => audio());
    const s = createSynthesiser(d);
    await expect(s.speak({ provider: "fish_audio", keyFp: "ffffffffffff", voiceId: "v" }, "hi")).rejects.toMatchObject({ code: "not_configured" });
    const fp = loadSpeechKeys("fish_audio", TEST_ENV)[0]?.fp ?? "";
    await expect(s.speak({ provider: "fish_audio", keyFp: fp, voiceId: "v" }, "a".repeat(1501))).rejects.toMatchObject({ code: "invalid_request" });
  });
});

describe("fishTtsPcmStream", () => {
  function pcmStreamResponse(chunks: Uint8Array[], headers: Record<string, string> = {}) {
    let i = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        const next = chunks[i];
        i += 1;
        if (next) controller.enqueue(next);
        else controller.close();
      },
    });
    return new Response(body, { status: 200, headers: { "content-type": "audio/pcm", "x-request-id": "req-pcm-1", ...headers } });
  }

  it("sends pcm format, 24000 sample_rate, text normalize and prosody.normalize_loudness, and streams all chunks", async () => {
    const key = loadSpeechKeys("fish_audio", TEST_ENV)[1]!;
    const chunkA = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const chunkB = new Uint8Array([7, 8, 9, 10]);
    const { d, calls, usage, state } = deps(() => pcmStreamResponse([chunkA, chunkB]));

    const res = await fishTtsPcmStream({
      key,
      voiceId: "voice-pcm-1",
      text: "  Hello 1984.  ",
      pool: { state, usage },
      fetchImpl: d.fetchImpl,
    });

    expect(res.sampleRate).toBe(FISH_PCM_DEFAULT_SAMPLE_RATE);
    expect(res.ttfbMs).toBeGreaterThanOrEqual(0);
    expect(res.requestId).toBe("req-pcm-1");

    const received: number[] = [];
    for await (const part of res.stream) {
      received.push(...part);
    }
    expect(received).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.fish.audio/v1/tts");
    expect(calls[0]?.headers.model).toBe(FISH_DEFAULT_MEMORIAL_MODEL);
    expect(keyOf(calls[0]?.headers ?? {})).toBe(TEST_ENV.FISH_AUDIO_API_KEY_2);
    const body = JSON.parse(String(calls[0]?.body)) as Record<string, unknown>;
    expect(body).toEqual({
      text: "Hello 1984.",
      reference_id: "voice-pcm-1",
      format: "pcm",
      sample_rate: 24_000,
      latency: "balanced",
      chunk_length: 100,
      normalize: true,
      prosody: { speed: 1, volume: 0, normalize_loudness: true },
    });
    expect(usage.events).toEqual([
      expect.objectContaining({
        provider: "fish_audio",
        keyFp: key.fp,
        feature: "tts",
        units: 11,
        unitKind: "characters",
        status: "OK",
        requestId: "req-pcm-1",
      }),
    ]);
  });

  it("retries once on a transient 503 before the first byte and succeeds", async () => {
    const key = loadSpeechKeys("fish_audio", TEST_ENV)[0]!;
    let attempts = 0;
    const { d, usage, state } = deps(() => {
      attempts += 1;
      if (attempts === 1) return json(503, { message: "busy" });
      return pcmStreamResponse([new Uint8Array([10, 20, 30, 40])]);
    });

    const res = await fishTtsPcmStream({
      key,
      voiceId: "voice-retry",
      text: "Hi there.",
      model: "s3-pro",
      sampleRate: 16_000,
      speed: 1.1,
      normalizeLoudness: false,
      pool: { state, usage },
      fetchImpl: d.fetchImpl,
    });

    const chunks: Uint8Array[] = [];
    for await (const c of res.stream) chunks.push(c);
    expect(attempts).toBe(2);
    expect(res.sampleRate).toBe(16_000);
    expect(chunks).toHaveLength(1);
    expect(usage.events).toHaveLength(1);
    expect(usage.events[0]?.status).toBe("OK");
  });

  it("cools the key on 429 without leaking secrets or spoken text in errors", async () => {
    const key = loadSpeechKeys("fish_audio", TEST_ENV)[0]!;
    const spokenSecret = "Private memorial sentence never logged";
    const { d, calls, usage, state } = deps(() => json(429, { message: "rate limited" }, { "retry-after": "25" }));

    const err = await fishTtsPcmStream({
      key,
      voiceId: "voice-cool",
      text: spokenSecret,
      pool: { state, usage },
      fetchImpl: d.fetchImpl,
    }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(VoiceError);
    expect((err as VoiceError).code).toBe("rate_limited");
    expect((err as VoiceError).message).not.toContain(key.secret);
    expect((err as VoiceError).message).not.toContain(spokenSecret);
    expect(calls).toHaveLength(1);
    expect(await state.coolUntil("fish_audio", key.fp, "tts")).toBeGreaterThan(Date.now());
    expect(usage.events[0]?.status).toBe("RATE_LIMITED");

    // Subsequent call immediately reports exhausted without hitting the network.
    await expect(
      fishTtsPcmStream({
        key,
        voiceId: "voice-cool",
        text: "Next.",
        pool: { state, usage },
        fetchImpl: d.fetchImpl,
      }),
    ).rejects.toMatchObject({ code: "exhausted" });
    expect(calls).toHaveLength(1);
  });
});

describe("elevenlabs playback audio", () => {
  it("asks for PCM when a WAV is wanted and returns it as WAV", async () => {
    const samples = new Int16Array(24_000).map((_, i) => (i % 2 === 0 ? 1_000 : -1_000));
    const { d, calls } = deps(() => new Response(new Uint8Array(samples.buffer), { status: 200, headers: { "content-type": "audio/pcm" } }));
    const fp = loadSpeechKeys("elevenlabs", TEST_ENV)[0]?.fp ?? "";
    const out = await createSynthesiser(d).speak({ provider: "elevenlabs", keyFp: fp, voiceId: "v1" }, "Hello.", { format: "wav" });
    expect(calls[0]?.url).toContain("output_format=pcm_24000");
    expect(out.mime).toBe("audio/wav");
    const parsed = parseWav(out.bytes);
    expect(parsed.ok && parsed.wav.sampleRate).toBe(24_000);
    expect(out.bytes.byteLength).toBe(44 + samples.byteLength);
  });

  it("keeps MP3 for callers that do not ask for WAV", async () => {
    const { d, calls } = deps(() => audio());
    const fp = loadSpeechKeys("elevenlabs", TEST_ENV)[0]?.fp ?? "";
    const out = await createSynthesiser(d).speak({ provider: "elevenlabs", keyFp: fp, voiceId: "v1" }, "Hello.");
    expect(calls[0]?.url).toContain("output_format=mp3_44100_128");
    expect(out.mime).toBe("audio/mpeg");
  });
});
