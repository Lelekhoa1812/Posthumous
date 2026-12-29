import { beforeEach, describe, expect, it, vi } from "vitest";

const ACCOUNT_ID = "00000000-0000-4000-8000-0000000016f1";
const SUBJECT_ID = "00000000-0000-4000-8000-0000000016f2";
const REPLICA_ID = "00000000-0000-4000-8000-0000000016f3";
const SESSION_ID = "00000000-0000-4000-8000-0000000016f4";
const TURN_ID = "00000000-0000-4000-8000-0000000016f5";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  resolveAccount: vi.fn(),
  waitUntil: vi.fn(),
  getVoiceCutPlayback: vi.fn(),
  readVoiceCutAudio: vi.fn(),
  acceptVoiceCut: vi.fn(),
  addVoiceSample: vi.fn(),
  admitTalkTurn: vi.fn(),
  runTalkTurn: vi.fn(),
  streamTalkLinePcm: vi.fn(),
  speakTalkLine: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({
  auth: {
    getSession: mocks.getSession,
  },
}));

vi.mock("@posthumous/db", () => ({
  resolveAccount: mocks.resolveAccount,
}));

vi.mock("@vercel/functions", () => ({
  waitUntil: mocks.waitUntil,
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
  return {
    ServiceError,
    MAX_SAMPLE_BYTES: 4_000_000,
    TALK_HEARTBEAT_MS: 60_000,
    encodeHeartbeat: () => ": ping\n\n",
    encodeSse: (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
    talkErrorCode: () => "internal_error",
    getVoiceCutPlayback: mocks.getVoiceCutPlayback,
    readVoiceCutAudio: mocks.readVoiceCutAudio,
    acceptVoiceCut: mocks.acceptVoiceCut,
    addVoiceSample: mocks.addVoiceSample,
    admitTalkTurn: mocks.admitTalkTurn,
    runTalkTurn: mocks.runTalkTurn,
    streamTalkLinePcm: mocks.streamTalkLinePcm,
    speakTalkLine: mocks.speakTalkLine,
  };
});

const cutRoute = await import("../../src/app/api/v1/voice/replicas/[replicaId]/cut/route");
const turnsRoute = await import("../../src/app/api/v1/talk/[sessionId]/turns/route");
const samplesRoute = await import("../../src/app/api/v1/memorials/[subjectId]/voice/samples/route");
const audioRoute = await import("../../src/app/api/v1/talk/[sessionId]/turns/[turnId]/lines/[lineIndex]/audio/route");

function ctx<T extends Record<string, string>>(params: T) {
  return { params: Promise.resolve(params) } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSession.mockResolvedValue({
    data: { user: { id: "u-1", email: "keeper@example.test", name: "Keeper" }, session: { id: "sess-1" } },
    error: null,
  });
  mocks.resolveAccount.mockResolvedValue(ACCOUNT_ID);
});

describe("Wave 16A P0-2: clean-cut same-origin streaming proxy route", () => {
  it("passes the listen token from the request body to accept", async () => {
    mocks.acceptVoiceCut.mockResolvedValue({ id: REPLICA_ID, requestId: "req-2" });
    const res = await cutRoute.POST(
      new Request(`https://app.example.test/api/v1/voice/replicas/${REPLICA_ID}/cut`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://app.example.test", "sec-fetch-site": "same-origin" },
        body: JSON.stringify({ token: "listen-token-from-play" }),
      }),
      ctx({ replicaId: REPLICA_ID }),
    );
    expect(res.status).toBe(200);
    expect(mocks.acceptVoiceCut).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: ACCOUNT_ID }),
      { replicaId: REPLICA_ID, token: "listen-token-from-play" },
      expect.anything(),
    );
  });

  it("returns same-origin .../cut?stream=1 URL in JSON mode", async () => {
    mocks.getVoiceCutPlayback.mockResolvedValue({
      url: `/api/v1/voice/replicas/${REPLICA_ID}/cut?stream=1`,
      expiresInSeconds: 60,
      disclosure: "ORIGINAL_RECORDING",
      requestId: "req-1",
    });

    const res = await cutRoute.GET(
      new Request(`https://app.example.test/api/v1/voice/replicas/${REPLICA_ID}/cut`),
      ctx({ replicaId: REPLICA_ID }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      url: `/api/v1/voice/replicas/${REPLICA_ID}/cut?stream=1`,
      disclosure: "ORIGINAL_RECORDING",
    });
  });

  it("streams authorised clean-cut audio with 200, 206 Range, 416 out-of-range, private no-store, and no AI provenance headers", async () => {
    const wav = new Uint8Array([82, 73, 70, 70, 10, 20, 30, 40, 50, 60]);
    mocks.readVoiceCutAudio.mockResolvedValue({
      bytes: wav,
      mime: "audio/wav",
      disclosure: "ORIGINAL_RECORDING",
      requestId: "req-2",
    });

    const full = await cutRoute.GET(
      new Request(`https://app.example.test/api/v1/voice/replicas/${REPLICA_ID}/cut?stream=1`),
      ctx({ replicaId: REPLICA_ID }),
    );
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("audio/wav");
    expect(full.headers.get("cache-control")).toBe("private, no-store");
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    expect(full.headers.get("content-length")).toBe("10");
    expect(full.headers.get("x-ai-generated")).toBeNull();
    expect(full.headers.get("x-ai-voice")).toBeNull();
    expect(new Uint8Array(await full.arrayBuffer())).toEqual(wav);

    const partial = await cutRoute.GET(
      new Request(`https://app.example.test/api/v1/voice/replicas/${REPLICA_ID}/cut?stream=1`, {
        headers: { range: "bytes=2-5" },
      }),
      ctx({ replicaId: REPLICA_ID }),
    );
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-type")).toBe("audio/wav");
    expect(partial.headers.get("cache-control")).toBe("private, no-store");
    expect(partial.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(partial.headers.get("content-length")).toBe("4");
    expect(new Uint8Array(await partial.arrayBuffer())).toEqual(wav.subarray(2, 6));

    const badRange = await cutRoute.GET(
      new Request(`https://app.example.test/api/v1/voice/replicas/${REPLICA_ID}/cut?stream=1`, {
        headers: { range: "bytes=50-60" },
      }),
      ctx({ replicaId: REPLICA_ID }),
    );
    expect(badRange.status).toBe(416);
    expect(badRange.headers.get("content-range")).toBe("bytes */10");
  });
});

