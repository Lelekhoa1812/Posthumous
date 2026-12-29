/**
 * Memory contracts (BUILD.md §5 documents, §6 memory, §6 publish pipeline). The answer side reads only what these
 * types describe: approved segments, approved claims and the retrieval units of a published snapshot.
 */
import { z } from "zod";
import {
  AssertionKindSchema,
  ClaimModalitySchema,
  ClaimPolaritySchema,
  DatePrecisionSchema,
  SensitivitySchema,
} from "@posthumous/contracts";

export const STORY_MAX_CHARS = 50_000;
export const LANGUAGES = ["en", "vi", "mixed"] as const;
export type Language = (typeof LANGUAGES)[number];

/**
 * Who said or wrote these words. SUBJECT means the keeper asserts the words are the subject's own (a letter they
 * typed up, a recording transcript). CONTRIBUTOR means the keeper tells a story about the subject in their own words.
 * The assertion stays unverified until a reviewer approves the story.
 */
export const AUTHORSHIPS = ["SUBJECT", "CONTRIBUTOR"] as const;
export type Authorship = (typeof AUTHORSHIPS)[number];

export const StoryInputSchema = z.strictObject({
  workspaceId: z.uuid(),
  subjectId: z.uuid(),
  title: z.string().trim().min(1).max(200).optional(),
  text: z.string().min(1).max(STORY_MAX_CHARS),
  language: z.enum(LANGUAGES),
  authorship: z.enum(AUTHORSHIPS),
  authorRelation: z.string().trim().min(1).max(80).optional(),
  sourceDateText: z.string().trim().min(1).max(120).optional(),
  sourceDateFrom: z.iso.date().optional(),
  sourceDateTo: z.iso.date().optional(),
  sourceDatePrecision: DatePrecisionSchema.default("UNKNOWN"),
  audienceId: z.uuid().nullable(),
  rightsAssertion: z.string().trim().min(3).max(500),
  origin: z.enum(["TYPED", "GUIDED_CAPTURE", "VOICE_SAMPLE_TRANSCRIPT", "TEXT_FILE"]).default("TYPED"),
  /** Optional contextual header (e.g. guided-capture prompt) indexed for retrieval while keeping `text` verbatim. */
  contextHeader: z.string().trim().min(1).max(300).optional(),
  /** Optional per-span contextual headers (e.g. preceding interviewer turn on transcripts) mapped to segments by char offset. */
  segmentContextHeaders: z
    .array(
      z.strictObject({
        charStart: z.number().int().nonnegative(),
        charEnd: z.number().int().positive(),
        header: z.string().trim().min(1).max(300),
      }),
    )
    .optional(),
});
export type StoryInput = z.input<typeof StoryInputSchema>;

/** A segment cut from a source text. Offsets index into the exact original text, never into a normalised copy. */
export type SegmentDraft = {
  seq: number;
  kind: "PARAGRAPH" | "UTTERANCE" | "CAPTURE_ANSWER";
  charStart: number;
  charEnd: number;
  nativeText: string;
  speakerLabel?: string | null;
  startMs?: number | null;
  endMs?: number | null;
};

/** One word from a speech-to-text pass. Offsets are found in the transcript string, not invented. */
export type ScribeWord = {
  text: string;
  speakerId?: string | null;
  speakerLabel?: string | null;
  startMs: number;
  endMs: number;
};

/** `segmentText` options. Native text stays the original slice. Token bounds apply after the cut. */
export type SegmentTextOptions = {
  mode?: "prose" | "transcript";
  kind?: "PARAGRAPH" | "CAPTURE_ANSWER";
  scribeWords?: readonly ScribeWord[];
  maxTokens?: number;
  minTokens?: number;
};

/**
 * Model output for one bounded source span. The model proposes; code validates. `quote` must be an exact substring
 * of the span; the server computes offsets itself and rejects any candidate whose quote is absent.
 */
export const ClaimCandidateSchema = z.strictObject({
  statement: z.string().min(3).max(400),
  predicate: z.string().min(2).max(64),
  object: z.strictObject({ type: z.enum(["entity", "literal", "interval"]), value: z.string().min(1).max(300) }),
  quote: z.string().min(2).max(600),
  speaker: z.enum(["SUBJECT", "OTHER", "UNCLEAR"]),
  polarity: ClaimPolaritySchema,
  modality: ClaimModalitySchema,
  validFrom: z.string().max(10).nullable(),
  validTo: z.string().max(10).nullable(),
  timePrecision: DatePrecisionSchema,
  sensitivity: SensitivitySchema,
  entities: z.array(z.string().min(1).max(120)).max(12),
});
export type ClaimCandidate = z.infer<typeof ClaimCandidateSchema>;

