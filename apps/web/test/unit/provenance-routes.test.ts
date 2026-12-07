import { beforeEach, describe, expect, it, vi } from "vitest";

// Route-level provenance checks. The services are replaced by named test doubles; the routes and their headers are real.
const services = vi.hoisted(() => ({
  previewVoice: vi.fn(),
  speakTalkLine: vi.fn(),
  streamTalkLinePcm: vi.fn(),
  speakerClip: vi.fn(),
  readTalkOriginalClip: vi.fn(),
}));

vi.mock("@posthumous/services", () => {
  class ServiceError extends Error {
    constructor(
      public code: string,
      message: string,
    ) {
      super(message);
    }
  }
  return { ServiceError, ...services };
});

vi.mock("@/lib/api", () => ({
  handle: async (_request: Request, fn: (actor: { accountId: string }) => Promise<Response>) => fn({ accountId: "test-account" }),
  problem: (status: number, code: string) => new Response(JSON.stringify({ error: code }), { status }),
  json: (body: unknown) => Response.json(body),
  idempotencyKey: () => undefined,
  readJson: async () => ({}),
}));

const AI_HEADER_NAMES = ["x-ai-generated", "x-ai-disclosure", "x-ai-generator", "x-ai-generated-at", "content-credentials"];

const AT = new Date("2026-12-03T00:00:00.000Z");
const provenance = {
  "x-ai-generated": "true",
  "x-ai-disclosure": "AI_REPRESENTATION",
  "x-ai-generator": "posthumous-tts/fish_audio/s2.1-pro-free",
  "x-ai-generated-at": AT.toISOString(),
  "content-credentials": JSON.stringify({
    digitalSourceType: "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia",
    generator: "posthumous-tts/fish_audio/s2.1-pro-free",
    disclosure: "AI_REPRESENTATION",
  }),
};

function ctx<T extends Record<string, string>>(params: T) {
  return { params: Promise.resolve(params) } as never;
}

beforeEach(() => {
  services.previewVoice.mockReset();
  services.speakTalkLine.mockReset();
  services.streamTalkLinePcm.mockReset();
  services.speakerClip.mockReset();
  services.readTalkOriginalClip.mockReset();
});

describe("synthesised-audio routes carry provenance", () => {
  it("voice preview marks the response as AI-generated", async () => {
    services.previewVoice.mockResolvedValue({
      bytes: new Uint8Array([1, 2, 3, 4]),
      mime: "audio/wav",
      aiLabel: true,
      headers: provenance,
      requestId: "req",
    });
    const { GET } = await import("../../src/app/api/v1/voice/replicas/[replicaId]/preview/route");
    const res = await GET(new Request("http://localhost/api/v1/voice/replicas/r1/preview?line=greeting&lang=en"), ctx({ replicaId: "r1" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/wav");
    expect(res.headers.get("x-ai-generated")).toBe("true");
    expect(res.headers.get("x-ai-disclosure")).toBe("AI_REPRESENTATION");
    expect(res.headers.get("content-credentials")).toContain("trainedAlgorithmicMedia");
    expect(res.headers.get("access-control-expose-headers")).toBeNull();
  });

  it("talk line audio carries the same provenance alongside the AI voice label", async () => {
    services.speakTalkLine.mockResolvedValue({
      bytes: new Uint8Array([1, 2, 3, 4]),
      mime: "audio/wav",
      aiLabel: true,
      headers: provenance,
      durationMs: 1200,
      segmentCount: 1,
      gapAfterMs: 0,
    });
    const { GET } = await import("../../src/app/api/v1/talk/[sessionId]/turns/[turnId]/lines/[lineIndex]/audio/route");
    const res = await GET(
      new Request("http://localhost/api/v1/talk/s1/turns/t1/lines/0/audio"),
      ctx({ sessionId: "s1", turnId: "t1", lineIndex: "0" }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-ai-voice")).toBe("1");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    for (const name of AI_HEADER_NAMES) expect(res.headers.get(name)).toBe(provenance[name as keyof typeof provenance]);
  });

  it("talk line full-line PCM stream (?stream=pcm without ?segment) carries full AI provenance and omits segment", async () => {
    services.streamTalkLinePcm.mockResolvedValue({
      stream: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([82, 73, 70, 70]));
          controller.close();
        },
      }),
      mime: "audio/wav",
      aiLabel: true,
      headers: provenance,
      sampleRate: 24_000,
      segmentCount: 2,
      gapAfterMs: 0,
      cached: false,
      done: Promise.resolve({ durationMs: 1200, completed: true }),
    });
    const { GET } = await import("../../src/app/api/v1/talk/[sessionId]/turns/[turnId]/lines/[lineIndex]/audio/route");
    const res = await GET(
      new Request("http://localhost/api/v1/talk/s1/turns/t1/lines/0/audio?stream=pcm"),
      ctx({ sessionId: "s1", turnId: "t1", lineIndex: "0" }),
    );
    expect(res.status).toBe(200);
    expect(services.streamTalkLinePcm).toHaveBeenCalledWith(
      { accountId: "test-account" },
      { sessionId: "s1", turnId: "t1", lineIndex: 0 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(res.headers.get("x-ai-voice")).toBe("1");
    expect(res.headers.get("x-audio-stream")).toBe("pcm");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    for (const name of AI_HEADER_NAMES) expect(res.headers.get(name)).toBe(provenance[name as keyof typeof provenance]);
  });
});

describe("original-recording routes do not carry provenance", () => {
  it("speaker clip (the keeper's own take) has no AI headers", async () => {
    services.speakerClip.mockResolvedValue({ bytes: new Uint8Array([82, 73, 70, 70]), mime: "audio/wav" });
    const { GET } = await import("../../src/app/api/v1/voice/samples/[sampleId]/speaker-clip/route");
    const res = await GET(new Request("http://localhost/api/v1/voice/samples/x1/speaker-clip?speaker=SPEAKER_00"), ctx({ sampleId: "x1" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/wav");
    for (const name of AI_HEADER_NAMES) expect(res.headers.get(name)).toBeNull();
    expect(res.headers.get("x-ai-voice")).toBeNull();
  });

  it("talk ORIGINAL_PLAYBACK archive clip route emits ZERO AI provenance headers (ADR 0007 Rule 1)", async () => {
    services.readTalkOriginalClip.mockResolvedValue({
      bytes: new Uint8Array([82, 73, 70, 70, 36, 0, 0, 0, 87, 65, 86, 69]),
      contentType: "audio/wav",
      disclosure: "ORIGINAL_RECORDING",
    });
    const { GET } = await import("../../src/app/api/v1/talk/[sessionId]/turns/[turnId]/original/route");
    const res = await GET(
      new Request("http://localhost/api/v1/talk/s1/turns/t1/original"),
      ctx({ sessionId: "s1", turnId: "t1" }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/wav");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    for (const name of AI_HEADER_NAMES) expect(res.headers.get(name)).toBeNull();
    expect(res.headers.get("x-ai-voice")).toBeNull();
    for (const key of res.headers.keys()) {
      expect(key.toLowerCase().startsWith("x-ai-")).toBe(false);
      expect(key.toLowerCase()).not.toBe("content-credentials");
    }
  });
});
