import { EN_ADDRESS, VI_ADDRESS } from "./constants";
import { multiWordMatch, splitSentences, tokenize } from "./tokenize";

const VI_VOCATIVE_SUFFIX = "ơi";
const VI_IMPERATIVE_HINTS = new Set(["hãy", "đừng", "đi", "nào", "nghe", "nhìn", "come", "look", "listen", "don't", "do"]);

function addressLexicon(lang: "en" | "vi" | "mixed"): string[] {
  if (lang === "vi") return [...VI_ADDRESS];
  if (lang === "en") return [...EN_ADDRESS];
  return [...VI_ADDRESS, ...EN_ADDRESS];
}

function isVocativePosition(tokens: string[], i: number, term: string): boolean {
  const lower = term.toLocaleLowerCase("vi-VN");
  const tok = tokens[i];
  if (!tok) return false;
  const tokLower = tok.toLocaleLowerCase("vi-VN");
  if (tokLower !== lower) return false;

  if (i === 0) return true;
  if (i === tokens.length - 1) return true;
  if (tokens[i - 1] === "," || tokens[i - 1]?.endsWith(",")) return true;

  const next = tokens[i + 1]?.toLocaleLowerCase("vi-VN");
  if (next === VI_VOCATIVE_SUFFIX) return true;
  if (next && VI_IMPERATIVE_HINTS.has(next)) return true;

  if (i > 0 && tokens[i - 1]?.endsWith(",")) return true;
  return false;
}

const VI_SUBJECT_VERBS = new Set(["nhớ", "muốn", "nói", "gửi", "yêu", "thương", "mến", "mong", "chúc", "kể", "bảo"]);

export function extractAddressTerms(
  text: string,
  lang: "en" | "vi" | "mixed",
): string[] {
  const found = new Set<string>();
  const sentences = splitSentences(text);
  const lex = addressLexicon(lang);

  for (const sentence of sentences) {
    const rawTokens = sentence.split(/\s+/).filter(Boolean);
    const tokens = tokenize(sentence, lang);
    for (let i = 0; i < tokens.length; i += 1) {
      for (const term of lex) {
        if (term.includes(" ")) {
          if (multiWordMatch(tokens, i, term)) found.add(term);
          continue;
        }
        if (isVocativePosition(tokens, i, term)) {
          const next = tokens[i + 1];
          if (term === "con" && next && VI_SUBJECT_VERBS.has(next)) continue;
          found.add(term);
        }
      }
    }
    for (let i = 0; i < rawTokens.length - 1; i += 1) {
      const w = rawTokens[i]!.replace(/[,;.:!?]/g, "").toLocaleLowerCase("vi-VN");
      const n = rawTokens[i + 1]!.replace(/[,;.:!?]/g, "").toLocaleLowerCase("vi-VN");
      if (VI_ADDRESS.includes(w as (typeof VI_ADDRESS)[number]) && n === VI_VOCATIVE_SUFFIX) {
        found.add(w);
      }
    }
    const clauses = sentence.split(",");
    for (let c = 1; c < clauses.length; c += 1) {
      const head = tokenize(clauses[c] ?? "", lang)[0];
      if (head && lex.includes(head)) found.add(head);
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