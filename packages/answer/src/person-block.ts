/**
 * Person block.
 *
 * A listener's question must not be answered with the subject's own life lines — birth, wedding, job — when the
 * question names another person. Those lines belong to the subject of this memorial and are never served as if they
 * belonged to someone else. This keeps one memorial's subject from being spoken through for another named person.
 *
 * The check is deterministic and runs before retrieval: it names the subject of this pack and the persons the question
 * names, then blocks when they differ and the question asks for a personal milestone line (born, married, wedding, job,
 * work, occupation, career).
 */
import { fold } from "./text";

/** The personal milestone categories this block guards. */
export type PersonBlockKind = "birth" | "wedding" | "job";

export type PersonBlockVerdict =
  | { kind: "allow"; reason: null }
  | { kind: "block"; reason: "OTHER_PERSON"; subject: string | null; named: string | null };

/** What the caller tells the block about this turn: the subject of the memorial and any persons named in the question. */
export type PersonBlockInput = {
  /** The subject of this memorial (owner of the birth, wedding, job lines). Null when not known. */
  subjectName: string | null;
  /** Persons the question names, in the order they appear. */
  namedPersons: readonly string[];
  /** The question text, used to detect a milestone ask. */
  question: string;
};

const BIRTH_WORDS = new Set(["born", "birth", "sinh", "ngày sinh", "sinh ngày", "đến đời", "ra đời"]);
const WEDDING_WORDS = new Set(["wedding", "married", "marry", "cưới", "kết hôn"]);
const JOB_WORDS = new Set(["job", "work", "career", "occupation", "làm", "nghề", "công việc", "vị trí"]);

/** Folded milestone tokens, so ASR output without marks matches too. */
const MILESTONE = new Set([
  ...BIRTH_WORDS,
  ...WEDDING_WORDS,
  ...JOB_WORDS,
]);

/** The question names at least one person who is not the subject of this memorial. */
function namesOtherPerson(input: PersonBlockInput): string | null {
  if (!input.subjectName) return null;
  const subjectFold = fold(input.subjectName);
  for (const named of input.namedPersons) {
    const folded = fold(named);
    if (!folded) continue;
    if (folded !== subjectFold) return named;
  }
  return null;
}

/** Does the question ask for a personal milestone line of the subject (born, married, job)? */
function asksMilestone(question: string): boolean {
  const folded = fold(question).replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
  const words = folded.split(" ").filter(Boolean);
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i] ?? "";
    if (MILESTONE.has(word)) return true;
    // Two-word Vietnamese milestone phrases.
    if (i + 1 < words.length) {
      const pair = `${word} ${words[i + 1] ?? ""}`;
      if (MILESTONE.has(pair)) return true;
    }
  }
  return false;
}

/**
 * Blocks serving the subject's own birth, wedding, or job line for another named person.
 * Returns allow when there is no known subject, when no other person is named, or when the question does not ask for a
 * milestone line.
 */
export function personBlock(input: PersonBlockInput): PersonBlockVerdict {
  const other = namesOtherPerson(input);
  if (!other) return { kind: "allow", reason: null };
  if (!asksMilestone(input.question)) return { kind: "allow", reason: null };
  return { kind: "block", reason: "OTHER_PERSON", subject: input.subjectName, named: other };
}
