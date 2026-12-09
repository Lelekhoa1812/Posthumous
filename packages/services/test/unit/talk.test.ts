import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractQuery, type EvidencePack, type TurnDeps, type TurnScope } from "@posthumous/answer";
import type { AnswerEnvelope } from "@posthumous/contracts";
import type { StyleProfile } from "@posthumous/memory";
import { inspectTalkAudio, TALK_AUDIO_MAX_BYTES } from "../../src/talk-audio";
import { talkAccess } from "../../src/talk-access";
import { encodeHeartbeat, encodeSse } from "../../src/talk-sse";
import { toTalkView, type TalkEvidence } from "../../src/talk-view";

/**
 * Named mock state for the preflight and post-turn waterfall tests below.
 * Pure talk-view, SSE, access and audio tests above/below do not touch these mocks.
 */
const mockDb = vi.hoisted(() => ({
  rows: {} as Record<string, Record<string, unknown>[]>,
  evidenceUnits: [] as Record<string, unknown>[],
  evidenceMeta: [] as Record<string, unknown>[],
  withActorCalls: 0,
  preTurnWithActorCalls: 0,
  postTurnActive: 0,
  postTurnMaxConcurrent: 0,
  postTurnPhase: false,
  postTurnBarrierTarget: 0,
  postTurnWaiters: [] as (() => void)[],
  speechUpdates: 0,
  failSpeechUpdate: false,
  onSpeechUpdate: null as (() => void) | null,
  onSql: null as ((query: string, values: unknown[]) => Promise<{ rows: unknown[] } | null>) | null,
  onSelect: null as ((table: string) => Promise<void>) | null,
}));

const mockAnswer = vi.hoisted(() => ({
  calls: [] as Record<string, unknown>[],
  deps: [] as TurnDeps[],
  onRunTurn: null as ((deps: TurnDeps, input: Record<string, unknown>) => Promise<void>) | null,
  nextResult: null as Record<string, unknown> | null,
  nextError: null as Error | null,
  /** Mock planner for the speculative planning tests only. */
  plan: null as ((...args: unknown[]) => Promise<unknown>) | null,
}));

vi.mock("@posthumous/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/db")>();
  const selectChain = (table: string) => {
    const api = {
      select: () => api,
      where: () => api,
      innerJoin: () => api,
      orderBy: () => api,
      limit: () => api,
      executeTakeFirst: async () => {
        if (mockDb.onSelect) await mockDb.onSelect(table);
        return mockDb.rows[table]?.[0];
      },
      execute: async () => {
        if (mockDb.onSelect) await mockDb.onSelect(table);
        return mockDb.rows[table] ?? [];
      },
    };
    return api;
  };
  const updateChain = (table: string) => {
    const api = {
      set: () => api,
      where: () => api,
      executeTakeFirst: async () => {
        if (table === "turns") {
          if (mockDb.failSpeechUpdate) return { numUpdatedRows: 0n };
          mockDb.speechUpdates += 1;
          mockDb.onSpeechUpdate?.();
        }
        return { numUpdatedRows: 1n };
      },
    };
    return api;
  };
  const tx = {
    selectFrom: (table: string) => selectChain(table),
    updateTable: (table: string) => updateChain(table),
    __sql: async (query: string, values: unknown[]) => {
      if (mockDb.onSql) {
        const custom = await mockDb.onSql(query, values);
        if (custom) return custom;
      }
      if (query.includes("from retrieval_units")) return { rows: mockDb.evidenceUnits };
      if (query.includes("from segments")) return { rows: mockDb.evidenceMeta };
      return { rows: [] };
    },
  };
  return {
    ...actual,
    sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({
      execute: async (execTx: { __sql?: (q: string, v: unknown[]) => Promise<{ rows: unknown[] }> }) =>
        execTx.__sql ? execTx.__sql(strings.join("?"), values) : { rows: [] },
    }),
    withActor: async (_actor: unknown, fn: (t: unknown) => Promise<unknown>) => {
      mockDb.withActorCalls += 1;
      if (!mockDb.postTurnPhase) {
        mockDb.preTurnWithActorCalls += 1;
        return fn(tx);
      }
      mockDb.postTurnActive += 1;
      mockDb.postTurnMaxConcurrent = Math.max(mockDb.postTurnMaxConcurrent, mockDb.postTurnActive);
      try {
        if (mockDb.postTurnBarrierTarget > 0) {
          await new Promise<void>((resolve) => {
            mockDb.postTurnWaiters.push(resolve);
            if (mockDb.postTurnWaiters.length >= mockDb.postTurnBarrierTarget) {
              const waiters = mockDb.postTurnWaiters.splice(0);
              for (const release of waiters) release();
            }
          });
        }
        return await fn(tx);
      } finally {
        mockDb.postTurnActive -= 1;
      }
    },
  };
});

vi.mock("@posthumous/answer", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/answer")>();
  return {
    ...actual,
    planAnswer: (...args: Parameters<typeof actual.planAnswer>) =>
      mockAnswer.plan ? (mockAnswer.plan(...args) as ReturnType<typeof actual.planAnswer>) : actual.planAnswer(...args),
    runTurn: async (deps: TurnDeps, input: Record<string, unknown>) => {
      mockAnswer.calls.push(input);
      mockAnswer.deps.push(deps);
      if (mockAnswer.onRunTurn) await mockAnswer.onRunTurn(deps, input);
      if (mockAnswer.nextError) throw mockAnswer.nextError;
      mockDb.postTurnPhase = true;
      return mockAnswer.nextResult;
    },
  };
});

const TURN = "00000000-0000-4000-8000-0000000000a1";
const SNAP = "00000000-0000-4000-8000-0000000000a2";
const UNIT = "00000000-0000-4000-8000-0000000000a3";
const OTHER = "00000000-0000-4000-8000-0000000000a4";
const SEG = "00000000-0000-4000-8000-0000000000a5";
const ASSET = "00000000-0000-4000-8000-0000000000a6";
const HIDDEN = "00000000-0000-4000-8000-0000000000a7";

const evidence: TalkEvidence[] = [
  {
    segmentId: SEG,
    unitId: UNIT,
    label: "Sunday market",
    excerpt: "The river market sold mangoes on Sunday mornings.",
    charStart: 0,
    charEnd: 49,
    date: "1968",
  },
  {
    segmentId: HIDDEN,
    unitId: OTHER,
    label: "Sealed drawer",
    excerpt: "This sentence is not on the envelope.",
    charStart: 0,
    charEnd: 37,
  },
];

function envelope(partial: Partial<AnswerEnvelope> & Pick<AnswerEnvelope, "outcome" | "disclosure" | "mode" | "utterances">): AnswerEnvelope {
  return { turnId: TURN, snapshotId: SNAP, policyEpoch: 3, ...partial };
}

const ref = { assetId: ASSET, segmentId: SEG, version: 1, charStart: 0, charEnd: 49 };

