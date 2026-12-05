import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnswerEnvelope } from "@posthumous/contracts";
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
}));

const mockAnswer = vi.hoisted(() => ({
  calls: [] as Record<string, unknown>[],
  nextResult: null as Record<string, unknown> | null,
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
      executeTakeFirst: async () => mockDb.rows[table]?.[0],
      execute: async () => mockDb.rows[table] ?? [],
    };
    return api;
  };
  const updateChain = (table: string) => {
    const api = {
      set: () => api,
      where: () => api,
      executeTakeFirst: async () => {
        if (table === "turns") mockDb.speechUpdates += 1;
        return { numUpdatedRows: 1n };
      },
    };
    return api;
  };
  const tx = {
    selectFrom: (table: string) => selectChain(table),
    updateTable: (table: string) => updateChain(table),
    __sql: async (query: string) => {
      if (query.includes("from retrieval_units")) return { rows: mockDb.evidenceUnits };
      if (query.includes("from segments")) return { rows: mockDb.evidenceMeta };
      return { rows: [] };
    },
  };
  return {
    ...actual,
    sql: (strings: TemplateStringsArray, ..._values: unknown[]) => ({
      execute: async (execTx: { __sql?: (q: string) => Promise<{ rows: unknown[] }> }) =>
        execTx.__sql ? execTx.__sql(strings.join("?")) : { rows: [] },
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
    runTurn: async (_deps: unknown, input: Record<string, unknown>) => {
      mockAnswer.calls.push(input);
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
});
