/**
 * Voice talk handler for two-hop questions.
 *
 * A two-hop question ("Who was the card written for, and when was that person born?") names a person only through its
 * first part. This handler routes the question through the two-hop router, applies wrong-person blocking before
 * retrieval (the subject's own birth/wedding/job lines must not be served for another named person), and surfaces any
 * trap that stops the walk so no final answer is served when the person cannot be resolved safely.
 *
 * Errors use the same ServiceError codes as the other talk voice handlers.
 */
import { routeTwoHop, type TwoHopRouterOutput } from "@posthumous/router";
import {
  TwoHopQuestionSchema,
  type TwoHopQuestion,
  type Trap,
} from "@posthumous/contracts";
import { personBlock, type PersonBlockInput } from "@posthumous/answer";
import { ServiceError } from "./errors";
import { getTalkGate, loadSession } from "./talk";
import type { ServiceActor } from "./types";

export type TalkVoiceTwoHopTrap = { kind: string; reason: string; part?: number } | null;

/** The answer pipeline's two-hop resolution, injected so this handler never
 *  needs to assemble an EvidencePack itself. Provided by the talk layer that
 *  already retrieves a pack for the turn. */
export interface TalkVoiceTwoHopResolveTwoHop {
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

/** Input to the two-hop voice talk handler. */
export interface TalkVoiceTwoHopInput {
  sessionId: string;
  question: string;
  locale: string;
  deadlineMs?: number;
  signal?: AbortSignal;
  /** The memorial subject's name, when known. Used for wrong-person blocking. */
  subjectName?: string | null;
  /** Persons the question names, in the order they appear. */
  namedPersons?: readonly string[];
  /** The viewer's name, used for self-as-viewer trap detection. */
  viewerName?: string | null;
}

/** Output of routing a two-hop voice question. */
export interface TalkVoiceTwoHopOutput {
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
  trap: TalkVoiceTwoHopTrap;
  /** True when a pre-retrieval wrong-person block prevented the answer. */
  blocked: boolean;
  blockReason: string | null;
}

/** Pre-retrieval wrong-person block: the subject's own milestone lines are never served for another named person. */
function blockIfWrongPerson(input: {
  subjectName: string | null;
  namedPersons: readonly string[];
  question: string;
}): { blocked: boolean; blockReason: string | null } {
  const block: PersonBlockInput = {
    subjectName: input.subjectName ?? null,
    namedPersons: input.namedPersons ?? [],
    question: input.question,
  };
  const verdict = personBlock(block);
  if (verdict.kind === "block") {
    return { blocked: true, blockReason: "OTHER_PERSON" };
  }
  return { blocked: false, blockReason: null };
}

/** Convert a contracts trap into the handler's trap shape. */
function toHandlerTrap(trap: Trap | null): TalkVoiceTwoHopTrap {
  if (!trap) return null;
  return { kind: trap.kind, reason: trap.reason, part: trap.part ?? undefined };
}

/**
 * Route a two-hop voice question through the answer pipeline with wrong-person blocking.
 *
 * `resolveTwoHop` is injected by the talk layer (which already retrieves a pack
 * for the turn), so this handler never assembles an EvidencePack itself.
 *
 * Refusal codes: talk_closed / talk_unpublished (gate); turn_unknown; voice_not_permitted (ABAC);
 * wrong-person blocked via personBlock before retrieval; any router trap is surfaced in `trap` and no final answer
 * is served when the walk cannot complete safely.
 */
export async function talkVoiceTwoHop(
  actor: ServiceActor,
  input: TalkVoiceTwoHopInput,
  resolveTwoHop: TalkVoiceTwoHopResolveTwoHop = async () => ({
    first: { unitId: null, excerpt: null, matchedBy: null },
    second: null,
    trap: { kind: "no_person", reason: "Two-hop resolution not wired.", part: 0 },
  }),
): Promise<TalkVoiceTwoHopOutput> {
  const session = await loadSession(actor, input.sessionId);
  const gate = await getTalkGate(actor, { subjectId: session.subject_id });
  if (gate.state === "unpublished") throw new ServiceError("forbidden", "talk_unpublished");
  if (gate.state !== "open") throw new ServiceError("forbidden", "talk_closed");

  const parsed = TwoHopQuestionSchema.safeParse({ requestId: input.sessionId, question: input.question, locale: input.locale });
  if (!parsed.success) {
    return {
      hops: [],
      person: { personId: null, name: null, relationship: null },
      secondQuestion: null,
      finalAnswer: null,
      trap: { kind: "no_person", reason: "Invalid two-hop question input.", part: 0 },
      blocked: false,
      blockReason: null,
    };
  }

  // Wrong-person block before any retrieval: the subject's own birth/wedding/job lines must not be
  // served as if they belonged to another named person.
  const block = blockIfWrongPerson({
    subjectName: input.subjectName ?? null,
    namedPersons: input.namedPersons ?? [],
    question: input.question,
  });
  if (block.blocked) {
    return {
      hops: [],
      person: { personId: null, name: null, relationship: null },
      secondQuestion: null,
      finalAnswer: null,
      trap: { kind: "wrong_person", reason: "The question names another person for a subject milestone line; answer dropped.", part: 0 },
      blocked: true,
      blockReason: block.blockReason,
    };
  }

  let output: TwoHopRouterOutput;
  try {
    output = await routeTwoHop(
      {
        question: parsed.data,
        deadlineMs: input.deadlineMs,
        signal: input.signal,
      },
      resolveTwoHop,
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Two-hop resolution failed.";
    return {
      hops: [],
      person: { personId: null, name: null, relationship: null },
      secondQuestion: null,
      finalAnswer: null,
      trap: { kind: "no_person", reason, part: 0 },
      blocked: false,
      blockReason: null,
    };
  }

  const trap = toHandlerTrap(output.trap ?? null);

  return {
    hops: output.hops,
    person: output.person,
    secondQuestion: output.secondQuestion,
    finalAnswer: output.finalAnswer,
    trap,
    blocked: false,
    blockReason: null,
  };
}

export { talkVoiceTwoHop as default };
