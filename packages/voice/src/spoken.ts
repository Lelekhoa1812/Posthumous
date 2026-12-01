/** Languages a round-trip may score. Anything else is ignored. */
export type ProbeLanguage = "en" | "vi";

const EN = new Set(["en", "eng", "english"]);
const VI = new Set(["vi", "vie", "vietnamese"]);

/** Map a locale or transcript tag onto a probe language. Unknown tags are dropped. */
export function toProbeLanguage(raw: string | null | undefined): ProbeLanguage | null {
  if (!raw) return null;
  const tag = raw.trim().toLowerCase().replaceAll("_", "-").split("-")[0] ?? "";
  if (EN.has(tag)) return "en";
  if (VI.has(tag)) return "vi";
  return null;
}

export interface SpokenLanguageInput {
  /** Subject locale, for example `en` or `vi-VN`. */
  subjectLocale: string | null;
  /** Language tags from accepted sample transcripts. */
  transcriptLanguages: readonly (string | null | undefined)[];
  /**
   * Languages the keeper named. Null when they did not give a list.
   * A "both" choice is not a list: it must not add a language the other evidence lacks.
   */
  keeperLanguages: readonly (string | null | undefined)[] | null;
}

/**
 * Probe languages the person is known to speak.
 * The set is the subject locale, the sample transcript languages, and the keeper list when one exists.
 * Order is English then Vietnamese. An English-only person does not receive Vietnamese probes.
 */
export function spokenProbeLanguages(input: SpokenLanguageInput): ProbeLanguage[] {
  const found = new Set<ProbeLanguage>();
  const add = (raw: string | null | undefined) => {
    const lang = toProbeLanguage(raw);
    if (lang) found.add(lang);
  };
  add(input.subjectLocale);
  for (const tag of input.transcriptLanguages) add(tag);
  if (input.keeperLanguages) {
    for (const tag of input.keeperLanguages) add(tag);
  }
  const out: ProbeLanguage[] = [];
  if (found.has("en")) out.push("en");
  if (found.has("vi")) out.push("vi");
  return out;
}