describe("Wave 16A P0-5: POST /api/v1/talk/[sessionId]/turns CSRF, 32KB cap, and SSE cache-control", () => {
  it("rejects cross-origin POST with 403 before invoking auth or talk services", async () => {
    const res = await turnsRoute.POST(
      new Request(`https://app.example.test/api/v1/talk/${SESSION_ID}/turns`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://evil.example.test",
          "sec-fetch-site": "cross-site",
        },
        body: JSON.stringify({ requestId: "r1", message: "hello" }),
      }),
      ctx({ sessionId: SESSION_ID }),
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "cross_origin_forbidden" });
    expect(mocks.getSession).not.toHaveBeenCalled();
    expect(mocks.admitTalkTurn).not.toHaveBeenCalled();
  });

  it("rejects bodies larger than 32 KB with 413 payload_too_large (both content-length and streamed)", async () => {
    const bigBody = JSON.stringify({ requestId: "r-big", message: "x".repeat(33 * 1024) });
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const bytes = new TextEncoder().encode(bigBody);
        controller.enqueue(bytes.subarray(0, 16 * 1024));
        controller.enqueue(bytes.subarray(16 * 1024));
        controller.close();
      },
    });
    const req = new Request(`https://app.example.test/api/v1/talk/${SESSION_ID}/turns`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://app.example.test" },
      body: stream,
      duplex: "half",
    } as RequestInit);

    const res = await turnsRoute.POST(req, ctx({ sessionId: SESSION_ID }));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "payload_too_large" });
    expect(mocks.admitTalkTurn).not.toHaveBeenCalled();
  });

  it("sets cache-control: private, no-store, no-transform on the SSE response", async () => {
    mocks.admitTalkTurn.mockResolvedValue({});
    mocks.runTalkTurn.mockResolvedValue({ turnId: TURN_ID, lines: [] });

    const res = await turnsRoute.POST(
      new Request(`https://app.example.test/api/v1/talk/${SESSION_ID}/turns`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://app.example.test",
          "sec-fetch-site": "same-origin",
        },
        body: JSON.stringify({
          requestId: "00000000-0000-4000-8000-000000009999",
          text: "Tell me about the garden.",
          locale: "en",
        }),
      }),
      ctx({ sessionId: SESSION_ID }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("private, no-store, no-transform");
    await res.text();
  });
});

describe("Wave 16A P1-7: streaming readCapped on voice/samples and waitUntil on streaming talk audio", () => {
  it("cancels chunked voice sample uploads exceeding MAX_SAMPLE_BYTES with 413 without reading further", async () => {
    let chunksPulled = 0;
    const hugeStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        controller.enqueue(new Uint8Array(1_500_000));
        if (chunksPulled >= 10) controller.close();
      },
    });
    const req = new Request(`https://app.example.test/api/v1/memorials/${SUBJECT_ID}/voice/samples`, {
      method: "POST",
      headers: { "content-type": "audio/wav", origin: "https://app.example.test" },
      body: hugeStream,
      duplex: "half",
    } as RequestInit);

    const res = await samplesRoute.POST(req, ctx({ subjectId: SUBJECT_ID }));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "sample_too_large" });
    expect(chunksPulled).toBeLessThanOrEqual(4);
    expect(mocks.addVoiceSample).not.toHaveBeenCalled();
  });

  it("wires @vercel/functions waitUntil on streamed.done for ?stream=pcm talk line audio", async () => {
    const donePromise = Promise.resolve({ durationMs: 1200, completed: true });
    mocks.streamTalkLinePcm.mockResolvedValue({
      stream: new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new Uint8Array([82, 73, 70, 70]));
          c.close();
        },
      }),
      mime: "audio/wav",
      aiLabel: true,
      headers: { "x-ai-generated": "true" },
      sampleRate: 24000,
      segmentCount: 1,
      gapAfterMs: 0,
      cached: false,
      done: donePromise,
    });

    const res = await audioRoute.GET(
      new Request(`https://app.example.test/api/v1/talk/${SESSION_ID}/turns/${TURN_ID}/lines/0/audio?stream=pcm`),
      ctx({ sessionId: SESSION_ID, turnId: TURN_ID, lineIndex: "0" }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-audio-stream")).toBe("pcm");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.waitUntil).toHaveBeenCalledTimes(1);
    expect(mocks.waitUntil.mock.calls[0]?.[0]).toBeInstanceOf(Promise);
    await res.arrayBuffer();
  });
});
