import { withActor } from "@posthumous/db";
import { redisKeyNamespace } from "@posthumous/store-scope";
import {
  RedisKeyStateStore,
  VoiceError,
  createTranscriber,
  type FetchLike,
  type KeyStateStore,
  type UsageEvent,
  type VoiceDeps,
} from "@posthumous/voice";
import { ServiceError } from "./errors";
import { getTalkGate, loadSession } from "./talk";
import type { ServiceActor } from "./types";

export const TALK_TRANSCRIBE_MODEL = "scribe_v2_realtime" as const;

/** Lifetime of a single-use Scribe realtime token, in seconds. */
export const TALK_TRANSCRIBE_TOKEN_TTL_S = 300;

export type TalkTranscribeToken = {
  token: string;
  /** ISO-8601 UTC timestamp at which the single-use token expires. */
  expiresAt: string;
  model: typeof TALK_TRANSCRIBE_MODEL;
};

/** Named test double signature for single-use realtime token issuance. */
export type TalkTranscribeTokenIssuer = (
  maxSessionSeconds: number,
) => Promise<{ token: string; keyFp?: string; requestId?: string | null }>;

export type TalkTranscribeTestRuntime = {
  /** Named mock token issuer. Rejected outside Vitest (Invariant 8). */
  issueToken?: TalkTranscribeTokenIssuer;
  /** Named mock key-state store for testing the real ElevenLabs pool path. */
  state?: KeyStateStore;
  /** Named environment overrides for testing key selection. */
  env?: Record<string, string | undefined>;
  /** Named mock fetch for testing ElevenLabs HTTP calls without network traffic. */
  fetchImpl?: FetchLike;
  /** Deterministic clock for tests. */
  now?: () => number;
};

let testRuntime: TalkTranscribeTestRuntime = {};
let sharedKeys: KeyStateStore | null = null;

function isTestEnv(): boolean {
  return Boolean(process.env.VITEST) && process.env.NODE_ENV !== "production";
}

function hasTestOverrides(): boolean {
  return Boolean(
    testRuntime.issueToken ||
      testRuntime.state ||
      testRuntime.env ||
      testRuntime.fetchImpl ||
      testRuntime.now,
  );
}

function rejectMock(): void {
  if (!isTestEnv() && hasTestOverrides()) {
    throw new Error("mock adapters are rejected");
  }
}

/**
 * Injects named test doubles for realtime transcription token issuance.
 * Guarded by `process.env.VITEST` so production code rejects mock adapters (Invariant 8).
 */
export function configureTalkTranscribeForTests(next: TalkTranscribeTestRuntime | null): void {
  if (!isTestEnv()) {
    throw new Error("mock adapters are rejected outside tests");
  }
  testRuntime = next ?? {};
}

function keyStateStore(): KeyStateStore {
  if (testRuntime.state) return testRuntime.state;
  sharedKeys ??= new RedisKeyStateStore(redisKeyNamespace());
  return sharedKeys;
}

/** Records a metadata-only `speech_usage` row under the caller's RLS context (zero audio or transcripts). */
async function recordTranscribeUsage(
  actor: ServiceActor,
  workspaceId: string,
  event: UsageEvent,
): Promise<void> {
  await withActor(actor, (tx) =>
    tx
      .insertInto("speech_usage")
      .values({
        workspace_id: workspaceId,
        account_id: actor.accountId,
        provider: event.provider,
        key_fp: event.keyFp,
        feature: event.feature,
        units: String(event.units),
        unit_kind: event.unitKind,
        status: event.status,
        request_id: event.requestId ?? null,
      })
      .execute(),
  ).catch(() => undefined);
}

/**
 * Issues a single-use ElevenLabs Scribe v2 Realtime token for an open talk session.
 *
 * Authorisation runs under `withActor` (RLS) via `loadSession` and `getTalkGate`.
 * The ElevenLabs API key stays strictly on the server; only the scoped single-use
 * token is returned to the browser. Usage is logged as metadata only (`stt_realtime`).
 */
export async function issueTalkTranscribeToken(
  actor: ServiceActor,
  sessionId: string,
): Promise<TalkTranscribeToken> {
  const session = await loadSession(actor, sessionId);
  const gate = await getTalkGate(actor, { subjectId: session.subject_id });
  if (gate.state === "unpublished") throw new ServiceError("forbidden", "talk_unpublished");
  if (gate.state !== "open") throw new ServiceError("forbidden", "talk_closed");

  rejectMock();
  const nowMs = (testRuntime.now ?? Date.now)();
  const expiresAt = new Date(nowMs + TALK_TRANSCRIBE_TOKEN_TTL_S * 1000).toISOString();

  if (testRuntime.issueToken) {
    let issued: { token: string; keyFp?: string; requestId?: string | null };
    try {
      issued = await testRuntime.issueToken(TALK_TRANSCRIBE_TOKEN_TTL_S);
    } catch (err) {
      if (err instanceof ServiceError) throw err;
      throw new ServiceError("conflict", "transcript_unavailable");
    }
    if (!issued.token || issued.token.length < 16) {
      throw new ServiceError("conflict", "transcript_unavailable");
    }
    await recordTranscribeUsage(actor, session.workspace_id, {
      provider: "elevenlabs",
      keyFp: issued.keyFp ?? "mock",
      feature: "stt_realtime",
      units: 1,
      unitKind: "requests",
      status: "OK",
      requestId: issued.requestId ?? null,
    });
    return { token: issued.token, expiresAt, model: TALK_TRANSCRIBE_MODEL };
  }

  const deps: VoiceDeps = {
    state: keyStateStore(),
    usage: {
      record: (event) => recordTranscribeUsage(actor, session.workspace_id, event),
    },
    env: testRuntime.env ?? process.env,
    fetchImpl: testRuntime.fetchImpl,
    now: testRuntime.now,
  };

  try {
    const { token } = await createTranscriber(deps).realtimeToken(TALK_TRANSCRIBE_TOKEN_TTL_S);
    return { token, expiresAt, model: TALK_TRANSCRIBE_MODEL };
  } catch (err) {
    if (err instanceof ServiceError) throw err;
    if (err instanceof VoiceError && err.code === "rate_limited") {
      throw new ServiceError("rate_limited", "rate_limited");
    }
    throw new ServiceError("conflict", "transcript_unavailable");
  }
}