/**
 * An event the model proposes from claims in the same span. `claimIndexes` point at positions in the reply's own
 * `claims` array. The model never supplies dates: code takes an event's dates from its linked, validated claims,
 * so an undated claim leaves the event undated.
 */
export const EventCandidateSchema = z.strictObject({
  title: z.string().trim().min(2).max(200),
  eventType: z.string().trim().min(2).max(64),
  claimIndexes: z.array(z.number().int().nonnegative()).min(1).max(40),
});
export type EventCandidate = z.infer<typeof EventCandidateSchema>;

/** `events` is optional, so a reply without it stays valid. */
export const ExtractionOutputSchema = z.strictObject({
  claims: z.array(ClaimCandidateSchema).max(40),
  events: z.array(EventCandidateSchema).max(20).optional(),
});
export type ExtractionOutput = z.infer<typeof ExtractionOutputSchema>;

/** A candidate that passed code validation, ready to persist as a PENDING claim with one supporting evidence row. */
export type ValidatedClaim = ClaimCandidate & {
  segmentId: string;
  quoteCharStart: number;
  quoteCharEnd: number;
  assertionKind: z.infer<typeof AssertionKindSchema>;
  rejectedReasons?: never;
};

export type RejectedCandidate = { candidate: unknown; reasons: string[] };

/** Review: one decision per claim; the story text itself is approved or rejected as a whole. */
export const StoryDecisionSchema = z.strictObject({
  workspaceId: z.uuid(),
  subjectId: z.uuid(),
  assetId: z.uuid(),
  approveText: z.boolean(),
  claims: z
    .array(
      z.strictObject({
        claimId: z.uuid(),
        decision: z.enum(["APPROVE", "REJECT", "RESTRICT"]),
        correctedStatement: z.string().min(3).max(400).optional(),
      }),
    )
    .max(200),
  /** One decision per PENDING event linked to this story's claims. Required, like the claim decisions. */
  events: z
    .array(
      z.strictObject({
        eventId: z.uuid(),
        decision: z.enum(["APPROVE", "REJECT", "RESTRICT"]),
      }),
    )
    .max(200)
    .default([]),
  note: z.string().max(500).optional(),
});
export type StoryDecision = z.input<typeof StoryDecisionSchema>;

/** One retrieval unit as compiled into a snapshot. The answer side reads these through RLS as the viewer. */
export type CompiledUnit = {
  unitKind: "SEGMENT_WINDOW" | "CLAIM" | "CAPTURE_ANSWER";
  sourceSegmentIds: string[];
  claimIds: string[];
  text: string;
  /** Optional contextual header indexed for FTS/embeddings while keeping `text` 100 % verbatim (G2). */
  contextHeader?: string | null;
  /** sha256 hex of the NFC form of `text` (or `embeddingTextForUnit` when `contextHeader` is present). */
  textSha256: string;
  sensitivity: "NORMAL" | "RESTRICTED" | "HIGH_RISK";
  language: string | null;
  audienceId: string | null;
  timeFrom: string | null;
  timeTo: string | null;
  authoredBySubject: boolean;
};

export type SnapshotBuildResult = {
  snapshotId: string;
  version: number;
  units: number;
  /** Units whose vector came from the embedder. */
  embedded: number;
  /** Units whose vector was copied from an older unit with the same text hash and model. */
  embeddingCopyHits: number;
  embeddingModelId: string;
  integrity: { ok: boolean; failures: string[] };
};

/** Result of storing one story. `replayed` means the same subject and content hash already had an asset. */
export type AddStoryResult = {
  assetId: string;
  assetVersionId: string;
  blobId: string;
  derivativeId: string;
  segmentIds: string[];
  jobId: string;
  contentSha256: string;
  replayed: boolean;
};

/** Counts from one extraction run. Reason keys are codes. They never carry source text. */
export type ExtractionRunResult = {
  assetId: string;
  jobId: string;
  claims: number;
  rejected: number;
  rejectionReasons: Record<string, number>;
  latencyMs: number[];
  replayed: boolean;
};