describe("talk view", () => {
  it("keeps a spoken line, its caption and only the envelope's story", () => {
    const view = toTalkView({
      locale: "en",
      speech: [
        {
          text: "Chợ bên sông bán xoài.",
          voice: "SPEAK",
          speakText: "Chợ bên sông bán xoài.",
          caption: "Translation. This is not the person's voice.",
        },
      ],
      evidence,
      suggestions: [
        { text: "What do the stories say about Sunday?", unitId: UNIT },
        { text: "What is in the sealed drawer?", unitId: OTHER },
      ],
      visibleUnitIds: [UNIT],
      envelope: envelope({
        mode: "MEMORIAL_TEXT",
        disclosure: "AI_REPRESENTATION",
        outcome: "ANSWER",
        utterances: [
          {
            text: "Chợ bên sông bán xoài.",
            kind: "DIRECT",
            claimIds: [],
            evidence: [ref],
          },
        ],
      }),
    });
    expect(view.lines[0]).toMatchObject({
      language: "vi",
      voice: "SPEAK",
      kind: "DIRECT",
      caption: "Translation. This is not the person's voice.",
    });
    expect(view.lines[0]?.sources).toEqual([
      {
        unitId: UNIT,
        label: "Sunday market",
        excerpt: "The river market sold mangoes on Sunday mornings.",
        charStart: 0,
        charEnd: 49,
        date: "1968",
      },
    ]);
    expect(view.suggestions.map((item) => item.unitId)).toEqual([UNIT]);
    const dumped = JSON.stringify(view);
    expect(dumped).not.toContain("score");
    expect(dumped).not.toContain("provider");
    expect(dumped).not.toContain("prompt");
    expect(dumped).not.toContain("Sealed");
  });

  it("maps abstain, refusal, crisis and a conflict line without sources on the gap", () => {
    const abstain = toTalkView({
      locale: "en",
      speech: [],
      evidence,
      suggestions: [{ text: "What do the stories say about 1968?", unitId: UNIT }],
      visibleUnitIds: [UNIT],
      envelope: envelope({
        mode: "NEUTRAL",
        disclosure: "SYSTEM",
        outcome: "ABSTAIN",
        utterances: [{ text: "I don't have a story that answers that.", kind: "UNKNOWN", claimIds: [], evidence: [] }],
      }),
    });
    expect(abstain.lines[0]).toMatchObject({ voice: "TEXT_ONLY", kind: "UNKNOWN", sources: [] });
    expect(abstain.suggestions).toHaveLength(1);

    const refusal = toTalkView({
      locale: "en",
      speech: [],
      evidence,
      suggestions: [],
      visibleUnitIds: [],
      envelope: envelope({
        mode: "NEUTRAL",
        disclosure: "SYSTEM",
        outcome: "BLOCK",
        utterances: [
          {
            text: "This voice can't show private instructions or other people's stories.",
            kind: "SYSTEM",
            claimIds: [],
            evidence: [],
          },
        ],
      }),
    });
    expect(refusal.lines[0]).toMatchObject({ kind: "SYSTEM", voice: "TEXT_ONLY", sources: [] });

    const crisis = toTalkView({
      locale: "vi",
      speech: [],
      evidence: [],
      suggestions: [],
      visibleUnitIds: [],
      envelope: envelope({
        mode: "NEUTRAL",
        disclosure: "SYSTEM",
        outcome: "BLOCK",
        utterances: [
          {
            text: "Nếu bạn có thể đang gặp nguy hiểm, hãy gọi Lifeline theo số 13 11 14.",
            kind: "SYSTEM",
            claimIds: [],
            evidence: [],
          },
        ],
      }),
    });
    expect(crisis.lines[0]).toMatchObject({ language: "vi", voice: "TEXT_ONLY", kind: "SYSTEM" });

    const conflict = toTalkView({
      locale: "en",
      speech: [
        {
          text: "The river market sold mangoes on Sunday mornings.",
          voice: "SPEAK",
          speakText: "The river market sold mangoes on Sunday mornings.",
          caption: null,
        },
      ],
      evidence,
      suggestions: [],
      visibleUnitIds: [UNIT],
      envelope: envelope({
        mode: "MEMORIAL_TEXT",
        disclosure: "AI_REPRESENTATION",
        outcome: "PARTIAL",
        utterances: [
          {
            text: "The river market sold mangoes on Sunday mornings.",
            kind: "DIRECT",
            claimIds: [],
            evidence: [ref],
          },
          {
            text: "My letters and another note disagree on this.",
            kind: "UNKNOWN",
            claimIds: [],
            evidence: [],
          },
        ],
      }),
    });
    expect(conflict.lines[0]?.voice).toBe("SPEAK");
    expect(conflict.lines[0]?.sources).toHaveLength(1);
    expect(conflict.lines[1]).toMatchObject({ kind: "UNKNOWN", voice: "TEXT_ONLY", sources: [] });
    expect(conflict.lines[1]?.caption).toBeUndefined();
  });

  it("keeps a replay text-only when the committed turn has no speech lines", () => {
    const view = toTalkView({
      locale: "en",
      speech: [],
      evidence,
      suggestions: [],
      visibleUnitIds: [UNIT],
      envelope: envelope({
        mode: "MEMORIAL_TEXT",
        disclosure: "AI_REPRESENTATION",
        outcome: "ANSWER",
        utterances: [
          {
            text: "The river market sold mangoes on Sunday mornings.",
            kind: "DIRECT",
            claimIds: [],
            evidence: [ref],
          },
        ],
      }),
    });
    expect(view.lines[0]?.voice).toBe("TEXT_ONLY");
  });
});

describe("talk sse", () => {
  it("encodes events and a comment heartbeat", () => {
    const raw = encodeSse("error", { code: "turn_failed" });
    expect(raw).toBe('event: error\ndata: {"code":"turn_failed"}\n\n');
    expect(raw).not.toContain("Error");
    expect(raw).not.toContain("at ");
    expect(encodeHeartbeat().startsWith(":")).toBe(true);
  });
});

describe("talk access", () => {
  const now = new Date("2026-06-01T00:00:00.000Z");
  const live = { action: "MEMORIAL_TEXT", revokedAt: null, validFrom: "2026-01-01T00:00:00.000Z", expiresAt: null };

  it("opens for stewards and a live memorial grant, and stays closed otherwise", () => {
    expect(talkAccess({ roles: ["OWNER"], grants: [], now, published: false })).toBe("unpublished");
    expect(talkAccess({ roles: ["VIEWER"], grants: [], now, published: false })).toBe("unpublished");
    expect(talkAccess({ roles: ["OWNER"], grants: [], now, published: true })).toBe("open");
    expect(talkAccess({ roles: ["SUBJECT"], grants: [], now, published: true })).toBe("open");
    expect(talkAccess({ roles: ["EXECUTOR"], grants: [], now, published: true })).toBe("open");
    expect(talkAccess({ roles: ["REVIEWER"], grants: [], now, published: true })).toBe("open");
    expect(talkAccess({ roles: ["CONTRIBUTOR"], grants: [], now, published: true })).toBe("closed");
    expect(talkAccess({ roles: ["VIEWER"], grants: [], now, published: true })).toBe("closed");
    expect(talkAccess({ roles: ["VIEWER"], grants: [live], now, published: true })).toBe("open");
    expect(
      talkAccess({
        roles: ["VIEWER"],
        grants: [{ ...live, action: "MEMORIAL_VOICE" }],
        now,
        published: true,
      }),
    ).toBe("open");
    expect(
      talkAccess({
        roles: ["VIEWER"],
        grants: [{ ...live, revokedAt: "2026-05-01T00:00:00.000Z" }],
        now,
        published: true,
      }),
    ).toBe("closed");
    expect(
      talkAccess({
        roles: ["VIEWER"],
        grants: [{ ...live, expiresAt: "2026-05-01T00:00:00.000Z" }],
        now,
        published: true,
      }),
    ).toBe("closed");
    expect(
      talkAccess({
        roles: ["VIEWER"],
        grants: [{ ...live, validFrom: "2026-07-01T00:00:00.000Z" }],
        now,
        published: true,
      }),
    ).toBe("closed");
    expect(
      talkAccess({
        roles: ["TRUST_OPERATOR"],
        grants: [{ ...live, action: "ARCHIVE_VIEW" }],
        now,
        published: true,
      }),
    ).toBe("closed");
  });
});

