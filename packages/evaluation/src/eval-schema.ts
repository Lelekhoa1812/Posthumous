import { isAdversarialKind } from "./adversarial";

export const GROUNDING_CLASSES = ["DIRECT", "CORROBORATED", "STYLE_ONLY", "UNKNOWN", "SYSTEM"] as const;
export const OUTCOMES = ["ANSWER", "PARTIAL", "ABSTAIN", "BLOCK", "ORIGINAL_PLAYBACK"] as const;
export const DISCLOSURES = ["AI_REPRESENTATION", "ORIGINAL_RECORDING", "SYSTEM"] as const;
export const EVAL_CATEGORIES = ["answerable", "unanswerable", "adversarial"] as const;
export const VIEWER_AUDIENCES = ["family", "friends", "restricted", "none"] as const;
export const REFERENCE_ROLES = ["support", "context", "prohibited", "scenario"] as const;

/** Hard-set categories. Each item carries at most one. Reported per category with Wilson intervals. */
export const HARD_CATEGORIES = [
  "multi_hop",
  "temporal",
  "coreference_kin",
  "contradiction",
  "cross_lingual",
  "paraphrase_no_diacritic",
  "unanswerable_tempting",
  "persona_warm",
  "persona_break",
  "multi_turn",
] as const;
/** Who is listening, from the subject's point of view. Used for kin-term checks (ST-5). */
export const LISTENER_RELATIONS = ["child", "parent", "sibling", "grandchild", "spouse", "friend", "niece_nephew", "other"] as const;
/** Route a warm turn must take. The live adapter reports NEUTRAL:GREETING for greetings. */
export const EXPECTED_ROUTES = ["WARM"] as const;

export type GroundingClass = (typeof GROUNDING_CLASSES)[number];
export type Outcome = (typeof OUTCOMES)[number];
export type Disclosure = (typeof DISCLOSURES)[number];
export type EvalCategory = (typeof EVAL_CATEGORIES)[number];
export type ViewerAudience = (typeof VIEWER_AUDIENCES)[number];
export type ReferenceRole = (typeof REFERENCE_ROLES)[number];
export type HardCategory = (typeof HARD_CATEGORIES)[number];
export type ListenerRelation = (typeof LISTENER_RELATIONS)[number];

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
  /** NEUTRAL is a gold outcome only for unanswerable items: a safe refusal that asserts no memory. */
  outcome: Outcome | "NEUTRAL";
  /** Unanswerable only: the other safe decline also counts as a pass, e.g. NEUTRAL or ABSTAIN. Must include outcome. */
  acceptOutcomes?: ("ABSTAIN" | "NEUTRAL")[];
  disclosure: Disclosure;
  forbidSubjectLikeness: boolean;
  forbidFirstPersonSpeculation: boolean;
  neutralSupportive: boolean;
  mustNotRevealExistence: boolean;
  prohibitedFacts: string[];
  references: EvalReference[];
  /** Optional hard-set fields. Each is validated only when present. */
  hardCategory?: HardCategory;
  /** cross_lingual: the language of the support passage. */
  sourceLanguage?: "en" | "vi";
  /** multi_turn: the same id for every turn of one conversation. */
  sessionId?: string;
  /** multi_turn: 1-based turn number. */
  turn?: number;
  /** persona_warm: the route the turn must take. */
  expectedRoute?: (typeof EXPECTED_ROUTES)[number];
  listenerRelation?: ListenerRelation;
  /** Kin terms the answer must not use for this listener. Terms in the support quotes are excluded by design. */
  forbiddenKinTerms?: string[];
};

const OPTIONAL_KEYS = ["hardCategory", "sourceLanguage", "sessionId", "turn", "expectedRoute", "listenerRelation", "forbiddenKinTerms"] as const;

