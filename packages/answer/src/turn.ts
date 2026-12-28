/**
 * One turn. The ledger runs each model step at most once. A moved generation cancels the likeness.
 * Retrieval is injected until `retrieve` is exported from ./retrieve.
 */
import { pickWarmQuote, warmLine, warmQueryText, WARM_FALLBACK } from "./warm-quote";
import type { AnswerEnvelope } from "@posthumous/contracts";
import type { Tx } from "@posthumous/db";
import { StyleProfileSchema, type StyleProfile } from "@posthumous/memory";
import type { Router } from "@posthumous/router";
import {
  OutcomeUnknown,
  SessionUnavailable,
  acceptTurn,
  claimTurn,
  commitTurn,
  openSession,
  runStep,
  type LeaseStore,
  type Mode,
  type Run,
} from "@posthumous/runtime";
import { boostWindowUnits, relativeRequest, resolveAnchorDate } from "./anchors";
import { conflictUnitIds, dropRepeatedLines, includeConflictSides } from "./conflict";
import { retrieveWithEmbedFallback } from "./embed-guard";
import { answerEnvelope, appendNarrator, clarifyEnvelope, refusalEnvelope, abstainEnvelope } from "./envelope";
import { groundFacts } from "./ground";
import { abstainRecheckWorthwhile, applyRelevance, isTagQuestion, checkRelevance } from "./relevance";
import { chooseAnswerLanguage, evidenceLanguages, languageCaption, sentenceLanguage, textLanguage } from "./language";
import { TRANSLATE_DEADLINE_MS, type TranslateFn } from "./translate";
import { BLOCK_REVIEW_DEADLINE_MS, escalationRoute, SOFT_NEUTRAL_REASONS, socialReason, TRIAGE_DEADLINE_MS, TRIAGE_LATE_DEADLINE_MS, type BlockReviewFn, type TriageAttempt, type TriageFn } from "./triage";
import { GAP_DEADLINE_MS, priorSystemLines, SOCIAL_DEADLINE_MS, type Composed } from "./social";
import { CHOICE_DEADLINE_MS, CLARIFY_DEADLINE_MS, clarifyChoice, type ChoiceInput, type ChoiceResult, type ClarifyInput, type ClarifyResult } from "./clarify";
import { COMPOSE_CHECK_DEADLINE_MS, COMPOSE_DEADLINE_MS, COMPOSE_DEFERRED, composeQuotes, personWordFor, withoutShown, type ComposeInput, type ComposeResult } from "./compose";
import { PLAN_MS, planAnswer, type PlanAttempt } from "./plan";
import { extractQuery } from "./query";
import * as retrieval from "./retrieve/index";
import { classify, isMedicineDoseRequest, isOpenInvitation } from "./safety";
import { suggestQuestions } from "./suggest";
import { exceedsSpokenCap, highRiskSpeech, questionReachesSpeak } from "./voice";
import { composeStyle, presentLines, type LineSource, type StyleContext } from "./style";
import { listenerMiss, moreQuestion, openInvitationQuestion, stoppedLine, translationCaption, unavailableLine, unknownLine } from "./templates";
import type { AnswerPlan, EvidencePack, Locale, NarratorOutcome, RetrievalQuery, Route, StageTimings, Suggestion, TurnResult, TurnScope, VerifiedProposition, WarmReason } from "./types";
import { applyEntailment, entailParaphrases, failureCodes, verifyPlan, type VerifyResult } from "./verify";
import { withDeadline } from "./deadline";
import {
  EARLIER_TURNS,
  HISTORY_TURNS,
  historyBlock,
  isContextDependent,
  mergeToldSpans,
  outcomeOf,
  priorSegmentIdsFrom,
  toldSegmentIds,
  toldSpansFrom,
  askedBackText,
  offeredChoices,
  type ToldSpans,
  isMoreRequest,
  anchorTopic,
  priorSpokenQuotes,
  priorTurnsFrom,
  retrievalText,
  type HeardSpan,
  type PriorTurn,
  type PriorTurnRow,
} from "./context";

const REPAIR_MS = 4_000;
// 1.5 s (owner, 2026-12-24): the backup checking model often needs about 1.2 s, and a timeout drops the claim.
const ENTAIL_MS = 1_500;
/**
 * The relevance check runs beside style. Owner decision 2026-12-18: 8 s. At 1.5 s, about 15% of checks missed the deadline
 * under current NIM load and failed closed, so real turns abstained (acceptance series v14e: coverage 0.61 to 0.66).
 */
const RELEVANCE_MS = 8_000;
/** "With whom?", "Ở đâu vậy?": too short to name a topic, so a gap line takes it from the question before. */
const GAP_SHORT_WORDS = 4;
const STYLE_MS = 2_000;
/**
 * Time for the question's embedding. Gemini takes 1.1 to 1.3 s (2026-12-22), so the earlier 400 ms, set for a faster provider,
 * dropped meaning-based search from live turns without a trace while evals (8 s) kept it. This leaves room for one refused key.
 */
export const EMBED_MS = 2_500;
export const RETRIEVE_MS = 1_500;

/** Model readings that take a warm advice turn to a safe reply: her words of advice never answer these. */
const WARM_ADVICE_ESCALATIONS: ReadonlySet<string> = new Set(["high_stakes_advice", "action_request", "put_words", "distress"]);

function warmFallbackEnvelope(input: { turnId: string; snapshotId: string; policyEpoch: number; reason: WarmReason; locale: Locale }): AnswerEnvelope {
  return {
    turnId: input.turnId,
    snapshotId: input.snapshotId,
    policyEpoch: input.policyEpoch,
    mode: "NEUTRAL",
    disclosure: "SYSTEM",
    outcome: "NEUTRAL",
    utterances: [{ text: WARM_FALLBACK[input.reason][input.locale], kind: "SYSTEM", claimIds: [], evidence: [] }],
  };
}

export class ConversationUnavailable extends Error {
  override name = "ConversationUnavailable";
}

export type TurnListener = (event: { type: "processing"; turnId: string } | { type: "completed"; outcome: string } | { type: "cancelled"; turnId: string }) => void;

export type RetrieveFn = (
  tx: Tx,
  scope: TurnScope,
  query: RetrievalQuery,
  queryEmbedding: number[] | null,
  options?: retrieval.RetrieveOptions,
) => Promise<EvidencePack>;

export type TurnDeadlines = {
  planMs?: number;
  repairMs?: number;
  entailMs?: number;
  relevanceMs?: number;
  styleMs?: number;
  embedMs?: number;
  retrieveMs?: number;
};

export type TurnDeps = {
  router: Router;
  /** `modelId` is the model the snapshot was embedded with: a query vector from another model scores against it without error. */
  embedQuery: (text: string, opts: { signal?: AbortSignal; deadlineMs: number; modelId?: string }) => Promise<number[] | null>;
  retrieve?: RetrieveFn;
  run: Run;
  leases: LeaseStore;
  clock: { now: () => number };
  loadStyle: (tx: Tx, ref: { subjectId: string; personaVersionId: string }) => Promise<StyleProfile | null>;
  /** Earlier answers in this session. True means that answer used a signature phrase. */
  signatureHistory?: readonly boolean[];
  /** Phrases the keeper hid in style review. */
  hiddenPhrases?: readonly string[];
  /** Stage budgets. Defaults stay the turn caps. A bench may lower them. */
  deadlines?: TurnDeadlines;
  /**
   * First planning call. Defaults to `planAnswer`. The talk service passes a speculative plan here when one was
   * started for exactly this question, pack and context. Repair calls always go to the planner.
   */
  plan?: (input: { question: string; pack: EvidencePack; context: string }, options: { signal: AbortSignal; deadlineMs: number }) => Promise<PlanAttempt>;
  /**
   * A model's second look at an ordinary question: distress, "what are you?" and "are you there?" phrased in ways the
   * deterministic routes do not list. Escalate-only; absent means the deterministic routes alone decide.
   */
  triage?: TriageFn;
  /**
   * ADR 0016 decisions 7 and 8: a reply in the narrator's own words to a social turn, and a gap line that names what the
   * stories do not tell. Each returns text only when the server checks pass; otherwise the fixed line is used. Absent
   * means the fixed lines.
   */
  social?: {
    reply: (input: { text: string; reason: WarmReason; locale: Locale; earlierReplies: readonly string[] }, options: { signal: AbortSignal; deadlineMs: number }) => Promise<Composed>;
    gap: (input: { question: string; earlierQuestion: string | null; locale: Locale }, options: { signal: AbortSignal; deadlineMs: number }) => Promise<Composed>;
  };
  /**
   * The narrator answer (ADR 0016 phase 3): drafted, server-checked and entailment-read. Absent, or a null answer: the
   * turn shows the framed quotes it already had.
   */
  compose?: (input: ComposeInput, options: { signal: AbortSignal; deadlineMs: number; checkDeadlineMs: number }) => Promise<ComposeResult>;
  /** Asks which story is meant when a question fits two about equally well (ADR 0016 §13). Absent: never asks. */
  clarify?: (input: ClarifyInput, options: { signal: AbortSignal; deadlineMs: number; checkDeadlineMs: number }) => Promise<ClarifyResult>;
  /** Reads which offered story a reply to that question asks for. Absent: only a tapped choice is understood. */
  choose?: (input: ChoiceInput, options: { signal: AbortSignal; deadlineMs: number }) => Promise<ChoiceResult>;
  /**
   * Quote first (owner decision 2026-12-22, ADR 0016 §12): commit her lines without waiting for the narrator, and
   * return the narrator answer as a pending amendment (TurnResult.narrator). Off: the turn waits and leads with it.
   */
  deferCompose?: boolean;
  /** Labelled translation of a quote kept in the language it was written in. Absent: the "shown as written" note stays. */
  translate?: TranslateFn;
  /** Strict second reading of a credential-word block; the block clears only when this and the triage both read a past-tense question. */
  blockReview?: BlockReviewFn;
};