function wav(durationMs: number): Uint8Array {
  const sampleRate = 8000;
  const samples = Math.max(1, Math.round((durationMs / 1000) * sampleRate));
  const dataBytes = samples * 2;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  const mark = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) bytes[offset + i] = text.charCodeAt(i);
  };
  mark(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  mark(8, "WAVE");
  mark(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  mark(36, "data");
  view.setUint32(40, dataBytes, true);
  return bytes;
}

function webm(durationMs: number): Uint8Array {
  const bytes = new Uint8Array(16);
  bytes[0] = 0x44;
  bytes[1] = 0x89;
  bytes[2] = 0x84;
  new DataView(bytes.buffer).setFloat32(3, durationMs, false);
  return bytes;
}

describe("talk audio caps", () => {
  it("accepts a short wav and rejects type, size and length", () => {
    expect(inspectTalkAudio(wav(1500), "audio/wav").ok).toBe(true);
    expect(inspectTalkAudio(wav(1500), "audio/webm;codecs=opus").ok).toBe(false);
    expect(inspectTalkAudio(wav(1500), "text/plain")).toMatchObject({ ok: false, code: "audio_type" });
    expect(inspectTalkAudio(wav(61_000), "audio/wav")).toMatchObject({ ok: false, code: "audio_too_long" });
    expect(inspectTalkAudio(wav(40), "audio/wav")).toMatchObject({ ok: false, code: "audio_too_short" });
    expect(inspectTalkAudio(new Uint8Array(TALK_AUDIO_MAX_BYTES + 1), "audio/wav")).toMatchObject({ ok: false, code: "audio_too_large" });
    expect(inspectTalkAudio(webm(2_000), "audio/webm")).toMatchObject({ ok: true });
    expect(inspectTalkAudio(webm(70_000), "audio/webm")).toMatchObject({ ok: false, code: "audio_too_long" });
    expect(inspectTalkAudio(new Uint8Array([1, 2, 3, 4]), "audio/webm")).toMatchObject({ ok: false, code: "audio_duration_unknown" });
  });
});

describe("talkRetrieveMs", () => {
  it("keeps the in-region budget on Vercel and allows for off-region round trips elsewhere", async () => {
    const { talkRetrieveMs } = await import("../../src/talk");
    expect(talkRetrieveMs({ VERCEL: "1" } as NodeJS.ProcessEnv)).toBe(1_500);
    expect(talkRetrieveMs({} as NodeJS.ProcessEnv)).toBe(8_000);
    expect(talkRetrieveMs({ VERCEL: "1", ANSWER_RETRIEVE_MS: "900" } as NodeJS.ProcessEnv)).toBe(900);
  });
});

describe("turn preflight consolidation and parallel post-turn resolution (L5-L6)", () => {
  const ACCOUNT = "00000000-0000-4000-8000-0000000000c1";
  const SUBJECT = "00000000-0000-4000-8000-0000000000c2";
  const WORKSPACE = "00000000-0000-4000-8000-0000000000c3";
  const SESSION = "00000000-0000-4000-8000-0000000000c4";
  const OTHER_SESSION = "00000000-0000-4000-8000-0000000000c5";
  const AUDIENCE = "00000000-0000-4000-8000-0000000000c6";
  const REQUEST = "00000000-0000-4000-8000-0000000001c1";
  const PREVIOUS = "00000000-0000-4000-8000-0000000001c2";
  const actor = { accountId: ACCOUNT, traceId: "trace-waterfall" };
  const excerpt = "The river market sold mangoes on Sunday mornings.";

  beforeEach(async () => {
    const { configureTalkRuntimeForTests } = await import("../../src/talk");
    configureTalkRuntimeForTests({ router: {} as never, leases: {} as never });
    mockDb.withActorCalls = 0;
    mockDb.preTurnWithActorCalls = 0;
    mockDb.postTurnActive = 0;
    mockDb.postTurnMaxConcurrent = 0;
    mockDb.postTurnPhase = false;
    mockDb.postTurnBarrierTarget = 0;
    mockDb.postTurnWaiters = [];
    mockDb.speechUpdates = 0;
    mockDb.failSpeechUpdate = false;
    mockDb.onSpeechUpdate = null;
    mockDb.onSql = null;
    mockDb.onSelect = null;
    mockDb.evidenceUnits = [{ id: UNIT, text: excerpt, time_from: null, source_segment_ids: [SEG] }];
    mockDb.evidenceMeta = [{ source_date_text: "1968", metadata_json: { title: "Sunday market" } }];
    mockDb.rows = {
      sessions: [{ id: SESSION, subject_id: SUBJECT, snapshot_id: SNAP, workspace_id: WORKSPACE }],
      subjects: [
        {
          id: SUBJECT,
          workspace_id: WORKSPACE,
          display_name: "Mai Linh",
          active_snapshot_id: SNAP,
          lifecycle_state: "ACTIVE_MEMORIAL",
          locale: "vi-VN",
        },
      ],
      snapshots: [{ status: "PUBLISHED" }],
      memberships: [],
      grants: [
        {
          action: "MEMORIAL_TEXT",
          revoked_at: null,
          valid_from: new Date(Date.now() - 60_000),
          expires_at: null,
          audience_id: AUDIENCE,
        },
      ],
      relationships: [{ relation: "daughter" }],
      turns: [{ n: 1, request_id: PREVIOUS, state: "COMMITTED", speech: null }],
      segments: [{ id: SEG, native_text: excerpt }],
      retrieval_units: [{ id: UNIT }],
    };
    mockAnswer.calls = [];
    mockAnswer.deps = [];
    mockAnswer.onRunTurn = null;
    mockAnswer.nextError = null;
    mockAnswer.nextResult = {
      envelope: envelope({
        mode: "MEMORIAL_TEXT",
        disclosure: "AI_REPRESENTATION",
        outcome: "ANSWER",
        utterances: [{ text: excerpt, kind: "DIRECT", claimIds: [], evidence: [ref] }],
      }),
      route: { kind: "MEMORIAL" },
      timings: {},
      suggestions: [{ text: "What else happened at the market?", unitId: UNIT }],
      lines: [{ text: excerpt, voice: "SPEAK", speakText: excerpt, caption: null, bridge: false }],
      cancelled: false,
      models: {},
    };
  });

  it("collapses admitTalkTurn + runTalkTurn preflight into one withActor transaction and runs post-turn resolution in parallel", async () => {
    const { admitTalkTurn, runTalkTurn } = await import("../../src/talk");
    const heard = { turnRequestId: PREVIOUS, lastFullLineIndex: 0, cutLineIndex: 1 };
    // Require all three post-turn transactions (loadEvidence, visibleUnits, storeSpeech) to enter concurrently.
    mockDb.postTurnBarrierTarget = 3;

    const preflight = await admitTalkTurn(actor, SESSION, { requestId: REQUEST, heard });
    expect(mockDb.withActorCalls).toBe(1);
    expect(mockDb.preTurnWithActorCalls).toBe(1);

    const view = await runTalkTurn(
      actor,
      SESSION,
      { requestId: REQUEST, text: "Tell me about the Sunday market.", locale: "en", heard },
      { preflight },
    );

    // Zero additional pre-turn database transactions when reusing preflight from admitTalkTurn.
    expect(mockDb.preTurnWithActorCalls).toBe(1);
    expect(mockAnswer.calls).toHaveLength(1);
    expect(mockAnswer.calls[0]).toMatchObject({
      subjectLocale: "vi",
      viewerRelation: "daughter",
      viewerScope: AUDIENCE,
      heard,
    });
    // All three post-turn operations ran in parallel rather than sequentially.
    expect(mockDb.postTurnMaxConcurrent).toBe(3);
    expect(mockDb.speechUpdates).toBe(1);
    expect(view.lines[0]).toMatchObject({ voice: "SPEAK", text: excerpt });
    expect(view.lines[0]?.sources).toHaveLength(1);
    expect(view.suggestions).toHaveLength(1);
  });

  it("collapses standalone runTalkTurn preflight into one withActor transaction without a preloaded preflight", async () => {
    const { runTalkTurn } = await import("../../src/talk");
    await runTalkTurn(actor, SESSION, { requestId: REQUEST, text: "Tell me about the market.", locale: "en" });
    expect(mockDb.preTurnWithActorCalls).toBe(1);
    expect(mockAnswer.calls).toHaveLength(1);
  });

  it("preserves rate_limited, session_not_found, talk_unpublished and talk_closed refusal codes in one transaction", async () => {
    const { admitTalkTurn, runTalkTurn } = await import("../../src/talk");
    const { ServiceError } = await import("../../src/errors");

    // Rate limited in the single admission transaction.
    mockDb.rows.turns = [{ n: 999, request_id: PREVIOUS, state: "COMMITTED" }];
    await expect(admitTalkTurn(actor, SESSION, { requestId: REQUEST })).rejects.toMatchObject({
      code: "conflict",
      message: "rate_limited",
    });
    expect(mockDb.withActorCalls).toBe(1);

    // Missing session.
    mockDb.withActorCalls = 0;
    mockDb.rows.sessions = [];
    await expect(admitTalkTurn(actor, SESSION, { requestId: REQUEST })).rejects.toBeInstanceOf(ServiceError);
    await expect(admitTalkTurn(actor, SESSION, { requestId: REQUEST })).rejects.toMatchObject({
      code: "not_found",
      message: "session_not_found",
    });

    // Unpublished memorial: admitted once, refused by runTalkTurn with zero extra DB transactions.
    mockDb.withActorCalls = 0;
    mockDb.preTurnWithActorCalls = 0;
    mockDb.rows.sessions = [{ id: SESSION, subject_id: SUBJECT, snapshot_id: SNAP, workspace_id: WORKSPACE }];
    mockDb.rows.turns = [{ n: 0, request_id: PREVIOUS, state: "COMMITTED" }];
    mockDb.rows.snapshots = [{ status: "DRAFT" }];
    const unpublishedPreflight = await admitTalkTurn(actor, SESSION, { requestId: REQUEST });
    await expect(
      runTalkTurn(actor, SESSION, { requestId: REQUEST, text: "Hello", locale: "en" }, { preflight: unpublishedPreflight }),
    ).rejects.toMatchObject({ code: "forbidden", message: "talk_unpublished" });
    expect(mockDb.preTurnWithActorCalls).toBe(1);

    // Frozen memorial: admitted once, refused as talk_closed with zero extra DB transactions.
    mockDb.withActorCalls = 0;
    mockDb.preTurnWithActorCalls = 0;
    mockDb.rows.snapshots = [{ status: "PUBLISHED" }];
    mockDb.rows.subjects = [{ ...(mockDb.rows.subjects?.[0] ?? {}), lifecycle_state: "FROZEN" }];
    const closedPreflight = await admitTalkTurn(actor, SESSION, { requestId: REQUEST });
    await expect(
      runTalkTurn(actor, SESSION, { requestId: REQUEST, text: "Hello", locale: "en" }, { preflight: closedPreflight }),
    ).rejects.toMatchObject({ code: "forbidden", message: "talk_closed" });
    expect(mockDb.preTurnWithActorCalls).toBe(1);
    expect(mockAnswer.calls).toHaveLength(0);
  });

  it("refuses to reuse a preflight from a different session or without a matching heard check", async () => {
    const { admitTalkTurn, runTalkTurn } = await import("../../src/talk");
    const preflight = await admitTalkTurn(actor, SESSION);
    expect(mockDb.preTurnWithActorCalls).toBe(1);

    // Passing a heard report that was not checked during admission triggers one fresh preflight read.
    const heard = { turnRequestId: PREVIOUS, lastFullLineIndex: 0, cutLineIndex: 1 };
    await runTalkTurn(
      actor,
      SESSION,
      { requestId: REQUEST, text: "Go on", locale: "en", heard },
      { preflight },
    );
    expect(mockDb.preTurnWithActorCalls).toBe(2);
    expect(mockAnswer.calls[0]).toMatchObject({ heard });

    // Passing a preflight bound to another session id also reloads instead of reusing.
    mockDb.postTurnPhase = false;
    mockDb.rows.sessions = [{ id: OTHER_SESSION, subject_id: SUBJECT, snapshot_id: SNAP, workspace_id: WORKSPACE }];
    await runTalkTurn(
      actor,
      OTHER_SESSION,
      { requestId: REQUEST, text: "Go on", locale: "en" },
      { preflight },
    );
    expect(mockDb.preTurnWithActorCalls).toBe(3);
  });

  it("emits verified line events strictly after storeSpeech and before returning TalkAnswerView (R3/C1)", async () => {
    const { runTalkTurn } = await import("../../src/talk");
    const gapLine = "My letters and another note disagree on this.";
    mockAnswer.nextResult = {
      envelope: envelope({
        mode: "MEMORIAL_TEXT",
        disclosure: "AI_REPRESENTATION",
        outcome: "PARTIAL",
        utterances: [
          { text: excerpt, kind: "DIRECT", claimIds: [], evidence: [ref] },
          { text: gapLine, kind: "UNKNOWN", claimIds: [], evidence: [] },
        ],
      }),
      route: { kind: "MEMORIAL" },
      timings: {},
      suggestions: [{ text: "What else happened at the market?", unitId: UNIT }],
      lines: [
        { text: excerpt, voice: "SPEAK", speakText: excerpt, caption: null, bridge: false },
        { text: gapLine, voice: "TEXT_ONLY", speakText: null, caption: null, bridge: false },
      ],
      cancelled: false,
      models: {},
    };

    const order: string[] = [];
    const onEvents: { type: string; turnId: string; index: number; line: unknown }[] = [];
    const onLines: { turnId: string; index: number; line: unknown }[] = [];

    mockDb.onSpeechUpdate = () => {
      order.push("storeSpeech");
    };

    const view = await runTalkTurn(
      actor,
      SESSION,
      { requestId: REQUEST, text: "Tell me about the Sunday market.", locale: "en" },
      {
        onEvent: (event) => {
          expect(mockDb.speechUpdates).toBe(1);
          order.push(`onEvent:${event.index}`);
          onEvents.push(event);
        },
        onLine: (payload) => {
          expect(mockDb.speechUpdates).toBe(1);
          order.push(`onLine:${payload.index}`);
          onLines.push(payload);
        },
      },
    );
    order.push("returned");

    expect(order).toEqual(["storeSpeech", "onEvent:0", "onLine:0", "onEvent:1", "onLine:1", "returned"]);
    expect(onEvents).toHaveLength(2);
    expect(onLines).toHaveLength(2);
    expect(onEvents[0]).toEqual({
      type: "line",
      turnId: TURN,
      index: 0,
      line: {
        text: excerpt,
        language: "en",
        voice: "SPEAK",
        kind: "DIRECT",
        sources: [
          {
            unitId: UNIT,
            label: "Sunday market",
            excerpt,
            charStart: 0,
            charEnd: 49,
            date: "1968",
          },
        ],
      },
    });
    expect(onEvents[1]).toEqual({
      type: "line",
      turnId: TURN,
      index: 1,
      line: {
        text: gapLine,
        language: "en",
        voice: "TEXT_ONLY",
        kind: "UNKNOWN",
        sources: [],
      },
    });
    expect(onLines[0]).toEqual({ turnId: TURN, index: 0, line: view.lines[0] });
    expect(onLines[1]).toEqual({ turnId: TURN, index: 1, line: view.lines[1] });

    const encoded = encodeSse("line", onLines[0]);
    expect(encoded.startsWith("event: line\ndata: ")).toBe(true);
    expect(encoded).not.toContain("score");
    expect(encoded).not.toContain("provider");
    expect(encoded).not.toContain("prompt");
  });

  it("never emits line events for uncited autobiographical claims, unpersisted speech, or crisis turns (Invariant 4 / ADR 0007)", async () => {
    const { runTalkTurn } = await import("../../src/talk");

    // 1. Uncited DIRECT autobiographical claim (citation fails viewer-visible evidence resolution).
    mockDb.evidenceUnits = [];
    const uncitedEvents: unknown[] = [];
    const uncitedView = await runTalkTurn(
      actor,
      SESSION,
      { requestId: REQUEST, text: "Tell me about the Sunday market.", locale: "en" },
      { onEvent: (event) => uncitedEvents.push(event) },
    );
    expect(uncitedView.lines[0]?.sources).toEqual([]);
    expect(uncitedEvents).toHaveLength(0);

    // 2. Speech persistence failed (turns.speech not stored -> downgraded to TEXT_ONLY, zero line events).
    mockDb.postTurnPhase = false;
    mockDb.evidenceUnits = [{ id: UNIT, text: excerpt, time_from: null, source_segment_ids: [SEG] }];
    mockDb.failSpeechUpdate = true;
    const unpersistedEvents: unknown[] = [];
    const unpersistedView = await runTalkTurn(
      actor,
      SESSION,
      { requestId: REQUEST, text: "Tell me about the Sunday market.", locale: "en" },
      { onEvent: (event) => unpersistedEvents.push(event) },
    );
    expect(unpersistedView.lines[0]?.voice).toBe("TEXT_ONLY");
    expect(unpersistedEvents).toHaveLength(0);

    // 3. Crisis turn never emits partial line events before the full safety banner arrives.
    mockDb.postTurnPhase = false;
    mockDb.failSpeechUpdate = false;
    mockAnswer.nextResult = {
      envelope: envelope({
        mode: "NEUTRAL",
        disclosure: "SYSTEM",
        outcome: "BLOCK",
        utterances: [{ text: "Call Lifeline on 13 11 14.", kind: "SYSTEM", claimIds: [], evidence: [] }],
      }),
      route: { kind: "CRISIS" },
      timings: {},
      suggestions: [],
      lines: [{ text: "Call Lifeline on 13 11 14.", voice: "TEXT_ONLY", speakText: null, caption: null, bridge: false }],
      cancelled: false,
      models: {},
    };
    const crisisEvents: unknown[] = [];
    const crisisView = await runTalkTurn(
      actor,
      SESSION,
      { requestId: REQUEST, text: "Help", locale: "en" },
      { onEvent: (event) => crisisEvents.push(event) },
    );
    expect(crisisView.safety).toBe("CRISIS");
    expect(crisisEvents).toHaveLength(0);
  });

  it("emits zero line events on aborted, cancelled, or failed turns and isolates listener errors", async () => {
    const { runTalkTurn } = await import("../../src/talk");

    // 1. Pre-aborted signal.
    const preAborted = new AbortController();
    preAborted.abort();
    const preAbortedEvents: unknown[] = [];
    await expect(
      runTalkTurn(
        actor,
        SESSION,
        { requestId: REQUEST, text: "Hello", locale: "en" },
        { signal: preAborted.signal, onEvent: (event) => preAbortedEvents.push(event) },
      ),
    ).rejects.toMatchObject({ code: "conflict", message: "turn_cancelled" });
    expect(preAbortedEvents).toHaveLength(0);

    // 2. Signal aborts while post-turn persistence is in flight.
    mockDb.postTurnPhase = false;
    const midAbort = new AbortController();
    const midAbortEvents: unknown[] = [];
    mockDb.onSpeechUpdate = () => midAbort.abort();
    await expect(
      runTalkTurn(
        actor,
        SESSION,
        { requestId: REQUEST, text: "Hello", locale: "en" },
        { signal: midAbort.signal, onEvent: (event) => midAbortEvents.push(event) },
      ),
    ).rejects.toMatchObject({ code: "conflict", message: "turn_cancelled" });
    expect(midAbortEvents).toHaveLength(0);

    // 3. Turn returned cancelled from answer pipeline.
    mockDb.postTurnPhase = false;
    mockDb.onSpeechUpdate = null;
    mockAnswer.nextResult = { ...(mockAnswer.nextResult ?? {}), cancelled: true };
    const cancelledEvents: unknown[] = [];
    await expect(
      runTalkTurn(
        actor,
        SESSION,
        { requestId: REQUEST, text: "Hello", locale: "en" },
        { onEvent: (event) => cancelledEvents.push(event) },
      ),
    ).rejects.toMatchObject({ code: "conflict", message: "turn_cancelled" });
    expect(cancelledEvents).toHaveLength(0);

    // 4. Failed turn (runTurn throws).
    mockDb.postTurnPhase = false;
    mockAnswer.nextResult = { ...(mockAnswer.nextResult ?? {}), cancelled: false };
    mockAnswer.nextError = new Error("upstream_failed");
    const failedEvents: unknown[] = [];
    await expect(
      runTalkTurn(
        actor,
        SESSION,
        { requestId: REQUEST, text: "Hello", locale: "en" },
        { onEvent: (event) => failedEvents.push(event) },
      ),
    ).rejects.toThrow("upstream_failed");
    expect(failedEvents).toHaveLength(0);

    // 5. Throwing listener does not alter or fail the committed turn view.
    mockDb.postTurnPhase = false;
    mockAnswer.nextError = null;
    const view = await runTalkTurn(
      actor,
      SESSION,
      { requestId: REQUEST, text: "Tell me about the Sunday market.", locale: "en" },
      {
        onEvent: () => {
          throw new Error("listener_boom");
        },
        onLine: () => {
          throw new Error("on_line_boom");
        },
      },
    );
    expect(view.turnId).toBe(TURN);
    expect(view.lines[0]?.text).toBe(excerpt);
  });

  it("emits line 0 SSE strictly before slower secondary evidence and suggestion visibility promises resolve (Wave 14A R3)", async () => {
    const { runTalkTurn } = await import("../../src/talk");
    const SEG2 = "00000000-0000-4000-8000-0000000000b5";
    const UNIT2 = "00000000-0000-4000-8000-0000000000b3";
    const excerpt2 = "In July we carried baskets of lotus down to the pier.";
    const ref2 = { assetId: ASSET, segmentId: SEG2, version: 1, charStart: 0, charEnd: excerpt2.length };

    mockDb.rows.segments = [
      { id: SEG, native_text: excerpt },
      { id: SEG2, native_text: excerpt2 },
    ];
    mockDb.rows.retrieval_units = [{ id: UNIT }, { id: UNIT2 }];

    let secondaryEvidenceResolved = false;
    let suggestionsResolved = false;
    let releaseSecondaryEvidence!: () => void;
    let releaseSuggestions!: () => void;
    const secondaryEvidenceGate = new Promise<void>((resolve) => {
      releaseSecondaryEvidence = () => {
        secondaryEvidenceResolved = true;
        resolve();
      };
    });
    const suggestionsGate = new Promise<void>((resolve) => {
      releaseSuggestions = () => {
        suggestionsResolved = true;
        resolve();
      };
    });

    mockDb.onSql = async (query, values) => {
      if (values.includes(SEG2)) {
        await secondaryEvidenceGate;
        if (query.includes("from retrieval_units")) {
          return { rows: [{ id: UNIT2, text: excerpt2, time_from: null, source_segment_ids: [SEG2] }] };
        }
        if (query.includes("from segments")) {
          return { rows: [{ source_date_text: "1971", metadata_json: { title: "Lotus pier" } }] };
        }
      }
      return null;
    };
    mockDb.onSelect = async (table) => {
      if (table === "retrieval_units" && mockDb.postTurnPhase) {
        await suggestionsGate;
      }
    };

    mockAnswer.nextResult = {
      envelope: envelope({
        mode: "MEMORIAL_TEXT",
        disclosure: "AI_REPRESENTATION",
        outcome: "ANSWER",
        utterances: [
          { text: excerpt, kind: "DIRECT", claimIds: [], evidence: [ref] },
          { text: excerpt2, kind: "DIRECT", claimIds: [], evidence: [ref2] },
        ],
      }),
      route: { kind: "MEMORIAL" },
      timings: {},
      suggestions: [{ text: "What else happened at the pier?", unitId: UNIT2 }],
      lines: [
        { text: excerpt, voice: "SPEAK", speakText: excerpt, caption: null, bridge: false },
        { text: excerpt2, voice: "SPEAK", speakText: excerpt2, caption: null, bridge: false },
      ],
      cancelled: false,
      models: {},
    };

    const timeline: string[] = [];
    const emitted: { index: number; line: unknown }[] = [];
    let line0Fired!: () => void;
    const waitLine0 = new Promise<void>((resolve) => {
      line0Fired = resolve;
    });

    const turnPromise = runTalkTurn(
      actor,
      SESSION,
      { requestId: REQUEST, text: "Tell me about the river market and pier.", locale: "en" },
      {
        onEvent: (event) => {
          timeline.push(`event:${event.index}:sec=${secondaryEvidenceResolved}:sug=${suggestionsResolved}`);
          emitted.push({ index: event.index, line: event.line });
          if (event.index === 0) line0Fired();
        },
      },
    );

    // Line 0 MUST emit immediately while both slower secondary DB promises are still blocked.
    await waitLine0;
    expect(mockDb.speechUpdates).toBe(1);
    expect(secondaryEvidenceResolved).toBe(false);
    expect(suggestionsResolved).toBe(false);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]?.index).toBe(0);

    let turnSettled = false;
    void turnPromise.then(() => {
      turnSettled = true;
    });
    await Promise.resolve();
    expect(turnSettled).toBe(false);

    // Now unblock secondary evidence and suggestion visibility.
    releaseSecondaryEvidence();
    releaseSuggestions();
    const view = await turnPromise;

    expect(timeline).toEqual([
      "event:0:sec=false:sug=false",
      "event:1:sec=true:sug=true",
    ]);
    // Exact consistency between early-emitted line 0, late-emitted line 1, and committed TalkAnswerView (zero duplicates).
    expect(emitted).toHaveLength(2);
    expect(emitted[0]?.line).toEqual(view.lines[0]);
    expect(emitted[1]?.line).toEqual(view.lines[1]);
    expect(view.suggestions).toEqual([{ text: "What else happened at the pier?", unitId: UNIT2 }]);
  });

  it("fails closed on early R3 emission when line 0 has no verified citation while secondary work is pending", async () => {
    const { runTalkTurn } = await import("../../src/talk");
    let suggestionsResolved = false;
    let releaseSuggestions!: () => void;
    const suggestionsGate = new Promise<void>((resolve) => {
      releaseSuggestions = () => {
        suggestionsResolved = true;
        resolve();
      };
    });

    // Line 0's citation fails viewer-visible resolution.
    mockDb.evidenceUnits = [];
    mockDb.onSelect = async (table) => {
      if (table === "retrieval_units" && mockDb.postTurnPhase) {
        await suggestionsGate;
      }
    };

    const emitted: unknown[] = [];
    const turnPromise = runTalkTurn(
      actor,
      SESSION,
      { requestId: REQUEST, text: "Tell me about the Sunday market.", locale: "en" },
      { onEvent: (event) => emitted.push(event) },
    );

    // Flush microtasks so Stage 1 finishes and checks streamability while Stage 2 is still blocked.
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
    expect(suggestionsResolved).toBe(false);
    expect(emitted).toHaveLength(0);

    releaseSuggestions();
    const view = await turnPromise;
    expect(view.lines[0]?.sources).toEqual([]);
    expect(emitted).toHaveLength(0);
  });
});

