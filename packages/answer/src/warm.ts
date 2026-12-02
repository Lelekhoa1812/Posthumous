import { relationKey } from "./frames";
import type { Locale } from "./types";

/**
 * Warm replies for greetings, a gap, thanks and farewells. They are persona style only: no facts,
 * no names, no dates, no numbers and no places. The label says so, so the reply is never counted as
 * evidence and never shown as a grounded claim.
 */
export const WARM_LABEL = "PERSONA_STYLE" as const;

export type WarmKind = "greeting" | "missing" | "thanks" | "farewell";

type Variant = { en: string; vi: string };

/** Sentences start in lower case so that an address can lead them. */
const VARIANTS: Record<WarmKind, readonly Variant[]> = {
  greeting: [
    { en: "it is good to hear from you", vi: "rất vui được nghe từ bạn" },
    { en: "it is lovely to have you back", vi: "thật vui khi bạn quay lại" },
  ],
  missing: [
    { en: "I do not have a good answer to that one", vi: "tôi chưa có câu trả lời tốt cho điều đó" },
    { en: "that one is hard for me to answer well", vi: "điều đó khó để tôi trả lời cho thật tốt" },
  ],
  thanks: [
    { en: "thank you for asking me that", vi: "cảm ơn bạn đã hỏi tôi điều đó" },
    { en: "thank you for sitting with me", vi: "cảm ơn bạn đã ngồi lại với tôi" },
  ],
  farewell: [
    { en: "take care, and come back any time", vi: "giữ gìn sức khỏe nhé, khi nào muốn thì quay lại" },
    { en: "take care of yourself", vi: "chúc bạn luôn khỏe" },
  ],
};

/**
 * English address for a known relation. Unknown relations get no address (P3-1, P3-2).
 * Vietnamese kin words are used only where the relation fixes the word, since sibling and spouse
 * forms depend on gender and age, which the product does not know.
 */
const EN_ADDRESS: Readonly<Record<string, string>> = {
  child: "love",
  grandchild: "love",
  mother: "love",
  father: "love",
  spouse: "love",
  sibling: "dear",
  cousin: "dear",
  aunt: "dear",
  uncle: "dear",
  friend: "dear",
};

const VI_ADDRESS: Readonly<Record<string, string>> = {
  child: "con",
  grandchild: "cháu",
  mother: "mẹ",
  father: "ba",
};

function hash(text: string): number {
  let h = 2166136261;
  for (const ch of text) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function cap(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Deterministic for a given seed, so the same turn always gets the same warm line. */
export function warmReplyText(input: {
  kind: WarmKind;
  locale: Locale;
  seed: string;
  viewerRelation: string | null | undefined;
}): string {
  const locale = input.locale === "vi" ? "vi" : "en";
  const variants = VARIANTS[input.kind];
  const body = variants[hash(`${input.seed}|${input.kind}`) % variants.length]![locale];
  const key = relationKey(input.viewerRelation);
  if (!key) return `${cap(body)}.`;
  if (locale === "en") {
    const address = EN_ADDRESS[key];
    return address ? `${cap(address)}, ${body}.` : `${cap(body)}.`;
  }
  const address = VI_ADDRESS[key];
  return address ? `${cap(address)} ơi, ${body}.` : `${cap(body)}.`;
}

/** The warm reply as an utterance. It carries no claims and no evidence. */
export function warmReply(input: {
  kind: WarmKind;
  locale: Locale;
  seed: string;
  viewerRelation: string | null | undefined;
}): { label: typeof WARM_LABEL; kind: "STYLE_ONLY"; text: string; claimIds: string[]; evidence: [] } {
  return { label: WARM_LABEL, kind: "STYLE_ONLY", text: warmReplyText(input), claimIds: [], evidence: [] };
}

/** Every warm variant in both languages, with no relation. Used by the lint tests. */
export function warmVariantTexts(): string[] {
  const out: string[] = [];
  for (const kind of Object.keys(VARIANTS) as WarmKind[]) {
    for (const locale of ["en", "vi"] as const) {
      for (const variant of VARIANTS[kind]) out.push(cap(variant[locale]) + ".");
    }
  }
  return out;
}
