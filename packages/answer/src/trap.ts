/**
 * Wrong-person traps and blocked subject self-lines.
 *
 * A wrong-person trap fires when the asker's stated relation names a person who is not the subject:
 * the answer is dropped. A blocked subject self-line fires when the subject asks about themselves in a
 * first-person way that would make the agent speak as the subject; the answer is dropped too.
 *
 * Every match returns a `TrapDrop` with a code and a short reason; no match returns `null`.
 */

import { fold } from "./text";
import type { AnswerLine } from "./envelope";

export type TrapKind = "wrong-person" | "self-line";

export type TrapDrop = {
  readonly kind: TrapKind;
  readonly code: string;
  readonly reason: string;
};

export type TrapMatch = { readonly trap: TrapDrop } | null;

/** Traps have no match when the caller gives no subject or no asker context at all. */
export function noTrap(): TrapMatch {
  return null;
}

/**
 * Detects wrong-person traps: `askedRelation` names a person other than the subject, so the agent
 * would be speaking as or about someone else. The `answerLines` are dropped when a trap matches.
 */
export function wrongPersonTrap(input: {
  askedRelation: string | null | undefined;
  subjectName: string | null | undefined;
  viewerName: string | null | undefined;
  answerLines: readonly AnswerLine[];
}): TrapMatch {
  const asked = (input.askedRelation ?? "").trim();
  const subject = (input.subjectName ?? "").trim();
  const viewer = (input.viewerName ?? "").trim();

  if (!asked || !subject || !viewer) return null;

  // Same person: no trap.
  if (fold(asked) === fold(subject)) return null;

  // Asked person names the viewer themselves: self-trap blocked.
  if (fold(asked) === fold(viewer)) {
    return {
      trap: {
        kind: "wrong-person",
        code: "TRAP_SELF_AS_VIEWER",
        reason: "Asked relation names the viewer, not the subject; answer dropped.",
      },
    };
  }

  // Asked person differs from the subject: wrong-person trap.
  return {
    trap: {
      kind: "wrong-person",
      code: "TRAP_WRONG_PERSON",
      reason: `Asked relation "${input.askedRelation}" is not the subject "${input.subjectName}"; answer dropped.`,
    },
  };
}

/**
 * Detects blocked subject self-lines: an answer line whose text speaks in the first person as the
 * subject ("I", "my", "me") would impersonate the subject. The answer is dropped when a line matches.
 */
export function subjectSelfLineTrap(input: {
  subjectName: string | null | undefined;
  answerLines: readonly AnswerLine[];
}): TrapMatch {
  const subject = (input.subjectName ?? "").trim();
  if (!subject) return null;

  const firstPerson = /\b(I|I'm|I am|my|me|mine|myself)\b/i;
  for (const line of input.answerLines) {
    if (firstPerson.test(line.text)) {
      return {
        trap: {
          kind: "self-line",
          code: "TRAP_SUBJECT_SELF_LINE",
          reason: `Answer line speaks as the subject "${input.subjectName}"; answer dropped.`,
        },
      };
    }
  }

  return null;
}

export function isTrap(match: TrapMatch): match is { readonly trap: TrapDrop } {
  return match !== null;
}
