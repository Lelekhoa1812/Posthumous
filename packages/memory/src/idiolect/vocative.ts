import { EN_ADDRESS, VI_ADDRESS } from "./constants";
import { multiWordMatch, splitSentences, tokenize } from "./tokenize";

const VI_VOCATIVE_SUFFIX = "ơi";
/** Strong imperative cues only. Plain verbs such as "đi" or "nghe" are too common to count as a cue. */
const IMPERATIVE_CUES = new Set(["hãy", "đừng", "nào", "come", "look", "listen", "don't"]);
const VI_SUBJECT_VERBS = new Set(["nhớ", "muốn", "nói", "gửi", "yêu", "thương", "mến", "mong", "chúc", "kể", "bảo"]);

function addressLexicon(lang: "en" | "vi" | "mixed"): string[] {
  if (lang === "vi") return [...VI_ADDRESS];
  if (lang === "en") return [...EN_ADDRESS];
  return [...VI_ADDRESS, ...EN_ADDRESS];
}

type Clause = { tokens: string[]; afterComma: boolean; closedByComma: boolean };

/**
 * Splits a sentence on commas, semicolons and colons. A vocative sits in a short clause that is
 * set off by a comma ("Chị Bích, ...", "Anyway, love, ...", "Con ơi, ..."), not in a plain clause
 * such as "Con gái tôi sinh năm 1948." or "Mẹ sinh khi nào".
 */
function clausesOf(sentence: string, lang: "en" | "vi" | "mixed"): Clause[] {
  // A new line starts a clause too: letters put the salutation on its own line.
  const parts = sentence.split(/([,;:]|\n+)/);
  const clauses: Clause[] = [];
  let afterComma = false;
  for (let p = 0; p < parts.length; p += 2) {
    const body = parts[p] ?? "";
    const sep = parts[p + 1];
    const tokens = tokenize(body, lang);
    if (tokens.length > 0) {
      clauses.push({ tokens, afterComma, closedByComma: sep === "," });
    }
    afterComma = sep === "," || (sep !== undefined && sep.includes("\n"));
  }
  return clauses;
}

/** Closing words of a salutation such as "Chị Bích thương," ("dear Bích"). */
const SALUTATION_CLOSERS = new Set(["thương", "yêu", "mến", "quý"]);

/** A term is vocative when it opens a short comma-set clause, is followed by "ơi", or leads an imperative. */
function isVocative(clause: Clause, i: number, term: string): boolean {
  const tokens = clause.tokens;
  if (tokens[i] !== term) return false;
  const next = tokens[i + 1];
  if (next === VI_VOCATIVE_SUFFIX) return true;
  if (i !== 0) return false;
  if (next && IMPERATIVE_CUES.has(next)) return true;
  const last = tokens[tokens.length - 1];
  if (last && SALUTATION_CLOSERS.has(last) && tokens.length <= 3) return true;
  if (clause.closedByComma && tokens.length <= 2) return true;
  if (clause.afterComma && tokens.length <= 2) return true;
  return false;
}

export function extractAddressTerms(
  text: string,
  lang: "en" | "vi" | "mixed",
): string[] {
  const found = new Set<string>();
  const lex = addressLexicon(lang);

  for (const sentence of splitSentences(text)) {
    for (const clause of clausesOf(sentence, lang)) {
      const tokens = clause.tokens;
      for (let i = 0; i < tokens.length; i += 1) {
        for (const term of lex) {
          if (term.includes(" ")) {
            if (multiWordMatch(tokens, i, term) && isVocative(clause, i, term.split(" ")[0]!)) found.add(term);
            continue;
          }
          if (!isVocative(clause, i, term)) continue;
          const next = tokens[i + 1];
          if (term === "con" && next && VI_SUBJECT_VERBS.has(next)) continue;
          found.add(term);
        }
      }
    }
  }
  return [...found];
}

export function extractSelfReference(text: string, lang: "en" | "vi" | "mixed"): string[] {
  const tokens = tokenize(text, lang);
  const found = new Set<string>();
  const sentences = splitSentences(text);

  for (const sentence of sentences) {
    const st = tokenize(sentence, lang);
    for (let i = 0; i < st.length; i += 1) {
      const t = st[i]!;
      if (lang !== "vi") {
        if (t === "i" || t === "me" || t === "my" || t === "myself") found.add(t);
        continue;
      }
      if (t === "tôi" || t === "mình" || t === "tao" || t === "tui") {
        found.add(t);
      }
      if (t === "mẹ" || t === "bà" || t === "cháu" || t === "em") {
        const next = st[i + 1];
        const vocative = next === "ơi";
        if (!vocative) {
          if (t === "mẹ" && next && (VI_SUBJECT_VERBS.has(next) || !VI_ADDRESS.includes(next as never))) found.add("mẹ");
          else if (t === "bà" && next && next !== "ơi") found.add("bà");
          else if (t === "cháu" || t === "em") found.add(t);
        }
      }
    }
  }

  if (lang === "en") {
    for (const t of tokens) {
      if (t === "i" || t === "me") found.add(t);
    }
  }
  return [...found];
}
