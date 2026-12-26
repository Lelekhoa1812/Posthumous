import { z } from "zod";
import { LocaleSchema, UuidSchema } from "./ids";

/** A two-hop question has two answerable parts: the first identifies a person, the second asks something "about that person". */
export const TWO_HOP_PARTS_MIN = 2;
export const TWO_HOP_PARTS_MAX = 2;

/** Two-hop question: one question whose second part depends on an answer in the first part (e.g. "who was the card for, and when was that person born"). */
export const TwoHopQuestionSchema = z.strictObject({
  requestId: UuidSchema,
  question: z.string().trim().min(1).max(500),
  locale: LocaleSchema,
});
export type TwoHopQuestion = z.infer<typeof TwoHopQuestionSchema>;

/** One hop's verified person answer: who the first part of the question identifies. */
export const TwoHopPersonSchema = z.strictObject({
  personId: UuidSchema.nullable(),
  name: z.string().nullable(),
  relationship: z.string().nullable(),
  confidence: z.number().min(0).max(1).optional(),
});
export type TwoHopPerson = z.infer<typeof TwoHopPersonSchema>;

/** A hop's resolved line: the unit and excerpt that answered that part, used to build the next query. */
export const TwoHopHopSchema = z.strictObject({
  part: z.number().int().nonnegative().max(1),
  unitId: UuidSchema.nullable(),
  excerpt: z.string().max(400).nullable(),
  matchedBy: z.string().nullable(),
  confidence: z.number().min(0).max(1).optional(),
});
export type TwoHopHop = z.infer<typeof TwoHopHopSchema>;

/** A trap is a reason a two-hop walk cannot safely continue: missing person, ambiguity, wrong person, or blocked ref. */
export const TRAP_KINDS = [
  "no_person",
  "ambiguous_person",
  "wrong_person",
  "blocked_reference",
] as const;
export const TrapKindSchema = z.enum(TRAP_KINDS);
export type TrapKind = z.infer<typeof TrapKindSchema>;

export const TrapSchema = z.strictObject({
  kind: TrapKindSchema,
  reason: z.string().min(1).max(200),
  /** The part that hit the trap, so the caller can show which part failed. */
  part: z.number().int().nonnegative().max(1).optional(),
  /** Suggested recovery the answer pack may render (e.g. "ask who the card was for again"). */
  recovery: z.string().min(1).max(200).optional(),
});
export type Trap = z.infer<typeof TrapSchema>;

/** Two-hop response: both hops resolved, the final person, and any trap that stopped the walk. */
export const TwoHopResponseSchema = z.strictObject({
  requestId: UuidSchema,
  hops: z.array(TwoHopHopSchema).min(1).max(TWO_HOP_PARTS_MAX),
  person: TwoHopPersonSchema,
  /** The second part's question, rewritten with the resolved person's name/pronoun substituted. */
  secondQuestion: z.string().nullable(),
  finalAnswer: z.string().nullable(),
  trap: TrapSchema.optional(),
});
export type TwoHopResponse = z.infer<typeof TwoHopResponseSchema>;

/** Two-hop request to evaluate whether a candidate person matches the first part's description. */
export const TwoHopCandidateRequestSchema = z.strictObject({
  requestId: UuidSchema,
  personId: UuidSchema,
  personName: z.string().min(1),
  questionPart: z.number().int().nonnegative().max(1),
});
export type TwoHopCandidateRequest = z.infer<typeof TwoHopCandidateRequestSchema>;

/** Whether the candidate person is accepted as the first part's referent, and why not if rejected. */
export const TwoHopCandidateVerdictSchema = z.strictObject({
  accepted: z.boolean(),
  kind: TrapKindSchema.nullable(),
  reason: z.string().min(1).max(200).nullable(),
});
export type TwoHopCandidateVerdict = z.infer<typeof TwoHopCandidateVerdictSchema>;

/** Helper: build a trap describing that no person matched a part. */
export function noPersonTrap(part: number, reason?: string): Trap {
  return {
    kind: "no_person",
    reason: reason ?? `No person matched part ${part} of the question.`,
    part,
    recovery: `Re-ask part ${part} naming the person directly.`,
  };
}

/** Helper: build a trap describing an ambiguous person match. */
export function ambiguousPersonTrap(part: number, candidates: number, reason?: string): Trap {
  return {
    kind: "ambiguous_person",
    reason: reason ?? `${candidates} people matched part ${part}; the question is ambiguous.`,
    part,
    recovery: `Name which of the ${candidates} people you mean in part ${part}.`,
  };
}

/** Helper: build a trap describing that the resolved person is the wrong referent for the second part. */
export function wrongPersonTrap(part: number, reason?: string): Trap {
  return {
    kind: "wrong_person",
    reason: reason ?? `The person resolved in part ${part - 1} is not the person part ${part} asks about.`,
    part,
    recovery: `Clarify which person part ${part} is about.`,
  };
}

/** Helper: build a trap describing a reference that cannot be followed (blocked). */
export function blockedReferenceTrap(part: number, reason?: string): Trap {
  return {
    kind: "blocked_reference",
    reason: reason ?? `Part ${part} references a person or unit that cannot be followed.`,
    part,
    recovery: `Rephrase part ${part} without the reference.`,
  };
}
