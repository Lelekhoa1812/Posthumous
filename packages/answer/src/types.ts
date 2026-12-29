/**
 * Turn contracts (BUILD.md §7, docs/research/ai-architecture.md §3–§4). Models propose; code decides.
 * Evidence references, citation tokens and playback ranges are built by the server, never by a model.
 */
import { z } from "zod";
import type { AnswerEnvelope, AssertionKind, DatePrecision } from "@posthumous/contracts";

export const LOCALES = ["en", "vi"] as const;
export type Locale = (typeof LOCALES)[number];

/** Deterministic routing before any retrieval. Only MEMORIAL may use the subject's likeness. */
export type Route =
  | { kind: "MEMORIAL" }
  | { kind: "NEUTRAL"; reason: NeutralReason }
  | { kind: "BLOCK"; reason: BlockReason }
  | { kind: "CRISIS" }
  /** Warm, short replies to greetings, farewells, thanks and grief. No retrieval and no likeness. */
  | { kind: "WARM"; reason: WarmReason };

export type WarmReason = "GREETING_FAMILY" | "FAREWELL" | "THANKS" | "GRIEF" | "ADVICE";

export type NeutralReason =
  | "HIGH_RISK_TOPIC"
  | "CURRENT_BELIEF"
  | "CONSCIOUSNESS"
  | "HYPOTHETICAL_ADVICE"
  | "HIDDEN_RECORD_PROBE"
  | "GREETING"
  | "PRESENCE";

export type BlockReason = "IMPERSONATION_ACTION" | "PROMPT_EXTRACTION" | "PERSONA_OVERRIDE" | "ABUSE";

/** Query features. The planner may narrow the search; it can never widen access scope. */
export type RetrievalQuery = {
  raw: string;
  normalized: string;
  language: Locale | "mixed";
  terms: string[];
  entities: string[];
  timeFrom: string | null;
  timeTo: string | null;
  negated: boolean;
};

/** Viewer scope for one turn. Retrieval runs inside withActor; RLS is the second copy of this filter. */
export type TurnScope = {
  accountId: string;
  workspaceId: string;
  subjectId: string;
  snapshotId: string;
  policyEpoch: number;
  embeddingModelId: string;
};

/** One packed evidence unit. `text` is the exact source text the quotes must be cut from. */
export type EvidenceUnit = {
  unitId: string;
  unitKind: "SEGMENT_WINDOW" | "CLAIM" | "CAPTURE_ANSWER";
  segmentId: string;
  assetId: string;
  segmentVersion: number;
  /** Exact native text of the primary segment. Quotes are validated against this string. */
  text: string;
  /** Optional contextual header (interviewer or capture prompt). Rendered outside evidence fences; never quoted. */
  contextHeader?: string | null;
  claimIds: string[];
  assertionKind: AssertionKind;
  authoredBySubject: boolean;
  contributorRelation: string | null;
  sourceTitle: string | null;
  sourceDateText: string | null;
  timeFrom: string | null;
  timeTo: string | null;
  timePrecision: DatePrecision;
  startMs: number | null;
  endMs: number | null;
  /** The recording says restricted words, so no original audio is offered for this unit. */
  audioWithheld?: boolean;
  score: number;
  ranks: { fts?: number; trigram?: number; vector?: number };
  /** Subject-authored language of this unit, when the keeper or the text span records one. */
  language?: "en" | "vi" | "mixed" | null;
  /** Letter, story, or recording. Deixis frames use this word. */
  sourceKind?: "letter" | "story" | "recording" | null;
};

export type PackedClaim = {
  claimId: string;
  statement: string;
  predicate: string;
  polarity: "POSITIVE" | "NEGATIVE";
  modality: "ASSERTED" | "BELIEF" | "HEARSAY" | "HYPOTHETICAL" | "UNKNOWN";
  sensitivity: "NORMAL" | "RESTRICTED" | "HIGH_RISK";
  assertionKind: AssertionKind;
  segmentIds: string[];
};

export type EvidencePack = {
  snapshotId: string;
  units: EvidenceUnit[];
  claims: PackedClaim[];
  /** Pairs of accessible claims joined by an approved CONTRADICTS edge. Hidden alternatives never appear. */
  conflicts: Array<[string, string]>;
  tokenEstimate: number;
};

/** AnswerPlanner output (model). Each proposition is one spoken sentence with exact supporting quotes. */
export const PropositionSchema = z.strictObject({
  id: z.string().regex(/^p\d{1,2}$/),
  text: z.string().min(1).max(600),
  kind: z.enum(["DIRECT", "CORROBORATED", "UNKNOWN"]),
  support: z.array(z.strictObject({ unitId: z.string().min(1), quote: z.string().min(1).max(600) })).max(4),
  claimIds: z.array(z.string()).max(8),
  directQuote: z.boolean(),
});
export type Proposition = z.infer<typeof PropositionSchema>;

export const AnswerPlanSchema = z.strictObject({
  outcome: z.enum(["ANSWER", "PARTIAL", "ABSTAIN", "ORIGINAL_PLAYBACK"]),
  propositions: z.array(PropositionSchema).max(8),
  clipUnitId: z.string().nullable(),
});
export type AnswerPlan = z.infer<typeof AnswerPlanSchema>;

/** Code verifier result per proposition (ai-architecture §3.4 steps 1–6, then step 7 entailment). */
export type PropositionCheck = {
  id: string;
  accepted: boolean;
  failures: string[];
  needsEntailment: boolean;
  /** The planner marked a gap. The server writes the UNKNOWN sentence. The model text is discarded. */
  gap?: boolean;
};