export type ReviewClaimFlag = "HIGH_RISK" | "CONTRADICTS" | "DUPLICATE";

export type ReviewSegmentView = {
  segmentId: string;
  seq: number;
  kind: string;
  charStart: number | null;
  charEnd: number | null;
  nativeText: string;
  speakerLabel: string | null;
  reviewState: string;
  authoredBySubject: boolean;
  attributionState: string;
};

export type ReviewClaimView = {
  claimId: string;
  statement: string;
  predicate: string;
  polarity: string;
  modality: string;
  sensitivity: string;
  assertionKind: string;
  reviewState: string;
  quote: string | null;
  quoteCharStart: number | null;
  quoteCharEnd: number | null;
  segmentId: string | null;
  flags: ReviewClaimFlag[];
};

export type ReviewEventView = {
  eventId: string;
  title: string;
  eventType: string;
  dateFrom: string | null;
  dateTo: string | null;
  datePrecision: string;
  reviewState: string;
  claimIds: string[];
};

/** One story a reviewer can accept or reject, with the candidate claims still attached to quotes. */
export type ReviewStory = {
  assetId: string;
  state: string;
  title: string | null;
  authorship: string | null;
  authorRelation: string | null;
  language: string | null;
  origin: string | null;
  text: string;
  segments: ReviewSegmentView[];
  claims: ReviewClaimView[];
  events: ReviewEventView[];
};

export type ReviewList = { subjectId: string; stories: ReviewStory[] };

export type StoryDecisionResult = {
  assetId: string;
  state: "APPROVED" | "REJECTED";
  policyEpoch: number;
  claimIds: string[];
};

/** A steward hides an approved claim and tombstones the answer units that cite it. */
export const RestrictClaimSchema = z.strictObject({
  workspaceId: z.uuid(),
  subjectId: z.uuid(),
  claimId: z.uuid(),
  note: z.string().max(500).optional(),
});
export type RestrictClaimInput = z.input<typeof RestrictClaimSchema>;

export type RestrictClaimResult = {
  claimId: string;
  reviewState: "RESTRICTED";
  tombstoned: number;
  policyEpoch: number;
};

export type PublishResult = {
  snapshotId: string;
  subjectId: string;
  version: number;
  policyEpoch: number;
  replayed: boolean;
};

/**
 * Idiolect (BUILD.md §6 "Style is separate from factual knowledge"). Built only from approved subject-authored
 * segments. Every feature carries the segment ids it came from. A feature without enough evidence is omitted,
 * never guessed. Nothing here is a biographical fact.
 */
export const StyleFeatureSchema = z.strictObject({
  text: z.string().min(1).max(120),
  count: z.number().int().positive(),
  evidenceSegmentIds: z.array(z.uuid()).min(1).max(20),
});

export const StyleProfileSchema = z.strictObject({
  locale: z.string().min(2).max(10),
  relationshipScope: z.uuid().nullable(),
  sampleWords: z.number().int().nonnegative(),
  sampleSegments: z.number().int().nonnegative(),
  signaturePhrases: z.array(StyleFeatureSchema).max(30),
  fillers: z.array(StyleFeatureSchema).max(20),
  discourseMarkers: z.array(StyleFeatureSchema).max(20),
  addressTerms: z.array(StyleFeatureSchema).max(20),
  selfReference: z.array(StyleFeatureSchema).max(10),
  sentenceLength: z.strictObject({ meanWords: z.number().nonnegative(), p50Words: z.number().nonnegative(), p90Words: z.number().nonnegative() }).nullable(),
  contractionRate: z.number().min(0).max(1).nullable(),
  questionRate: z.number().min(0).max(1).nullable(),
  exclamationRate: z.number().min(0).max(1).nullable(),
  speech: z
    .strictObject({
      wordsPerMinute: z.number().positive().nullable(),
      pauseRatio: z.number().min(0).max(1).nullable(),
      sampleSeconds: z.number().nonnegative(),
    })
    .nullable(),
  codeSwitching: z.strictObject({ languages: z.array(z.string()).max(4), switchesPer100Words: z.number().nonnegative() }).nullable(),
  fidelity: z.enum(["NONE", "LOW", "MEDIUM", "HIGH"]),
  evidenceManifestSha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export type StyleProfile = z.infer<typeof StyleProfileSchema>;
