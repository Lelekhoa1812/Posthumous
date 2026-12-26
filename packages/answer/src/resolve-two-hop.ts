/**
 * Two-hop answer resolution.
 *
 * A two-part question ("Who was the card written for, and when was that person born?") names a person only through its
 * first part. This module finds the first-hop line (the card: "For Thu Hà"), then finds the second-hop line about that
 * person in the evidence pack, and returns a subject-context pack tagging both hops so the planner, verifier and
 * renderer can cite both.
 *
 * All matching is deterministic and diacritics-insensitive; citation metadata is built by code from verbatim quotes.
 */
import { fold } from "./text";
import { properNames } from "./text";
import type { EvidencePack, VerifiedProposition } from "./types";
import { factLines, factLinesFrom, isMatchable, type FactLine } from "./factline";
import { mergeTwoHopPacks, type TwoHopPack } from "./two-hop-pack";

/** One resolved hop: the line that answered that part, and the unit it resolves through. */
export type HopLine = {
  /** Which part of the question this hop answers (1 = the person, 2 = the fact about them). */
  part: 1 | 2;
  /** The proposition text for this hop. */
  text: string;
  /** The verbatim quote cut from the evidence unit. */
  quote: string;
  /** The evidence unit the quote was cut from. */
  unitId: string;
  /** Topic tokens this hop was matched by, for diagnostics and trap reporting. */
  matchedBy: string[];
  /** Match confidence, 0 to 1. */
  confidence: number;
};

/** Why a two-hop walk stopped before completing both parts. */
export type TwoHopTrap = {
  kind: "no_person" | "ambiguous_person" | "wrong_person" | "blocked_reference";
  reason: string;
  /** The part of the question that hit the trap. */
  part: 1 | 2;
};

/** The resolved two-hop walk: both hop lines and the merged subject-context pack. */
export type TwoHopResolution = {
  first: HopLine | null;
  second: HopLine | null;
  /** The first and second hop evidence merged, units and claims tagged by hop. Null when the walk cannot continue. */
  pack: TwoHopPack | null;
  /** Why the walk stopped, when it could not complete both hops. */
  trap: TwoHopTrap | null;
};

function trap(kind: TwoHopTrap["kind"], reason: string, part: TwoHopTrap["part"]): TwoHopTrap {
  return { kind, reason, part };
}

function emptyResolution(reason: string, part: TwoHopTrap["part"], kind: TwoHopTrap["kind"]): TwoHopResolution {
  return { first: null, second: null, pack: null, trap: trap(kind, reason, part) };
}

/** Proper-name tokens from a line: capitalised multi-word names and single capitalised words. */
function personTokens(text: string): string[] {
  const names = properNames(text);
  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    const folded = fold(name);
    if (!seen.has(folded)) {
      seen.add(folded);
      tokens.push(folded);
    }
  }
  return tokens;
}

function scoreUnit(unit: EvidencePack["units"][number], tokens: string[]): number {
  const blob = fold(`${unit.text}\n${unit.sourceTitle ?? ""}\n${unit.sourceDateText ?? ""}`);
  let hits = 0;
  for (const token of tokens) if (blob.includes(token)) hits += 1;
  return hits / Math.max(tokens.length, 1);
}

/** Find the line in `lines` that identifies the subject person (part 1). Prefers a line whose quote names a person. */
function findFirstHop(lines: FactLine[], pack: EvidencePack): HopLine | null {
  const byUnit = new Map(pack.units.map((unit) => [unit.unitId, unit]));

  // Prefer lines that carry a proper-name person in their quote or text.
  const withPerson: FactLine[] = [];
  for (const line of lines) {
    if (personTokens(line.quote || line.text).length > 0) withPerson.push(line);
  }
  const candidates = withPerson.length > 0 ? withPerson : lines;

  // Among candidates, prefer the one whose unit best matches its own person tokens (self-consistent).
  let best: FactLine | null = null;
  let bestScore = 0;
  for (const line of candidates) {
    const toks = personTokens(line.quote || line.text);
    if (toks.length === 0) continue;
    const unit = byUnit.get(line.unitId);
    const score = unit ? scoreUnit(unit, toks) : 0;
    if (score > bestScore) {
      bestScore = score;
      best = line;
    }
  }
  if (!best) return null;

  const toks = personTokens(best.quote || best.text);
  return {
    part: 1,
    text: best.text,
    quote: best.quote,
    unitId: best.unitId,
    matchedBy: toks,
    confidence: Math.min(0.5 + bestScore / 2, 0.99),
  };
}

