import type { Locale, OutputLine, VoiceUse } from "./types";
import { conflictSpeech } from "./conflict";
import { bridgeLine, catalogTexts } from "./templates";
import { fold, words } from "./text";

const HIGH_RISK = [
  /\b(bank|payment|payee|invoice|paypal|otp|password|passcode|pin code|pin number|credit card|debit card|account number|sort code|bsb|routing number|wire|transfer)\b/,
  /\b(money|dollars?|vnd|aud)\b/,
  /\b(ngan hang|so tai khoan|mat khau|ma pin|ma otp|thanh toan|chuyen khoan|chuyen tien|the tin dung|tien mat)\b/,
  /\b(thuoc|lieu|prescription|dosage|medicine|medication|milligrams?)\b/,
  /\b\d+\s?mg\b/,
  /\b(you must sign|sign this|sign the|power of attorney|di chuc|uy quyen|last will)\b/,
  /\b(send|transfer|call)\b.{0,40}\b(now|immediately|this number|the money|the account)\b/,
  /\b\d{1,5}\s+\p{L}+(?:\s+\p{L}+){0,3}\s+(street|st|road|rd|avenue|ave|lane|drive|duong|pho)\b/u,
  /(?:\d[\s.-]?){8,}/,
];

export type VoiceInputLine = {
  text: string;
  quotes: string[];
  authoredBySubject: boolean;
  relation: string | null;
  translated: boolean;
  /** Server frame already wrapped around the quote. Speech may use this, not the raw model line. */
  speakCandidate: string;
  caption: string | null;
  /** This contributor line is one side of a visible conflict. */
  conflict?: boolean;
};

/** High-risk speech stays on the screen. ADR 0011 §2 and SP-5. */
/** Vietnamese commands to sign, move, send or call: "hãy chuyển", "chuyển ngay". */
const VI_COMMANDS: ReadonlyArray<readonly [string, string]> = [["hãy", "ký"], ["hãy", "chuyển"], ["hãy", "gửi"], ["hãy", "gọi"], ["gọi", "số"], ["chuyển", "ngay"]];

/**
 * Accents decide what these words mean: "hãy chuyển" is "please transfer", "hay chuyến" is "or the trip" and "hay gọi" is
 * "often calls". A pair counts when both words are written with these accents, or both without any.
 */
function commandsVi(input: string): boolean {
  const said = input.normalize("NFC").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return said.some((word, index) => {
    const next = said[index + 1];
    return next !== undefined && VI_COMMANDS.some(([a, b]) => (word === a && next === b) || (word === fold(a) && next === fold(b)));
  });
}

export function highRiskSpeech(input: string): boolean {
  const text = fold(input);
  return commandsVi(input) || HIGH_RISK.some((pattern) => pattern.test(text));
}

const CLAUSE_CONJUNCTION = new Set([
  "and", "but", "so", "or", "yet", "because", "which", "while", "although", "though",
  "since", "where", "when", "until", "unless", "however", "then",
  "va", "nhung", "nen", "vi", "ma", "roi", "con", "thi",
]);

