import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryKeyStateStore } from "@posthumous/voice";

/**
 * Named mocks for this file:
 * - the database is a mock actor transaction recording `speech_usage` inserts.
 * - `loadSession` and `getTalkGate` are mocked so each gate refusal can be verified directly.
 * - ElevenLabs HTTP calls use an injected mock `fetchImpl` (or named `issueToken` double) via `configureTalkTranscribeForTests`.
 */
const SESSION = "00000000-0000-4000-8000-0000000000e1";
const SUBJECT = "00000000-0000-4000-8000-0000000000e2";
const WS = "00000000-0000-4000-8000-0000000000e3";
const VIEWER = "00000000-0000-4000-8000-0000000000e4";
const SNAP = "00000000-0000-4000-8000-0000000000e5";

const fakeDb: { inserted: { table: string; values: Record<string, unknown> }[] } = {
  inserted: [],
};
const gate: { state: "open" | "closed" | "unpublished" } = { state: "open" };

vi.mock("@posthumous/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/db")>();
  const tx = {
    insertInto: (table: string) => ({
      values: (values: Record<string, unknown>) => ({
        execute: async () => {
          fakeDb.inserted.push({ table, values });
          return [];
        },
      }),
    }),
  };
  return {
    ...actual,
    withActor: async (_actor: unknown, fn: (t: unknown) => unknown) => fn(tx),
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

const {
  TALK_TRANSCRIBE_MODEL,
  TALK_TRANSCRIBE_TOKEN_TTL_S,
  configureTalkTranscribeForTests,
  issueTalkTranscribeToken,
} = await import("../../src/talk-transcribe");

const actor = { accountId: VIEWER, traceId: "trace-scribe-1" };
const FIXED_NOW = Date.parse("2026-12-05T10:00:00.000Z");

beforeEach(() => {
  fakeDb.inserted = [];
  gate.state = "open";
  configureTalkTranscribeForTests(null);
});

afterEach(() => {
  vi.unstubAllEnvs();
  configureTalkTranscribeForTests(null);
});

describe("issueTalkTranscribeToken: talk gate enforcement", () => {
  it("refuses a closed talk without issuing a token or recording usage", async () => {
    gate.state = "closed";
    const mockIssueToken = vi.fn(async () => ({ token: "single_use_tok_1234567890" }));
    configureTalkTranscribeForTests({ issueToken: mockIssueToken, now: () => FIXED_NOW });

    await expect(issueTalkTranscribeToken(actor, SESSION)).rejects.toMatchObject({
      code: "forbidden",
      message: "talk_closed",
    });
    expect(mockIssueToken).not.toHaveBeenCalled();
    expect(fakeDb.inserted).toHaveLength(0);
  });

  it("refuses an unpublished memorial without issuing a token or recording usage", async () => {
    gate.state = "unpublished";
    const mockIssueToken = vi.fn(async () => ({ token: "single_use_tok_1234567890" }));
    configureTalkTranscribeForTests({ issueToken: mockIssueToken, now: () => FIXED_NOW });

    await expect(issueTalkTranscribeToken(actor, SESSION)).rejects.toMatchObject({
      code: "forbidden",
      message: "talk_unpublished",
    });
    expect(mockIssueToken).not.toHaveBeenCalled();
    expect(fakeDb.inserted).toHaveLength(0);
  });
});

describe("issueTalkTranscribeToken: scoped single-use token and metadata usage", () => {
  it("calls ElevenLabs realtime token endpoint via key pool, never exposes the API key, and records stt_realtime usage", async () => {
    const serverSecret = "sk_live_elevenlabs_secret_never_leak_999";
    const singleUseToken = "sut_scribe_v2_scoped_token_abcdef123456";
    const fetchCalls: { url: string; method: string; apiKey: string | null }[] = [];

    const mockFetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const headers = new Headers(init?.headers);
      fetchCalls.push({ url, method: init?.method ?? "GET", apiKey: headers.get("xi-api-key") });
      return new Response(JSON.stringify({ token: singleUseToken }), {
        status: 200,
        headers: { "content-type": "application/json", "x-request-id": "req_eleven_01" },
      });
    };

    configureTalkTranscribeForTests({
      state: new MemoryKeyStateStore(),
      env: { ELEVENLABS_API_KEY_1: serverSecret },
      fetchImpl: mockFetch,
      now: () => FIXED_NOW,
    });

    const result = await issueTalkTranscribeToken(actor, SESSION);

    expect(result).toEqual({
      token: singleUseToken,
      expiresAt: new Date(FIXED_NOW + TALK_TRANSCRIBE_TOKEN_TTL_S * 1000).toISOString(),
      model: TALK_TRANSCRIBE_MODEL,
    });
    expect(JSON.stringify(result)).not.toContain(serverSecret);
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0]).toMatchObject({
      method: "POST",
      apiKey: serverSecret,
    });
    expect(fetchCalls[0]!.url).toContain(`/v1/single-use-token/realtime_scribe?max_session_duration_seconds=${TALK_TRANSCRIBE_TOKEN_TTL_S}`);

    const usageRows = fakeDb.inserted.filter((row) => row.table === "speech_usage");
    expect(usageRows).toHaveLength(1);
    expect(usageRows[0]!.values).toMatchObject({
      workspace_id: WS,
      account_id: VIEWER,
      provider: "elevenlabs",
      feature: "stt_realtime",
      units: "1",
      unit_kind: "requests",
      status: "OK",
      request_id: "req_eleven_01",
    });
    expect(JSON.stringify(usageRows[0]!.values)).not.toContain(serverSecret);
    expect(JSON.stringify(usageRows[0]!.values)).not.toContain(singleUseToken);
  });

  it("supports a named test double via configureTalkTranscribeForTests and records stt_realtime usage", async () => {
    const mockIssueToken = vi.fn(async (maxSecs: number) => ({
      token: `mock_scribe_token_${maxSecs}_0123456789`,
      keyFp: "mockfp01",
      requestId: "req_mock_01",
    }));
    configureTalkTranscribeForTests({ issueToken: mockIssueToken, now: () => FIXED_NOW });

    const result = await issueTalkTranscribeToken(actor, SESSION);

    expect(mockIssueToken).toHaveBeenCalledWith(TALK_TRANSCRIBE_TOKEN_TTL_S);
    expect(result).toEqual({
      token: `mock_scribe_token_${TALK_TRANSCRIBE_TOKEN_TTL_S}_0123456789`,
      expiresAt: new Date(FIXED_NOW + TALK_TRANSCRIBE_TOKEN_TTL_S * 1000).toISOString(),
      model: "scribe_v2_realtime",
    });

    const usageRows = fakeDb.inserted.filter((row) => row.table === "speech_usage");
    expect(usageRows).toHaveLength(1);
    expect(usageRows[0]!.values).toMatchObject({
      workspace_id: WS,
      account_id: VIEWER,
      provider: "elevenlabs",
      key_fp: "mockfp01",
      feature: "stt_realtime",
      units: "1",
      unit_kind: "requests",
      status: "OK",
      request_id: "req_mock_01",
    });
  });

  it("returns transcript_unavailable when no ElevenLabs keys are configured", async () => {
    configureTalkTranscribeForTests({
      state: new MemoryKeyStateStore(),
      env: {},
      now: () => FIXED_NOW,
    });

    await expect(issueTalkTranscribeToken(actor, SESSION)).rejects.toMatchObject({
      code: "conflict",
      message: "transcript_unavailable",
    });
  });

  it("rejects test runtime injection outside Vitest or in production (Invariant 8)", () => {
    vi.stubEnv("VITEST", "");
    expect(() =>
      configureTalkTranscribeForTests({ issueToken: async () => ({ token: "mock_token_1234567890" }) }),
    ).toThrow(/rejected/i);

    vi.stubEnv("VITEST", "true");
    vi.stubEnv("NODE_ENV", "production");
    expect(() =>
      configureTalkTranscribeForTests({ issueToken: async () => ({ token: "mock_token_1234567890" }) }),
    ).toThrow(/rejected/i);
  });
});
