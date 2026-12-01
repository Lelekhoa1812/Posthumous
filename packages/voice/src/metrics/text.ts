export type Lang = "en" | "vi";

const VOWEL_MARKS = new Set([0x0302, 0x0306, 0x031b]);

export type ViTone = "ngang" | "huyen" | "sac" | "hoi" | "nga" | "nang";

export function viToneOfSyllable(syllable: string): ViTone {
  for (const cp of syllable.normalize("NFD")) {
    const code = cp.codePointAt(0) ?? 0;
    if (code === 0x0300) {
      return "huyen";
    }
    if (code === 0x0301) {
      return "sac";
    }
    if (code === 0x0309) {
      return "hoi";
    }
    if (code === 0x0303) {
      return "nga";
    }
    if (code === 0x0323) {
      return "nang";
    }
  }
  return "ngang";
}

/** Syllable base: strip combining marks; đ (U+0111) stays distinct from d. */
export function viSyllableBase(syllable: string): string {
  return syllable
    .toLocaleLowerCase("vi-VN")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function viVowelMarkSignature(syllable: string): string {
  const marks: number[] = [];
  for (const cp of syllable.normalize("NFD")) {
    const code = cp.codePointAt(0) ?? 0;
    if (VOWEL_MARKS.has(code)) {
      marks.push(code);
    }
  }
  marks.sort((a, b) => a - b);
  return marks.map((m) => m.toString(16)).join(",");
}

const STRIP_RE = /[^\p{L}\p{N}\s]/gu;

export function normaliseTranscript(text: string, lang: Lang): string[] {
  const lower = lang === "vi" ? text.toLocaleLowerCase("vi-VN") : text.toLocaleLowerCase("en");
  const cleaned = lower.normalize("NFC").replace(STRIP_RE, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return [];
  }
  return cleaned
    .split(/\s+/)
    .map((t) => t.normalize("NFC"))
    .filter((t) => t.length > 0);
}

export interface TokenErrorResult {
  errors: number;
  refTokens: number;
  rate: number;
  substitutions: number;
  deletions: number;
  insertions: number;
}

function levenshteinAlign(
  ref: string[],
  hyp: string[],
): { distance: number; substitutions: number; deletions: number; insertions: number } {
  const n = ref.length;
  const m = hyp.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
  for (let i = 0; i <= n; i += 1) {
    const row = dp[i];
    if (row) {
      row[0] = i;
    }
  }
  const row0 = dp[0];
  if (row0) {
    for (let j = 0; j <= m; j += 1) {
      row0[j] = j;
    }
  }

  for (let i = 1; i <= n; i += 1) {
    const row = dp[i];
    const prev = dp[i - 1];
    if (!row || !prev) {
      continue;
    }
    for (let j = 1; j <= m; j += 1) {
      const cost = ref[i - 1] === hyp[j - 1] ? 0 : 1;
      row[j] = Math.min((prev[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
    }
  }

  let i = n;
  let j = m;
  let substitutions = 0;
  let deletions = 0;
  let insertions = 0;
  while (i > 0 || j > 0) {
    const row = dp[i];
    const prev = dp[i - 1];
    if (i > 0 && j > 0 && row && prev) {
      const cost = ref[i - 1] === hyp[j - 1] ? 0 : 1;
      const diag = (prev[j - 1] ?? 0) + cost;
      if (row[j] === diag) {
        if (cost === 1) {
          substitutions += 1;
        }
        i -= 1;
        j -= 1;
        continue;
      }
    }
    if (j > 0 && row && row[j] === (row[j - 1] ?? 0) + 1) {
      insertions += 1;
      j -= 1;
    } else if (i > 0 && prev && (dp[i]?.[j] ?? 0) === (prev[j] ?? 0) + 1) {
      deletions += 1;
      i -= 1;
    } else {
      break;
    }
  }

  return {
    distance: dp[n]?.[m] ?? 0,
    substitutions,
    deletions,
    insertions,
  };
}

export function tokenErrorRate(ref: string, hyp: string, lang: Lang): TokenErrorResult {
  const refTok = normaliseTranscript(ref, lang);
  const hypTok = normaliseTranscript(hyp, lang);
  const { distance, substitutions, deletions, insertions } = levenshteinAlign(refTok, hypTok);
  const refTokens = refTok.length;
  return {
    errors: distance,
    refTokens,
    rate: refTokens > 0 ? distance / refTokens : distance > 0 ? 1 : 0,
    substitutions,
    deletions,
    insertions,
  };
}

function charLevenshtein(a: string, b: string): number {
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
  for (let i = 0; i <= n; i += 1) {
    const row = dp[i];
    if (row) {
      row[0] = i;
    }
  }
  const r0 = dp[0];
  if (r0) {
    for (let j = 0; j <= m; j += 1) {
      r0[j] = j;
    }
  }
  for (let i = 1; i <= n; i += 1) {
    const row = dp[i];
    const prev = dp[i - 1];
    if (!row || !prev) {
      continue;
    }
    for (let j = 1; j <= m; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min((prev[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
    }
  }
  return dp[n]?.[m] ?? 0;
}

export function charErrorRate(ref: string, hyp: string, lang: Lang): number {
  const refChars = normaliseTranscript(ref, lang).join("");
  const hypChars = normaliseTranscript(hyp, lang).join("");
  const err = charLevenshtein(refChars, hypChars);
  return refChars.length > 0 ? err / refChars.length : err > 0 ? 1 : 0;
}

export interface ToneErrorResult {
  aligned: number;
  toneErrors: number;
  rate: number;
  vowelMarkErrors: number;
  vowelMarkErrorRate: number;
}

type AlignOp = { type: "match" | "sub" | "del" | "ins"; ref?: string; hyp?: string };

function tokenAlignment(ref: string[], hyp: string[]): AlignOp[] {
  const n = ref.length;
  const m = hyp.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
  for (let i = 0; i <= n; i += 1) {
    const row = dp[i];
    if (row) {
      row[0] = i;
    }
  }
  const row0 = dp[0];
  if (row0) {
    for (let j = 0; j <= m; j += 1) {
      row0[j] = j;
    }
  }
  for (let i = 1; i <= n; i += 1) {
    const row = dp[i];
    const prev = dp[i - 1];
    if (!row || !prev) {
      continue;
    }
    for (let j = 1; j <= m; j += 1) {
      const cost = ref[i - 1] === hyp[j - 1] ? 0 : 1;
      row[j] = Math.min((prev[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
    }
  }

  const ops: AlignOp[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const row = dp[i];
    const prev = dp[i - 1];
    if (i > 0 && j > 0 && row && prev) {
      const cost = ref[i - 1] === hyp[j - 1] ? 0 : 1;
      if (row[j] === (prev[j - 1] ?? 0) + cost) {
        const r = ref[i - 1] ?? "";
        const h = hyp[j - 1] ?? "";
        ops.push({
          type: cost === 0 ? "match" : "sub",
          ref: r,
          hyp: h,
        });
        i -= 1;
        j -= 1;
        continue;
      }
    }
    if (j > 0 && row && row[j] === (row[j - 1] ?? 0) + 1) {
      ops.push({ type: "ins", hyp: hyp[j - 1] ?? "" });
      j -= 1;
    } else if (i > 0) {
      ops.push({ type: "del", ref: ref[i - 1] ?? "" });
      i -= 1;
    } else {
      break;
    }
  }
  return ops.reverse();
}

export function toneErrorRate(ref: string, hyp: string): ToneErrorResult {
  const refTok = normaliseTranscript(ref, "vi");
  const hypTok = normaliseTranscript(hyp, "vi");
  const ops = tokenAlignment(refTok, hypTok);
  let aligned = 0;
  let toneErrors = 0;
  let vowelMarkErrors = 0;

  for (const op of ops) {
    if (op.type !== "match" && op.type !== "sub") {
      continue;
    }
    const r = op.ref ?? "";
    const h = op.hyp ?? "";
    if (viSyllableBase(r) !== viSyllableBase(h)) {
      continue;
    }
    aligned += 1;
    if (viToneOfSyllable(r) !== viToneOfSyllable(h)) {
      toneErrors += 1;
    }
    if (viVowelMarkSignature(r) !== viVowelMarkSignature(h)) {
      vowelMarkErrors += 1;
    }
  }

  return {
    aligned,
    toneErrors,
    rate: aligned > 0 ? toneErrors / aligned : 1,
    vowelMarkErrors,
    vowelMarkErrorRate: aligned > 0 ? vowelMarkErrors / aligned : 0,
  };
}

export interface ScriptShare {
  latin: number;
  cjk: number;
  other: number;
}

function isLatinLetter(cp: string): boolean {
  return /\p{Script=Latin}/u.test(cp) && /\p{L}/u.test(cp);
}

function isCjkLetter(cp: string): boolean {
  return /\p{Script=Han}/u.test(cp);
}

export function scriptShare(text: string): ScriptShare {
  let latin = 0;
  let cjk = 0;
  let other = 0;
  for (const cp of text.normalize("NFC")) {
    if (!/\p{L}/u.test(cp)) {
      continue;
    }
    if (isCjkLetter(cp)) {
      cjk += 1;
    } else if (isLatinLetter(cp)) {
      latin += 1;
    } else {
      other += 1;
    }
  }
  const total = latin + cjk + other;
  if (total === 0) {
    return { latin: 0, cjk: 0, other: 0 };
  }
  return { latin: latin / total, cjk: cjk / total, other: other / total };
}

export function scriptMatches(text: string, lang: Lang): boolean {
  void lang;
  const share = scriptShare(text);
  return share.latin >= 0.9;
}

export interface RoundTripThresholds {
  maxTokenErrorRate: number;
  maxCharErrorRate: number;
  maxToneErrorRate: number;
}

export const ROUND_TRIP_THRESHOLDS: Record<Lang, RoundTripThresholds> = {
  en: { maxTokenErrorRate: 0.1, maxCharErrorRate: 0.05, maxToneErrorRate: 0 },
  vi: { maxTokenErrorRate: 0.1, maxCharErrorRate: 0.06, maxToneErrorRate: 0.05 },
};

export interface RoundTripScore {
  lang: Lang;
  tokenErrorRate: number;
  charErrorRate: number;
  toneErrorRate: number | null;
  vowelMarkErrorRate: number | null;
  scriptOk: boolean;
  pass: boolean;
  reasons: string[];
}

export function scoreRoundTrip(
  ref: string,
  hyp: string,
  lang: Lang,
  thresholds?: Partial<RoundTripThresholds>,
): RoundTripScore {
  const base = ROUND_TRIP_THRESHOLDS[lang];
  const thr = { ...base, ...thresholds };
  const tok = tokenErrorRate(ref, hyp, lang);
  const cer = charErrorRate(ref, hyp, lang);
  const scriptOk = scriptMatches(hyp, lang);
  const reasons: string[] = [];

  let toneRate: number | null = null;
  let vowelMarkRate: number | null = null;
  if (lang === "vi") {
    const tone = toneErrorRate(ref, hyp);
    toneRate = tone.rate;
    vowelMarkRate = tone.vowelMarkErrorRate;
    if (tone.aligned === 0) {
      reasons.push("tone_unaligned");
    } else if (tone.rate > thr.maxToneErrorRate) {
      reasons.push("tone_error_rate");
    }
  }

  if (tok.rate > thr.maxTokenErrorRate) {
    reasons.push("token_error_rate");
  }
  if (cer > thr.maxCharErrorRate) {
    reasons.push("char_error_rate");
  }
  if (!scriptOk) {
    reasons.push("script_mismatch");
  }

  const pass = reasons.length === 0;

  return {
    lang,
    tokenErrorRate: tok.rate,
    charErrorRate: cer,
    toneErrorRate: toneRate,
    vowelMarkErrorRate: vowelMarkRate,
    scriptOk,
    pass,
    reasons,
  };
}