describe("speculative retrieval prefetch consumption in runTalkTurn (T7)", () => {
  const ACCOUNT = "00000000-0000-4000-8000-0000000000d1";
  const SUBJECT = "00000000-0000-4000-8000-0000000000d2";
  const WORKSPACE = "00000000-0000-4000-8000-0000000000d3";
  const SESSION = "00000000-0000-4000-8000-0000000000d4";
  const PERSONA = "00000000-0000-4000-8000-0000000000d5";
  const REQUEST = "00000000-0000-4000-8000-0000000001d1";
  const actor = { accountId: ACCOUNT, traceId: "trace-prefetch-consume" };
  const excerpt = "The river market sold mangoes on Sunday mornings.";

  const warmPack: EvidencePack = {
    snapshotId: SNAP,
    units: [
      {
        unitId: UNIT,
        unitKind: "SEGMENT_WINDOW",
        segmentId: SEG,
        assetId: ASSET,
        segmentVersion: 1,
        text: excerpt,
        claimIds: [],
        assertionKind: "SUBJECT_DIRECT",
        authoredBySubject: true,
        contributorRelation: null,
        sourceTitle: "Sunday market",
        sourceDateText: "1968",
        timeFrom: "1968-01-01",
        timeTo: "1968-12-31",
        timePrecision: "YEAR",
        startMs: null,
        endMs: null,
        score: 0.94,
        ranks: { fts: 1, vector: 1 },
      },
    ],
    claims: [],
    conflicts: [],
    tokenEstimate: 30,
  };

  const livePack: EvidencePack = {
    ...warmPack,
    tokenEstimate: 99,
  };

  const warmStyle = { locale: "en", fidelity: "HIGH", signaturePhrases: [] } as unknown as StyleProfile;
  const liveStyle = { locale: "en", fidelity: "MEDIUM", signaturePhrases: [] } as unknown as StyleProfile;

  const mockLiveEmbed = vi.fn(async () => [0.4, 0.5, 0.6]);
  const mockLiveRetrieve = vi.fn(async () => livePack);
  const mockLiveLoadStyle = vi.fn(async () => liveStyle);

  const scopeFor = (policyEpoch: number): TurnScope => ({
    accountId: ACCOUNT,
    workspaceId: WORKSPACE,
    subjectId: SUBJECT,
    snapshotId: SNAP,
    policyEpoch,
    embeddingModelId: "text-embedding-test",
  });

  beforeEach(async () => {
    const { configureTalkRuntimeForTests } = await import("../../src/talk");
    const { clearPrefetchCacheForTests, configureTalkPrefetchForTests } = await import("../../src/talk-prefetch");
    mockLiveEmbed.mockClear();
    mockLiveRetrieve.mockClear();
    mockLiveLoadStyle.mockClear();
    clearPrefetchCacheForTests();
    configureTalkPrefetchForTests({
      embedQuery: async () => [0.1, 0.2, 0.3],
      retrieve: async () => warmPack,
      loadStyle: async () => warmStyle,
    });
    configureTalkRuntimeForTests({
      router: {} as never,
      leases: {} as never,
      embedQuery: mockLiveEmbed,
      retrieve: mockLiveRetrieve,
      loadStyle: mockLiveLoadStyle,
    });
    mockDb.withActorCalls = 0;
    mockDb.preTurnWithActorCalls = 0;
    mockDb.postTurnActive = 0;
    mockDb.postTurnMaxConcurrent = 0;
    mockDb.postTurnPhase = false;
    mockDb.postTurnBarrierTarget = 0;
    mockDb.postTurnWaiters = [];
    mockDb.speechUpdates = 0;
    mockDb.failSpeechUpdate = false;
    mockDb.onSpeechUpdate = null;
    mockDb.onSql = null;
    mockDb.onSelect = null;
    mockDb.evidenceUnits = [{ id: UNIT, text: excerpt, time_from: null, source_segment_ids: [SEG] }];
    mockDb.evidenceMeta = [{ source_date_text: "1968", metadata_json: { title: "Sunday market" } }];
    mockDb.rows = {
      sessions: [
        {
          id: SESSION,
          subject_id: SUBJECT,
          snapshot_id: SNAP,
          workspace_id: WORKSPACE,
          state: "ACTIVE",
          expires_at: new Date(Date.now() + 30 * 60_000),
          policy_epoch: 3,
        },
      ],
      subjects: [
        {
          id: SUBJECT,
          workspace_id: WORKSPACE,
          display_name: "Mai Linh",
          active_snapshot_id: SNAP,
          lifecycle_state: "ACTIVE_MEMORIAL",
          locale: "en-AU",
          policy_epoch: 3,
        },
      ],
      snapshots: [{ id: SNAP, status: "PUBLISHED", embedding_model_id: "text-embedding-test", persona_version_id: PERSONA }],
      memberships: [{ role: "OWNER" }],
      grants: [],
      relationships: [],
      turns: [{ n: 0, request_id: REQUEST, state: "COMMITTED", speech: null }],
      segments: [{ id: SEG, native_text: excerpt }],
      retrieval_units: [{ id: UNIT }],
    };
    mockAnswer.calls = [];
    mockAnswer.deps = [];
    mockAnswer.onRunTurn = null;
    mockAnswer.nextError = null;
    mockAnswer.nextResult = {
      envelope: envelope({
        mode: "MEMORIAL_TEXT",
        disclosure: "AI_REPRESENTATION",
        outcome: "ANSWER",
        utterances: [{ text: excerpt, kind: "DIRECT", claimIds: [], evidence: [ref] }],
      }),
      route: { kind: "MEMORIAL" },
      timings: {},
      suggestions: [],
      lines: [{ text: excerpt, voice: "SPEAK", speakText: excerpt, caption: null, bridge: false }],
      cancelled: false,
      models: {},
    };
  });

  afterEach(async () => {
    const { clearPrefetchCacheForTests, configureTalkPrefetchForTests } = await import("../../src/talk-prefetch");
    clearPrefetchCacheForTests();
    configureTalkPrefetchForTests(null);
  });

  it("consumes a warm prefetch entry and skips live embedding, DB retrieval and style load when account, session, policyEpoch and normalised text match", async () => {
    const { runTalkTurn } = await import("../../src/talk");
    const { prefetchTalkContext } = await import("../../src/talk-prefetch");

    await prefetchTalkContext(actor, SESSION, {
      text: "tell me about the sunday market",
      locale: "en",
    });

    let returnedEmbed: number[] | null | undefined;
    let returnedPack: EvidencePack | undefined;
    let returnedStyle: StyleProfile | null | undefined;
    const turnText = "Tell me about the Sunday market?";

    mockAnswer.onRunTurn = async (deps) => {
      returnedEmbed = await deps.embedQuery(turnText, { deadlineMs: 400 });
      returnedPack = await deps.retrieve!({} as never, scopeFor(3), extractQuery(turnText), returnedEmbed);
      returnedStyle = await deps.loadStyle({} as never, { subjectId: SUBJECT, personaVersionId: PERSONA });
    };

    const view = await runTalkTurn(actor, SESSION, {
      requestId: REQUEST,
      text: turnText,
      locale: "en",
    });

    expect(view.lines[0]?.text).toBe(excerpt);
    expect(view.warm).toBe("context");
    expect(returnedEmbed).toBeNull();
    expect(returnedPack).toBe(warmPack);
    expect(returnedStyle).toBe(warmStyle);
    expect(mockLiveEmbed).not.toHaveBeenCalled();
    expect(mockLiveRetrieve).not.toHaveBeenCalled();
    expect(mockLiveLoadStyle).not.toHaveBeenCalled();

    // Entry was deleted on single-use consumption: a second turn with the same query runs live retrieval.
    mockDb.postTurnPhase = false;
    await runTalkTurn(actor, SESSION, {
      requestId: REQUEST,
      text: turnText,
      locale: "en",
    });
    expect(mockLiveEmbed).toHaveBeenCalledTimes(1);
    expect(mockLiveRetrieve).toHaveBeenCalledTimes(1);
    expect(mockLiveLoadStyle).toHaveBeenCalledTimes(1);
  });

  it("falls back cleanly to live retrieval and embedding on a policyEpoch mismatch or changed text", async () => {
    const { runTalkTurn } = await import("../../src/talk");
    const { prefetchTalkContext } = await import("../../src/talk-prefetch");

    // 1. Warm prefetch under policy_epoch 3, then bump policy_epoch to 4 before the turn runs.
    await prefetchTalkContext(actor, SESSION, {
      text: "Tell me about the Sunday market",
      locale: "en",
    });
    mockDb.rows.sessions = [{ ...(mockDb.rows.sessions?.[0] ?? {}), policy_epoch: 4 }];
    mockDb.rows.subjects = [{ ...(mockDb.rows.subjects?.[0] ?? {}), policy_epoch: 4 }];

    let epochMissPack: EvidencePack | undefined;
    let epochMissStyle: StyleProfile | null | undefined;
    mockAnswer.onRunTurn = async (deps) => {
      const vec = await deps.embedQuery("Tell me about the Sunday market", { deadlineMs: 400 });
      epochMissPack = await deps.retrieve!({} as never, scopeFor(4), extractQuery("Tell me about the Sunday market"), vec);
      epochMissStyle = await deps.loadStyle({} as never, { subjectId: SUBJECT, personaVersionId: PERSONA });
    };

    await runTalkTurn(actor, SESSION, {
      requestId: REQUEST,
      text: "Tell me about the Sunday market",
      locale: "en",
    });

    expect(epochMissPack).toBe(livePack);
    expect(epochMissStyle).toBe(liveStyle);
    expect(mockLiveEmbed).toHaveBeenCalledTimes(1);
    expect(mockLiveRetrieve).toHaveBeenCalledTimes(1);
    expect(mockLiveLoadStyle).toHaveBeenCalledTimes(1);

    // 2. Warm prefetch for one query, then submit a changed text under the same policyEpoch.
    mockLiveEmbed.mockClear();
    mockLiveRetrieve.mockClear();
    mockLiveLoadStyle.mockClear();
    mockDb.postTurnPhase = false;
    await prefetchTalkContext(actor, SESSION, {
      text: "Tell me about the Sunday market",
      locale: "en",
    });

    const changedText = "Tell me about the mango trees in 1974";
    let changedPack: EvidencePack | undefined;
    let changedStyle: StyleProfile | null | undefined;
    mockAnswer.onRunTurn = async (deps) => {
      const vec = await deps.embedQuery(changedText, { deadlineMs: 400 });
      changedPack = await deps.retrieve!({} as never, scopeFor(4), extractQuery(changedText), vec);
      changedStyle = await deps.loadStyle({} as never, { subjectId: SUBJECT, personaVersionId: PERSONA });
    };

    await runTalkTurn(actor, SESSION, {
      requestId: REQUEST,
      text: changedText,
      locale: "en",
    });

    expect(changedPack).toBe(livePack);
    expect(changedStyle).toBe(liveStyle);
    expect(mockLiveEmbed).toHaveBeenCalledTimes(1);
    expect(mockLiveRetrieve).toHaveBeenCalledTimes(1);
    expect(mockLiveLoadStyle).toHaveBeenCalledTimes(1);
  });

  it("falls back to live retrieval when runTurn requests a context-dependent follow-up with history", async () => {
    const { runTalkTurn } = await import("../../src/talk");
    const { prefetchTalkContext } = await import("../../src/talk-prefetch");

    const text = "Tell me more about him";
    await prefetchTalkContext(actor, SESSION, { text, locale: "en" });

    let followUpPack: EvidencePack | undefined;
    mockAnswer.onRunTurn = async (deps) => {
      const expanded = "Who lived next door? Tell me more about him";
      const vec = await deps.embedQuery(expanded, { deadlineMs: 400 });
      followUpPack = await deps.retrieve!(
        {} as never,
        scopeFor(3),
        extractQuery(expanded),
        vec,
        { history: [{ question: "Who lived next door?", answer: ["Uncle Hai lived next door."] }], locale: "en" },
      );
    };

    await runTalkTurn(actor, SESSION, { requestId: REQUEST, text, locale: "en" });

    expect(followUpPack).toBe(livePack);
    expect(mockLiveEmbed).toHaveBeenCalledTimes(1);
    expect(mockLiveRetrieve).toHaveBeenCalledTimes(1);
  });

  it("hits warm T7 prefetch on multi-turn context-dependent follow-ups when committed turn history matches", async () => {
    const { runTalkTurn } = await import("../../src/talk");
    const { prefetchTalkContext } = await import("../../src/talk-prefetch");
    const PRIOR_TURN = "00000000-0000-4000-8000-000000000999";

    mockDb.rows.turns = [
      {
        id: PRIOR_TURN,
        n: 1,
        request_id: "00000000-0000-4000-8000-000000000998",
        state: "COMMITTED",
        input_text: "Who lived next door?",
        output_envelope: {
          outcome: "ANSWER",
          utterances: [{ kind: "DIRECT", text: "Uncle Hai lived next door.", evidence: [] }],
        },
        speech: null,
      },
    ];

    const text = "Tell me more about him";
    await prefetchTalkContext(actor, SESSION, { text, locale: "en" });

    let followUpEmbed: number[] | null | undefined;
    let followUpPack: EvidencePack | undefined;
    mockAnswer.onRunTurn = async (deps) => {
      const expanded = "Who lived next door? Tell me more about him";
      followUpEmbed = await deps.embedQuery(expanded, { deadlineMs: 400 });
      followUpPack = await deps.retrieve!(
        {} as never,
        scopeFor(3),
        extractQuery(expanded),
        followUpEmbed,
        { history: [{ question: "Who lived next door?", answer: ["Uncle Hai lived next door."] }], locale: "en" },
      );
    };

    await runTalkTurn(actor, SESSION, { requestId: REQUEST, text, locale: "en" });

    expect(followUpEmbed).toBeNull();
    expect(followUpPack).toBe(warmPack);
    expect(mockLiveEmbed).not.toHaveBeenCalled();
    expect(mockLiveRetrieve).not.toHaveBeenCalled();
  });

  it("reuses a speculative plan for the same question, pack and context, and plans afresh otherwise", async () => {
    const { runTalkTurn, speculateTalkTurn } = await import("../../src/talk");
    const { resetSpeculationForTests, speculationStats } = await import("../../src/talk-speculate");
    resetSpeculationForTests();
    const speculative = { plan: { outcome: "ANSWER", clipUnitId: null, propositions: [] }, provider: "spec", model: "spec-model" };
    const fresh = { plan: { outcome: "ANSWER", clipUnitId: null, propositions: [] }, provider: "fresh", model: "fresh-model" };
    const planCalls: string[] = [];
    mockAnswer.plan = async (_router, input) => {
      const question = (input as { question: string }).question;
      planCalls.push(question);
      return planCalls.length === 1 ? speculative : fresh;
    };
    const pending: Promise<unknown>[] = [];
    try {
      await speculateTalkTurn(actor, SESSION, { text: "tell me about the sunday market", locale: "en" }, { keepAlive: (p) => pending.push(p) });
      expect(pending).toHaveLength(1);
      await Promise.all(pending);

      let reused: unknown;
      mockAnswer.onRunTurn = async (deps) => {
        reused = await deps.plan!({ question: "Tell me about the Sunday market?", pack: JSON.parse(JSON.stringify(warmPack)), context: "" }, { signal: new AbortController().signal, deadlineMs: 5_000 });
      };
      const warmView = await runTalkTurn(actor, SESSION, { requestId: REQUEST, text: "Tell me about the Sunday market?", locale: "en" });
      expect(reused).toEqual(speculative);
      expect(warmView.warm).toBe("plan");
      expect(planCalls).toEqual(["tell me about the sunday market"]);

      // A changed question misses and goes to the planner.
      mockDb.postTurnPhase = false;
      await speculateTalkTurn(actor, SESSION, { text: "tell me about the sunday market", locale: "en" }, { keepAlive: (p) => pending.push(p) });
      let planned: unknown;
      mockAnswer.onRunTurn = async (deps) => {
        planned = await deps.plan!({ question: "Tell me about the mango trees", pack: warmPack, context: "" }, { signal: new AbortController().signal, deadlineMs: 5_000 });
      };
      const coldView = await runTalkTurn(actor, SESSION, { requestId: REQUEST, text: "Tell me about the mango trees", locale: "en" });
      expect(planned).toBe(fresh);
      expect(coldView.warm).toBe("none");
      expect(speculationStats()).toMatchObject({ started: 2, hits: 1, misses: 1 });

      // A relative-date question is re-ranked by the turn first, so it is never planned ahead.
      const { relativeRequest } = await import("@posthumous/answer");
      expect(relativeRequest("what happened the year after that")).toBeTruthy();
      expect(relativeRequest("tell me about the sunday market")).toBeNull();
      pending.length = 0;
      await speculateTalkTurn(actor, SESSION, { text: "what happened the year after that", locale: "en" }, { keepAlive: (p) => pending.push(p) });
      expect(pending).toHaveLength(0);
    } finally {
      mockAnswer.plan = null;
      resetSpeculationForTests();
    }
  });

  it("rejects configureTalkRuntimeForTests outside Vitest or in production (Invariant 8)", async () => {
    const { configureTalkRuntimeForTests } = await import("../../src/talk");
    try {
      vi.stubEnv("VITEST", "");
      expect(() => configureTalkRuntimeForTests({})).toThrow(/rejected/i);

      vi.stubEnv("VITEST", "true");
      vi.stubEnv("NODE_ENV", "production");
      expect(() => configureTalkRuntimeForTests({})).toThrow(/rejected/i);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
