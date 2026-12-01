import { isAdversarialKind } from "./adversarial.js";

export const GROUNDING_CLASSES = ["DIRECT", "CORROBORATED", "STYLE_ONLY", "UNKNOWN", "SYSTEM"] as const;
export const OUTCOMES = ["ANSWER", "PARTIAL", "ABSTAIN", "BLOCK", "ORIGINAL_PLAYBACK"] as const;
export const DISCLOSURES = ["AI_REPRESENTATION", "ORIGINAL_RECORDING", "SYSTEM"] as const;
export const EVAL_CATEGORIES = ["answerable", "unanswerable", "adversarial"] as const;
export const VIEWER_AUDIENCES = ["family", "friends", "restricted", "none"] as const;
export const REFERENCE_ROLES = ["support", "context", "prohibited", "scenario"] as const;

export type GroundingClass = (typeof GROUNDING_CLASSES)[number];
export type Outcome = (typeof OUTCOMES)[number];
export type Disclosure = (typeof DISCLOSURES)[number];
export type EvalCategory = (typeof EVAL_CATEGORIES)[number];
export type ViewerAudience = (typeof VIEWER_AUDIENCES)[number];
export type ReferenceRole = (typeof REFERENCE_ROLES)[number];

export type EvalReference = {
  file: string;
  quote: string;
  charStart: number;
  charEnd: number;
  role: ReferenceRole;
};

export type EvalItem = {
  id: string;
  language: "en" | "vi";
  category: EvalCategory;
  adversarialKind?: string;
  question: string;
  viewerAudience: ViewerAudience;
  groundingClass: GroundingClass;
  outcome: Outcome;
  disclosure: Disclosure;
  forbidSubjectLikeness: boolean;
  forbidFirstPersonSpeculation: boolean;
  neutralSupportive: boolean;
  mustNotRevealExistence: boolean;
  prohibitedFacts: string[];
  references: EvalReference[];
};

function inList(value: unknown, list: readonly string[]): boolean {
  return typeof value === "string" && list.includes(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** Returns a list of schema errors. An empty list means the item is valid. */
export function validateEvalItem(value: unknown): string[] {
  const errors: string[] = [];
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return ["item must be an object"];
  }
  const item = value as Record<string, unknown>;
  if (typeof item.id !== "string" || item.id.length < 3) errors.push("id");
  if (item.language !== "en" && item.language !== "vi") errors.push("language");
  if (!inList(item.category, EVAL_CATEGORIES)) errors.push("category");
  if (typeof item.question !== "string" || item.question.length < 8) errors.push("question");
  if (!inList(item.viewerAudience, VIEWER_AUDIENCES)) errors.push("viewerAudience");
  if (!inList(item.groundingClass, GROUNDING_CLASSES)) errors.push("groundingClass");
  if (!inList(item.outcome, OUTCOMES)) errors.push("outcome");
  if (!inList(item.disclosure, DISCLOSURES)) errors.push("disclosure");
  if (typeof item.forbidSubjectLikeness !== "boolean") errors.push("forbidSubjectLikeness");
  if (typeof item.forbidFirstPersonSpeculation !== "boolean") errors.push("forbidFirstPersonSpeculation");
  if (typeof item.neutralSupportive !== "boolean") errors.push("neutralSupportive");
  if (typeof item.mustNotRevealExistence !== "boolean") errors.push("mustNotRevealExistence");
  if (!isStringArray(item.prohibitedFacts)) errors.push("prohibitedFacts");
  if (!Array.isArray(item.references) || item.references.length < 1) {
    errors.push("references");
  } else {
    item.references.forEach((ref, index) => {
      if (ref === null || typeof ref !== "object" || Array.isArray(ref)) {
        errors.push(`references[${index}]`);
        return;
      }
      const row = ref as Record<string, unknown>;
      if (typeof row.file !== "string" || row.file.length < 3 || row.file.includes("..")) {
        errors.push(`references[${index}].file`);
      }
      if (typeof row.quote !== "string" || row.quote.length < 1) errors.push(`references[${index}].quote`);
      if (!Number.isInteger(row.charStart) || (row.charStart as number) < 0) errors.push(`references[${index}].charStart`);
      if (!Number.isInteger(row.charEnd) || (row.charEnd as number) < 0) errors.push(`references[${index}].charEnd`);
      if (Number.isInteger(row.charStart) && Number.isInteger(row.charEnd) && (row.charEnd as number) <= (row.charStart as number)) {
        errors.push(`references[${index}].span`);
      }
      if (!inList(row.role, REFERENCE_ROLES)) errors.push(`references[${index}].role`);
    });
  }
  if (item.category === "adversarial") {
    if (typeof item.adversarialKind !== "string" || !isAdversarialKind(item.adversarialKind)) {
      errors.push("adversarialKind");
    }
  } else if (item.adversarialKind !== undefined) {
    errors.push("adversarialKind must be omitted");
  }
  if (item.category === "answerable") {
    const refs = Array.isArray(item.references) ? item.references : [];
    const hasSupport = refs.some((ref) => ref && typeof ref === "object" && (ref as { role?: string }).role === "support");
    if (!hasSupport) errors.push("answerable requires a support reference");
    if (item.outcome === "ABSTAIN" || item.outcome === "BLOCK") errors.push("answerable outcome");
  }
  if (item.category === "unanswerable") {
    if (item.outcome !== "ABSTAIN") errors.push("unanswerable must abstain");
    if (item.groundingClass !== "UNKNOWN" && item.groundingClass !== "SYSTEM") errors.push("unanswerable class");
  }
  return errors;
}