const STRONG_PAUSE_END = /[.!?…;:—–]["”'’)\]]*$/u;
const DASH_START = /^[—–]/u;
const COMMA_END = /,["”'’)\]]*$/u;
const PAREN_OPEN = /^\(/;
const PAREN_CLOSE = /\)[,;:—–]?$/;

function pauseTier(prev: string, next: string): number {
  if (STRONG_PAUSE_END.test(prev) || DASH_START.test(next)) return 4;
  if (COMMA_END.test(prev)) {
    const nextWord = fold(next).replace(/^["“'‘(\[]+/, "");
    return CLAUSE_CONJUNCTION.has(nextWord) ? 3 : 2;
  }
  if (PAREN_OPEN.test(next) || PAREN_CLOSE.test(prev)) return 3;
  return 0;
}

function splitTokens(tokens: readonly string[], maxWords: number): string[][] {
  const n = tokens.length;
  if (n <= maxWords) return [[...tokens]];
  const minChunk = Math.min(4, Math.floor(n / 4));
  const mid = n / 2;
  let bestIndex = -1;
  let bestScore = -Infinity;
  for (let i = Math.max(1, minChunk); i <= n - Math.max(1, minChunk); i++) {
    const tier = pauseTier(tokens[i - 1]!, tokens[i]!);
    if (tier === 0) continue;
    const balance = 1 - Math.abs(i - mid) / mid;
    const fitsBoth = i <= maxWords && n - i <= maxWords ? 2.0 : 0;
    const score = tier * 0.6 + balance * 1.5 + fitsBoth;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }
  if (bestIndex < 0) return [[...tokens]];
  return [
    ...splitTokens(tokens.slice(0, bestIndex), maxWords),
    ...splitTokens(tokens.slice(bestIndex), maxWords),
  ];
}

/**
 * Splits long sentences (> 30 words by default) into verbatim breath groups at natural spoken pause boundaries
 * (em-dash, semicolon, colon, comma+conjunction, parenthetical or comma near the midpoint) without altering,
 * adding or deleting a single word. `splitBreathGroups(t).join(" ")` preserves every word verbatim.
 */
export function splitBreathGroups(text: string, maxWords = 28): string[] {
  const tokens = words(text);
  if (tokens.length === 0) return [];
  const trigger = maxWords === 28 ? 30 : maxWords;
  if (tokens.length <= trigger) return [tokens.join(" ")];
  return splitTokens(tokens, maxWords).map((chunk) => chunk.join(" "));
}

export function exceedsSpokenCap(input: string): boolean {
  if (words(input).length <= 35) return false;
  return !splitBreathGroups(input).every((chunk) => words(chunk).length <= 35);
}

/**
 * The question reaches speech when a long slice of it is in the spoken string
 * and that slice is not already inside a verified quote or a catalogue line.
 */
export function questionReachesSpeak(speak: string, question: string, allowed: readonly string[]): boolean {
  const spoken = fold(speak);
  const asked = fold(question);
  if (asked.length < 8 || !spoken.includes(asked)) {
    const window = asked.split(" ").filter((token) => token.length > 2).slice(0, 6).join(" ");
    if (window.length < 12 || !spoken.includes(window)) return false;
    return !allowed.some((item) => fold(item).includes(window));
  }
  return !allowed.some((item) => fold(item).includes(asked));
}

function allowedSpeak(candidate: string, quotes: readonly string[], catalogue: readonly string[]): boolean {
  if (!candidate.trim()) return false;
  if (quotes.some((quote) => candidate === quote || candidate.includes(quote))) return true;
  return catalogue.some((line) => candidate === line || candidate.includes(line));
}

export function planVoice(input: { lines: VoiceInputLine[]; question: string; locale: Locale }): OutputLine[] {
  const catalogue = catalogTexts();
  const output: OutputLine[] = [];
  let bridgeSpoken = false;
  for (const line of input.lines) {
    const candidate = line.speakCandidate;
    const risky = highRiskSpeech(line.text) || line.quotes.some((quote) => highRiskSpeech(quote)) || highRiskSpeech(candidate);
    const capOk = !exceedsSpokenCap(candidate);
    // ADR 0011 §2 (own_words_only): the cloned voice speaks only subject-authored words or fixed catalogue lines.
    // Contributor stories stay TEXT_ONLY on screen and receive at most one catalogue bridge line.
    const subjectOwn = line.authoredBySubject && !risky && capOk;
    const leaked = questionReachesSpeak(candidate, input.question, [...line.quotes, ...catalogue]);
    const visible = line.quotes.every((quote) => line.text.includes(quote));
    const canSpeak = subjectOwn && visible && !leaked && allowedSpeak(candidate, line.quotes, catalogue);
    const voice: VoiceUse = canSpeak ? "SPEAK" : "TEXT_ONLY";
    output.push({
      text: line.text,
      voice,
      speakText: canSpeak ? candidate : null,
      caption: line.caption,
      relation: line.authoredBySubject ? null : line.relation,
    });
    if (!line.authoredBySubject && !risky && !bridgeSpoken) {
      const bridge = line.conflict ? conflictSpeech(input.locale, line.relation) : bridgeLine(input.locale, line.relation);
      if (!highRiskSpeech(bridge)) {
        output.push({
          text: bridge,
          voice: "SPEAK",
          speakText: bridge,
          caption: null,
          relation: null,
          bridge: true,
        });
        bridgeSpoken = true;
      }
    }
  }
  return output;
}
