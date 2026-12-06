import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COLLECTIONS,
  TALK_METRICS_MAX_COUNT,
  TALK_METRICS_MAX_MS,
  TALK_METRICS_TTL_SECONDS,
  TalkMetricsDocSchema,
  isMongoConfigured,
  parseTalkMetricsDoc,
  recordTalkMetrics,
  talkMetricsValidator,
  type TalkMetricsInput,
} from "../../src/index";

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const WORKSPACE_ID = "22222222-2222-4222-8222-222222222222";
const SUBJECT_ID = "33333333-3333-4333-8333-333333333333";
const TURN_HASH = "a1b2c3d4e5f60123456789abcdef";

function validTalkMetrics(overrides: Partial<TalkMetricsInput> = {}): TalkMetricsInput {
  return {
    sessionId: SESSION_ID,
    turnId: TURN_HASH,
    workspaceId: WORKSPACE_ID,
    subjectId: SUBJECT_ID,
    locale: "en",
    transport: "pcm_stream",
    turnCount: 4,
    ttfaMs: 780,
    ttfaP95Ms: 1120,
    ttfaMaxMs: 1180,
    sttCommitMs: 190,
    sttCommitP95Ms: 240,
    firstLineMs: 360,
    firstLineP95Ms: 510,
    firstAudioMs: 210,
    firstAudioP95Ms: 290,
    bargeInCutMs: 28.5,
    bargeInCutP95Ms: 44.2,
    decisiveBargeIns: 1,
    falseCutOffs: 0,
    falseBargeIns: 2,
    backchannelHolds: 3,
    backchannelResumes: 3,
    echoGraceSuppressed: 1,
    ambientNoiseSuppressed: 0,
    prefetchDispatched: 2,
    prefetchHits: 2,
    prefetchMisses: 0,
    prefetchAborted: 0,
    provenanceVerified: 4,
    provenanceRejected: 0,
    transportCounts: { pcmStream: 4, blobFallback: 0, wsLive: 0 },
    createdAt: new Date("2026-12-06T00:00:00.000Z"),
    ...overrides,
  };
}

