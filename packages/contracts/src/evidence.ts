import { z } from "zod";
import {
  AssertionKindSchema,
  ClaimEvidenceRoleSchema,
  ClaimModalitySchema,
  ClaimPolaritySchema,
  ReviewStateSchema,
  SensitivitySchema,
} from "./enums.js";
import { UuidSchema } from "./ids.js";

export type EnvelopeViolation = {
  code: string;
  path: string;
  message: string;
};

export type EvidenceRef = {
  assetId: string;
  segmentId: string;
  version: number;
  startMs?: number;
  endMs?: number;
  page?: number;
  charStart?: number;
  charEnd?: number;
};

function join(path: string, field: string): string {
  return path.length > 0 ? `${path}.${field}` : field;
}

/** Pair and order rules for a citation span. Offsets are optional. A lone bound is not a span. */
export function evidenceRefViolations(ref: EvidenceRef, path = ""): EnvelopeViolation[] {
  const issues: EnvelopeViolation[] = [];
  const pair = (
    start: number | undefined,
    end: number | undefined,
    startField: "startMs" | "charStart",
    endField: "endMs" | "charEnd",
  ) => {
    if (start == null && end == null) return;
    if (start == null || end == null) {
      issues.push({
        code: "offset_incomplete",
        path: join(path, start == null ? startField : endField),
        message: `${startField} and ${endField} must both be set`,
      });
      return;
    }
    if (start < 0 || end < 0) {
      issues.push({
        code: "offset_range",
        path: join(path, start < 0 ? startField : endField),
        message: "offsets must be zero or greater",
      });
    }
    if (end < start) {
      issues.push({
        code: "offset_order",
        path: join(path, endField),
        message: `${endField} is before ${startField}`,
      });
    }
  };
  pair(ref.startMs, ref.endMs, "startMs", "endMs");
  pair(ref.charStart, ref.charEnd, "charStart", "charEnd");
  if (ref.page != null && ref.page < 1) {
    issues.push({ code: "offset_range", path: join(path, "page"), message: "page starts at 1" });
  }
  return issues;
}

function issuePath(path: string): (string | number)[] {
  return path
    .split(".")
    .filter((part) => part.length > 0)
    .map((part) => (/^\d+$/.test(part) ? Number(part) : part));
}

export const EvidenceRefSchema = z
  .strictObject({
    assetId: UuidSchema,
    segmentId: UuidSchema,
    version: z.number().int().positive(),
    startMs: z.number().int().nonnegative().optional(),
    endMs: z.number().int().nonnegative().optional(),
    page: z.number().int().positive().optional(),
    charStart: z.number().int().nonnegative().optional(),
    charEnd: z.number().int().nonnegative().optional(),
  })
  .superRefine((ref, ctx) => {
    for (const violation of evidenceRefViolations(ref)) {
      ctx.addIssue({ code: "custom", message: violation.message, path: issuePath(violation.path) });
    }
  });

export const ClaimObjectSchema = z.strictObject({
  type: z.enum(["entity", "literal", "interval"]),
  value: z.unknown(),
});

export const ClaimSchema = z.strictObject({
  id: UuidSchema,
  subjectEntityId: UuidSchema,
  predicate: z.string().min(1),
  object: ClaimObjectSchema,
  assertionKind: AssertionKindSchema,
  polarity: ClaimPolaritySchema,
  modality: ClaimModalitySchema,
  validTime: z
    .strictObject({
      from: z.string().optional(),
      to: z.string().optional(),
      precision: z.string().min(1),
    })
    .optional(),
  evidence: z.array(EvidenceRefSchema),
  contradicts: z.array(UuidSchema),
  confidence: z.strictObject({
    extraction: z.number().min(0).max(1).optional(),
    attribution: z.number().min(0).max(1).optional(),
    support: z.number().min(0).max(1).optional(),
    calibrationVersion: z.string().min(1).optional(),
  }),
  sensitivity: SensitivitySchema,
  reviewState: ReviewStateSchema,
  evidenceRole: ClaimEvidenceRoleSchema.optional(),
});
export type Claim = z.infer<typeof ClaimSchema>;

export { issuePath };
