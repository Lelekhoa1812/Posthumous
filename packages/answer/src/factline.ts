/**
 * Candidate answer lines (fact lines) for two-hop grounding.
 *
 * The planner emits sentences it cannot cite yet (two-hop: a person or date named in one record that must be resolved
 * through another). This module pulls those candidate lines out of verified propositions so ground.ts and
 * resolve-two-hop.ts can bind each line to the exact unit it resolves through.
 *
 * A fact line is one sentence: the sentence text, its quote evidence, and the topic tokens the resolver may match
 * against other records. All folding is diacritics-insensitive so Vietnamese matches with or without marks.
 */
import { fold } from "./text";
import type { VerifiedProposition } from "./types";

/** One candidate answer line pulled from a verified proposition. */
export type FactLine = {
  /** Proposition id (p1, p2, ...). */
  id: string;
  /** The exact sentence text the planner wrote. */
  text: string;
  /** The exact quote from the evidence unit it cites. */
  quote: string;
  /** Evidence unit the quote was cut from. */
  unitId: string;
  /** Topic content tokens extracted from the quote, for matching against other units. */
  tokens: string[];
  /** Was the proposition already verified as a direct quote? */
  directQuote: boolean;
};

const DISCLAIMER_SCAFFOLD = new Set([
  "what", "when", "where", "which", "who", "whom", "whose", "why", "how", "did", "does", "was", "were", "the", "and", "for",
  "you", "your", "her", "his", "she", "him", "they", "them", "that", "this", "these", "those", "with", "from", "about",
  "tell", "say", "said", "have", "had", "has", "are", "not", "any", "can", "could", "would", "should", "will", "shall",
  "there", "then", "been", "being", "just", "very", "really", "much", "more", "some", "into", "onto", "over", "only", "also",
  "but", "all", "out", "too", "don", "didn", "doesn", "wasn", "weren", "isn", "aren", "couldn", "wouldn", "shouldn",
  "hasn", "haven", "hadn", "won", "cant", "dont", "didnt", "wasnt",
  "toi", "ban", "anh", "chi", "ong", "chau", "gi", "nao", "khong", "cua", "co", "la", "ve", "cho", "trong", "nhu", "duoc",
  "minh", "voi", "nay", "cai", "nua", "dau", "het", "chang", "cha", "chua",
]);

const VOCATIVE_SKIP = new Set(["mum", "mom", "dad", "mother", "father", "mẹ", "ba", "bố"]);

/** Content words of a quote used to match it against other evidence units. */
function quoteTokens(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const word of fold(text).split(/[^\p{L}\p{N}]+/u)) {
    if (word.length >= 3 && !DISCLAIMER_SCAFFOLD.has(word) && !VOCATIVE_SKIP.has(word) && !seen.has(word)) {
      seen.add(word);
      out.push(word);
    }
  }
  return out;
}

/**
 * Pull candidate fact lines out of verified propositions.
 *
 * Each proposition carries verbatim quotes cut from evidence units. A two-hop question names something in one record
 * that is only resolvable through another; the line's own quote may not name the person or date asked about, so the
 * resolver uses the line's tokens to find the connecting record and re-cites it.
 *
 * Returns one line per proposition (in plan order), skipping empty or disclaimer-only quotes.
 */
export function factLines(quoteProp: VerifiedProposition): FactLine | null {
  const quote = quoteProp.evidence.map((item) => item.quote).join(" ").trim() || quoteProp.text;
  if (quote.length === 0) return null;
  const text = quoteProp.text.trim();
  if (text.length === 0) return null;

  const firstEvidence = quoteProp.evidence[0];
  const unitId = firstEvidence ? firstEvidence.unitId : "";
  const tokens = quoteTokens(quote);

  return {
    id: quoteProp.id,
    text,
    quote,
    unitId,
    tokens,
    directQuote: quoteProp.directQuote,
  };
}

/**
 * Pull candidate fact lines from every verified proposition, in plan order. Skips any proposition that has no usable
 * quote or text, so the resolver only sees real candidate lines.
 */
export function factLinesFrom(propositions: readonly VerifiedProposition[]): FactLine[] {
  const out: FactLine[] = [];
  for (const prop of propositions) {
    const line = factLines(prop);
    if (line) out.push(line);
  }
  return out;
}

/** True when the line carries enough content tokens to be matched against another record. */
export function isMatchable(line: FactLine): boolean {
  return line.tokens.length >= 1;
}