/** Result of resolving the second hop: either a resolved line, an ambiguity trap, or nothing. */
type SecondHopResult = {
  /** Resolved second hop line, when found unambiguously. */
  hopLine: HopLine | null;
  /** Ambiguity trap when multiple units match the person tokens equally. */
  trap: TwoHopTrap | null;
};

/** Find a line/unit about the resolved person (part 2). Matches the person's tokens against pack units. */
function findSecondHop(
  first: HopLine,
  pack: EvidencePack,
  propositions: readonly VerifiedProposition[],
): SecondHopResult {
  const toks = first.matchedBy;
  if (toks.length === 0) return { hopLine: null, trap: null };

  // Rank units by how many person tokens they contain.
  const ranked = [...pack.units]
    .filter((unit) => unit.unitId !== first.unitId)
    .map((unit) => ({ unit, score: scoreUnit(unit, toks) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  if (ranked.length === 0) return { hopLine: null, trap: null };

  // Disambiguation: if the top unit is far ahead, use it; if several tie, it's ambiguous.
  const top = ranked[0]!;
  const tied = ranked.filter((item) => item.score === top.score);
  if (tied.length > 1) {
    // Ambiguous person reference: multiple units about the same person tokens.
    const named = toks.join(", ") || "that person";
    return {
      hopLine: null,
      trap: {
        kind: "ambiguous_person",
        reason: `Multiple units match "${named}" — ${tied.length} candidates found; question is ambiguous.`,
        part: 2,
      },
    };
  }

  const unit = top.unit;
  const line = factLinesFrom(propositions).find(
    (prop) => prop.unitId === unit.unitId && isMatchable(prop),
  );
  const text = line ? line.text : unit.text;
  const quote = line ? line.quote : "";

  return {
    hopLine: {
      part: 2,
      text,
      quote,
      unitId: unit.unitId,
      matchedBy: toks,
      confidence: Math.min(0.5 + top.score / 2, 0.99),
    },
    trap: null,
  };
}

/**
 * Resolve a two-hop question: find the first-hop line identifying the subject person, then the second-hop line about
 * that person, and merge both evidence packs into a subject-context pack.
 *
 * When `secondPack` is given (the retrieval re-run about the resolved person), it is merged into `pack` via
 * `mergeTwoHopPacks`, tagging every unit and claim with its hop. When absent, the walk resolves within `pack` alone.
 */
export function resolveTwoHop(input: {
  question: string;
  pack: EvidencePack;
  propositions: readonly VerifiedProposition[];
  secondPack?: EvidencePack;
}): TwoHopResolution {
  const lines = factLinesFrom(input.propositions).filter(isMatchable);
  if (lines.length === 0) {
    return emptyResolution("No verified lines to resolve from.", 1, "no_person");
  }

  // --- First hop: the line that identifies the subject person. ---
  const first = findFirstHop(lines, input.pack);
  if (!first) {
    return emptyResolution(
      "No person identified in the first part of the question.",
      1,
      "no_person",
    );
  }

  // --- Second hop: a line/unit about the resolved person. ---
  const secondResult = findSecondHop(first, input.pack, input.propositions);
  const second = secondResult.hopLine;
  if (secondResult.trap) {
    const named = first.matchedBy.join(", ") || "that person";
    return {
      first,
      second: null,
      pack: null,
      trap: secondResult.trap,
    };
  }
  if (!second) {
    const named = first.matchedBy.join(", ") || "that person";
    return {
      first,
      second: null,
      pack: null,
      trap: trap("no_person", `No record about ${named} found in the evidence.`, 2),
    };
  }

  // --- Merge both packs into a subject-context pack tagged by hop. ---
  let pack: TwoHopPack | null = null;
  if (input.secondPack) {
    pack = mergeTwoHopPacks(input.pack, input.secondPack);
  } else {
    // Single-pack walk: tag the first and second hop units within one pack.
    const { unitId: firstUnitId } = first;
    const { unitId: secondUnitId } = second;
    pack = mergeTwoHopPacks(input.pack, {
      ...input.pack,
      units: input.pack.units.map((unit) =>
        unit.unitId === firstUnitId || unit.unitId === secondUnitId
          ? { ...unit, hop: "first" as const }
          : unit,
      ),
      claims: [],
      conflicts: [],
      tokenEstimate: input.pack.tokenEstimate,
    });
    // Tag the second hop unit explicitly.
    const secondUnit = pack.units.find((u) => u.unitId === secondUnitId);
    if (secondUnit) {
      secondUnit.hop = "second";
    }
  }

  return { first, second, pack, trap: null };
}
