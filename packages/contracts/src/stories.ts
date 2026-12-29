import { z } from "zod";
import { UuidSchema } from "./ids";

/** One sitting. The keeper can stop and come back. The rest of the queue waits. */
export const STORY_BATCH = 10;

export const STORY_PAGE_DEFAULT_LIMIT = 30;
export const STORY_PAGE_MAX_LIMIT = 100;

export function clampStoryPage(opts?: { limit?: number; offset?: number }): { limit: number; offset: number } {
  const rawLimit = opts?.limit;
  const limit =
    typeof rawLimit === "number" && Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(STORY_PAGE_MAX_LIMIT, Math.floor(rawLimit)))
      : STORY_PAGE_DEFAULT_LIMIT;
  const rawOffset = opts?.offset;
  const offset =
    typeof rawOffset === "number" && Number.isFinite(rawOffset)
      ? Math.max(0, Math.floor(rawOffset))
      : 0;
  return { limit, offset };
}

export const STORY_ADD_ROLES = ["OWNER", "SUBJECT", "EXECUTOR", "CONTRIBUTOR"] as const;
export const STORY_REVIEW_ROLES = ["OWNER", "SUBJECT", "EXECUTOR", "REVIEWER"] as const;
export const STORY_PUBLISH_ROLES = ["OWNER", "EXECUTOR"] as const;

const ADD = new Set<string>(STORY_ADD_ROLES);
const REVIEW = new Set<string>(STORY_REVIEW_ROLES);
const PUBLISH = new Set<string>(STORY_PUBLISH_ROLES);

export const StoryPhaseSchema = z.enum(["reading", "ready", "kept", "left_out", "failed"]);
export type StoryPhase = z.infer<typeof StoryPhaseSchema>;

export type StoryAccess = { add: boolean; review: boolean; publish: boolean; enter: boolean };

/** Listener (VIEWER) has no story role, so the pages stay closed. */
export function storyAccess(roles: readonly string[]): StoryAccess {
  const add = roles.some((role) => ADD.has(role));
  const review = roles.some((role) => REVIEW.has(role));
  const publish = roles.some((role) => PUBLISH.has(role));
  return { add, review, publish, enter: add || review || publish };
}

export type StoryCounts = { failed: number; ready: number; reading: number; kept: number };

export type NextKeeperAction = "retry" | "review" | "publish" | "add" | "wait" | "rest";

/** One next step for the story list. A failure comes before a new story. */
export function nextKeeperAction(access: StoryAccess, counts: StoryCounts): NextKeeperAction {
  if (counts.failed > 0 && (access.add || access.review)) return "retry";
  if (counts.ready > 0 && access.review) return "review";
  if (counts.reading > 0) return "wait";
  if (counts.kept > 0 && access.publish) return "publish";
  if (access.add) return "add";
  return "rest";
}

/**
 * Real asset and job states. REVIEW_REQUIRED means extraction finished.
 * A failed job stays failed until the keeper asks again.
 */
export function storyPhase(assetState: string, jobState: string | null): StoryPhase {
  if (assetState === "APPROVED") return "kept";
  if (assetState === "REJECTED") return "left_out";
  if (assetState === "REVIEW_REQUIRED") return "ready";
  if (
    assetState === "FAILED" ||
    jobState === "FAILED_RETRYABLE" ||
    jobState === "FAILED_PERMANENT" ||
    jobState === "POLICY_HOLD"
  ) {
    return "failed";
  }
  return "reading";
}

export type ReviewFactInput = {
  claimId: string;
  statement: string;
  quote: string | null;
  quoteCharStart: number | null;
  quoteCharEnd: number | null;
  assertionKind: string;
  sensitivity: string;
  reviewState: string;
  flags: readonly string[];
};

export type ReviewFactView = {
  claimId: string;
  statement: string;
  quote: string | null;
  quoteStart: number | null;
  quoteEnd: number | null;
  familyWords: boolean;
  sensitive: boolean;
  disagrees: boolean;
  repeats: boolean;
  reviewState: string;
};