describe("talk_metrics schema and metadata-only allowlist (Invariant 7)", () => {
  const priorEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.MONGODB_APP_URI;
    delete process.env.MONGODB_URI;
  });

  afterEach(() => {
    process.env = { ...priorEnv };
    vi.restoreAllMocks();
  });

  it("accepts a complete metadata-only talk_metrics document and defaults createdAt", () => {
    const input = validTalkMetrics();
    delete input.createdAt;
    const parsed = parseTalkMetricsDoc(input);
    expect(parsed.sessionId).toBe(SESSION_ID);
    expect(parsed.turnId).toBe(TURN_HASH);
    expect(parsed.locale).toBe("en");
    expect(parsed.transport).toBe("pcm_stream");
    expect(parsed.ttfaMs).toBe(780);
    expect(parsed.createdAt).toBeInstanceOf(Date);
    expect(TalkMetricsDocSchema.safeParse(parsed).success).toBe(true);
  });

  it("accepts null latency timings and minimal required fields", () => {
    const parsed = parseTalkMetricsDoc({
      sessionId: "abcdef012345",
      turnCount: 0,
      ttfaMs: null,
      firstLineMs: null,
      bargeInCutMs: null,
    });
    expect(parsed.sessionId).toBe("abcdef012345");
    expect(parsed.turnCount).toBe(0);
    expect(parsed.ttfaMs).toBeNull();
  });

  it("rejects any unknown, content, prompt, transcript, IP, or key field (Invariant 7)", () => {
    const forbiddenFields: Array<Record<string, unknown>> = [
      { transcript: "SECRET_TRANSCRIPT" },
      { prompt: "SECRET_PROMPT" },
      { answer: "SECRET_ANSWER" },
      { text: "SECRET_TEXT" },
      { content: "SECRET_CONTENT" },
      { audio: "UklGRg==" },
      { ip: "203.0.113.10" },
      { email: "viewer@example.com" },
      { apiKey: "sk-secret" },
      { extraUnknown: 123 },
    ];

    for (const extra of forbiddenFields) {
      const candidate = { ...validTalkMetrics(), ...extra };
      expect(
        TalkMetricsDocSchema.safeParse(candidate).success,
        `expected schema rejection for ${Object.keys(extra)[0]}`,
      ).toBe(false);
      expect(() => parseTalkMetricsDoc(candidate)).toThrow();
    }

    // Nested unknown key inside transportCounts must also be rejected.
    expect(
      TalkMetricsDocSchema.safeParse({
        ...validTalkMetrics(),
        transportCounts: { pcmStream: 1, blobFallback: 0, wsLive: 0, note: "SECRET" },
      }).success,
    ).toBe(false);
  });

  it("rejects invalid identifiers, closed-enum violations, non-finite, negative, and out-of-range numbers", () => {
    const invalidCases: Array<{ label: string; doc: unknown }> = [
      { label: "free-form sessionId", doc: { ...validTalkMetrics(), sessionId: "user-john-doe-secret" } },
      { label: "unknown locale", doc: { ...validTalkMetrics(), locale: "fr" } },
      { label: "unknown transport", doc: { ...validTalkMetrics(), transport: "raw_audio" } },
      { label: "negative turnCount", doc: { ...validTalkMetrics(), turnCount: -1 } },
      { label: "fractional turnCount", doc: { ...validTalkMetrics(), turnCount: 1.5 } },
      { label: "count above max", doc: { ...validTalkMetrics(), turnCount: TALK_METRICS_MAX_COUNT + 1 } },
      { label: "negative ttfaMs", doc: { ...validTalkMetrics(), ttfaMs: -0.1 } },
      { label: "ttfaMs above max", doc: { ...validTalkMetrics(), ttfaMs: TALK_METRICS_MAX_MS + 1 } },
      { label: "NaN ttfaMs", doc: { ...validTalkMetrics(), ttfaMs: Number.NaN } },
      { label: "Infinity firstLineMs", doc: { ...validTalkMetrics(), firstLineMs: Number.POSITIVE_INFINITY } },
      { label: "invalid Date", doc: { ...validTalkMetrics(), createdAt: new Date("invalid") } },
    ];

    for (const testCase of invalidCases) {
      expect(() => parseTalkMetricsDoc(testCase.doc), `expected failure for ${testCase.label}`).toThrow();
    }
  });

  it("configures talk_metrics collection name, strict MongoDB $jsonSchema validator, and 90-day TTL", () => {
    expect(COLLECTIONS.talkMetrics).toBe("talk_metrics");
    expect(TALK_METRICS_TTL_SECONDS).toBe(90 * 24 * 60 * 60);
    expect(talkMetricsValidator.$jsonSchema.additionalProperties).toBe(false);
    expect(talkMetricsValidator.$jsonSchema.required).toEqual(["sessionId", "turnCount", "createdAt"]);
    expect(talkMetricsValidator.$jsonSchema.properties.transportCounts.additionalProperties).toBe(false);
  });

  it("skips persistence gracefully when MongoDB is unconfigured, while still rejecting forbidden fields", async () => {
    expect(isMongoConfigured()).toBe(false);

    const res = await recordTalkMetrics(validTalkMetrics());
    expect(res).toEqual({ persisted: false, reason: "unconfigured" });

    // Even when MongoDB is unconfigured, forbidden content fields must be rejected immediately.
    await expect(
      recordTalkMetrics({ ...validTalkMetrics(), transcript: "SECRET" } as unknown as TalkMetricsInput),
    ).rejects.toThrow();
  });

  it("reports configured when either MONGODB_APP_URI or MONGODB_URI is set", () => {
    process.env.MONGODB_URI = "mongodb://localhost:27017/test";
    expect(isMongoConfigured()).toBe(true);
    delete process.env.MONGODB_URI;
    process.env.MONGODB_APP_URI = "mongodb://localhost:27017/test";
    expect(isMongoConfigured()).toBe(true);
  });
});