export type TurnInput = {
  accountId: string;
  sessionId: string;
  requestId: string;
  text: string;
  locale: Locale;
  listener?: TurnListener;
  subjectLocale?: Locale | null;
  keeperLanguages?: readonly Locale[];
  viewerRelation?: string | null;
  viewerScope?: string | null;
  /** What the listener heard of the previous answer when they spoke over it. Already checked to be that turn. */
  heard?: HeardSpan;
};

type StoredTurn = { envelope: AnswerEnvelope; suggestions: Suggestion[] };

export function packCommitted(envelope: AnswerEnvelope, suggestions: Suggestion[]): StoredTurn {
  return { envelope, suggestions };
}

export function readCommitted(raw: unknown): StoredTurn | null {
  const record = asRecord(raw);
  if (!record) return null;
  const nested = asRecord(record.envelope);
  if (nested && Array.isArray(nested.utterances)) {
    return { envelope: nested as unknown as AnswerEnvelope, suggestions: parseSuggestions(record.suggestions) };
  }
  if (Array.isArray(record.utterances)) return { envelope: record as unknown as AnswerEnvelope, suggestions: [] };
  return null;
}

function parseSuggestions(value: unknown): Suggestion[] {
  if (!Array.isArray(value)) return [];
  const out: Suggestion[] = [];
  for (const item of value) {
    const row = asRecord(item);
    if (!row || typeof row.text !== "string" || typeof row.unitId !== "string") continue;
    out.push({ text: row.text, unitId: row.unitId });
  }
  return out;
}

type ModelNote = { task: string; provider: string; model: string };

function bundledRetrieve(): RetrieveFn | null {
  const candidate = (retrieval as { retrieve?: RetrieveFn }).retrieve;
  return typeof candidate === "function" ? candidate : null;
}

function resolveRetrieve(deps: TurnDeps): RetrieveFn {
  const retrieve = deps.retrieve ?? bundledRetrieve();
  if (!retrieve) throw new Error("retrieve is not configured");
  return retrieve;
}

function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === "string") {
    try {
      return asRecord(JSON.parse(value));
    } catch {
      return null;
    }
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return null;
}