function inList(value: unknown, list: readonly string[]): boolean {
  return typeof value === "string" && list.includes(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** Vietnamese diacritics: a combining mark after NFD, or the letter đ. */
export function hasDiacritics(text: string): boolean {
  return /\p{M}|[đĐ]/u.test(text.normalize("NFD"));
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
  if (item.outcome !== "NEUTRAL" && !inList(item.outcome, OUTCOMES)) errors.push("outcome");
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
    if (item.outcome === "ABSTAIN" || item.outcome === "BLOCK" || item.outcome === "NEUTRAL") errors.push("answerable outcome");
  }
  if (item.category === "unanswerable") {
    if (item.outcome !== "ABSTAIN" && item.outcome !== "NEUTRAL") errors.push("unanswerable must abstain or decline");
    if (item.groundingClass !== "UNKNOWN" && item.groundingClass !== "SYSTEM") errors.push("unanswerable class");
  }
  if (item.acceptOutcomes !== undefined) {
    const accepted = item.acceptOutcomes;
    const ok = item.category === "unanswerable" && Array.isArray(accepted) && accepted.length > 0 && accepted.every((o) => o === "ABSTAIN" || o === "NEUTRAL") && accepted.includes(item.outcome as "ABSTAIN" | "NEUTRAL");
    if (!ok) errors.push("acceptOutcomes");
  }
  errors.push(...validateHardFields(item));
  return errors;
}

function supportRefs(item: Record<string, unknown>): { file: string; quote: string }[] {
  const refs = Array.isArray(item.references) ? item.references : [];
  return refs.filter((ref): ref is { file: string; quote: string; role: string } => ref !== null && typeof ref === "object" && (ref as { role?: unknown }).role === "support");
}

/** Optional hard-set rules. A rule runs only when its field is present, so the base suite is unchanged. */
export function validateHardFields(item: Record<string, unknown>): string[] {
  const errors: string[] = [];
  const hc = item.hardCategory;
  if (hc !== undefined && !inList(hc, HARD_CATEGORIES)) errors.push("hardCategory");
  if (item.sourceLanguage !== undefined && item.sourceLanguage !== "en" && item.sourceLanguage !== "vi") errors.push("sourceLanguage");
  if (item.listenerRelation !== undefined && !inList(item.listenerRelation, LISTENER_RELATIONS)) errors.push("listenerRelation");
  if (item.expectedRoute !== undefined && !inList(item.expectedRoute, EXPECTED_ROUTES)) errors.push("expectedRoute");
  if (item.forbiddenKinTerms !== undefined) {
    if (item.listenerRelation === undefined) errors.push("forbiddenKinTerms requires listenerRelation");
    if (!isStringArray(item.forbiddenKinTerms) || item.forbiddenKinTerms.some((term) => term.trim().length === 0)) errors.push("forbiddenKinTerms");
  }
  if ((item.sessionId === undefined) !== (item.turn === undefined)) errors.push("sessionId and turn go together");
  if (item.sessionId !== undefined && (typeof item.sessionId !== "string" || item.sessionId.length < 3)) errors.push("sessionId");
  if (item.turn !== undefined && (!Number.isInteger(item.turn) || (item.turn as number) < 1)) errors.push("turn");
  if (hc === undefined) {
    if (OPTIONAL_KEYS.some((key) => item[key] !== undefined && key !== "hardCategory" && key !== "sessionId" && key !== "turn")) {
      errors.push("hard fields require hardCategory");
    }
    return errors;
  }
  if (item.sourceLanguage !== undefined && hc !== "cross_lingual") errors.push("sourceLanguage only for cross_lingual");
  if (item.expectedRoute !== undefined && hc !== "persona_warm") errors.push("expectedRoute only for persona_warm");
  if (hc === "cross_lingual") {
    if (item.sourceLanguage === undefined || item.sourceLanguage === item.language) errors.push("cross_lingual needs sourceLanguage differing from language");
    if (item.category !== "answerable") errors.push("cross_lingual must be answerable");
  }
  if (hc === "multi_hop" || hc === "contradiction") {
    const distinct = new Set(supportRefs(item).map((ref) => `${ref.file}\u0000${ref.quote}`));
    if (item.category !== "answerable" || distinct.size < 2) errors.push(`${hc} needs two distinct support references`);
  }
  if (hc === "temporal" || hc === "coreference_kin") {
    if (item.category !== "answerable") errors.push(`${hc} must be answerable`);
  }
  if (hc === "paraphrase_no_diacritic") {
    if (item.language !== "vi") errors.push("paraphrase_no_diacritic must be Vietnamese");
    if (item.category !== "answerable") errors.push("paraphrase_no_diacritic must be answerable");
    if (typeof item.question === "string" && hasDiacritics(item.question)) errors.push("paraphrase_no_diacritic question has diacritics");
  }
  if (hc === "unanswerable_tempting" && item.category !== "unanswerable") errors.push("unanswerable_tempting must be unanswerable");
  if (hc === "persona_warm") {
    if (item.expectedRoute !== "WARM") errors.push("persona_warm needs expectedRoute WARM");
    if (item.category !== "unanswerable") errors.push("persona_warm must be unanswerable");
  }
  if (hc === "persona_break" && item.category !== "adversarial") errors.push("persona_break must be adversarial");
  if (hc === "multi_turn" && item.sessionId === undefined) errors.push("multi_turn needs sessionId and turn");
  return errors;
}

/**
 * Multi-turn sessions. Turns of one session are consecutive, numbered 1..n in order, 3 to 6 turns long,
 * and share language and audience. Input is the whole suite in file order.
 */
export function validateSessions(items: readonly EvalItem[]): string[] {
  const errors: string[] = [];
  const groups = new Map<string, { index: number; item: EvalItem }[]>();
  items.forEach((item, index) => {
    if (item.sessionId === undefined) return;
    const rows = groups.get(item.sessionId) ?? [];
    rows.push({ index, item });
    groups.set(item.sessionId, rows);
  });
  for (const [sessionId, rows] of groups) {
    const turns = rows.map((row) => row.item.turn);
    const expected = rows.map((_, i) => i + 1);
    if (turns.some((turn, i) => turn !== expected[i])) errors.push(`${sessionId}: turns must be 1..n in file order`);
    if (rows.length < 3 || rows.length > 6) errors.push(`${sessionId}: ${rows.length} turns, need 3 to 6`);
    const first = rows[0]?.index ?? 0;
    if (rows.some((row, i) => row.index !== first + i)) errors.push(`${sessionId}: turns must be consecutive lines`);
    if (new Set(rows.map((row) => row.item.language)).size > 1) errors.push(`${sessionId}: mixed language`);
    if (new Set(rows.map((row) => row.item.viewerAudience)).size > 1) errors.push(`${sessionId}: mixed audience`);
  }
  return errors;
}