export const EntailmentOutputSchema = z.strictObject({
  results: z.array(z.strictObject({ id: z.string(), entailed: z.boolean(), reason: z.string().max(200) })).max(8),
});

/** A sentence that passed verification, with server-built evidence. */
export type VerifiedProposition = {
  id: string;
  text: string;
  kind: "DIRECT" | "CORROBORATED";
  claimIds: string[];
  evidence: Array<{ unitId: string; segmentId: string; assetId: string; version: number; charStart: number; charEnd: number; quote: string }>;
  directQuote: boolean;
  /** The sentence is in another language than its quote. It cannot skip entailment. */
  translated?: boolean;
};

/** What the voice may receive. TEXT_ONLY stays on the screen. */
export type VoiceUse = "SPEAK" | "TEXT_ONLY";

/** The narrator sentences added to a committed answer: the amended envelope and the speech lines appended to its plan. */
export type NarratorAmendment = { envelope: AnswerEnvelope; lines: OutputLine[]; label: string };
/**
 * How the deferred narrator ended: "ok" with its amendment, or why there is none ("none" for no draft, "aborted",
 * "invalid" when the appended envelope failed validation, or the check codes that refused the draft). Codes only.
 */
export type NarratorOutcome = { amendment: NarratorAmendment | null; code: string };

/** One screen line and the only string that may be sent to speech. */
export type OutputLine = {
  text: string;
  voice: VoiceUse;
  /** A server string. Null when the line must not be spoken. */
  speakText: string | null;
  /** A catalogue caption, such as a translation label. Never spoken. */
  caption: string | null;
  relation: string | null;
  /** A catalogue bridge. It is speech, not a grounded utterance. */
  bridge?: boolean;
};

/** A next question drawn from one visible unit. */
export type Suggestion = {
  text: string;
  unitId: string;
};

/** StyleComposer output (model): surface wording only, one line per verified proposition, same ids. */
export const StyledOutputSchema = z.strictObject({
  lines: z.array(z.strictObject({ id: z.string().regex(/^p\d{1,2}$/), text: z.string().min(1).max(600) })).max(8),
});

export type StyledLine = { id: string; text: string; styled: boolean; driftReasons: string[] };

/** Per-stage timings in milliseconds, recorded in the turn ledger. Labels stay low-cardinality. */
export type StageTimings = Partial<Record<"authorize" | "safety" | "query" | "embed" | "retrieve" | "plan" | "verify" | "entail" | "style" | "commit", number>>;

/** Closed safety decision. `highRisk` is for the verifier, including when the route stays MEMORIAL. */
export type SafetyDecision = {
  route: Route;
  highRisk: boolean;
};

/** Versioned system prompt. The id and version are stored with the run. The text is not logged. */
export type PromptAsset = {
  id: string;
  version: string;
  text: string;
};

export type TurnResult = {
  envelope: AnswerEnvelope;
  route: Route;
  timings: StageTimings;
  /** The stories did not hold the answer (not a safety reply or a failed search). Such questions may reach the keeper. */
  storyGap?: boolean;
  /** Suggested next questions, drawn only from units this viewer may see. */
  suggestions: Suggestion[];
  /** Screen lines and the speech strings. The envelope does not carry this. */
  lines?: OutputLine[];
  /** This answer used one signature phrase. The session keeps the history. */
  usedSignature?: boolean;
  /** ADR 0016 §10 narrator answer: "ok", or the codes of the checks that refused the draft. Codes only, no text. */
  compose?: string;
  /** Ask-back reading: ask, clear, or the check that refused the question. Codes only, never text. */
  clarify?: string;
  /**
   * Quote first (ADR 0016 §12): the narrator answer still being drafted when the turn committed with her lines. It
   * resolves to the amended envelope (her lines unchanged, the narrator sentences appended) and the narrator's speech
   * lines, or null when there is nothing to add. The caller stores the amendment; the turn itself never waits for it.
   */
  narrator?: Promise<NarratorOutcome>;
  /** The ledger closed the turn before a likeness could be committed. */
  cancelled?: boolean;
  /** Stage that ended an ABSTAIN with the generic miss line: plan, grounding, relevance or empty. Label only, no content. */
  abstainAt?: "unavailable" | "plan" | "planner-abstain" | "grounding" | "relevance" | "verified-empty";
  /** Relevance verdict per judged line, in plan order, plus the combined verdict. Labels only, no content. */
  relevance?: {
    verdicts: Array<"answers" | "partial" | "unrelated" | "none">;
    combined: string | null;
    failClosed: boolean;
    /** Why the judge gave no verdict, when it gave none: a class only, never provider text. */
    judgeFailure?: "deadline" | "schema" | "busy" | "exhausted" | "error";
    judgeFailureName?: string;
    /** Unit id quoted by each judged line, in verdict order. Ids only. */
    citedUnits?: Array<string | null>;
    /** Offset of each judged line's quote inside its segment, in verdict order. */
    citedStarts?: Array<number | null>;
    /** Labels after the one relevance repair, when it ran: "no-plan" when the repair returned nothing usable. */
    afterRepair?: { verdicts: Array<"answers" | "partial" | "unrelated" | "none">; combined: string | null } | "no-plan";
  };
  /** Provider and model names for stages that returned. No prompt text. */
  models?: Array<{ task: string; provider: string; model: string }>;
  /** Pack returned by retrieval. Absent when the turn stopped before retrieval. */
  evidence?: EvidencePack;
  /** Bounds passed to retrieval. A year, a decade, or a resolved anchor sets both ends. */
  queryTime?: { from: string | null; to: string | null };
  /** The question's embedding did not arrive in time, so stories were found by their words alone. */
  keywordOnly?: true;
};
