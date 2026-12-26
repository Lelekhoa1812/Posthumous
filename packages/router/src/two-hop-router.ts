import { z } from "zod";

/**
 * A two-hop question has exactly two answerable parts: the first part identifies
 * a person or referent, and the second asks something about that referent.
 */
export interface TwoHopQuestionInput {
  requestId: string;
  question: string;
  locale: string;
}

/** A trap produced by the router when a two-hop walk cannot safely continue. */
export interface RouterTrap {
  kind: "no_person" | "ambiguous_person" | "wrong_person" | "blocked_reference";
  reason: string;
  part?: number;
  recovery?: string;
}

/** Output of routing a two-hop question: both resolved hops, the subject person,
 *  the rewritten second question, the final answer, and any trap that stopped
 *  the walk. */
export interface TwoHopRouterOutput {
  hops: Array<{
    part: number;
    unitId: string | null;
    excerpt: string | null;
    matchedBy: string | null;
    confidence?: number;
  }>;
  person: {
    personId: string | null;
    name: string | null;
    relationship: string | null;
    confidence?: number;
  };
  secondQuestion: string | null;
  finalAnswer: string | null;
  trap: RouterTrap | null;
}

/** The answer pipeline's two-hop resolution result, injected as a callback so
 *  the router stays free of a circular dependency on @posthumous/answer. */
export interface ResolveTwoHop {
  (input: {
    question: string;
    locale: string;
    deadlineMs?: number;
    signal?: AbortSignal;
  }): Promise<{
    first: {
      unitId: string | null;
      excerpt: string | null;
      matchedBy: string | null | undefined;
      confidence?: number | null;
      person?: {
        personId: string | null;
        name: string | null;
        relationship: string | null;
        confidence?: number | null;
      } | null;
    };
    second: {
      unitId: string | null;
      excerpt: string | null;
      matchedBy: string | null | undefined;
      confidence?: number | null;
    } | null;
    pack?: {
      finalAnswer?: string | null;
      units?: Array<{ unitId: string; text: string; hop?: "first" | "second" }>;
    } | null;
    trap?: { kind: string; reason: string; part?: number } | null;
  }>;
}

function trap(kind: RouterTrap["kind"], reason: string, part?: number): RouterTrap {
  return { kind, reason, part, recovery: undefined };
}

const TRAP_KINDS: readonly RouterTrap["kind"][] = [
  "no_person",
  "ambiguous_person",
  "wrong_person",
  "blocked_reference",
];

function part0Trap(reason: string): RouterTrap {
  return trap("no_person", reason, 0);
}

function part1Trap(reason: string): RouterTrap {
  return trap("no_person", reason, 1);
}

/** Convert an answer-pipeline trap into a router trap. */
function toRouterTrap(
  pipelineTrap: { kind: string; reason: string; part?: number } | null | undefined,
  part?: number,
): RouterTrap | null {
  if (!pipelineTrap) return null;
  return trap(pipelineTrap.kind as RouterTrap["kind"], pipelineTrap.reason, pipelineTrap.part ?? part ?? 0);
}

/**
 * Route a two-hop question through the answer pipeline with trap checks.
 *
 * The caller injects `resolveTwoHop` (from @posthumous/answer) so the router
 * never imports the answer package directly, avoiding a circular dependency.
 */
export async function routeTwoHop(
  input: { question: TwoHopQuestionInput; deadlineMs?: number; signal?: AbortSignal },
  resolveTwoHop: ResolveTwoHop,
): Promise<TwoHopRouterOutput> {
  const parsed = z
    .strictObject({
      requestId: z.string().uuid(),
      question: z.string().trim().min(1).max(500),
      locale: z.string(),
    })
    .safeParse(input.question);

  if (!parsed.success) {
    return {
      hops: [],
      person: { personId: null, name: null, relationship: null },
      secondQuestion: null,
      finalAnswer: null,
      trap: part0Trap("Invalid two-hop question input. Provide a valid question and locale."),
    };
  }

  const { question, locale } = parsed.data;

  let resolution: Awaited<ReturnType<ResolveTwoHop>>;
  try {
    resolution = await resolveTwoHop({
      question,
      locale,
      deadlineMs: input.deadlineMs,
      signal: input.signal,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Two-hop resolution failed.";
    return {
      hops: [],
      person: { personId: null, name: null, relationship: null },
      secondQuestion: null,
      finalAnswer: null,
      trap: part0Trap(reason),
    };
  }

  const firstPart = resolution.first;
  const secondPart = resolution.second;

  // Trap check: if the pipeline already flagged a trap, surface it.
  if (resolution.trap) {
    return {
      hops: [],
      person: { personId: null, name: null, relationship: null },
      secondQuestion: null,
      finalAnswer: null,
      trap: trap(resolution.trap.kind as RouterTrap["kind"], resolution.trap.reason, resolution.trap.part),
    };
  }

  // Trap check: no person resolved in the first hop.
  if (!firstPart?.person?.name && !firstPart?.unitId) {
    return {
      hops: [],
      person: { personId: null, name: null, relationship: null },
      secondQuestion: null,
      finalAnswer: null,
      trap: part1Trap("The first part of the question did not identify a person."),
    };
  }

  // Trap check: first hop resolved but the second hop cannot be answered about that person.
  if (!secondPart) {
    return {
      hops: [],
      person: {
        personId: firstPart.person?.personId ?? null,
        name: firstPart.person?.name ?? null,
        relationship: firstPart.person?.relationship ?? null,
        confidence: firstPart.person?.confidence ?? undefined,
      },
      secondQuestion: null,
      finalAnswer: null,
      trap: part1Trap("No line about the resolved person could be found for the second part."),
    };
  }

  const person = {
    personId: firstPart.person?.personId ?? null,
    name: firstPart.person?.name ?? null,
    relationship: firstPart.person?.relationship ?? null,
    confidence: firstPart.person?.confidence ?? undefined,
  };

  const secondQuestion = null;

  const hops = [
    {
      part: 0,
      unitId: firstPart.unitId,
      excerpt: firstPart.excerpt,
      matchedBy: firstPart.matchedBy ?? null,
      confidence: firstPart.confidence ?? undefined,
    },
    {
      part: 1,
      unitId: secondPart.unitId,
      excerpt: secondPart.excerpt,
      matchedBy: secondPart.matchedBy ?? null,
      confidence: secondPart.confidence ?? undefined,
    },
  ];

  const finalAnswer = resolution.pack?.finalAnswer ?? null;

  return {
    hops,
    person,
    secondQuestion,
    finalAnswer,
    trap: null,
  };
}

export { routeTwoHop as default };