/** Pending facts only. A contributor story is never the subject's own words. */
export function mapReviewFacts(authorship: string | null, claims: readonly ReviewFactInput[]): ReviewFactView[] {
  const contributor = authorship === "CONTRIBUTOR";
  return claims
    .filter((claim) => claim.reviewState === "PENDING")
    .map((claim) => ({
      claimId: claim.claimId,
      statement: claim.statement,
      quote: claim.quote,
      quoteStart: claim.quoteCharStart,
      quoteEnd: claim.quoteCharEnd,
      familyWords: contributor || claim.assertionKind !== "SUBJECT_DIRECT",
      sensitive: claim.sensitivity === "HIGH_RISK" || claim.flags.includes("HIGH_RISK"),
      disagrees: claim.flags.includes("CONTRADICTS"),
      repeats: claim.flags.includes("DUPLICATE"),
      reviewState: claim.reviewState,
    }));
}

/** Offsets win when they still match the story. Otherwise find the quote in the text. */
export function quoteRange(
  text: string,
  start: number | null,
  end: number | null,
  quote: string | null,
): { start: number; end: number } | null {
  if (start != null && end != null && start >= 0 && end > start && end <= text.length) {
    if (!quote || text.slice(start, end) === quote) return { start, end };
  }
  if (!quote || quote.length < 2) return null;
  const at = text.indexOf(quote);
  if (at < 0) return null;
  return { start: at, end: at + quote.length };
}

/** Approve-all stays off until every fact on this story has been shown. */
export function approveAllReady(seenClaimIds: readonly string[], claimIds: readonly string[]): boolean {
  if (claimIds.length === 0) return false;
  const seen = new Set(seenClaimIds);
  return claimIds.every((id) => seen.has(id));
}

export type ReviewOutcome = "kept" | "left_out" | "corrected" | "private" | "corrected_private";

export function reviewOutcome(input: {
  approveText: boolean;
  claims: readonly { decision: string; correctedStatement?: string }[];
}): ReviewOutcome {
  const corrected = input.claims.some((claim) => Boolean(claim.correctedStatement) && claim.decision !== "REJECT");
  const hidden = input.claims.some((claim) => claim.decision === "RESTRICT");
  if (corrected && hidden) return "corrected_private";
  if (corrected) return "corrected";
  if (hidden) return "private";
  return input.approveText ? "kept" : "left_out";
}

const EN_COUNT = [
  "no",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
] as const;

const VI_COUNT = [
  "không",
  "một",
  "hai",
  "ba",
  "bốn",
  "năm",
  "sáu",
  "bảy",
  "tám",
  "chín",
  "mười",
  "mười một",
  "mười hai",
  "mười ba",
  "mười bốn",
  "mười lăm",
  "mười sáu",
  "mười bảy",
  "mười tám",
  "mười chín",
  "hai mươi",
] as const;

/** Small counts as words. Larger counts stay numerals. Zero is "no" / "không". */
export function countWord(count: number, locale: "en" | "vi"): string {
  const safe = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const words = locale === "vi" ? VI_COUNT : EN_COUNT;
  return words[safe] ?? String(safe);
}

export const AddStoryRequestSchema = z.strictObject({
  title: z.string().trim().min(1).max(200).optional(),
  text: z.string().trim().min(1).max(50_000),
  language: z.enum(["en", "vi", "mixed"]),
  authorship: z.enum(["SUBJECT", "CONTRIBUTOR"]),
  authorRelation: z.string().trim().min(1).max(80).optional(),
  sourceDateText: z.string().trim().min(1).max(120).optional(),
  audienceId: z.uuid().nullable(),
  rightsConfirmed: z.literal(true),
});
export type AddStoryRequest = z.infer<typeof AddStoryRequestSchema>;

export const StoryClaimItemSchema = z.strictObject({
  id: UuidSchema,
  text: z.string(),
  state: z.enum(["PENDING", "APPROVED", "REJECTED", "RESTRICTED"]),
  canRestrict: z.boolean(),
});
export type StoryClaimItem = z.infer<typeof StoryClaimItemSchema>;