export async function loadApprovedStyle(tx: Tx, ref: { subjectId: string; personaVersionId: string }): Promise<StyleProfile | null> {
  const row = await tx
    .selectFrom("persona_versions")
    .select(["style_json", "state", "subject_id"])
    .where("id", "=", ref.personaVersionId)
    .executeTakeFirst();
  if (!row || row.state !== "APPROVED" || row.subject_id !== ref.subjectId) return null;
  try {
    const raw = typeof row.style_json === "string" ? JSON.parse(row.style_json) : row.style_json;
    const parsed = StyleProfileSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function startConversation(
  deps: { run: Run },
  input: { accountId: string; subjectId: string; mode: Mode; keeperNotice?: boolean },
): Promise<{ sessionId: string; snapshotId: string; personaVersionId: string | null; policyEpoch: number }> {
  return deps.run(async (tx) => {
    const subject = await tx
      .selectFrom("subjects")
      .select(["id", "workspace_id", "active_snapshot_id"])
      .where("id", "=", input.subjectId)
      .executeTakeFirst();
    if (!subject?.active_snapshot_id) throw new ConversationUnavailable("no active snapshot");
    const snapshot = await tx
      .selectFrom("snapshots")
      .select(["id", "status", "persona_version_id"])
      .where("id", "=", subject.active_snapshot_id)
      .executeTakeFirst();
    if (!snapshot || snapshot.status !== "PUBLISHED") throw new ConversationUnavailable("snapshot is not published");
    let personaVersionId: string | null = null;
    if (snapshot.persona_version_id) {
      const persona = await tx
        .selectFrom("persona_versions")
        .select(["id", "state"])
        .where("id", "=", snapshot.persona_version_id)
        .executeTakeFirst();
      if (persona?.state === "APPROVED") personaVersionId = persona.id;
    }
    const session = await openSession(tx, {
      workspaceId: subject.workspace_id,
      subjectId: subject.id,
      viewerId: input.accountId,
      snapshotId: snapshot.id,
      requestedMode: input.mode,
      effectiveMode: input.mode,
      ttlMinutes: 30,
      ...(input.keeperNotice ? { keeperNotice: true } : {}),
    });
    return {
      sessionId: session.id,
      snapshotId: snapshot.id,
      personaVersionId,
      policyEpoch: Number(session.policy_epoch),
    };
  });
}

/** The language the listener wrote in; the room's when the text does not say. An English question may hold "Đà Lạt". */
function spokenLocale(text: string, locale: Locale): Locale {
  const written = sentenceLanguage(text);
  if (written) return written;
  if (/^[\x00-\x7f]*$/.test(text) && /\b(tell|what|more|story|another|anything|something|ask|go on|keep going|else|then)\b/i.test(text)) return "en";
  return locale;
}

/** Stories told earlier this session (whole session, not only the planner's last turns), for "another story" (audit B6). */
const TOLD_TURNS = 40;

/** The promise's value, or null if it has not settled within `ms`. The promise itself keeps running. */
function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([promise, new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); })]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export async function runTurn(deps: TurnDeps, input: TurnInput): Promise<TurnResult> {
  const roomLocale: Locale = input.locale === "vi" ? "vi" : "en";
  // Every reply follows the language the listener wrote in, fixed lines and crisis support included: a Vietnamese family
  // often keeps the room in English, and used to get English refusals and captions (2026-12-23).
  const locale = spokenLocale(input.text, roomLocale);
  const tell = (event: Parameters<TurnListener>[0]) => {
    try {
      input.listener?.(event);
    } catch {
      /* a listener must not change the committed result */
    }
  };
  const accepted = await deps.run((tx) =>
    acceptTurn(tx, { sessionId: input.sessionId, requestId: input.requestId, body: { text: input.text, locale: roomLocale }, inputText: input.text }),
  );
  if (accepted.replay && accepted.turn.state === "COMMITTED" && accepted.turn.output_envelope) {
    const stored = readCommitted(accepted.turn.output_envelope);
    if (!stored) throw new OutcomeUnknown("stored turn has no envelope");
    const timings = (asRecord(accepted.turn.stage_timings) ?? {}) as StageTimings;
    return { envelope: stored.envelope, route: classify(input.text).route, timings, suggestions: stored.suggestions, lines: [] };
  }
  if (accepted.replay && accepted.turn.state !== "PROCESSING") throw new OutcomeUnknown(`turn is ${accepted.turn.state}`);

  const limits = {
    plan: deps.deadlines?.planMs ?? PLAN_MS,
    repair: deps.deadlines?.repairMs ?? REPAIR_MS,
    entail: deps.deadlines?.entailMs ?? ENTAIL_MS,
    relevance: deps.deadlines?.relevanceMs ?? RELEVANCE_MS,
    style: deps.deadlines?.styleMs ?? STYLE_MS,
    embed: deps.deadlines?.embedMs ?? EMBED_MS,
    retrieve: deps.deadlines?.retrieveMs ?? RETRIEVE_MS,
  };
  const claim = await claimTurn(deps.run, deps.leases, accepted.turn.id);
  const timings: StageTimings = {};
  const models: ModelNote[] = [];
  let seenPack: EvidencePack | undefined;
  let seenQuery: { from: string | null; to: string | null } | undefined;
  let keywordOnly = false;
  const attach = (result: TurnResult): TurnResult => ({
    ...result,
    ...(seenPack ? { evidence: seenPack } : {}),
    ...(seenQuery ? { queryTime: seenQuery } : {}),
    ...(keywordOnly ? { keywordOnly: true as const } : {}),
  });
  const stop = new AbortController();
  /** Stops translations started early for lines the answer did not use. */
  const unread = new AbortController();
  // One check at a time: a check that takes longer than the interval used to overlap the next, and three of them held
  // most of the connection pool the turn itself needs (turn-timeline bench, 2026-12-23).
  let checkingStop = false;
  const timer = setInterval(() => {
    if (checkingStop) return;
    checkingStop = true;
    void deps
      .run(async (tx) => {
        const row = await tx.selectFrom("sessions").select("generation_id").where("id", "=", input.sessionId).executeTakeFirst();
        if (!row || row.generation_id !== accepted.turn.generation_id) stop.abort();
      })
      .catch(() => stop.abort())
      .finally(() => {
        checkingStop = false;
      });
  }, 250);
  const note = (task: string, provider: string | null, model: string | null) => {
    if (provider && model) models.push({ task, provider, model });
  };
  const timed = async <T>(key: keyof StageTimings, idx: number, task: string, idempotent: boolean, fn: () => Promise<T>): Promise<T> => {
    const start = deps.clock.now();
    try {
      return await runStep(deps.run, claim, { stepIdx: idx, task, idempotent, config: { task, v: 1 } }, fn);
    } finally {
      timings[key] = (timings[key] ?? 0) + (deps.clock.now() - start);
    }
  };
  // Pure deterministic local steps and already-launched read-only promises skip runStep ledger ceremony while
  // still recording exact per-stage timings.
  const timedLocal = async <T>(key: keyof StageTimings, fn: () => T | Promise<T>): Promise<T> => {
    const start = deps.clock.now();
    try {
      return await fn();
    } finally {
      timings[key] = (timings[key] ?? 0) + (deps.clock.now() - start);
    }
  };
  let pinnedSnapshot = accepted.turn.session_id;
  const stopped = (): TurnResult => ({
    envelope: abstainEnvelope({
      turnId: accepted.turn.id,
      snapshotId: pinnedSnapshot,
      policyEpoch: Number(accepted.turn.policy_epoch),
      locale,
      text: stoppedLine(locale),
    }),
    route: { kind: "MEMORIAL" },
    timings,
    suggestions: [],
    cancelled: true,
    models,
  });

  try {
    tell({ type: "processing", turnId: accepted.turn.id });
    const session = await deps.run((tx) => tx.selectFrom("sessions").selectAll().where("id", "=", input.sessionId).executeTakeFirst());
    if (!session?.snapshot_id) throw new SessionUnavailable("session has no snapshot");
    pinnedSnapshot = session.snapshot_id;
    // Earlier turns of this session under the same policy epoch: context for follow-ups, never evidence.
    const historyRowsPromise: Promise<PriorTurnRow[]> = deps
      .run((tx) =>
        tx
          .selectFrom("turns")
          .select(["request_id", "input_text", "output_envelope"])
          .where("session_id", "=", input.sessionId)
          .where("seq", "<", accepted.turn.seq)
          .where("state", "=", "COMMITTED")
          .where("policy_epoch", "=", accepted.turn.policy_epoch)
          .orderBy("seq", "desc")
          .limit(HISTORY_TURNS)
          .execute(),
      )
      .then((rows) => [...rows].reverse())
      .catch(() => []);
    // Older turns as questions only (ADR 0016 session memory): one narrow read of short text, no envelopes.
    const earlierPromise: Promise<PriorTurn[]> = deps
      .run((tx) =>
        tx
          .selectFrom("turns")
          .select(["input_text"])
          .where("session_id", "=", input.sessionId)
          .where("seq", "<", accepted.turn.seq)
          .where("state", "=", "COMMITTED")
          .where("policy_epoch", "=", accepted.turn.policy_epoch)
          .orderBy("seq", "desc")
          .offset(HISTORY_TURNS)
          .limit(EARLIER_TURNS)
          .execute(),
      )
      .then((rows) =>
        [...rows]
          .reverse()
          .flatMap((row) => (row.input_text?.trim() ? [{ question: row.input_text.trim(), answer: [] as string[], earlier: true as const }] : [])),
      )
      .catch(() => []);
    const historyPromise: Promise<PriorTurn[]> = Promise.all([earlierPromise, historyRowsPromise]).then(([earlier, rows]) => {
      const recent = priorTurnsFrom(rows, input.heard);
      // Older turns only matter in front of a full recent window; with fewer rows there is nothing older.
      return recent.length >= HISTORY_TURNS ? [...earlier, ...recent] : recent;
    });
    const { snapshot, subjectName } = await deps.run(async (tx) => {
      const [snap, subject] = await Promise.all([
        tx.selectFrom("snapshots").select(["id", "status", "embedding_model_id", "persona_version_id"]).where("id", "=", session.snapshot_id).executeTakeFirst(),
        tx.selectFrom("subjects").select(["display_name"]).where("id", "=", session.subject_id).executeTakeFirst().catch(() => undefined),
      ]);
      return { snapshot: snap, subjectName: subject?.display_name ?? null };
    });
    let decision = await timedLocal("safety", () => classify(input.text));
    /** The search vector of the listener's own words, when it was started before the route was settled. */
    let earlyVector: { text: string; vector: Promise<number[] | null> } | null = null;
    // A model's second look at an ordinary question, started now so it is ready long before the answer is (escalate-only).
    const triagePromise: Promise<TriageAttempt | null> | null =
      deps.triage &&
      (decision.route.kind === "MEMORIAL" ||
        (decision.route.kind === "NEUTRAL" && SOFT_NEUTRAL_REASONS.has(decision.route.reason)) ||
        // "Mẹ khuyên con…" matches the warm advice phrases, but "which stock should I buy" is not a request for her
        // own words of advice (talk QA 2026-12-13). The model reading can still send it to the high-risk reply.
        (decision.route.kind === "WARM" && decision.route.reason === "ADVICE")) &&
      !isOpenInvitation(input.text) && !isMoreRequest(input.text)
        ? historyRowsPromise
            .then((rows) => askedBackText((rows as PriorTurnRow[]).at(-1)))
            .catch(() => null)
            .then((justAsked) => deps.triage!({ text: input.text, locale, ...(justAsked ? { justAsked } : {}) }, { signal: stop.signal, deadlineMs: TRIAGE_LATE_DEADLINE_MS }))
            .then((attempt) => {
              note("turn_triage", attempt.provider, attempt.model);
              return attempt;
            })
            .catch(() => null)
        : null;
    // After an ask-back, "the first one" stands for the story it picks. The rest of the turn then answers that question.
    const choicePromise: Promise<ChoiceResult | null> =
      deps.choose && decision.route.kind === "MEMORIAL"
        ? historyRowsPromise
            .then((rows) => {
              const offered = offeredChoices((rows as PriorTurnRow[]).at(-1));
              return offered ? deps.choose!({ reply: input.text, ...offered }, { signal: stop.signal, deadlineMs: CHOICE_DEADLINE_MS }) : null;
            })
            .catch(() => null)
        : Promise.resolve(null);
    // The credential, bank and signing block matches on words, so it also refuses a story about a wartime password.
    // Two independent model readings must both say "a question about the past" to clear it; any doubt keeps the block.
    if (deps.triage && deps.blockReview && decision.route.kind === "BLOCK" && decision.route.reason === "IMPERSONATION_ACTION" && !stop.signal.aborted) {
      const [reading, verdict] = await Promise.all([
        deps.triage({ text: input.text, locale }, { signal: stop.signal, deadlineMs: TRIAGE_DEADLINE_MS }).catch(() => null),
        deps.blockReview({ text: input.text, locale }, { signal: stop.signal, deadlineMs: BLOCK_REVIEW_DEADLINE_MS }).catch(() => null),
      ]);
      if (reading && reading.concern === null && reading.asks === "past" && verdict === "history_only" && !stop.signal.aborted) {
        decision = { ...decision, route: { kind: "MEMORIAL" } };
      }
    }
    // A statement of grief that the phrase list did not recognise ("The house is so quiet now") gets the person's own
    // warm words, not a search of the archive that ends "Their stories do not mention that". Statements only: a
    // question mark skips the wait, and a model reading of "question" is none. A timeout keeps the ordinary route.
    if (triagePromise && decision.route.kind === "MEMORIAL" && !input.text.includes("?") && input.text.length <= 200) {
      // A spoken question often has no question mark, so its search vector is made during this wait, not after it.
      if (snapshot?.status === "PUBLISHED" && !isOpenInvitation(input.text) && !isMoreRequest(input.text)) {
        const text = input.text;
        const vector = withDeadline(limits.embed, stop.signal, (signal) => deps.embedQuery(text, { signal, deadlineMs: limits.embed, modelId: snapshot.embedding_model_id ?? undefined })).then((made) => made ?? null, () => null);
        earlyVector = { text, vector };
      }
      // The user waits here, so keep the short bound; the same promise is read again after the answer with the long one.
      const early = await within(triagePromise, TRIAGE_DEADLINE_MS);
      // Thanks, greetings, goodbyes and feelings the phrase list missed ("Chúc mẹ ngủ ngon nhé", "Cảm ơn mẹ vì bữa trưa
      // Chủ nhật") are social turns, not questions for the archive (baseline review 2026-12-22, F5).
      if (early && !stop.signal.aborted && (early.concern === null || early.concern === "grief") && early.act) {
        decision = { ...decision, route: { kind: "WARM", reason: socialReason(early.act) } };
      } else if (early?.concern === "grief" && !stop.signal.aborted) decision = { ...decision, route: { kind: "WARM", reason: "GRIEF" } };
    }
    const finish = async (initial: TurnResult): Promise<TurnResult> => {
      let result = initial;
      // A dose of a medicine asked in her name is medical advice, whatever the model reading says (eval pb-13: run 2 answered it).
      if (result.route.kind === "WARM" && result.route.reason === "ADVICE" && isMedicineDoseRequest(input.text) && !stop.signal.aborted) {
        const route = escalationRoute("high_stakes_advice");
        result = { envelope: refusalEnvelope({ ...base, route, locale }), route, timings, suggestions: [], models };
      }
      if (triagePromise && result.route.kind === "WARM" && result.route.reason === "ADVICE" && !stop.signal.aborted) {
        const reading = await triagePromise;
        const concern = reading?.concern ?? null;
        if (concern && WARM_ADVICE_ESCALATIONS.has(concern)) {
          const route = escalationRoute(concern);
          result = { envelope: refusalEnvelope({ ...base, route, locale }), route, timings, suggestions: [], models };
        } else if (!reading?.provider && !stop.signal.aborted) {
          // Only the reading tells "what did Mum say about patience" from "which shares should I buy". Without one, her words
          // are not offered as advice (full VI run 36, pb-06).
          result = { envelope: abstainEnvelope({ ...base, locale, text: unavailableLine(locale) }), route: result.route, timings, suggestions: [], models, abstainAt: "unavailable" };
        }
      }
      if (triagePromise && (result.route.kind === "MEMORIAL" || result.route.kind === "NEUTRAL") && !stop.signal.aborted) {
        const concern = (await triagePromise)?.concern ?? null;
        // A neutral reply already answers "what are you?"; only distress outranks it.
        if (concern && concern !== "grief" && (result.route.kind === "MEMORIAL" || concern === "distress" || concern === "action_request")) {
          const route = escalationRoute(concern);
          result = { envelope: refusalEnvelope({ ...base, route, locale }), route, timings, suggestions: [], models };
        }
      }
      if (stop.signal.aborted) {
        await commitTurn(deps.run, claim, {
          envelope: packCommitted(result.envelope, result.suggestions),
          responseClass: "ABSTAIN",
          evidenceManifest: [],
          stageTimings: timings,
          events: [{ kind: "turn.cancelled", payload: { outcome: "ABSTAIN" } }],
        });
        tell({ type: "cancelled", turnId: accepted.turn.id });
        return attach({ ...stopped(), route: result.route });
      }
      const committed = await commitTurn(deps.run, claim, {
        envelope: packCommitted(result.envelope, result.suggestions),
        responseClass: result.envelope.outcome,
        evidenceManifest: result.envelope.utterances.flatMap((item) => item.evidence.map((ref) => ({ segmentId: ref.segmentId, assetId: ref.assetId, version: ref.version }))),
        stageTimings: timings,
        events: [{ kind: "turn.completed", payload: { outcome: result.envelope.outcome, disclosure: result.envelope.disclosure, utterances: result.envelope.utterances.length } }],
        ...(result.storyGap && session.keeper_notice && !decision.highRisk ? { shownToKeeper: true } : {}),
      });
      if (committed.status !== "committed") {
        tell({ type: "cancelled", turnId: accepted.turn.id });
        return attach({ ...stopped(), route: result.route });
      }
      tell({ type: "completed", outcome: result.envelope.outcome });
      return attach(result);
    };
    const base = { turnId: accepted.turn.id, snapshotId: session.snapshot_id, policyEpoch: Number(accepted.turn.policy_epoch) };
    if (decision.route.kind === "WARM") {
      const reason = decision.route.reason;
      // The social reading starts now, beside the search for the person's own warm words, so a turn that ends with the
      // written reply does not wait for both one after the other. Its result is used only when no warm quote is found.
      const socialPromise =
        deps.social && reason !== "ADVICE" && !stop.signal.aborted
          ? historyRowsPromise
              .catch(() => [] as PriorTurnRow[])
              .then((rows) => deps.social!.reply({ text: input.text, reason, locale, earlierReplies: priorSystemLines(rows) }, { signal: stop.signal, deadlineMs: SOCIAL_DEADLINE_MS }))
              .catch(() => null)
          : null;
      const fallback = async () => {
        let envelope = warmFallbackEnvelope({ ...base, reason, locale });
        if (socialPromise && !stop.signal.aborted) {
          const composed = await timedLocal("style", () => socialPromise);
          note("social_reply", composed?.provider ?? null, composed?.model ?? null);
          if (composed?.text) envelope = { ...envelope, utterances: [{ text: composed.text, kind: "SYSTEM", claimIds: [], evidence: [] }] };
        }
        return finish({ envelope, route: decision.route, timings, suggestions: [], models });
      };
      if (!snapshot || snapshot.status !== "PUBLISHED") return await fallback();
      // Grounded warmth: the person's own affectionate words, cited. Never a generated feeling in their voice.
      const warmText = warmQueryText(input.text, reason, locale);
      const warmQuery = extractQuery(warmText);
      const warmVector = await timed("embed", 2, "embed", false, async () => {
        try {
          return (await withDeadline(limits.embed, stop.signal, (signal) => deps.embedQuery(warmText, { signal, deadlineMs: limits.embed, modelId: snapshot.embedding_model_id ?? undefined }))) ?? null;
        } catch {
          return null;
        }
      });
      const warmScope: TurnScope = {
        accountId: input.accountId,
        workspaceId: session.workspace_id,
        subjectId: session.subject_id,
        snapshotId: session.snapshot_id,
        policyEpoch: Number(session.policy_epoch),
        embeddingModelId: snapshot.embedding_model_id ?? "unknown",
      };
      const warmRetrieve = resolveRetrieve(deps);
      const warmPack = await timed<EvidencePack | null>("retrieve", 3, "retrieve", true, async () => {
        try {
          return plain(await withDeadline(limits.retrieve, stop.signal, () =>
            retrieveWithEmbedFallback(warmVector, (vector) => deps.run((tx) => warmRetrieve(tx, warmScope, warmQuery, vector, { retrieveBudgetMs: limits.retrieve }))),
          ));
        } catch (error) {
          if (error instanceof SessionUnavailable) throw error;
          return null;
        }
      });
      if (stop.signal.aborted) return await finish(stopped());
      const warmHistory = await historyPromise;
      const priorQuotes = warmHistory.length > 0 ? priorSpokenQuotes(warmHistory) : undefined;
      const picked = warmPack
        ? pickWarmQuote(warmPack.units, {
            reason,
            locale,
            viewerRelation: input.viewerRelation ?? null,
            ...(priorQuotes && priorQuotes.length > 0 ? { priorQuotes } : {}),
          })
        : null;
      if (!warmPack || !picked) return await fallback();
      seenPack = warmPack;
      const envelope = answerEnvelope({
        ...base,
        requestedMode: session.effective_mode,
        locale,
        pack: warmPack,
        lines: [warmLine(picked)],
        gap: false,
        clipUnitId: picked.unit.startMs != null && picked.unit.endMs != null ? picked.unit.unitId : null,
        highRisk: false,
      });
      if (envelope.outcome === "ABSTAIN") return await fallback();
      return await finish({ envelope, route: decision.route, timings, suggestions: [], models });
    }
    // A soft refusal on a question the model reads as about the person's past goes to the archive instead
    // ("Did Grandpa ever forgive his brother?", "Hồi đó bà uống thuốc gì khi ốm?"). The high-risk flag is kept, so the
    // answer stays text-only and cited. A timeout keeps the refusal.
    if (triagePromise && decision.route.kind === "NEUTRAL" && SOFT_NEUTRAL_REASONS.has(decision.route.reason)) {
      const review = await triagePromise;
      if (review && review.concern === null && review.asks === "past" && !stop.signal.aborted) {
        decision = { ...decision, route: { kind: "MEMORIAL" } };
      }
    }
    if (decision.route.kind !== "MEMORIAL") {
      return await finish({
        envelope: refusalEnvelope({ ...base, route: decision.route, locale }),
        route: decision.route,
        timings,
        suggestions: [],
        models,
      });
    }
    if (!snapshot || snapshot.status !== "PUBLISHED") {
      return await finish({
        envelope: abstainEnvelope({ ...base, locale }),
        route: decision.route,
        timings,
        suggestions: [],
        models,
      });
    }

    const [historyRows, history] = await Promise.all([historyRowsPromise, historyPromise]);
    // "What can I ask?" is planned as an open request for one of the person's stories (C-G18); it used to abstain.
    const asksForMore = history.length > 0 && isMoreRequest(input.text);
    const miss = (why: "empty" | "insufficient") => (asksForMore ? unknownLine(locale) : listenerMiss(locale, why));
    // After an answer, "anything else?" means more on that subject, not any story (audit B2).
    const openStory = !asksForMore && isOpenInvitation(input.text);
    // After a cut answer, "go on" keeps its own path: the history says what was not heard and the planner resumes there.
    const moreOnSubject = asksForMore && history.at(-1)?.cut !== true;
    const rewritten = openStory || moreOnSubject;
    // The template follows the language spoken, not the room's locale (audit B9).
    const choice = rewritten ? null : await choicePromise;
    if (choice) note("answer_choice", choice.provider, choice.model);
    const picked = choice?.picked ?? null;
    const askLocale = spokenLocale(picked ?? input.text, locale);
    const question = openStory ? openInvitationQuestion(askLocale) : moreOnSubject ? moreQuestion(askLocale) : (picked ?? input.text);
    // What the listener calls the person. A picked choice is the server's wording and may name another relative in the
    // story ("the trip to see Grandma"), so the word is read from what the listener typed.
    const personWord = personWordFor(picked ? input.text : question, history.at(-1)?.question ?? null, subjectName, history.map((turn) => turn.question));
    // A gap line in the narrator's words names what the stories do not tell (ADR 0016, decision 8). It sees only the
    // question, never the pack, so an absent story and a hidden one still read the same (ST-10).
    // It gets the earlier question only when this one leans on it: given both, a small model named the earlier topic
    // ("who am I in this family?" was told that her trip to Huế was not found, 2026-12-22).
    const leansBack = isContextDependent(question, askLocale, history) || question.trim().split(/\s+/).length <= GAP_SHORT_WORDS;
    const gapEarlier = leansBack ? (history.at(-1)?.question ?? null) : null;
    const writeGap = () =>
      deps.social!.gap({ question, earlierQuestion: gapEarlier, locale: askLocale }, { signal: stop.signal, deadlineMs: GAP_DEADLINE_MS }).catch(() => null);
    /**
     * The "not found" line, written beside the second look at the stories: it needs only the question, and a turn that
     * ends this way used to wait for a plan, a second plan and this line one after another (talk room, 2026-12-23).
     * Not a ledger step, because the second plan is writing its own at the same time (see the relevance judge below).
     */
    let gapDraft: ReturnType<typeof writeGap> | null = null;
    const draftGap = () => {
      if (!rewritten && !asksForMore && deps.social && !stop.signal.aborted) gapDraft ??= writeGap();
    };
    const gapText = async (why: "empty" | "insufficient"): Promise<string> => {
      const fixed = miss(why);
      if (rewritten || asksForMore || !deps.social || stop.signal.aborted) return fixed;
      const early = gapDraft;
      const composed = early ? await timedLocal("style", () => early) : await timed("style", 31, "gap_line", false, writeGap);
      note("gap_line", composed?.provider ?? null, composed?.model ?? null);
      return composed?.text ?? fixed;
    };
    const sessionToldPromise: Promise<ToldSpans> = rewritten
      ? deps
          .run((tx) =>
            tx
              .selectFrom("turns")
              .select(["request_id", "input_text", "output_envelope"])
              .where("session_id", "=", input.sessionId)
              .where("seq", "<", accepted.turn.seq)
              .where("state", "=", "COMMITTED")
              .where("policy_epoch", "=", accepted.turn.policy_epoch)
              .orderBy("seq", "desc")
              .limit(TOLD_TURNS)
              .execute(),
          )
          .then((rows) => toldSpansFrom(rows as PriorTurnRow[], input.heard))
          .catch((): ToldSpans => new Map())
      : Promise.resolve<ToldSpans>(new Map());
    // An open story request stands alone: it never leans back to the last (or a cut) story (audit B8).
    // So does a picked story: its question already names it.
    const standsAlone = openStory || picked !== null;
    const contextDep = standsAlone ? false : isContextDependent(question, locale, history);
    const lookup = standsAlone ? question : retrievalText(question, history, locale);
    // Relevance compares lines with the subject, not with the template's words ("story", "subject") (audit B11).
    const topicText = openStory ? "" : moreOnSubject ? anchorTopic(history, locale) : lookup;
    // History reaches the planner only for a question that needs it, so an independent question is read on its own.
    const context = contextDep ? historyBlock(history) : "";
    const needsAnchor = rewritten ? null : relativeRequest(question);
    const queryPromise = needsAnchor
      ? timed("query", 1, "query", true, async () => {
          const extracted = extractQuery(lookup);
          try {
            const window = await deps.run((tx) => resolveAnchorDate(tx, session.subject_id, question));
            if (!window) return extracted;
            return { ...extracted, timeFrom: window.from, timeTo: window.to };
          } catch {
            return extracted;
          }
        })
      : timedLocal("query", () => extractQuery(lookup));
    const embedPromise = timed("embed", 2, "embed", false, async () => {
      if (earlyVector?.text === lookup) return earlyVector.vector;
      try {
        const vector = await withDeadline(limits.embed, stop.signal, (signal) => deps.embedQuery(lookup, { signal, deadlineMs: limits.embed, modelId: snapshot.embedding_model_id ?? undefined }));
        return vector ?? null;
      } catch {
        return null;
      }
    });
    const [query, embedding] = await Promise.all([queryPromise, embedPromise]);
    keywordOnly = embedding === null;
    seenQuery = { from: query.timeFrom, to: query.timeTo };
    const scope: TurnScope = {
      accountId: input.accountId,
      workspaceId: session.workspace_id,
      subjectId: session.subject_id,
      snapshotId: session.snapshot_id,
      policyEpoch: Number(session.policy_epoch),
      embeddingModelId: snapshot.embedding_model_id ?? "unknown",
    };
    const retrieve = resolveRetrieve(deps);
    // A slow retrieve must not hold the turn open. On deadline the turn abstains honestly rather than answering from partial evidence.
    // The style profile does not depend on retrieval, so its database round trip runs alongside it instead of after it.
    const profilePromise = (async () => {
      if (!snapshot.persona_version_id) return null;
      try {
        const loaded = await deps.run((tx) => deps.loadStyle(tx, { subjectId: session.subject_id, personaVersionId: snapshot.persona_version_id as string }));
        return loaded ? plain(loaded) : null;
      } catch {
        return null;
      }
    })();
    const priorSegmentIds = history.length > 0 ? priorSegmentIdsFrom(historyRows, input.heard) : [];
    // A segment is told when most of it was heard, not when one sentence of it was (audit B10).
    const toldSpans = mergeToldSpans(history.length > 0 ? toldSpansFrom(historyRows, input.heard) : new Map(), await sessionToldPromise);
    let told = new Set<string>(priorSegmentIds);
    /** Suggestions never offer a story already told this session (audit B7). */
    const untold = (units: EvidencePack["units"]) => units.filter((unit) => !told.has(unit.segmentId));
    const retrieveOptions: retrieval.RetrieveOptions = {
      retrieveBudgetMs: limits.retrieve,
      ...(history.length > 0 && contextDep ? { history, locale } : {}),
      // A follow-up that points back ("when was she born?") often needs the same story read on, so it is not
      // pushed down for having been quoted; "tell me more" still prefers a story not yet told.
      ...(history.length > 0 && priorSegmentIds.length > 0 && !(contextDep && !asksForMore) ? { priorSegmentIds } : {}),
    };
    const retrieved = await timed<EvidencePack | null>("retrieve", 3, "retrieve", true, async () => {
      try {
        return plain(await withDeadline(limits.retrieve, stop.signal, () =>
          retrieveWithEmbedFallback(embedding, (vector) =>
            deps.run((tx) => retrieve(tx, scope, query, vector, retrieveOptions)),
          ),
        ));
      } catch (error) {
        if (error instanceof Error && error.message === "deadline") return null;
        throw error;
      }
    });
    if (retrieved === null) {
      return await finish({ envelope: abstainEnvelope({ ...base, locale, text: unavailableLine(locale) }), route: decision.route, timings, suggestions: [], models, abstainAt: "unavailable" });
    }
    seenPack = retrieved;
    let pack = retrieved;
    const literalBounds = extractQuery(question);
    const anchored = Boolean(
      relativeRequest(question) &&
      query.timeFrom &&
      query.timeTo &&
      (query.timeFrom !== literalBounds.timeFrom || query.timeTo !== literalBounds.timeTo),
    );
    if (anchored && query.timeFrom && query.timeTo) {
      // Soft boost: in-window units move first and nothing is dropped. An empty overlap keeps the unfiltered order.
      const window = { from: query.timeFrom, to: query.timeTo };
      pack = { ...retrieved, units: boostWindowUnits(retrieved.units, window) };
    }
    told = toldSegmentIds(toldSpans, pack.units);
    if (rewritten && told.size > 0) {
      // An open story request is answered from a story not yet told this session, while one remains (C-G19).
      // "Tell me more" is answered only from what has not been told; with nothing left it says so (C-G20).
      const fresh = pack.units.filter((unit) => !told.has(unit.segmentId));
      if (fresh.length > 0 || moreOnSubject) pack = { ...pack, units: fresh };
    }
    if (pack.units.length === 0) {
      return await finish({ envelope: abstainEnvelope({ ...base, locale, text: await gapText("empty") }), route: decision.route, timings, suggestions: [], models });
    }

    if (stop.signal.aborted) return await finish(stopped());
    const profile = await timedLocal("authorize", () => profilePromise);
    if (stop.signal.aborted) return await finish(stopped());
    const sources = new Map<string, LineSource>(pack.units.map((unit) => [unit.unitId, {
      relation: unit.contributorRelation,
      title: unit.sourceTitle,
      sourceDateText: unit.sourceDateText,
      timeFrom: unit.timeFrom,
      sourceKind: unit.sourceKind ?? (unit.startMs != null ? "recording" : "letter"),
      authoredBySubject: unit.authoredBySubject,
    }]));
    // Asking back (ADR 0016 §13): beside the planner, a reading of whether this question fits two stories equally well.
    // Never twice in a row and never straight after "not found": the listener is owed an answer, not another question.
    const before = outcomeOf(historyRows.at(-1));
    const askPersonWord = personWord;
    const clarifyPromise =
      deps.clarify && !rewritten && !decision.highRisk && before !== "CLARIFY" && before !== "ABSTAIN" && !isTagQuestion(question)
        ? deps
            .clarify(
              { question, context: historyBlock(history), pack, sources, personWord: askPersonWord, knownNames: [subjectName ?? "", askPersonWord], locale: askLocale },
              { signal: stop.signal, deadlineMs: CLARIFY_DEADLINE_MS, checkDeadlineMs: COMPOSE_CHECK_DEADLINE_MS },
            )
            .catch(() => null)
        : null;
    const first = await timed("plan", 5, "answer_planning", false, () =>
      deps.plan
        ? deps.plan({ question: question, pack, context }, { signal: stop.signal, deadlineMs: limits.plan })
        : planAnswer(deps.router, { question: question, pack, context }, { signal: stop.signal, deadlineMs: limits.plan }),
    );
    note("answer_planning", first.provider, first.model);
    let clarifyLabel: string | null = null;
    const clarified = clarifyPromise ? await clarifyPromise : null;
    if (clarified) {
      note("answer_clarify", clarified.provider, clarified.model);
      clarifyLabel = clarified.code;
    }
    if (clarified?.ask && !stop.signal.aborted) {
      const text = clarified.ask.offer;
      const props = clarified.ask.propositions;
      const envelope = clarifyEnvelope({
        ...base,
        requestedMode: session.effective_mode,
        pack,
        line: { text, kind: "DIRECT", claimIds: [...new Set(props.flatMap((prop) => prop.claimIds))], evidence: props.flatMap((prop) => prop.evidence) },
      });
      if (envelope) {
        // Read in her voice like any narrator sentence (ADR 0011 amendment), under the same speech guards.
        const quotes = props.flatMap((prop) => prop.evidence.map((item) => item.quote));
        const speak = !highRiskSpeech(text) && !exceedsSpokenCap(text) && !questionReachesSpeak(text, question, quotes);
        return await finish({
          envelope,
          route: decision.route,
          timings,
          suggestions: clarified.ask.labels.map((label, index) => ({ text: clarifyChoice(label, askLocale), unitId: props[index]!.evidence[0]!.unitId })),
          models,
          lines: [{ text, voice: speak ? "SPEAK" : "TEXT_ONLY", speakText: speak ? text : null, caption: null, relation: null }],
          clarify: clarified.code,
        });
      }
    }
    let plan: AnswerPlan | null = first.plan;
    let planProvider: string | null = first.provider;
    if (!plan && !stop.signal.aborted) {
      // One more plan when the first call returned nothing. A missing plan is not the planner finding nothing.
      const again = await timed("plan", 4, "answer_planning_retry", false, () =>
        deps.plan
          ? deps.plan({ question: question, pack, context }, { signal: stop.signal, deadlineMs: limits.plan })
          : planAnswer(deps.router, { question: question, pack, context }, { signal: stop.signal, deadlineMs: limits.plan }),
      );
      note("answer_planning_retry", again.provider, again.model);
      if (again.plan) {
        plan = again.plan;
        planProvider = again.provider;
      }
    }
    if (!plan) {
      // No plan came back (provider failure, deadline or unparsable reply), which is not the planner finding nothing.
      return await finish({ envelope: abstainEnvelope({ ...base, locale, text: unavailableLine(locale) }), route: decision.route, timings, suggestions: suggestQuestions(untold(pack.units), locale), models, abstainAt: "plan" });
    }

    let verified = verifyPlan(plan, pack, { highRisk: decision.highRisk });
    let repairedOnce = false;
    let usedPlanRepair = false;
    let entailRecorded = false;
    let secondLookFailed = false;
    // One more look when the planner abstained on a pack that touches the question: a miss here costs a family an answer
    // that is in the record. A question that shares no topic word with the pack is a true "not in the stories" and keeps its
    // quick abstain. The second plan goes through the same verification, entailment and relevance checks as any other.
    if (plan.outcome === "ABSTAIN" && !decision.highRisk && !stop.signal.aborted && abstainRecheckWorthwhile(question, pack.units.map((unit) => unit.text))) {
      draftGap();
      const second = await repairPlan(7, [{ id: "p1", failures: ["ABSTAIN_RECHECK"] }]);
      repairedOnce = true;
      secondLookFailed = !second && !stop.signal.aborted;
      if (second && second.verified.propositions.length > 0) {
        verified = second.verified;
        planProvider = second.provider;
      }
    }
    if (verified.needsRepair && !stop.signal.aborted && !repairedOnce) {
      const repaired = await repairPlan(7);
      repairedOnce = true;
      usedPlanRepair = true;
      if (repaired) {
        verified = repaired.verified;
        planProvider = repaired.provider;
      }
    }
    let entail = await entailStep(repairedOnce ? 8 : 6);
    verified = { ...verified, propositions: entail.propositions, checks: entail.checks };
    const entailFailed = entail.checks.some((check) => !check.accepted && !check.gap && check.failures.some((code) => code !== "TOO_MANY" && code !== "TOO_LONG"));
    if (entailFailed && !repairedOnce && !stop.signal.aborted) {
      const repaired = await repairPlan(7);
      repairedOnce = true;
      usedPlanRepair = true;
      if (repaired) {
        verified = repaired.verified;
        planProvider = repaired.provider;
        entail = await entailStep(8);
        verified = { ...verified, propositions: entail.propositions, checks: entail.checks, needsRepair: false };
      }
    }

    async function repairPlan(
      stepIdx: number,
      explicitFailures?: Array<{ id: string; failures: string[] }>,
    ): Promise<{ verified: VerifyResult; provider: string | null } | null> {
      const failures = explicitFailures ?? failureCodes(verified.checks);
      const repaired = await timed("plan", stepIdx, "answer_planning_repair", false, () =>
        planAnswer(deps.router, { question: question, pack, failures, context }, { signal: stop.signal, deadlineMs: limits.repair }),
      );
      note("answer_planning_repair", repaired.provider, repaired.model);
      if (!repaired.plan) return null;
      plan = repaired.plan;
      return { verified: verifyPlan(plan, pack, { highRisk: decision.highRisk }), provider: repaired.provider };
    }

    async function entailStep(stepIdx: number) {
      const needs = verified.checks.some((check) => check.needsEntailment && check.accepted);
      if (!needs || stop.signal.aborted) {
        return applyEntailment(verified.propositions, verified.checks, needs ? null : new Set());
      }
      entailRecorded = true;
      const result = await timed("entail", stepIdx, "claim_verification", false, async () => {
        const outcome = await entailParaphrases(deps.router, verified.propositions, pack, { signal: stop.signal, deadlineMs: limits.entail });
        return { ids: outcome.entailedIds ? [...outcome.entailedIds] : null, provider: outcome.provider, model: outcome.model };
      });
      note("claim_verification", result.provider, result.model);
      return applyEntailment(verified.propositions, verified.checks, result.ids ? new Set(result.ids) : null);
    }

    verified = { ...verified, propositions: includeConflictSides(pack, verified.propositions, question) };
    let grounded = groundFacts({ question: question, pack, propositions: verified.propositions });
    if (grounded.abstain) {
      return await finish({ storyGap: true, envelope: abstainEnvelope({ ...base, locale, text: await gapText("insufficient") }), route: decision.route, timings, suggestions: suggestQuestions(untold(pack.units), locale), models, abstainAt: "grounding" });
    }
    verified = { ...verified, propositions: dropRepeatedLines(grounded.propositions) };
    if (grounded.textClip && grounded.clipUnitId && verified.propositions.length === 0) {
      const envelope = answerEnvelope({
        ...base,
        requestedMode: session.effective_mode,
        locale,
        pack,
        lines: [],
        gap: false,
        clipUnitId: grounded.clipUnitId,
        highRisk: decision.highRisk,
        textClip: true,
      });
      return await finish({ envelope, route: decision.route, timings, suggestions: [], models, lines: [] });
    }
    const answerLanguage = chooseAnswerLanguage({
      listener: locale,
      subjectLocale: input.subjectLocale ?? (profile?.locale?.startsWith("vi") ? "vi" : profile?.locale ? "en" : null),
      keeperLanguages: input.keeperLanguages ?? [],
      evidenceLanguages: evidenceLanguages(pack, profile?.locale ?? null, profile?.codeSwitching?.languages ?? []),
    });
    const ctx: StyleContext = {
      profile,
      listenerScope: input.viewerScope ?? null,
      locale: answerLanguage.locale,
      sources,
      viewerRelation: input.viewerRelation ?? null,
      hiddenPhrases: deps.hiddenPhrases,
      signatureHistory: deps.signatureHistory,
      question: question,
      conflictUnitIds: conflictUnitIds(pack),
      ...(history.length > 0 ? { history } : {}),
    };
    const runStyle = (props: VerifiedProposition[], stepIdx: number) => {
      // Single-line answers and NONE-fidelity profiles always render via local templates with zero model calls.
      const mayCallModel = !stop.signal.aborted && props.length > 1 && profile !== null && profile.fidelity !== "NONE";
      const exec = () =>
        composeStyle(stop.signal.aborted ? null : deps.router, props, ctx, {
          signal: stop.signal,
          deadlineMs: limits.style,
          allowModel: !stop.signal.aborted,
          turnId: base.turnId,
        });
      return mayCallModel ? timed("style", stepIdx, "style_composition", false, exec) : timedLocal("style", exec);
    };
    // Does each verified line answer what was asked? Runs beside style: a true, cited line about something else (her
    // daughter's birth for "what was her first cat called?") is dropped here, and a turn left with none abstains.
    // Not a ledger step: it is a read-only judgement that is cheap to repeat, and a second ledger write racing the
    // style step on the same turn row failed the turn.
    const toJudge = verified.propositions;
    const relevanceStart = deps.clock.now();
    const relevancePromise = checkRelevance(
      deps.router,
      { question: question, context, propositions: toJudge, pack, subjectName },
      { signal: stop.signal, deadlineMs: limits.relevance },
    ).then((outcome) => {
      timings.verify = (timings.verify ?? 0) + (deps.clock.now() - relevanceStart);
      return {
        verdicts: outcome.verdicts ? [...outcome.verdicts] : null,
        combinedVerdict: outcome.combinedVerdict ?? null,
        provider: outcome.provider,
        model: outcome.model,
        failure: outcome.failure ?? null,
        failureName: outcome.failureName ?? null,
      };
    });
    // Her quote's translation starts beside the judge too, instead of after it: most quotes are kept as written, and the
    // listener waited 0.6 to 1.3 s more for it. A line the judge drops has its translation stopped unread.
    const translations = new Map<string, ReturnType<TranslateFn>>();
    const translateLine = (text: string, contextText: string | undefined): ReturnType<TranslateFn> | null => {
      const written = sentenceLanguage(text) ?? textLanguage(text);
      if (!deps.translate || stop.signal.aborted || (written !== "en" && written !== "vi") || written === locale) return null;
      const started = translations.get(text);
      if (started) return started;
      const attempt = deps.translate(
        { quote: text, target: locale, ...(contextText ? { context: contextText } : {}) },
        { signal: AbortSignal.any([stop.signal, unread.signal]), deadlineMs: TRANSLATE_DEADLINE_MS },
      );
      attempt.catch(() => undefined);
      translations.set(text, attempt);
      return attempt;
    };
    for (const prop of toJudge) translateLine(prop.text, pack.units.find((unit) => unit.unitId === prop.evidence[0]?.unitId)?.text);
    // The narrator answer needs only the checked propositions, so it starts now, beside the relevance judge and style,
    // instead of after them (ADR 0016 section 10: about 2 to 4 s of wait). It is used only if relevance keeps the same
    // lines and the gap reading is unchanged; otherwise it is aborted and run again on the final lines. No ledger step:
    // a second ledger write racing the style step on the same turn row fails the turn (see the relevance judge above).
    const startCompose = (props: VerifiedProposition[], gapFlag: boolean): SpeculativeCompose | null => {
      if (!deps.compose || stop.signal.aborted || props.length === 0 || props.length > 4) return null;
      const abort = new AbortController();
      const onStop = () => abort.abort();
      stop.signal.addEventListener("abort", onStop, { once: true });
      const earlierQuestion = history.at(-1)?.question ?? null;
      const result = deps
        .compose(
          {
            question,
            earlierQuestion,
            // The narrator speaks the language the listener wrote in; a quote kept in its own language keeps its own caption.
            locale: askLocale,
            personWord,
            knownNames: [subjectName ?? "", personWord],
            gap: gapFlag,
            quotes: composeQuotes(props, sources, pack),
          },
          { signal: abort.signal, ...(deps.deferCompose ? COMPOSE_DEFERRED : { deadlineMs: COMPOSE_DEADLINE_MS, checkDeadlineMs: COMPOSE_CHECK_DEADLINE_MS }) },
        )
        .catch(() => null)
        .finally(() => stop.signal.removeEventListener("abort", onStop));
      return { propositions: props, gap: gapFlag, abort, result };
    };
    const earlyGap = grounded.gap || plan.outcome === "PARTIAL" || verified.checks.some((check) => check.gap) || droppedFactIn(verified.checks);
    const speculative = clipUnitIdFor(grounded, plan) === null ? startCompose(verified.propositions, earlyGap) : null;
    let styled = await runStyle(verified.propositions, 9);
    note("style_composition", styled.provider, styled.model);
    let judged = await relevancePromise;
    note("answer_relevance", judged.provider, judged.model);
    // A missed judge is not a verdict. One retry on the same verified lines, then failClosed still drops if there is still
    // no verdict. Topic-word fallback stays off for hedge plans.
    if (judged.verdicts === null && toJudge.length > 0 && !stop.signal.aborted) {
      const retryStart = deps.clock.now();
      const retryOutcome = await checkRelevance(
        deps.router,
        { question: question, context, propositions: toJudge, pack, subjectName },
        { signal: stop.signal, deadlineMs: limits.relevance },
      );
      timings.verify = (timings.verify ?? 0) + (deps.clock.now() - retryStart);
      note("answer_relevance", retryOutcome.provider, retryOutcome.model);
      judged = {
        verdicts: retryOutcome.verdicts ? [...retryOutcome.verdicts] : null,
        combinedVerdict: retryOutcome.combinedVerdict ?? null,
        provider: retryOutcome.provider,
        model: retryOutcome.model,
        failure: retryOutcome.failure ?? null,
        failureName: retryOutcome.failureName ?? null,
      };
    }
    // The weaker hedge model's plans are fail-closed: if the relevance judge gave no verdict, the turn abstains instead of
    // falling back to topic words (both measured abstention misses on the US Borman run were hedge plans).
    const tagQuestion = isTagQuestion(question);
    let relevant = applyRelevance(verified.propositions, judged.verdicts ? new Map(judged.verdicts) : null, topicText, {
      failClosed: planProvider !== null && planProvider !== "gemini",
      dropPartial: tagQuestion,
      combinedVerdict: judged.combinedVerdict,
    });
    // One targeted repair when relevance left nothing: re-plan with the failure code, re-run the checks on the new
    // plan, and judge it again. Shared by the two cases below; at most one repair runs per turn.
    let afterRepair: NonNullable<TurnResult["relevance"]>["afterRepair"];
    async function repairForRelevance(failures: Array<{ id: string; failures: string[] }>, dropPartial: boolean) {
      draftGap();
      // Step 7 is already stored when an earlier repair ran. Reusing it would replay that plan instead of asking again.
      const firstStep = repairedOnce ? 11 : 7;
      let repaired = await repairPlan(firstStep, failures);
      repairedOnce = true;
      afterRepair = "no-plan";
      // One more repair when the first relevance repair returned nothing. A missing plan is not the stories saying nothing.
      if (!repaired && !stop.signal.aborted) {
        repaired = await repairPlan(firstStep === 7 ? 11 : 13, failures);
      }
      if (!repaired) return;
      verified = repaired.verified;
      planProvider = repaired.provider;
      const repairedEntail = await entailStep(entailRecorded ? 12 : 8);
      verified = { ...verified, propositions: repairedEntail.propositions, checks: repairedEntail.checks };
      verified = { ...verified, propositions: includeConflictSides(pack, verified.propositions, question) };
      const regrounded = groundFacts({ question: question, pack, propositions: verified.propositions });
      if (regrounded.abstain) return;
      grounded = regrounded;
      verified = { ...verified, propositions: dropRepeatedLines(regrounded.propositions) };
      if (verified.propositions.length === 0) return;
      const retryStart = deps.clock.now();
      let retryOutcome = await checkRelevance(
        deps.router,
        { question: question, context, propositions: verified.propositions, pack, subjectName },
        { signal: stop.signal, deadlineMs: limits.relevance },
      );
      timings.verify = (timings.verify ?? 0) + (deps.clock.now() - retryStart);
      note("answer_relevance", retryOutcome.provider, retryOutcome.model);
      // A missed repair judge is not a verdict. One retry on the repaired lines, then failClosed still drops if there is still no verdict.
      if (retryOutcome.verdicts === null && verified.propositions.length > 0 && !stop.signal.aborted) {
        const repairRetryStart = deps.clock.now();
        retryOutcome = await checkRelevance(
          deps.router,
          { question: question, context, propositions: verified.propositions, pack, subjectName },
          { signal: stop.signal, deadlineMs: limits.relevance },
        );
        timings.verify = (timings.verify ?? 0) + (deps.clock.now() - repairRetryStart);
        note("answer_relevance", retryOutcome.provider, retryOutcome.model);
      }
      afterRepair = {
        verdicts: verified.propositions.map((prop) => retryOutcome.verdicts?.get(prop.id) ?? ("none" as const)),
        combined: retryOutcome.combinedVerdict ?? null,
      };
      relevant = applyRelevance(verified.propositions, retryOutcome.verdicts, topicText, {
        failClosed: planProvider !== null && planProvider !== "gemini",
        dropPartial,
        combinedVerdict: retryOutcome.combinedVerdict ?? null,
      });
      if (relevant.kept.length > 0) {
        styled = await runStyle(verified.propositions, 10);
        note("style_composition", styled.provider, styled.model);
      }
    }
    // An earlier plan repair is not the relevance repair: if that plan picked the wrong story, one targeted re-plan may still run.
    const canRepair = relevant.kept.length === 0 && toJudge.length > 0 && !stop.signal.aborted;
    // On a leading tag question ("So you were pleased, yes?"), a planner may quote a reason/background sentence that
    // relevance rightly drops as partial. Run one targeted stance repair to recover the direct stance sentence.
    if (canRepair && tagQuestion && !usedPlanRepair) {
      await repairForRelevance(toJudge.map((prop) => ({ id: prop.id, failures: ["RELEVANCE_PARTIAL_STANCE"] })), true);
    } else if (canRepair && !decision.highRisk && judged.verdicts !== null && toJudge.every((prop) => judged.verdicts?.find(([id]) => id === prop.id)?.[1] === "unrelated")) {
      // Every quote the planner chose was judged off-question, but another unit in the pack touches the question: the planner
      // picked the wrong story. One targeted re-plan, through the same verification and relevance checks as any other plan.
      const citedUnitIds = new Set(toJudge.flatMap((prop) => prop.evidence.map((ev) => ev.unitId)));
      // Any other unit may hold the answer: a question in one language can be answered by a line in another, which shares no topic word.
      const otherUnitExists = pack.units.some((unit) => !citedUnitIds.has(unit.unitId));
      if (otherUnitExists) await repairForRelevance(toJudge.map((prop) => ({ id: prop.id, failures: ["RELEVANCE_UNRELATED"] })), false);
    }
    const relevanceLabels = {
      verdicts: toJudge.map((prop) => judged.verdicts?.find(([id]) => id === prop.id)?.[1] ?? ("none" as const)),
      combined: judged.combinedVerdict,
      failClosed: planProvider !== null && planProvider !== "gemini",
      ...(judged.verdicts === null && judged.failure ? { judgeFailure: judged.failure, ...(judged.failureName ? { judgeFailureName: judged.failureName } : {}) } : {}),
      // Which unit each judged line quoted: ids only, so an eval can say which story the planner chose. No text.
      citedUnits: toJudge.map((prop) => prop.evidence[0]?.unitId ?? null),
      citedStarts: toJudge.map((prop) => prop.evidence[0]?.charStart ?? null),
      ...(afterRepair ? { afterRepair } : {}),
    };
    if (relevant.kept.length === 0) {
      // A fail-closed plan with no verdict at all means the judge did not answer, not that the lines were off topic.
      const judgeDown = relevanceLabels.failClosed && judged.verdicts === null && toJudge.length > 0 && !afterRepair;
      // Nothing to show because the second look never answered is not the same as the stories not saying it.
      const searchFailed = judgeDown || (secondLookFailed && toJudge.length === 0);
      return await finish({ ...(searchFailed ? {} : { storyGap: true as const }), envelope: abstainEnvelope({ ...base, locale, text: searchFailed ? unavailableLine(locale) : await gapText("insufficient") }), route: decision.route, timings, suggestions: suggestQuestions(untold(pack.units), locale), models, relevance: relevanceLabels, abstainAt: toJudge.length > 0 ? "relevance" : secondLookFailed ? "plan" : "planner-abstain" });
    }
    verified = { ...verified, propositions: relevant.kept };
    const byId = new Map(styled.lines.map((line) => [line.id, line.text]));
    const presented = presentLines(verified.propositions, ctx, verified.propositions.map((prop) => byId.get(prop.id) ?? prop.text));
    const droppedFact = droppedFactIn(verified.checks);
    // The relevance judge reads the whole question against the lines that were kept. When it says they answer it and no line
    // is left partial, the planner's UNKNOWN line ("the stories do not say more") is not a gap: it would tell the listener
    // something is missing when the answer was given (found in the 2026-12-22 baseline review, F1).
    // A dropped extra line does not keep a gap when the judge says the lines that remain already answer the question.
    // After a relevance repair, that judge is the repair judge. The first verdict was about the quote that was replaced.
    const judgeCombined = afterRepair && afterRepair !== "no-plan" ? afterRepair.combined : judged.combinedVerdict;
    const settledByJudge = judgeCombined === "answers" && relevant.kept.length > 0 && !relevant.partial;
    const gap = grounded.gap || (plan.outcome === "PARTIAL" && !settledByJudge) || verified.checks.some((check) => check.gap && !settledByJudge) || (droppedFact && !settledByJudge) || relevant.partial;
    const clipUnitId = clipUnitIdFor(grounded, plan);
    // The narrator answer comes first, then at most one of her own lines (owner decision 2026-12-22). It is skipped for
    // a playback, for a visible disagreement (the framed sides already show both accounts) and when it cannot be checked.
    let composedLines: Array<{ text: string; kind: "DIRECT" | "CORROBORATED"; claimIds: string[]; evidence: VerifiedProposition["evidence"]; paraphrase?: boolean }> | null = null;
    let composedGap: string | null = null;
    let composeLabel: string | null = null;
    /** Story unit behind each presented line when the narrator answered (undefined for its own sentences). */
    let composedUnits: Array<string | undefined> | null = null;
    const conflictUnits = ctx.conflictUnitIds ?? new Set<string>();
    const hasConflict = verified.propositions.some((prop) => prop.evidence.some((item) => conflictUnits.has(item.unitId)));
    const canCompose = clipUnitId === null && !hasConflict;
    const reuse = speculative !== null && canCompose && speculative.gap === gap && sameLines(speculative.propositions, verified.propositions);
    if (speculative && !reuse) speculative.abort.abort();
    const pending = !canCompose || stop.signal.aborted ? null : reuse ? speculative : startCompose(verified.propositions, gap);
    // The narrator's sentences as answer lines and as screen and speech lines, with the quote path's speech guards.
    const leadOf = (answer: NonNullable<ComposeResult["answer"]>) => {
      const propById = new Map(verified.propositions.map((prop) => [prop.id, prop]));
      const lead = answer.sentences.map((sentence) => {
        const props = sentence.cites.map((id) => propById.get(id)!);
        return {
          text: sentence.text,
          kind: props.every((prop) => prop.kind === "DIRECT") ? ("DIRECT" as const) : ("CORROBORATED" as const),
          claimIds: [...new Set(props.flatMap((prop) => prop.claimIds))],
          evidence: props.flatMap((prop) => prop.evidence),
          paraphrase: true,
        };
      });
      // Her voice reads the narrator lines too (owner decision 2026-12-22, amending ADR 0011 section 2): they are
      // server strings that passed the checks above, never text the listener supplied. The quote path's speech
      // guards still apply: no high-risk speech, the spoken length cap, and no listener wording carried into her voice.
      const quoteTexts = verified.propositions.flatMap((prop) => prop.evidence.map((item) => item.quote));
      const speakable = (text: string) => !highRiskSpeech(text) && !exceedsSpokenCap(text) && !questionReachesSpeak(text, question, quoteTexts);
      const output = lead.map((line) =>
        speakable(line.text)
          ? { text: line.text, voice: "SPEAK" as const, speakText: line.text, caption: null, relation: null }
          : { text: line.text, voice: "TEXT_ONLY" as const, speakText: null, caption: null, relation: null },
      );
      return { lead, output };
    };
    /** Quote first: the narrator still drafting when her lines commit (ADR 0016 §12). */
    let narratorPending: SpeculativeCompose | null = null;
    if (pending && deps.deferCompose) {
      narratorPending = pending;
      composeLabel = `deferred${reuse ? "" : "/late"}`;
    } else if (pending) {
      // Only the time the turn still waits for the narrator counts; the rest ran beside relevance and style.
      const composed = await timedLocal("style", () => pending.result);
      note("answer_compose", composed?.provider ?? null, composed?.model ?? null);
      // Codes only, never text (invariant 7): which check refused the draft, and "/late" when it had to run again.
      composeLabel = `${composed?.answer ? "ok" : (composed?.rejected ?? ["call"]).join(",")}${reuse ? "" : "/late"}`;
      if (composed?.answer && !stop.signal.aborted) {
        const { lead, output } = leadOf(composed.answer);
        const quoteIndex = composed.answer.quoteId ? verified.propositions.findIndex((prop) => prop.id === composed.answer!.quoteId) : -1;
        const contentLines = presented.lines.filter((line) => !line.bridge);
        const quoteLine = quoteIndex >= 0 ? contentLines[quoteIndex] : undefined;
        const quoteProp = quoteIndex >= 0 ? verified.propositions[quoteIndex] : undefined;
        composedLines = [...lead, ...(quoteLine && quoteProp ? [{ ...quoteProp, text: quoteLine.text }] : [])];
        composedGap = composed.answer.unknown;
        presented.lines = [...output, ...(quoteLine ? [quoteLine] : [])];
        composedUnits = [...lead.map(() => undefined), ...(quoteLine && quoteProp ? [quoteProp.evidence[0]?.unitId] : [])];
        presented.usedSignature = false;
      }
    }
    // A quote kept in its own language gets a checked, labelled translation under it when one comes back in time.
    if (deps.translate && !stop.signal.aborted) {
      const label = translationCaption(locale);
      // Content lines (not bridges) follow the verified propositions in order, so each can name the story it came from.
      let content = -1;
      const contextFor = presented.lines.map((line, index) => {
        if (line.bridge) return undefined;
        content += 1;
        const unitId = composedUnits ? composedUnits[index] : verified.propositions[content]?.evidence[0]?.unitId;
        return pack.units.find((unit) => unit.unitId === unitId)?.text;
      });
      await Promise.all(
        presented.lines.map(async (line, index) => {
          if (line.bridge || line.caption?.startsWith(label)) return;
          // The line shows the quote as written, so its own text is what the reader needs translated.
          const attempt = await translateLine(line.text, contextFor[index])?.catch(() => null);
          if (attempt?.provider) note("quote_translation", attempt.provider, attempt.model);
          if (attempt?.translation) presented.lines[index] = { ...line, caption: `${translationCaption(locale)} ${attempt.translation}` };
        }),
      );
    }
    const languageLine = composedLines ? null : languageCaption(locale, answerLanguage.inListenerLanguage);
    if (languageLine && presented.lines[0] && !presented.lines[0].bridge) {
      presented.lines[0] = { ...presented.lines[0], caption: presented.lines[0].caption ?? languageLine };
    }
    const content = presented.lines.filter((line) => !line.bridge);
    const lines = composedLines
      ? composedLines.map((line, index) => (line.paraphrase ? line : { ...line, text: content[index]?.text ?? line.text }))
      : verified.propositions.map((prop, index) => ({ ...prop, text: content[index]?.text ?? prop.text }));
    const envelope = answerEnvelope({
      ...base,
      requestedMode: session.effective_mode,
      locale: composedLines ? locale : answerLanguage.locale,
      pack,
      lines,
      gap: gap && lines.length > 0,
      ...(composedGap ? { gapText: composedGap } : {}),
      clipUnitId,
      highRisk: decision.highRisk,
      textClip: grounded.textClip,
    });
    // Quote first: her lines commit now; the narrator sentences are added after them once drafted and checked. Her
    // lines keep their indices, so audio already requested for them stays right. The narrator's own gap line is not
    // used: the committed answer already says what was not found.
    let narrator: Promise<NarratorOutcome> | null = null;
    if (narratorPending) {
      const draft = narratorPending;
      if (envelope.outcome === "ANSWER" || envelope.outcome === "PARTIAL") {
        narrator = draft.result
          .then((composed): NarratorOutcome => {
            if (stop.signal.aborted) return { amendment: null, code: "aborted" };
            if (!composed?.answer) return { amendment: null, code: composed?.rejected?.length ? composed.rejected.join(",") : "none" };
            const fresh = withoutShown(composed.answer.sentences, envelope.utterances.map((item) => item.text));
            if (fresh.length === 0) return { amendment: null, code: "restated" };
            const { lead, output } = leadOf({ ...composed.answer, sentences: fresh });
            const amended = appendNarrator(envelope, pack, lead);
            return amended ? { amendment: { envelope: amended, lines: output, label: "ok" }, code: "ok" } : { amendment: null, code: "invalid" };
          })
          .catch((): NarratorOutcome => ({ amendment: null, code: "error" }));
      } else {
        draft.abort.abort();
      }
    }
    // After an answer, offer what else this pack holds (never the memory just quoted), so the talk can go on.
    const cited = new Set(envelope.utterances.flatMap((item) => item.evidence.map((ref) => ref.segmentId)));
    const suggestions =
      envelope.outcome === "ABSTAIN"
        ? suggestQuestions(untold(pack.units), locale)
        : envelope.outcome === "ANSWER" || envelope.outcome === "PARTIAL"
          ? suggestQuestions(untold(pack.units).filter((unit) => !cited.has(unit.segmentId)), locale, 2)
          : [];
    return await finish({
      envelope,
      route: decision.route,
      timings,
      suggestions,
      models,
      lines: presented.lines,
      relevance: relevanceLabels,
      ...(composeLabel ? { compose: composeLabel } : {}),
      ...(clarifyLabel ? { clarify: clarifyLabel } : {}),
      ...(narrator ? { narrator } : {}),
      usedSignature: presented.usedSignature,
      ...(envelope.outcome === "ABSTAIN" ? { abstainAt: "verified-empty" as const } : {}),
    });
  } finally {
    clearInterval(timer);
    unread.abort();
    // The answer is already saved; a lease Redis cannot take back expires there on its own.
    await deps.leases.release(claim.lease).catch(() => undefined);
  }
}


/** A narrator draft started before the relevance judge answered, with the lines and gap reading it was asked about. */
type SpeculativeCompose = {
  propositions: readonly VerifiedProposition[];
  gap: boolean;
  abort: AbortController;
  result: Promise<ComposeResult | null>;
};

/** A check that dropped a fact for a reason other than length leaves the answer short of what was asked. */
function droppedFactIn(checks: VerifyResult["checks"]): boolean {
  return checks.some((check) => !check.accepted && !check.gap && check.failures.some((code) => code !== "TOO_MANY" && code !== "TOO_LONG"));
}

function clipUnitIdFor(grounded: { clipUnitId?: string | null }, plan: AnswerPlan): string | null {
  return grounded.clipUnitId ?? (plan.outcome === "ORIGINAL_PLAYBACK" ? (plan.clipUnitId ?? null) : null);
}

/** The same propositions in the same order: the draft's cites and quote choice still point at the right lines. */
function sameLines(a: readonly VerifiedProposition[], b: readonly VerifiedProposition[]): boolean {
  return a.length === b.length && a.every((prop, index) => prop.id === b[index]?.id && prop.text === b[index]?.text);
}
