import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createConversationMetricsTracker,
  type TurnTelemetryInput,
} from "../../src/lib/talk/conversation-metrics";
import {
  buildTalkMetricsPayload,
  hasFlushableMetrics,
  MAX_METRIC_MS,
  TalkMetricsPayloadSchema,
  type TalkMetricsPayload,
} from "../../src/lib/talk/metrics-payload";

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const ACCOUNT_ID = "22222222-2222-4222-8222-222222222222";
const WORKSPACE_ID = "33333333-3333-4333-8333-333333333333";
const SUBJECT_ID = "44444444-4444-4444-8444-444444444444";

// Named test doubles for auth, database, and telemetry boundaries (Invariant 8: tests only).
const mockBoundary = vi.hoisted(() => ({
  getSession: vi.fn(),
  resolveAccount: vi.fn(),
  withActor: vi.fn(),
  isMongoConfigured: vi.fn(),
  recordTalkMetrics: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({
  auth: {
    getSession: mockBoundary.getSession,
  },
}));

vi.mock("@posthumous/db", () => ({
  resolveAccount: mockBoundary.resolveAccount,
  withActor: mockBoundary.withActor,
}));

vi.mock("@posthumous/telemetry", () => ({
  isMongoConfigured: mockBoundary.isMongoConfigured,
  recordTalkMetrics: mockBoundary.recordTalkMetrics,
}));

function makeRouteCtx(sessionId: string) {
  return { params: Promise.resolve({ sessionId }) };
}

function makeMetricsRequest(body: unknown, sessionId = SESSION_ID): Request {
  return new Request(`http://localhost/api/v1/talk/${sessionId}/metrics`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function createFakeActorTx(
  sessionRow: { id: string; workspace_id?: string; subject_id?: string } | undefined,
) {
  const whereCalls: Array<[string, string, unknown]> = [];
  const builder = {
    select: vi.fn(() => builder),
    where: vi.fn((col: string, op: string, val: unknown) => {
      whereCalls.push([col, op, val]);
      return builder;
    }),
    executeTakeFirst: vi.fn(async () => sessionRow),
  };
  const tx = {
    selectFrom: vi.fn(() => builder),
  };
  return { tx, builder, whereCalls };
}

function validPayload(overrides: Partial<TalkMetricsPayload> = {}): TalkMetricsPayload {
  return {
    turnCount: 3,
    ttfaMs: { p50Ms: 620, p95Ms: 890, maxMs: 910 },
    sttCommitMs: { p50Ms: 180, p95Ms: 240, maxMs: 260 },
    firstLineSseMs: { p50Ms: 290, p95Ms: 410, maxMs: 430 },
    firstAudioMs: { p50Ms: 150, p95Ms: 220, maxMs: 230 },
    transports: { pcmStream: 3, blobFallback: 0, wsLive: 0 },
    prefetch: { dispatchedCount: 2, hitCount: 1, missCount: 1, abortedCount: 0 },
    bargeIn: {
      decisiveCount: 1,
      stopP50Ms: 22.5,
      stopP95Ms: 22.5,
      backchannelHoldCount: 2,
      backchannelResumeCount: 2,
      falseBargeInSuppressedCount: 2,
      echoGraceSuppressedCount: 0,
      ambientNoiseSuppressedCount: 0,
    },
    provenance: { verifiedCount: 3, rejectedCount: 0 },
    locale: "en",
    ...overrides,
  };
}

describe("POST /api/v1/talk/[sessionId]/metrics", () => {
  let infoSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mockBoundary.getSession.mockReset();
    mockBoundary.resolveAccount.mockReset();
    mockBoundary.withActor.mockReset();
    mockBoundary.isMongoConfigured.mockReset();
    mockBoundary.recordTalkMetrics.mockReset();

    mockBoundary.getSession.mockResolvedValue({
      data: { user: { id: "oidc-sub-1", email: "viewer@example.com", name: "Viewer" } },
      error: null,
    });
    mockBoundary.resolveAccount.mockResolvedValue(ACCOUNT_ID);
    mockBoundary.isMongoConfigured.mockReturnValue(false);
    mockBoundary.recordTalkMetrics.mockResolvedValue({ persisted: true });
    infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    infoSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it("accepts a valid strictly numeric/enum payload, verifies ownership under withActor, logs metadata only, and returns 200 { ok: true }", async () => {
    const { tx, whereCalls } = createFakeActorTx({ id: SESSION_ID });
    mockBoundary.withActor.mockImplementation(async (_scope, fn) => fn(tx));

    const { POST } = await import("../../src/app/api/v1/talk/[sessionId]/metrics/route");
    const payload = validPayload();
    const res = await POST(makeMetricsRequest(payload), makeRouteCtx(SESSION_ID));

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: true });

    // Invariant 1: ownership checked via withActor scoped to the resolved account.
    expect(mockBoundary.withActor).toHaveBeenCalledTimes(1);
    expect(mockBoundary.withActor.mock.calls[0]?.[0]).toMatchObject({ accountId: ACCOUNT_ID });
    expect(tx.selectFrom).toHaveBeenCalledWith("sessions");
    expect(whereCalls).toEqual([
      ["id", "=", SESSION_ID],
      ["viewer_id", "=", ACCOUNT_ID],
    ]);

    // Structured metadata-only log emitted once with exact validated payload.
    expect(infoSpy).toHaveBeenCalledTimes(1);
    expect(infoSpy.mock.calls[0]?.[0]).toBe("talk.metrics");
    const logged = JSON.parse(String(infoSpy.mock.calls[0]?.[1])) as Record<string, unknown>;
    expect(logged).toEqual({ sessionId: SESSION_ID, ...payload });
  });

  it("accepts null latency percentiles and omitted optional locale", async () => {
    const { tx } = createFakeActorTx({ id: SESSION_ID });
    mockBoundary.withActor.mockImplementation(async (_scope, fn) => fn(tx));

    const { POST } = await import("../../src/app/api/v1/talk/[sessionId]/metrics/route");
    const payload = validPayload({
      turnCount: 0,
      ttfaMs: { p50Ms: null, p95Ms: null, maxMs: null },
      sttCommitMs: { p50Ms: null, p95Ms: null, maxMs: null },
      firstLineSseMs: { p50Ms: null, p95Ms: null, maxMs: null },
      firstAudioMs: { p50Ms: null, p95Ms: null, maxMs: null },
      bargeIn: {
        decisiveCount: 0,
        stopP50Ms: null,
        stopP95Ms: null,
        backchannelHoldCount: 1,
        backchannelResumeCount: 1,
        falseBargeInSuppressedCount: 1,
        echoGraceSuppressedCount: 0,
        ambientNoiseSuppressedCount: 0,
      },
      locale: undefined,
    });
    delete payload.locale;

    const res = await POST(makeMetricsRequest(payload), makeRouteCtx(SESSION_ID));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(infoSpy).toHaveBeenCalledTimes(1);
  });

  it("rejects any payload containing extra, transcript, text or nested unexpected fields with 400 (Invariant 7)", async () => {
    const { POST } = await import("../../src/app/api/v1/talk/[sessionId]/metrics/route");

    const forbiddenPayloads: Array<{ label: string; body: unknown }> = [
      { label: "root transcript field", body: { ...validPayload(), transcript: "SECRET_TRANSCRIPT_TEXT" } },
      { label: "root text field", body: { ...validPayload(), text: "SECRET_USER_QUESTION" } },
      { label: "root prompt field", body: { ...validPayload(), prompt: "SECRET_PROMPT" } },
      { label: "root audio field", body: { ...validPayload(), audio: "UklGRg==" } },
      {
        label: "nested extra field in ttfaMs",
        body: { ...validPayload(), ttfaMs: { p50Ms: 100, p95Ms: 200, maxMs: 250, note: "SECRET" } },
      },
      {
        label: "nested extra field in bargeIn",
        body: {
          ...validPayload(),
          bargeIn: { ...validPayload().bargeIn, phrase: "SECRET_INTERRUPT" },
        },
      },
      {
        label: "nested extra field in provenance",
        body: {
          ...validPayload(),
          provenance: { verifiedCount: 1, rejectedCount: 0, reason: "SECRET_REASON" },
        },
      },
      {
        label: "unknown locale outside closed enum",
        body: { ...validPayload(), locale: "SECRET_LOCALE" },
      },
    ];

    for (const candidate of forbiddenPayloads) {
      const res = await POST(makeMetricsRequest(candidate.body), makeRouteCtx(SESSION_ID));
      expect(res.status, `expected 400 for ${candidate.label}`).toBe(400);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }

    expect(mockBoundary.withActor).not.toHaveBeenCalled();
    expect(infoSpy).not.toHaveBeenCalled();

    // Non-finite numbers (NaN / ±Infinity) must also be rejected directly by TalkMetricsPayloadSchema.
    for (const nonFinite of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(
        TalkMetricsPayloadSchema.safeParse({
          ...validPayload(),
          ttfaMs: { p50Ms: nonFinite, p95Ms: 100, maxMs: 100 },
        }).success,
      ).toBe(false);
    }
  });

  it("rejects negative, unbounded, non-integer or malformed payloads and non-UUID session IDs with 400", async () => {
    const { POST } = await import("../../src/app/api/v1/talk/[sessionId]/metrics/route");

    const invalidCases: Array<{ label: string; req: Request; sessionId?: string }> = [
      {
        label: "negative turnCount",
        req: makeMetricsRequest({ ...validPayload(), turnCount: -1 }),
      },
      {
        label: "fractional turnCount",
        req: makeMetricsRequest({ ...validPayload(), turnCount: 1.5 }),
      },
      {
        label: "latency above upper bound",
        req: makeMetricsRequest({
          ...validPayload(),
          ttfaMs: { p50Ms: MAX_METRIC_MS + 1, p95Ms: 100, maxMs: 100 },
        }),
      },
      {
        label: "negative latency",
        req: makeMetricsRequest({
          ...validPayload(),
          sttCommitMs: { p50Ms: -5, p95Ms: 10, maxMs: 10 },
        }),
      },
      {
        label: "malformed JSON",
        req: new Request(`http://localhost/api/v1/talk/${SESSION_ID}/metrics`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{not-json",
        }),
      },
      {
        label: "non-UUID sessionId",
        req: makeMetricsRequest(validPayload(), "not-a-uuid"),
        sessionId: "not-a-uuid",
      },
    ];

    for (const testCase of invalidCases) {
      const res = await POST(testCase.req, makeRouteCtx(testCase.sessionId ?? SESSION_ID));
      expect(res.status, `expected 400 for ${testCase.label}`).toBe(400);
    }

    expect(mockBoundary.withActor).not.toHaveBeenCalled();
    expect(infoSpy).not.toHaveBeenCalled();

    // Non-finite numbers (NaN / ±Infinity) must also be rejected directly by TalkMetricsPayloadSchema.
    for (const nonFinite of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(
        TalkMetricsPayloadSchema.safeParse({
          ...validPayload(),
          ttfaMs: { p50Ms: nonFinite, p95Ms: 100, maxMs: 100 },
        }).success,
      ).toBe(false);
    }
  });

  it("rejects unauthenticated callers with 401", async () => {
    mockBoundary.getSession.mockResolvedValue({ data: null, error: null });

    const { POST } = await import("../../src/app/api/v1/talk/[sessionId]/metrics/route");
    const res = await POST(makeMetricsRequest(validPayload()), makeRouteCtx(SESSION_ID));

    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "unauthenticated" });
    expect(mockBoundary.withActor).not.toHaveBeenCalled();
    expect(infoSpy).not.toHaveBeenCalled();

    // Non-finite numbers (NaN / ±Infinity) must also be rejected directly by TalkMetricsPayloadSchema.
    for (const nonFinite of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(
        TalkMetricsPayloadSchema.safeParse({
          ...validPayload(),
          ttfaMs: { p50Ms: nonFinite, p95Ms: 100, maxMs: 100 },
        }).success,
      ).toBe(false);
    }
  });

  it("rejects sessions not owned by the caller with 404", async () => {
    const { tx } = createFakeActorTx(undefined);
    mockBoundary.withActor.mockImplementation(async (_scope, fn) => fn(tx));

    const { POST } = await import("../../src/app/api/v1/talk/[sessionId]/metrics/route");
    const res = await POST(makeMetricsRequest(validPayload()), makeRouteCtx(SESSION_ID));

    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "session_not_found" });
    expect(mockBoundary.withActor).toHaveBeenCalledTimes(1);
    expect(infoSpy).not.toHaveBeenCalled();
  });

  it("produces zero transcript or secret strings in console.info end-to-end from an adversarial ConversationMetricsTracker", async () => {
    const { tx } = createFakeActorTx({ id: SESSION_ID });
    mockBoundary.withActor.mockImplementation(async (_scope, fn) => fn(tx));

    const tracker = createConversationMetricsTracker();
    expect(hasFlushableMetrics(tracker.snapshot())).toBe(false);

    const secrets = [
      "SECRET_USER_TRANSCRIPT_HARBOUR",
      "SECRET_MEMORIAL_ANSWER_1968",
      "SECRET_VOICE_AUDIO_BYTES",
    ];
    tracker.recordTurn({
      locale: "vi",
      speechEndMs: 1_000,
      sttCommitMs: 1_190,
      firstLineSseMs: 1_470,
      firstAudioMs: 1_610,
      transport: "pcm_stream",
      provenanceVerified: true,
      transcript: secrets[0],
      answer: secrets[1],
      audio: secrets[2],
    } as unknown as TurnTelemetryInput);
    tracker.recordBackchannelHold();
    tracker.recordBackchannelResume();
    tracker.recordDecisiveBargeIn(19.4);

    const snap = tracker.snapshot();
    expect(hasFlushableMetrics(snap)).toBe(true);
    const payload = buildTalkMetricsPayload(snap, "vi");

    const { POST } = await import("../../src/app/api/v1/talk/[sessionId]/metrics/route");
    const res = await POST(makeMetricsRequest(payload), makeRouteCtx(SESSION_ID));
    expect(res.status).toBe(200);

    expect(infoSpy).toHaveBeenCalledTimes(1);
    const loggedRaw = String(infoSpy.mock.calls[0]?.[1]);
    for (const secret of secrets) {
      expect(loggedRaw).not.toContain(secret);
    }

    const parsedLog = JSON.parse(loggedRaw) as Record<string, unknown>;
    const allowedStrings = new Set([SESSION_ID, "en", "vi"]);
    function assertOnlyAllowedStrings(node: unknown): void {
      if (typeof node === "string") {
        expect(allowedStrings.has(node), `unexpected free-form string in log: ${node}`).toBe(true);
        return;
      }
      if (node !== null && typeof node === "object") {
        for (const value of Object.values(node)) assertOnlyAllowedStrings(value);
      }
    }
    assertOnlyAllowedStrings(parsedLog);
  });

  it("persists strictly metadata-only talk_metrics to MongoDB when configured", async () => {
    mockBoundary.isMongoConfigured.mockReturnValue(true);
    const { tx } = createFakeActorTx({
      id: SESSION_ID,
      workspace_id: WORKSPACE_ID,
      subject_id: SUBJECT_ID,
    });
    mockBoundary.withActor.mockImplementation(async (_scope, fn) => fn(tx));

    const { POST } = await import("../../src/app/api/v1/talk/[sessionId]/metrics/route");
    const payload = validPayload();
    const res = await POST(makeMetricsRequest(payload), makeRouteCtx(SESSION_ID));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(infoSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).not.toHaveBeenCalled();
    expect(mockBoundary.recordTalkMetrics).toHaveBeenCalledTimes(1);

    const persisted = mockBoundary.recordTalkMetrics.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(persisted).toMatchObject({
      sessionId: SESSION_ID,
      workspaceId: WORKSPACE_ID,
      subjectId: SUBJECT_ID,
      locale: "en",
      transport: "pcm_stream",
      turnCount: 3,
      ttfaMs: 620,
      ttfaP95Ms: 890,
      ttfaMaxMs: 910,
      firstLineMs: 290,
      firstLineP95Ms: 410,
      bargeInCutMs: 22.5,
      bargeInCutP95Ms: 22.5,
      decisiveBargeIns: 1,
      falseBargeIns: 2,
      backchannelHolds: 2,
      backchannelResumes: 2,
      provenanceVerified: 3,
      provenanceRejected: 0,
      transportCounts: { pcmStream: 3, blobFallback: 0, wsLive: 0 },
    });
    expect(persisted.createdAt).toBeInstanceOf(Date);
  });

  it("logs error name only and still succeeds when MongoDB persistence fails", async () => {
    mockBoundary.isMongoConfigured.mockReturnValue(true);
    const secretErr = new Error("mongo-cluster://user:SECRET_DB_PASSWORD@cluster.example/posthumous");
    secretErr.name = "MongoNetworkTimeoutError";
    mockBoundary.recordTalkMetrics.mockRejectedValueOnce(secretErr);

    const { tx } = createFakeActorTx({ id: SESSION_ID });
    mockBoundary.withActor.mockImplementation(async (_scope, fn) => fn(tx));

    const { POST } = await import("../../src/app/api/v1/talk/[sessionId]/metrics/route");
    const res = await POST(makeMetricsRequest(validPayload()), makeRouteCtx(SESSION_ID));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(infoSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith("talk.metrics.persist_failed", "MongoNetworkTimeoutError");
    const warnAll = warnSpy.mock.calls.flat().join(" ");
    expect(warnAll).not.toContain("SECRET_DB_PASSWORD");
    expect(warnAll).not.toContain("mongo-cluster");
  });
});