export const StoryCardSchema = z.strictObject({
  assetId: UuidSchema,
  title: z.string().nullable(),
  phase: StoryPhaseSchema,
  authorship: z.enum(["SUBJECT", "CONTRIBUTOR"]).nullable(),
  language: z.string().nullable(),
  claims: z.array(StoryClaimItemSchema).optional(),
});
export type StoryCard = z.infer<typeof StoryCardSchema>;

export const StoryDeskSchema = z.strictObject({
  stories: z.array(StoryCardSchema),
  audiences: z.array(z.strictObject({ id: UuidSchema, name: z.string() })),
  access: z.strictObject({
    add: z.boolean(),
    review: z.boolean(),
    publish: z.boolean(),
    enter: z.boolean(),
  }),
  counts: z.strictObject({
    failed: z.number().int().nonnegative(),
    ready: z.number().int().nonnegative(),
    reading: z.number().int().nonnegative(),
    kept: z.number().int().nonnegative(),
    leftOut: z.number().int().nonnegative(),
  }),
  attentionAssetId: UuidSchema.nullable(),
  shared: z.boolean(),
  privateFacts: z.number().int().nonnegative(),
  hasMore: z.boolean().optional(),
  nextOffset: z.number().int().nonnegative().nullable().optional(),
});
export type StoryDesk = z.infer<typeof StoryDeskSchema>;

export const SubmitStoryResponseSchema = StoryCardSchema.extend({ replayed: z.boolean() });
export type SubmitStoryResponse = z.infer<typeof SubmitStoryResponseSchema>;

export const StoryReviewRequestSchema = z.strictObject({
  approveText: z.boolean(),
  claims: z
    .array(
      z.strictObject({
        claimId: UuidSchema,
        decision: z.enum(["APPROVE", "REJECT", "RESTRICT"]),
        correctedStatement: z.string().trim().min(3).max(400).optional(),
      }),
    )
    .max(200),
  events: z
    .array(z.strictObject({ eventId: UuidSchema, decision: z.enum(["APPROVE", "REJECT", "RESTRICT"]) }))
    .max(200)
    .optional(),
  note: z.string().max(500).optional(),
});
export type StoryReviewRequest = z.infer<typeof StoryReviewRequestSchema>;

export const StoryReviewResultSchema = z.strictObject({
  assetId: UuidSchema,
  state: z.enum(["APPROVED", "REJECTED"]),
  outcome: z.enum(["kept", "left_out", "corrected", "private", "corrected_private"]),
});
export type StoryReviewResult = z.infer<typeof StoryReviewResultSchema>;

export const RestrictClaimRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  note: z.string().max(500).optional(),
});
export type RestrictClaimRequest = z.infer<typeof RestrictClaimRequestSchema>;

export const StorySnapshotPreviewSchema = z.strictObject({
  snapshotId: UuidSchema.nullable(),
  passages: z.number().int().nonnegative(),
  facts: z.number().int().nonnegative(),
  privateFacts: z.number().int().nonnegative(),
  integrityOk: z.boolean(),
  failures: z.array(z.string()).max(20),
});
export type StorySnapshotPreview = z.infer<typeof StorySnapshotPreviewSchema>;

export type ReviewFactViewBatch = {
  assetId: string;
  title: string | null;
  authorship: "SUBJECT" | "CONTRIBUTOR" | null;
  authorRelation: string | null;
  text: string;
  facts: ReviewFactView[];
  /** PENDING events proposed from this story's facts. */
  events?: ReviewEventItem[];
};

export type ReviewEventItem = { eventId: string; title: string; date: string | null };

export type ApprovedStoryClaims = {
  assetId: string;
  title: string | null;
  claims: StoryClaimItem[];
};

export type StoryReviewDesk = {
  stories: ReviewFactViewBatch[];
  waiting: number;
  approvedStories?: ApprovedStoryClaims[];
};
