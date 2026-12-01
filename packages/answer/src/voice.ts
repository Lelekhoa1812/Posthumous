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
  /\b(hay ky|hay chuyen|hay gui|hay goi|goi so|chuyen ngay)\b/,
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
export function highRiskSpeech(input: string): boolean {
  const text = fold(input);
  return HIGH_RISK.some((pattern) => pattern.test(text));
}

export function exceedsSpokenCap(input: string): boolean {
  if (words(input).length <= 35) return false;
  const commas = (input.match(/,/g) ?? []).length;
  return commas < 3;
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
    const risky = highRiskSpeech(line.text) || line.quotes.some((quote) => highRiskSpeech(quote)) || highRiskSpeech(line.speakCandidate);
    const ownWords = line.authoredBySubject && !risky && !exceedsSpokenCap(line.speakCandidate);
    const candidate = line.speakCandidate;
    const leaked = questionReachesSpeak(candidate, input.question, [...line.quotes, ...catalogue]);
    const visible = line.quotes.every((quote) => line.text.includes(quote));
    const canSpeak = ownWords && visible && !leaked && allowedSpeak(candidate, line.quotes, catalogue);
    const voice: VoiceUse = canSpeak ? "SPEAK" : "TEXT_ONLY";
    output.push({
      text: line.text,
      voice,
      speakText: canSpeak ? candidate : null,
      caption: line.caption,
      relation: line.authoredBySubject ? null : line.relation,
    });
    if (!line.authoredBySubject && !bridgeSpoken) {
      const bridge = line.conflict ? conflictSpeech(input.locale, line.relation) : bridgeLine(input.locale, line.relation);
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
  return output;
}
